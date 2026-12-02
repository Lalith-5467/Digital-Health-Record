import React, { useEffect, useState, useCallback } from 'react';
import { FileText, ShieldCheck, Lock, Save, Loader2, CheckCircle2, AlertCircle, Plus, Trash2 } from 'lucide-react';
import { settingsApi, type LegalDocumentEntity, type LegalSectionItem } from '../../services/dhrApis';

interface LegalDocumentsEditorCardProps {
  onShowToast?: (msg: string, type?: 'success' | 'error') => void;
  isViewOnly?: boolean;
}

const PORTAL_OPTIONS = [
  { id: 'patient', label: 'Patient Portal' },
  { id: 'doctor', label: 'Doctor Portal' },
  { id: 'pharmacist', label: 'Pharmacist Portal' },
  { id: 'nurse', label: 'Nurse Portal' },
  { id: 'caregiver', label: 'Caregiver Portal' },
  { id: 'insurance', label: 'Insurance / TPA Portal' },
  { id: 'hospital', label: 'Hospital Portal' },
  { id: 'admin', label: 'Admin Console' },
  { id: 'general', label: 'General (Footer)' },
];

/**
 * Admin & Super Admin editor for portal-specific MySQL-stored Legal & Compliance documents
 * (Terms of Service, ABDM Healthcare Protocol, Privacy Policy).
 */
