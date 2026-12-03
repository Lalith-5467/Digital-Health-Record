import React from 'react';
import { Plus, Bookmark, BookOpen, ShieldCheck, Bot, ChevronRight } from 'lucide-react';
import type { HealthTopicItem } from './aiAssistantData';

interface AIAssistantProfileSidebarProps {
  onNewChat: () => void;
  onOpenSavedNotes: () => void;
  topics: HealthTopicItem[];
  onSelectTopic: (topic: HealthTopicItem) => void;
  savedNotesCount?: number;
}

export const AIAssistantProfileSidebar: React.FC<AIAssistantProfileSidebarProps> = ({
  onNewChat,
  onOpenSavedNotes,
  topics,
  onSelectTopic,
  savedNotesCount = 0,
}) => {
  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-5 flex flex-col justify-between lg:h-[680px] shadow-sm text-xs font-sans text-slate-900 dark:text-white">
      <div className="space-y-4">
        {/* AVATAR & STATUS */}
        <div className="text-center space-y-2.5 p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800">
          <div className="relative inline-block">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#00a896] via-teal-500 to-cyan-600 flex items-center justify-center text-white shadow-md mx-auto">
              <Bot className="w-7 h-7 text-white" />
            </div>
            <span className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-950 absolute -bottom-0.5 -right-0.5" />
          </div>

          <div>
            <h3 className="font-bold text-slate-900 dark:text-white text-sm tracking-tight">AI Health Assistant</h3>
            <p className="text-[11px] text-[#00897b] dark:text-cyan-300 font-semibold">Clinical Health Companion</p>
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[10px] font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>Available 24/7</span>
          </div>
        </div>

        {/* PRIMARY ACTIONS */}
        <div className="space-y-2">
          <button
            onClick={onNewChat}
            className="w-full py-2.5 px-4 rounded-2xl font-bold text-xs text-white bg-gradient-to-r from-[#00a896] to-teal-600 hover:from-[#00897b] hover:to-teal-700 transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Conversation</span>
          </button>

          <button
            onClick={onOpenSavedNotes}
            className="w-full py-2.5 px-3 rounded-2xl bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-cyan-300 font-semibold border border-slate-200 dark:border-slate-800 flex items-center justify-between transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-[#00a896]" />
              <span>Saved Health Notes</span>
            </span>
            {savedNotesCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-teal-500/15 text-[#00897b] dark:text-cyan-300 text-[10px] font-bold">
                {savedNotesCount}
              </span>
            )}
          </button>
        </div>

        {/* EXPLORE HEALTH TOPICS */}
        <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wider">Explore Topics</span>
            <BookOpen className="w-3.5 h-3.5 text-[#00a896] dark:text-cyan-400" />
          </div>

          <div className="space-y-1.5">
            {topics.map((t) => (
              <button
                key={t.id}
                onClick={() => onSelectTopic(t)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 hover:bg-teal-50/60 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800/80 text-left transition-colors flex items-center justify-between cursor-pointer group text-[11px]"
              >
                <span className="font-semibold text-slate-800 dark:text-slate-200 group-hover:text-[#00a896] dark:group-hover:text-cyan-300 line-clamp-1">{t.title}</span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#00a896] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SAFETY DISCLAIMER NOTICE */}
      <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 space-y-1 mt-4">
        <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-300 font-bold">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span>Clinical Disclaimer</span>
        </div>
        <p className="leading-relaxed">
          Provides educational guidance only. Not a medical diagnosis or substitute for clinician advice.
        </p>
      </div>
    </div>
  );
};
