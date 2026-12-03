import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { prisma } from '../config/prisma';
import { Role } from '@prisma/client';
import { AppError } from '../middleware/errorHandler';

export type CaregiverScopeKey =
  | 'healthRecords'
  | 'vitals'
  | 'appointments'
  | 'careCoordination'
  | 'meds';

export interface CaregiverActorMeta {
  isViewOnly?: boolean;
  managedHospitalId?: string;
}

export interface CaregiverAccessOptions extends CaregiverActorMeta {
  requiredScope?: CaregiverScopeKey;
  isWrite?: boolean;
}

export interface ParsedCaregiverScopes {
  healthRecords: boolean;
  vitals: boolean;
  appointments: boolean;
  careCoordination: boolean;
  meds: boolean;
}

function parseCaregiverScopes(raw?: string | null): ParsedCaregiverScopes {
  const defaults: ParsedCaregiverScopes = {
    healthRecords: true,
    vitals: true,
    appointments: true,
    careCoordination: true,
    meds: true,
  };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      healthRecords: parsed.healthRecords !== false && parsed.updates !== false,
      vitals: parsed.vitals !== false && parsed.observations !== false,
      appointments: parsed.appointments !== false,
      careCoordination: parsed.careCoordination !== false && parsed.notes !== false,
      meds: parsed.meds !== false && parsed.careCoordination !== false,
    };
  } catch {
    return defaults;
  }
}

async function resolveAdminHospitalId(userId: string, providedHospitalId?: string): Promise<string | undefined> {
  if (providedHospitalId) return providedHospitalId;
  const managed = await prisma.hospital.findFirst({
    where: { adminUserId: userId },
    select: { id: true },
  });
  return managed?.id || undefined;
}

export class CaregiverService {
  /**
   * Strict RBAC check: verify whether a Patient, Caregiver, or Admin is authorized to access a patient's records.
   * Doctors and Nurses are intentionally rejected here so clinical endpoints enforce their own consent/care rules.
   */
  static async validateCaregiverAccess(
    userId: string,
    role: Role,
    patientId: string,
    options?: CaregiverAccessOptions
  ): Promise<boolean> {
    if (options?.isWrite && options?.isViewOnly) {
      throw new AppError(
        'Access denied: View-only Super Administrator clearance cannot execute write operations',
        403
      );
    }

    if (role === Role.SUPER_ADMIN) {
      return true;
    }

    if (role === Role.ADMIN) {
      if (!patientId) {
        throw new AppError('Patient ID is required', 400);
      }
      const managedHospitalId = await resolveAdminHospitalId(userId, options?.managedHospitalId);
      if (managedHospitalId) {
        const patient = await prisma.patient.findUnique({
          where: { id: patientId },
          select: { hospitalId: true },
        });
        if (!patient || patient.hospitalId !== managedHospitalId) {
          throw new AppError('Forbidden: Cross-hospital patient record access denied', 403);
        }
      }
      return true;
    }

    if (role === Role.DOCTOR || role === Role.NURSE) {
      throw new AppError('Forbidden: Doctors and nurses must use clinical APIs rather than caregiver endpoints', 403);
    }

    if (role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({ where: { userId } });
      if (patient && (!patientId || patient.id === patientId)) {
        return true;
      }
      throw new AppError('Forbidden: You do not have access to this patient record', 403);
    }

    if (role === Role.CAREGIVER) {
      const caregiver = await prisma.caregiver.findUnique({
        where: { userId },
        include: {
          patients: { select: { id: true } },
          patientLinks: true,
        },
      });
      if (!caregiver || !patientId) {
        throw new AppError('Forbidden: You do not have active authorized access to this patient', 403);
      }

      const link = caregiver.patientLinks.find((l) => l.patientId === patientId);
      if (link) {
        if (link.consentStatus !== 'ACTIVE') {
          throw new AppError('Forbidden: Caregiver consent for this patient is not active', 403);
        }
        if (link.consentExpiresAt && new Date() > link.consentExpiresAt) {
          throw new AppError('Forbidden: Caregiver consent for this patient has expired', 403);
        }
        if (options?.isWrite && link.accessLevel === 'View Only') {
          throw new AppError('Forbidden: View-only caregiver link cannot modify patient data', 403);
        }
        if (options?.requiredScope) {
          const scopes = parseCaregiverScopes(link.consentScopesJson);
          if (!scopes[options.requiredScope]) {
            throw new AppError(
              `Forbidden: Caregiver consent scope restricts access to ${options.requiredScope}`,
              403
            );
          }
        }
        return true;
      }

      if (caregiver.patients.some((p) => p.id === patientId)) {
        return true;
      }
      throw new AppError('Forbidden: You do not have active authorized access to this patient', 403);
    }

    throw new AppError('Forbidden: Insufficient role to access patient records', 403);
  }

