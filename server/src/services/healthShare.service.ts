import crypto from 'crypto';
import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import { AuditService } from './audit.service';
import { CaregiverService } from './caregiver.service';
import { NotificationService } from './notification.service';
import { emitHealthShareEvent } from '../socket';

// Default permission scopes for patient record sharing
export const DEFAULT_PERMISSION_SCOPES = [
  'Basic Information',
  'Medical Records',
  'Prescriptions',
  'Vitals',
  'Medication History',
  'Reports',
];

const QR_DURATION_MIN = 5;
const QR_DURATION_MAX = 120;
const DEFAULT_QR_DURATION = 30;

const ACCESS_DURATION_MIN = 5;
const ACCESS_DURATION_MAX = 480;
const DEFAULT_ACCESS_DURATION = 60;

const CANONICAL_SCOPE_MAP = new Map<string, string>(
  DEFAULT_PERMISSION_SCOPES.map((s) => [s.toLowerCase(), s])
);

export const formatDoctorName = (name?: string | null): string => {
  if (!name || !name.trim()) return 'Dr. Attending Physician';
  const trimmed = name.trim();
  if (/^dr\.?\s+/i.test(trimmed)) return trimmed;
  return `Dr. ${trimmed}`;
};

export const maskPersonName = (name?: string | null): string => {
  if (!name || !name.trim()) return 'Verified Patient';
  return name
    .trim()
    .split(/\s+/)
    .map((part) =>
      part.length <= 1
        ? `${part}*`
        : `${part.slice(0, 1)}${'*'.repeat(Math.min(Math.max(part.length - 1, 2), 4))}`
    )
    .join(' ');
};

function validateDurationMinutes(
  raw: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (raw === undefined || raw === null || raw === '') {
    return fallback;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < min || num > max) {
    throw new AppError(`Duration must be a whole number between ${min} and ${max} minutes`, 400);
  }
  return num;
}

function validatePermissionScopes(
  rawScopes: unknown,
  allowUndefined: boolean
): string[] | undefined {
  if (rawScopes === undefined || rawScopes === null) {
    return allowUndefined ? undefined : [...DEFAULT_PERMISSION_SCOPES];
  }
  if (!Array.isArray(rawScopes) || rawScopes.length === 0) {
    throw new AppError('permissionScope must be a non-empty array of valid permission scopes', 400);
  }
  const canonical: string[] = [];
  for (const item of rawScopes) {
    const normalized = String(item || '').trim().toLowerCase();
    const matched = CANONICAL_SCOPE_MAP.get(normalized);
    if (!matched) {
      throw new AppError(`Invalid permission scope: ${String(item)}`, 400);
    }
    if (!canonical.includes(matched)) {
      canonical.push(matched);
    }
  }
  return canonical;
}

function safeParseScopes(raw?: string | null): string[] {
  if (!raw) return [...DEFAULT_PERMISSION_SCOPES];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const valid = parsed
        .map((s) => CANONICAL_SCOPE_MAP.get(String(s || '').trim().toLowerCase()))
        .filter((s): s is string => Boolean(s));
      if (valid.length > 0) return valid;
    }
  } catch {
    // Fall back to default scopes only for legacy malformed JSON
  }
  return [...DEFAULT_PERMISSION_SCOPES];
}

export class HealthShareService {
  /**
   * Strict ownership & consent authority guard:
   * Only the target patient, an active non-expired caregiver of that patient,
   * the hospital-matched Admin, or an authorized Super Admin may manage consent.
   */
  private static async assertPatientConsentAuthority(
    actorUserId: string,
    targetPatientId: string,
    options?: { isWrite?: boolean }
  ) {
    const actor = await prisma.user.findUnique({
      where: { id: actorUserId },
      select: {
        id: true,
        role: true,
        isOriginalSuperAdmin: true,
        isViewOnly: true,
        managedHospitals: { select: { id: true } },
      },
    });
    if (!actor) {
      throw new AppError('Authentication required', 401);
    }

    const isViewOnly = Boolean(
      actor.isViewOnly || (actor.role === Role.SUPER_ADMIN && !actor.isOriginalSuperAdmin)
    );
    if (options?.isWrite && isViewOnly) {
      throw new AppError(
        'Access denied: View-only administrator clearance cannot modify patient consent',
        403
      );
    }

    const targetPatient = await prisma.patient.findUnique({
      where: { id: targetPatientId },
      select: { id: true, userId: true, hospitalId: true },
    });
    if (!targetPatient) {
      throw new AppError('Patient not found', 404);
    }

    if (actor.role === Role.SUPER_ADMIN) {
      return;
    }

    if (actor.role === Role.ADMIN) {
      const managedHospitalId = actor.managedHospitals?.[0]?.id;
      if (managedHospitalId && targetPatient.hospitalId === managedHospitalId) {
        return;
      }
      throw new AppError(
        'Forbidden: Hospital Administrators may only manage consent for patients enrolled in their managed hospital',
        403
      );
    }

    if (actor.role === Role.PATIENT) {
      if (targetPatient.userId === actorUserId) {
        return;
      }
      throw new AppError('Forbidden: You do not have permission to manage consent for this patient', 403);
    }

    if (actor.role === Role.CAREGIVER) {
      await CaregiverService.validateCaregiverAccess(actorUserId, Role.CAREGIVER, targetPatient.id, {
        requiredScope: 'careCoordination',
        isWrite: options?.isWrite,
      });
      return;
    }

    throw new AppError('Forbidden: You do not have permission to manage consent for this patient', 403);
  }

