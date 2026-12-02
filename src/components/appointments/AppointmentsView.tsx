import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { PageHeader } from '../ui/PageHeader';
import {
  Calendar,
  Clock,
  Video,
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  Eye,
  RefreshCw,
  Bell,
  Star,
  MapPin,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  UserCheck,
  Building2,
  CalendarCheck2,
  ChevronRight,
  AlertCircle,
  X
} from 'lucide-react';
import type { Appointment, Doctor } from './appointmentsData';
import { BookingModal } from './BookingModal';
import { DoctorProfileDrawer } from './DoctorProfileDrawer';
import { AppointmentDetailsDrawer } from './AppointmentDetailsDrawer';
import { CalendarViewModal } from './CalendarViewModal';
import { RescheduleModal } from './RescheduleModal';
import { CancelConfirmModal } from './CancelConfirmModal';
import { ReminderModal } from './ReminderModal';
import { appointmentApi, reminderApi } from '../../services/dhrApis';
import { socketService } from '../../services/socketService';
import { teleConsultationService } from '../../services/teleConsultationService';
import { useLanguage } from '../../context/LanguageContext';

interface UserProfile {
  name: string;
  email: string;
  role: string;
  abhaId: string;
  bloodGroup: string;
  age: number;
}

interface AppointmentsViewProps {
  user?: UserProfile;
  onNavigate: (page: string) => void;
}

const calculateTimeLeft = (apt?: Appointment | null) => {
  if (!apt) return { hours: 0, minutes: 0, seconds: 0, formatted: '00h : 00m : 00s', isReady: false, hasFutureTime: false };

  let targetMs = apt.timestamp;
  if (!targetMs || isNaN(targetMs)) {
    try {
      const parsed = new Date(`${apt.date} ${apt.time}`).getTime();
      if (!isNaN(parsed)) targetMs = parsed;
    } catch { }
  }

  if (!targetMs) return { hours: 0, minutes: 0, seconds: 0, formatted: '00h : 00m : 00s', isReady: true, hasFutureTime: false };

  const diff = targetMs - Date.now();
  if (diff <= 0) {
    return { hours: 0, minutes: 0, seconds: 0, formatted: '00h : 00m : 00s', isReady: true, hasFutureTime: false };
  }

  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const formatted = days > 0
    ? `${days}d : ${String(hours).padStart(2, '0')}h : ${String(minutes).padStart(2, '0')}m`
    : `${String(hours).padStart(2, '0')}h : ${String(minutes).padStart(2, '0')}m : ${String(seconds).padStart(2, '0')}s`;

  return { hours, minutes, seconds, formatted, isReady: false, hasFutureTime: true };
};

