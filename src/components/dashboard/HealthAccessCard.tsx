import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { QrCode, CheckCircle2, Share2, ExternalLink, Copy, Check, ShieldCheck } from 'lucide-react';
import { QRModal } from './QRModal';
import { PatientAccessRequestsModal } from './PatientAccessRequestsModal';
import { ABDMQRCodeSVG } from '../common/ABDMQRCodeSVG';
import { useLanguage } from '../../context/LanguageContext';
import { healthShareApi } from '../../services/healthShareApi';
import { getAuthToken, parseJwtRole } from '../../services/apiClient';
import { socketService } from '../../services/socketService';

interface HealthAccessCardProps {
  abhaId?: string;
  userName?: string;
  patientId?: string;
  onToast?: (msg: string) => void;
}

export const HealthAccessCard: React.FC<HealthAccessCardProps> = ({
  abhaId = '91-8472-9104-5821@abdm',
  userName,
  patientId,
  onToast
}) => {
  const { t } = useLanguage();
  const [modalOpen, setModalOpen] = useState(false);
  const [requestsModalOpen, setRequestsModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [activeQrToken, setActiveQrToken] = useState<string>('');

  const hasPatientShareScope = () => {
    const token = getAuthToken();
    if (!token) return false;
    const role = parseJwtRole(token);
    return role === 'PATIENT' || role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'CAREGIVER';
  };

  useEffect(() => {
    let active = true;
    const syncActiveToken = async () => {
      if (!hasPatientShareScope()) return;
      try {
        const data = await healthShareApi.generateQRToken(30, {
          abhaId,
          patientId,
        });
        if (active && data?.token) {
          setActiveQrToken(data.token);
        }
      } catch {
        // Silent; modal handles explicit error display if opened
      }
    };
    syncActiveToken();

    const handleQrUpdated = (e: any) => {
      if (e?.detail?.token) {
        setActiveQrToken(e.detail.token);
      }
    };
    window.addEventListener('health-share:qr-updated', handleQrUpdated);
    return () => {
      active = false;
      window.removeEventListener('health-share:qr-updated', handleQrUpdated);
    };
  }, [abhaId, patientId]);

  useEffect(() => {
    const fetchPendingCount = async () => {
      if (!hasPatientShareScope()) return;
      try {
        const reqs = await healthShareApi.getPatientRequests();
        const pending = Array.isArray(reqs) ? reqs.filter((r: any) => r.status === 'PENDING').length : 0;
        setPendingRequestsCount(pending);
      } catch {}
    };

    fetchPendingCount();
    const intervalId = setInterval(fetchPendingCount, 3000);
    const handleUpdate = () => fetchPendingCount();
    window.addEventListener('notifications_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    window.addEventListener('health-share:request-created', handleUpdate);

    let crossBc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        crossBc = new BroadcastChannel('health_share_channel');
        crossBc.onmessage = () => {
          fetchPendingCount();
        };
      } catch {}
    }

    const unsub = socketService.subscribeToHealthShareEvents(() => {
      fetchPendingCount();
    });

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('notifications_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
      window.removeEventListener('health-share:request-created', handleUpdate);
      crossBc?.close();
      unsub();
    };
  }, []);

  const effectivePatientName = React.useMemo(() => {
    if (userName && userName !== 'Patient' && !userName.includes('Pharmacist') && !userName.includes('R.Ph') && !userName.includes('Suresh Nair') && userName !== 'Samson L.') {
      return userName;
    }
    try {
      const custom = localStorage.getItem('patient_user_name');
      if (custom && custom.trim() && !custom.includes('Pharmacist') && !custom.includes('R.Ph') && !custom.includes('Suresh Nair')) {
        return custom.trim();
      }
      const prof = localStorage.getItem('user_profile_data');
      if (prof) {
        const parsed = JSON.parse(prof);
        if (parsed?.name && !parsed.name.includes('Pharmacist') && !parsed.name.includes('R.Ph') && !parsed.name.includes('Suresh Nair') && parsed.name !== 'Patient') {
          return parsed.name.trim();
        }
      }
      const appUser = localStorage.getItem('app_user');
      if (appUser) {
        const parsed = JSON.parse(appUser);
        if (parsed?.name && !parsed.name.includes('Pharmacist') && !parsed.name.includes('R.Ph') && !parsed.name.includes('Suresh Nair') && parsed.name !== 'Patient') {
          return parsed.name.trim();
        }
      }
    } catch {}
    return userName || 'Patient';
  }, [userName]);

  const handleCopy = () => {
    navigator.clipboard.writeText(abhaId);
    setCopied(true);
    if (onToast) onToast(t('access.copied_toast', '✓ ABHA Health ID copied to clipboard!'));
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <motion.div
        whileHover={{ y: -4, scale: 1.005 }}
        transition={{ type: 'spring', stiffness: 300, damping: 20 }}
        className="p-6 rounded-3xl text-slate-900 dark:text-white relative overflow-hidden flex flex-col justify-between group font-sans dark:bg-slate-900/90 dark:border-slate-800 bg-gradient-to-br from-green-50 via-emerald-100/30 to-white dark:from-slate-900 dark:via-slate-900/95 dark:to-slate-950 border-[1.5px] border-emerald-500/20 dark:border-emerald-500/10 shadow-[0_4px_32px_rgba(16,185,129,0.09),_0_1px_4px_rgba(0,0,0,0.04)] dark:shadow-[0_4px_32px_rgba(0,0,0,0.5)]"
      >
        {/* BACKGROUND AMBIENT GLOWS */}
        <div className="absolute -bottom-10 -right-10 w-40 h-40 rounded-full blur-3xl pointer-events-none" style={{ background: 'radial-gradient(circle,rgba(16,185,129,.15) 0%,transparent 70%)' }} />
        <div className="absolute -top-10 -left-10 w-32 h-32 rounded-full blur-2xl pointer-events-none" style={{ background: 'radial-gradient(circle,rgba(20,184,166,.10) 0%,transparent 70%)' }} />

        {/* HEADER */}
        <div className="flex items-center justify-between relative z-10">
          <div className="flex items-center gap-2.5">
            {/* Circular gradient icon — matches reference */}
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center text-slate-900 dark:text-white flex-shrink-0 shadow-md"
              style={{ background: 'linear-gradient(135deg,#34d399,#059669)', boxShadow: '0 4px 14px rgba(16,185,129,.35)' }}
            >
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight">
                {t('card.my_health_qr', 'My Health QR')}
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-medium block">
                {t('access.vault_title', 'ABDM Digital Health Vault')}
              </span>
            </div>
          </div>

          <span className="px-3 py-1 text-xs font-bold rounded-full flex items-center gap-1.5 shadow-xs" style={{ background: 'rgba(16,185,129,.12)', color: '#059669', border: '1px solid rgba(16,185,129,.25)' }}>
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{t('card.verified', 'Verified')}</span>
          </span>
        </div>

        {/* BODY: TEXT ON LEFT, QR CODE ON RIGHT — frosted glass inner box */}
        <div className="my-4 p-4 rounded-2xl flex items-center justify-between gap-4 relative z-10 bg-white/75 dark:bg-slate-800/80 border border-teal-500/15 backdrop-blur-sm shadow-[0_2px_12px_rgba(20,184,166,0.06)] dark:shadow-[0_2px_12px_rgba(0,0,0,0.3)]">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('card.qr_subtitle', 'Show this QR to your doctor to share your health record')}
            </p>
            <p className="text-xs font-mono font-black truncate" style={{ color: '#00897b' }}>
              {abhaId}
            </p>
          </div>

          {/* QR Code container — always encodes active persisted MED-QR token when loaded */}
          <motion.div
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setModalOpen(true)}
            className="p-1.5 bg-white dark:bg-slate-900 rounded-2xl border shadow-md cursor-pointer shrink-0 relative overflow-hidden group/qr flex items-center justify-center"
            style={{ borderColor: 'rgba(20,184,166,.2)', width: 86, height: 86 }}
            title={t('card.qr_click_view', 'Click to view & scan full size QR Pass')}
          >
            {activeQrToken ? (
              <ABDMQRCodeSVG value={activeQrToken} size={72} className="block" />
            ) : (
              <QrCode className="w-8 h-8 text-[#00a896] opacity-70" />
            )}
          </motion.div>
        </div>

        {/* ICON-TRIO ROW (Share / Verified / Filter) — matches reference design */}
        <div className="flex items-center justify-around mb-3 relative z-10">
          {[
            { 
              icon: ShieldCheck, 
              label: t('card.consent', 'Consents'), 
              color: '#059669', 
              bg: 'rgba(16,185,129,.1)', 
              badge: pendingRequestsCount > 0 ? pendingRequestsCount : undefined,
              onClick: () => setRequestsModalOpen(true) 
            },
            { icon: CheckCircle2, label: t('card.verified', 'Verified'), color: '#0891b2', bg: 'rgba(6,182,212,.1)', onClick: () => setModalOpen(true) },
            { icon: Copy, label: t('access.copy_abha', 'Copy ABHA'), color: '#7c3aed', bg: 'rgba(124,58,237,.1)', onClick: handleCopy },
          ].map(({ icon: IconComp, label, color, bg, badge, onClick }) => (
            <button 
              key={label} 
              onClick={onClick}
              className="flex flex-col items-center gap-1 cursor-pointer group/ico"
            >
              <div className="w-9 h-9 rounded-full flex items-center justify-center transition-transform group-hover/ico:scale-110 relative" style={{ background: bg }}>
                <IconComp className="w-4 h-4" style={{ color }} />
                {badge && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-white font-black text-[9px] flex items-center justify-center ring-2 ring-white dark:ring-slate-900 animate-pulse">
                    {badge}
                  </span>
                )}
              </div>
              <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400" style={{ color }}>{label}</span>
            </button>
          ))}
        </div>

        {/* FOOTER BUTTONS */}
        <div className="flex items-center gap-3 relative z-10 font-sans">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => setModalOpen(true)}
            className="flex-1 py-2.5 px-3 rounded-xl text-slate-900 dark:text-white text-xs font-extrabold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md"
            style={{ background: 'linear-gradient(135deg,#00a896,#00897b)', boxShadow: '0 4px 14px rgba(0,168,150,.3)' }}
          >
            <ExternalLink className="w-4 h-4" />
            <span>{t('card.view_qr_card', 'View QR Card')}</span>
          </motion.button>

          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => setRequestsModalOpen(true)}
            className="flex-1 py-2.5 px-3 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-white text-xs font-extrabold border border-slate-200 dark:border-slate-700 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm relative"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>{t('card.access_consents', 'Access Consents')}</span>
            {pendingRequestsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[9px] font-black animate-pulse">
                {pendingRequestsCount}
              </span>
            )}
          </motion.button>
        </div>
      </motion.div>

      <QRModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        abhaId={abhaId}
        userName={effectivePatientName}
        patientId={patientId}
      />

      <PatientAccessRequestsModal
        isOpen={requestsModalOpen}
        onClose={() => setRequestsModalOpen(false)}
        onToast={onToast}
      />
    </>
  );
};
