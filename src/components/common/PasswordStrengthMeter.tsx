import React, { useMemo } from 'react';
import { ShieldCheck, Check, AlertTriangle, Sparkles } from 'lucide-react';

export interface PasswordAssessment {
  score: number; // 0..100
  activeSegments: number; // 0..5
  label: 'Not Entered' | 'Weak' | 'Fair' | 'Moderate' | 'Strong' | 'Excellent';
  resistanceTag: string;
  barColor: string;
  badgeClass: string;
  checks: {
    minLength: boolean;
    longLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSymbol: boolean;
    noCommonPattern: boolean;
  };
  tip: string | null;
}

const WEAK_TERMS = [
  'password',
  'pass123',
  'qwerty',
  'admin',
  'medicare',
  'welcome',
  'letmein',
  'hospital',
  'health',
  'doctor',
  '123456',
  '654321',
  'abcdef',
];

export function evaluatePasswordStrength(password: string, emailHint?: string): PasswordAssessment {
  const minLength = password.length >= 8;
  const longLength = password.length >= 12;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  if (!password) {
    return {
      score: 0,
      activeSegments: 0,
      label: 'Not Entered',
      resistanceTag: 'Awaiting input',
      barColor: 'bg-slate-200 dark:bg-slate-700',
      badgeClass: 'bg-slate-100 text-slate-500 border-slate-200',
      checks: {
        minLength: false,
        longLength: false,
        hasUpper: false,
        hasLower: false,
        hasNumber: false,
        hasSymbol: false,
        noCommonPattern: true,
      },
      tip: null,
    };
  }

  const lower = password.toLowerCase();
  const hasRepeatedChars = /(.)\1\1/.test(password);
  const hasSequentialPattern =
    /(?:0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwerty|asdf)/i.test(password);
  const emailLocal = (emailHint || '').split('@')[0]?.toLowerCase().trim() || '';
  const emailTokens = emailLocal
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 4);
  if (emailLocal.length >= 5) {
    emailTokens.push(emailLocal.slice(0, 5));
  } else if (emailLocal.length >= 3) {
    emailTokens.push(emailLocal);
  }
  const matchesEmail = emailTokens.some((tok) => lower.includes(tok));
  const containsWeakWord = WEAK_TERMS.some((term) => lower.includes(term));

  const noCommonPattern = !hasRepeatedChars && !hasSequentialPattern && !matchesEmail && !containsWeakWord;

  let rawScore = 0;
  if (password.length >= 6) rawScore += 10;
  if (minLength) rawScore += 18;
  if (longLength) rawScore += 14;
  if (password.length >= 16) rawScore += 6;
  if (hasUpper) rawScore += 13;
  if (hasLower) rawScore += 13;
  if (hasNumber) rawScore += 13;
  if (hasSymbol) rawScore += 15;

  // Deductions for predictable hygiene flaws
  if (!noCommonPattern) rawScore -= 25;
  if (hasRepeatedChars) rawScore -= 10;

  const score = Math.max(8, Math.min(100, rawScore));

  let tip: string | null = null;
  if (matchesEmail) {
    tip = 'Avoid including your email username inside your password.';
  } else if (containsWeakWord) {
    tip = 'Avoid common words like "password", "medicare", or "admin".';
  } else if (hasSequentialPattern || hasRepeatedChars) {
    tip = 'Avoid repeated characters (e.g. aaa) or sequences (e.g. 1234, abcd).';
  } else if (!minLength) {
    tip = 'Use at least 8 characters to meet baseline security.';
  } else if (!hasSymbol || !longLength) {
    tip = !hasSymbol
      ? 'Add a special symbol (!@#$...) to reach Strong / Vault Grade security.'
      : 'Extend to 12+ characters for maximum account protection.';
  }

  if (score < 35) {
    return {
      score,
      activeSegments: 1,
      label: 'Weak',
      resistanceTag: 'Low Protection',
      barColor: 'bg-rose-500',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      checks: { minLength, longLength, hasUpper, hasLower, hasNumber, hasSymbol, noCommonPattern },
      tip,
    };
  }
  if (score < 55) {
    return {
      score,
      activeSegments: 2,
      label: 'Fair',
      resistanceTag: 'Basic Protection',
      barColor: 'bg-amber-500',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      checks: { minLength, longLength, hasUpper, hasLower, hasNumber, hasSymbol, noCommonPattern },
      tip,
    };
  }
  if (score < 75) {
    return {
      score,
      activeSegments: 3,
      label: 'Moderate',
      resistanceTag: 'Standard Compliance',
      barColor: 'bg-sky-500',
      badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      checks: { minLength, longLength, hasUpper, hasLower, hasNumber, hasSymbol, noCommonPattern },
      tip,
    };
  }
  if (score < 90) {
    return {
      score,
      activeSegments: 4,
      label: 'Strong',
      resistanceTag: 'High Security',
      barColor: 'bg-[#00a896]',
      badgeClass: 'bg-teal-50 text-[#00897b] border-teal-200',
      checks: { minLength, longLength, hasUpper, hasLower, hasNumber, hasSymbol, noCommonPattern },
      tip,
    };
  }

  return {
    score,
    activeSegments: 5,
    label: 'Excellent',
    resistanceTag: 'Vault Grade',
    barColor: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    checks: { minLength, longLength, hasUpper, hasLower, hasNumber, hasSymbol, noCommonPattern },
    tip: null,
  };
}

