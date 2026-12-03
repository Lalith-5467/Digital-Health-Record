import { AppointmentStatus, ConsultationStatus, Role, VideoConsultationStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import { CaregiverService, type CaregiverScopeKey } from './caregiver.service';

export interface ClinicalActor {
  id: string;
  role: Role | string;
  isViewOnly?: boolean;
  isOriginalSuperAdmin?: boolean;
  isHospitalAdmin?: boolean;
  managedHospitalId?: string;
}

export interface PatientAccessOptions {
  isWrite?: boolean;
  healthShareScopes?: string[];
  caregiverScope?: CaregiverScopeKey;
  allowDoctor?: boolean;
  allowNurse?: boolean;
  allowCaregiver?: boolean;
}

export interface DoctorAuthorizedPatientMap {
  doctorId: string;
  allPatientIds: Set<string>;
  carePatientIds: Set<string>;
  healthShareScopesByPatient: Map<string, Set<string>>;
}

export const ACTIVE_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  AppointmentStatus.CONFIRMED,
  AppointmentStatus.IN_PROGRESS,
  AppointmentStatus.DELAYED,
  AppointmentStatus.COMPLETED,
];

export const ACTIVE_CONSULTATION_STATUSES: ConsultationStatus[] = [
  ConsultationStatus.IN_PROGRESS,
  ConsultationStatus.COMPLETED,
];

export const ACTIVE_VIDEO_STATUSES: VideoConsultationStatus[] = [
  VideoConsultationStatus.ACCEPTED,
  VideoConsultationStatus.WAITING_FOR_PATIENT,
  VideoConsultationStatus.WAITING_FOR_DOCTOR,
  VideoConsultationStatus.IN_PROGRESS,
  VideoConsultationStatus.COMPLETED,
];

const EXCLUDED_CARE_REQUEST_STATUSES = ['Cancelled', 'CANCELLED', 'Rejected', 'REJECTED'];

const DEFAULT_HEALTH_SHARE_SCOPES = [
  'Basic Information',
  'Medical Records',
  'Prescriptions',
  'Vitals',
  'Medication History',
  'Reports',
];

function parsePermissionScopeSet(raw?: string | null): Set<string> {
  if (!raw) {
    return new Set(DEFAULT_HEALTH_SHARE_SCOPES.map((s) => s.toLowerCase()));
  }
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map((item) => String(item).trim().toLowerCase()).filter(Boolean));
    }
  } catch {
    // Fallback below if malformed legacy JSON
  }
  return new Set(DEFAULT_HEALTH_SHARE_SCOPES.map((s) => s.toLowerCase()));
}

/**
 * Shared patient-data authorization service used across clinical, record,
 * prescription, and patient-clinical modules.
 *
 * Enforces:
 * - Patient self-isolation
 * - Hospital-scoped Admin separation vs platform Super Admin oversight
 * - Active, non-revoked, non-expired HealthShare consent (preserving cross-hospital ABDM QR flow)
 * - Explicit active Doctor appointments / consultations / video consultations (never hospital membership alone)
 * - Explicit active assigned Nurse CareRequests (never hospital membership alone)
 * - Strict Caregiver ward consent & scope checks
 */
export class ClinicalAuthService {
  /**
   * Resolves managedHospitalId for a Hospital Admin even if invoked outside Express middleware.
   */
  static async resolveManagedHospitalId(actor: ClinicalActor): Promise<string | undefined> {
    if (actor.managedHospitalId) {
      return actor.managedHospitalId;
    }
    const roleUpper = String(actor.role || '').toUpperCase();
    if (roleUpper !== Role.ADMIN) {
      return undefined;
    }
    const hospital = await prisma.hospital.findFirst({
      where: { adminUserId: actor.id },
      select: { id: true },
    });
    return hospital?.id || undefined;
  }

  /**
   * Returns all patient IDs a Doctor legitimately owns or has active consent to view.
   */
  static async getDoctorAuthorizedPatients(userId: string): Promise<DoctorAuthorizedPatientMap | null> {
    const doctor = await prisma.doctor.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!doctor) {
      return null;
    }

