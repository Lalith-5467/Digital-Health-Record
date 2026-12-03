import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { X, Calendar, Copy, Bookmark } from 'lucide-react';

interface DoctorVisitPrepModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveQuestionsNote: (title: string, questions: string[]) => void;
  onCopyText: (text: string) => void;
  activeMeds?: Array<{ name: string; dosage: string }>;
  nextAppointmentLabel?: string;
}

export const DoctorVisitPrepModal: React.FC<DoctorVisitPrepModalProps> = ({
  isOpen,
  onClose,
  onSaveQuestionsNote,
  onCopyText,
  activeMeds = [],
  nextAppointmentLabel,
}) => {
  const [reason, setReason] = useState<'General Check-Up' | 'New Symptoms' | 'Follow-Up' | 'Medication Review'>('New Symptoms');

  const buildQuestions = (selectedReason: typeof reason): string[] => {
    if (selectedReason === 'General Check-Up') {
      return [
        'Am I up to date on all recommended preventive health screenings?',
        'Which baseline blood tests (CBC, HbA1c, lipid panel, kidney/thyroid) are due now?',
        'How can I optimize my sleep, blood pressure, and cardiovascular fitness?',
      ];
    }
    if (selectedReason === 'Follow-Up') {
      return [
        'Have my previous lab results and vital signs improved compared to my last visit?',
        'Should I continue my current care plan without changes?',
        'When should I schedule my next follow-up review?',
      ];
    }
    if (selectedReason === 'Medication Review') {
      if (activeMeds.length > 0) {
        const medNames = activeMeds.slice(0, 3).map((m) => `${m.name}${m.dosage ? ` (${m.dosage})` : ''}`).join(', ');
        return [
          `Are my current ${activeMeds.length} active medication(s) — ${medNames} — working safely together?`,
          `Are there specific side effects or food timing instructions to monitor for ${activeMeds[0].name}?`,
          'Do any of my active doses need adjustment or follow-up lab monitoring?',
        ];
      }
      return [
        'Do I need any prescribed medications or routine supplements based on my recent history?',
        'Which over-the-counter medicines or pain relievers should I avoid given my profile?',
        'Are there specific warning signs or side effects I should monitor if starting new therapy?',
      ];
    }
    return [
      'What are the most likely causes of these specific symptoms?',
      'Which diagnostic tests or lab work would clarify what is going on?',
      'Should I make any immediate lifestyle, hydration, or dietary adjustments?',
      'What warning signs should prompt urgent or emergency medical care?',
    ];
  };

  const [questions, setQuestions] = useState<string[]>(() => buildQuestions('New Symptoms'));

  useEffect(() => {
    setQuestions(buildQuestions(reason));
  }, [reason, activeMeds]);

  if (!isOpen) return null;

  const handleReasonChange = (r: typeof reason) => {
    setReason(r);
    setQuestions(buildQuestions(r));
  };

  const fullText = `Doctor Visit Preparation (${reason}):\n` + questions.map((q, i) => `${i + 1}. ${q}`).join('\n');

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 sm:p-8 space-y-5 shadow-2xl relative text-xs font-sans text-slate-900 dark:text-white"
      >
        {/* HEADER */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Prepare for Doctor Visit</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {nextAppointmentLabel ? `Next Visit: ${nextAppointmentLabel}` : 'Tailored clinical question checklist'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* VISIT REASON SELECTOR */}
        <div className="space-y-2">
          <label className="block text-[11px] text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider">Select Visit Reason</label>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            {(['New Symptoms', 'General Check-Up', 'Follow-Up', 'Medication Review'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => handleReasonChange(r)}
                className={`p-3 rounded-2xl border text-left font-bold transition-all cursor-pointer ${
                  reason === r
                    ? 'bg-[#00a896] text-white border-teal-500 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {/* GENERATED QUESTIONS LIST */}
        <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase block tracking-wider">Recommended Questions for Doctor</span>
          <ul className="space-y-2 text-slate-800 dark:text-slate-200">
            {questions.map((q, i) => (
              <li key={q} className="flex gap-2 leading-relaxed">
                <span className="text-[#00897b] dark:text-cyan-300 font-bold">{i + 1}.</span>
                <span>{q}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* ACTIONS */}
        <div className="pt-1 flex justify-between gap-3 font-bold text-xs">
          <button
            onClick={() => onCopyText(fullText)}
            className="flex-1 py-3 px-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-cyan-300 border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-4 h-4" />
            <span>Copy List</span>
          </button>

          <button
            onClick={() => {
              onSaveQuestionsNote(`Doctor Prep: ${reason}`, questions);
              onClose();
            }}
            className="flex-1 py-3 px-3 rounded-2xl bg-[#00a896] hover:bg-[#00897b] text-white flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Bookmark className="w-4 h-4" />
            <span>Save to Notes</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
};
