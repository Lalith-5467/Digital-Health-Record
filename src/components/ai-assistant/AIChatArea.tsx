import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  User,
  Copy,
  ThumbsUp,
  ThumbsDown,
  RotateCcw,
  Bookmark,
  AlertTriangle,
  Mic,
  MicOff,
  Paperclip,
  Settings,
  History,
  Bot,
  Sparkles,
  BookOpen,
  ClipboardCheck,
  Pill,
  Stethoscope,
  ArrowUpRight,
  FileText,
  X,
  Check
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { ChatMessage } from './aiAssistantData';
import { FormattedAiMessage } from './FormattedAiMessage';

export interface AttachableMedicalRecord {
  id: string;
  title: string;
  type: string;
  recordDate: string;
  status?: string;
}

interface AIChatAreaProps {
  messages: ChatMessage[];
  isTyping: boolean;
  onSendMessage: (query: string) => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onOpenDoctorPrep: () => void;
  onOpenTermExplainer: () => void;
  onCopyMessage: (text: string) => void;
  onSaveToNotes: (msg: ChatMessage) => void;
  onFeedback: (msgId: string, isHelpful: boolean) => void;
  onRegenerate: () => void;
  onNavigateSOS: () => void;
  onNavigateHospitals: () => void;
  medicalRecords?: AttachableMedicalRecord[];
  selectedRecordId?: string | null;
  onSelectRecordId?: (recordId: string | null) => void;
  onNotify?: (msg: string) => void;
  responseStyle?: 'Simple' | 'Detailed' | 'Professional';
  languageLabel?: 'English' | 'Tamil' | 'Hindi';
}

