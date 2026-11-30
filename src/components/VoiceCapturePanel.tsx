import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Keyboard,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Send,
  Square,
  AlertTriangle,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { getLanguageConfig } from '../data/languages.ts';
import { getSttCapabilities } from '../services/sttProvider.ts';
import { AvailableVoiceInfo, getVoicesForLanguage } from '../services/ttsService.ts';

const HIGHLIGHT_KEYWORDS = [
  'dhamki',
  'threat',
  'threaten',
  'contacts',
  'contact list',
  'baar-baar',
  'repeated',
  'photo',
  'blackmail',
  'morph',
  'gaali',
  'abuse',
  'abusive',
  'whatsapp',
  'loan app',
  'recovery agent',
  'police',
  'family',
  'colleagues',
  'হুমকি',
  'কল',
  'পুলিশ',
  'धमकी',
];

function renderHighlightedTranscript(text: string) {
  if (!text) return null;
  const pattern = new RegExp(`(${HIGHLIGHT_KEYWORDS.join('|')})`, 'gi');
  const parts = text.split(pattern);
  return parts.map((part, idx) => {
    const isHit = HIGHLIGHT_KEYWORDS.some((kw) => kw.toLowerCase() === part.toLowerCase());
    if (isHit) {
      return (
        <mark
          key={idx}
          className="bg-[#2563EB]/12 dark:bg-[#60A5FA]/20 text-[#2563EB] dark:text-[#60A5FA] font-semibold px-1 rounded-sm"
        >
          {part}
        </mark>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const VOICE_STATE_LABELS: Record<string, string> = {
  idle: 'Ready to listen',
  listening: 'Listening carefully...',
  transcribing: 'Transcribing audio cleanly...',
  processing: 'Analyzing reported incident...',
  responding: 'Assistant speaking...',
  confirmation_required: 'Please review & confirm what I understood',
  error: 'Voice input issue — text fallback ready',
};

export const VoiceCapturePanel: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const {
    preferences,
    updatePreferences,
    toggleMuteVoice,
    voiceState,
    isPaused,
    liveTranscript,
    lastSttProvider,
    assistantMessage,
    voiceError,
    ttsNotice,
    pendingEvidence,
    dbSaveState,
    dbError,
    startListening,
    pauseListening,
    resumeListening,
    stopListening,
    cancelVoice,
    stopSpeaking,
    submitTextUtterance,
    confirmPendingEvidence,
    discardPendingEvidence,
    activeCase,
  } = useRecovery();

  const langCfg = getLanguageConfig(preferences.preferredLanguage);
  const sttCaps = getSttCapabilities();

  const [showTextFallback, setShowTextFallback] = useState(!sttCaps.canCaptureVoice);
  const [typedInput, setTypedInput] = useState('');
  const [isEditingPending, setIsEditingPending] = useState(false);
  const [editedText, setEditedText] = useState('');
  const [loanAppInput, setLoanAppInput] = useState('');
  const [audioTitleInput, setAudioTitleInput] = useState('');
  const [savingConfirm, setSavingConfirm] = useState(false);
  const [availableVoices, setAvailableVoices] = useState<AvailableVoiceInfo[]>([]);

  useEffect(() => {
    const refreshVoices = () => {
      setAvailableVoices(getVoicesForLanguage(preferences.preferredLanguage));
    };
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
      };
    }
  }, [preferences.preferredLanguage]);

  useEffect(() => {
    if (pendingEvidence) {
      setEditedText(pendingEvidence.editedTranscript);
      setLoanAppInput(pendingEvidence.analysis.detected_loan_app || activeCase.loanAppName || '');
      setAudioTitleInput(
        pendingEvidence.capturedAudio ? `Voice Note ${new Date().toLocaleDateString('en-IN')}` : ''
      );
      setIsEditingPending(false);
    }
  }, [pendingEvidence, activeCase.loanAppName]);

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedInput.trim()) return;
    const text = typedInput.trim();
    setTypedInput('');
    await submitTextUtterance(text);
  };

  const handleConfirmEvidence = async () => {
    setSavingConfirm(true);
    try {
      await confirmPendingEvidence(editedText, loanAppInput, audioTitleInput);
    } finally {
      setSavingConfirm(false);
    }
  };

  const isListening = voiceState === 'listening';
  const isBusy = voiceState === 'transcribing' || voiceState === 'processing';

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-4 sm:p-7 shadow-xs transition-colors duration-150">
        {/* Top quiet state readout + instant Mute toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
          <span role="status" aria-live="polite" className="font-semibold text-[#111827] dark:text-[#F3F4F6]">
            {VOICE_STATE_LABELS[voiceState] || 'Ready'}
          </span>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="font-mono-tabular">
              {langCfg.nativeName} ·{' '}
              {sttCaps.hasWebSpeech ? 'Web Speech + Gemini STT' : 'Gemini Audio STT'}
            </span>
            <button
              type="button"
              onClick={toggleMuteVoice}
              aria-pressed={!preferences.voiceTtsEnabled}
              aria-label={preferences.voiceTtsEnabled ? 'Mute voice output' : 'Unmute voice output'}
              className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border text-xs sm:text-[11px] font-semibold transition-colors ${
                preferences.voiceTtsEnabled
                  ? 'border-[#E1E4EB] dark:border-[#2E313A] text-[#2563EB] dark:text-[#60A5FA] bg-[#F4F5F7] dark:bg-[#22242A]'
                  : 'border-[#DC2626]/35 dark:border-red-800/60 text-[#991B1B] dark:text-red-200 bg-[#FEF2F2] dark:bg-red-950/50'
              }`}
            >
              {preferences.voiceTtsEnabled ? (
                <>
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Audio ON</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Muted</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Central Microphone Action */}
        <div className={`flex flex-col items-center text-center ${compact ? 'py-4' : 'py-6 sm:py-8'}`}>
          <div className="relative flex items-center justify-center">
            {isListening && !isPaused && (
              <>
                <span className="absolute w-32 h-32 rounded-full bg-[#DC2626]/20 dark:bg-red-500/25 animate-rs-ring pointer-events-none" aria-hidden="true" />
                <span className="absolute w-32 h-32 rounded-full bg-[#DC2626]/15 dark:bg-red-500/20 animate-rs-ring-delayed pointer-events-none" aria-hidden="true" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                if (isListening) {
                  stopListening();
                } else if (voiceState === 'responding') {
                  stopSpeaking();
                } else {
                  startListening();
                }
              }}
              disabled={isBusy}
              aria-pressed={isListening}
              aria-label={isListening ? 'Stop listening and analyze' : 'Tap to speak'}
              className={`btn-3d relative z-10 w-28 h-28 sm:w-32 sm:h-32 rounded-full flex flex-col items-center justify-center gap-1.5 disabled:opacity-60 ${
                isListening
                  ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                  : 'bg-[#2563EB] dark:bg-[#2563EB] text-white hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8]'
              }`}
            >
              {isListening ? (
                <>
                  <Square className="w-8 h-8 fill-current" aria-hidden="true" />
                  <span className="text-xs font-semibold">Stop</span>
                </>
              ) : (
                <>
                  <Mic className="w-10 h-10" aria-hidden="true" />
                  <span className="text-xs font-semibold">Tap to Speak</span>
                </>
              )}
            </button>
          </div>

          <p className="mt-5 text-lg sm:text-xl font-bold text-[#111827] dark:text-[#F3F4F6] font-display">
            {isListening
              ? isPaused
                ? 'Listening paused'
                : langCfg.micPrompt
              : isBusy
              ? voiceState === 'transcribing'
                ? 'Converting speech cleanly...'
                : 'Understanding your account...'
              : langCfg.micPrompt}
          </p>

          {isListening && !isPaused && (
            <div className="mt-4 flex flex-col items-center gap-2">
              <div className="flex items-center justify-center gap-1.5 h-8" aria-hidden="true">
                {[0, 120, 240, 80, 180, 300, 140].map((delay, idx) => (
                  <span
                    key={idx}
                    style={{ animationDelay: `${delay}ms` }}
                    className="w-1.5 h-7 rounded-full bg-[#DC2626] dark:bg-red-400 animate-rs-wave"
                  />
                ))}
              </div>
              <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                {preferences.preferredLanguage === 'en'
                  ? 'Auto-stops when you finish speaking'
                  : preferences.preferredLanguage === 'bn'
                  ? 'কথা শেষ হলে মাইক নিজেই বন্ধ হবে'
                  : preferences.preferredLanguage === 'hi'
                  ? 'बोलना बंद करने पर माइक अपने आप बंद हो जाएगा'
                  : 'Bolna band karne par mic khud band ho jayega'}
              </p>
            </div>
          )}

          {isListening && (
            <div className="mt-5 flex w-full sm:w-auto items-center justify-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={isPaused ? resumeListening : pauseListening}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] text-sm font-medium text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                <span>{isPaused ? 'Resume' : 'Pause'}</span>
              </button>
              <button
                type="button"
                onClick={cancelVoice}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-sm font-medium text-[#4B5563] dark:text-[#9CA3AF] hover:bg-[#EFF2F6] dark:hover:bg-[#22242A] transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Cancel</span>
              </button>
            </div>
          )}

          {(liveTranscript || isListening) && !pendingEvidence && (
            <div
              className="mt-5 w-full max-w-xl rounded-xl bg-[#F4F5F7] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-4 text-left"
              aria-live="polite"
            >
              <div className="text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1.5">Live Transcript</div>
              <p className="text-sm sm:text-base text-[#111827] dark:text-[#F3F4F6] leading-relaxed min-h-[1.5rem]">
                {liveTranscript
                  ? renderHighlightedTranscript(liveTranscript)
                  : 'Speak naturally in Hindi, Hinglish, Bengali, or English...'}
              </p>
            </div>
          )}

          {assistantMessage && !pendingEvidence && (
            <div
              role="status"
              aria-live="polite"
              className="mt-4 w-full max-w-xl rounded-xl bg-[#EFF2F6] dark:bg-[#20232A] px-4 py-3 text-left flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                {preferences.voiceTtsEnabled ? (
                  <Volume2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-1" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-4 h-4 text-[#4B5563] dark:text-[#9CA3AF] shrink-0 mt-1" aria-hidden="true" />
                )}
                <p className="text-sm text-[#111827] dark:text-[#F3F4F6] leading-relaxed">{assistantMessage}</p>
              </div>
              {voiceState === 'responding' && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="text-xs font-semibold text-[#DC2626] dark:text-red-300 underline shrink-0"
                >
                  Stop audio
                </button>
              )}
            </div>
          )}

          {/* Honest TTS language limitation notice (never silently fall back to English) */}
          {ttsNotice && (
            <div
              role="status"
              aria-live="polite"
              className="mt-3 w-full max-w-xl rounded-xl bg-[#FFFBEB] dark:bg-amber-950/45 border border-[#F59E0B]/40 dark:border-amber-700/50 px-4 py-2.5 text-left text-xs text-[#78350F] dark:text-amber-200"
            >
              {ttsNotice}
            </div>
          )}

          {voiceError && (
            <div
              role="alert"
              aria-live="assertive"
              className="mt-4 w-full max-w-xl rounded-xl bg-[#FEF2F2] dark:bg-red-950/50 border border-[#DC2626]/25 dark:border-red-800/60 px-4 py-3 text-left flex items-start gap-2.5 text-sm text-[#991B1B] dark:text-red-200"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p>{voiceError}</p>
                <button
                  type="button"
                  onClick={() => setShowTextFallback(true)}
                  className="mt-1.5 text-xs font-semibold underline"
                >
                  Type your account instead
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Supporting Controls Row: Text Fallback, Gemini STT, and Voice Selection */}
        <div className="pt-4 border-t border-[#E1E4EB] dark:border-[#2E313A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={showTextFallback}
              aria-controls="rs-text-fallback-form"
              onClick={() => setShowTextFallback((v) => !v)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] text-xs sm:text-sm font-medium text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
            >
              <Keyboard className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <span>{showTextFallback ? 'Hide Text Input' : 'Type Incident'}</span>
            </button>

            {sttCaps.hasMediaRecorder && !isListening && (
              <button
                type="button"
                onClick={() => startListening({ preferGeminiAudio: true })}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] sm:border-transparent text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF2F6] dark:hover:bg-[#22242A] transition-colors"
              >
                <Mic className="w-4 h-4" aria-hidden="true" />
                <span>Gemini Audio STT</span>
              </button>
            )}
          </div>

          {availableVoices.length > 0 && (
            <div className="flex items-center gap-2 text-xs w-full sm:w-auto">
              <label htmlFor="voice-select" className="text-[#4B5563] dark:text-[#9CA3AF] shrink-0">
                Voice:
              </label>
              <select
                id="voice-select"
                value={preferences.ttsVoiceUri || ''}
                onChange={(e) =>
                  updatePreferences({ ttsVoiceUri: e.target.value ? e.target.value : null })
                }
                className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] w-full sm:w-auto sm:max-w-[220px] rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] px-2.5 text-base sm:text-xs text-[#111827] dark:text-[#F3F4F6]"
              >
                <option value="">Calm Neural / Auto ({langCfg.englishName})</option>
                {availableVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {showTextFallback && (
          <form id="rs-text-fallback-form" onSubmit={(e) => void handleTextSubmit(e)} className="mt-4 space-y-3 animate-rs-fade-up">
            <label htmlFor="rs-text-fallback" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF]">
              Type what happened in Hindi, Hinglish, Bengali, or English (e.g. “Loan app wale dhamki de rahe hain” or “রিয়েল লোন অ্যাপের এজেন্ট আমাকে হুমকি দিচ্ছে”)
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <textarea
                id="rs-text-fallback"
                rows={2}
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && typedInput.trim() && !isBusy) {
                    e.preventDefault();
                    void handleTextSubmit(e);
                  }
                }}
                placeholder="Describe what happened or type a command..."
                className="flex-1 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] px-4 py-3 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
              <button
                type="submit"
                disabled={isBusy || !typedInput.trim()}
                className="min-h-[48px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-50 inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>Analyze</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Confirmation & Review Card */}
      {pendingEvidence && (
        <div className="rounded-2xl bg-white dark:bg-[#18191D] border-2 border-[#2563EB] dark:border-[#2563EB] p-4 sm:p-6 shadow-md space-y-4 animate-rs-fade-up">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-[#111827] dark:text-[#F3F4F6]">
                {langCfg.confirmQuestion}
              </h3>
              <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF] mt-0.5">
                {pendingEvidence.analysisSource === 'ai'
                  ? `AI classification complete · ${Math.round(pendingEvidence.analysis.confidence_score * 100)}% confidence`
                  : 'Manual/offline capture · Needs confirmation'}
                {lastSttProvider === 'gemini_audio_fallback'
                  ? ' · Transcribed via Gemini Audio'
                  : ''}
              </p>
            </div>
            <span
              className={`text-xs font-semibold ${
                pendingEvidence.analysis.threat_level === 'high'
                  ? 'text-[#DC2626] dark:text-red-300'
                  : pendingEvidence.analysis.threat_level === 'medium'
                  ? 'text-[#B45309] dark:text-amber-300'
                  : 'text-[#2563EB] dark:text-[#60A5FA]'
              }`}
            >
              Reported Risk: {pendingEvidence.analysis.threat_level.toUpperCase()}
            </span>
          </div>

          {isEditingPending ? (
            <div className="space-y-2">
              <label htmlFor="pending-transcript-editor" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF]">
                Edit transcript (your original transcript is preserved separately):
              </label>
              <textarea
                id="pending-transcript-editor"
                rows={3}
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
                className="w-full rounded-xl border border-[#2563EB] dark:border-[#2563EB] bg-[#F4F5F7] dark:bg-[#22242A] p-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] focus:outline-none"
              />
            </div>
          ) : (
            <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-4 text-sm sm:text-base text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
              {renderHighlightedTranscript(editedText)}
            </div>
          )}

          {/* Optional Audio Recording Preview & Naming */}
          {pendingEvidence.capturedAudio?.dataUrl && (
            <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-3.5 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label htmlFor="pending-audio-title" className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]">
                  Captured Audio Evidence
                </label>
                <input
                  id="pending-audio-title"
                  type="text"
                  aria-label="Captured audio evidence title"
                  value={audioTitleInput}
                  onChange={(e) => setAudioTitleInput(e.target.value)}
                  placeholder="Audio title..."
                  className="w-full sm:w-auto min-h-[40px] sm:min-h-[34px] rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] px-3 text-base sm:text-xs text-[#111827] dark:text-[#F3F4F6]"
                />
              </div>
              <audio
                controls
                src={pendingEvidence.capturedAudio.dataUrl}
                className="w-full h-9"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            <span className="font-semibold text-[#4B5563] dark:text-[#9CA3AF]">Detected categories:</span>
            {pendingEvidence.analysis.confidence_score < 0.7 ? (
              <span className="font-semibold text-[#B45309] dark:text-amber-300">
                Needs confirmation ({pendingEvidence.analysis.incident_category.join(' · ')})
              </span>
            ) : (
              pendingEvidence.analysis.incident_category.map((cat, idx) => (
                <React.Fragment key={cat}>
                  {idx > 0 && <span className="text-[#4B5563] dark:text-[#9CA3AF]">·</span>}
                  <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">{cat}</span>
                </React.Fragment>
              ))
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="pending-loan-app" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                Loan App Name (optional — leave blank if unknown)
              </label>
              <input
                id="pending-loan-app"
                type="text"
                value={loanAppInput}
                onChange={(e) => setLoanAppInput(e.target.value)}
                placeholder="e.g. QuickRupee Cash"
                className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] px-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6]"
              />
            </div>
            <div className="rounded-xl bg-[#EFF2F6] dark:bg-[#20232A] p-3 text-xs text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
              <strong>Assessment:</strong> {pendingEvidence.analysis.explanation}
            </div>
          </div>

          {dbSaveState === 'failed' && dbError && (
            <div className="rounded-xl bg-[#FEF2F2] dark:bg-red-950/50 border border-[#DC2626]/30 dark:border-red-800/60 px-3.5 py-2.5 text-xs text-[#991B1B] dark:text-red-200">
              <strong>Save Failed:</strong> {dbError} — Your transcript is safe; click Confirm to retry saving.
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 pt-2">
            <button
              type="button"
              disabled={savingConfirm}
              onClick={() => void handleConfirmEvidence()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{savingConfirm ? 'Saving to Database...' : langCfg.confirmYesLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsEditingPending((e) => !e)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#22242A] text-[#111827] dark:text-[#F3F4F6] text-sm font-semibold hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
            >
              <Edit3 className="w-4 h-4" />
              <span>{isEditingPending ? 'Preview Text' : langCfg.confirmEditLabel}</span>
            </button>

            <button
              type="button"
              onClick={discardPendingEvidence}
              className="w-full sm:w-auto min-h-[44px] px-3 text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6]"
            >
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
