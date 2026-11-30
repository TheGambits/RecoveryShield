import React, { useRef } from 'react';
import { Mic, ShieldCheck, X } from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';

export const RecordingConsentModal: React.FC = () => {
  const { consentModalOpen, setConsentModalOpen, grantRecordingConsent, preferences } = useRecovery();
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(dialogRef, consentModalOpen, () => setConsentModalOpen(false));

  if (!consentModalOpen) return null;

  const isEn = preferences.preferredLanguage === 'en';

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-modal-title"
      aria-describedby="consent-modal-desc"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#111827]/55 dark:bg-black/70 backdrop-blur-xs p-0 sm:p-4 focus:outline-none"
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-7 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-7 max-h-[90dvh] overflow-y-auto shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#EFF2F6] dark:bg-[#20232A] flex items-center justify-center text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true">
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <h2 id="consent-modal-title" className="text-lg font-bold text-[#111827] dark:text-[#F3F4F6]">
                {isEn ? 'Microphone & Voice Consent' : 'Microphone aur Recording Consent'}
              </h2>
              <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                {isEn ? 'Clear permission before we listen' : 'Sunne se pehle aapki clear permission zaroori hai'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setConsentModalOpen(false)}
            aria-label="Close consent dialog"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4B5563] dark:text-[#9CA3AF] hover:bg-[#EFF2F6] dark:hover:bg-[#20232A]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div id="consent-modal-desc" className="mt-5 space-y-3 text-sm text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
          <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-4 space-y-2.5">
            <p>
              <strong>What is captured:</strong> Only your spoken account while you tap the microphone button. Recovery Shield <strong>never secretly records phone calls</strong>.
            </p>
            <p>
              <strong>Why it is captured:</strong> To convert your speech into editable text, identify reported harassment categories, and help draft your complaints.
            </p>
            <p>
              <strong>Where it is stored:</strong> Your case timeline and drafts stay saved on this device. When online, your transcript (or audio fallback) is sent over an encrypted connection to our server-side AI service strictly to perform transcription or analysis.
            </p>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
            <ShieldCheck className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              You can pause, edit every word, switch to typing anytime, or delete all data in one tap from Privacy & Security.
            </span>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse sm:flex-row gap-3">
          <button
            type="button"
            onClick={() => setConsentModalOpen(false)}
            className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#22242A] text-[#111827] dark:text-[#F3F4F6] text-sm font-semibold hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
          >
            {isEn ? 'Type Instead' : 'Abhi Type Karunga'}
          </button>
          <button
            type="button"
            onClick={() => grantRecordingConsent(true)}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors"
          >
            {isEn ? 'I Consent & Start Mic' : 'Haan, Permission Dein'}
          </button>
        </div>
      </div>
    </div>
  );
};