  private static async assertAuthorized(
    userId: string,
    role: Role,
    patientId: string,
    options?: CaregiverAccessOptions
  ) {
    await this.validateCaregiverAccess(userId, role, patientId, options);
  }

  /**
   * Returns active, non-expired ward IDs for a Caregiver (optionally filtered by consent scope).
   */
  static async getAuthorizedWardIds(userId: string, requiredScope?: CaregiverScopeKey): Promise<string[]> {
    const caregiver = await prisma.caregiver.findUnique({
      where: { userId },
      include: {
        patientLinks: {
          select: {
            patientId: true,
            consentStatus: true,
            consentExpiresAt: true,
            consentScopesJson: true,
          },
        },
        patients: { select: { id: true } },
      },
    });
    if (!caregiver) return [];

    const now = new Date();
    const linkByPatient = new Map(caregiver.patientLinks.map((l) => [l.patientId, l]));
    const allowed: string[] = [];

    for (const l of caregiver.patientLinks) {
      if (l.consentStatus !== 'ACTIVE') continue;
      if (l.consentExpiresAt && now > l.consentExpiresAt) continue;
      if (requiredScope && !parseCaregiverScopes(l.consentScopesJson)[requiredScope]) continue;
      allowed.push(l.patientId);
    }

    for (const p of caregiver.patients) {
      if (!linkByPatient.has(p.id) && !allowed.includes(p.id)) {
        allowed.push(p.id);
      }
    }

    return allowed;
  }

  /**
   * Get all wards / patients genuinely linked to the caregiver (no random auto-linking!)
   */
  static async getWards(userId: string, role: Role) {
    if (role !== Role.PATIENT && role !== Role.CAREGIVER && role !== Role.ADMIN && role !== Role.SUPER_ADMIN) {
      throw new AppError('Forbidden: Insufficient role to access caregiver wards', 403);
    }

    if (role === Role.PATIENT) {
      const pat = await prisma.patient.findUnique({
        where: { userId },
        include: {
          user: { select: { email: true, phoneNumber: true, abhaId: true } },
          vitals: { orderBy: { recordedAt: 'desc' }, take: 10 },
          patientMedications: { where: { status: 'active' } },
          caregiverTasks: { orderBy: { scheduledTime: 'asc' } },
          appointments: { orderBy: { appointmentDate: 'desc' }, take: 20 },
          careRequests: { orderBy: { createdAt: 'desc' }, take: 15 },
          allergies: true,
          conditions: true,
          emergencyContacts: true,
          caregivers: { select: { id: true, fullName: true, relationship: true } },
        },
      });
      return pat ? [pat] : [];
    }

    const caregiver = await prisma.caregiver.findUnique({
      where: { userId },
      include: {
        patientLinks: {
          select: { patientId: true, consentStatus: true, consentExpiresAt: true },
        },
        patients: { select: { id: true } },
      },
    });

    if (!caregiver) return [];

    const now = new Date();
    const isLinkActive = (l: { consentStatus: string; consentExpiresAt: Date | null }) =>
      l.consentStatus === 'ACTIVE' && (!l.consentExpiresAt || now <= l.consentExpiresAt);

    const inactiveLinkIds = new Set(
      caregiver.patientLinks.filter((l) => !isLinkActive(l)).map((l) => l.patientId)
    );
    const activeLinkIds = caregiver.patientLinks
      .filter((l) => isLinkActive(l))
      .map((l) => l.patientId);

    const linkedIds = Array.from(
      new Set([
        ...caregiver.patients.map((p) => p.id).filter((id) => !inactiveLinkIds.has(id)),
        ...activeLinkIds,
      ])
    );

    if (linkedIds.length === 0) return [];

    return prisma.patient.findMany({
      where: { id: { in: linkedIds } },
      include: {
        user: { select: { email: true, phoneNumber: true, abhaId: true } },
        vitals: { orderBy: { recordedAt: 'desc' }, take: 10 },
        patientMedications: { where: { status: 'active' } },
        caregiverTasks: { orderBy: { scheduledTime: 'asc' } },
        appointments: { orderBy: { appointmentDate: 'desc' }, take: 20, include: { doctor: true } },
        careRequests: { orderBy: { createdAt: 'desc' }, take: 15, include: { nurse: true } },
        allergies: true,
        conditions: true,
        emergencyContacts: true,
        caregivers: { select: { id: true, fullName: true, relationship: true } },
        caregiverLinks: { where: { caregiverId: caregiver.id } },
      },
    });
  }

