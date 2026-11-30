import React, { useRef } from 'react';
import { HeartHandshake, PhoneCall, ShieldAlert, ArrowLeft } from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';

export const CrisisSupportModal: React.FC = () => {
  const { crisisModeActive, setCrisisModeActive, preferences } = useRecovery();
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(dialogRef, crisisModeActive, () => setCrisisModeActive(false));

  if (!crisisModeActive) return null;

  const isEn = preferences.preferredLanguage === 'en';

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="crisis-support-title"
      aria-describedby="crisis-support-desc"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#111827]/70 dark:bg-black/75 backdrop-blur-xs p-0 sm:p-4 overflow-y-auto focus:outline-none"
    >
      <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18191D] border border-[#DC2626]/30 dark:border-red-800/60 p-5 sm:p-8 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-8 shadow-2xl max-h-[92dvh] overflow-y-auto sm:my-auto">
        <div className="flex items-center gap-3 text-[#DC2626] dark:text-red-300">
          <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] dark:bg-red-950/60 flex items-center justify-center shrink-0" aria-hidden="true">
            <HeartHandshake className="w-6 h-6" />
          </div>
          <div>
            <h2 id="crisis-support-title" className="text-xl font-bold text-[#111827] dark:text-[#F3F4F6]">
              {isEn ? 'You Are Not Alone — Immediate Support' : 'Aap Akele Nahi Hain — Abhi Madad Uplabdh Hai'}
            </h2>
            <p className="text-sm text-[#4B5563] dark:text-[#9CA3AF]">
              {isEn
                ? 'We paused complaint drafting so you can focus on your safety right now.'
                : 'Humne complaint process rok diya hai taaki aap apni safety aur sukoon par dhyan de sakein.'}
            </p>
          </div>
        </div>

        <p id="crisis-support-desc" className="mt-5 text-sm sm:text-base text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
          {isEn
            ? 'Financial stress and harassment can feel overwhelming, and none of this harassment is your fault. Please take a slow breath and speak with a trained counselor or someone you trust right now.'
            : 'Loan harassment ka pressure bahut bhari lag sakta hai, lekin yeh aapki galti nahi hai. Kripya gehri saans lein aur abhi kisi bharosemand vyakti ya trained counselor se baat karein.'}
        </p>

        <div className="mt-5 space-y-3">
          <a
            href="tel:14416"
            className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors min-h-[60px]"
          >
            <div>
              <div className="text-base font-bold">Tele-MANAS Mental Health Helpline (India)</div>
              <div className="text-xs text-white/85">Free · Confidential · 24/7 in 20+ Indian languages (Alt: 1-800-891-4416)</div>
            </div>
            <div className="flex items-center gap-2 font-mono-tabular text-lg font-bold shrink-0">
              <PhoneCall className="w-5 h-5" aria-hidden="true" />
              <span>14416</span>
            </div>
          </a>

          <a
            href="tel:112"
            className="flex items-center justify-between gap-4 p-4 rounded-xl border border-[#DC2626]/35 dark:border-red-800/60 bg-[#FEF2F2] dark:bg-red-950/50 text-[#991B1B] dark:text-red-200 hover:bg-[#FEE2E2] dark:hover:bg-red-950/75 transition-colors min-h-[60px]"
          >
            <div>
              <div className="text-base font-bold">Emergency Response Support System (ERSS)</div>
              <div className="text-xs text-[#7F1D1D] dark:text-red-300">Immediate police, ambulance, or emergency danger support</div>
            </div>
            <div className="flex items-center gap-2 font-mono-tabular text-lg font-bold shrink-0">
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
              <span>112</span>
            </div>
          </a>
        </div>

        <div className="mt-5 rounded-xl bg-[#EFF2F6] dark:bg-[#20232A] p-4 text-sm text-[#111827] dark:text-[#F3F4F6]">
          <strong>Reach someone close:</strong> Call a family member, friend, or neighbor and let them sit with you right now. You do not have to carry this alone.
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={() => setCrisisModeActive(false)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#22242A] text-[#111827] dark:text-[#F3F4F6] text-sm font-semibold hover:bg-[#EFF2F6] dark:hover:bg-[#292C34]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{isEn ? 'I am safe — return to app' : 'Main theek hoon — wapas jaayein'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
