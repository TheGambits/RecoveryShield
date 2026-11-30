import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Moon, Play, Shield, Sun, Volume2, VolumeX } from 'lucide-react';
import { LANGUAGE_OPTIONS, getLanguageConfig, PRIVACY_DISCLOSURE } from '../data/languages.ts';
import { useRecovery } from '../context/RecoveryContext.tsx';

export const LanguageSelectPage: React.FC = () => {
  const {
    preferences,
    resolvedTheme,
    toggleTheme,
    selectLanguage,
    completeOnboarding,
    setMode,
    speakText,
    toggleMuteVoice,
    ttsNotice,
  } = useRecovery();
  const navigate = useNavigate();
  const selected = getLanguageConfig(preferences.preferredLanguage);

  const handleContinue = (startInDemo = false) => {
    if (startInDemo) {
      setMode('demo');
    }
    completeOnboarding();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-[#F4F5F7] dark:bg-[#111214] text-[#111827] dark:text-[#F3F4F6] flex flex-col justify-between p-4 sm:p-8 transition-colors duration-150">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-[#2563EB] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      <div className="max-w-4xl w-full mx-auto my-auto py-4 animate-rs-fade-up">
        {/* Header Brand */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 sm:mb-8">
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-2xl bg-[#2563EB] dark:bg-[#2563EB] text-white flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827] dark:text-[#F3F4F6]">
                Recovery Shield
              </h1>
              <p className="text-xs sm:text-sm text-[#4B5563] dark:text-[#9CA3AF]">
                Voice-First AI Safety &amp; Complaint Assistance · No sign-up required
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-3 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleMuteVoice}
              aria-pressed={!preferences.voiceTtsEnabled}
              aria-label={preferences.voiceTtsEnabled ? 'Mute voice greeting' : 'Unmute voice greeting'}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                preferences.voiceTtsEnabled
                  ? 'bg-white dark:bg-[#18191D] border-[#E1E4EB] dark:border-[#2E313A] text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34]'
                  : 'bg-[#FEF2F2] dark:bg-[#281517] border-[#DC2626]/30 dark:border-[#EF4444]/40 text-[#991B1B] dark:text-[#FCA5A5]'
              }`}
            >
              {preferences.voiceTtsEnabled ? (
                <>
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                  <span>Voice On</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                  <span>Muted</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleContinue(true)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#B45309]/40 dark:border-[#F59E0B]/40 bg-[#FFFBEB] dark:bg-[#261F12] text-[#92400E] dark:text-[#FDE68A] text-xs sm:text-sm font-semibold hover:bg-[#FEF3C7] dark:hover:bg-[#342A17] transition-colors whitespace-nowrap"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>Try 3-Min Demo Mode</span>
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="focus:outline-none">
          {/* Prompt Heading */}
          <div className="mb-6">
            <h2 className="text-xl sm:text-2xl font-bold text-[#111827] dark:text-[#F3F4F6]">
              Apni bhasha chunein · Choose your language
            </h2>
            <p className="mt-1.5 text-sm sm:text-base text-[#4B5563] dark:text-[#9CA3AF]">
              Tap any language below to hear Recovery Shield greet you. You can speak naturally in Hindi, Hinglish, Bengali, or English.
            </p>
          </div>

          {/* 7 Large Selectable Language Tiles */}
          <div role="group" aria-label="Choose language" className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3.5">
            {LANGUAGE_OPTIONS.map((lang) => {
              const isSelected = preferences.preferredLanguage === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => selectLanguage(lang.code, true)}
                  className={`text-left rounded-2xl p-3.5 sm:p-5 border transition-all min-h-[78px] sm:min-h-[84px] flex flex-col justify-between ${
                    isSelected
                      ? 'bg-[#2563EB] dark:bg-[#2563EB] text-white border-[#2563EB] dark:border-[#3B82F6]/50 shadow-md'
                      : 'bg-white dark:bg-[#18191D] text-[#111827] dark:text-[#F3F4F6] border-[#E1E4EB] dark:border-[#2E313A] hover:border-[#2563EB]/50 dark:hover:border-[#60A5FA]/50 hover:bg-[#EFF2F6]/50 dark:hover:bg-[#22242A]'
                  }`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-1.5 sm:gap-2">
                    <span className="text-lg sm:text-xl font-bold leading-tight">{lang.nativeName}</span>
                    <span
                      className={`text-[11px] sm:text-xs font-medium ${
                        isSelected ? 'text-white/85' : 'text-[#4B5563] dark:text-[#9CA3AF]'
                      }`}
                    >
                      {lang.englishName}
                    </span>
                  </div>
                  <div
                    className={`mt-1.5 sm:mt-2 text-[11px] sm:text-xs ${
                      isSelected
                        ? 'text-white/90'
                        : lang.supportLevel === 'full'
                        ? 'text-[#2563EB] dark:text-[#60A5FA] font-medium'
                        : 'text-[#4B5563] dark:text-[#9CA3AF]'
                    }`}
                  >
                    {lang.supportLabel}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Reassuring Spoken Greeting Card */}
          <div className="mt-6 sm:mt-7 rounded-2xl bg-[#EFF2F6] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-4 sm:p-6 space-y-3 transition-colors">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-base sm:text-lg font-semibold text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
                  “{selected.greetingLine1}”
                </p>
                <p className="text-sm sm:text-base font-medium text-[#2563EB] dark:text-[#60A5FA]">
                  “{selected.greetingLine2}”
                </p>
                {selected.supportLevel === 'beta_voice' && (
                  <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF] pt-1">
                    Note: Hindi, Hinglish, Bengali, and English have full voice &amp; AI workflows. {selected.englishName} uses AI voice + text mode; if no browser voice pack is installed, text mode stays ready.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => void speakText(`${selected.greetingLine1} ${selected.greetingLine2}`)}
                disabled={!preferences.voiceTtsEnabled}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] text-xs sm:text-sm font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] disabled:opacity-50 shrink-0 transition-colors"
              >
                <Volume2 className="w-4 h-4" aria-hidden="true" />
                <span>Listen Again</span>
              </button>
            </div>

            {ttsNotice && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl bg-[#FFFBEB] dark:bg-[#261F12] border border-[#F59E0B]/35 px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#92400E] dark:text-[#FDE68A]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{ttsNotice}</span>
              </div>
            )}
          </div>

          {/* Continue CTA + Honest Privacy Note */}
          <div className="mt-6 sm:mt-7 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF] max-w-xl leading-relaxed">
              {PRIVACY_DISCLOSURE}
            </p>

            <button
              type="button"
              onClick={() => handleContinue(false)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[52px] px-7 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-base font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors shrink-0 shadow-sm"
            >
              <span>Continue</span>
              <ArrowRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </main>
      </div>
    </div>
  );
};
