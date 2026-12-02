import React, { useEffect, useState, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldCheck,
  FileText,
  Lock,
  Check,
  X,
  Scale,
  Activity,
  KeyRound,
  Eye,
  AlertCircle,
  RotateCw,
  Calendar,
} from 'lucide-react';
import { settingsApi, type LegalDocumentEntity } from '../../services/dhrApis';

export type LegalTab = 'terms' | 'abdm' | 'privacy';

interface TermsProtocolModalProps {
  isOpen: boolean;
  portal?: string;
  initialTab?: LegalTab;
  onClose: () => void;
  onAccept?: () => void;
}

const PORTAL_LABELS: Record<string, string> = {
  general: 'MediCare Platform',
  patient: 'Patient Portal',
  doctor: 'Doctor Portal',
  nurse: 'Nurse Portal',
  pharmacist: 'Pharmacist Portal',
  caregiver: 'Caregiver Portal',
  insurance: 'Insurance / TPA Portal',
  hospital: 'Hospital Portal',
  admin: 'Admin Directorate Console',
};

const renderSectionIcon = (iconName?: string) => {
  switch ((iconName || '').toLowerCase()) {
    case 'key':
      return <KeyRound className="w-3.5 h-3.5 text-[#00a896] shrink-0" />;
    case 'activity':
      return <Activity className="w-3.5 h-3.5 text-[#00a896] shrink-0" />;
    case 'lock':
      return <Lock className="w-3.5 h-3.5 text-[#00a896] shrink-0" />;
    case 'shield':
      return <ShieldCheck className="w-3.5 h-3.5 text-[#00a896] shrink-0" />;
    case 'eye':
      return <Eye className="w-3.5 h-3.5 text-[#00a896] shrink-0" />;
    case 'scale':
      return <Scale className="w-3.5 h-3.5 text-[#00a896] shrink-0" />;
    case 'file':
      return <FileText className="w-3.5 h-3.5 text-[#00a896] shrink-0" />;
    case 'check':
    default:
      return <Check className="w-3.5 h-3.5 text-[#00a896] shrink-0" />;
  }
};

const renderTabIcon = (slug: string) => {
  if (slug === 'terms') return <Scale className="w-3.5 h-3.5" />;
  if (slug === 'privacy') return <Lock className="w-3.5 h-3.5" />;
  return <ShieldCheck className="w-3.5 h-3.5" />;
};

const getTabShortLabel = (slug: string, fallbackTitle: string) => {
  if (slug === 'terms') return 'Terms of Service';
  if (slug === 'abdm') return 'ABDM Healthcare Protocol';
  if (slug === 'privacy') return 'Privacy Policy';
  return fallbackTitle;
};

/**
 * Interactive modal that fetches and renders portal-specific Terms of Service,
 * ABDM Healthcare Protocol, and Privacy Policy directly from MySQL (`/api/settings/legal?portal=...`).
 */