  /**
   * 1. PATIENT / AUTHORIZED WARD GUARDIAN: Generate a secure, cryptographically random temporary QR token.
   * Token contains NO PHI / patient identifiers.
   */
  static async generateQRToken(
    userId: string,
    durationMinutes = DEFAULT_QR_DURATION,
    options?: {
      patientId?: string;
      patientName?: string;
      abhaId?: string;
      regenerate?: boolean;
    }
  ) {
    if (!userId) {
      throw new AppError('Authentication required to generate QR token', 401);
    }

    const validDuration = validateDurationMinutes(
      durationMinutes,
      QR_DURATION_MIN,
      QR_DURATION_MAX,
      DEFAULT_QR_DURATION
    );

    const actor = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        isOriginalSuperAdmin: true,
        isViewOnly: true,
      },
    });
    if (!actor) {
      throw new AppError('Authentication required to generate QR token', 401);
    }

    const isViewOnly = Boolean(
      actor.isViewOnly || (actor.role === Role.SUPER_ADMIN && !actor.isOriginalSuperAdmin)
    );
    if (isViewOnly) {
      throw new AppError('Access denied: View-only clearance cannot generate QR share tokens', 403);
    }

    let targetPatientId: string;

    if (actor.role === Role.PATIENT) {
      const ownPatient = await prisma.patient.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!ownPatient) {
        throw new AppError('Patient profile not found for authenticated user', 404);
      }
      if (options?.patientId && options.patientId !== ownPatient.id) {
        throw new AppError('Forbidden: Cannot generate HealthShare QR for another patient', 403);
      }
      targetPatientId = ownPatient.id;
    } else if (actor.role === Role.CAREGIVER) {
      if (options?.patientId) {
        await this.assertPatientConsentAuthority(userId, options.patientId, { isWrite: true });
        targetPatientId = options.patientId;
      } else {
        const wardIds = await CaregiverService.getAuthorizedWardIds(userId, 'careCoordination');
        if (wardIds.length === 0) {
          throw new AppError('No actively consented patient ward found for caregiver', 404);
        }
        targetPatientId = wardIds[0];
        await this.assertPatientConsentAuthority(userId, targetPatientId, { isWrite: true });
      }
    } else if (actor.role === Role.ADMIN || actor.role === Role.SUPER_ADMIN) {
      if (!options?.patientId) {
        throw new AppError('patientId is required when generating a QR token on behalf of a patient', 400);
      }
      await this.assertPatientConsentAuthority(userId, options.patientId, { isWrite: true });
      targetPatientId = options.patientId;
    } else {
      throw new AppError('Forbidden: Insufficient role to generate QR token', 403);
    }

    // Reuse an existing non-revoked token that still has >5 minutes left unless explicit regeneration is requested
    if (!options?.regenerate) {
      const minValidUntil = new Date(Date.now() + 5 * 60 * 1000);
      const existingActive = await prisma.healthShareToken.findFirst({
        where: {
          patientId: targetPatientId,
          isRevoked: false,
          expiresAt: { gt: minValidUntil },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existingActive) {
        return {
          token: existingActive.token,
          expiresAt: existingActive.expiresAt,
          durationMinutes: existingActive.durationMinutes,
        };
      }
    }

    // Invalidate existing active tokens for this patient before issuing a fresh token
    await prisma.healthShareToken.updateMany({
      where: {
        patientId: targetPatientId,
        isRevoked: false,
      },
      data: {
        isRevoked: true,
      },
    });

    // Generate cryptographically random 128-bit opaque token (zero PII/PHI embedded)
    const randomHex = crypto.randomBytes(16).toString('hex').toUpperCase();
    const token = `MED-QR-${randomHex.slice(0, 8)}-${randomHex.slice(8, 16)}-${randomHex.slice(16, 24)}-${randomHex.slice(24, 32)}`;
    const expiresAt = new Date(Date.now() + validDuration * 60 * 1000);

    const shareToken = await prisma.healthShareToken.create({
      data: {
        token,
        patientId: targetPatientId,
        durationMinutes: validDuration,
        expiresAt,
        isRevoked: false,
      },
    });

    return {
      token: shareToken.token,
      expiresAt: shareToken.expiresAt,
      durationMinutes: shareToken.durationMinutes,
    };
  }

  /**
   * 2. DOCTOR: Validate scanned QR token without exposing patient PII/PHI prior to explicit patient approval.
   */
  static async validateQRToken(doctorUserId: string, token: string, ipAddress?: string) {
    const doctor = await prisma.doctor.findUnique({
      where: { userId: doctorUserId },
      include: { user: true },
    });

    if (!doctor) {
      throw new AppError('Doctor profile not found for authenticated user', 403);
    }

    const cleanToken = token.trim();
    const shareToken = await prisma.healthShareToken.findUnique({
      where: { token: cleanToken },
      include: {
        patient: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
    });

    if (!shareToken) {
      throw new AppError('Invalid or expired QR token. Please ask the patient to generate a new QR.', 404);
    }

    if (shareToken.isRevoked || new Date() > shareToken.expiresAt) {
      throw new AppError('Invalid, already used, or expired QR token. Please ask the patient to generate a new QR.', 400);
    }

    const patient = shareToken.patient;

    // Log Audit Event: QR_SCANNED (No PII/secrets in logs)
    await AuditService.log({
      userId: doctorUserId,
      action: 'QR_SCANNED',
      entityType: 'health_share_tokens',
      entityId: shareToken.id,
      ipAddress,
      details: {
        doctorId: doctor.id,
        patientId: patient.id,
        status: 'TOKEN_VALIDATED',
      },
    });

    const formattedDoctorName = formatDoctorName(doctor.fullName);

    return {
      token: shareToken.token,
      patient: {
        id: null,
        fullName: maskPersonName(patient.fullName),
        gender: null,
        age: null,
        bloodGroup: null,
        abhaId: null,
        requiresConsent: true,
      },
      doctor: {
        id: doctor.id,
        fullName: formattedDoctorName,
        hospital: doctor.hospital || null,
        speciality: doctor.speciality || 'General Medicine',
        qualification: doctor.qualification || null,
        licenseNumber: doctor.licenseNumber || null,
        department: doctor.department || doctor.speciality || 'General Medicine',
      },
      availablePurposes: [
        'Patient Consultation',
        'Follow-up Consultation',
        'Emergency Care',
        'Medication Review',
        'Diagnostic Review',
        'Other',
      ],
      availableScopes: DEFAULT_PERMISSION_SCOPES,
    };
  }

  /**
   * 3. DOCTOR: Create an Access Request (Status = PENDING)
   * Atomically consumes the QR token (single-use replay protection) and notifies the patient.
   */
  static async createAccessRequest(
    doctorUserId: string,
    payload: {
      token: string;
      purpose?: string;
      permissionScope?: string[];
      notes?: string;
      durationMinutes?: number;
    },
    ipAddress?: string
  ) {
    const doctor = await prisma.doctor.findUnique({
      where: { userId: doctorUserId },
      include: { user: true },
    });

    if (!doctor) {
      throw new AppError('Doctor profile not found for authenticated user', 403);
    }

    const cleanToken = payload.token.trim();
    const durationMinutes = validateDurationMinutes(
      payload.durationMinutes,
      ACCESS_DURATION_MIN,
      ACCESS_DURATION_MAX,
      DEFAULT_ACCESS_DURATION
    );
    const scopes =
      validatePermissionScopes(payload.permissionScope, true) || [...DEFAULT_PERMISSION_SCOPES];
    const purpose = (payload.purpose && payload.purpose.trim()) || 'Patient Consultation';
    const formattedDoctorName = formatDoctorName(doctor.fullName);
    const now = new Date();

    const { patient, requestRecord, refreshed } = await prisma.$transaction(async (tx) => {
      const shareToken = await tx.healthShareToken.findUnique({
        where: { token: cleanToken },
        include: { patient: { include: { user: true } } },
      });

      if (!shareToken || shareToken.isRevoked || now > shareToken.expiresAt) {
        throw new AppError(
          'Invalid, already used, or expired QR token. Please ask the patient to generate a fresh QR code.',
          400
        );
      }

      // Single-use atomic token consumption to prevent replay attacks
      const consumed = await tx.healthShareToken.updateMany({
        where: {
          id: shareToken.id,
          isRevoked: false,
          expiresAt: { gt: now },
        },
        data: { isRevoked: true },
      });

      if (consumed.count !== 1) {
        throw new AppError(
          'Invalid, already used, or expired QR token. Please ask the patient to generate a fresh QR code.',
          400
        );
      }

      const targetPatient = shareToken.patient;

      const existingPending = await tx.patientAccessRequest.findFirst({
        where: {
          patientId: targetPatient.id,
          doctorId: doctor.id,
          status: 'PENDING',
        },
        orderBy: { requestedAt: 'desc' },
      });

      if (existingPending) {
        const updatedPending = await tx.patientAccessRequest.update({
          where: { id: existingPending.id },
          data: {
            tokenRef: shareToken.token,
            purpose,
            permissionScope: JSON.stringify(scopes),
            durationMinutes,
            notes: payload.notes || null,
            requestedAt: now,
          },
        });
        return { patient: targetPatient, requestRecord: updatedPending, refreshed: true };
      }

      const createdRequest = await tx.patientAccessRequest.create({
        data: {
          patientId: targetPatient.id,
          doctorId: doctor.id,
          tokenRef: shareToken.token,
          purpose,
          permissionScope: JSON.stringify(scopes),
          durationMinutes,
          status: 'PENDING',
          notes: payload.notes || null,
          requestedAt: now,
        },
      });
      return { patient: targetPatient, requestRecord: createdRequest, refreshed: false };
    });

    await NotificationService.createNotification({
      userId: patient.userId,
      title: '🔔 Medical Record Access Request',
      message: `${formattedDoctorName} (${doctor.speciality || 'General Medicine'}${doctor.hospital ? ` at ${doctor.hospital}` : ''}) has requested access to your health records for ${purpose}.`,
      type: 'ACCESS_REQUEST',
      category: 'Clinical Access',
      relatedModule: 'health-share',
    });

    emitHealthShareEvent({
      patientId: patient.id,
      userId: patient.userId,
      event: 'health-share:request-created',
      requestId: requestRecord.id,
      status: 'PENDING',
      data: {
        id: requestRecord.id,
        requestId: requestRecord.id,
        doctor: {
          id: doctor.id,
          fullName: formattedDoctorName,
          hospital: doctor.hospital || null,
          speciality: doctor.speciality || 'General Medicine',
          licenseNumber: doctor.licenseNumber || null,
          qualification: doctor.qualification || null,
        },
        doctorId: doctor.id,
        doctorName: formattedDoctorName,
        doctorHospital: doctor.hospital || null,
        doctorSpeciality: doctor.speciality || 'General Medicine',
        doctorLicense: doctor.licenseNumber || null,
        doctorQualification: doctor.qualification || null,
        purpose,
        permissionScope: scopes,
        requestedAt: requestRecord.requestedAt,
      },
    });

    await AuditService.log({
      userId: doctorUserId,
      action: refreshed ? 'ACCESS_REQUEST_REFRESHED' : 'ACCESS_REQUEST_CREATED',
      entityType: 'patient_access_requests',
      entityId: requestRecord.id,
      ipAddress,
      details: {
        doctorId: doctor.id,
        patientId: patient.id,
        purpose,
        permissionScope: scopes,
        durationMinutes,
        status: 'PENDING',
      },
    });

    return {
      requestId: requestRecord.id,
      status: requestRecord.status,
      patientName: maskPersonName(patient.fullName),
      doctorName: formattedDoctorName,
      purpose,
      permissionScope: scopes,
      durationMinutes,
      requestedAt: requestRecord.requestedAt,
      ...(refreshed ? { message: 'Access request refreshed and sent to patient successfully' } : {}),
    };
  }

  /**
   * 4. PATIENT / CAREGIVER / ADMIN: List access requests strictly from authenticated relationships.
   * Zero email-substring or latest-patient fallbacks.
   */
  static async getPatientAccessRequests(
    actorUserId: string,
    options?: { patientId?: string }
  ) {
    const actor = await prisma.user.findUnique({
      where: { id: actorUserId },
      select: {
        id: true,
        role: true,
        managedHospitals: { select: { id: true } },
      },
    });
    if (!actor) {
      throw new AppError('Authentication required', 401);
    }

    let patientIds: string[] = [];

    if (options?.patientId) {
      await this.assertPatientConsentAuthority(actorUserId, options.patientId);
      patientIds = [options.patientId];
    } else if (actor.role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({
        where: { userId: actorUserId },
        select: { id: true },
      });
      if (patient) {
        patientIds = [patient.id];
      }
    } else if (actor.role === Role.CAREGIVER) {
      patientIds = await CaregiverService.getAuthorizedWardIds(actorUserId);
    } else if (actor.role === Role.ADMIN) {
      const managedHospitalId = actor.managedHospitals?.[0]?.id;
      if (managedHospitalId) {
        const hospPatients = await prisma.patient.findMany({
          where: { hospitalId: managedHospitalId },
          select: { id: true },
        });
        patientIds = hospPatients.map((p) => p.id);
      }
    } else if (actor.role === Role.SUPER_ADMIN) {
      // Without an explicit patientId query, Super Admin does not silently dump arbitrary patient rows
      patientIds = [];
    }

    if (patientIds.length === 0) {
      return [];
    }

    const requests = await prisma.patientAccessRequest.findMany({
      where: { patientId: { in: patientIds } },
      include: {
        doctor: true,
      },
      orderBy: { requestedAt: 'desc' },
      take: 30,
    });

    const now = new Date();

    return requests.map((req: any) => {
      const scope = safeParseScopes(req.permissionScope);

      let effectiveGrantedAt = req.grantedAt;
      let effectiveExpiresAt = req.expiresAt;
      if (req.status === 'APPROVED') {
        if (!effectiveGrantedAt) {
          effectiveGrantedAt = req.requestedAt || now;
        }
        if (!effectiveExpiresAt) {
          effectiveExpiresAt = new Date(
            new Date(effectiveGrantedAt).getTime() + (req.durationMinutes || DEFAULT_ACCESS_DURATION) * 60 * 1000
          );
        }
      }

      let calculatedStatus = req.status;
      if (req.status === 'APPROVED' && effectiveExpiresAt && now > new Date(effectiveExpiresAt)) {
        calculatedStatus = 'EXPIRED';
      }

      return {
        id: req.id,
        patientId: req.patientId,
        doctorId: req.doctorId,
        doctorName: formatDoctorName(req.doctor?.fullName),
        doctorHospital: req.doctor?.hospital || null,
        doctorSpeciality: req.doctor?.speciality || null,
        doctorLicense: req.doctor?.licenseNumber || null,
        doctorQualification: req.doctor?.qualification || null,
        purpose: req.purpose,
        permissionScope: scope,
        status: calculatedStatus,
        requestedAt: req.requestedAt,
        grantedAt: effectiveGrantedAt,
        expiresAt: effectiveExpiresAt,
        revokedAt: req.revokedAt,
      };
    });
  }

  /**
   * 5. DOCTOR: Get doctor's sent access requests & active sessions.
   * Only exposes unmasked patient details for actively APPROVED sessions.
   */
  static async getDoctorAccessRequests(doctorUserId: string) {
    const doctor = await prisma.doctor.findUnique({
      where: { userId: doctorUserId },
      select: { id: true },
    });

    if (!doctor) {
      return [];
    }

    const requests = await prisma.patientAccessRequest.findMany({
      where: { doctorId: doctor.id },
      include: {
        patient: {
          include: {
            user: { select: { abhaId: true } },
          },
        },
      },
      orderBy: { requestedAt: 'desc' },
      take: 30,
    });

    const now = new Date();

    return requests.map((req: any) => {
      const scope = safeParseScopes(req.permissionScope);

      let calculatedStatus = req.status;
      if (req.status === 'APPROVED' && req.revokedAt) {
        calculatedStatus = 'REVOKED';
      } else if (req.status === 'APPROVED' && req.expiresAt && now > req.expiresAt) {
        calculatedStatus = 'EXPIRED';
      }

      const isActiveApproved =
        calculatedStatus === 'APPROVED' && !req.revokedAt && (!req.expiresAt || now <= req.expiresAt);

      let age: number | null = null;
      if (isActiveApproved && req.patient?.dateOfBirth) {
        const diffMs = Date.now() - new Date(req.patient.dateOfBirth).getTime();
        age = Math.floor(diffMs / (365.25 * 24 * 60 * 60 * 1000));
      }

      return {
        id: req.id,
        patientId: isActiveApproved ? req.patientId : null,
        patientName: isActiveApproved
          ? req.patient.fullName
          : maskPersonName(req.patient?.fullName),
        patientAge: isActiveApproved ? age : null,
        patientGender: isActiveApproved ? (req.patient.gender || 'Not specified') : null,
        patientBloodGroup: isActiveApproved ? (req.patient.bloodGroup || 'Unknown') : null,
        patientAbhaId: isActiveApproved ? (req.patient.user?.abhaId || null) : null,
        purpose: req.purpose,
        permissionScope: scope,
        status: calculatedStatus,
        requestedAt: req.requestedAt,
        grantedAt: req.grantedAt,
        expiresAt: req.expiresAt,
        revokedAt: req.revokedAt,
      };
    });
  }

  /**
   * 6. PATIENT: Approve Access Request
   * Enforces state machine (PENDING -> APPROVED), duration/scope bounds,
   * and patientId-scoped duplicate session expiration.
   */
  static async approveAccessRequest(
    patientUserId: string,
    requestId: string,
    approvedScopes?: string[],
    durationMinutes = DEFAULT_ACCESS_DURATION,
    ipAddress?: string
  ) {
    const validDuration = validateDurationMinutes(
      durationMinutes,
      ACCESS_DURATION_MIN,
      ACCESS_DURATION_MAX,
      DEFAULT_ACCESS_DURATION
    );
    const validatedScopes = validatePermissionScopes(approvedScopes, true);

    const accessRequest = await prisma.patientAccessRequest.findUnique({
      where: { id: requestId },
      include: { doctor: { include: { user: true } }, patient: { include: { user: true } } },
    });

    if (!accessRequest) {
      throw new AppError('Access request not found', 404);
    }

    await this.assertPatientConsentAuthority(patientUserId, accessRequest.patientId, {
      isWrite: true,
    });
    const patient = accessRequest.patient;
    const now = new Date();

    if (accessRequest.status === 'APPROVED') {
      const isStillActive =
        !accessRequest.revokedAt &&
        (!accessRequest.expiresAt || accessRequest.expiresAt > now);
      if (!isStillActive) {
        throw new AppError(
          'Cannot re-approve an expired or revoked access session. Please ask the doctor to submit a new request.',
          409
        );
      }
      return {
        id: accessRequest.id,
        status: 'APPROVED',
        patientName: patient.fullName,
        doctorName: accessRequest.doctor.fullName,
        grantedAt: accessRequest.grantedAt,
        expiresAt: accessRequest.expiresAt,
        permissionScope: safeParseScopes(accessRequest.permissionScope),
      };
    }

    if (accessRequest.status !== 'PENDING') {
      throw new AppError(
        `Cannot approve access request in ${accessRequest.status} state`,
        409
      );
    }

    const expiresAt = new Date(now.getTime() + validDuration * 60 * 1000);
    const scopeToSave =
      validatedScopes || safeParseScopes(accessRequest.permissionScope);

    const updated = await prisma.$transaction(async (tx) => {
      // Expire previous active sessions ONLY for this exact (patientId, doctorId) pair (VULN-05)
      await tx.patientAccessRequest.updateMany({
        where: {
          patientId: accessRequest.patientId,
          doctorId: accessRequest.doctorId,
          status: 'APPROVED',
          id: { not: requestId },
        },
        data: {
          status: 'EXPIRED',
        },
      });

      const result = await tx.patientAccessRequest.updateMany({
        where: { id: requestId, status: 'PENDING' },
        data: {
          status: 'APPROVED',
          grantedAt: now,
          expiresAt,
          durationMinutes: validDuration,
          respondedAt: now,
          permissionScope: JSON.stringify(scopeToSave),
        },
      });

      if (result.count !== 1) {
        throw new AppError('Access request state changed concurrently and could not be approved', 409);
      }

      return tx.patientAccessRequest.findUniqueOrThrow({ where: { id: requestId } });
    });

    if (accessRequest.doctor?.userId) {
      await NotificationService.createNotification({
        userId: accessRequest.doctor.userId,
        title: '✅ Access Request Approved',
        message: `${patient.fullName} approved your health record access request. Temporary access active until ${expiresAt.toLocaleTimeString()}.`,
        type: 'ACCESS_APPROVED',
        category: 'Clinical Access',
        relatedModule: 'health-share',
      });
    }

    emitHealthShareEvent({
      patientId: accessRequest.patientId,
      doctorId: accessRequest.doctorId,
      userId: accessRequest.doctor?.userId,
      event: 'health-share:request-approved',
      requestId: updated.id,
      status: 'APPROVED',
      data: {
        id: updated.id,
        patientId: accessRequest.patientId,
        patientName: patient.fullName,
        grantedAt: updated.grantedAt,
        expiresAt: updated.expiresAt,
        permissionScope: scopeToSave,
      },
    });

    await AuditService.log({
      userId: patientUserId,
      action: 'ACCESS_REQUEST_APPROVED',
      entityType: 'patient_access_requests',
      entityId: updated.id,
      ipAddress,
      details: {
        patientId: accessRequest.patientId,
        doctorId: accessRequest.doctorId,
        expiresAt: updated.expiresAt,
        durationMinutes: validDuration,
        permissionScope: scopeToSave,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      grantedAt: updated.grantedAt,
      expiresAt: updated.expiresAt,
      durationMinutes: updated.durationMinutes,
      permissionScope: scopeToSave,
    };
  }

  /**
   * 7. PATIENT: Reject Access Request (only valid from PENDING)
   */
  static async rejectAccessRequest(patientUserId: string, requestId: string, ipAddress?: string) {
    const accessRequest = await prisma.patientAccessRequest.findUnique({
      where: { id: requestId },
      include: { doctor: { include: { user: true } }, patient: { include: { user: true } } },
    });

    if (!accessRequest) {
      throw new AppError('Access request not found', 404);
    }

    await this.assertPatientConsentAuthority(patientUserId, accessRequest.patientId, {
      isWrite: true,
    });

    if (accessRequest.status !== 'PENDING') {
      throw new AppError(
        `Cannot reject access request in ${accessRequest.status} state`,
        409
      );
    }

    const patient = accessRequest.patient;
    const now = new Date();
    const res = await prisma.patientAccessRequest.updateMany({
      where: { id: requestId, status: 'PENDING' },
      data: {
        status: 'REJECTED',
        respondedAt: now,
      },
    });
    if (res.count !== 1) {
      throw new AppError('Access request state changed concurrently and could not be rejected', 409);
    }
    const updated = await prisma.patientAccessRequest.findUniqueOrThrow({ where: { id: requestId } });

    if (accessRequest.doctor?.userId) {
      await NotificationService.createNotification({
        userId: accessRequest.doctor.userId,
        title: '❌ Access Request Rejected',
        message: `${patient.fullName} declined your request for health record access.`,
        type: 'ACCESS_REJECTED',
        category: 'Clinical Access',
        relatedModule: 'health-share',
      });
    }

    emitHealthShareEvent({
      patientId: accessRequest.patientId,
      doctorId: accessRequest.doctorId,
      userId: accessRequest.doctor?.userId,
      event: 'health-share:request-rejected',
      requestId: updated.id,
      status: 'REJECTED',
    });

    await AuditService.log({
      userId: patientUserId,
      action: 'ACCESS_REQUEST_REJECTED',
      entityType: 'patient_access_requests',
      entityId: updated.id,
      ipAddress,
      details: {
        patientId: accessRequest.patientId,
        doctorId: accessRequest.doctorId,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
    };
  }

  /**
   * 8. PATIENT: Revoke Active Access Session (only valid for non-revoked active APPROVED sessions)
   */
  static async revokeAccess(patientUserId: string, requestId: string, ipAddress?: string) {
    const accessRequest = await prisma.patientAccessRequest.findUnique({
      where: { id: requestId },
      include: { doctor: { include: { user: true } }, patient: true },
    });

    if (!accessRequest) {
      throw new AppError('Access session not found', 404);
    }

    await this.assertPatientConsentAuthority(patientUserId, accessRequest.patientId, {
      isWrite: true,
    });

    const now = new Date();
    if (accessRequest.status !== 'APPROVED' || accessRequest.revokedAt) {
      throw new AppError(
        `Cannot revoke session in ${accessRequest.revokedAt ? 'REVOKED' : accessRequest.status} state`,
        409
      );
    }
    if (accessRequest.expiresAt && accessRequest.expiresAt <= now) {
      throw new AppError('Cannot revoke a session that has already expired', 409);
    }

    const patient = accessRequest.patient;
    const res = await prisma.patientAccessRequest.updateMany({
      where: {
        id: requestId,
        status: 'APPROVED',
        revokedAt: null,
      },
      data: {
        status: 'REVOKED',
        revokedAt: now,
      },
    });
    if (res.count !== 1) {
      throw new AppError('Access session state changed concurrently and could not be revoked', 409);
    }
    const updated = await prisma.patientAccessRequest.findUniqueOrThrow({ where: { id: requestId } });

    if (accessRequest.doctor?.userId) {
      const patientDisplayName = patient?.fullName || 'The patient';
      await NotificationService.createNotification({
        userId: accessRequest.doctor.userId,
        title: '🔒 Access Session Revoked',
        message: `${patientDisplayName} has revoked medical record access.`,
        type: 'ACCESS_REVOKED',
        category: 'Clinical Access',
        relatedModule: 'health-share',
      });
    }

    emitHealthShareEvent({
      patientId: accessRequest.patientId,
      doctorId: accessRequest.doctorId,
      userId: accessRequest.doctor?.userId,
      event: 'health-share:session-revoked',
      requestId: updated.id,
      status: 'REVOKED',
    });

    await AuditService.log({
      userId: patientUserId,
      action: 'ACCESS_REVOKED',
      entityType: 'patient_access_requests',
      entityId: updated.id,
      ipAddress,
      details: {
        patientId: accessRequest.patientId,
        doctorId: accessRequest.doctorId,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
    };
  }

  /**
   * 9. DOCTOR: Fetch Patient 360 Data with Strict Backend Authorization & Scope Enforcement
   * Returns 403 Forbidden if not authorized, expired, or revoked.
   */
  static async getPatient360Data(doctorUserId: string, patientId: string, ipAddress?: string) {
    const doctor = await prisma.doctor.findUnique({
      where: { userId: doctorUserId },
      select: { id: true },
    });

    if (!doctor) {
      throw new AppError('Only authenticated doctors can access clinical 360 data', 403);
    }

    let patient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: {
        user: {
          select: { abhaId: true, phoneNumber: true, email: true },
        },
      },
    });

    if (!patient) {
      patient = await prisma.patient.findFirst({
        where: {
          OR: [
            { userId: patientId },
            { user: { abhaId: patientId } },
            { user: { phoneNumber: patientId } },
          ],
        },
        include: {
          user: {
            select: { abhaId: true, phoneNumber: true, email: true },
          },
        },
      });
    }

    if (!patient) {
      throw new AppError('Patient not found', 404);
    }

    const now = new Date();
    const activeSession = await prisma.patientAccessRequest.findFirst({
      where: {
        patientId: patient.id,
        doctorId: doctor.id,
        status: 'APPROVED',
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { grantedAt: 'desc' },
    });

    if (!activeSession) {
      throw new AppError(
        'Active patient consent required. Access is not approved, has expired, or was revoked by the patient.',
        403
      );
    }

    const approvedScopes = safeParseScopes(activeSession.permissionScope);
    const hasScope = (scopeName: string) =>
      approvedScopes.some((s) => s.toLowerCase() === scopeName.toLowerCase());

    let age: number | null = null;
    if (patient.dateOfBirth) {
      const diffMs = Date.now() - new Date(patient.dateOfBirth).getTime();
      age = Math.floor(diffMs / (365.25 * 24 * 60 * 60 * 1000));
    }

    const basicInfo = hasScope('Basic Information')
      ? {
          id: patient.id,
          fullName: patient.fullName,
          gender: patient.gender || 'Not Specified',
          dateOfBirth: patient.dateOfBirth,
          age: age || 30,
          bloodGroup: patient.bloodGroup || 'Unknown',
          address: patient.address,
          emergencyContactName: patient.emergencyContactName,
          emergencyContactPhone: patient.emergencyContactPhone,
          familyPhone: patient.familyPhone,
          heightCm: patient.heightCm,
          abhaId: patient.user?.abhaId || null,
          phoneNumber: patient.user?.phoneNumber || null,
        }
      : null;

    let vitals: any[] = [];
    if (hasScope('Vitals')) {
      vitals = await prisma.vital.findMany({
        where: { patientId: patient.id },
        orderBy: { recordedAt: 'desc' },
      });
    }

    let medicalRecords: any[] = [];
    let reports: any[] = [];
    if (hasScope('Medical Records') || hasScope('Reports')) {
      const allRecords = await prisma.medicalRecord.findMany({
        where: { patientId: patient.id },
        include: {
          doctor: { select: { fullName: true, speciality: true, hospital: true } },
        },
        orderBy: { recordDate: 'desc' },
      });

      if (hasScope('Medical Records')) {
        medicalRecords = allRecords.filter(
          (r) => r.type !== 'LAB_REPORT' && r.type !== 'IMAGING'
        );
      }
      if (hasScope('Reports')) {
        reports = allRecords.filter(
          (r) =>
            r.type === 'LAB_REPORT' ||
            r.type === 'IMAGING' ||
            Boolean(r.fileName && r.fileName.length > 0) ||
            Boolean(r.fileUrl)
        );
      }
    }

    let prescriptions: any[] = [];
    let medicationHistory: any[] = [];
    let adherenceData: any = null;

    if (hasScope('Prescriptions') || hasScope('Medication History')) {
      const rawPrescriptions = await prisma.prescription.findMany({
        where: { patientId: patient.id },
        include: {
          doctor: { select: { fullName: true, speciality: true, hospital: true } },
          items: true,
        },
        orderBy: { issuedAt: 'desc' },
      });

      if (hasScope('Prescriptions')) {
        prescriptions = rawPrescriptions;
      }

      if (hasScope('Medication History')) {
        const medMap = new Map<string, any>();
        rawPrescriptions.forEach((rx: any) => {
          rx.items.forEach((item: any) => {
            if (!medMap.has(item.medicineName)) {
              medMap.set(item.medicineName, {
                medicineName: item.medicineName,
                dosage: item.dosage,
                frequency: item.frequency,
                durationDays: item.durationDays,
                prescribedBy: rx.doctor?.fullName,
                issuedAt: rx.issuedAt,
                instructions: item.instructions || item.foodInstruction,
              });
            }
          });
        });
        medicationHistory = Array.from(medMap.values());

        const reminders = await prisma.reminder.findMany({
          where: { patientId: patient.id, type: 'MEDICATION' },
        });

        if (reminders.length > 0) {
          const completed = reminders.filter((r: any) => r.isCompletedToday).length;
          const total = reminders.length;
          const pct = Math.round((completed / total) * 100);
          adherenceData = {
            hasData: true,
            percentage: pct,
            completedReminders: completed,
            totalReminders: total,
            summary: `${pct}% adherence across ${total} active medication schedules`,
          };
        } else {
          adherenceData = {
            hasData: false,
            message: 'Medication adherence data is not available.',
          };
        }
      }
    }

    await AuditService.log({
      userId: doctorUserId,
      action: 'PATIENT_RECORD_VIEWED',
      entityType: 'patients',
      entityId: patient.id,
      ipAddress,
      details: {
        doctorId: doctor.id,
        sessionId: activeSession.id,
        approvedScopes,
      },
    });

    return {
      session: {
        id: activeSession.id,
        status: 'ACTIVE',
        purpose: activeSession.purpose,
        grantedAt: activeSession.grantedAt,
        expiresAt: activeSession.expiresAt,
        approvedScopes,
      },
      patient: basicInfo,
      vitals,
      medicalRecords,
      reports,
      prescriptions,
      medicationHistory,
      adherence: adherenceData,
    };
  }
}
