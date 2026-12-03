import { prisma } from '../config/prisma';
import { Role } from '@prisma/client';
import { AppError } from '../middleware/errorHandler';
import { CaregiverService } from './caregiver.service';
import { ClinicalAuthService } from './clinicalAuth.service';

export interface CreateMedicineDTO {
  name: string;
  genericName?: string;
  category?: string;
  manufacturer?: string;
  dosage?: string;
  unit?: string;
  stockQuantity?: number;
  unitPrice?: number;
  expiryDate?: string | Date;
}

export class MedicineService {
  /**
   * Search / List catalog medicines
   */
  static async getMedicines(search?: string, category?: string) {
    return prisma.medicine.findMany({
      where: {
        ...(search && {
          OR: [
            { name: { contains: search } },
            { genericName: { contains: search } },
          ],
        }),
        ...(category && { category: { contains: category } }),
      },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Get active prescribed & scheduled medications and today's doses from MySQL
   */
  static async getActiveMedications(userId: string, role: Role, patientIdQuery?: string) {
    let patientId = patientIdQuery;

    if (role === Role.CAREGIVER) {
      if (patientIdQuery) {
        await CaregiverService.validateCaregiverAccess(userId, role, patientIdQuery);
        patientId = patientIdQuery;
      } else {
        const wards = await CaregiverService.getWards(userId, role);
        if (wards && wards.length > 0) {
          patientId = wards[0].id;
        }
      }
    } else if (role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({ where: { userId } });
      if (!patient) throw new AppError('Patient profile not found', 404);
      if (patientIdQuery && patientIdQuery !== patient.id) {
        throw new AppError('You are not authorized to view another patient\'s medications', 403);
      }
      patientId = patient.id;
    } else if (!patientId) {
      const firstPatient = await prisma.patient.findFirst();
      if (firstPatient) patientId = firstPatient.id;
    }

    if (!patientId) throw new AppError('Patient ID is required', 400);

    // 1. Fetch direct PatientMedications from MySQL
    const dbPatientMeds = await prisma.patientMedication.findMany({
      where: {
        patientId,
      },
      include: {
        doseLogs: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const activeMeds: any[] = [];
    const todayDoses: any[] = [];

    dbPatientMeds.forEach((pm) => {
      let times: string[] = ['08:30 AM', '08:30 PM'];
      try {
        if (pm.doseTimes) {
          times = JSON.parse(pm.doseTimes);
        }
      } catch {
        times = ['08:30 AM', '08:30 PM'];
      }

      activeMeds.push({
        id: pm.id,
        name: pm.name,
        dosage: pm.dosage,
        unit: pm.unit,
        frequency: pm.frequency,
        route: pm.route || 'Oral',
        times,
        startDate: pm.startDate ? pm.startDate.toISOString() : new Date().toISOString(),
        endDate: pm.endDate ? pm.endDate.toISOString() : null,
        prescribedBy: pm.prescribedBy || 'Dr. Rajesh Varma',
        hospital: pm.hospital || 'Apollo Multispeciality Hospitals',
        purpose: pm.instructions || 'Prescribed treatment',
        instructions: pm.instructions || 'Take after food with warm water',
        foodInstruction: pm.foodInstruction || 'After Food',
        status: pm.status === 'active' ? 'Active' : pm.status === 'completed' ? 'Completed' : 'Paused',
        stockRemaining: pm.remainingDoses,
        totalStock: pm.totalDoses,
        takenDoses: pm.takenDoses,
        skippedDoses: pm.skippedDoses,
        reminderEnabled: true,
        sourcePrescriptionId: pm.prescriptionNo || `RX-${pm.id.slice(-4)}`,
        notes: pm.instructions || '',
      });

      times.forEach((t, tIdx) => {
        // Find existing log for this time slot
        const existingLog = pm.doseLogs.find((l) => l.doseTime === t);

        todayDoses.push({
          id: existingLog ? existingLog.id : `DOSE-${pm.id}-${tIdx + 1}`,
          medicineId: pm.id,
          medicineName: `${pm.name} (${pm.dosage}${pm.unit})`,
          dosage: `${pm.dosage}${pm.unit}`,
          scheduledTime: t,
          actualTime: existingLog?.takenAt || null,
          date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
          status: existingLog ? (existingLog.status === 'taken' ? 'Taken' : existingLog.status === 'skipped' ? 'Skipped' : 'Upcoming') : 'Upcoming',
          skipReason: existingLog?.skippedReason || undefined,
        });
      });
    });

    // 2. Also check prescriptions from Doctor
    const prescriptions = await prisma.prescription.findMany({
      where: {
        patientId,
        status: { notIn: ['CANCELLED'] },
      },
      include: {
        doctor: true,
        items: true,
      },
      orderBy: { issuedAt: 'desc' },
    });

    prescriptions.forEach((rx) => {
      rx.items.forEach((item, idx) => {
        const medId = `RX-MED-${rx.id}-${idx + 1}`;
        if (!activeMeds.some((m) => m.name.toLowerCase() === item.medicineName.toLowerCase())) {
          const isTwiceDaily = item.frequency.toLowerCase().includes('twice');
          const isThriceDaily = item.frequency.toLowerCase().includes('three') || item.frequency.toLowerCase().includes('thrice');
          const times = isThriceDaily
            ? ['08:00 AM', '01:30 PM', '09:00 PM']
            : isTwiceDaily
            ? ['08:30 AM', '08:30 PM']
            : ['09:00 AM'];

          activeMeds.push({
            id: medId,
            name: item.medicineName,
            dosage: item.dosage.replace(/[^0-9.]/g, '') || item.dosage,
            unit: item.dosage.toLowerCase().includes('mg') ? 'mg' : item.unit || 'tablet',
            frequency: item.frequency,
            route: item.route || 'Oral',
            times,
            startDate: rx.issuedAt.toISOString(),
            endDate: rx.validUntil ? rx.validUntil.toISOString() : null,
            prescribedBy: rx.doctor.fullName,
            hospital: rx.doctor.hospital || 'Apollo Multispeciality Hospitals',
            purpose: item.instructions || 'Prescribed clinical therapy',
            instructions: `${item.instructions || 'Take as directed'} (${item.foodInstruction || 'After Food'})`,
            foodInstruction: item.foodInstruction || 'After Food',
            status: 'Active',
            stockRemaining: (item.durationDays || 5) * (isThriceDaily ? 3 : isTwiceDaily ? 2 : 1),
            totalStock: (item.durationDays || 5) * (isThriceDaily ? 3 : isTwiceDaily ? 2 : 1),
            reminderEnabled: true,
            sourcePrescriptionId: rx.id,
            notes: `From Doctor Prescription ${rx.id}`,
          });

          times.forEach((t, tIdx) => {
            todayDoses.push({
              id: `DOSE-${medId}-${tIdx + 1}`,
              medicineId: medId,
              medicineName: `${item.medicineName} (${item.dosage})`,
              dosage: item.dosage,
              scheduledTime: t,
              actualTime: null,
              date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
              status: 'Upcoming',
            });
          });
        }
      });
    });

    return {
      medications: activeMeds,
      todayDoses,
    };
  }

  /**
   * Create patient medication schedule in MySQL
   */
  static async createPatientMedication(userId: string, role: Role, data: any) {
    let patientId = data.patientId;

    if (role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({ where: { userId } });
      if (!patient) throw new AppError('Patient profile not found', 404);
      patientId = patient.id;
    }

    if (!patientId) {
      const firstPatient = await prisma.patient.findFirst();
      if (!firstPatient) throw new AppError('Patient required', 400);
      patientId = firstPatient.id;
    }

    const doseTimes = Array.isArray(data.doseTimes || data.times)
      ? JSON.stringify(data.doseTimes || data.times)
      : JSON.stringify(['08:00 AM', '08:00 PM']);

    return prisma.patientMedication.create({
      data: {
        patientId,
        medicineId: data.medicineId || null,
        name: data.name,
        dosage: data.dosage || '500',
        unit: data.unit || 'mg',
        frequency: data.frequency || 'Twice daily',
        route: data.route || 'Oral',
        startDate: data.startDate ? new Date(data.startDate) : new Date(),
        endDate: data.endDate ? new Date(data.endDate) : null,
        prescribedBy: data.prescribedBy || data.doctor || 'Dr. Rajesh Varma',
        hospital: data.hospital || 'Apollo Multispeciality Hospitals',
        prescriptionNo: data.prescriptionNo || `RX-${Math.floor(1000 + Math.random() * 9000)}`,
        instructions: data.instructions || 'Take after food with warm water',
        foodInstruction: data.foodInstruction || 'After Food',
        doseTimes,
        status: data.status ? data.status.toLowerCase() : 'active',
        totalDoses: data.totalDoses || data.totalStock || 30,
        takenDoses: data.takenDoses || 0,
        skippedDoses: data.skippedDoses || 0,
        remainingDoses: data.remainingDoses || data.stockRemaining || 30,
      },
    });
  }

  /**
   * Record Dose Taken / Skipped in MySQL
   */
  static async recordDoseLog(userId: string, role: Role, data: { doseId?: string; medicineId: string; status: 'taken' | 'skipped' | 'upcoming'; skipReason?: string }) {
    // Find target patient medication
    const med = await prisma.patientMedication.findFirst({
      where: {
        OR: [{ id: data.medicineId }, { name: { contains: data.medicineId } }],
      },
    });

    if (!med) {
      throw new AppError('Medication record not found', 404);
    }

    // Verify authorization for this patient
    if (role === Role.DOCTOR || role === Role.NURSE) {
      await ClinicalAuthService.assertPatientAccess(
        { id: userId, role },
        med.patientId,
        { isWrite: true, healthShareScopes: ['Medication History', 'Prescriptions'] }
      );
    } else {
      await CaregiverService.validateCaregiverAccess(userId, role, med.patientId, {
        requiredScope: 'meds',
        isWrite: true,
      });
    }

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    // Check for existing log today
    const existingLog = await prisma.doseLog.findFirst({
      where: {
        patientMedicationId: med.id,
        createdAt: { gte: todayStart },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Undo / reset to upcoming
    if (data.status === 'upcoming') {
      if (existingLog) {
        await prisma.$transaction(async (tx) => {
          await tx.doseLog.delete({ where: { id: existingLog.id } });
          if (existingLog.status === 'taken') {
            await tx.patientMedication.update({
              where: { id: med.id },
              data: {
                takenDoses: { decrement: Math.min(med.takenDoses, 1) },
                remainingDoses: { increment: 1 },
              },
            });
          } else if (existingLog.status === 'skipped') {
            await tx.patientMedication.update({
              where: { id: med.id },
              data: { skippedDoses: { decrement: Math.min(med.skippedDoses, 1) } },
            });
          }
        });
      }
      return { id: existingLog?.id || data.doseId, status: 'upcoming' };
    }

    // Handle duplicate take requests cleanly
    if (existingLog && existingLog.status === data.status && data.status === 'taken') {
      return existingLog;
    }

    // Create new DoseLog entry
    const log = await prisma.doseLog.create({
      data: {
        patientId: med.patientId,
        patientMedicationId: med.id,
        doseTime: nowTime,
        status: data.status,
        takenAt: data.status === 'taken' ? nowTime : null,
        skippedReason: data.skipReason || null,
      },
    });

    // Increment / decrement dose counts safely
    const isNewTake = data.status === 'taken' && (!existingLog || existingLog.status !== 'taken');
    const isNewSkip = data.status === 'skipped' && (!existingLog || existingLog.status !== 'skipped');

    if (isNewTake || isNewSkip) {
      await prisma.patientMedication.update({
        where: { id: med.id },
        data: {
          ...(isNewTake && {
            takenDoses: { increment: 1 },
            remainingDoses: { decrement: Math.min(med.remainingDoses, 1) },
          }),
          ...(isNewSkip && {
            skippedDoses: { increment: 1 },
          }),
        },
      });
    }

    return log;
  }

  /**
   * Get real DoseLog history from MySQL
   */
  static async getDoseHistory(userId: string, role: Role, patientIdQuery?: string, days = 30) {
    let patientId = patientIdQuery;
    if (role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({ where: { userId } });
      if (!patient) throw new AppError('Patient profile not found', 404);
      patientId = patient.id;
    } else if (role === Role.CAREGIVER && patientIdQuery) {
      await CaregiverService.validateCaregiverAccess(userId, role, patientIdQuery);
    }
    if (!patientId) return [];

    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return prisma.doseLog.findMany({
      where: { patientId, logDate: { gte: since } },
      include: {
        patientMedication: {
          select: { id: true, name: true, dosage: true, unit: true, frequency: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /**
   * Update Patient Medication (ownership-checked)
   */
  static async updatePatientMedication(id: string, data: any, userId: string, role: Role) {
    const existing = await prisma.patientMedication.findUnique({ where: { id } });
    if (!existing) throw new AppError('Medication record not found', 404);
    if (role === Role.DOCTOR || role === Role.NURSE) {
      await ClinicalAuthService.assertPatientAccess(
        { id: userId, role },
        existing.patientId,
        { isWrite: true, healthShareScopes: ['Medication History', 'Prescriptions'] }
      );
    } else {
      await CaregiverService.validateCaregiverAccess(userId, role, existing.patientId, {
        requiredScope: 'meds',
        isWrite: true,
      });
    }

    return prisma.patientMedication.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.dosage !== undefined && { dosage: data.dosage }),
        ...(data.unit !== undefined && { unit: data.unit }),
        ...(data.frequency !== undefined && { frequency: data.frequency }),
        ...(data.status !== undefined && { status: String(data.status).toLowerCase() }),
        ...(data.instructions !== undefined && { instructions: data.instructions }),
        ...(data.purpose !== undefined && { purpose: data.purpose }),
        ...(data.notes !== undefined && { notes: data.notes }),
        ...(data.refillReminder !== undefined && { refillReminder: Boolean(data.refillReminder) }),
        ...(data.remainingDoses !== undefined && { remainingDoses: Number(data.remainingDoses) }),
      },
    });
  }

  /**
   * Delete Patient Medication (ownership-checked)
   */
  static async deletePatientMedication(id: string, userId: string, role: Role) {
    const existing = await prisma.patientMedication.findUnique({ where: { id } });
    if (!existing) throw new AppError('Medication record not found', 404);
    if (role === Role.DOCTOR || role === Role.NURSE) {
      await ClinicalAuthService.assertPatientAccess(
        { id: userId, role },
        existing.patientId,
        { isWrite: true, healthShareScopes: ['Medication History', 'Prescriptions'] }
      );
    } else {
      await CaregiverService.validateCaregiverAccess(userId, role, existing.patientId, {
        requiredScope: 'meds',
        isWrite: true,
      });
    }

    return prisma.patientMedication.delete({
      where: { id },
    });
  }

  /**
   * Create medicine in catalog
   */
  static async createMedicine(data: CreateMedicineDTO) {
    return prisma.medicine.create({
      data: {
        name: data.name,
        genericName: data.genericName || null,
        category: data.category || null,
        manufacturer: data.manufacturer || null,
        dosage: data.dosage || null,
        unit: data.unit || 'tablet',
        stockQuantity: data.stockQuantity || 0,
        unitPrice: data.unitPrice || 0,
        expiryDate: data.expiryDate ? new Date(data.expiryDate) : null,
      },
    });
  }

  /**
   * Get Medication Adherence Trends & Summaries for a patient
   */
  static async getAdherenceTrends(userId: string, role: Role, patientIdQuery?: string) {
    let patientId = patientIdQuery;

    if (role === Role.CAREGIVER) {
      if (patientIdQuery) {
        await CaregiverService.validateCaregiverAccess(userId, role, patientIdQuery);
        patientId = patientIdQuery;
      } else {
        const wards = await CaregiverService.getWards(userId, role);
        if (wards && wards.length > 0) patientId = wards[0].id;
      }
    } else if (role === Role.PATIENT) {
      const patient = await prisma.patient.findUnique({ where: { userId } });
      if (!patient) throw new AppError('Patient profile not found', 404);
      if (patientIdQuery && patientIdQuery !== patient.id) {
        throw new AppError('You are not authorized to view another patient\'s adherence', 403);
      }
      patientId = patient.id;
    } else if (!patientId) {
      const firstPatient = await prisma.patient.findFirst();
      if (firstPatient) patientId = firstPatient.id;
    }

    if (!patientId) throw new AppError('Patient ID is required', 400);

    // 1. Fetch PatientMedication and DoseLog records
    const patientMeds = await prisma.patientMedication.findMany({
      where: { patientId },
      include: {
        doseLogs: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    const doseLogs = await prisma.doseLog.findMany({
      where: { patientId },
      orderBy: { createdAt: 'asc' },
    });

    // 2. Query last recorded vital date
    const latestVital = await prisma.vital.findFirst({
      where: { patientId },
      orderBy: { recordedAt: 'desc' },
      select: { recordedAt: true },
    });

    // 3. Compute Adherence Metrics
    let totalScheduledDoses = 0;
    let totalTakenDoses = 0;
    let totalMissedDoses = 0;

    patientMeds.forEach((pm) => {
      totalScheduledDoses += pm.totalDoses || 0;
      totalTakenDoses += pm.takenDoses || 0;
      totalMissedDoses += pm.skippedDoses || 0;
    });

    if (doseLogs.length > 0) {
      const logTaken = doseLogs.filter((l) => l.status === 'taken').length;
      const logMissed = doseLogs.filter((l) => l.status === 'skipped' || l.status === 'missed').length;
      if (logTaken > totalTakenDoses) totalTakenDoses = logTaken;
      if (logMissed > totalMissedDoses) totalMissedDoses = logMissed;
      if (totalTakenDoses + totalMissedDoses > totalScheduledDoses) {
        totalScheduledDoses = totalTakenDoses + totalMissedDoses;
      }
    }

    const remainingOrIncomplete = Math.max(0, totalScheduledDoses - (totalTakenDoses + totalMissedDoses));
    const totalIncompleteDoses = remainingOrIncomplete;

    const adherencePercentage = totalScheduledDoses > 0
      ? Math.min(100, Math.round((totalTakenDoses / totalScheduledDoses) * 100))
      : 0;

    // Group logs by Date/Day over time for time-series graph
    const dailyMap = new Map<string, { date: string; label: string; scheduled: number; taken: number; missed: number; incomplete: number; adherencePct: number; status: string }>();

    doseLogs.forEach((l) => {
      const dateKey = l.createdAt.toISOString().split('T')[0];
      const dateLabel = new Date(l.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

      if (!dailyMap.has(dateKey)) {
        dailyMap.set(dateKey, {
          date: dateKey,
          label: dateLabel,
          scheduled: 0,
          taken: 0,
          missed: 0,
          incomplete: 0,
          adherencePct: 0,
          status: 'PENDING',
        });
      }

      const entry = dailyMap.get(dateKey)!;
      entry.scheduled += 1;
      if (l.status === 'taken') entry.taken += 1;
      else if (l.status === 'skipped' || l.status === 'missed') entry.missed += 1;
      else entry.incomplete += 1;
    });

    const timeSeries = Array.from(dailyMap.values()).map((entry) => {
      const pct = entry.scheduled > 0 ? Math.round((entry.taken / entry.scheduled) * 100) : 0;
      let status = 'PENDING';
      if (entry.scheduled > 0) {
        if (entry.taken === entry.scheduled) status = 'TAKEN';
        else if (entry.taken === 0 && entry.missed > 0) status = 'MISSED';
        else if (entry.taken > 0 && entry.taken < entry.scheduled) status = 'INCOMPLETE';
      }
      return {
        ...entry,
        adherencePct: pct,
        status,
      };
    });

    return {
      summary: {
        adherencePercentage,
        totalScheduledDoses,
        totalTakenDoses,
        totalMissedDoses,
        totalIncompleteDoses,
        lastRecordedVitalDate: latestVital?.recordedAt ? latestVital.recordedAt.toISOString() : null,
      },
      timeSeries,
      hasData: totalScheduledDoses > 0 || doseLogs.length > 0,
    };
  }
}
