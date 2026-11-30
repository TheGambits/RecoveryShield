import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  LifeBuoy,
  Lock,
  PhoneIncoming,
  Play,
  RotateCcw,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { VoiceCapturePanel } from '../components/VoiceCapturePanel.tsx';
import { CaseProgressTracker } from '../components/CaseProgressTracker.tsx';
import { GuidedWorkflowStepper } from '../components/GuidedWorkflowStepper.tsx';
import { HACKATHON_DEMO_STEPS } from '../data/demoData.ts';
import { PRIVACY_DISCLOSURE } from '../data/languages.ts';
import { SupportedLanguage } from '../types/recovery.ts';

function getQuickVoiceCommands(lang: SupportedLanguage): string[] {
  if (lang === 'en') {
    return [
      'Draft my complaints.',
      'Read my complaint aloud.',
      'Prepare warning for my contacts.',
      'What is the status of my complaint?',
      'I want to talk to a real helper.',
      'The loan app agent is threatening to call my contacts.',
    ];
  }
  if (lang === 'bn') {
    return [
      'অভিযোগ লিখুন।',
      'আমার অভিযোগ পড়ে শোনান।',
      'আমার কন্টাক্টদের জন্য সতর্কবার্তা তৈরি করুন।',
      'আমার অভিযোগের অবস্থা কী?',
      'আমি একজন মানুষের সাথে কথা বলতে চাই।',
      'লোন অ্যাপের এজেন্ট আমাকে হুমকি দিচ্ছে।',
    ];
  }
  return [
    'Complaint likho.',
    'Meri complaint padh kar sunao.',
    'Mere contacts ko warning message taiyar karo.',
    'Meri complaint ka kya hua?',
    'Mujhe real helper se baat karni hai.',
    'Loan app agent mere contacts ko call karne ki dhamki de raha hai.',
  ];
}