  /**
   * Get comprehensive authorized clinical records for a specific ward (scoped by active caregiver consent)
   */
  static async getWardRecords(
    userId: string,
    role: Role,
    patientId: string,
    actorMeta?: CaregiverActorMeta
  ) {
    await this.assertAuthorized(userId, role, patientId, actorMeta);

    let allowedScopes: ParsedCaregiverScopes = {
      healthRecords: true,
      vitals: true,
      appointments: true,
      careCoordination: true,
      meds: true,
    };

    if (role === Role.CAREGIVER) {
      const cg = await prisma.caregiver.findUnique({ where: { userId }, select: { id: true } });
      if (cg) {
        const link = await prisma.patientCaregiverLink.findUnique({
          where: { patientId_caregiverId: { patientId, caregiverId: cg.id } },
          select: { consentScopesJson: true },
        });
        if (link) {
          allowedScopes = parseCaregiverScopes(link.consentScopesJson);
        }
      }
    }

    const [medicalRecords, prescriptions, appointments, careRequests, vitals, wardNotes, sosAlerts, emergencyContacts] =
      await Promise.all([
        allowedScopes.healthRecords
          ? prisma.medicalRecord.findMany({ where: { patientId }, orderBy: { recordDate: 'desc' } })
          : Promise.resolve([]),
        allowedScopes.healthRecords || allowedScopes.meds
          ? prisma.prescription.findMany({
              where: { patientId },
              include: { items: true, doctor: { select: { id: true, fullName: true, speciality: true } } },
              orderBy: { issuedAt: 'desc' },
            })
          : Promise.resolve([]),
        allowedScopes.appointments
          ? prisma.appointment.findMany({
              where: { patientId },
              include: { doctor: { select: { id: true, fullName: true, speciality: true, hospital: true } } },
              orderBy: { appointmentDate: 'desc' },
            })
          : Promise.resolve([]),
        allowedScopes.careCoordination
          ? prisma.careRequest.findMany({
              where: { patientId },
              include: { nurse: { select: { id: true, fullName: true, department: true, designation: true } } },
              orderBy: { createdAt: 'desc' },
            })
          : Promise.resolve([]),
        allowedScopes.vitals
          ? prisma.vital.findMany({ where: { patientId }, orderBy: { recordedAt: 'desc' }, take: 30 })
          : Promise.resolve([]),
        allowedScopes.careCoordination
          ? prisma.wardCareNote.findMany({
              where: { patientId },
              include: { caregiver: { select: { id: true, fullName: true } } },
              orderBy: { createdAt: 'desc' },
            })
          : Promise.resolve([]),
        prisma.sosAlert.findMany({ where: { patientId }, orderBy: { triggeredAt: 'desc' }, take: 20 }),
        prisma.emergencyContact.findMany({ where: { patientId }, orderBy: { createdAt: 'asc' } }),
      ]);

    return {
      medicalRecords,
      prescriptions,
      appointments,
      careRequests,
      vitals,
      wardNotes,
      sosAlerts,
      emergencyContacts,
    };
  }

  /**
   * Get caregiver daily tasks
   */
  static async getTasks(
    userId: string,
    role: Role,
    patientIdQuery?: string,
    actorMeta?: CaregiverActorMeta
  ) {
    if (role !== Role.PATIENT && role !== Role.CAREGIVER && role !== Role.ADMIN && role !== Role.SUPER_ADMIN) {
      throw new AppError('Forbidden: Insufficient role to access caregiver tasks', 403);
    }

    const whereClause: any = {};

    if (role === Role.CAREGIVER) {
      const caregiver = await prisma.caregiver.findUnique({ where: { userId } });
      if (!caregiver) return [];
      whereClause.caregiverId = caregiver.id;
      if (!patientIdQuery) {
        const activeWards = await this.getWards(userId, role);
        const wardIds = activeWards.map((w: any) => w.id);
        if (wardIds.length === 0) return [];
        whereClause.patientId = { in: wardIds };
      }
    } else if (role === Role.PATIENT) {
      const pat = await prisma.patient.findUnique({ where: { userId } });
      if (!pat) return [];
      if (patientIdQuery && patientIdQuery !== pat.id) {
        throw new AppError('Forbidden: You can only view your own tasks', 403);
      }
      whereClause.patientId = pat.id;
    } else if (role === Role.ADMIN) {
      const managedHospitalId = await resolveAdminHospitalId(userId, actorMeta?.managedHospitalId);
      if (managedHospitalId && !patientIdQuery) {
        whereClause.patient = { hospitalId: managedHospitalId };
      }
    }

    if (patientIdQuery) {
      await this.assertAuthorized(userId, role, patientIdQuery, {
        requiredScope: 'careCoordination',
        ...actorMeta,
      });
      whereClause.patientId = patientIdQuery;
    }

    return prisma.caregiverTask.findMany({
      where: whereClause,
      include: { patient: true },
      orderBy: { scheduledTime: 'asc' },
    });
  }

