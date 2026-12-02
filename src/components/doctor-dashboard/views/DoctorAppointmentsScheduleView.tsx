import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Calendar, 
  Clock, 
  Video, 
  MapPin, 
  Stethoscope,
  Search,
  ChevronDown,
  X,
  FileText,
  User
} from 'lucide-react';
import { apiClient } from '../../../services/apiClient';
import { appointmentApi } from '../../../services/dhrApis';
import { socketService } from '../../../services/socketService';
import { useLanguage } from '../../../context/LanguageContext';
import { getLocalizedName } from '../../../utils/caregiverDataTranslator';

interface DoctorAppointmentsScheduleViewProps {
  onStartConsultation: (patientId: string) => void;
  onStartVideoConsultation?: (patientId: string) => void;
  onViewProfile?: (patientId: string, tab?: string, name?: string) => void;
  onViewConsultation?: (patientId: string) => void;
}

export const DoctorAppointmentsScheduleView: React.FC<DoctorAppointmentsScheduleViewProps> = ({
  onStartConsultation,
  onStartVideoConsultation,
  onViewProfile,
  onViewConsultation,
}) => {
  const { t } = useLanguage();
  const [liveAppointments, setLiveAppointments] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('All Dates');
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);

  const [slots, setSlots] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const formatDateBucket = (rawDate: string | Date) => {
    const d = new Date(rawDate);
    if (isNaN(d.getTime())) return 'Scheduled';
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const tomorrow = new Date();
    tomorrow.setDate(today.getDate() + 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    if (d.toDateString() === tomorrow.toDateString()) return 'Tomorrow';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  };

  const loadAll = useCallback(async () => {
    try {
      const [scheduleRes, apptsRes] = await Promise.all([
        apiClient.get('/appointments/schedule').catch(() => null),
        appointmentApi.getAppointments().catch(() => null),
      ]);

      if (scheduleRes?.success && Array.isArray(scheduleRes.data) && scheduleRes.data.length > 0) {
        setSlots(scheduleRes.data);
      } else {
        setSlots([]);
      }

      if (apptsRes && Array.isArray(apptsRes.data)) {
        const mapped = apptsRes.data.map((apt: any) => {
          const p = apt.patient || {};
          const u = p.user || {};
          const doc = apt.doctor || {};
          const rawStatus = String(apt.status || 'CONFIRMED').toUpperCase();
          const status =
            rawStatus === 'COMPLETED'
              ? 'Completed'
              : rawStatus === 'CANCELLED'
              ? 'Cancelled'
              : rawStatus === 'NO_SHOW'
              ? 'No-show'
              : rawStatus === 'IN_PROGRESS'
              ? 'In Consultation'
              : 'Scheduled';
          return {
            id: apt.id,
            recordId: p.id || apt.patientId,
            patientId: p.id ? p.id.slice(-6).toUpperCase() : String(apt.patientId || '').slice(-6).toUpperCase(),
            patientName: p.fullName || u.email?.split('@')[0] || 'Patient',
            age: p.dateOfBirth
              ? Math.max(0, new Date().getFullYear() - new Date(p.dateOfBirth).getFullYear())
              : 'N/A',
            gender: p.gender || 'Not Specified',
            time: apt.slotTime || '10:00 AM',
            date: formatDateBucket(apt.appointmentDate),
            type: apt.type === 'VIDEO' ? 'Tele-Consultation' : 'OPD In-Clinic',
            status,
            reason: apt.reason || 'Routine Consultation',
            cancelReason: apt.cancellationReason || undefined,
            completedAt: status === 'Completed' && apt.updatedAt ? new Date(apt.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : undefined,
            isTele: apt.type === 'VIDEO',
            department: doc.speciality || 'General Medicine',
            meetingLink: apt.meetingLink,
          };
        });
        setLiveAppointments(mapped);
      } else {
        setLiveAppointments([]);
      }
    } catch (err: any) {
      console.error('Failed to load appointments from MySQL:', err?.message);
      setSlots([]);
      setLiveAppointments([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    loadAll();

    const unsubAppts = socketService.subscribeToAppointmentEvents(() => loadAll());
    const unsubNotifs = socketService.subscribeToNotifications(() => loadAll());
    const unsubCalls = socketService.subscribeToVideoCallEvents(() => loadAll());

    return () => {
      unsubAppts();
      unsubNotifs();
      unsubCalls();
    };
  }, [loadAll]);

  const statuses = ['All', 'Scheduled', 'In Consultation', 'Completed', 'Delayed', 'No-show', 'Cancelled'];

  const getStatusLabel = (st: string) => {
    switch (st) {
      case 'All': return t("doctor.appointments.all", "All Appointments");
      case 'Scheduled': return t("doctor.appointments.scheduled", "Scheduled");
      case 'In Consultation': return t("doctor.appointments.in_consultation", "In Consultation");
      case 'Completed': return t("doctor.appointments.completed", "Completed");
      case 'Delayed': return t("doctor.appointments.delayed", "Delayed");
      case 'No-show': return t("doctor.appointments.no_show", "No-show");
      case 'Cancelled': return t("doctor.appointments.cancelled", "Cancelled");
      default: return st;
    }
  };

  // Strictly use real backend data; NEVER fall back to mock slots
  const allSlots = slots.length > 0 ? slots : liveAppointments;

  const getInitials = (name: string) => {
    const parts = name.replace('Mrs. ', '').replace('Dr. ', '').trim().split(/\s+/);
    if (parts.length > 1) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Completed': return 'text-emerald-700 border-emerald-200 bg-emerald-50 dark:text-emerald-400 dark:border-emerald-800/50 dark:bg-emerald-950/40';
      case 'Scheduled': 
      case 'In Consultation': return 'text-blue-700 border-blue-200 bg-blue-50 dark:text-blue-400 dark:border-blue-800/50 dark:bg-blue-950/40';
      case 'Delayed': return 'text-orange-700 border-orange-200 bg-orange-50 dark:text-orange-400 dark:border-orange-800/50 dark:bg-orange-950/40';
      case 'No-show': return 'text-rose-700 border-rose-200 bg-rose-50 dark:text-rose-400 dark:border-rose-800/50 dark:bg-rose-950/40';
      case 'Cancelled': return 'text-slate-600 border-slate-200 bg-slate-50 dark:text-slate-400 dark:border-slate-700/50 dark:bg-slate-800/60';
      default: return 'text-slate-600 border-slate-200 bg-slate-50 dark:text-slate-400 dark:border-slate-700 dark:bg-slate-800';
    }
  };
  
  const getStatusDot = (status: string) => {
    switch (status) {
      case 'Completed': return 'bg-emerald-500';
      case 'Scheduled': 
      case 'In Consultation': return 'bg-blue-500';
      case 'Delayed': return 'bg-orange-500';
      case 'No-show': return 'bg-rose-500';
      case 'Cancelled': return 'bg-slate-400';
      default: return 'bg-slate-400';
    }
  };

  const filteredSlots = useMemo(() => {
    return allSlots.filter(apt => {
      if (dateFilter !== 'All Dates' && apt.date !== dateFilter) return false;
      if (statusFilter !== 'All' && apt.status !== statusFilter) return false;

      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        const localizedName = getLocalizedName(apt.patientName || '', t);
        const matchesName = localizedName.toLowerCase().includes(query) || String(apt.patientName || '').toLowerCase().includes(query);
        const matchesId = String(apt.patientId || '').toLowerCase().includes(query);
        const matchesAptId = String(apt.id || '').toLowerCase().includes(query);
        const matchesReason = String(apt.reason || '').toLowerCase().includes(query);
        if (!matchesName && !matchesId && !matchesAptId && !matchesReason) return false;
      }

      return true;
    });
  }, [allSlots, searchQuery, statusFilter, dateFilter, t]);

  const totalToday = allSlots.filter(s => s.date === 'Today').length;
  const totalCompleted = allSlots.filter(s => s.status === 'Completed').length;
  const totalWaiting = allSlots.filter(s => s.status === 'Scheduled' || s.status === 'In Consultation' || s.status === 'Delayed').length;
  const totalDelayed = allSlots.filter(s => s.status === 'Delayed').length;
  const totalNoShow = allSlots.filter(s => s.status === 'No-show').length;
  const totalCancelled = allSlots.filter(s => s.status === 'Cancelled').length;

  return (
    <div className="space-y-6 pb-16 font-sans select-none max-w-7xl mx-auto relative">
      
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-500/10 border border-teal-500/20 text-teal-700 dark:text-cyan-400 text-xs font-black uppercase tracking-wider mb-1">
            <Calendar className="w-3.5 h-3.5" /> {t("doctor.appointments.opd_tele", "OPD & Tele-Health Schedule")}
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
            {t("doctor.appointments.itinerary", "Doctor Itinerary")}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            {t("doctor.appointments.itinerary_subtitle", "Confirmed clinical appointments, patient queue management, and 1-click video call start.")}
          </p>
        </div>
      </div>

      {/* SUMMARY CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
        {[
          { label: t("doctor.appointments.today_appts", "Today's Appts"), value: totalToday, color: 'text-slate-900 dark:text-white', bg: 'bg-white dark:bg-slate-900', border: 'border-slate-200 dark:border-slate-800' },
          { label: t("doctor.appointments.completed", "Completed"), value: totalCompleted, color: 'text-emerald-700 dark:text-emerald-400', bg: 'bg-emerald-50/50 dark:bg-emerald-950/20', border: 'border-emerald-200/50 dark:border-emerald-900/50' },
          { label: t("doctor.appointments.waiting_active", "Waiting/Active"), value: totalWaiting, color: 'text-blue-700 dark:text-blue-400', bg: 'bg-blue-50/50 dark:bg-blue-950/20', border: 'border-blue-200/50 dark:border-blue-900/50' },
          { label: t("doctor.appointments.delayed", "Delayed"), value: totalDelayed, color: 'text-orange-700 dark:text-orange-400', bg: 'bg-orange-50/50 dark:bg-orange-950/20', border: 'border-orange-200/50 dark:border-orange-900/50' },
          { label: t("doctor.appointments.no_show", "No-show"), value: totalNoShow, color: 'text-rose-700 dark:text-rose-400', bg: 'bg-rose-50/50 dark:bg-rose-950/20', border: 'border-rose-200/50 dark:border-rose-900/50' },
          { label: t("doctor.appointments.cancelled", "Cancelled"), value: totalCancelled, color: 'text-slate-600 dark:text-slate-400', bg: 'bg-slate-50 dark:bg-slate-800/30', border: 'border-slate-200 dark:border-slate-800' }
        ].map((stat, idx) => (
          <div key={idx} className={`${stat.bg} ${stat.border} rounded-2xl p-4 sm:p-5 border shadow-sm flex flex-col justify-center items-center text-center transition-all`}>
            <span className={`text-2xl sm:text-3xl font-black ${stat.color} leading-none mb-1`}>{stat.value}</span>
            <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">{stat.label}</span>
          </div>
        ))}
      </div>

      {/* TOOLBAR */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative w-full lg:w-80">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search className="h-4 w-4 text-slate-400" />
          </div>
          <input
            type="text"
            className="block w-full pl-10 pr-3 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl leading-5 bg-white dark:bg-slate-900/50 text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 sm:text-sm shadow-sm transition-all"
            placeholder={t("doctor.appointments.search_placeholder", "Search appointments by patient name, ID, or condition...")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="appearance-none bg-white dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 py-2.5 pl-4 pr-10 rounded-xl text-sm font-bold focus:outline-none focus:ring-2 focus:ring-teal-500 shadow-sm cursor-pointer"
            >
              <option value="All Dates">{t("doctor.appointments.all_dates", "All Dates")}</option>
              <option value="Yesterday">{t("doctor.appointments.yesterday", "Yesterday")}</option>
              <option value="Today">{t("doctor.appointments.today", "Today")}</option>
              <option value="Tomorrow">{t("doctor.appointments.tomorrow", "Tomorrow")}</option>
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500">
              <ChevronDown className="h-4 w-4" />
            </div>
          </div>
          
          <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 overflow-x-auto max-w-[calc(100vw-3rem)] lg:max-w-none">
            {statuses.map(tab => (
              <button
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  statusFilter === tab 
                    ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-sm border border-slate-200/60 dark:border-slate-700' 
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {getStatusLabel(tab)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* APPOINTMENTS CARDS */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20">
          <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="mt-4 text-sm font-bold text-slate-500">{t("doctor.overview.loading", "Loading your schedule...")}</p>
        </div>
      ) : (
        <div className="space-y-4">
          <AnimatePresence>
            {filteredSlots.length === 0 ? (
              <div className="p-10 text-center text-slate-500 bg-white dark:bg-[#0b1120] rounded-3xl border border-slate-200 dark:border-slate-800">
                <Calendar className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
                <p className="font-bold text-slate-700 dark:text-slate-300">
                  {allSlots.length === 0
                    ? t("doctor.appointments.no_scheduled", "No appointments scheduled yet.")
                    : t("doctor.appointments.empty", "No appointments found for this filter")}
                </p>
              </div>
            ) : (
              filteredSlots.map((apt, i) => (
                <motion.div
                  key={apt.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ delay: i * 0.05 }}
                  className={`p-5 lg:p-6 bg-white dark:bg-[#0b1120] rounded-[24px] border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row gap-6 hover:border-blue-500/30 transition-all border-l-[6px] ${apt.status === 'Delayed' ? 'border-l-orange-500' : apt.status === 'No-show' ? 'border-l-rose-500' : apt.status === 'Cancelled' ? 'border-l-slate-400' : apt.status === 'Completed' ? 'border-l-emerald-500' : 'border-l-blue-500'}`}
                >
                  
                  {/* Column 1: Patient Info */}
                  <div className="flex items-start gap-4 lg:w-[25%] min-w-0">
                    <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center font-black text-slate-700 dark:text-slate-300 shrink-0 text-sm shadow-sm mt-0.5">
                      {getInitials(getLocalizedName(apt.patientName, t))}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <h3 className="text-base font-black text-slate-900 dark:text-white truncate">{getLocalizedName(apt.patientName, t)}</h3>
                        <span className="text-[10px] font-mono font-bold text-slate-400 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded-md">
                          {apt.patientId}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold mb-2">
                        {apt.age !== 'N/A' ? `${String(apt.age).replace(/years?|yrs?/i, '').trim()} ${t("doctor.patients.years", "Yrs")}` : 'Age N/A'} • {t(`doctor.patients.${String(apt.gender || 'other').toLowerCase()}`, apt.gender || 'Not Specified')}
                      </div>
                      
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/40 px-2 py-1.5 rounded-lg border border-slate-100 dark:border-slate-700/50 inline-flex">
                        {apt.isTele ? <Video className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" /> : <MapPin className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
                        <span>{apt.isTele ? t("doctor.appointments.teleconsult", "Video Consultation") : t("doctor.appointments.in_clinic", "In-Clinic")}</span>
                      </div>
                    </div>
                  </div>

                  {/* Column 2: Schedule & Status */}
                  <div className="lg:w-[25%] flex flex-col justify-center border-t border-slate-100 dark:border-slate-800 lg:border-t-0 lg:border-l lg:pl-6 pt-4 lg:pt-0">
                    <div className="flex items-center gap-2 mb-2.5">
                      <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded border shadow-sm flex items-center gap-1.5 ${getStatusColor(apt.status)}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${getStatusDot(apt.status)} ${apt.status === 'In Consultation' ? 'animate-pulse' : ''}`} />
                        {getStatusLabel(apt.status)}
                      </span>
                    </div>
                    
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 space-y-1.5">
                      {apt.status === 'Delayed' && (
                        <>
                          <p className="text-orange-600 dark:text-orange-400 font-bold flex items-center gap-1 mb-1">
                            <Clock className="w-3 h-3" /> {t("doctor.appointments.delayed", "Delayed")} {apt.delayDuration || ''}
                          </p>
                          <p className="flex justify-between max-w-[150px]"><span className="text-slate-500">{t("doctor.appointments.time_slot", "Scheduled")}:</span> <span className="text-slate-900 dark:text-slate-200">{apt.time}</span></p>
                        </>
                      )}
                      {apt.status === 'In Consultation' && (
                        <p className="flex items-center gap-1.5">
                          <span className="text-slate-500">{t("doctor.appointments.in_consultation", "Started")}:</span>
                          <span className="text-blue-600 dark:text-blue-400 font-mono font-bold">{apt.startedAt || apt.time}</span>
                        </p>
                      )}
                      {apt.status === 'No-show' && (
                        <p className="flex justify-between max-w-[150px]"><span className="text-slate-500">{t("doctor.appointments.time_slot", "Scheduled")}:</span> <span className="text-slate-900 dark:text-slate-200">{apt.time}</span></p>
                      )}
                      {apt.status === 'Cancelled' && (
                        <p className="text-[11px] italic text-slate-500 bg-slate-50 dark:bg-slate-800/50 p-2 rounded-lg border border-slate-100 dark:border-slate-700">"{apt.cancelReason || 'Cancelled'}"</p>
                      )}
                      {apt.status === 'Completed' && (
                        <p className="flex items-center gap-1.5">
                          <span className="text-slate-500">{t("doctor.appointments.completed", "Completed")}:</span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-mono font-bold">{apt.completedAt || apt.time}</span>
                        </p>
                      )}
                      {apt.status === 'Scheduled' && (
                        <p className="flex items-center gap-1.5">
                          <span className="text-slate-500">{t("doctor.appointments.time_slot", "Scheduled")}:</span>
                          <span className="text-slate-900 dark:text-slate-200 font-mono font-bold">{apt.date}, {apt.time}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Column 3: Reason for Visit */}
                  <div className="lg:w-[25%] flex flex-col justify-center border-t border-slate-100 dark:border-slate-800 lg:border-t-0 lg:border-l lg:pl-6 pt-4 lg:pt-0">
                    <span className="uppercase text-[9px] font-bold text-slate-400 tracking-widest mb-1.5 block">{t("doctor.appointments.reason", "Reason for visit")}</span>
                    <span className="text-xs text-slate-800 dark:text-slate-200 font-bold leading-relaxed pr-2">{apt.reason}</span>
                  </div>

                  {/* Column 4: Actions */}
                  <div className="lg:w-[25%] flex flex-col justify-center items-end border-t border-slate-100 dark:border-slate-800 lg:border-t-0 lg:border-l lg:pl-6 pt-4 lg:pt-0 shrink-0 space-y-2.5">
                    <button 
                      onClick={() => setSelectedPatient(apt)}
                      className="w-full px-4 py-2.5 rounded-xl font-bold text-xs bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer text-center shadow-sm"
                    >
                      {t("doctor.appointments.view_profile", "View Profile")}
                    </button>
                    
                    {apt.status === 'Completed' && (
                      <button
                        onClick={() => onViewConsultation && onViewConsultation(apt.recordId)}
                        className="w-full px-4 py-2.5 rounded-xl font-black text-xs transition-all flex justify-center items-center gap-2 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800/50 cursor-pointer shadow-sm"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{t("doctor.appointments.view_consult", "View Consultation")}</span>
                      </button>
                    )}

                    {apt.status !== 'Cancelled' && apt.status !== 'Completed' && (
                      <button
                        onClick={() => {
                          if (apt.isTele && onStartVideoConsultation) {
                            onStartVideoConsultation(apt.recordId);
                          } else {
                            onStartConsultation(apt.recordId);
                          }
                        }}
                        disabled={apt.status === 'No-show'}
                        className={`w-full px-4 py-2.5 rounded-xl font-black text-xs transition-all flex justify-center items-center gap-2 shadow-sm ${
                          apt.status === 'No-show'
                            ? 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500 cursor-not-allowed border border-slate-200 dark:border-slate-700'
                            : 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-blue-600 dark:hover:bg-blue-500 cursor-pointer hover:scale-[1.02]'
                        }`}
                      >
                        {apt.status === 'In Consultation' ? (
                          <span>{t("doctor.appointments.continue_consult", "Continue Consultation")}</span>
                        ) : apt.status === 'No-show' ? (
                          <span>{t("doctor.appointments.mark_noshow", "Mark as No-show")}</span>
                        ) : (
                          <>
                            {apt.isTele ? <Video className="w-3.5 h-3.5" /> : <Stethoscope className="w-3.5 h-3.5" />}
                            <span>{t("doctor.appointments.begin_consult", "Begin Consultation")}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </motion.div>
              ))
            )}
          </AnimatePresence>
        </div>
      )}

      {/* CENTERED MODAL FOR PATIENT DETAILS */}
      <AnimatePresence>
        {selectedPatient && (
          <div className="fixed inset-0 z-50 flex justify-center items-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedPatient(null)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative w-full max-w-md max-h-[90vh] bg-white dark:bg-[#0b1120] rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-y-auto"
            >
              <div className="p-6">
                <div className="flex items-center justify-between mb-8">
                  <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <User className="w-5 h-5 text-teal-500" /> {t("doctor.appointments.patient_profile", "Patient Profile")}
                  </h2>
                  <button 
                    onClick={() => setSelectedPatient(null)}
                    className="p-2 bg-slate-100 dark:bg-slate-800 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-4 mb-8">
                  <div className="w-16 h-16 rounded-full bg-teal-500/10 text-teal-600 dark:text-cyan-400 border-2 border-teal-500/20 flex items-center justify-center font-black text-2xl shadow-sm shrink-0">
                    {getInitials(getLocalizedName(selectedPatient.patientName, t))}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xl font-black text-slate-900 dark:text-white truncate">{getLocalizedName(selectedPatient.patientName, t)}</h3>
                    <p className="text-sm font-semibold text-slate-500">{selectedPatient.age !== 'N/A' ? `${selectedPatient.age} years` : 'Age N/A'} • {selectedPatient.gender}</p>
                    <p className="text-[11px] font-mono font-bold text-slate-400 mt-0.5">ID: {selectedPatient.patientId}</p>
                  </div>
                </div>

                <div className="space-y-6">
                  <div>
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-3">{t("doctor.appointments.apt_details", "Appointment Details")}</h4>
                    <div className="bg-slate-50 dark:bg-slate-800/40 rounded-2xl p-4 border border-slate-100 dark:border-slate-700/50 space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-semibold text-slate-500">{t("doctor.appointments.time_slot", "Time Slot")}</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white">{selectedPatient.date}, {selectedPatient.time}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-semibold text-slate-500">{t("doctor.appointments.type", "Type")}</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          {selectedPatient.isTele ? <Video className="w-3.5 h-3.5 text-blue-500" /> : <MapPin className="w-3.5 h-3.5 text-teal-500" />}
                          {selectedPatient.isTele ? t("doctor.appointments.teleconsult", "Video Consultation") : t("doctor.appointments.in_clinic", "In-Clinic")}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-semibold text-slate-500">{t("doctor.appointments.status", "Status")}</span>
                        <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded border shadow-sm ${getStatusColor(selectedPatient.status)}`}>
                          {getStatusLabel(selectedPatient.status)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-semibold text-slate-500">{t("doctor.appointments.department", "Department")}</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white">{selectedPatient.department}</span>
                      </div>
                      <div className="pt-3 mt-1 border-t border-slate-200 dark:border-slate-700/50">
                        <span className="text-xs font-semibold text-slate-500 block mb-1">{t("doctor.appointments.reason", "Reason for visit")}</span>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">{selectedPatient.reason}</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-10 mb-4">
                  <button 
                    onClick={() => {
                      if (onViewProfile) onViewProfile(selectedPatient.recordId, 'summary', getLocalizedName(selectedPatient.patientName, t));
                      setSelectedPatient(null);
                    }}
                    className="w-full px-4 py-3.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-xl font-black text-sm shadow-[0_4px_15px_rgba(0,0,0,0.1)] dark:shadow-[0_4px_15px_rgba(255,255,255,0.1)] hover:scale-[1.02] transition-transform cursor-pointer"
                  >
                    {t("doctor.appointments.full_clinical_profile", "View Full Clinical Profile")}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
