import { prisma } from '../config/prisma';
import { Role } from '@prisma/client';
import { AppError } from '../middleware/errorHandler';
import { ClinicalAuthService } from './clinicalAuth.service';

export interface CreateVitalDTO {
  patientId?: string;
  systolicBp?: number;
  diastolicBp?: number;
  heartRate?: number;
  respiratoryRate?: number;
  oxygenSaturation?: number;
  temperature?: number;
  bloodSugar?: number;
  weightKg?: number;
  notes?: string;
  recordedAt?: string | Date;
}

export class VitalService {
  /**
   * Helper to verify if the user is authorized to access the given patient's vitals
   */
  private static async checkAuthorization(
    userId: string,
    role: Role,
    patientId: string,
    isWrite = false,
    isViewOnly = false
  ): Promise<void> {
    await ClinicalAuthService.assertPatientAccess(
      { id: userId, role, isViewOnly },
      patientId,
      {
        isWrite,
        healthShareScopes: ['Vitals'],
        caregiverScope: 'vitals',
      }
    );
  }

  /**
   * Get vitals history for a patient (bounded to 6 months)
   */
  static async getVitals(userId: string, role: Role, patientIdQuery?: string) {
    let patientId = patientIdQuery;

    if (role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({ where: { userId } });
      if (!patient) throw new AppError('Patient profile not found', 404);
      if (patientIdQuery && patientIdQuery !== patient.id) {
        throw new AppError('Access denied: You can only view your own vitals', 403);
      }
      patientId = patient.id;
    }

    if (!patientId) {
      throw new AppError('patientId is required', 400);
    }

    await this.checkAuthorization(userId, role, patientId, false);

    // 6-month bound
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

    return prisma.vital.findMany({
      where: {
        patientId,
        recordedAt: {
          gte: sixMonthsAgo,
        },
      },
      include: {
        recordedBy: { select: { id: true, email: true, role: true } },
      },
      orderBy: { recordedAt: 'desc' },
    });
  }

  /**
   * Record new vitals reading
   */
  static async createVital(userId: string, role: Role, data: CreateVitalDTO, isViewOnly?: boolean) {
    if (isViewOnly) {
      throw new AppError('Access denied: View-only Super Administrator clearance cannot create vitals', 403);
    }
    let patientId = data.patientId;

    if (role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({ where: { userId } });
      if (!patient) throw new AppError('Patient profile not found', 404);
      if (data.patientId && data.patientId !== patient.id) {
        throw new AppError('Access denied: You can only record vitals for yourself', 403);
      }
      patientId = patient.id;
    }

    if (!patientId) throw new AppError('patientId is required', 400);

    await this.checkAuthorization(userId, role, patientId, true, Boolean(isViewOnly));

    const vital = await prisma.vital.create({
      data: {
        patientId,
        recordedById: userId,
        systolicBp: data.systolicBp ?? null,
        diastolicBp: data.diastolicBp ?? null,
        heartRate: data.heartRate ?? null,
        respiratoryRate: data.respiratoryRate ?? null,
        oxygenSaturation: data.oxygenSaturation ?? null,
        temperature: data.temperature ?? null,
        bloodSugar: data.bloodSugar ?? null,
        weightKg: data.weightKg ?? null,
        notes: data.notes ?? '',
        recordedAt: data.recordedAt ? new Date(data.recordedAt) : new Date(),
      },
      include: {
        patient: true,
      },
    });

    // Run clinical alert detection asynchronously to not block response
    import('./clinicalAlert.service').then((m) => {
      m.ClinicalAlertService.evaluateVital(vital).catch(console.error);
    });

    return vital;
  }
}