  /**
   * Create caregiver task (requires authorized patientId)
   */
  static async createTask(userId: string, role: Role, data: any, actorMeta?: CaregiverActorMeta) {
    if (actorMeta?.isViewOnly) {
      throw new AppError('Access denied: View-only accounts cannot create caregiver tasks', 403);
    }
    const caregiver = await prisma.caregiver.findUnique({ where: { userId } });
    if (!caregiver) {
      throw new AppError('Caregiver profile not found', 404);
    }

    const patientId = data.patientId;
    if (!patientId) throw new AppError('patientId is required', 400);
    await this.assertAuthorized(userId, role, patientId, {
      requiredScope: 'careCoordination',
      isWrite: true,
      ...actorMeta,
    });

    return prisma.caregiverTask.create({
      data: {
        caregiverId: caregiver.id,
        patientId,
        title: data.title,
        category: data.category || 'Medication',
        scheduledTime: data.scheduledTime || '09:00 AM',
        status: data.status || 'Pending',
        priority: data.priority || 'Normal',
        notes: data.notes || '',
      },
      include: { patient: true },
    });
  }

  /**
   * Update task status (e.g. Completed, Skipped)
   */
  static async updateTask(
    userId: string,
    role: Role,
    id: string,
    data: { status?: string; notes?: string; title?: string; scheduledTime?: string },
    actorMeta?: CaregiverActorMeta
  ) {
    const existing = await prisma.caregiverTask.findUnique({ where: { id } });
    if (!existing) throw new AppError('Caregiver task not found', 404);
    await this.assertAuthorized(userId, role, existing.patientId, {
      requiredScope: 'careCoordination',
      isWrite: true,
      ...actorMeta,
    });

    return prisma.caregiverTask.update({
      where: { id },
      data: {
        ...(data.title !== undefined && { title: data.title }),
        ...(data.scheduledTime !== undefined && { scheduledTime: data.scheduledTime }),
        ...(data.status && { status: data.status }),
        ...(data.notes !== undefined && { notes: data.notes }),
        ...(data.status === 'Completed' && { completedAt: new Date() }),
      },
      include: { patient: true },
    });
  }

  /**
   * Delete caregiver task
   */
  static async deleteTask(userId: string, role: Role, id: string, actorMeta?: CaregiverActorMeta) {
    const existing = await prisma.caregiverTask.findUnique({ where: { id } });
    if (!existing) throw new AppError('Caregiver task not found', 404);
    await this.assertAuthorized(userId, role, existing.patientId, {
      requiredScope: 'careCoordination',
      isWrite: true,
      ...actorMeta,
    });
    await prisma.caregiverTask.delete({ where: { id } });
    return { deleted: true };
  }

  /**
   * Log vital reading by caregiver (strictly authorized)
   */
  static async logVital(userId: string, role: Role, data: any, actorMeta?: CaregiverActorMeta) {
    const patientId = data.patientId;
    if (!patientId) throw new AppError('patientId is required', 400);
    await this.assertAuthorized(userId, role, patientId, {
      requiredScope: 'vitals',
      isWrite: true,
      ...actorMeta,
    });

    return prisma.vital.create({
      data: {
        patientId,
        recordedById: userId,
        systolicBp: data.systolicBp ? parseInt(data.systolicBp, 10) : null,
        diastolicBp: data.diastolicBp ? parseInt(data.diastolicBp, 10) : null,
        heartRate: data.heartRate ? parseInt(data.heartRate, 10) : null,
        respiratoryRate: data.respiratoryRate ? parseInt(data.respiratoryRate, 10) : null,
        oxygenSaturation: data.oxygenSaturation ? parseFloat(data.oxygenSaturation) : null,
        temperature: data.temperature ? parseFloat(data.temperature) : null,
        bloodSugar: data.bloodSugar ? parseFloat(data.bloodSugar) : null,
        weightKg: data.weightKg ? parseFloat(data.weightKg) : null,
        notes: data.notes || 'Caregiver observation logged',
        recordedAt: new Date(),
      },
      include: { patient: true },
    });
  }

