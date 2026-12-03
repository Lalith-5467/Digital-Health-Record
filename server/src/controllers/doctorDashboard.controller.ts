import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { AppointmentStatus, ConsultationStatus, Role } from '@prisma/client';
import { ClinicalAuthService } from '../services/clinicalAuth.service';

export const getDashboardData = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Resolve authenticated doctor strictly from JWT userId or hospital-scoped Admin target
    const requestedDoctorId =
      typeof req.query.doctorId === 'string' && req.query.doctorId.trim()
        ? req.query.doctorId.trim()
        : undefined;

    let doctor = req.user?.id
      ? await prisma.doctor.findUnique({
          where: { userId: req.user.id },
          include: { user: true },
        })
      : null;

    if (!doctor && req.user?.role === Role.ADMIN) {
      const managedHospitalId = await ClinicalAuthService.resolveManagedHospitalId(req.user);
      if (!managedHospitalId) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: Hospital Admin must be assigned to a hospital to access doctor dashboard views',
        });
      }
      doctor = await prisma.doctor.findFirst({
        where: {
          hospitalId: managedHospitalId,
          ...(requestedDoctorId ? { id: requestedDoctorId } : {}),
        },
        include: { user: true },
      });
    } else if (!doctor && req.user?.role === Role.SUPER_ADMIN) {
      doctor = await prisma.doctor.findFirst({
        where: requestedDoctorId ? { id: requestedDoctorId } : undefined,
        include: { user: true },
      });
    }

    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Doctor profile not found' });
    }

    // Calculate today's boundaries (start of day to end of day)
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    // 1. Fetch Today's Appointments
    const todayAppointments = await prisma.appointment.findMany({
      where: {
        doctorId: doctor.id,
        appointmentDate: {
          gte: startOfToday,
          lte: endOfToday
        }
      },
      include: {
        patient: {
          include: { vitals: { orderBy: { recordedAt: 'desc' }, take: 1 } },
        },
        consultation: true
      },
      orderBy: {
        slotTime: 'asc'
      }
    });

    // 2. Fetch Active Consultations
    const activeConsultations = await prisma.consultation.findMany({
      where: {
        doctorId: doctor.id,
        status: ConsultationStatus.IN_PROGRESS,
        // Active consultations might have started today, or we just rely on status.
      },
      include: {
        patient: {
          include: { vitals: { orderBy: { recordedAt: 'desc' }, take: 1 } },
        },
        appointment: true
      }
    });

    // 3. Calculate Statistics
    let confirmedAppointmentsCount = 0;
    let pendingAppointmentsCount = 0;
    let completedAppointmentsCount = 0;
    let totalPatientsSet = new Set<string>();

    todayAppointments.forEach(apt => {
      if (apt.status === AppointmentStatus.CONFIRMED) confirmedAppointmentsCount++;
      if (apt.status === AppointmentStatus.PENDING) pendingAppointmentsCount++;
      if (apt.status === AppointmentStatus.COMPLETED) completedAppointmentsCount++;
      totalPatientsSet.add(apt.patientId);
    });

    const statistics = {
      todayAppointments: todayAppointments.length,
      confirmedAppointments: confirmedAppointmentsCount,
      pendingAppointments: pendingAppointmentsCount,
      completedAppointments: completedAppointmentsCount,
      activeConsultations: activeConsultations.length,
      totalPatients: totalPatientsSet.size
    };

    // 4. Format Today's Schedule and Active Queue
    const activeQueueIds = new Set<string>();
    
    const formatLatestVital = (vitals?: any[]) => {
      const v = vitals?.[0];
      if (!v) return 'No vitals recorded';
      const parts = [
        v.systolicBp && v.diastolicBp ? `BP ${v.systolicBp}/${v.diastolicBp}` : '',
        v.heartRate ? `HR ${v.heartRate}` : '',
        v.oxygenSaturation ? `SpO2 ${v.oxygenSaturation}%` : '',
      ].filter(Boolean);
      return parts.length > 0 ? parts.join(' • ') : 'No vitals recorded';
    };

    // Add IN_PROGRESS consultations to active queue
    const formattedQueue = activeConsultations.map(consult => {
      activeQueueIds.add(consult.appointmentId);
      
      const dob = consult.patient.dateOfBirth;
      const age = dob ? new Date().getFullYear() - dob.getFullYear() : 0;
      
      return {
        id: consult.appointmentId,
        patientId: consult.patientId,
        patientName: consult.patient.fullName,
        age,
        gender: consult.patient.gender || 'Unknown',
        time: consult.appointment.slotTime,
        date: new Date(consult.appointment.appointmentDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        type: consult.appointment.type === 'VIDEO' ? 'Tele-Consultation' : 'OPD In-Clinic',
        status: 'In Consultation',
        reason: consult.appointment.reason || 'Consultation',
        isTele: consult.appointment.type === 'VIDEO',
        vitals: formatLatestVital((consult.patient as any).vitals),
        statusColor: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
      };
    });

    // Add CONFIRMED appointments to active queue
    const formattedSchedule = todayAppointments.map((apt) => {
      const dob = apt.patient.dateOfBirth;
      const age = dob ? new Date().getFullYear() - dob.getFullYear() : 0;
      
      const isQueueItem = apt.status === AppointmentStatus.CONFIRMED && !activeQueueIds.has(apt.id);
      
      const statusLabel = apt.status === AppointmentStatus.PENDING ? 'Waiting in Clinic' :
                          apt.status === AppointmentStatus.CONFIRMED ? 'Confirmed' :
                          apt.status === AppointmentStatus.COMPLETED ? 'Completed' :
                          apt.status === AppointmentStatus.CANCELLED ? 'Cancelled' : apt.status;
      
      const statusColor = apt.status === AppointmentStatus.CONFIRMED ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30' : 
                          apt.status === AppointmentStatus.PENDING ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30' :
                          apt.status === AppointmentStatus.COMPLETED ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' :
                          'bg-slate-500/15 text-slate-600 border-slate-500/30';

      const formattedApt = {
        id: apt.id,
        patientId: apt.patientId,
        patientName: apt.patient.fullName,
        age,
        gender: apt.patient.gender || 'Unknown',
        time: apt.slotTime,
        date: new Date(apt.appointmentDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        type: apt.type === 'VIDEO' ? 'Tele-Consultation' : 'OPD In-Clinic',
        status: statusLabel,
        reason: apt.reason || 'Checkup',
        isTele: apt.type === 'VIDEO',
        vitals: formatLatestVital((apt.patient as any).vitals), 
        statusColor: statusColor
      };

      if (isQueueItem) {
        formattedQueue.push(formattedApt);
      }

      return formattedApt;
    });

    res.status(200).json({
      success: true,
      data: {
        doctor: {
          id: doctor.id,
          name: doctor.fullName,
          email: doctor.user.email
        },
        statistics,
        todaySchedule: formattedSchedule,
        activeQueue: formattedQueue
      }
    });
  } catch (error) {
    console.error('Doctor Dashboard API Error:', error);
    next(error);
  }
};
