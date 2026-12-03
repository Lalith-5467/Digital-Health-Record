import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  RefreshCw,
  Bookmark,
  Calendar,
  Pill,
  Building2,
  Stethoscope,
  Shield,
  AlertTriangle,
  ArrowRight,
  FileText,
} from 'lucide-react';
import type { HealthTipItem } from './aiAssistantData';
import { HEALTH_TIPS_COLLECTION } from './aiAssistantData';
import { vitalApi, medicineApi, appointmentApi, insuranceApi, dashboardApi } from '../../services/dhrApis';

interface HealthSnapshotInsightsPanelProps {
  onNavigate: (page: string) => void;
  onSaveTip: (tip: HealthTipItem) => void;
}

export const HealthSnapshotInsightsPanel: React.FC<HealthSnapshotInsightsPanelProps> = ({
  onNavigate,
  onSaveTip,
}) => {
  const [tipIndex, setTipIndex] = useState(0);
  const currentTip = HEALTH_TIPS_COLLECTION[tipIndex % HEALTH_TIPS_COLLECTION.length];

  const [nextAppointment, setNextAppointment] = useState<{ doctorName: string; dateLabel: string } | null>(null);
  const [activeMeds, setActiveMeds] = useState<Array<{ name: string; dosage?: string }>>([]);
  const [latestVitalLabel, setLatestVitalLabel] = useState<string>('Not Recorded');
  const [insuranceSummary, setInsuranceSummary] = useState<string>('No Active Policy');
  const [recordsCount, setRecordsCount] = useState<number>(0);
  const [activeRemindersCount, setActiveRemindersCount] = useState<number>(0);

  useEffect(() => {
    let active = true;

    Promise.all([
      dashboardApi.getStats().catch(() => null),
      appointmentApi.getAppointments().catch(() => null),
      medicineApi.getActiveMedications().catch(() => null),
      vitalApi.getVitals().catch(() => null),
      insuranceApi.getPolicies().catch(() => null),
    ]).then(([statsRes, aptRes, medRes, vitalRes, polRes]) => {
      if (!active) return;

      const stats = statsRes?.data || null;
      if (stats) {
        setRecordsCount(Number(stats.totalRecords || 0));
        setActiveRemindersCount(Number(stats.activeReminders || 0));
      }

      // 1. Next upcoming appointment (prefer start-of-today comparison + dashboard nextAppointment)
      const apts = Array.isArray(aptRes?.data) ? aptRes!.data : [];
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const upcoming = apts
        .filter((a: any) => {
          const st = String(a.status || '').toUpperCase();
          if (st === 'CANCELLED' || st === 'COMPLETED') return false;
          const t = a.appointmentDate ? new Date(a.appointmentDate).getTime() : 0;
          return t >= startOfToday.getTime();
        })
        .sort((a: any, b: any) => new Date(a.appointmentDate).getTime() - new Date(b.appointmentDate).getTime());

      const chosenAppt = upcoming[0] || stats?.nextAppointment || null;
      if (chosenAppt) {
        const dt = new Date(chosenAppt.appointmentDate);
        const dateLabel = dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
        const doctorName = chosenAppt.doctor?.fullName || 'Scheduled Doctor';
        setNextAppointment({ doctorName, dateLabel });
      } else {
        setNextAppointment(null);
      }

      // 2. Active medications
      const rawMeds: any = medRes?.data;
      const medsList: any[] = Array.isArray(rawMeds?.medications)
        ? rawMeds.medications
        : Array.isArray(rawMeds)
        ? rawMeds
        : Array.isArray(stats?.activeMedications)
        ? stats.activeMedications
        : [];
      setActiveMeds(
        medsList.map((m: any) => ({
          name: m.medicineName || m.name || 'Medication',
          dosage: m.dosage || '',
        }))
      );

      // 3. Latest vital reading
      const vitals = Array.isArray(vitalRes?.data) ? vitalRes!.data : [];
      const latestVital = vitals[0] || stats?.latestVitals || null;
      if (latestVital) {
        if (latestVital.systolicBp && latestVital.diastolicBp) {
          setLatestVitalLabel(`BP ${latestVital.systolicBp}/${latestVital.diastolicBp}`);
        } else if (latestVital.heartRate) {
          setLatestVitalLabel(`HR ${latestVital.heartRate} bpm`);
        } else if (latestVital.bloodSugar) {
          setLatestVitalLabel(`Sugar ${latestVital.bloodSugar}`);
        } else if (latestVital.oxygenSaturation) {
          setLatestVitalLabel(`SpO2 ${latestVital.oxygenSaturation}%`);
        } else {
          setLatestVitalLabel('Recorded');
        }
      } else {
        setLatestVitalLabel('Not Recorded');
      }

      // 4. Insurance coverage (checks Prisma policyStatus first, then status fallback)
      const policies = Array.isArray(polRes?.data) ? polRes!.data : [];
      const activePol =
        policies.find(
          (p: any) => String(p.policyStatus || p.status || '').toUpperCase() === 'ACTIVE'
        ) ||
        stats?.insuranceSummary ||
        policies[0];
      if (activePol) {
        const cov = Number(activePol.coverageAmount || 0);
        if (cov >= 100000) {
          setInsuranceSummary(`Active (₹${(cov / 100000).toFixed(cov % 100000 === 0 ? 0 : 1)}L)`);
        } else if (cov > 0) {
          setInsuranceSummary(`Active (₹${cov.toLocaleString('en-IN')})`);
        } else {
          setInsuranceSummary(activePol.providerName || activePol.policyName || 'Active');
        }
      } else {
        setInsuranceSummary('No Active Policy');
      }
    });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-5 flex flex-col justify-between lg:h-[680px] shadow-sm text-xs font-sans text-slate-900 dark:text-white">
      <div className="space-y-4 overflow-y-auto pr-0.5">
        {/* 1. MY HEALTH SNAPSHOT */}
        <div className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">My Health Snapshot</h3>
            <span className="text-[10px] text-[#00897b] dark:text-cyan-300 font-semibold bg-teal-500/10 px-2.5 py-0.5 rounded-full border border-teal-500/20">
              Live Sync
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-0.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block uppercase font-semibold">Next Visit</span>
              <strong className="text-slate-900 dark:text-white block font-bold truncate">
                {nextAppointment ? `${nextAppointment.dateLabel} · ${nextAppointment.doctorName}` : 'None Scheduled'}
              </strong>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-0.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block uppercase font-semibold">Active Meds</span>
              <strong className="text-[#00897b] dark:text-cyan-300 block font-bold">
                {activeMeds.length} {activeMeds.length === 1 ? 'Medicine' : 'Medicines'}
              </strong>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-0.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block uppercase font-semibold">Latest Vital</span>
              <strong className="text-amber-600 dark:text-amber-300 block font-bold truncate">{latestVitalLabel}</strong>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-0.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block uppercase font-semibold">Insurance</span>
              <strong className="text-emerald-600 dark:text-emerald-400 block font-bold truncate">{insuranceSummary}</strong>
            </div>
          </div>
        </div>

        {/* 2. AI HEALTH INSIGHTS */}
        <div className="space-y-2.5 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-1.5 text-[#00897b] dark:text-cyan-300 font-bold text-xs">
            <Sparkles className="w-4 h-4 text-[#00a896]" />
            <span>AI Dashboard Insights</span>
          </div>

          <div className="space-y-2 text-[11px]">
            <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
              <strong className="text-slate-900 dark:text-white text-xs font-bold flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#00a896]" />
                <span>{nextAppointment ? `Upcoming Visit · ${nextAppointment.dateLabel}` : 'No Upcoming Visits'}</span>
              </strong>
              <p className="text-slate-600 dark:text-slate-400 leading-snug">
                {nextAppointment
                  ? `Prepare questions & meds for ${nextAppointment.doctorName}.`
                  : 'Book a preventive check-up or specialist review when needed.'}
              </p>
              <button onClick={() => onNavigate('appointments')} className="text-[#00897b] dark:text-cyan-300 font-semibold hover:underline cursor-pointer inline-flex items-center gap-1">
                <span>{nextAppointment ? 'View Appointment Details' : 'Book Appointment'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
              <strong className="text-slate-900 dark:text-white text-xs font-bold flex items-center gap-1.5">
                <Pill className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  {activeMeds.length} Active {activeMeds.length === 1 ? 'Medication' : 'Medications'}
                  {activeRemindersCount > 0 ? ` · ${activeRemindersCount} Reminder${activeRemindersCount > 1 ? 's' : ''}` : ''}
                </span>
              </strong>
              <p className="text-slate-600 dark:text-slate-400 leading-snug">
                {activeMeds.length > 0
                  ? `Currently active: ${activeMeds[0].name}${activeMeds[0].dosage ? ` (${activeMeds[0].dosage})` : ''}.`
                  : recordsCount > 0
                  ? `${recordsCount} medical record(s) synced; no active daily doses scheduled.`
                  : 'No active medications scheduled yet.'}
              </p>
              <div className="flex items-center justify-between pt-0.5">
                <button onClick={() => onNavigate('medicines')} className="text-[#00897b] dark:text-cyan-300 font-semibold hover:underline cursor-pointer inline-flex items-center gap-1">
                  <span>Medicines Schedule</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
                {recordsCount > 0 && (
                  <button onClick={() => onNavigate('records')} className="text-slate-600 dark:text-slate-300 font-semibold hover:underline cursor-pointer inline-flex items-center gap-1">
                    <FileText className="w-3 h-3" />
                    <span>{recordsCount} Records</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 3. TODAY'S HEALTH TIP */}
        <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-teal-500/25 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase text-[#00897b] dark:text-cyan-300 tracking-wider">Daily Health Tip</span>
            <span className="text-[10px] text-slate-500 font-semibold">{currentTip.category}</span>
          </div>

          <p className="text-slate-700 dark:text-slate-300 text-xs leading-relaxed">{currentTip.tip}</p>

          <div className="flex justify-between items-center pt-1 text-[11px]">
            <button onClick={() => setTipIndex(tipIndex + 1)} className="text-slate-600 dark:text-slate-400 hover:text-[#00a896] flex items-center gap-1 cursor-pointer font-semibold">
              <RefreshCw className="w-3 h-3" />
              <span>Next Tip</span>
            </button>
            <button onClick={() => onSaveTip(currentTip)} className="text-[#00897b] dark:text-cyan-300 font-semibold hover:underline flex items-center gap-1 cursor-pointer">
              <Bookmark className="w-3 h-3" />
              <span>Save Tip</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4. QUICK MODULE ACTIONS */}
      <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800 text-[11px]">
        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">Quick Module Links</span>
        <div className="grid grid-cols-2 gap-2 font-semibold">
          <button onClick={() => onNavigate('hospitals')} className="px-3 py-2 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 text-left cursor-pointer transition-colors flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-[#00a896]" />
            <span>Hospitals</span>
          </button>
          <button onClick={() => onNavigate('checkup')} className="px-3 py-2 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 text-left cursor-pointer transition-colors flex items-center gap-1.5">
            <Stethoscope className="w-3.5 h-3.5 text-sky-600" />
            <span>Check-Up</span>
          </button>
          <button onClick={() => onNavigate('insurance')} className="px-3 py-2 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 text-left cursor-pointer transition-colors flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-emerald-600" />
            <span>Insurance</span>
          </button>
          <button onClick={() => onNavigate('emergency')} className="px-3 py-2 bg-rose-50 dark:bg-slate-950 hover:bg-rose-100 dark:hover:bg-slate-800 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-left cursor-pointer transition-colors font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
            <span>SOS Alert</span>
          </button>
        </div>
      </div>
    </div>
  );
};
