import { Prisma, RecordType, Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import { AuthUser } from '../@types/express';
import { AuditService } from './audit.service';
import { CaregiverService } from './caregiver.service';
import { ClinicalAuthService } from './clinicalAuth.service';
import { DocumentAuthService } from './documentAuth.service';

function isReportRecord(record: { type: RecordType | string; fileUrl?: string | null; fileName?: string | null }) {
  return record.type === RecordType.LAB_REPORT || record.type === RecordType.IMAGING || Boolean(record.fileUrl || record.fileName);
}

function getPermissionScopeSet(raw?: string | null): Set<string> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map((v) => String(v).trim().toLowerCase()));
    }
  } catch {
    return null;
  }
  return null;
}

export interface CreateMedicalRecordInput {
  patientId?: string;
  title: string;
  type?: RecordType;
  hospital?: string;
  status?: string;
  isImportant?: boolean;
  notes?: string;
  recordDate?: string | Date;
  fileUrl?: string;
  fileName?: string;
  fileSize?: string;
}

export interface UpdateMedicalRecordInput {
  title?: string;
  type?: RecordType;
  hospital?: string;
  status?: string;
  isImportant?: boolean;
  notes?: string;
  recordDate?: string | Date;
  fileUrl?: string;
  fileName?: string;
  fileSize?: string;
}

export interface MedicalRecordQueryOptions {
  page?: number;
  limit?: number;
  type?: string;
  patientId?: string;
  status?: string;
  isImportant?: boolean | string;
  search?: string;
}

export class MedicalRecordService {
  /**
   * Create a new Medical Record (Doctor, Nurse, Admin, Super Admin)
   */
  static async createMedicalRecord(
    data: CreateMedicalRecordInput,
    user: AuthUser,
    ipAddress?: string
  ) {
    if (user.isViewOnly) {
      throw new AppError('Access denied: View-only accounts cannot create medical records', 403);
    }

    let targetPatientId = data.patientId;
    if (user.role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({
        where: { userId: user.id },
      });
      if (!patient) throw new AppError('Patient profile not found', 404);
      if (data.patientId && data.patientId !== patient.id) {
        throw new AppError('Access denied: You can only create medical records for yourself', 403);
      }
      targetPatientId = patient.id;
    }

    if (!targetPatientId) {
      throw new AppError('Patient ID is required', 400);
    }

    // Enforce Patient, Caregiver, Doctor, Nurse, Hospital-Admin & HealthShare authorization
    const access = await ClinicalAuthService.assertPatientAccess(user, targetPatientId, {
      isWrite: true,
      healthShareScopes: ['Medical Records', 'Reports'],
      caregiverScope: 'healthRecords',
    });

    const patient = access.patient;

    // 2. Associate doctor if author is a Doctor
    let doctorId: string | null = null;
    if (user.role === Role.DOCTOR) {
      const doctor = await prisma.doctor.findUnique({
        where: { userId: user.id },
      });
      if (doctor) doctorId = doctor.id;
    }

    // 2b. Validate & bind uploaded file ownership if referencing internal /uploads asset
    const attachment = await DocumentAuthService.resolveAndAuthorizeAttachment(data.fileUrl, user);

    // 3. Create medical record
    const record = await prisma.medicalRecord.create({
      data: {
        patientId: targetPatientId,
        doctorId: doctorId || undefined,
        uploadedFileId: attachment.uploadedFileId || undefined,
        title: data.title,
        type: data.type || RecordType.OTHER,
        hospital: data.hospital || (user.role === Role.DOCTOR ? 'Medical Practice' : 'Digital Health Vault'),
        status: data.status || 'Normal',
        isImportant: data.isImportant || false,
        notes: data.notes || null,
        recordDate: data.recordDate ? new Date(data.recordDate) : new Date(),
        fileUrl: attachment.normalizedUrl || data.fileUrl || null,
        fileName: data.fileName || null,
        fileSize: data.fileSize || null,
      },
      include: {
        patient: {
          select: {
            id: true,
            fullName: true,
            bloodGroup: true,
            dateOfBirth: true,
            gender: true,
          },
        },
        doctor: {
          select: {
            id: true,
            fullName: true,
            speciality: true,
            hospital: true,
          },
        },
      },
    });

    // 4. Audit Log
    await AuditService.log({
      userId: user.id,
      action: 'MEDICAL_RECORD_CREATED',
      entityType: 'medical_records',
      entityId: record.id,
      ipAddress,
      details: {
        title: record.title,
        type: record.type,
        patientId: record.patientId,
      },
    });

    // 5. Notify Patient
    if (patient.userId) {
      await prisma.notification.create({
        data: {
          userId: patient.userId,
          title: 'New Medical Record Added',
          message: `${record.title} (${record.type}) has been added to your digital health records.`,
          type: 'RECORD',
          category: 'Medical Records',
          relatedModule: 'records',
        },
      });
    }

    return record;
  }