export const HomePage: React.FC = () => {
  const {
    preferences,
    activeCase,
    evidenceList,
    complaints,
    progress,
    simulateDemoVoiceInput,
    submitTextUtterance,
    resetDemoCase,
    voiceState,
  } = useRecovery();

  const [dismissedGuide, setDismissedGuide] = useState(false);

  const isBusy = voiceState === 'processing' || voiceState === 'transcribing';
  const quickCommands = useMemo(
    () => getQuickVoiceCommands(preferences.preferredLanguage),
    [preferences.preferredLanguage]
  );

  const showFirstTimeGuide =
    !dismissedGuide &&
    preferences.mode === 'live' &&
    evidenceList.length === 0 &&
    complaints.length === 0;

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-3xl font-bold text-[#111827] dark:text-[#F3F4F6] tracking-tight">
            {preferences.preferredLanguage === 'en'
              ? 'You are safe here. Speak in your own words.'
              : preferences.preferredLanguage === 'bn'
              ? 'আপনি এখানে নিরাপদ। আপনার নিজের ভাষায় বলুন।'
              : 'Aap akele nahi hain. Aaram se apni baat bolein.'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#4B5563] dark:text-[#9CA3AF]">
            Speak in Hindi, Hinglish, Bengali, or English — or follow the 9-step guided workflow.
          </p>
        </div>

        <Link
          to="/help"
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#DC2626]/30 dark:border-[#EF4444]/40 bg-[#FEF2F2] dark:bg-[#281517] text-[#991B1B] dark:text-[#FCA5A5] text-xs sm:text-sm font-semibold hover:bg-[#FEE2E2] dark:hover:bg-[#381C1E] transition-colors whitespace-nowrap shrink-0 w-full sm:w-auto"
        >
          <LifeBuoy className="w-4 h-4" aria-hidden="true" />
          <span>Talk to Human Helper</span>
        </Link>
      </div>

      {showFirstTimeGuide && (
        <div className="rounded-2xl bg-[#EFF2F6] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#2563EB] dark:text-[#60A5FA]">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Quick 3-Step Start Guide</span>
            </div>
            <p className="text-xs sm:text-sm text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
              1. Tap the mic (or type) to describe the loan-app call or threat · 2. Review saved timeline entries · 3. Draft formal complaints for RBI Sachet, Cyber Crime &amp; Police.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDismissedGuide(true)}
            aria-label="Dismiss quick start guide"
            className="self-end sm:self-center inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6] shrink-0 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Mobile: Voice mic appears immediately above the fold (order-1); Desktop: below stepper on left */}
        <div className="lg:col-span-7 order-1 lg:order-2 space-y-5">
          <VoiceCapturePanel />

          <div className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-4 sm:p-5 transition-colors">
            <h2 className="text-sm font-bold text-[#111827] dark:text-[#F3F4F6]">
              Try saying (or tap to run command / sample)
            </h2>
            <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF] mt-0.5">
              Voice commands &amp; incident capture work naturally across Hindi, Hinglish, Bengali, and English.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {quickCommands.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={isBusy}
                  onClick={() => void submitTextUtterance(cmd)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] text-xs sm:text-sm text-[#111827] dark:text-[#F3F4F6] hover:border-[#2563EB] dark:hover:border-[#60A5FA] hover:bg-[#EFF2F6] dark:hover:bg-[#22242A] transition-colors text-left disabled:opacity-50"
                >
                  “{cmd}”
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Desktop: full-width at top (lg:order-1); Mobile: right below Voice mic (order-2) */}
        <div className="lg:col-span-12 order-2 lg:order-1">
          <GuidedWorkflowStepper />
        </div>

        <div className="lg:col-span-5 order-3 space-y-5">
          {preferences.mode === 'demo' && (
            <div className="rounded-2xl bg-[#FFFBEB] dark:bg-[#261F12] border border-[#F59E0B]/40 p-5 space-y-3.5 transition-colors">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#78350F] dark:text-[#FDE68A]">
                    Guided 3-Minute Demo Walkthrough
                  </h2>
                  <p className="text-xs text-[#92400E] dark:text-[#FCD34D]/90 mt-0.5">
                    Tap any step below to simulate the full voice-driven flow with synthetic data.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetDemoCase}
                  title="Reset synthetic demo case"
                  className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#18191D] border border-[#F59E0B]/40 text-xs font-medium text-[#78350F] dark:text-[#FDE68A] hover:bg-[#FEF3C7] dark:hover:bg-[#292C34] inline-flex items-center gap-1 shrink-0 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </div>

              <div className="space-y-2">
                {HACKATHON_DEMO_STEPS.map((s) => (
                  <button
                    key={s.step}
                    type="button"
                    disabled={isBusy}
                    onClick={() => void simulateDemoVoiceInput(s.voiceCommand)}
                    className="w-full text-left rounded-xl bg-white dark:bg-[#18191D] border border-[#F59E0B]/30 p-3 hover:border-[#B45309] dark:hover:border-[#FBBF24] transition-colors flex items-start gap-3 disabled:opacity-50"
                  >
                    <div
                      className="w-6 h-6 rounded-full bg-[#B45309] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 font-mono-tabular"
                      aria-hidden="true"
                    >
                      {s.step}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center justify-between gap-2">
                        <span>
                          Step {s.step}: {s.title}
                        </span>
                        <Play className="w-3.5 h-3.5 text-[#B45309] dark:text-[#FBBF24] shrink-0" aria-hidden="true" />
                      </div>
                      <div className="text-xs text-[#2563EB] dark:text-[#60A5FA] font-medium mt-0.5 truncate">
                        “{s.voiceCommand}”
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <CaseProgressTracker progress={progress} compact />

          <div className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 space-y-2.5 transition-colors">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#111827] dark:text-[#F3F4F6]">
                <ShieldAlert
                  aria-hidden="true"
                  className={`w-4 h-4 ${
                    activeCase.threatLevel === 'high'
                      ? 'text-[#DC2626] dark:text-[#FCA5A5]'
                      : activeCase.threatLevel === 'medium'
                      ? 'text-[#B45309] dark:text-[#FBBF24]'
                      : 'text-[#2563EB] dark:text-[#60A5FA]'
                  }`}
                />
                <span>Reported Risk Level</span>
              </div>
              <span
                className={`text-xs font-bold uppercase ${
                  activeCase.threatLevel === 'high'
                    ? 'text-[#DC2626] dark:text-[#FCA5A5]'
                    : activeCase.threatLevel === 'medium'
                    ? 'text-[#B45309] dark:text-[#FBBF24]'
                    : 'text-[#2563EB] dark:text-[#60A5FA]'
                }`}
              >
                {activeCase.threatLevel}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#4B5563] dark:text-[#9CA3AF] leading-relaxed">
              {activeCase.threatExplanation}
            </p>
            <Link
              to="/evidence"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline pt-1"
            >
              <span>View full evidence timeline</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
            <Link
              to="/calls"
              className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-3 sm:p-3.5 hover:border-[#2563EB]/50 dark:hover:border-[#60A5FA]/50 transition-colors flex flex-col justify-between min-h-[92px] sm:min-h-[96px]"
            >
              <PhoneIncoming className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <div className="mt-2">
                <div className="text-xs sm:text-sm font-bold text-[#111827] dark:text-[#F3F4F6] leading-tight">
                  Analyze Call
                </div>
                <div className="text-[11px] text-[#4B5563] dark:text-[#9CA3AF] leading-tight mt-0.5">
                  Audio &amp; risk
                </div>
              </div>
            </Link>

            <Link
              to="/contact-shield"
              className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-3 sm:p-3.5 hover:border-[#2563EB]/50 dark:hover:border-[#60A5FA]/50 transition-colors flex flex-col justify-between min-h-[92px] sm:min-h-[96px]"
            >
              <Users className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <div className="mt-2">
                <div className="text-xs sm:text-sm font-bold text-[#111827] dark:text-[#F3F4F6] leading-tight">
                  Contact Shield
                </div>
                <div className="text-[11px] text-[#4B5563] dark:text-[#9CA3AF] leading-tight mt-0.5">
                  Warn family
                </div>
              </div>
            </Link>

            <Link
              to="/privacy"
              className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-3 sm:p-3.5 hover:border-[#2563EB]/50 dark:hover:border-[#60A5FA]/50 transition-colors flex flex-col justify-between min-h-[92px] sm:min-h-[96px]"
            >
              <Lock className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <div className="mt-2">
                <div className="text-xs sm:text-sm font-bold text-[#111827] dark:text-[#F3F4F6] leading-tight">
                  Privacy &amp; PIN
                </div>
                <div className="text-[11px] text-[#4B5563] dark:text-[#9CA3AF] leading-tight mt-0.5">
                  Lock &amp; erase
                </div>
              </div>
            </Link>
          </div>

          <div className="rounded-2xl bg-[#EFF2F6] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-4 flex items-start gap-3 text-xs text-[#111827] dark:text-[#F3F4F6] leading-relaxed transition-colors">
            <Lock className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{PRIVACY_DISCLOSURE}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