export const AIChatArea: React.FC<AIChatAreaProps> = ({
  messages,
  isTyping,
  onSendMessage,
  onOpenHistory,
  onOpenSettings,
  onOpenDoctorPrep,
  onOpenTermExplainer,
  onCopyMessage,
  onSaveToNotes,
  onFeedback,
  onRegenerate,
  onNavigateSOS,
  onNavigateHospitals,
  medicalRecords = [],
  selectedRecordId = null,
  onSelectRecordId,
  onNotify,
  responseStyle = 'Simple',
  languageLabel = 'English',
}) => {
  const { t, language } = useLanguage();
  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const recognitionRef = useRef<any>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const selectedRecord = medicalRecords.find((r) => r.id === selectedRecordId) || null;

  useEffect(() => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setSpeechSupported(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = language === 'ta' ? 'ta-IN' : 'en-US';

      rec.onstart = () => {
        setIsListening(true);
      };

      rec.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        if (transcript) {
          setInputText(prev => {
            const base = prev.trim();
            return base ? `${base} ${transcript}` : transcript;
          });
        }
      };

      rec.onerror = (event: any) => {
        console.warn('[SpeechRecognition] error:', event.error);
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = rec;
      setSpeechSupported(true);
    } catch (e) {
      console.warn('Speech recognition setup error:', e);
      setSpeechSupported(false);
    }

    return () => {
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch {}
      }
    };
  }, [language]);

  const toggleListening = () => {
    if (!speechSupported || !recognitionRef.current) {
      onNotify?.('Voice input requires Chrome or Edge browser support.');
      return;
    }

    if (isListening) {
      try {
        recognitionRef.current.stop();
      } catch {}
      setIsListening(false);
    } else {
      try {
        recognitionRef.current.lang = language === 'ta' ? 'ta-IN' : 'en-US';
        recognitionRef.current.start();
      } catch (err: any) {
        console.warn('Failed to start speech recognition:', err);
        setIsListening(false);
      }
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!inputText.trim() && !selectedRecord) || isTyping) return;
    const text = inputText.trim() || `Analyze my attached record: ${selectedRecord?.title}`;
    setInputText('');
    setAttachMenuOpen(false);
    onSendMessage(text);
  };

  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-3xl h-[680px] flex flex-col justify-between shadow-sm relative overflow-hidden text-xs font-sans text-slate-900 dark:text-white">
      
      {/* CHAT HEADER BAR */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/90 dark:bg-slate-950/60 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-2xl bg-teal-500/12 border border-teal-500/25 flex items-center justify-center text-[#00a896] dark:text-cyan-300 font-bold">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-1.5">
              <span>{t('ai.companion_title', 'AI Health Companion')}</span>
              <Sparkles className="w-3.5 h-3.5 text-[#00a896]" />
            </h4>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('ai.companion_subtitle', 'ABDM Verified Guidance')} · {responseStyle} · {languageLabel}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={onOpenHistory}
            className="p-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
            title="Chat History"
          >
            <History className="w-4 h-4 text-[#00a896] dark:text-cyan-400" />
          </button>
          <button
            onClick={onOpenSettings}
            className="p-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
            title="Chat Settings"
          >
            <Settings className="w-4 h-4 text-slate-600 dark:text-purple-400" />
          </button>
        </div>
      </div>

      {/* MESSAGES AREA */}
      <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 scrollbar-thin">
        {messages.length === 0 ? (
          /* WELCOME SCREEN */
          <div className="py-8 space-y-6 text-center animate-in fade-in duration-300">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#00a896]/15 to-cyan-500/15 border border-teal-500/25 flex items-center justify-center mx-auto text-[#00a896]">
              <Stethoscope className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                {t('ai.welcome_heading', 'Clinical AI Health Companion')}
              </h3>
              <p className="text-slate-600 dark:text-slate-300 text-xs leading-relaxed">
                {t('ai.welcome_desc', 'Ask about symptoms, decode lab terms, review attached medical records, check active medicines, or generate a visit checklist tailored to your records.')}
              </p>
            </div>

            {/* QUICK PROMPT CHIPS */}
            <div className="space-y-3 max-w-lg mx-auto text-left">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block text-center">
                {t('ai.try_asking', 'Recommended Starting Prompts')}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                <button
                  onClick={() => onSendMessage('Check my Health Snapshot')}
                  className="p-3.5 bg-slate-50 dark:bg-slate-950 hover:bg-teal-50/60 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl text-slate-800 dark:text-slate-200 text-left transition-all cursor-pointer hover:border-[#00a896] flex items-start gap-2.5"
                >
                  <Sparkles className="w-4 h-4 text-[#00a896] shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold block text-slate-900 dark:text-white">Personal Health Summary</strong>
                    <span className="text-slate-500 dark:text-slate-400">Review vitals, records & schedule</span>
                  </div>
                </button>
                <button
                  onClick={onOpenTermExplainer}
                  className="p-3.5 bg-slate-50 dark:bg-slate-950 hover:bg-teal-50/60 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl text-slate-800 dark:text-cyan-300 text-left transition-all cursor-pointer hover:border-[#00a896] flex items-start gap-2.5"
                >
                  <BookOpen className="w-4 h-4 text-sky-600 dark:text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold block text-slate-900 dark:text-white">Decode Medical Terms</strong>
                    <span className="text-slate-500 dark:text-slate-400">HbA1c, Lipid Panel, ECG, BP & labs</span>
                  </div>
                </button>
                <button
                  onClick={onOpenDoctorPrep}
                  className="p-3.5 bg-slate-50 dark:bg-slate-950 hover:bg-teal-50/60 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl text-slate-800 dark:text-purple-300 text-left transition-all cursor-pointer hover:border-[#00a896] flex items-start gap-2.5"
                >
                  <ClipboardCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold block text-slate-900 dark:text-white">Doctor Visit Prep</strong>
                    <span className="text-slate-500 dark:text-slate-400">Build tailored visit questions</span>
                  </div>
                </button>
                <button
                  onClick={() => onSendMessage('Tell me about my active medicines')}
                  className="p-3.5 bg-slate-50 dark:bg-slate-950 hover:bg-teal-50/60 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl text-slate-800 dark:text-emerald-300 text-left transition-all cursor-pointer hover:border-[#00a896] flex items-start gap-2.5"
                >
                  <Pill className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold block text-slate-900 dark:text-white">Medicines & Reminders</strong>
                    <span className="text-slate-500 dark:text-slate-400">Check active doses & allergies</span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-3 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.sender === 'ai' && (
                <div className="w-8 h-8 rounded-xl bg-teal-500/12 border border-teal-500/25 flex items-center justify-center text-[#00a896] dark:text-cyan-300 shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
              )}

              <div className={`space-y-2 max-w-[86%] sm:max-w-[78%] flex flex-col ${
                msg.sender === 'user' ? 'items-end' : 'items-start'
              }`}>
                {/* EMERGENCY BANNER CARD IF DETECTED */}
                {msg.isEmergencyAlert && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/90 border-2 border-rose-500 space-y-2 text-rose-900 dark:text-rose-200 text-xs shadow-sm w-full">
                    <div className="flex items-center gap-2 font-bold text-rose-600 dark:text-rose-300">
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                      <span>Potential Emergency Detected</span>
                    </div>
                    <p className="text-[11px] font-medium">
                      If you are experiencing severe chest pain, heavy bleeding, or difficulty breathing, seek immediate emergency medical care.
                    </p>
                    <div className="flex gap-2 pt-1 font-semibold">
                      <button
                        onClick={onNavigateSOS}
                        className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white cursor-pointer shadow-xs"
                      >
                        Open SOS & Emergency
                      </button>
                      <button
                        onClick={onNavigateHospitals}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-cyan-300 border border-slate-300 dark:border-slate-700 cursor-pointer"
                      >
                        Find Hospitals
                      </button>
                    </div>
                  </div>
                )}

                {/* BUBBLE CONTENT */}
                <div className={`px-4 py-3.5 rounded-2xl border ${
                  msg.sender === 'user'
                    ? 'bg-gradient-to-r from-[#00a896] to-teal-600 text-white border-teal-500/40 rounded-tr-none font-semibold shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 rounded-tl-none leading-relaxed shadow-xs'
                }`}>
                  {msg.attachedRecord && (
                    <div
                      className={`mb-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-semibold border ${
                        msg.sender === 'user'
                          ? 'bg-white/15 border-white/25 text-white'
                          : 'bg-teal-500/10 border-teal-500/25 text-[#00897b] dark:text-cyan-300'
                      }`}
                    >
                      <FileText className="w-3 h-3" />
                      <span>Attached: {msg.attachedRecord.title}</span>
                    </div>
                  )}

                  <FormattedAiMessage content={msg.content} isUser={msg.sender === 'user'} />

                  <span className={`text-[10px] block text-right mt-2 ${
                    msg.sender === 'user' ? 'text-teal-50/85' : 'text-slate-400 dark:text-slate-500'
                  }`}>
                    {msg.timestamp}
                  </span>
                </div>

                {/* AI ACTION BUTTONS */}
                {msg.sender === 'ai' && (
                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5 px-1">
                    <button onClick={() => onCopyMessage(msg.content)} className="hover:text-[#00a896] dark:hover:text-cyan-300 flex items-center gap-1 cursor-pointer font-medium">
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </button>

                    <button onClick={() => onSaveToNotes(msg)} className="hover:text-purple-600 dark:hover:text-purple-300 flex items-center gap-1 cursor-pointer font-medium">
                      {msg.savedToNotes ? <Check className="w-3 h-3 text-emerald-600" /> : <Bookmark className="w-3 h-3" />}
                      <span>{msg.savedToNotes ? 'Saved' : 'Save Note'}</span>
                    </button>

                    <button onClick={() => onFeedback(msg.id, true)} className="hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer" title="Helpful">
                      <ThumbsUp className={`w-3 h-3 ${msg.isHelpful === true ? 'text-emerald-600 dark:text-emerald-400 fill-emerald-500' : ''}`} />
                    </button>

                    <button onClick={() => onFeedback(msg.id, false)} className="hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer" title="Not helpful">
                      <ThumbsDown className={`w-3 h-3 ${msg.isHelpful === false ? 'text-rose-600 dark:text-rose-400 fill-rose-500' : ''}`} />
                    </button>

                    <button onClick={onRegenerate} className="hover:text-amber-600 dark:hover:text-amber-300 flex items-center gap-1 cursor-pointer font-medium">
                      <RotateCcw className="w-3 h-3" />
                      <span>Regenerate</span>
                    </button>
                  </div>
                )}

                {/* SUGGESTED FOLLOW-UP CHIPS */}
                {msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {msg.suggestedQuestions.map((q) => (
                      <button
                        key={q}
                        onClick={() => onSendMessage(q)}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-950 hover:bg-teal-50 dark:hover:bg-slate-800 text-[#00897b] dark:text-cyan-300 border border-teal-500/25 text-[11px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <ArrowUpRight className="w-3 h-3 shrink-0" />
                        <span>{q}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {msg.sender === 'user' && (
                <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-white shrink-0">
                  <User className="w-4 h-4 text-[#00a896] dark:text-cyan-400" />
                </div>
              )}
            </div>
          ))
        )}

        {/* TYPING INDICATOR */}
        {isTyping && (
          <div className="flex gap-3 items-center text-slate-600 dark:text-slate-400 text-xs">
            <div className="w-8 h-8 rounded-xl bg-teal-500/12 border border-teal-500/25 flex items-center justify-center text-[#00a896] dark:text-cyan-300">
              <Bot className="w-4 h-4" />
            </div>
            <div className="px-3.5 py-2.5 bg-slate-100 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00a896] animate-pulse" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#00a896] animate-pulse delay-100" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#00a896] animate-pulse delay-200" />
              <span className="text-[11px] text-slate-600 dark:text-slate-400 font-medium">Reviewing your verified clinical context...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* ATTACHED RECORD PICKER POPOVER + INPUT CONTAINER */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/80 shrink-0 space-y-2.5 relative">
        {attachMenuOpen && (
          <div className="absolute bottom-full left-4 right-4 mb-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl p-3 space-y-2 z-20 max-h-56 overflow-y-auto">
            <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-[11px] font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#00a896]" />
                <span>Attach Saved Medical Record for AI Review</span>
              </span>
              <button
                type="button"
                onClick={() => setAttachMenuOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {medicalRecords.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 py-2">
                No medical records found in your account yet. Upload a lab report in Medical Records first.
              </p>
            ) : (
              <div className="space-y-1.5">
                {medicalRecords.map((rec) => {
                  const active = rec.id === selectedRecordId;
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => {
                        onSelectRecordId?.(active ? null : rec.id);
                        setAttachMenuOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between transition-colors cursor-pointer ${
                        active
                          ? 'bg-teal-50 dark:bg-teal-950/40 border-[#00a896] text-teal-900 dark:text-cyan-200 font-semibold'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-[#00a896] text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <span className="truncate pr-2">{rec.title}</span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                        {rec.type} · {new Date(rec.recordDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {selectedRecord && (
          <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-500/30 text-[11px] text-teal-900 dark:text-cyan-200">
            <div className="flex items-center gap-1.5 truncate">
              <FileText className="w-3.5 h-3.5 text-[#00a896] shrink-0" />
              <span className="font-semibold truncate">Attached Record: {selectedRecord.title}</span>
            </div>
            <button
              type="button"
              onClick={() => onSelectRecordId?.(null)}
              className="p-0.5 hover:text-rose-600 cursor-pointer shrink-0"
              title="Detach record"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <form onSubmit={handleSend} className="flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              selectedRecord
                ? `Ask about ${selectedRecord.title}...`
                : t('ai.input_placeholder', 'Ask about symptoms, lab terms, medicines, or doctor prep...')
            }
            className="flex-1 px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-[#00a896] font-sans text-xs"
          />

          <button
            type="button"
            onClick={toggleListening}
            className={`p-3 rounded-2xl border transition-all cursor-pointer ${
              isListening
                ? 'bg-rose-500 text-white border-rose-600 animate-pulse ring-2 ring-rose-400'
                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-[#00a896] dark:hover:text-white'
            }`}
            title={isListening ? 'Listening... Click to stop' : 'Voice Input (Speech-to-Text)'}
          >
            {isListening ? <MicOff className="w-4 h-4 animate-bounce" /> : <Mic className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setAttachMenuOpen((prev) => !prev)}
            className={`p-3 rounded-2xl border transition-colors cursor-pointer ${
              selectedRecord || attachMenuOpen
                ? 'bg-teal-50 dark:bg-teal-950/50 border-[#00a896] text-[#00a896]'
                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-[#00a896] dark:hover:text-white'
            }`}
            title="Attach Medical Record"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <button
            type="submit"
            disabled={(!inputText.trim() && !selectedRecord) || isTyping}
            className="p-3 rounded-2xl bg-[#00a896] hover:bg-[#00897b] text-white transition-all shadow-sm cursor-pointer disabled:opacity-50"
            title="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
          {t('ai.emergency_note', 'ABDM Verified AI Companion · Educational guidance only. For emergencies, dial 108 or open SOS.')}
        </p>
      </div>
    </div>
  );
};