interface PasswordStrengthMeterProps {
  password: string;
  confirmPassword?: string;
  emailHint?: string;
  showChecklist?: boolean;
  compact?: boolean;
}

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({
  password,
  confirmPassword,
  emailHint,
  showChecklist = true,
  compact = false,
}) => {
  const assessment = useMemo(
    () => evaluatePasswordStrength(password, emailHint),
    [password, emailHint]
  );

  const hasMatchRule = confirmPassword !== undefined;
  const passwordsMatch = Boolean(password && confirmPassword && password === confirmPassword);

  const policyItems = [
    { key: 'len', label: '8+ characters', met: assessment.checks.minLength },
    { key: 'upper', label: 'Uppercase (A-Z)', met: assessment.checks.hasUpper },
    { key: 'lower', label: 'Lowercase (a-z)', met: assessment.checks.hasLower },
    { key: 'num', label: 'Number (0-9)', met: assessment.checks.hasNumber },
    { key: 'sym', label: 'Special symbol (!@#)', met: assessment.checks.hasSymbol },
    ...(hasMatchRule ? [{ key: 'match', label: 'Passwords match', met: passwordsMatch }] : []),
  ];

  return (
    <div
      className={`rounded-2xl bg-slate-50/95 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      {/* Header Row: Strength Label & Resistance Pill */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#00a896] shrink-0" />
          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
            Security Strength
          </span>
        </div>

        <div className="flex items-center gap-2">
          {password && (
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 hidden sm:inline">
              {assessment.resistanceTag}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${assessment.badgeClass}`}
          >
            {assessment.label === 'Excellent' && <Sparkles className="w-3 h-3" />}
            <span>{assessment.label}</span>
          </span>
        </div>
      </div>

      {/* 5-Segment Progressive Meter */}
      <div className="grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((seg) => (
          <div
            key={seg}
            className="h-1.5 rounded-full bg-slate-200/90 dark:bg-slate-800 overflow-hidden"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                seg <= assessment.activeSegments ? assessment.barColor : 'w-0 bg-transparent'
              }`}
              style={{ width: seg <= assessment.activeSegments ? '100%' : '0%' }}
            />
          </div>
        ))}
      </div>

      {/* Actionable Pattern / Hygiene Tip */}
      {password && assessment.tip && (
        <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 text-[11px] text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span>{assessment.tip}</span>
        </div>
      )}

      {/* Security Policy Checklist */}
      {showChecklist && (
        <div className="grid grid-cols-2 gap-1.5 pt-0.5 text-[11px]">
          {policyItems.map((item) => (
            <div
              key={item.key}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border transition-all ${
                item.met
                  ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/90 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 font-semibold'
                  : 'bg-white dark:bg-slate-950 border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              <span
                className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 ${
                  item.met
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900'
                }`}
              >
                {item.met && <Check className="w-2.5 h-2.5 stroke-[3]" />}
              </span>
              <span className="truncate">{item.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
