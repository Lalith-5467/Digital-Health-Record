import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { 
  Calendar, Users, RefreshCw, AlertTriangle, ChevronRight, Scan, 
  Stethoscope, Activity, FileText, Pill, Video, 
  ArrowUpRight, HeartPulse, Clock, Sparkles, ShieldCheck, Check
} from 'lucide-react';
import { getGreeting } from '../../../utils/greeting';
import { healthShareApi, type AccessRequestItem } from '../../../services/healthShareApi';
import { socketService } from '../../../services/socketService';
import { apiClient } from '../../../services/apiClient';
import { clinicalApi, profileApi } from '../../../services/dhrApis';
import type { DoctorPatientRecord } from '../../../utils/doctorWorkflowStorage';
import { useLanguage } from '../../../context/LanguageContext';
import { getLocalizedName } from '../../../utils/caregiverDataTranslator';

interface DoctorOverviewViewProps {
  onNavigate: (id: string) => void;
  onSelectPatient?: (patientId: string, patientName?: string) => void;
  user?: { name: string; email: string };
}

interface DashboardData {
  doctor: {
    id: string;
    name: string;
    email: string;
  };
  statistics: {
    todayAppointments: number;
    confirmedAppointments: number;
    pendingAppointments: number;
    completedAppointments: number;
    activeConsultations: number;
    totalPatients: number;
  };
  todaySchedule: any[];
  activeQueue: any[];
}