export const TermsProtocolModal: React.FC<TermsProtocolModalProps> = ({
  isOpen,
  portal = 'general',
  initialTab = 'terms',
  onClose,
  onAccept,
}) => {
  const normalizedPortal = (portal || 'general').toLowerCase().trim();
  const [activeSlug, setActiveSlug] = useState<string>(initialTab);
  const [documents, setDocuments] = useState<LegalDocumentEntity[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const loadedPortalRef = useRef<string | null>(null);

  const fetchDocuments = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await settingsApi.getLegalDocuments(normalizedPortal);
      const list = Array.isArray(res?.data) ? res.data : [];
      if (list.length === 0) {
        throw new Error('No compliance documents found in database.');
      }
      setDocuments(list);
      loadedPortalRef.current = normalizedPortal;
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load compliance documents from backend server.');
    } finally {
      setLoading(false);
    }
  }, [normalizedPortal]);

  useEffect(() => {
    if (isOpen) {
      setActiveSlug(initialTab);
      if (loadedPortalRef.current !== normalizedPortal || documents.length === 0) {
        fetchDocuments();
      }
    }
  }, [isOpen, initialTab, normalizedPortal, documents.length, fetchDocuments]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const activeDoc =
    documents.find((d) => d.slug === activeSlug) ||
    documents[0] ||
    null;

  const portalLabel = PORTAL_LABELS[normalizedPortal] || 'MediCare Portal';

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-slate-900/60 backdrop-blur-xs"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="legal-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col max-h-[88vh]"
          >
            {/* HEADER */}
            <div className="px-5 sm:px-6 py-4 bg-slate-50/90 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#00a896]/10 border border-[#00a896]/25 flex items-center justify-center shrink-0">
                  {activeSlug === 'terms' ? (
                    <FileText className="w-4.5 h-4.5 text-[#00a896]" />
                  ) : activeSlug === 'privacy' ? (
                    <Lock className="w-4.5 h-4.5 text-[#00a896]" />
                  ) : (
                    <ShieldCheck className="w-4.5 h-4.5 text-[#00a896]" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 id="legal-modal-title" className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-tight">
                      {activeDoc?.title || `${portalLabel} Compliance`}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#00a896]/10 text-[#00a896] border border-[#00a896]/20">
                      {portalLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {activeDoc?.subtitle || 'Loaded securely from MediCare MySQL registry'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* DYNAMIC TAB SWITCHER */}
            <div className="px-5 sm:px-6 pt-2.5 pb-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1 sm:gap-2 shrink-0">
              {documents.length > 0 ? (
                documents.map((doc) => (
                  <button
                    key={`${doc.portal}-${doc.slug}`}
                    type="button"
                    onClick={() => setActiveSlug(doc.slug)}
                    className={`px-3 sm:px-3.5 py-2.5 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 cursor-pointer ${
                      activeDoc?.slug === doc.slug
                        ? 'border-[#00a896] text-[#00a896]'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {renderTabIcon(doc.slug)}
                    <span>{getTabShortLabel(doc.slug, doc.title)}</span>
                  </button>
                ))
              ) : (
                <div className="py-2.5 text-xs font-semibold text-slate-400">
                  Loading portal compliance tabs...
                </div>
              )}
            </div>

            {/* SCROLLABLE CONTENT BODY */}
            <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-xs sm:text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
              {loading ? (
                <div className="space-y-4 animate-pulse py-2">
                  <div className="h-14 rounded-xl bg-slate-100 dark:bg-slate-800" />
                  <div className="space-y-2">
                    <div className="h-4 w-48 rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="h-12 rounded bg-slate-100 dark:bg-slate-800" />
                  </div>
                  <div className="space-y-2">
                    <div className="h-4 w-56 rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="h-12 rounded bg-slate-100 dark:bg-slate-800" />
                  </div>
                </div>
              ) : errorMsg ? (
                <div className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-center space-y-3 my-4">
                  <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
                  <p className="text-xs font-bold text-rose-700 dark:text-rose-300">{errorMsg}</p>
                  <button
                    type="button"
                    onClick={fetchDocuments}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Retry Loading</span>
                  </button>
                </div>
              ) : activeDoc ? (
                <>
                  {/* METADATA PILLS */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2">
                      {activeDoc.badgeText && (
                        <span className="px-2.5 py-0.5 rounded-full font-bold bg-[#00a896]/10 text-[#00a896] border border-[#00a896]/25">
                          {activeDoc.badgeText}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full font-mono font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        v{activeDoc.version}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-slate-400 font-medium">
                      <Calendar className="w-3 h-3" />
                      <span>Effective: {activeDoc.effectiveDate}</span>
                    </span>
                  </div>

                  {/* SUMMARY CALLOUT */}
                  <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/50 text-teal-900 dark:text-teal-200 text-xs">
                    {activeDoc.summaryBanner}
                  </div>

                  {/* CLAUSE SECTIONS FROM DB */}
                  <div className="space-y-4">
                    {activeDoc.sections.map((section, idx) => (
                      <section
                        key={idx}
                        className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 space-y-1.5"
                      >
                        <h4 className="text-xs font-extrabold tracking-wide text-slate-900 dark:text-white flex items-center gap-1.5">
                          {renderSectionIcon(section.icon)}
                          <span>{section.heading}</span>
                        </h4>
                        <p className="text-slate-600 dark:text-slate-300">{section.body}</p>
                      </section>
                    ))}
                  </div>
                </>
              ) : null}
            </div>

            {/* FOOTER */}
            <div className="px-5 sm:px-6 py-3.5 bg-slate-50/90 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 h-9 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-600 transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={loading || Boolean(errorMsg) || !activeDoc}
                onClick={() => {
                  if (onAccept) onAccept();
                  onClose();
                }}
                className="px-5 h-9 rounded-xl text-xs font-bold text-white bg-[#00a896] hover:bg-teal-600 shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>I Understand &amp; Accept</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