  /**
   * Get medical records with strict patient isolation and pagination
   */
  static async getMedicalRecords(
    options: MedicalRecordQueryOptions,
    user: AuthUser
  ) {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.MedicalRecordWhereInput = {};

    // 1. Strict Role & Consent Isolation Enforcement
    if (user.role === Role.CAREGIVER) {
      if (options.patientId) {
        await CaregiverService.validateCaregiverAccess(user.id, user.role, options.patientId, {
          requiredScope: 'healthRecords',
        });
        where.patientId = options.patientId;
      } else {
        const wardIds = await CaregiverService.getAuthorizedWardIds(user.id, 'healthRecords');
        if (wardIds.length === 0) {
          return {
            records: [],
            pagination: { page, limit, total: 0, totalPages: 0 },
          };
        }
        where.patientId = { in: wardIds };
      }
    } else if (user.role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({
        where: { userId: user.id },
      });

      if (!patient) {
        return {
          records: [],
          pagination: { page, limit, total: 0, totalPages: 0 },
        };
      }

      if (options.patientId && options.patientId !== patient.id) {
        throw new AppError('Access denied: You can only view your own medical records', 403);
      }

      where.patientId = patient.id;
    } else if (user.role === Role.DOCTOR) {
      if (options.patientId) {
        const access = await ClinicalAuthService.assertPatientAccess(user, options.patientId, {
          healthShareScopes: ['Medical Records', 'Reports'],
        });
        where.patientId = options.patientId;

        if (access.via === 'HEALTH_SHARE' && 'activeConsent' in access && access.activeConsent) {
          const scopes = getPermissionScopeSet(access.activeConsent.permissionScope);
          if (scopes) {
            const allowClinical = scopes.has('medical records');
            const allowReports = scopes.has('reports');
            if (allowReports && !allowClinical) {
              where.type = { in: [RecordType.LAB_REPORT, RecordType.IMAGING] };
            } else if (allowClinical && !allowReports) {
              where.type = { notIn: [RecordType.LAB_REPORT, RecordType.IMAGING] };
            }
          }
        }
      } else {
        const doctorAuth = await ClinicalAuthService.getDoctorAuthorizedPatients(user.id);
        const allowedPatientIds: string[] = [];
        if (doctorAuth) {
          for (const pid of doctorAuth.allPatientIds) {
            if (doctorAuth.carePatientIds.has(pid)) {
              allowedPatientIds.push(pid);
              continue;
            }
            const hs = doctorAuth.healthShareScopesByPatient.get(pid);
            if (hs && (hs.has('medical records') || hs.has('reports'))) {
              allowedPatientIds.push(pid);
            }
          }
        }
        if (allowedPatientIds.length === 0) {
          return {
            records: [],
            pagination: { page, limit, total: 0, totalPages: 0 },
          };
        }
        where.patientId = { in: allowedPatientIds };
      }
    } else if (user.role === Role.NURSE) {
      if (options.patientId) {
        await ClinicalAuthService.assertPatientAccess(user, options.patientId);
        where.patientId = options.patientId;
      } else {
        const nurseAuth = await ClinicalAuthService.getNurseAuthorizedPatientIds(user.id);
        if (!nurseAuth || nurseAuth.patientIds.length === 0) {
          return {
            records: [],
            pagination: { page, limit, total: 0, totalPages: 0 },
          };
        }
        where.patientId = { in: nurseAuth.patientIds };
      }
    } else if (user.role === Role.ADMIN) {
      const managedHospitalId = await ClinicalAuthService.resolveManagedHospitalId(user);
      if (options.patientId) {
        await ClinicalAuthService.assertPatientAccess(user, options.patientId);
        where.patientId = options.patientId;
      } else if (managedHospitalId) {
        where.patient = { hospitalId: managedHospitalId };
      }
    } else if (user.role === Role.SUPER_ADMIN) {
      if (options.patientId) {
        where.patientId = options.patientId;
      }
    } else {
      throw new AppError('Forbidden: Insufficient role to view medical records', 403);
    }

    // 2. Filter by RecordType
    if (options.type && Object.values(RecordType).includes(options.type.toUpperCase() as RecordType)) {
      where.type = options.type.toUpperCase() as RecordType;
    }

    // 3. Filter by Status
    if (options.status) {
      where.status = options.status;
    }

    // 4. Filter by isImportant
    if (options.isImportant !== undefined) {
      where.isImportant = options.isImportant === true || options.isImportant === 'true';
    }

    // 5. Search in title, hospital, or notes
    if (options.search) {
      where.OR = [
        { title: { contains: options.search } },
        { hospital: { contains: options.search } },
        { notes: { contains: options.search } },
      ];
    }

    const [total, records] = await Promise.all([
      prisma.medicalRecord.count({ where }),
      prisma.medicalRecord.findMany({
        where,
        skip,
        take: limit,
        orderBy: { recordDate: 'desc' },
        include: {
          patient: {
            select: {
              id: true,
              fullName: true,
              gender: true,
              bloodGroup: true,
              dateOfBirth: true,
            },
          },
          doctor: {
            select: {
              id: true,
              fullName: true,
              speciality: true,
              hospital: true,
            },
          },
        },
      }),
    ]);

    return {
      records,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 0,
      },
    };
  }

  /**
   * Get single medical record by ID with patient ownership check
   */
  static async getMedicalRecordById(id: string, user: AuthUser, ipAddress?: string) {
    const record = await prisma.medicalRecord.findUnique({
      where: { id },
      include: {
        patient: {
          select: {
            id: true,
            userId: true,
            fullName: true,
            gender: true,
            bloodGroup: true,
            dateOfBirth: true,
            emergencyContactName: true,
            emergencyContactPhone: true,
          },
        },
        doctor: {
          select: {
            id: true,
            fullName: true,
            speciality: true,
            hospital: true,
          },
        },
      },
    });

    if (!record) {
      const err: AppError = new Error(`Medical record with ID ${id} not found`);
      err.statusCode = 404;
      throw err;
    }

    const access = await ClinicalAuthService.assertPatientAccess(user, record.patientId, {
      healthShareScopes: ['Medical Records', 'Reports'],
      caregiverScope: 'healthRecords',
    });

    if (access.via === 'HEALTH_SHARE' && 'activeConsent' in access && access.activeConsent) {
      const scopes = getPermissionScopeSet(access.activeConsent.permissionScope);
      if (scopes) {
        const report = isReportRecord(record);
        const allowed = report ? scopes.has('reports') : scopes.has('medical records');
        if (!allowed) {
          throw new AppError(
            'Forbidden: Approved HealthShare consent scope does not include this record category',
            403
          );
        }
      }
    }

    // Audit Log for record view
    await AuditService.log({
      userId: user.id,
      action: 'MEDICAL_RECORD_VIEWED',
      entityType: 'medical_records',
      entityId: record.id,
      ipAddress,
      details: { patientId: record.patientId, role: user.role },
    });

    return record;
  }

  /**
   * Update clinical medical record (Patient, Doctor, Nurse, Admin, Super Admin)
   */
  static async updateMedicalRecord(
    id: string,
    data: UpdateMedicalRecordInput,
    user: AuthUser,
    ipAddress?: string
  ) {
    if (user.isViewOnly) {
      throw new AppError('Access denied: View-only accounts cannot modify medical records', 403);
    }

    const existing = await prisma.medicalRecord.findUnique({ 
      where: { id },
      include: { patient: true }
    });
    if (!existing) {
      const err: AppError = new Error(`Medical record with ID ${id} not found`);
      err.statusCode = 404;
      throw err;
    }

    const access = await ClinicalAuthService.assertPatientAccess(user, existing.patientId, {
      isWrite: true,
      healthShareScopes: ['Medical Records', 'Reports'],
      caregiverScope: 'healthRecords',
    });

    if (user.role === Role.DOCTOR && existing.doctorId && 'doctor' in access && access.doctor?.id !== existing.doctorId) {
      throw new AppError('Access denied: You cannot modify medical records authored by another doctor', 403);
    }

    const attachment =
      data.fileUrl !== undefined
        ? await DocumentAuthService.resolveAndAuthorizeAttachment(data.fileUrl, user)
        : undefined;

    const updated = await prisma.medicalRecord.update({
      where: { id },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.hospital !== undefined ? { hospital: data.hospital } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.isImportant !== undefined ? { isImportant: data.isImportant } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.recordDate !== undefined
          ? { recordDate: new Date(data.recordDate) }
          : {}),
        ...(data.fileUrl !== undefined
          ? {
              fileUrl: attachment?.normalizedUrl || data.fileUrl,
              ...(attachment?.uploadedFileId !== undefined ? { uploadedFileId: attachment.uploadedFileId } : {}),
            }
          : {}),
        ...(data.fileName !== undefined ? { fileName: data.fileName } : {}),
        ...(data.fileSize !== undefined ? { fileSize: data.fileSize } : {}),
      },
      include: {
        patient: {
          select: { id: true, fullName: true, bloodGroup: true },
        },
        doctor: {
          select: { id: true, fullName: true, speciality: true },
        },
      },
    });

    await AuditService.log({
      userId: user.id,
      action: 'MEDICAL_RECORD_UPDATED',
      entityType: 'medical_records',
      entityId: updated.id,
      ipAddress,
      details: { updatedFields: Object.keys(data), patientId: updated.patientId },
    });

    return updated;
  }

  /**
   * Delete a medical record (Patient, Admin, Super Admin)
   */
  static async deleteMedicalRecord(id: string, user: AuthUser, ipAddress?: string) {
    if (user.isViewOnly) {
      throw new AppError('Access denied: View-only accounts cannot delete medical records', 403);
    }

    const existing = await prisma.medicalRecord.findUnique({ 
      where: { id },
      include: { patient: true }
    });
    if (!existing) {
      const err: AppError = new Error(`Medical record with ID ${id} not found`);
      err.statusCode = 404;
      throw err;
    }

    if (
      user.role !== Role.PATIENT &&
      user.role !== Role.ADMIN &&
      user.role !== Role.SUPER_ADMIN
    ) {
      throw new AppError('Access denied: Insufficient role to delete medical records', 403);
    }

    await ClinicalAuthService.assertPatientAccess(user, existing.patientId, {
      isWrite: true,
      allowDoctor: false,
      allowNurse: false,
      allowCaregiver: false,
    });

    await prisma.medicalRecord.delete({ where: { id } });

    await AuditService.log({
      userId: user.id,
      action: 'MEDICAL_RECORD_DELETED',
      entityType: 'medical_records',
      entityId: id,
      ipAddress,
      details: { title: existing.title, patientId: existing.patientId },
    });

    return { success: true, message: 'Medical record deleted successfully' };
  }
}