export const DoctorOverviewView: React.FC<DoctorOverviewViewProps> = ({ 
  onNavigate, 
  onSelectPatient,
  user 
}) => {
  const { t, language } = useLanguage();
  const [doctorProfile, setDoctorProfile] = useState<any>(null);
  const [accessRequests, setAccessRequests] = useState<AccessRequestItem[]>([]);
  const [isLoadingRequests, setIsLoadingRequests] = useState(false);
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [patients, setPatients] = useState<DoctorPatientRecord[]>([]);

  const rawDoctorName = doctorProfile?.fullName || dashboardData?.doctor?.name || user?.name || 'Doctor';
  const doctorName = rawDoctorName.startsWith('Dr') ? rawDoctorName : `Dr. ${rawDoctorName}`;

  const fetchDoctorRequests = async () => {
    setIsLoadingRequests(true);
    try {
      const data = await healthShareApi.getDoctorRequests();
      setAccessRequests(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn('Failed to load doctor access requests:', err);
    } finally {
      setIsLoadingRequests(false);
    }
  };

  const fetchDashboardData = async () => {
    try {
      const [dashRes, patientsRes, profileRes] = await Promise.all([
        apiClient.get('/doctor/dashboard').catch(() => null),
        clinicalApi.getDoctorPatients().catch(() => null),
        profileApi.getDoctorProfile().catch(() => null),
      ]);
      if (dashRes && dashRes.success && dashRes.data) {
        setDashboardData(dashRes.data);
      }
      if (patientsRes && Array.isArray(patientsRes.data)) {
        setPatients(patientsRes.data);
      }
      if (profileRes && profileRes.data) {
        setDoctorProfile(profileRes.data);
      }
    } catch (err: any) {
      console.warn('Dashboard data fetch error:', err?.message);
    }
  };

  useEffect(() => {
    fetchDoctorRequests();
    fetchDashboardData();
    const interval = setInterval(() => {
      fetchDoctorRequests();
      fetchDashboardData();
    }, 10000);

    const unsubHealth = socketService.subscribeToHealthShareEvents(() => {
      fetchDoctorRequests();
    });
    const unsubNotif = socketService.subscribeToNotifications(() => {
      fetchDoctorRequests();
      fetchDashboardData();
    });
    const unsubAppts = socketService.subscribeToAppointmentEvents(() => {
      fetchDashboardData();
    });
    const unsubCalls = socketService.subscribeToVideoCallEvents(() => {
      fetchDashboardData();
    });

    return () => {
      clearInterval(interval);
      unsubHealth();
      unsubNotif();
      unsubAppts();
      unsubCalls();
    };
  }, []);

  const statistics = dashboardData?.statistics || {
    todayAppointments: 0,
    confirmedAppointments: 0,
    pendingAppointments: 0,
    completedAppointments: 0,
    activeConsultations: 0,
    totalPatients: 0,
  };

  const activeQueue = dashboardData?.activeQueue || [];

  // Derive real priority clinical alerts from DB patients & access requests
  const priorityAlerts = useMemo(() => {
    const alerts: Array<{
      id: string;
      severity: 'critical' | 'warning';
      title: string;
      time: string;
      message: string;
      actionLabel: string;
      onAction: () => void;
    }> = [];

    for (const p of patients) {
      const latestVital = p.vitalsHistory?.[0];
      if (latestVital && latestVital.bp && latestVital.bp !== 'Not Recorded') {
        const [sysStr, diaStr] = latestVital.bp.split('/');
        const sys = parseInt(sysStr, 10);
        const dia = parseInt(diaStr, 10);
        if ((!isNaN(sys) && sys >= 140) || (!isNaN(dia) && dia >= 90)) {
          alerts.push({
            id: `bp-${p.id}`,
            severity: sys >= 160 || dia >= 100 ? 'critical' : 'warning',
            title: `${p.name} · Elevated Blood Pressure`,
            time: latestVital.date || 'Recent',
            message: `Latest recorded BP ${latestVital.bp} mmHg requires clinical review.`,
            actionLabel: t('doctor.overview.review_alerts', 'Review Chart →'),
            onAction: () => (onSelectPatient ? onSelectPatient(p.id, p.name) : onNavigate('patient-360')),
          });
        }
      }
      if (latestVital && latestVital.spo2 && latestVital.spo2 !== 'Not Recorded') {
        const spo2 = parseFloat(latestVital.spo2);
        if (!isNaN(spo2) && spo2 < 94) {
          alerts.push({
            id: `spo2-${p.id}`,
            severity: 'critical',
            title: `${p.name} · Low SpO2 Alert`,
            time: latestVital.date || 'Recent',
            message: `Oxygen saturation recorded at ${spo2}%. Immediate assessment advised.`,
            actionLabel: t('doctor.overview.review_alerts', 'Review Chart →'),
            onAction: () => (onSelectPatient ? onSelectPatient(p.id, p.name) : onNavigate('patient-360')),
          });
        }
      }
      const criticalLab = p.labReports?.find((l) => l.status === 'Critical' || l.status === 'Elevated');
      if (criticalLab) {
        alerts.push({
          id: `lab-${criticalLab.id}`,
          severity: criticalLab.status === 'Critical' ? 'critical' : 'warning',
          title: `${p.name} · ${criticalLab.testName}`,
          time: criticalLab.date || 'Recent',
          message: `Lab result flagged ${criticalLab.status}: ${criticalLab.value}`,
          actionLabel: t('doctor.overview.check_inbox', 'Open Records →'),
          onAction: () => (onSelectPatient ? onSelectPatient(p.id, p.name) : onNavigate('patient-360')),
        });
      }
    }

    const pendingConsent = accessRequests.filter((r) => r.status === 'PENDING');
    if (pendingConsent.length > 0 && alerts.length < 3) {
      alerts.push({
        id: 'pending-consent',
        severity: 'warning',
        title: t('doctor.overview.access_requests', 'Pending ABDM Access Requests'),
        time: 'Live',
        message: `${pendingConsent.length} patient record authorization request(s) awaiting patient consent.`,
        actionLabel: t('doctor.sidebar.scan_qr', 'Scan QR →'),
        onAction: () => onNavigate('scan'),
      });
    }

    return alerts.slice(0, 4);
  }, [patients, accessRequests, onNavigate, onSelectPatient, t]);

  const criticalAlertCount = priorityAlerts.filter((a) => a.severity === 'critical').length;
  const totalActiveMedications = useMemo(
    () => patients.reduce((sum, p) => sum + (p.medications?.length || 0), 0),
    [patients]
  );
  const totalTrackedAllergies = useMemo(
    () => patients.reduce((sum, p) => sum + (p.allergies?.length || 0), 0),
    [patients]
  );
  const approvedSessionsCount = useMemo(
    () => accessRequests.filter((r) => r.status === 'APPROVED').length,
    [accessRequests]
  );
  const pendingSessionsCount = useMemo(
    () => accessRequests.filter((r) => r.status === 'PENDING').length,
    [accessRequests]
  );

  return (
    <div className="space-y-6 pb-16 max-w-7xl mx-auto">
      {/* 1. HERO GREETING, ABDM CLINICAL STATUS & QUICK ACTIONS */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 bg-gradient-to-br from-teal-50 via-cyan-50 to-white dark:from-slate-900 dark:via-[#0c162c] dark:to-[#070c18] p-6 sm:p-8 rounded-3xl border border-teal-100/50 dark:border-slate-800 shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-xl text-slate-900 dark:text-white relative overflow-hidden">
        {/* Ambient mesh background */}
        <div className="absolute top-0 right-0 w-80 h-80 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 text-[11px] font-black uppercase tracking-wider bg-teal-500/20 text-teal-700 dark:text-teal-300 rounded-full border border-teal-400/30 flex items-center gap-1.5 font-mono">
              <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
              {doctorProfile?.department || doctorProfile?.speciality || t("doctor.overview.opd_suite", "OPD Clinical Duty")}
            </span>
            {doctorProfile?.licenseNumber && (
              <span className="px-3 py-1 text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 bg-black/5 dark:bg-white/5 rounded-full border border-black/5 dark:border-white/10 backdrop-blur-md">
                Reg: {doctorProfile.licenseNumber}
              </span>
            )}
          </div>

          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight text-slate-900 dark:text-white">
            {getGreeting()}, {getLocalizedName(doctorName, t)}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl font-medium">
            {language === 'ta' ? (
              <>இன்று உங்களுக்கு <strong className="text-teal-700 dark:text-teal-300 font-black">{statistics.todayAppointments} சந்திப்புகள்</strong>, காத்திருப்போர் அறையில் <strong className="text-amber-600 dark:text-amber-300 font-black">{statistics.pendingAppointments} நோயாளிகள்</strong> மற்றும் <strong className="text-blue-600 dark:text-blue-300 font-black">{statistics.activeConsultations} செயலில் உள்ள கலந்தாய்வுகள்</strong> உள்ளன.</>
            ) : (
              <>You have <strong className="text-teal-700 dark:text-teal-300 font-black">{statistics.todayAppointments} appointments</strong> today, <strong className="text-amber-600 dark:text-amber-300 font-black">{statistics.pendingAppointments} patients</strong> in the waiting room, and <strong className="text-blue-600 dark:text-blue-300 font-black">{statistics.activeConsultations} active consultations</strong>.</>
            )}
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
          <button 
            onClick={() => onNavigate('scan')}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2.5 bg-gradient-to-r from-teal-500 to-cyan-500 hover:from-teal-400 hover:to-cyan-400 text-white dark:text-slate-950 px-6 py-3.5 rounded-2xl font-black text-sm shadow-[0_8px_20px_rgba(20,184,166,0.3)] dark:shadow-teal-500/20 transition-all hover:scale-102 cursor-pointer group"
          >
            <Scan className="w-5 h-5 group-hover:scale-110 transition-transform" />
            <span>{t("doctor.sidebar.scan_qr", "Scan Patient QR")}</span>
          </button>

          <button 
            onClick={() => onNavigate('video-consultation')}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 bg-white/60 dark:bg-white/10 hover:bg-white dark:hover:bg-white/20 text-slate-900 dark:text-white px-5 py-3.5 rounded-2xl font-bold text-sm border border-slate-200/60 dark:border-white/15 backdrop-blur-md shadow-sm dark:shadow-none transition-all cursor-pointer"
          >
            <Video className="w-4 h-4 text-cyan-600 dark:text-cyan-300" />
            <span>{t("doctor.appointments.teleconsult", "Tele-Consult")}</span>
          </button>
        </div>
      </div>

      {/* 2. STATS OVERVIEW CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5 sm:gap-4">
        {[
          { label: t("doctor.overview.today_appointments", "Today's Appointments"), value: statistics.todayAppointments, icon: Calendar, color: 'text-cyan-500', bg: 'bg-cyan-500/10 border-cyan-500/20', trend: `${statistics.completedAppointments} ${t("doctor.overview.completed", "completed")}` },
          { label: t("doctor.overview.waiting_patients", "Waiting Patients"), value: statistics.pendingAppointments, icon: Users, color: 'text-amber-500', bg: 'bg-amber-500/10 border-amber-500/20', trend: t("doctor.overview.in_clinic", "In Clinic") },
          { label: t("doctor.overview.confirmed_schedule", "Confirmed Schedule"), value: statistics.confirmedAppointments, icon: RefreshCw, color: 'text-teal-500', bg: 'bg-teal-500/10 border-teal-500/20', trend: t("doctor.overview.up_next", "Up next") },
          { label: t("doctor.overview.total_patients", "Unique Patients"), value: statistics.totalPatients, icon: Pill, color: 'text-indigo-500', bg: 'bg-indigo-500/10 border-indigo-500/20', trend: t("doctor.overview.total_today", "Total today") },
          { label: t("doctor.overview.active_consults", "Active Consults"), value: statistics.activeConsultations, icon: AlertTriangle, color: 'text-rose-500', bg: 'bg-rose-500/10 border-rose-500/20', trend: t("doctor.overview.in_progress", "In progress") }
        ].map((stat, i) => (
          <motion.div 
            key={i}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            className="bg-white dark:bg-slate-900/90 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs hover:border-teal-500/40 transition-all"
          >
            <div className="flex items-center justify-between mb-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${stat.bg} ${stat.color}`}>
                <stat.icon className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-bold text-slate-400 font-mono">{stat.trend}</span>
            </div>
            <div>
              <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-none mb-1">{stat.value}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider leading-tight">{stat.label}</p>
            </div>
          </motion.div>
        ))}
      </div>

      {/* 3. MAIN WORKSTATION TWO-COLUMN GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* LEFT COLUMN: ACTIVE SCHEDULE & WAITING ROOM (7 COLS) */}
        <div className="lg:col-span-7 space-y-6">
          {/* TODAY'S SCHEDULE & ACTIVE QUEUE */}
          <div className="bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/50">
              <div className="flex items-center gap-2.5">
                <Clock className="w-5 h-5 text-teal-600 dark:text-cyan-400" />
                <h2 className="text-base font-black tracking-tight text-slate-900 dark:text-white">{t("doctor.overview.opd_queue", "Active OPD Schedule & Patient Queue")}</h2>
              </div>
              <button 
                onClick={() => onNavigate('appointments')}
                className="text-xs font-bold text-teal-600 dark:text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                {t("doctor.overview.full_roster", "Full Roster")} <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeQueue.length === 0 ? (
                <div className="p-10 text-center text-slate-500 bg-white dark:bg-[#0b1120]">
                  {t("doctor.overview.no_appointments", "No appointments scheduled for today.")}
                </div>
              ) : (
                activeQueue.map((apt: any) => (
                  <div key={apt.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-all group cursor-pointer border-l-2 border-transparent hover:border-teal-500">
                    <div className="flex items-start gap-3.5">
                      <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-teal-500 to-cyan-500 text-white flex items-center justify-center font-black shrink-0 shadow-md">
                        {getLocalizedName(apt.patientName, t).charAt(0)}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-black text-slate-900 dark:text-white text-sm group-hover:text-teal-600 dark:group-hover:text-cyan-400 transition-colors">{getLocalizedName(apt.patientName, t)}</h3>
                          <span className="text-[10px] text-slate-500 font-bold px-2 py-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">{apt.age ? `${apt.age.toString().replace(/years?|yrs?/i, '').trim()} ${t("doctor.patients.years", "Yrs")}` : 'N/A'} · {t(`doctor.patients.${String(apt.gender || 'other').toLowerCase()}`, apt.gender || 'N/A')}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 font-bold mt-1 uppercase tracking-wide">{apt.reason}</p>
                        <p className="text-[11px] font-mono font-bold text-teal-700 dark:text-cyan-300 mt-1.5 flex items-center gap-1.5 bg-teal-50 dark:bg-teal-950/30 w-max px-2 py-1 rounded-md border border-teal-100 dark:border-teal-800/50">
                          <Activity className="w-3.5 h-3.5 text-teal-500" />
                          {apt.time} • {apt.type === 'Tele-Consultation' ? t("doctor.appointments.teleconsult", "Tele-Consultation") : t("doctor.appointments.in_clinic", "OPD In-Clinic")}
                        </p>
                      </div>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-3 shrink-0">
                      <span className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-md border shadow-sm ${apt.statusColor || 'bg-blue-500/15 text-blue-600 border-blue-500/30'}`}>
                        {apt.status === 'Scheduled' ? t("doctor.appointments.scheduled", "Scheduled") : apt.status === 'In Consultation' ? t("doctor.appointments.in_consultation", "In Consultation") : apt.status === 'Completed' ? t("doctor.appointments.completed", "Completed") : apt.status === 'Delayed' ? t("doctor.appointments.delayed", "Delayed") : apt.status}
                      </span>
                      <div className="flex items-center gap-2">
                        {apt.isTele && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onNavigate('video-consultation');
                            }}
                            className="text-[11px] font-black text-white bg-gradient-to-r from-indigo-500 to-blue-600 hover:from-indigo-400 hover:to-blue-500 flex items-center gap-1.5 cursor-pointer px-3.5 py-2 rounded-xl shadow-md transition-all hover:scale-105"
                          >
                            <Video className="w-3.5 h-3.5" />
                            <span>Video Call</span>
                          </button>
                        )}
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            if (apt.patientId && onSelectPatient) {
                              onSelectPatient(apt.patientId, apt.patientName);
                            } else {
                              onNavigate('patient-360');
                            }
                          }}
                          className="text-[11px] font-black text-white dark:text-slate-900 bg-gradient-to-r from-teal-500 to-cyan-500 hover:from-teal-400 hover:to-cyan-400 flex items-center gap-1.5 cursor-pointer px-4 py-2 rounded-xl shadow-[0_4px_15px_rgba(20,184,166,0.3)] dark:shadow-teal-500/20 transition-all hover:scale-105"
                        >
                          <span>{t("doctor.overview.chart_360", "Chart 360°")}</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* SECURE PATIENT ACCESS REQUESTS & SESSIONS */}
          <div className="bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/50">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-teal-600 dark:text-cyan-400" />
                <div>
                  <h2 className="text-base font-black tracking-tight text-slate-900 dark:text-white">
                    {t("doctor.overview.access_requests", "Patient Access Requests")}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    {t("doctor.overview.abdm_consent", "ABDM Consent & Temporary Health Record Authorizations")}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={fetchDoctorRequests}
                  disabled={isLoadingRequests}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-teal-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title="Refresh Requests"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRequests ? 'animate-spin' : ''}`} />
                </button>
                <button
                  onClick={() => onNavigate('scan')}
                  className="text-xs font-bold text-teal-600 dark:text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Scan className="w-3.5 h-3.5" /> {t("doctor.sidebar.scan_qr", "Scan QR")}
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-6 divide-y divide-slate-100 dark:divide-slate-800 space-y-4">
              {accessRequests.length === 0 ? (
                <div className="text-center py-6">
                  <ShieldCheck className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">{t("doctor.overview.no_access_requests", "No Patient Access Requests Yet")}</p>
                  <p className="text-[11px] text-slate-400 mt-1 max-w-sm mx-auto">
                    {t("doctor.overview.scan_instruction", "Click \"Scan Patient QR\" above to scan a patient's code and request authorized clinical records.")}
                  </p>
                </div>
              ) : (
                accessRequests.map((req) => (
                  <div key={req.id} className="pt-4 first:pt-0 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-black text-slate-900 dark:text-white">
                          {getLocalizedName(req.patientName || 'Patient', t)}
                        </h4>
                        {req.patientAge && (
                          <span className="text-[10px] font-bold text-slate-400 font-mono">
                            {t("doctor.patients.age", "Age:")} {req.patientAge}
                          </span>
                        )}
                        {req.patientBloodGroup && (
                          <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 font-mono">
                            ({req.patientBloodGroup})
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                        <span className="font-bold text-slate-500">{t("doctor.overview.purpose", "Purpose")}:</span> {req.purpose}
                      </p>

                      <div className="text-[11px] text-slate-400 font-mono">
                        {t("doctor.overview.requested", "Requested")}: {new Date(req.requestedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                      </div>

                      {req.status === 'APPROVED' && req.expiresAt && (
                        <p className="text-xs font-black text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 pt-0.5">
                          <Clock className="w-3.5 h-3.5" />
                          {t("doctor.overview.expires", "Access expires")}: {new Date(req.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      )}

                      {req.status === 'REJECTED' && (
                        <p className="text-xs font-bold text-rose-500">
                          {t("doctor.overview.rejected_msg", "Patient rejected the medical record access request.")}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col sm:items-end gap-2 shrink-0">
                      {req.status === 'PENDING' && (
                        <div className="flex flex-col items-end gap-1">
                          <span className="px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-300/50 animate-pulse">
                            {t("doctor.overview.waiting_approval", "Waiting for approval")}
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium italic text-right max-w-[200px]">
                            Awaiting patient consent on {req.patientName ? req.patientName.split(' ')[0] : 'patient'}'s app
                          </span>
                        </div>
                      )}

                      {req.status === 'APPROVED' && (
                        <>
                          <span className="px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300/50 flex items-center gap-1">
                            <Check className="w-3 h-3" /> {t("doctor.overview.access_approved", "ACCESS APPROVED")}
                          </span>
                          <button
                            onClick={() => {
                              if (req.patientId && onSelectPatient) {
                                onSelectPatient(req.patientId, req.patientName);
                              } else {
                                onNavigate('patient-360');
                              }
                            }}
                            className="px-4 py-2 bg-gradient-to-r from-teal-500 to-cyan-500 hover:from-teal-400 hover:to-cyan-400 text-white dark:text-slate-950 font-black text-xs rounded-xl shadow-md shadow-teal-500/20 transition-all flex items-center gap-1.5 cursor-pointer hover:scale-102"
                          >
                            <span>{t("doctor.overview.view_patient_record", "View Patient Record")}</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      {req.status === 'REJECTED' && (
                        <span className="px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-300/50">
                          {t("doctor.overview.status_rejected", "REJECTED")}
                        </span>
                      )}

                      {req.status === 'EXPIRED' && (
                        <span className="px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-300 dark:border-slate-700">
                          {t("doctor.overview.status_expired", "EXPIRED")}
                        </span>
                      )}

                      {req.status === 'REVOKED' && (
                        <span className="px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-rose-500 border border-slate-300 dark:border-slate-700">
                          {t("doctor.overview.status_revoked", "REVOKED")}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* CLINICAL QUICK ACTION TOOLKIT */}
          <div className="bg-white dark:bg-slate-900/90 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-teal-500" />
              {t("doctor.sidebar.clinical_workflows", "Clinical Practitioner Workflows")}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button 
                onClick={() => onNavigate('prescriptions')}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 hover:bg-teal-50 dark:hover:bg-teal-900/20 border border-slate-200 dark:border-slate-700 hover:border-teal-500/30 text-left transition-all group cursor-pointer"
              >
                <div className="w-9 h-9 rounded-xl bg-teal-500/10 text-teal-600 dark:text-cyan-400 flex items-center justify-center mb-2.5 group-hover:scale-110 transition-transform">
                  <FileText className="w-4 h-4" />
                </div>
                <h4 className="text-xs font-black text-slate-900 dark:text-white">{t("doctor.sidebar.prescriptions_notes", "e-Prescriptions")}</h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{t("doctor.overview.prescriptions_desc", "Digitally sign & dispatch Rx")}</p>
              </button>

              <button 
                onClick={() => onNavigate('video-consultation')}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 hover:bg-cyan-50 dark:hover:bg-cyan-900/20 border border-slate-200 dark:border-slate-700 hover:border-cyan-500/30 text-left transition-all group cursor-pointer"
              >
                <div className="w-9 h-9 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 flex items-center justify-center mb-2.5 group-hover:scale-110 transition-transform">
                  <Video className="w-4 h-4" />
                </div>
                <h4 className="text-xs font-black text-slate-900 dark:text-white">{t("doctor.sidebar.active_consultation", "Active Consultation")}</h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{t("doctor.overview.consult_desc", "Live video & charting")}</p>
              </button>

              <button 
                onClick={() => onNavigate('patients')}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 border border-slate-200 dark:border-slate-700 hover:border-indigo-500/30 text-left transition-all group cursor-pointer"
              >
                <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-2.5 group-hover:scale-110 transition-transform">
                  <Users className="w-4 h-4" />
                </div>
                <h4 className="text-xs font-black text-slate-900 dark:text-white">{t("doctor.patients.title", "Patient Directory")}</h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{t("doctor.overview.directory_desc", "Search ABHA clinical profiles")}</p>
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: CLINICAL TRIAGE, AI HIGHLIGHTS & TELEMETRY (5 COLS) */}
        <div className="lg:col-span-5 space-y-6">
          
          {/* URGENT CLINICAL TRIAGE & ALERTS (DERIVED FROM REAL DB PATIENTS & REQUESTS) */}
          <div className="bg-white dark:bg-slate-900/90 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-500" />
                <h3 className="text-sm font-black text-slate-900 dark:text-white">{t("doctor.overview.priority_alerts", "Priority Clinical Alerts")}</h3>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                {criticalAlertCount} Critical
              </span>
            </div>

            <div className="space-y-3">
              {priorityAlerts.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 text-center">
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No critical clinical alerts at this time.</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">All synced patient vitals and lab reports are within normal bounds.</p>
                </div>
              ) : (
                priorityAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`p-3.5 rounded-2xl border space-y-1.5 ${
                      alert.severity === 'critical'
                        ? 'bg-rose-500/5 dark:bg-rose-500/10 border-rose-500/20'
                        : 'bg-amber-500/5 dark:bg-amber-500/10 border-amber-500/20'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-extrabold ${
                          alert.severity === 'critical'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {alert.title}
                      </span>
                      <span className="text-[10px] font-mono font-bold text-slate-400">{alert.time}</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 font-semibold">{alert.message}</p>
                    <div className="pt-1 flex items-center gap-2">
                      <button
                        onClick={alert.onAction}
                        className={`text-[11px] font-black hover:underline cursor-pointer ${
                          alert.severity === 'critical'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {alert.actionLabel}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* CLINICAL SUMMARY COPILOT WIDGET (LIVE DB COUNTS) */}
          <div className="bg-gradient-to-br from-teal-50 via-white to-cyan-50 dark:from-teal-950 dark:via-slate-900 dark:to-cyan-950 p-5 sm:p-6 rounded-3xl border border-teal-200 dark:border-teal-500/30 text-slate-900 dark:text-white shadow-lg space-y-3.5 relative overflow-hidden">
            <div className="absolute -top-10 -right-10 w-32 h-32 bg-teal-400/10 dark:bg-teal-400/5 rounded-full blur-2xl pointer-events-none" />
            <div className="flex items-center justify-between relative z-10">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-teal-600 dark:text-cyan-300" />
                <h3 className="text-sm font-black text-slate-900 dark:text-white">{t("doctor.overview.ai_copilot", "MediCare Clinical Summary")}</h3>
              </div>
              <span className="text-[9px] font-mono font-bold bg-teal-100 dark:bg-teal-400/20 text-teal-700 dark:text-teal-200 px-2 py-0.5 rounded-md border border-teal-200 dark:border-teal-300/30">
                Live EHR
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium relative z-10">
              Tracking <strong className="text-slate-900 dark:text-white">{patients.length}</strong> registered patient chart(s) and <strong className="text-slate-900 dark:text-white">{totalActiveMedications}</strong> active medication entry(s) in MySQL.
            </p>

            <div className="p-3 rounded-2xl bg-white/60 dark:bg-white/5 border border-slate-200/60 dark:border-white/10 space-y-1 relative z-10 backdrop-blur-sm">
              <div className="flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-300">
                <HeartPulse className="w-3.5 h-3.5" />
                <span>Allergy & Rx Safety Registry</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {totalTrackedAllergies} documented allergy record(s) monitored across active patient profiles.
              </p>
            </div>

            <button 
              onClick={() => onNavigate('patient-360')}
              className="w-full relative z-10 py-2.5 rounded-xl bg-gradient-to-r from-teal-500 to-cyan-500 hover:from-teal-400 hover:to-cyan-400 text-white dark:text-slate-950 font-black text-xs shadow-md shadow-teal-500/20 transition-all cursor-pointer"
            >
              {t("doctor.overview.open_ai_insights", "Open Patient 360° Charts")}
            </button>
          </div>

          {/* ABDM HEALTH EXCHANGE SESSIONS STATUS (LIVE DB DATA) */}
          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">{t("doctor.overview.exchange_status", "Health Exchange Status")}</span>
              <span className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                {t("doctor.overview.live_sync_active", "Live Sync Active")}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                <p className="text-sm font-black text-slate-900 dark:text-white">{approvedSessionsCount}</p>
                <p className="text-[9px] text-slate-400 font-bold uppercase">Approved Sessions</p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                <p className="text-sm font-black text-slate-900 dark:text-white">{pendingSessionsCount}</p>
                <p className="text-[9px] text-slate-400 font-bold uppercase">Pending Consents</p>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};