    const now = new Date();
    const [appts, consults, videoConsults, accessRequests] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          doctorId: doctor.id,
          status: { in: ACTIVE_APPOINTMENT_STATUSES },
        },
        select: { patientId: true },
        distinct: ['patientId'],
      }),
      prisma.consultation.findMany({
        where: {
          doctorId: doctor.id,
          status: { in: ACTIVE_CONSULTATION_STATUSES },
        },
        select: { patientId: true },
        distinct: ['patientId'],
      }),
      prisma.videoConsultation.findMany({
        where: {
          doctorId: doctor.id,
          status: { in: ACTIVE_VIDEO_STATUSES },
        },
        select: { patientId: true },
        distinct: ['patientId'],
      }),
      prisma.patientAccessRequest.findMany({
        where: {
          doctorId: doctor.id,
          status: 'APPROVED',
          revokedAt: null,
          expiresAt: { gt: now },
        },
        select: { patientId: true, permissionScope: true },
        orderBy: { grantedAt: 'desc' },
      }),
    ]);

    const carePatientIds = new Set<string>();
    appts.forEach((a) => carePatientIds.add(a.patientId));
    consults.forEach((c) => carePatientIds.add(c.patientId));
    videoConsults.forEach((v) => carePatientIds.add(v.patientId));

    const healthShareScopesByPatient = new Map<string, Set<string>>();
    for (const req of accessRequests) {
      if (!healthShareScopesByPatient.has(req.patientId)) {
        healthShareScopesByPatient.set(req.patientId, parsePermissionScopeSet(req.permissionScope));
      }
    }

    const allPatientIds = new Set<string>(carePatientIds);
    healthShareScopesByPatient.forEach((_, patientId) => allPatientIds.add(patientId));

    return {
      doctorId: doctor.id,
      allPatientIds,
      carePatientIds,
      healthShareScopesByPatient,
    };
  }

  /**
   * Returns all patient IDs assigned to a Nurse through non-cancelled/non-rejected CareRequests.
   */
  static async getNurseAuthorizedPatientIds(userId: string): Promise<{ nurseId: string; patientIds: string[] } | null> {
    const nurse = await prisma.nurse.findUnique({
      where: { userId },
      select: { id: true, hospitalId: true },
    });
    if (!nurse) {
      return null;
    }

    const assigned = await prisma.careRequest.findMany({
      where: {
        nurseId: nurse.id,
        status: { notIn: EXCLUDED_CARE_REQUEST_STATUSES },
        ...(nurse.hospitalId
          ? {
              patient: {
                OR: [{ hospitalId: nurse.hospitalId }, { hospitalId: null }],
              },
            }
          : {}),
      },
      select: { patientId: true },
      distinct: ['patientId'],
    });

    return {
      nurseId: nurse.id,
      patientIds: assigned.map((c) => c.patientId),
    };
  }

  /**
   * Verifies that the authenticated actor is authorized to read/write the given patient's data.
   * Rejects unauthorized access with 403 Forbidden (or 404 if target patient does not exist).
   */
  static async assertPatientAccess(
    actor: ClinicalActor,
    targetPatientId: string,
    options: PatientAccessOptions = {}
  ) {
    if (!targetPatientId) {
      throw new AppError('Patient ID is required', 400);
    }

    const patient = await prisma.patient.findUnique({
      where: { id: targetPatientId },
      select: { id: true, userId: true, hospitalId: true },
    });

    if (!patient) {
      throw new AppError(`Patient with ID ${targetPatientId} not found`, 404);
    }

    if (options.isWrite && actor.isViewOnly) {
      throw new AppError(
        'Access denied: View-only Super Administrator clearance cannot execute write operations',
        403
      );
    }

    const roleUpper = String(actor.role || '').toUpperCase();

    if (roleUpper === Role.SUPER_ADMIN) {
      return { via: 'SUPER_ADMIN' as const, patient };
    }

    if (roleUpper === Role.ADMIN) {
      const managedHospitalId = await this.resolveManagedHospitalId(actor);
      if (managedHospitalId && patient.hospitalId !== managedHospitalId) {
        throw new AppError('Forbidden: Cross-hospital patient record access denied', 403);
      }
      return { via: 'ADMIN' as const, patient, managedHospitalId };
    }

    if (roleUpper === Role.PATIENT) {
      if (patient.userId !== actor.id) {
        throw new AppError('Access denied: You can only access your own patient records', 403);
      }
      return { via: 'PATIENT' as const, patient };
    }

    if (roleUpper === Role.CAREGIVER) {
      if (options.allowCaregiver === false) {
        throw new AppError('Forbidden: Caregivers are not permitted to perform this operation', 403);
      }
      await CaregiverService.validateCaregiverAccess(actor.id, Role.CAREGIVER, patient.id, {
        requiredScope: options.caregiverScope,
        isWrite: options.isWrite,
      });
      return { via: 'CAREGIVER' as const, patient };
    }

    if (roleUpper === Role.DOCTOR) {
      if (options.allowDoctor === false) {
        throw new AppError('Forbidden: Doctors are not permitted to perform this operation', 403);
      }
      const doctor = await prisma.doctor.findUnique({
        where: { userId: actor.id },
        select: { id: true, hospitalId: true },
      });
      if (!doctor) {
        throw new AppError('Forbidden: Doctor profile not found', 403);
      }

      const now = new Date();
      const [activeConsent, activeAppt, activeConsult, activeVideo] = await Promise.all([
        prisma.patientAccessRequest.findFirst({
          where: {
            patientId: patient.id,
            doctorId: doctor.id,
            status: 'APPROVED',
            revokedAt: null,
            expiresAt: { gt: now },
          },
          orderBy: { grantedAt: 'desc' },
          select: { id: true, permissionScope: true },
        }),
        prisma.appointment.findFirst({
          where: {
            patientId: patient.id,
            doctorId: doctor.id,
            status: { in: ACTIVE_APPOINTMENT_STATUSES },
          },
          select: { id: true },
        }),
        prisma.consultation.findFirst({
          where: {
            patientId: patient.id,
            doctorId: doctor.id,
            status: { in: ACTIVE_CONSULTATION_STATUSES },
          },
          select: { id: true },
        }),
        prisma.videoConsultation.findFirst({
          where: {
            patientId: patient.id,
            doctorId: doctor.id,
            status: { in: ACTIVE_VIDEO_STATUSES },
          },
          select: { id: true },
        }),
      ]);

      if (activeAppt || activeConsult || activeVideo) {
        return { via: 'CLINICAL_CARE' as const, patient, doctor };
      }

      if (activeConsent) {
        if (options.healthShareScopes && options.healthShareScopes.length > 0) {
          const grantedScopes = parsePermissionScopeSet(activeConsent.permissionScope);
          const hasAnyScope = options.healthShareScopes.some((s) =>
            grantedScopes.has(s.toLowerCase())
          );
          if (!hasAnyScope) {
            throw new AppError(
              'Forbidden: Approved HealthShare consent scope does not permit access to this clinical data',
              403
            );
          }
        }
        return { via: 'HEALTH_SHARE' as const, patient, doctor, activeConsent };
      }

      throw new AppError(
        'Forbidden: Active patient consent or assigned clinical care relationship required',
        403
      );
    }

    if (roleUpper === Role.NURSE) {
      if (options.allowNurse === false) {
        throw new AppError('Forbidden: Nurses are not permitted to perform this operation', 403);
      }
      const nurse = await prisma.nurse.findUnique({
        where: { userId: actor.id },
        select: { id: true, hospitalId: true },
      });
      if (!nurse) {
        throw new AppError('Forbidden: Nurse profile not found', 403);
      }

      if (nurse.hospitalId && patient.hospitalId && nurse.hospitalId !== patient.hospitalId) {
        throw new AppError('Forbidden: Cross-hospital patient record access denied', 403);
      }

      const assignedCare = await prisma.careRequest.findFirst({
        where: {
          patientId: patient.id,
          nurseId: nurse.id,
          status: { notIn: EXCLUDED_CARE_REQUEST_STATUSES },
        },
        select: { id: true },
      });

      if (!assignedCare) {
        throw new AppError(
          'Forbidden: Nurse is not assigned to an active care request for this patient',
          403
        );
      }

      return { via: 'NURSE_CARE' as const, patient, nurse };
    }

    throw new AppError('Forbidden: Insufficient permissions to access patient clinical data', 403);
  }
}
