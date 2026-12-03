import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Copy, Check, ShieldCheck, Download, UserCheck, RefreshCw, AlertCircle } from 'lucide-react';
import QRCode from 'qrcode';
import { ABDMQRCodeSVG } from '../common/ABDMQRCodeSVG';
import { healthShareApi } from '../../services/healthShareApi';
import { getAuthToken, parseJwtRole } from '../../services/apiClient';
import { useLanguage } from '../../context/LanguageContext';

interface QRModalProps {
  isOpen: boolean;
  onClose: () => void;
  abhaId?: string;
  userName?: string;
  patientId?: string;
}

export const QRModal: React.FC<QRModalProps> = ({
  isOpen,
  onClose,
  abhaId = '91-8472-9104-5821@abdm',
  userName,
  patientId,
}) => {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [qrToken, setQrToken] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [timeLeft, setTimeLeft] = useState<string>('30:00');
  const [error, setError] = useState<string | null>(null);

  // Resolved display name
  const effectiveUserName = userName || 'Patient';

  const fetchSecureToken = useCallback(async (regenerate = false) => {
    const token = getAuthToken();
    const role = token ? parseJwtRole(token) : null;
    if (!token || !['PATIENT', 'ADMIN', 'SUPER_ADMIN', 'CAREGIVER'].includes(role || '')) {
      setQrToken('');
      setExpiresAt(null);
      setError('Patient session not active in this portal. Please sign in as the Patient to view or generate your Health QR.');
      return;
    }

    setIsRefreshing(true);
    setError(null);
    try {
      const data = await healthShareApi.generateQRToken(30, {
        patientName: effectiveUserName,
        abhaId,
        patientId,
        regenerate,
      });
      setQrToken(data.token);
      setExpiresAt(new Date(data.expiresAt));
      window.dispatchEvent(new CustomEvent('health-share:qr-updated', { detail: data }));
    } catch (err: any) {
      console.error('Failed to generate persisted QR token:', err);
      setQrToken('');
      setExpiresAt(null);
      setError(err?.message || t('qr.generation_failed', 'Unable to generate secure QR pass. Please try again.'));
    } finally {
      setIsRefreshing(false);
    }
  }, [effectiveUserName, abhaId, patientId, t]);

  useEffect(() => {
    if (isOpen) {
      window.dispatchEvent(new CustomEvent('dismiss_access_request_toasts'));
      fetchSecureToken(false);
    }
  }, [isOpen, fetchSecureToken]);

  const handleSaveQrPass = async () => {
    if (!qrToken) return;
    try {
      const canvas = document.createElement('canvas');
      await QRCode.toCanvas(canvas, qrToken, {
        width: 512,
        margin: 4,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0b1329',
          light: '#ffffff',
        },
      });
      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `medicare-health-qr-${qrToken}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2500);
    } catch (downloadErr) {
      console.error('Failed to export QR pass PNG:', downloadErr);
      setError(t('qr.download_failed', 'Unable to export QR image. Please try copying the token instead.'));
    }
  };

  useEffect(() => {
    if (!expiresAt) return;
    const interval = setInterval(() => {
      const diff = expiresAt.getTime() - Date.now();
      if (diff <= 0) {
        setTimeLeft('Expired');
        clearInterval(interval);
      } else {
        const mins = Math.floor(diff / 60000);
        const secs = Math.floor((diff % 60000) / 1000);
        setTimeLeft(`${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [expiresAt]);

  // Handle Escape key to close modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="qr-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 dark:bg-slate-950/85 backdrop-blur-md font-sans"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 15 }}
            transition={{ type: 'spring', stiffness: 350, damping: 25 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-white space-y-6 relative overflow-hidden text-center font-sans"
          >
            {/* BACKGROUND DECORATIVE GLOW */}
            <div className="absolute -top-16 -right-16 w-44 h-44 bg-teal-500/15 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-16 -left-16 w-44 h-44 bg-cyan-500/15 rounded-full blur-3xl pointer-events-none" />

            {/* CLOSE BUTTON */}
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }}
              className="absolute top-4 right-4 p-2.5 rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer z-50 shadow-xs"
              aria-label={t('requests.close', 'Close modal')}
            >
              <X className="w-4 h-4" />
            </button>

          {/* HEADER BADGE */}
          <div className="space-y-2 relative z-10">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-500/15 text-[#00a896] dark:text-cyan-300 text-[10px] font-extrabold uppercase border border-teal-500/30">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>{t('qr.official_title', 'Official Patient Health QR')}</span>
            </div>
            
            <div className="pt-1">
              <h3 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">{effectiveUserName}</h3>
            </div>
          </div>
          
          <div className="bg-teal-50/80 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/40 p-2.5 rounded-xl">
             <p className="text-xs font-bold text-teal-800 dark:text-teal-300 flex items-center justify-center gap-1.5">
               <UserCheck className="w-4 h-4 text-[#00a896]" />
               {t('qr.doctor_instructions', 'Present this QR code to your doctor to share medical records')}
             </p>
          </div>

          {/* REAL VECTOR QR CODE DISPLAY WITH HIGH-TECH HUD CORNERS & SCANNING LASER */}
          <div className="relative p-5 rounded-3xl bg-slate-50 dark:bg-slate-950 border-2 border-teal-500/30 dark:border-cyan-500/30 shadow-xl mx-auto w-64 h-64 flex items-center justify-center group overflow-hidden">
            
            <AnimatePresence>
              {isRefreshing && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-white/80 dark:bg-slate-950/80 backdrop-blur-sm z-40 flex items-center justify-center"
                >
                  <RefreshCw className="w-8 h-8 text-[#00a896] animate-spin" />
                </motion.div>
              )}
            </AnimatePresence>
            
            {/* HUD CORNER BRACKETS */}
            <div className="absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-[#00a896] dark:border-cyan-400 z-30 pointer-events-none" />
            <div className="absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-[#00a896] dark:border-cyan-400 z-30 pointer-events-none" />
            <div className="absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-[#00a896] dark:border-cyan-400 z-30 pointer-events-none" />
            <div className="absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-[#00a896] dark:border-cyan-400 z-30 pointer-events-none" />

            {/* REAL ABDM VECTOR QR ENCODING ONLY PERSISTED SECURE TOKEN */}
            {error ? (
              <div className="flex flex-col items-center justify-center gap-3 px-4 text-center">
                <AlertCircle className="w-8 h-8 text-rose-500" />
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 leading-relaxed">
                  {error}
                </p>
                <button
                  type="button"
                  onClick={() => fetchSecureToken(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#00a896] text-white text-xs font-bold cursor-pointer hover:bg-[#00897b] transition-colors"
                >
                  {t('common.retry', 'Retry')}
                </button>
              </div>
            ) : qrToken ? (
              <ABDMQRCodeSVG value={qrToken} size={210} />
            ) : (
              <RefreshCw className="w-8 h-8 text-[#00a896] animate-spin" />
            )}
          </div>

          <div className="text-center mt-[-4px] space-y-1.5">
            {qrToken && (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs font-extrabold text-slate-800 dark:text-slate-100 select-all">
                <span>{qrToken}</span>
              </div>
            )}
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('qr.scan_instructions', 'Scan with any ABDM-compliant scanner or hospital desk')}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 inline shrink-0" />
              <span>{t('qr.security_notice', 'Encrypted for secure check-in')}</span>
              <span>•</span>
              <span>{timeLeft === 'Expired' ? t('qr.session_expired', 'Session expired') : `${t('qr.valid_for', 'Valid for')} ${timeLeft}`}</span>
            </p>
          </div>

          {/* ACTION BUTTONS */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={!qrToken || isRefreshing}
              onClick={() => {
                if (!qrToken) return;
                navigator.clipboard.writeText(qrToken);
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              }}
              className="py-3 px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-extrabold text-xs transition-all border border-slate-300 dark:border-slate-700 flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">{t('qr.copied', 'Copied!')}</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>{t('qr.copy_token', 'Copy QR Token')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!qrToken || isRefreshing}
              onClick={handleSaveQrPass}
              className="py-3 px-4 rounded-2xl bg-[#00a896] hover:bg-[#00897b] text-white font-extrabold text-xs transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {downloaded ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>{t('qr.saved', 'Saved!')}</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>{t('qr.save_pass', 'Save QR Pass')}</span>
                </>
              )}
            </button>
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={() => fetchSecureToken(true)}
              disabled={isRefreshing}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs transition-colors border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{t('qr.regenerate', 'Regenerate Secure QR')}</span>
            </button>
          </div>
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
  );
};