  /**
   * Ward Care Notes (persisted in WardCareNote)
   */
  static async getWardNotes(userId: string, role: Role, patientId: string, actorMeta?: CaregiverActorMeta) {
    await this.assertAuthorized(userId, role, patientId, {
      requiredScope: 'careCoordination',
      ...actorMeta,
    });
    return prisma.wardCareNote.findMany({
      where: { patientId },
      include: { caregiver: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async createWardNote(
    userId: string,
    role: Role,
    data: { patientId: string; category?: string; content: string },
    actorMeta?: CaregiverActorMeta
  ) {
    if (!data.patientId || !data.content?.trim()) {
      throw new AppError('patientId and content are required', 400);
    }
    await this.assertAuthorized(userId, role, data.patientId, {
      requiredScope: 'careCoordination',
      isWrite: true,
      ...actorMeta,
    });
    const caregiver = await prisma.caregiver.findUnique({ where: { userId } });
    if (!caregiver) throw new AppError('Caregiver profile not found', 404);

    return prisma.wardCareNote.create({
      data: {
        patientId: data.patientId,
        caregiverId: caregiver.id,
        category: data.category || 'General',
        content: data.content.trim(),
      },
      include: { caregiver: { select: { id: true, fullName: true } } },
    });
  }

  /**
   * Update ward geofence / last-known location
   */
  static async updatePatientLocation(
    userId: string,
    role: Role,
    data: { patientId: string; lastKnownLocation?: string; geofenceRadiusMeters?: number },
    actorMeta?: CaregiverActorMeta
  ) {
    if (!data.patientId) throw new AppError('patientId is required', 400);
    await this.assertAuthorized(userId, role, data.patientId, {
      requiredScope: 'careCoordination',
      isWrite: true,
      ...actorMeta,
    });
    return prisma.patient.update({
      where: { id: data.patientId },
      data: {
        ...(data.lastKnownLocation !== undefined ? { lastKnownLocation: data.lastKnownLocation, lastLocationUpdatedAt: new Date() } : {}),
        ...(data.geofenceRadiusMeters !== undefined ? { geofenceRadiusMeters: Number(data.geofenceRadiusMeters) } : {}),
      },
    });
  }

  /**
   * Get Care Circle members, persisted PatientCaregiverLink consent status/scopes, and audit logs
   */
  static async getCareCircle(userId: string, role: Role, patientId: string, actorMeta?: CaregiverActorMeta) {
    let targetPatientId = patientId;
    if (!targetPatientId && role === Role.PATIENT) {
      const own = await prisma.patient.findUnique({ where: { userId } });
      if (own) targetPatientId = own.id;
    }
    if (!targetPatientId && role === Role.CAREGIVER) {
      const wards = await this.getWards(userId, role);
      if (wards[0]) targetPatientId = wards[0].id;
    }
    if (!targetPatientId) throw new AppError('patientId is required', 400);

    await this.assertAuthorized(userId, role, targetPatientId, actorMeta);

    const patient = await prisma.patient.findUnique({
      where: { id: targetPatientId },
      include: {
        user: { select: { email: true, phoneNumber: true, abhaId: true } },
        caregivers: {
          include: { user: { select: { email: true, phoneNumber: true } } },
        },
        caregiverLinks: {
          include: {
            caregiver: { include: { user: { select: { email: true, phoneNumber: true } } } },
          },
        },
      },
    });

    if (!patient) throw new AppError('Patient profile not found', 404);

    const auditLogs = await prisma.auditLog.findMany({
      where: {
        OR: [{ entityId: targetPatientId }, { details: { contains: targetPatientId } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });

    const linkMap = new Map(patient.caregiverLinks.map((l) => [l.caregiverId, l]));
    const colorBgs = [
      'from-teal-500 to-cyan-500',
      'from-blue-500 to-indigo-500',
      'from-rose-500 to-pink-500',
      'from-amber-500 to-orange-500',
    ];

    const allCaregiverMap = new Map<string, any>();
    patient.caregivers.forEach((cg) => allCaregiverMap.set(cg.id, cg));
    patient.caregiverLinks.forEach((l) => allCaregiverMap.set(l.caregiver.id, l.caregiver));

    const members = Array.from(allCaregiverMap.values()).map((cg, idx) => {
      const link = linkMap.get(cg.id);
      let scopes: any = { updates: true, appointments: true, notes: idx === 0, observations: true, meds: true };
      if (link?.consentScopesJson) {
        try {
          scopes = { ...scopes, ...JSON.parse(link.consentScopesJson) };
        } catch {}
      }
      const initials = cg.fullName
        ? cg.fullName.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)
        : 'CG';

      return {
        id: cg.id,
        name: cg.fullName,
        initials,
        role: link?.relationship || cg.relationship || 'Caregiver',
        accessLevel: link?.accessLevel || (idx === 0 ? 'Full Access' : 'Care Access'),
        status: link?.consentStatus === 'REVOKED' ? 'Revoked' : 'Active',
        bg: colorBgs[idx % colorBgs.length],
        email: cg.user?.email || cg.phone || '',
        permissions: scopes,
      };
    });

    const anyRevoked = patient.caregiverLinks.length > 0 && patient.caregiverLinks.every((l) => l.consentStatus === 'REVOKED');
    const consentStatus = anyRevoked ? 'Revoked' : 'Active';

    const history = auditLogs.map((l) => ({
      id: l.id,
      date: new Date(l.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      action: l.action.replace(/_/g, ' '),
      user: l.userId || 'System',
    }));

    const accessLogs = auditLogs
      .filter((l) => l.action.includes('VIEW') || l.action.includes('ACCESS') || l.action.includes('CONSENT') || l.action.includes('CARE_CIRCLE'))
      .map((l) => ({
        date: new Date(l.createdAt).toLocaleString('en-US', { hour: '2-digit', minute: '2-digit', month: 'short', day: '2-digit' }),
        user: 'Authorized Care Circle Member',
        action: l.action.replace(/_/g, ' '),
        permission: 'Health Records',
        status: 'Success',
      }));

    return {
      patient: {
        id: patient.id,
        fullName: patient.fullName,
        abhaId: patient.user?.abhaId || '',
        gender: patient.gender,
        bloodGroup: patient.bloodGroup,
      },
      members,
      consentStatus,
      history,
      accessLogs,
    };
  }

  /**
   * Add a member to the Care Circle (bcrypt-hashed password + PatientCaregiverLink persistence)
   */
  static async addCareCircleMember(userId: string, role: Role, data: any, actorMeta?: CaregiverActorMeta) {
    const { patientId, name, relationship, email, phone, accessLevel, permissions } = data;
    if (!patientId || !name) {
      throw new AppError('Patient ID and member name are required', 400);
    }

    await this.assertAuthorized(userId, role, patientId, {
      requiredScope: 'careCoordination',
      isWrite: true,
      ...actorMeta,
    });

    let targetUser = email ? await prisma.user.findUnique({ where: { email: String(email).toLowerCase().trim() } }) : null;
    let caregiverProfile: any = targetUser
      ? await prisma.caregiver.findUnique({ where: { userId: targetUser.id } })
      : null;

    if (!caregiverProfile) {
      const randomSecret = crypto.randomBytes(16).toString('hex');
      const hashedPassword = await bcrypt.hash(randomSecret, 10);
      const tempUser = targetUser || await prisma.user.create({
        data: {
          email: email ? String(email).toLowerCase().trim() : `caregiver_${Date.now()}_${crypto.randomInt(100, 999)}@dhr.local`,
          passwordHash: hashedPassword,
          role: Role.CAREGIVER,
          fullName: String(name).trim(),
          phoneNumber: phone || null,
        },
      });

      caregiverProfile = await prisma.caregiver.create({
        data: {
          userId: tempUser.id,
          fullName: String(name).trim(),
          relationship: relationship || 'Family Caregiver',
          phone: phone || tempUser.phoneNumber,
        },
      });
    }

    await prisma.$transaction([
      prisma.patient.update({
        where: { id: patientId },
        data: { caregivers: { connect: { id: caregiverProfile.id } } },
      }),
      prisma.patientCaregiverLink.upsert({
        where: { patientId_caregiverId: { patientId, caregiverId: caregiverProfile.id } },
        create: {
          patientId,
          caregiverId: caregiverProfile.id,
          relationship: relationship || 'Family Caregiver',
          accessLevel: accessLevel || 'Care Access',
          consentStatus: 'ACTIVE',
          consentScopesJson: permissions ? JSON.stringify(permissions) : null,
        },
        update: {
          relationship: relationship || 'Family Caregiver',
          accessLevel: accessLevel || 'Care Access',
          consentStatus: 'ACTIVE',
          ...(permissions ? { consentScopesJson: JSON.stringify(permissions) } : {}),
        },
      }),
      prisma.auditLog.create({
        data: {
          userId,
          action: 'CARE_CIRCLE_MEMBER_ADDED',
          entityType: 'CARE_CIRCLE',
          entityId: patientId,
          details: JSON.stringify({ addedMemberName: name, relationship }),
        },
      }),
    ]);

    return caregiverProfile;
  }

  /**
   * Remove a member from the Care Circle
   */
  static async removeCareCircleMember(
    userId: string,
    role: Role,
    patientId: string,
    targetCaregiverId: string,
    actorMeta?: CaregiverActorMeta
  ) {
    if (!patientId || !targetCaregiverId) {
      throw new AppError('Patient ID and target caregiver ID are required', 400);
    }

    await this.assertAuthorized(userId, role, patientId, {
      requiredScope: 'careCoordination',
      isWrite: true,
      ...actorMeta,
    });

    await prisma.$transaction([
      prisma.patient.update({
        where: { id: patientId },
        data: { caregivers: { disconnect: { id: targetCaregiverId } } },
      }),
      prisma.patientCaregiverLink.deleteMany({
        where: { patientId, caregiverId: targetCaregiverId },
      }),
      prisma.auditLog.create({
        data: {
          userId,
          action: 'CARE_CIRCLE_MEMBER_REMOVED',
          entityType: 'CARE_CIRCLE',
          entityId: patientId,
          details: JSON.stringify({ removedCaregiverId: targetCaregiverId }),
        },
      }),
    ]);

    return { success: true, message: 'Care Circle member removed' };
  }

  /**
   * Revoke or Restore Patient Consent (persisted in PatientCaregiverLink + AuditLog)
   */
  static async toggleConsentStatus(
    userId: string,
    role: Role,
    patientId: string,
    status: 'Active' | 'Revoked',
    scopes?: Record<string, boolean>,
    caregiverId?: string,
    actorMeta?: CaregiverActorMeta
  ) {
    if (!patientId || !status) {
      throw new AppError('Patient ID and consent status are required', 400);
    }
    if (actorMeta?.isViewOnly) {
      throw new AppError('Access denied: View-only accounts cannot modify patient consent', 403);
    }

    // Only owning Patient, active primary Caregiver (for wards they already hold active consent on), or Platform/Hospital Admin may manage consent
    if (role === Role.PATIENT) {
      const own = await prisma.patient.findUnique({ where: { userId } });
      if (!own || own.id !== patientId) throw new AppError('Forbidden', 403);
    } else if (role === Role.CAREGIVER) {
      const cg = await prisma.caregiver.findUnique({
        where: { userId },
        include: { patients: { select: { id: true } }, patientLinks: { where: { patientId } } },
      });
      const existingLink = cg?.patientLinks[0];
      const hasActiveLink = Boolean(
        existingLink &&
          existingLink.consentStatus === 'ACTIVE' &&
          (!existingLink.consentExpiresAt || new Date() <= existingLink.consentExpiresAt) &&
          existingLink.accessLevel !== 'View Only'
      );
      const isPrimarySelfRestore = Boolean(
        existingLink && existingLink.isPrimary && existingLink.consentStatus === 'REVOKED'
      );
      const isLegacyWard = Boolean(!existingLink && cg?.patients.some((p) => p.id === patientId));
      if (!hasActiveLink && !isPrimarySelfRestore && !isLegacyWard) {
        throw new AppError(
          'Forbidden: Caregiver cannot approve or restore non-active consent without patient authorization',
          403
        );
      }
      if (status === 'Active' && existingLink?.consentStatus === 'PENDING') {
        throw new AppError('Forbidden: Pending caregiver consent requests must be approved by the patient', 403);
      }
    } else if (role === Role.ADMIN) {
      const managedHospitalId = await resolveAdminHospitalId(userId, actorMeta?.managedHospitalId);
      if (managedHospitalId) {
        const pat = await prisma.patient.findUnique({ where: { id: patientId }, select: { hospitalId: true } });
        if (!pat || pat.hospitalId !== managedHospitalId) {
          throw new AppError('Forbidden: Cross-hospital patient consent access denied', 403);
        }
      }
    } else if (role !== Role.SUPER_ADMIN) {
      throw new AppError('Forbidden: Insufficient role to manage caregiver consent', 403);
    }

    const dbStatus = status === 'Revoked' ? 'REVOKED' : 'ACTIVE';
    const action = status === 'Active' ? 'PATIENT_CONSENT_RESTORED' : 'PATIENT_CONSENT_REVOKED';

    await prisma.patientCaregiverLink.updateMany({
      where: {
        patientId,
        ...(caregiverId ? { caregiverId } : {}),
      },
      data: {
        consentStatus: dbStatus,
        ...(scopes ? { consentScopesJson: JSON.stringify(scopes) } : {}),
      },
    });

    await prisma.auditLog.create({
      data: {
        userId,
        action,
        entityType: 'PATIENT_CONSENT',
        entityId: patientId,
        details: JSON.stringify({ updatedStatus: status, scopes: scopes || null, timestamp: new Date() }),
      },
    });

    return { success: true, consentStatus: status, message: `Patient consent status updated to ${status}` };
  }

  /**
   * Add / Link a Dependent Ward to the Caregiver
   */
  static async addDependent(
    userId: string,
    role: Role,
    data: { name: string; relationship?: string; dateOfBirth?: string; phone?: string; emergencyContact?: string },
    actorMeta?: CaregiverActorMeta
  ) {
    if (actorMeta?.isViewOnly) {
      throw new AppError('Access denied: View-only accounts cannot add dependents', 403);
    }
    if (role !== Role.CAREGIVER && role !== Role.ADMIN && role !== Role.SUPER_ADMIN) {
      throw new AppError('Forbidden: Insufficient role to add dependents', 403);
    }
    const { name, relationship, dateOfBirth, phone, emergencyContact } = data;
    if (!name || name.trim().length === 0) {
      throw new AppError('Dependent name is required', 400);
    }

    let caregiver = await prisma.caregiver.findUnique({ where: { userId } });
    if (!caregiver) {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) throw new AppError('User profile not found', 404);
      caregiver = await prisma.caregiver.create({
        data: {
          userId,
          fullName: user.fullName || user.email.split('@')[0] || 'Caregiver',
          relationship: relationship || 'Primary Guardian',
          phone: user.phoneNumber || phone,
        },
      });
    }

    let existingPatient = null;
    if (phone && phone.trim()) {
      existingPatient = await prisma.patient.findFirst({
        where: {
          OR: [
            { user: { phoneNumber: phone.trim() } },
            { emergencyContactPhone: phone.trim() },
            { familyPhone: phone.trim() },
          ],
        },
      });
    }

    let targetPatientId = '';
    if (existingPatient) {
      // Do NOT auto-grant ACTIVE access to an existing patient without their explicit consent
      targetPatientId = existingPatient.id;
      await prisma.patientCaregiverLink.upsert({
        where: { patientId_caregiverId: { patientId: targetPatientId, caregiverId: caregiver.id } },
        create: {
          patientId: targetPatientId,
          caregiverId: caregiver.id,
          relationship: relationship || 'Family Guardian',
          accessLevel: 'View Only',
          isPrimary: false,
          consentStatus: 'PENDING',
        },
        update: {},
      });

      if (existingPatient.userId) {
        await prisma.notification.create({
          data: {
            userId: existingPatient.userId,
            type: 'CAREGIVER_LINK_REQUEST',
            title: 'Caregiver Link Request',
            message: `${caregiver.fullName} requested caregiver access to your profile. Please approve or decline in Family Connect.`,
            isRead: false,
          },
        });
      }

      await prisma.auditLog.create({
        data: {
          userId,
          action: 'DEPENDENT_LINK_REQUESTED',
          entityType: 'PATIENT_CAREGIVER',
          entityId: targetPatientId,
          details: JSON.stringify({ patientName: name, relationship: relationship || 'Dependent', status: 'PENDING' }),
        },
      });

      return this.getWards(userId, role);
    } else {
      const uniqueTag = `${Date.now()}_${crypto.randomInt(100, 999)}`;
      const hashedPassword = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);
      const newUser = await prisma.user.create({
        data: {
          email: `dependent_${uniqueTag}@medicare.local`,
          passwordHash: hashedPassword,
          role: Role.PATIENT,
          fullName: name.trim(),
          phoneNumber: phone || null,
        },
      });

      const newPatient = await prisma.patient.create({
        data: {
          userId: newUser.id,
          fullName: name.trim(),
          dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
          emergencyContactName: relationship ? `${relationship} Contact` : 'Emergency Contact',
          emergencyContactPhone: emergencyContact || phone || null,
          caregivers: { connect: { id: caregiver.id } },
        },
      });
      targetPatientId = newPatient.id;
    }

    await prisma.patientCaregiverLink.upsert({
      where: { patientId_caregiverId: { patientId: targetPatientId, caregiverId: caregiver.id } },
      create: {
        patientId: targetPatientId,
        caregiverId: caregiver.id,
        relationship: relationship || 'Dependent',
        accessLevel: 'Full Access',
        isPrimary: true,
        consentStatus: 'ACTIVE',
      },
      update: { consentStatus: 'ACTIVE' },
    });

    await prisma.auditLog.create({
      data: {
        userId,
        action: 'DEPENDENT_LINKED',
        entityType: 'PATIENT_CAREGIVER',
        entityId: targetPatientId,
        details: JSON.stringify({ patientName: name, relationship: relationship || 'Dependent' }),
      },
    });

    return this.getWards(userId, role);
  }

  /**
   * Remove / Unlink a Dependent Ward from the Caregiver
   */
  static async removeDependent(userId: string, role: Role, patientId: string, actorMeta?: CaregiverActorMeta) {
    if (!patientId) throw new AppError('Patient ID is required', 400);
    await this.assertAuthorized(userId, role, patientId, { isWrite: true, ...actorMeta });

    const caregiver = await prisma.caregiver.findUnique({ where: { userId } });
    if (!caregiver) throw new AppError('Caregiver profile not found', 404);

    await prisma.$transaction([
      prisma.caregiver.update({
        where: { id: caregiver.id },
        data: { patients: { disconnect: { id: patientId } } },
      }),
      prisma.patientCaregiverLink.deleteMany({
        where: { patientId, caregiverId: caregiver.id },
      }),
      prisma.auditLog.create({
        data: {
          userId,
          action: 'DEPENDENT_UNLINKED',
          entityType: 'PATIENT_CAREGIVER',
          entityId: patientId,
          details: JSON.stringify({ unlinkedCaregiverId: caregiver.id, patientId }),
        },
      }),
    ]);

    return { success: true, message: 'Dependent successfully unlinked' };
  }
}