export const LegalDocumentsEditorCard: React.FC<LegalDocumentsEditorCardProps> = ({
  onShowToast,
  isViewOnly = false,
}) => {
  const [docs, setDocs] = useState<LegalDocumentEntity[]>([]);
  const [selectedPortal, setSelectedPortal] = useState<string>('patient');
  const [selectedSlug, setSelectedSlug] = useState<string>('terms');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Editable draft state for selected document
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [badgeText, setBadgeText] = useState('');
  const [version, setVersion] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [summaryBanner, setSummaryBanner] = useState('');
  const [sections, setSections] = useState<LegalSectionItem[]>([]);

  const hydrateDraft = useCallback((doc: LegalDocumentEntity) => {
    setTitle(doc.title || '');
    setSubtitle(doc.subtitle || '');
    setBadgeText(doc.badgeText || '');
    setVersion(doc.version || '');
    setEffectiveDate(doc.effectiveDate || '');
    setSummaryBanner(doc.summaryBanner || '');
    setSections(Array.isArray(doc.sections) ? doc.sections.map((s) => ({ ...s })) : []);
  }, []);

  const loadDocuments = useCallback(async (portalToLoad: string) => {
    setLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await settingsApi.getLegalDocuments(portalToLoad);
      const list = Array.isArray(res?.data) ? res.data : [];
      setDocs(list);
      const current = list.find((d) => d.slug === selectedSlug) || list[0];
      if (current) {
        setSelectedSlug(current.slug);
        hydrateDraft(current);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load legal documents from MySQL.');
    } finally {
      setLoading(false);
    }
  }, [selectedSlug, hydrateDraft]);

  useEffect(() => {
    loadDocuments(selectedPortal);
  }, [selectedPortal]);

  const handleSelectSlug = (slug: string) => {
    setSelectedSlug(slug);
    setStatusMsg('');
    setErrorMsg('');
    const found = docs.find((d) => d.slug === slug);
    if (found) hydrateDraft(found);
  };

  const handleUpdateSection = (idx: number, field: keyof LegalSectionItem, val: string) => {
    setSections((prev) => prev.map((sec, i) => (i === idx ? { ...sec, [field]: val } : sec)));
  };

  const handleAddSection = () => {
    setSections((prev) => [
      ...prev,
      { heading: `${prev.length + 1}. New Clause`, body: '', icon: 'check' },
    ]);
  };

  const handleRemoveSection = (idx: number) => {
    setSections((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (isViewOnly || !selectedSlug) return;
    setSaving(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await settingsApi.updateLegalDocument(
        selectedSlug,
        {
          portal: selectedPortal,
          title,
          subtitle,
          badgeText,
          version,
          effectiveDate,
          summaryBanner,
          sections,
        },
        selectedPortal
      );
      const updatedDoc = res?.data;
      if (updatedDoc) {
        setDocs((prev) => prev.map((d) => (d.slug === updatedDoc.slug ? updatedDoc : d)));
        hydrateDraft(updatedDoc);
      }
      const okMsg = `${title} (${selectedPortal} portal) saved to MySQL database.`;
      setStatusMsg(okMsg);
      if (onShowToast) onShowToast(okMsg, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Failed to save legal document.';
      setErrorMsg(msg);
      if (onShowToast) onShowToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-5 sm:p-6 rounded-3xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-3">
        <div>
          <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#00a896]" />
            <span>Portal-Specific Legal, Privacy &amp; ABDM Protocol Documents (MySQL)</span>
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Select a portal below to customize its dedicated Terms of Service, ABDM Protocol, and Privacy Policy stored in MySQL.
          </p>
        </div>

        <button
          type="button"
          disabled={saving || loading || isViewOnly}
          onClick={handleSave}
          className="px-4 h-9 rounded-xl text-xs font-bold bg-[#00a896] hover:bg-teal-600 text-white shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>{saving ? 'Saving...' : 'Save Document to DB'}</span>
        </button>
      </div>

      {/* PORTAL SELECTOR */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
          Portal:
        </span>
        {PORTAL_OPTIONS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setSelectedPortal(p.id)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
              selectedPortal === p.id
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white shadow-xs'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* DOCUMENT SLUG TABS */}
      <div className="flex flex-wrap gap-2 pt-1">
        {docs.map((d) => (
          <button
            key={`${d.portal}-${d.slug}`}
            type="button"
            onClick={() => handleSelectSlug(d.slug)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
              selectedSlug === d.slug
                ? 'bg-[#00a896] text-white border-[#00a896] shadow-xs'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#00a896]'
            }`}
          >
            {d.slug === 'terms' ? <FileText className="w-3.5 h-3.5" /> : d.slug === 'privacy' ? <Lock className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            <span>{d.slug === 'terms' ? 'Terms of Service' : d.slug === 'abdm' ? 'ABDM Protocol' : 'Privacy Policy'}</span>
          </button>
        ))}
      </div>

      {statusMsg && (
        <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-xs text-slate-400">Loading {selectedPortal} compliance documents from MySQL...</div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">Title</label>
              <input
                type="text"
                value={title}
                disabled={isViewOnly}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">Badge Text</label>
              <input
                type="text"
                value={badgeText}
                disabled={isViewOnly}
                onChange={(e) => setBadgeText(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">Version</label>
              <input
                type="text"
                value={version}
                disabled={isViewOnly}
                onChange={(e) => setVersion(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono font-semibold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">Effective Date</label>
              <input
                type="text"
                value={effectiveDate}
                disabled={isViewOnly}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">Subtitle</label>
            <input
              type="text"
              value={subtitle}
              disabled={isViewOnly}
              onChange={(e) => setSubtitle(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">Summary Banner</label>
            <textarea
              rows={2}
              value={summaryBanner}
              disabled={isViewOnly}
              onChange={(e) => setSummaryBanner(e.target.value)}
              className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white resize-y"
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Document Clauses</label>
              {!isViewOnly && (
                <button
                  type="button"
                  onClick={handleAddSection}
                  className="text-[11px] font-bold text-[#00a896] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Clause</span>
                </button>
              )}
            </div>

            {sections.map((sec, idx) => (
              <div key={idx} className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={sec.heading}
                    disabled={isViewOnly}
                    onChange={(e) => handleUpdateSection(idx, 'heading', e.target.value)}
                    placeholder="Clause heading"
                    className="flex-1 h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                  />
                  {!isViewOnly && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSection(idx)}
                      aria-label="Remove clause"
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  value={sec.body}
                  disabled={isViewOnly}
                  onChange={(e) => handleUpdateSection(idx, 'body', e.target.value)}
                  placeholder="Clause body text"
                  className="w-full p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 resize-y"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
