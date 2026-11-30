import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  EyeOff,
  Fingerprint,
  Globe,
  Lock,
  Mic,
  Monitor,
  Moon,
  Shield,
  Sun,
  Trash2,
  Type as TypeIcon,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { getLanguageConfig, PRIVACY_DISCLOSURE } from '../data/languages.ts';
import { checkBiometricSupport } from '../services/cryptoPin.ts';
import { AvailableVoiceInfo, getVoicesForLanguage } from '../services/ttsService.ts';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { ThemePreference } from '../types/recovery.ts';

export const PrivacyPage: React.FC = () => {
  const {
    preferences,
    updatePreferences,
    setTheme,
    setPin,
    lockAppNow,
    activateDisguise,
    disguiseActive,
    isLocked,
    evidenceList,
    complaints,
    callAnalyses,
    offlineQueue,
    deleteActiveCase,
    deleteAllAppData,
    toggleMuteVoice,
    ttsNotice,
    showToast,
  } = useRecovery();

  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState<boolean | null>(null);
  const [confirmDeleteMode, setConfirmDeleteMode] = useState<'none' | 'case' | 'all'>('none');
  const [availableVoices, setAvailableVoices] = useState<AvailableVoiceInfo[]>([]);

  const langCfg = getLanguageConfig(preferences.preferredLanguage);

  useEffect(() => {
    void checkBiometricSupport().then(setBiometricAvailable);
  }, []);

  useEffect(() => {
    const refreshVoices = () => {
      setAvailableVoices(getVoicesForLanguage(preferences.preferredLanguage));
    };
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
      return () => window.speechSynthesis.removeEventListener('voiceschanged', refreshVoices);
    }
    return undefined;
  }, [preferences.preferredLanguage]);

  useEffect(() => {
    if (disguiseActive || isLocked) {
      setPinInput('');
      setConfirmPinInput('');
      setPinError('');
      setConfirmDeleteMode('none');
    }
  }, [disguiseActive, isLocked]);

  useEffect(() => {
    return () => {
      setPinInput('');
      setConfirmPinInput('');
      setPinError('');
    };
  }, []);

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    if (!/^\d{4}$/.test(pinInput)) {
      setPinError('Please enter a 4-digit numeric PIN.');
      return;
    }
    if (pinInput !== confirmPinInput) {
      setPinError('PIN entries do not match.');
      return;
    }
    await setPin(pinInput);
    setPinInput('');
    setConfirmPinInput('');
    showToast('4-digit Safety PIN enabled and hashed locally.', 'success');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-[#F3F4F6]">
          Privacy, Security &amp; Accessibility
        </h1>
        <p className="mt-1 text-sm text-[#4B5563] dark:text-[#9CA3AF]">
          Control your appearance theme, PIN lock, Disguise Mode, voice &amp; speed preferences, permissions, and stored data.
        </p>
      </div>

      {/* Honest Data Storage Disclosure */}
      <div className="rounded-2xl bg-[#EFF2F6] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-5 flex items-start gap-3 transition-colors">
        <Shield className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
          <strong>Transparent Privacy Promise:</strong> {PRIVACY_DISCLOSURE}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* PIN & Biometric Protection */}
        <section className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-4 transition-colors">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <span>App PIN Protection</span>
            </h2>
            <span className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
              {preferences.pinHash ? 'PIN Active (Salted SHA-256)' : 'Not set'}
            </span>
          </div>

          <form onSubmit={(e) => void handleSavePin(e)} autoComplete="off" className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pin-1" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                  {preferences.pinHash ? 'New 4-digit PIN' : 'Set 4-digit PIN'}
                </label>
                <input
                  id="pin-1"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={4}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-base sm:text-sm text-center font-mono-tabular tracking-widest text-[#111827] dark:text-[#F3F4F6]"
                />
              </div>
              <div>
                <label htmlFor="pin-2" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                  Confirm PIN
                </label>
                <input
                  id="pin-2"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={4}
                  value={confirmPinInput}
                  onChange={(e) => setConfirmPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-base sm:text-sm text-center font-mono-tabular tracking-widest text-[#111827] dark:text-[#F3F4F6]"
                />
              </div>
            </div>

            {pinError && (
              <p role="alert" aria-live="assertive" className="text-xs text-[#DC2626] dark:text-[#FCA5A5] font-medium">
                {pinError}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className="flex-1 sm:flex-none min-h-[44px] px-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors"
              >
                {preferences.pinHash ? 'Update PIN' : 'Enable PIN'}
              </button>
              {preferences.pinHash && (
                <>
                  <button
                    type="button"
                    onClick={lockAppNow}
                    className="flex-1 sm:flex-none min-h-[44px] px-4 rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] transition-colors"
                  >
                    Lock App Now
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void setPin(null);
                      setPinInput('');
                      setConfirmPinInput('');
                      setPinError('');
                      showToast('Safety PIN removed.', 'info');
                    }}
                    className="flex-1 sm:flex-none min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] text-xs font-semibold text-[#4B5563] dark:text-[#9CA3AF] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] transition-colors"
                  >
                    Remove PIN
                  </button>
                </>
              )}
            </div>
            <p className="text-[11px] text-[#4B5563] dark:text-[#9CA3AF]">
              5 incorrect PIN entries trigger a 60-second cooldown lock. Quick Exit forces PIN verification upon return when enabled.
            </p>
          </form>

          {/* Biometric Capability Check */}
          <div className="pt-4 border-t border-[#E1E4EB] dark:border-[#2E313A] flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Fingerprint className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                  Device Biometric Lock
                </div>
                <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF] mt-0.5">
                  {biometricAvailable
                    ? 'Platform biometric authenticator detected on this device.'
                    : 'Not supported in this browser environment — use the 4-digit Safety PIN above.'}
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!biometricAvailable}
              checked={preferences.biometricEnabled}
              onChange={(e) => updatePreferences({ biometricEnabled: e.target.checked })}
              aria-label="Enable biometric authentication"
              className="w-5 h-5 accent-[#2563EB] mt-1 disabled:opacity-40"
            />
          </div>
        </section>

        {/* Disguise Mode & Quick Exit */}
        <section className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-4 transition-colors">
          <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2">
            <EyeOff className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
            <span>Disguise &amp; Panic-Safe Quick Exit</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#4B5563] dark:text-[#9CA3AF] leading-relaxed">
            Tapping <strong>Quick Exit</strong> immediately stops audio playback, unmounts sensitive case views from the DOM, resets history state, and opens a working Calculator &amp; Daily Expense Tracker. Tap the decoy title 3 times or press Unlock to return (requires PIN if enabled).
          </p>

          <div>
            <label htmlFor="disguise-title" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
              Neutral Decoy App Title
            </label>
            <input
              id="disguise-title"
              type="text"
              value={preferences.disguiseTitle}
              onChange={(e) => updatePreferences({ disguiseTitle: e.target.value })}
              placeholder="Daily Khata"
              className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6]"
            />
          </div>

          <button
            type="button"
            onClick={activateDisguise}
            className="w-full min-h-[44px] px-4 rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] border border-[#2563EB]/25 dark:border-[#2E313A] text-[#2563EB] dark:text-[#60A5FA] text-sm font-semibold hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] transition-colors"
          >
            Test Quick Exit (Open Calculator Decoy)
          </button>

          <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
            Platform note: Web apps cannot dynamically replace OS launcher icons or force-close browser tabs on all devices. Quick Exit replaces the active view immediately with a neutral screen.
          </p>
        </section>

        {/* Accessibility, Appearance, Language & Voice */}
        <section className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-4 transition-colors">
          <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2">
            <TypeIcon className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
            <span>Appearance, Accessibility &amp; Calm Voice</span>
          </h2>

          {/* Theme Selector */}
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">Theme</div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                Choose Light, Dark, or match your device
              </div>
            </div>
            <div
              role="group"
              aria-label="Theme preference"
              className="inline-flex rounded-lg bg-[#EFF2F6] dark:bg-[#141518] p-0.5 border border-[#E1E4EB] dark:border-[#2E313A] shrink-0"
            >
              {(
                [
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                  { id: 'system', label: 'System', icon: Monitor },
                ] as Array<{ id: ThemePreference; label: string; icon: React.ComponentType<{ className?: string }> }>
              ).map((opt) => {
                const Icon = opt.icon;
                const active = preferences.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTheme(opt.id)}
                    className={`no-3d inline-flex items-center gap-1.5 px-2.5 min-h-[38px] rounded-md text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-white dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA]'
                        : 'text-[#4B5563] dark:text-[#9CA3AF]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Text Size */}
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">Text Size</div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                Increase font legibility across all screens
              </div>
            </div>
            <div
              role="group"
              aria-label="Text size"
              className="inline-flex rounded-lg bg-[#EFF2F6] dark:bg-[#141518] p-0.5 border border-[#E1E4EB] dark:border-[#2E313A] shrink-0"
            >
              <button
                type="button"
                aria-pressed={preferences.textSize === 'normal'}
                onClick={() => updatePreferences({ textSize: 'normal' })}
                className={`no-3d px-3 min-h-[38px] rounded-md text-xs font-semibold transition-colors ${
                  preferences.textSize === 'normal'
                    ? 'bg-white dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA]'
                    : 'text-[#4B5563] dark:text-[#9CA3AF]'
                }`}
              >
                Normal
              </button>
              <button
                type="button"
                aria-pressed={preferences.textSize === 'large'}
                onClick={() => updatePreferences({ textSize: 'large' })}
                className={`no-3d px-3 min-h-[38px] rounded-md text-xs font-semibold transition-colors ${
                  preferences.textSize === 'large'
                    ? 'bg-white dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA]'
                    : 'text-[#4B5563] dark:text-[#9CA3AF]'
                }`}
              >
                Large
              </button>
            </div>
          </div>

          {/* High Contrast */}
          <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
            <div>
              <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                High-Contrast Mode
              </div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                Stronger borders and maximum foreground contrast
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.highContrast}
              onChange={(e) => updatePreferences({ highContrast: e.target.checked })}
              className="w-5 h-5 accent-[#2563EB] shrink-0"
            />
          </label>

          {/* Immediate Voice Mute */}
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 py-1">
            <div>
              <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                Spoken Assistant Output
              </div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                Mute immediately cancels active and queued speech
              </div>
            </div>
            <button
              type="button"
              onClick={toggleMuteVoice}
              aria-pressed={!preferences.voiceTtsEnabled}
              aria-label={preferences.voiceTtsEnabled ? 'Mute spoken assistant output' : 'Enable spoken assistant output'}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border text-xs font-semibold shrink-0 transition-colors ${
                preferences.voiceTtsEnabled
                  ? 'bg-[#EFF2F6] dark:bg-[#22242A] border-[#2563EB]/25 dark:border-[#2E313A] text-[#2563EB] dark:text-[#60A5FA]'
                  : 'bg-[#FEF2F2] dark:bg-[#281517] border-[#DC2626]/30 dark:border-[#EF4444]/40 text-[#991B1B] dark:text-[#FCA5A5]'
              }`}
            >
              {preferences.voiceTtsEnabled ? (
                <>
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Voice Active</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Muted</span>
                </>
              )}
            </button>
          </div>

          {/* Speech Speed */}
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                Speech Pacing
              </div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                Calm sentence pacing without rushed phrasing
              </div>
            </div>
            <div
              role="group"
              aria-label="Speech pacing"
              className="inline-flex rounded-lg bg-[#EFF2F6] dark:bg-[#141518] p-0.5 border border-[#E1E4EB] dark:border-[#2E313A] shrink-0"
            >
              {[
                { label: 'Slow', rate: 0.85 },
                { label: 'Calm', rate: 0.94 },
                { label: 'Normal', rate: 1.04 },
              ].map((opt) => {
                const isSelected = Math.abs((preferences.ttsSpeed || 0.94) - opt.rate) < 0.03;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => updatePreferences({ ttsSpeed: opt.rate })}
                    className={`no-3d px-2.5 min-h-[38px] rounded-md text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'bg-white dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA]'
                        : 'text-[#4B5563] dark:text-[#9CA3AF]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Neural TTS Fallback */}
          <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
            <div>
              <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                Calm Neural Voice (Gemini Charon)
              </div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                Mature, steady voice for Hindi, Hinglish, Bengali &amp; English when online
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.useNeuralTtsFallback}
              onChange={(e) => updatePreferences({ useNeuralTtsFallback: e.target.checked })}
              className="w-5 h-5 accent-[#2563EB] shrink-0"
            />
          </label>

          {/* Native Browser Voice Selector when available */}
          <div>
            <label htmlFor="privacy-voice-select" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
              Browser Offline Voice ({langCfg.englishName})
            </label>
            <select
              id="privacy-voice-select"
              value={preferences.ttsVoiceUri || ''}
              onChange={(e) => updatePreferences({ ttsVoiceUri: e.target.value || null })}
              className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3 text-base sm:text-xs text-[#111827] dark:text-[#F3F4F6]"
            >
              <option value="">
                {availableVoices.length > 0
                  ? `Auto-best ${langCfg.englishName} voice (${availableVoices.length} detected)`
                  : `No native ${langCfg.englishName} browser voice detected — uses Neural TTS or text mode`}
              </option>
              {availableVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
            {ttsNotice && <p className="mt-1.5 text-xs text-[#92400E] dark:text-[#FBBF24]">{ttsNotice}</p>}
          </div>

          {/* Recording Consent Toggle */}
          <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
            <div className="flex items-start gap-2">
              <Mic className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                  Microphone Recording Consent
                </div>
                <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                  Revoke to see consent prompt again before listening
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.recordingConsentGranted}
              onChange={(e) => updatePreferences({ recordingConsentGranted: e.target.checked })}
              className="w-5 h-5 accent-[#2563EB]"
            />
          </label>

          <div className="pt-3 border-t border-[#E1E4EB] dark:border-[#2E313A] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-[#111827] dark:text-[#F3F4F6]">
              <Globe className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <span>
                Language: <strong>{langCfg.nativeName}</strong>
              </span>
            </div>
            <Link
              to="/language"
              className="min-h-[40px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] inline-flex items-center hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
            >
              Change Language
            </Link>
          </div>

          <div className="pt-2">
            <PWAInstallButton />
          </div>
        </section>

        {/* Stored Data Review & Permanent Deletion */}
        <section className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-4 transition-colors">
          <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-[#DC2626] dark:text-[#FCA5A5]" aria-hidden="true" />
            <span>Your Stored Data &amp; Deletion Controls</span>
          </h2>

          <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div>
              <div className="text-xl font-bold font-mono-tabular text-[#111827] dark:text-[#F3F4F6]">
                {evidenceList.length}
              </div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">Evidence</div>
            </div>
            <div>
              <div className="text-xl font-bold font-mono-tabular text-[#111827] dark:text-[#F3F4F6]">
                {callAnalyses.length}
              </div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">Calls analyzed</div>
            </div>
            <div>
              <div className="text-xl font-bold font-mono-tabular text-[#111827] dark:text-[#F3F4F6]">
                {complaints.length}
              </div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">Complaints</div>
            </div>
            <div>
              <div className="text-xl font-bold font-mono-tabular text-[#111827] dark:text-[#F3F4F6]">
                {offlineQueue.length}
              </div>
              <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">Offline queued</div>
            </div>
          </div>

          <div className="space-y-2.5">
            {confirmDeleteMode === 'none' && (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteMode('case')}
                  className="w-full min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#141518] text-sm font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#FEF2F2] dark:hover:bg-[#281517] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] hover:border-[#DC2626]/30 transition-colors"
                >
                  Delete Current Case &amp; Evidence
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteMode('all')}
                  className="w-full min-h-[44px] px-4 rounded-xl border border-[#DC2626]/40 dark:border-[#EF4444]/40 bg-[#FEF2F2] dark:bg-[#281517] text-sm font-semibold text-[#991B1B] dark:text-[#FCA5A5] hover:bg-[#FEE2E2] dark:hover:bg-[#381C1E] transition-colors"
                >
                  Erase All Application Data Permanently
                </button>
              </>
            )}

            {confirmDeleteMode !== 'none' && (
              <div
                role="alertdialog"
                aria-labelledby="privacy-delete-confirm-msg"
                className="rounded-xl bg-[#FEF2F2] dark:bg-[#281517] border border-[#DC2626]/35 dark:border-[#EF4444]/40 p-4 space-y-3"
              >
                <p id="privacy-delete-confirm-msg" className="text-xs sm:text-sm font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                  {confirmDeleteMode === 'all'
                    ? 'This will permanently delete all local cases, drafts, PIN settings, and preferences.'
                    : 'This will remove all evidence and complaint drafts in the active case.'}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      if (confirmDeleteMode === 'all') {
                        await deleteAllAppData();
                      } else {
                        await deleteActiveCase();
                      }
                      setConfirmDeleteMode('none');
                    }}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#DC2626] text-white text-xs sm:text-sm font-semibold hover:bg-[#991B1B]"
                  >
                    Yes, Delete Permanently
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteMode('none')}
                    className="flex-1 min-h-[44px] rounded-xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] text-xs sm:text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
            <CheckCircle2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
            <span>Minimal data collection: No mandatory account, email, or phone number required.</span>
          </div>
        </section>
      </div>
    </div>
  );
};