export const AppointmentsView: React.FC<AppointmentsViewProps> = ({
  user: _user,
  onNavigate,
}) => {
  const { t } = useLanguage();
  const [_loading, setLoading] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // APPOINTMENTS & DOCTORS STATE (Live from MySQL)
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);

  const nextAppointment = useMemo(() => {
    return appointments.find(
      (a) => a.status === 'Confirmed' || a.status === 'Starting Soon' || a.status === 'Ready to Join'
    );
  }, [appointments]);

  // TAB & SEARCH STATES
  const [activeTab, setActiveTab] = useState<'upcoming' | 'past' | 'cancelled'>('upcoming');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<'all' | 'video' | 'in-person'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // MODAL & DRAWER STATES
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [selectedDoctorForBooking, setSelectedDoctorForBooking] = useState<Doctor | null>(null);
  const [doctorDrawerTarget, setDoctorDrawerTarget] = useState<Doctor | null>(null);
  const [detailDrawerTarget, setDetailDrawerTarget] = useState<Appointment | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [reminderTarget, setReminderTarget] = useState<Appointment | null>(null);

  // PENDING APPOINTMENT REQUESTS FROM PRESC SCAN
  const [pendingRequests, setPendingRequests] = useState<any[]>([]);
  const [declineConfirmTarget, setDeclineConfirmTarget] = useState<any | null>(null);
  const [pendingDetailTarget, setPendingDetailTarget] = useState<any | null>(null);

  const loadDoctors = async () => {
    try {
      const res = await appointmentApi.getDoctors();
      if (res?.data && Array.isArray(res.data)) {
        const mapped: Doctor[] = res.data.map((d: any) => ({
          id: d.id,
          name: d.fullName,
          speciality: d.speciality || 'General Physician',
          experienceYears: Number(d.experienceYears) || 0,
          hospital: d.hospital || 'Medical Center',
          rating: Number(d.rating) || 4.8,
          reviewCount: Number(d.reviewCount) || 0,
          consultationCount: Number(d.consultationCount) || 0,
          fee: Number(d.onlineFee || d.consultationFee) || 500,
          photoUrl: d.photoUrl || '',
          availability: 'Available Today' as Doctor['availability'],
          languages: d.languagesJson ? (() => { try { return JSON.parse(d.languagesJson); } catch { return ['English']; } })() : ['English'],
          gender: (d.gender || 'Male') as Doctor['gender'],
          about: d.about || 'Verified specialist.',
        }));
        setDoctors(mapped);
      }
    } catch {
      setDoctors([]);
    }
  };

  const resolveDoctorForAppointment = (apt: Appointment): Doctor => {
    const found = doctors.find((d) => d.id === apt.doctorId || d.name === apt.doctorName);
    if (found) return found;
    return {
      id: apt.doctorId,
      name: apt.doctorName,
      speciality: apt.speciality,
      experienceYears: 0,
      hospital: apt.hospital,
      rating: 4.8,
      reviewCount: 0,
      consultationCount: 0,
      fee: apt.fee,
      photoUrl: apt.doctorPhoto,
      availability: 'Available Today',
      languages: ['English'],
      gender: 'Male',
      about: `${apt.speciality} at ${apt.hospital}`,
    };
  };

  const loadRequests = async () => {
    try {
      const res = await reminderApi.getReminders();
      const list = Array.isArray(res?.data) ? res.data : [];
      const pending = list
        .filter((r: any) => r.followUpStatus === 'Pending')
        .map((r: any) => ({
          ...r,
          date: r.followUpDate
            ? new Date(r.followUpDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
            : r.startDate
              ? new Date(r.startDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
              : 'Scheduled',
          time: r.scheduledTime || '10:00 AM',
        }));
      setPendingRequests(pending);
    } catch {
      setPendingRequests([]);
    }
  };

  const fetchLiveAppointments = async () => {
    try {
      const res = await appointmentApi.getAppointments();
      if (res && Array.isArray(res.data)) {
        const mapped: Appointment[] = res.data.map((item: any) => {
          const docPhoto = item.doctor?.photoUrl || '';
          const dObj = new Date(item.appointmentDate);
          const cancellationTimestamp = item.updatedAt ? new Date(item.updatedAt) : new Date();
          const cancellationDateStr = !isNaN(cancellationTimestamp.getTime())
            ? cancellationTimestamp.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
            : new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

          return {
            id: item.id,
            doctorId: item.doctorId,
            doctorName: item.doctor?.fullName || 'Assigned Doctor',
            doctorPhoto: docPhoto,
            speciality: item.doctor?.speciality || 'General Physician',
            date: isNaN(dObj.getTime())
              ? new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
              : dObj.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
            time: item.slotTime || '10:30 AM',
            timestamp: !isNaN(dObj.getTime()) ? dObj.getTime() : Date.now(),
            type: item.type === 'VIDEO' ? 'Video' : 'In-Person',
            status: item.status === 'CANCELLED' ? 'Cancelled' : item.status === 'COMPLETED' ? 'Completed' : 'Confirmed',
            hospital: item.doctor?.hospital || 'Medical Center',
            fee: Number(item.fee) || 500,
            meetingLink: item.meetingLink,
            notes: item.notes,
            cancellationDate: item.status === 'CANCELLED' ? (item.cancellationDate || cancellationDateStr) : undefined,
            cancellationReason: item.cancellationReason || undefined,
          };
        });
        setAppointments(mapped);
      }
    } catch (err) {
      console.error('Failed to load appointments from database:', err);
      setAppointments([]);
    } finally {
      setLoading(false);
    }
  };

  // COUNTDOWN TIMER STATE
  const [timeLeft, setTimeLeft] = useState(() => calculateTimeLeft(null));

  // Load from MySQL Backend API on mount
  useEffect(() => {
    loadDoctors();
    loadRequests();
    fetchLiveAppointments();

    // Check if user clicked "Book" on doctor from landing page prior to login
    const pendingDoc = localStorage.getItem('pending_booking_doctor');
    if (pendingDoc) {
      try {
        const parsed = JSON.parse(pendingDoc);
        if (parsed && parsed.name) {
          setSelectedDoctorForBooking(parsed);
          setBookingModalOpen(true);
        }
      } catch { }
      localStorage.removeItem('pending_booking_doctor');
    }

    const handleUpdate = () => {
      loadRequests();
      fetchLiveAppointments();
    };
    window.addEventListener('health_workflow_updated', handleUpdate);
    const unsubAppointments = socketService.subscribeToAppointmentEvents(() => {
      fetchLiveAppointments();
    });

    return () => {
      window.removeEventListener('health_workflow_updated', handleUpdate);
      unsubAppointments();
    };
  }, []);

  // Real-time Countdown timer tick synced with real appointment date/time
  useEffect(() => {
    if (!nextAppointment) return;

    const tick = () => {
      setTimeLeft(calculateTimeLeft(nextAppointment));
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [nextAppointment]);

  // Toast Helper
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleAcceptFollowUp = async (id: string) => {
    const target = pendingRequests.find((r) => r.id === id);
    const docName = target?.doctorName || 'Attending Physician';

    try {
      await reminderApi.updateFollowUpStatus(id, 'Accepted');
      await Promise.all([loadRequests(), fetchLiveAppointments()]);
      window.dispatchEvent(new Event('health_workflow_updated'));
      showToast(`✓ Appointment confirmed\nYour appointment with ${docName} has been confirmed.`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to confirm follow-up appointment');
    }
  };

  const handleDeclineFollowUpConfirm = async (id: string) => {
    try {
      await reminderApi.updateFollowUpStatus(id, 'Declined');
      await loadRequests();
      window.dispatchEvent(new Event('health_workflow_updated'));
      showToast('Appointment declined\nThe appointment request has been declined.');
    } catch (err: any) {
      showToast(err?.message || 'Failed to decline appointment request');
    }
  };

  const handleConfirmNewBooking = async (newApt: Partial<Appointment>): Promise<boolean> => {
    try {
      let appointmentDateIso = new Date().toISOString();
      if (newApt.date) {
        const parsed = new Date(newApt.date);
        if (!isNaN(parsed.getTime())) {
          const yyyy = parsed.getFullYear();
          const mm = String(parsed.getMonth() + 1).padStart(2, '0');
          const dd = String(parsed.getDate()).padStart(2, '0');
          appointmentDateIso = `${yyyy}-${mm}-${dd}T12:00:00.000Z`;
        }
      }

      if (!newApt.doctorId) {
        showToast('Please select a valid specialist before booking.');
        return false;
      }

      const res = await appointmentApi.createAppointment({
        doctorId: newApt.doctorId,
        appointmentDate: appointmentDateIso,
        slotTime: newApt.time || '10:30 AM',
        type: newApt.type === 'In-Person' ? 'IN_PERSON' : 'VIDEO',
        reason: newApt.reason || 'General Consultation',
      });

      if (res && res.data) {
        await fetchLiveAppointments();
        window.dispatchEvent(new Event('health_workflow_updated'));
        window.dispatchEvent(new Event('notifications_updated'));
        showToast(`✓ Appointment booked with ${newApt.doctorName || 'doctor'}`);
        return true;
      }
      return false;
    } catch (e: any) {
      console.error('Failed to sync appointment with backend', e);
      showToast(`❌ Booking Failed: ${e?.message || 'Server error occurred'}`);
      return false;
    }
  };

  const handleConfirmReschedule = async (aptId: string, newDate: string, newTime: string) => {
    try {
      await appointmentApi.updateAppointment(aptId, {
        appointmentDate: new Date(newDate).toISOString(),
        slotTime: newTime,
      });
      await fetchLiveAppointments();
      window.dispatchEvent(new Event('health_workflow_updated'));
      showToast('✓ Appointment rescheduled successfully');
    } catch (err: any) {
      showToast(err?.message || 'Failed to reschedule appointment');
    }
  };

  const handleConfirmCancel = async (aptId: string, reason: string) => {
    try {
      const res = await appointmentApi.cancelAppointment(aptId, reason);
      const cancellationDateStr = res?.data?.updatedAt
        ? new Date(res.data.updatedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        : new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

      await fetchLiveAppointments();

      setAppointments((prev) =>
        prev.map((apt) => {
          if (apt.id === aptId) {
            return {
              ...apt,
              status: 'Cancelled' as const,
              cancellationDate: cancellationDateStr,
              cancellationReason: reason,
            };
          }
          return apt;
        })
      );
      window.dispatchEvent(new Event('health_workflow_updated'));
      showToast('✓ Appointment cancelled');
    } catch (err: any) {
      console.error('Failed to cancel appointment on backend:', err);
      showToast(`❌ Cancellation Failed: ${err?.message || 'Could not cancel appointment'}`);
    }
  };

  const handleSaveReminder = async (aptId: string, offset: string) => {
    const target = appointments.find((a) => a.id === aptId);
    if (!target) return;
    try {
      await reminderApi.createReminder({
        title: `Appointment with ${target.doctorName}`,
        type: 'APPOINTMENT',
        scheduledTime: target.time || '10:00 AM',
        frequency: 'Once',
        startDate: new Date(target.timestamp || Date.now()).toISOString(),
        notes: `Reminder set for ${offset} before ${target.type} consultation at ${target.hospital}`,
        doctorName: target.doctorName,
        clinicName: target.hospital,
        priority: 'Important',
      });
      setAppointments((prev) =>
        prev.map((apt) => (apt.id === aptId ? { ...apt, reminderOffset: offset } : apt))
      );
      window.dispatchEvent(new Event('notifications_updated'));
      showToast(`✓ Reminder saved to database (${offset})`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to save appointment reminder');
    }
  };

  // COUNTS
  const upcomingCount = appointments.filter(
    (a) => a.status === 'Confirmed' || a.status === 'Starting Soon' || a.status === 'Ready to Join'
  ).length;
  const completedCount = appointments.filter((a) => a.status === 'Completed').length;
  const cancelledCount = appointments.filter((a) => a.status === 'Cancelled').length;
  const thisMonthCount = useMemo(() => {
    const now = new Date();
    return appointments.filter((a) => {
      const d = new Date(a.timestamp);
      return !isNaN(d.getTime()) && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;
  }, [appointments]);

  // FILTERED LIST
  const filteredAppointments = appointments.filter((apt) => {
    if (activeTab === 'upcoming') {
      const isUpcoming = apt.status === 'Confirmed' || apt.status === 'Starting Soon' || apt.status === 'Ready to Join';
      if (!isUpcoming) return false;
    } else if (activeTab === 'past') {
      if (apt.status !== 'Completed') return false;
    } else if (activeTab === 'cancelled') {
      if (apt.status !== 'Cancelled') return false;
    }

    if (selectedTypeFilter === 'video' && apt.type !== 'Video') return false;
    if (selectedTypeFilter === 'in-person' && apt.type !== 'In-Person') return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchDoc = apt.doctorName.toLowerCase().includes(q);
      const matchSpec = apt.speciality.toLowerCase().includes(q);
      const matchHosp = apt.hospital.toLowerCase().includes(q);
      if (!matchDoc && !matchSpec && !matchHosp) return false;
    }
    return true;
  });

  // nextAppointment derived above via useMemo

  return (
    <div className="max-w-7xl mx-auto space-y-7 animate-in fade-in duration-300 pb-16 font-sans">
      {/* TOAST NOTIFICATION */}
      <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center pointer-events-none select-none max-w-md w-full px-4">
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -16, scale: 0.96 }}
              className="pointer-events-auto select-auto bg-[#00a896] text-white px-5 py-3 rounded-2xl shadow-2xl font-bold text-xs flex items-center gap-2 border border-teal-300/30"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{toastMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 1. PAGE HEADER */}
      <PageHeader
        title={t('apt.title', 'Appointments')}
        subtitle={t('apt.subtitle', 'Manage doctor consultations, tele-health sessions & clinic visits.')}
        badgeText="Live Care"
        badgeIcon={<Calendar className="w-3.5 h-3.5" />}
        rightElement={
          <div className="flex items-center gap-2.5 self-stretch sm:self-auto">
            <button
              onClick={() => setCalendarModalOpen(true)}
              className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl font-bold text-xs text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
            >
              <Calendar className="w-4 h-4 text-[#00a896] dark:text-cyan-400" />
              <span>{t('apt.view_calendar', 'View Calendar')}</span>
            </button>

            <button
              onClick={() => {
                setSelectedDoctorForBooking(null);
                setBookingModalOpen(true);
              }}
              className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl font-extrabold text-xs text-white bg-[#00a896] hover:bg-[#00897b] transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('apt.book_new', 'Book Appointment')}</span>
            </button>
          </div>
        }
      />

      {/* 2. NEXT APPOINTMENT HIGHLIGHT HERO CARD */}
      {nextAppointment && (
        <div
          className="rounded-3xl p-6 sm:p-7 shadow-xl relative overflow-hidden flex flex-col md:flex-row items-start md:items-center justify-between gap-6 transition-all duration-300 bg-gradient-to-br from-teal-50/95 via-cyan-50/70 to-emerald-50/90 dark:from-slate-900 dark:via-[#003831] dark:to-slate-900 border border-teal-200/90 dark:border-teal-500/30 text-slate-900 dark:text-white"
        >
          {/* BACKGROUND AMBIENT GLOW */}
          <div className="absolute -top-12 -right-12 w-64 h-64 bg-teal-400/20 dark:bg-teal-400/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-12 -left-12 w-64 h-64 bg-cyan-400/20 dark:bg-cyan-400/10 rounded-full blur-3xl pointer-events-none" />

          <div className="flex items-start gap-4 relative z-10">
            <div className="relative">
              {nextAppointment.doctorPhoto ? (
                <img
                  src={nextAppointment.doctorPhoto}
                  alt={nextAppointment.doctorName}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-[#00a896]/30 dark:border-teal-400/60 shadow-md shrink-0 cursor-pointer hover:scale-105 transition-transform"
                  onClick={() => setDoctorDrawerTarget(resolveDoctorForAppointment(nextAppointment))}
                />
              ) : (
                <div
                  onClick={() => setDoctorDrawerTarget(resolveDoctorForAppointment(nextAppointment))}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-white font-black text-xl flex items-center justify-center border-2 border-[#00a896]/30 shadow-md shrink-0 cursor-pointer hover:scale-105 transition-transform"
                >
                  {nextAppointment.doctorName.charAt(0).toUpperCase()}
                </div>
              )}
              <span className="absolute -bottom-1 -right-1 w-4 h-4 bg-emerald-500 border-2 border-white dark:border-slate-900 rounded-full animate-pulse" title="Doctor Online" />
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 text-[10px] font-extrabold bg-[#00a896]/15 text-[#00796b] dark:bg-teal-400/20 dark:text-teal-200 border border-[#00a896]/30 dark:border-teal-400/40 rounded-full font-mono">
                  Next Appointment
                </span>
                <span className="text-[10px] font-mono font-bold text-teal-700 dark:text-cyan-200 flex items-center gap-1">
                  {nextAppointment.type === 'Video' ? <Video className="w-3 h-3 text-[#00a896] dark:text-cyan-300" /> : <Building2 className="w-3 h-3 text-[#00a896] dark:text-cyan-300" />}
                  {nextAppointment.type} Consultation
                </span>
              </div>
              <h3 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">{nextAppointment.doctorName}</h3>
              <p className="text-xs font-bold text-teal-800 dark:text-teal-200 flex items-center gap-1.5">
                <span>{nextAppointment.speciality}</span>
                <span>•</span>
                <span className="text-slate-600 dark:text-teal-300/80 font-normal">{nextAppointment.hospital}</span>
              </p>

              <div className="flex items-center gap-3 text-xs pt-1.5 font-medium">
                <span className="flex items-center gap-1.5 bg-white/80 dark:bg-white/10 text-slate-700 dark:text-white/90 px-3 py-1 rounded-xl border border-teal-200/70 dark:border-white/10 shadow-xs">
                  <Calendar className="w-3.5 h-3.5 text-[#00a896] dark:text-teal-300" />
                  {nextAppointment.date}
                </span>
                <span className="flex items-center gap-1.5 bg-white/80 dark:bg-white/10 text-teal-900 dark:text-cyan-200 px-3 py-1 rounded-xl border border-teal-200/70 dark:border-white/10 shadow-xs font-mono font-bold">
                  <Clock className="w-3.5 h-3.5 text-[#00a896] dark:text-teal-300" />
                  {nextAppointment.time}
                </span>
              </div>
            </div>
          </div>

          {/* COUNTDOWN & ACTIONS */}
          <div className="self-stretch md:self-auto flex flex-col sm:flex-row md:flex-col items-end justify-between gap-3.5 border-t md:border-t-0 border-teal-200/60 dark:border-teal-700/40 pt-4 md:pt-0 relative z-10">
            {/* LIVE COUNTDOWN DISPLAY */}
            <div className="bg-white/90 dark:bg-slate-950/60 border border-teal-200/90 dark:border-teal-500/30 px-5 py-2.5 rounded-2xl flex items-center gap-3 text-center self-stretch sm:self-auto justify-center shadow-xs backdrop-blur-sm">
              <div>
                <span className="text-[9px] uppercase font-bold text-teal-700 dark:text-teal-300/80 block font-mono">
                  {timeLeft.hasFutureTime ? 'Starts In' : 'Status'}
                </span>
                <div className="font-mono text-base font-extrabold text-teal-900 dark:text-cyan-300">
                  {timeLeft.hasFutureTime ? timeLeft.formatted : 'Confirmed'}
                </div>
              </div>
            </div>

            {/* BUTTONS */}
            <div className="flex items-center gap-2 self-stretch sm:self-auto">
              {nextAppointment.type === 'Video' && (
                <button
                  onClick={() => {
                    teleConsultationService.setPendingDoctorTarget(nextAppointment.doctorId, nextAppointment.reason);
                    onNavigate('video-consultation');
                  }}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl font-extrabold text-xs text-white bg-gradient-to-r from-[#00a896] to-teal-600 hover:from-teal-600 hover:to-teal-700 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md hover:scale-102"
                >
                  <Video className="w-4 h-4 text-white" />
                  <span>Join Consultation</span>
                </button>
              )}
              <button
                onClick={() => setDetailDrawerTarget(nextAppointment)}
                className="px-4 py-2.5 rounded-xl bg-white/90 dark:bg-white/10 hover:bg-white dark:hover:bg-white/20 text-slate-700 dark:text-white text-xs font-bold transition-all cursor-pointer border border-slate-200 dark:border-white/20 shadow-xs"
              >
                View Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. METRIC SUMMARY STAT CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-3xl flex items-center justify-between shadow-xs hover:border-teal-500/30 transition-all">
          <div>
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block font-mono">{t('apt.upcoming', 'Upcoming')}</span>
            <span className="text-2xl font-black text-slate-900 dark:text-white mt-1 block font-mono">{upcomingCount}</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center text-[#00a896] dark:text-teal-400">
            <Calendar className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-3xl flex items-center justify-between shadow-xs hover:border-emerald-500/30 transition-all">
          <div>
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block font-mono">{t('apt.completed', 'Completed')}</span>
            <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block font-mono">{completedCount}</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-3xl flex items-center justify-between shadow-xs hover:border-rose-500/30 transition-all">
          <div>
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block font-mono">{t('apt.cancelled', 'Cancelled')}</span>
            <span className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1 block font-mono">{cancelledCount}</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-600 dark:text-rose-400">
            <XCircle className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-3xl flex items-center justify-between shadow-xs hover:border-purple-500/30 transition-all">
          <div>
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block font-mono">{t('apt.this_month', 'This Month')}</span>
            <span className="text-2xl font-black text-purple-600 dark:text-purple-400 mt-1 block font-mono">{thisMonthCount}</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-600 dark:text-purple-400">
            <Clock className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* PENDING APPOINTMENT REQUESTS */}
      {pendingRequests.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2.5">
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">{t('apt.requests', 'Appointment Requests')}</h3>
            <span className="bg-amber-500 text-white text-xs font-black px-2.5 py-0.5 rounded-full shadow-sm">
              {pendingRequests.length}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {pendingRequests.map((req) => (
              <motion.div
                key={req.id}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 transition-all duration-300 hover:shadow-lg"
              >
                <div className="flex items-center gap-4 w-full min-w-0">
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900 text-amber-600 dark:text-amber-400 shrink-0">
                    <Calendar className="w-6 h-6" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {t('apt.request', 'Appointment Request')}
                      </h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/10 text-amber-700 border border-amber-500/20">
                        {t('status.pending', 'Pending Decision')}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {req.doctorName || 'Attending Physician'}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-medium text-slate-500 mt-1 flex-wrap">
                      <span>{req.clinicName || 'General Medicine'}</span>
                      <span>•</span>
                      <span>{req.date} • {req.time}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end pl-14 sm:pl-0">
                  <button
                    onClick={() => handleAcceptFollowUp(req.id)}
                    className="px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-[#00a896] hover:bg-[#00897b] shadow-md shadow-teal-500/10 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
                  >
                    {t('common.accept', 'Accept')}
                  </button>
                  <button
                    onClick={() => setDeclineConfirmTarget(req)}
                    className="px-4 py-2 rounded-xl text-xs font-extrabold text-rose-600 hover:bg-rose-50 border border-rose-200 dark:border-rose-900 transition-colors cursor-pointer"
                  >
                    {t('common.decline', 'Decline')}
                  </button>
                  <button
                    onClick={() => setPendingDetailTarget(req)}
                    className="px-3.5 py-2 rounded-xl text-xs font-extrabold text-slate-500 hover:text-slate-700 dark:hover:text-slate-350 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 border border-slate-200 dark:border-slate-750 transition-colors cursor-pointer"
                  >
                    {t('common.view', 'View')}
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {/* 4. APPOINTMENT TABS, TYPE FILTER & SEARCH */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-3xl shadow-sm">
        {/* STATUS TABS */}
        <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 w-full sm:w-auto font-mono">
          {[
            { id: 'upcoming', label: t('apt.upcoming', 'Upcoming'), count: upcomingCount },
            { id: 'past', label: t('apt.past', 'Past'), count: completedCount },
            { id: 'cancelled', label: t('apt.cancelled', 'Cancelled'), count: cancelledCount },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 font-sans ${activeTab === tab.id
                ? 'bg-[#00a896] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
            >
              <span>{tab.label}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${activeTab === tab.id ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-400'
                }`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* RIGHT: TYPE FILTER & SEARCH */}
        <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full md:w-auto">
          {/* TYPE TOGGLE */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold w-full sm:w-auto">
            <button
              onClick={() => setSelectedTypeFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer text-[11px] ${selectedTypeFilter === 'all'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                }`}
            >
              {t('apt.all_types', 'All Types')}
            </button>
            <button
              onClick={() => setSelectedTypeFilter('video')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer text-[11px] flex items-center gap-1 ${selectedTypeFilter === 'video'
                ? 'bg-white dark:bg-slate-800 text-teal-600 dark:text-cyan-400 shadow-2xs font-bold'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                }`}
            >
              <Video className="w-3 h-3" />
              <span>{t('apt.video', 'Video')}</span>
            </button>
            <button
              onClick={() => setSelectedTypeFilter('in-person')}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer text-[11px] flex items-center gap-1 ${selectedTypeFilter === 'in-person'
                ? 'bg-white dark:bg-slate-800 text-teal-600 dark:text-cyan-400 shadow-2xs font-bold'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                }`}
            >
              <Building2 className="w-3 h-3" />
              <span>{t('apt.clinic', 'Clinic')}</span>
            </button>
          </div>

          {/* SEARCH BAR */}
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              placeholder={t('apt.search_placeholder', 'Search doctor or speciality...')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#00a896]"
            />
          </div>
        </div>
      </div>

      {/* 5. APPOINTMENTS LIST */}
      <div className="space-y-3.5">
        {filteredAppointments.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-12 text-center space-y-3">
            <div className="w-14 h-14 bg-teal-500/10 rounded-2xl flex items-center justify-center text-[#00a896] mx-auto">
              <CalendarCheck2 className="w-7 h-7" />
            </div>
            <h4 className="text-base font-extrabold text-slate-900 dark:text-white">{t('apt.no_appointments', 'No Appointments Found')}</h4>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {t('apt.no_appointments_sub', 'There are no appointments matching your filter. Book a consultation or clear search filters.')}
            </p>
            <button
              onClick={() => {
                setSelectedDoctorForBooking(null);
                setBookingModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-[#00a896] hover:bg-[#00897b] text-white font-extrabold text-xs shadow-md inline-flex items-center gap-1.5 cursor-pointer mt-2"
            >
              <Plus className="w-4 h-4" />
              <span>{t('apt.book_new', 'Book New Consultation')}</span>
            </button>
          </div>
        ) : (
          filteredAppointments.map((apt) => (
            <div
              key={apt.id}
              className="bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 hover:border-[#00a896]/40 p-5 rounded-3xl transition-all shadow-xs hover:shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-4 group"
            >
              <div className="flex items-center gap-4">
                {apt.doctorPhoto ? (
                  <img
                    src={apt.doctorPhoto}
                    alt={apt.doctorName}
                    className="w-14 h-14 rounded-2xl object-cover border-2 border-teal-500/30 shrink-0 cursor-pointer hover:scale-105 transition-transform"
                    onClick={() => setDoctorDrawerTarget(resolveDoctorForAppointment(apt))}
                  />
                ) : (
                  <div
                    onClick={() => setDoctorDrawerTarget(resolveDoctorForAppointment(apt))}
                    className="w-14 h-14 rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-white font-black text-base flex items-center justify-center border-2 border-teal-500/30 shrink-0 cursor-pointer hover:scale-105 transition-transform"
                  >
                    {apt.doctorName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <h4
                      onClick={() => setDoctorDrawerTarget(resolveDoctorForAppointment(apt))}
                      className="text-base font-extrabold text-slate-900 dark:text-white group-hover:text-[#00a896] dark:group-hover:text-cyan-300 transition-colors cursor-pointer"
                    >
                      {apt.doctorName}
                    </h4>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${apt.status === 'Completed'
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                      : apt.status === 'Cancelled'
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                      }`}>
                      {t(`status.${apt.status.toLowerCase()}`, apt.status)}
                    </span>
                  </div>

                  <p className="text-xs font-bold text-[#00a896] dark:text-teal-400 mt-0.5">
                    {apt.speciality} • {apt.hospital}
                  </p>

                  <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium font-mono">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#00a896] dark:text-cyan-400" />
                      {apt.date}
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1 font-bold text-slate-800 dark:text-slate-200">
                      <Clock className="w-3.5 h-3.5 text-[#00a896] dark:text-cyan-400" />
                      {apt.time}
                    </span>
                    <span>•</span>
                    <span className="text-[11px] font-sans font-bold text-slate-600 dark:text-slate-400">
                      {apt.type} Visit
                    </span>
                  </div>
                </div>
              </div>

              {/* ACTION BUTTONS */}
              <div className="flex items-center gap-2 self-end md:self-auto">
                <button
                  onClick={() => setDetailDrawerTarget(apt)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer border border-slate-200 dark:border-slate-700 flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5 text-slate-500" />
                  <span>{t('common.details', 'Details')}</span>
                </button>

                {apt.status !== 'Cancelled' && apt.status !== 'Completed' && (
                  <>
                    <button
                      onClick={() => setReminderTarget(apt)}
                      className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer border border-slate-200 dark:border-slate-700 transition-colors"
                      title={t('apt.set_reminder', 'Set Reminder')}
                    >
                      <Bell className="w-4 h-4 text-amber-500" />
                    </button>

                    <button
                      onClick={() => setRescheduleTarget(apt)}
                      className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer border border-slate-200 dark:border-slate-700 transition-colors"
                      title={t('apt.reschedule', 'Reschedule')}
                    >
                      <RefreshCw className="w-4 h-4 text-[#00a896]" />
                    </button>

                    <button
                      onClick={() => setCancelTarget(apt)}
                      className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 cursor-pointer border border-rose-500/30 transition-colors"
                      title={t('apt.cancel', 'Cancel')}
                    >
                      <XCircle className="w-4 h-4" />
                    </button>

                    {apt.type === 'Video' && (
                      <button
                        onClick={() => {
                          teleConsultationService.setPendingDoctorTarget(apt.doctorId, apt.reason);
                          onNavigate('video-consultation');
                        }}
                        className="px-4 py-2 rounded-xl bg-[#00a896] hover:bg-[#00897b] text-white text-xs font-extrabold transition-all shadow-md cursor-pointer flex items-center gap-1.5"
                      >
                        <Video className="w-4 h-4" />
                        <span>{t('apt.join', 'Join')}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* 6. TOP RECOMMENDED SPECIALISTS SPOTLIGHT */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-7 space-y-5 shadow-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-500/10 text-[#00a896] flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Top Recommended Doctors</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Verified specialists available for immediate tele-consultation</p>
            </div>
          </div>

          <button
            onClick={() => {
              setSelectedDoctorForBooking(null);
              setBookingModalOpen(true);
            }}
            className="text-xs font-bold text-[#00a896] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>View All Doctors</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {doctors.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No specialists registered in directory yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {doctors.slice(0, 3).map((doctor) => (
              <div
                key={doctor.id}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 flex flex-col justify-between hover:border-teal-500/40 transition-all shadow-2xs"
              >
                <div className="flex items-center gap-3">
                  {doctor.photoUrl ? (
                    <img
                      src={doctor.photoUrl}
                      alt={doctor.name}
                      className="w-12 h-12 rounded-xl object-cover border border-teal-500/30 shrink-0 cursor-pointer"
                      onClick={() => setDoctorDrawerTarget(doctor)}
                    />
                  ) : (
                    <div
                      onClick={() => setDoctorDrawerTarget(doctor)}
                      className="w-12 h-12 rounded-xl bg-gradient-to-br from-teal-500 to-cyan-600 text-white font-black text-sm flex items-center justify-center border border-teal-500/30 shrink-0 cursor-pointer"
                    >
                      {doctor.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h4
                      onClick={() => setDoctorDrawerTarget(doctor)}
                      className="font-extrabold text-slate-900 dark:text-white text-xs truncate cursor-pointer hover:text-[#00a896]"
                    >
                      {doctor.name}
                    </h4>
                    <p className="text-[11px] font-bold text-teal-600 dark:text-teal-400 truncate">{doctor.speciality}</p>
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5">
                      <span className="flex items-center gap-0.5 text-amber-500 font-bold">
                        <Star className="w-3 h-3 fill-amber-400" /> {doctor.rating}
                      </span>
                      <span>•</span>
                      <span>{doctor.experienceYears} yrs exp</span>
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200">
                    ₹{doctor.fee} <span className="text-[10px] text-slate-500 font-normal font-sans">/ visit</span>
                  </span>

                  <button
                    onClick={() => {
                      setSelectedDoctorForBooking(doctor);
                      setBookingModalOpen(true);
                    }}
                    className="py-1.5 px-3 rounded-lg bg-[#00a896] hover:bg-[#00897b] text-white text-[11px] font-extrabold cursor-pointer transition-all shadow-2xs"
                  >
                    Book Slot
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* MODALS AND DRAWERS */}
      <BookingModal
        isOpen={bookingModalOpen}
        onClose={() => setBookingModalOpen(false)}
        initialDoctor={selectedDoctorForBooking}
        onConfirmBooking={handleConfirmNewBooking}
        onStartVideoCall={(doctorId, reason) => {
          teleConsultationService.setPendingDoctorTarget(doctorId, reason);
          onNavigate('video-consultation');
        }}
      />

      <DoctorProfileDrawer
        doctor={doctorDrawerTarget}
        isOpen={!!doctorDrawerTarget}
        onClose={() => setDoctorDrawerTarget(null)}
        onBookAppointment={(doc) => {
          setDoctorDrawerTarget(null);
          setSelectedDoctorForBooking(doc);
          setBookingModalOpen(true);
        }}
      />

      <AppointmentDetailsDrawer
        appointment={detailDrawerTarget}
        isOpen={!!detailDrawerTarget}
        onClose={() => setDetailDrawerTarget(null)}
        onJoin={(apt) => {
          setDetailDrawerTarget(null);
          if (apt.type === 'Video') {
            teleConsultationService.setPendingDoctorTarget(apt.doctorId, apt.reason);
            onNavigate('video-consultation');
          }
        }}
        onReschedule={(apt) => {
          setDetailDrawerTarget(null);
          setRescheduleTarget(apt);
        }}
        onCancel={(apt) => {
          setDetailDrawerTarget(null);
          setCancelTarget(apt);
        }}
        onAddReminder={(apt) => {
          setDetailDrawerTarget(null);
          setReminderTarget(apt);
        }}
      />

      <CalendarViewModal
        isOpen={calendarModalOpen}
        onClose={() => setCalendarModalOpen(false)}
        appointments={appointments}
        onSelectAppointment={(apt) => {
          setCalendarModalOpen(false);
          setDetailDrawerTarget(apt);
        }}
      />

      <RescheduleModal
        appointment={rescheduleTarget}
        isOpen={!!rescheduleTarget}
        onClose={() => setRescheduleTarget(null)}
        onConfirm={handleConfirmReschedule}
      />

      <CancelConfirmModal
        appointment={cancelTarget}
        isOpen={!!cancelTarget}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleConfirmCancel}
      />

      <ReminderModal
        appointment={reminderTarget}
        isOpen={!!reminderTarget}
        onClose={() => setReminderTarget(null)}
        onSave={handleSaveReminder}
      />

      {/* Decline Appointment Confirmation Dialog */}
      <AnimatePresence>
        {declineConfirmTarget && (
          <div className="fixed inset-0 z-[1000] bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 font-sans">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-sm w-full p-6 text-center space-y-5 shadow-2xl text-slate-900 dark:text-white">
              <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-500 mx-auto">
                <AlertCircle className="w-7 h-7" />
              </div>

              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Decline appointment?</h3>
                <p className="text-xs text-slate-650 dark:text-slate-300 mt-1.5 leading-relaxed font-semibold">
                  Are you sure you want to decline this appointment request?
                </p>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  onClick={() => {
                    handleDeclineFollowUpConfirm(declineConfirmTarget.id);
                    setDeclineConfirmTarget(null);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl font-bold text-white bg-rose-500 hover:bg-rose-600 transition-colors text-xs cursor-pointer shadow-md"
                >
                  Decline Appointment
                </button>
                <button
                  onClick={() => setDeclineConfirmTarget(null)}
                  className="w-full py-2.5 px-4 rounded-xl font-bold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-250 dark:hover:bg-slate-700 transition-colors text-xs cursor-pointer border border-slate-200 dark:border-slate-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* Pending Request Details Drawer / Modal */}
      <AnimatePresence>
        {pendingDetailTarget && (
          <div className="fixed inset-0 z-[1000] bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 font-sans">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-md max-h-[90vh] rounded-3xl flex flex-col justify-between shadow-2xl p-6 sm:p-7 overflow-y-auto text-slate-900 dark:text-white relative">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4 shrink-0 font-sans">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900 text-amber-600">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 font-mono">
                      Appointment Request
                    </span>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                      Request Details
                    </h3>
                  </div>
                </div>
                <button onClick={() => setPendingDetailTarget(null)} className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-900 dark:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="py-4 space-y-4 text-xs font-sans">
                <p className="text-slate-600 dark:text-slate-350 leading-relaxed font-semibold">
                  You have received an appointment follow-up request from the doctor.
                </p>

                <div className="space-y-3.5 pt-1">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500 uppercase tracking-wider font-bold mb-1">Doctor</div>
                      <div className="text-xs font-extrabold text-slate-950 dark:text-white">{pendingDetailTarget.doctorName || 'Attending Physician'}</div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500 uppercase tracking-wider font-bold mb-1">Department</div>
                      <div className="text-xs font-extrabold text-slate-955 dark:text-white">{pendingDetailTarget.clinicName || 'General Medicine'}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500 uppercase tracking-wider font-bold mb-1">Date</div>
                      <div className="text-xs font-extrabold text-slate-950 dark:text-white">{pendingDetailTarget.date}</div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500 uppercase tracking-wider font-bold mb-1">Time</div>
                      <div className="text-xs font-extrabold text-slate-955 dark:text-white">{pendingDetailTarget.time}</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex gap-2.5">
                <button
                  onClick={() => {
                    handleAcceptFollowUp(pendingDetailTarget.id);
                    setPendingDetailTarget(null);
                  }}
                  className="flex-1 py-3 px-4 rounded-xl bg-[#00a896] hover:bg-[#00897b] text-white font-extrabold text-xs shadow-md transition-colors cursor-pointer"
                >
                  Accept Request
                </button>
                <button
                  onClick={() => {
                    setPendingDetailTarget(null);
                    setDeclineConfirmTarget(pendingDetailTarget);
                  }}
                  className="flex-1 py-3 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 font-extrabold text-xs border border-rose-250 transition-colors cursor-pointer"
                >
                  Decline Request
                </button>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
