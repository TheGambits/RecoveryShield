import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  EyeOff,
  FileText,
  FolderClock,
  Globe,
  Home,
  LayoutGrid,
  LifeBuoy,
  Lock,
  Mic,
  Moon,
  PhoneCall,
  Shield,
  Sun,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { getLanguageConfig } from '../data/languages.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import { OfflineBanner, PWAInstallButton } from './PWAInstallButton.tsx';
import { RecordingConsentModal } from './RecordingConsentModal.tsx';
import { CrisisSupportModal } from './CrisisSupportModal.tsx';
import { DisguiseCalculator } from './DisguiseCalculator.tsx';
import { PinLockScreen } from './PinLockScreen.tsx';

const PRIMARY_NAV = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/evidence', label: 'Evidence', icon: FolderClock },
  { to: '/complaints', label: 'Drafts', icon: FileText },
  { to: '/help', label: 'Help', icon: LifeBuoy },
];

const SECONDARY_NAV = [
  { to: '/calls', label: 'Analyze a Call', desc: 'Check suspicious callers & audio', icon: PhoneCall },
  { to: '/contact-shield', label: 'Contact Shield', desc: 'Warn trusted family or friends', icon: Users },
  { to: '/privacy', label: 'Privacy & Security', desc: 'PIN lock, disguise & erase data', icon: Lock },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    preferences,
    resolvedTheme,
    toggleTheme,
    setMode,
    toggleMuteVoice,
    activateDisguise,
    lockAppNow,
    disguiseActive,
    isLocked,
    voiceState,
    startListening,
    stopListening,
    stopSpeaking,
    toast,
    pendingRoute,
    clearPendingRoute,
  } = useRecovery();

  const location = useLocation();
  const navigate = useNavigate();
  const langCfg = getLanguageConfig(preferences.preferredLanguage);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const toolsSheetRef = useRef<HTMLDivElement>(null);

  useFocusTrap(toolsSheetRef, mobileToolsOpen, () => setMobileToolsOpen(false));

  useEffect(() => {
    if (pendingRoute) {
      navigate(pendingRoute);
      clearPendingRoute();
    }
  }, [pendingRoute, navigate, clearPendingRoute]);

  // Immediately stop active speech and close mobile drawer whenever leaving a screen
  useEffect(() => {
    stopSpeaking();
    setMobileToolsOpen(false);
  }, [location.pathname, stopSpeaking]);

  // CRITICAL SECURITY: Unmount sensitive application DOM whenever Disguise or PIN Lock is active
  if (disguiseActive) {
    return <DisguiseCalculator />;
  }

  if (isLocked) {
    return <PinLockScreen />;
  }

  const isHome = location.pathname === '/';
  const isListening = voiceState === 'listening';
  const isDark = resolvedTheme === 'dark';
  const isSecondaryRoute =
    location.pathname === '/calls' ||
    location.pathname === '/contact-shield' ||
    location.pathname === '/privacy' ||
    location.pathname === '/language';

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-[#111827] dark:bg-[#111214] dark:text-[#F3F4F6] flex flex-col lg:flex-row transition-colors duration-150">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-[#2563EB] dark:focus:bg-[#2563EB] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop Left Sidebar (256px) */}
      <aside
        aria-label="Safety navigation sidebar"
        className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white dark:bg-[#18191D] border-r border-[#E1E4EB] dark:border-[#2E313A] z-30 transition-colors duration-150"
      >
        <div className="px-6 py-5 border-b border-[#E1E4EB] dark:border-[#2E313A] flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs"
            aria-hidden="true"
          >
            <Shield className="w-5 h-5" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-[#111827] dark:text-[#F3F4F6] whitespace-nowrap">
            Recovery Shield
          </span>
        </div>

        <nav className="flex-1 px-4 py-5 space-y-6 overflow-y-auto" aria-label="Main navigation">
          <div className="space-y-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#EFF2F6] text-[#2563EB] dark:bg-[#20232A] dark:text-[#60A5FA] font-semibold'
                        : 'text-[#4B5563] dark:text-[#9CA3AF] hover:bg-[#F4F5F7] dark:hover:bg-[#22242A] hover:text-[#111827] dark:hover:text-[#F3F4F6]'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.to === '/complaints' ? 'Complaints' : item.label}</span>
                </NavLink>
              );
            })}
          </div>

          <div className="pt-4 border-t border-[#E1E4EB] dark:border-[#2E313A] space-y-1">
            <div className="px-3.5 pb-1.5 text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF]">
              Safety Tools
            </div>
            {SECONDARY_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#EFF2F6] text-[#2563EB] dark:bg-[#20232A] dark:text-[#60A5FA] font-semibold'
                        : 'text-[#4B5563] dark:text-[#9CA3AF] hover:bg-[#F4F5F7] dark:hover:bg-[#22242A] hover:text-[#111827] dark:hover:text-[#F3F4F6]'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </nav>

        <div className="p-4 border-t border-[#E1E4EB] dark:border-[#2E313A] space-y-2.5">
          <PWAInstallButton />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={activateDisguise}
              aria-label="Quick Exit to Calculator decoy screen"
              className="flex-1 min-h-[44px] px-3 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] text-sm font-medium text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <EyeOff className="w-4 h-4 text-[#4B5563] dark:text-[#9CA3AF]" aria-hidden="true" />
              <span>Quick Exit</span>
            </button>

            {preferences.pinHash && (
              <button
                type="button"
                onClick={lockAppNow}
                title="Lock screen immediately with PIN"
                aria-label="Lock app with PIN"
                className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] inline-flex items-center justify-center transition-colors"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <Link
            to="/language"
            className="block text-center text-xs text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#2563EB] dark:hover:text-[#60A5FA] py-1 transition-colors"
          >
            Language:{' '}
            <strong className="text-[#111827] dark:text-[#F3F4F6]">{langCfg.nativeName}</strong>
          </Link>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen min-w-0">
        <header className="sticky top-0 z-30 h-14 pt-safe bg-white/95 dark:bg-[#18191D]/95 backdrop-blur-md border-b border-[#E1E4EB] dark:border-[#2E313A] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 transition-colors duration-150">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to="/"
              className="lg:hidden flex items-center gap-1.5 font-display text-sm sm:text-base font-bold text-[#111827] dark:text-[#F3F4F6] min-w-0"
            >
              <Shield
                className="w-4 h-4 sm:w-5 sm:h-5 text-[#2563EB] dark:text-[#60A5FA] shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">Recovery Shield</span>
            </Link>
            <span className="hidden lg:inline text-sm font-semibold text-[#111827] dark:text-[#F3F4F6] whitespace-nowrap">
              {location.pathname === '/'
                ? 'Voice Assistant & Guided Workflow'
                : location.pathname === '/evidence'
                ? 'Evidence Timeline & Threat Assessment'
                : location.pathname === '/calls'
                ? 'Analyze a Call & Audio Evidence'
                : location.pathname === '/complaints'
                ? 'Complaint Centre'
                : location.pathname === '/contact-shield'
                ? 'Contact Shield'
                : location.pathname === '/privacy'
                ? 'Privacy & Security'
                : location.pathname === '/help'
                ? 'Human Support & Helplines'
                : 'Recovery Shield'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <div
              role="group"
              aria-label="Application mode"
              className="inline-flex items-center p-0.5 rounded-lg bg-[#EFF2F6] dark:bg-[#20232A] border border-[#E1E4EB] dark:border-[#2E313A]"
            >
              <button
                type="button"
                aria-pressed={preferences.mode === 'live'}
                onClick={() => setMode('live')}
                className={`no-3d px-2 sm:px-2.5 min-h-[32px] rounded-md text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                  preferences.mode === 'live'
                    ? 'bg-white dark:bg-[#2563EB] text-[#2563EB] dark:text-white shadow-xs'
                    : 'text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6]'
                }`}
              >
                Live
              </button>
              <button
                type="button"
                aria-pressed={preferences.mode === 'demo'}
                onClick={() => setMode('demo')}
                className={`no-3d px-2 sm:px-2.5 min-h-[32px] rounded-md text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                  preferences.mode === 'demo'
                    ? 'bg-[#B45309] text-white shadow-xs'
                    : 'text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6]'
                }`}
              >
                <span className="sm:hidden">Demo</span>
                <span className="hidden sm:inline">Demo Mode</span>
              </button>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-pressed={isDark}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Light mode' : 'Dark mode'}
              className="min-h-[40px] min-w-[40px] px-2 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#22242A] text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] flex items-center justify-center transition-colors"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleMuteVoice}
              aria-pressed={!preferences.voiceTtsEnabled}
              aria-label={
                preferences.voiceTtsEnabled ? 'Mute voice replies immediately' : 'Unmute voice replies'
              }
              title={
                preferences.voiceTtsEnabled
                  ? 'Voice replies ON (Click to mute immediately)'
                  : 'Voice replies MUTED'
              }
              className={`min-h-[40px] min-w-[40px] px-2 sm:px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                preferences.voiceTtsEnabled
                  ? 'border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34]'
                  : 'border-[#DC2626]/35 dark:border-red-800/60 bg-[#FEF2F2] dark:bg-red-950/50 text-[#991B1B] dark:text-red-200'
              }`}
            >
              {preferences.voiceTtsEnabled ? (
                <>
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Voice ON</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Muted</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={activateDisguise}
              aria-label="Quick Exit to Calculator decoy"
              className="lg:hidden min-h-[40px] px-2.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Exit</span>
            </button>
          </div>
        </header>

        {preferences.mode === 'demo' && (
          <div className="bg-[#FFFBEB] dark:bg-amber-950/45 border-b border-[#F59E0B]/35 dark:border-amber-700/50 px-3 sm:px-4 py-2 text-xs text-[#78350F] dark:text-amber-200">
            <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Demo Mode Active:</strong> Preloaded synthetic case (QuickRupee Cash) with
                simulated delivery & submission previews.
              </span>
              <button
                type="button"
                onClick={() => setMode('live')}
                className="font-semibold underline whitespace-nowrap"
              >
                Switch to Live Mode
              </button>
            </div>
          </div>
        )}

        <OfflineBanner />

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 w-full max-w-6xl mx-auto px-3.5 sm:px-6 py-4 sm:py-7 pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-10 focus:outline-none animate-rs-fade-up"
        >
          {children}
        </main>
      </div>

      {!isHome && (
        <button
          type="button"
          aria-pressed={isListening}
          onClick={() => {
            if (isListening) {
              stopListening();
            } else {
              navigate('/');
              startListening();
            }
          }}
          aria-label={isListening ? 'Stop voice assistant' : 'Speak to Recovery Shield'}
          className={`btn-3d no-print fixed right-3.5 lg:right-6 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] lg:bottom-6 z-40 h-12 px-5 rounded-full inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap ${
            isListening
              ? 'bg-[#DC2626] text-white'
              : 'bg-[#2563EB] dark:bg-[#2563EB] text-white hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8]'
          }`}
        >
          <Mic className="w-5 h-5" aria-hidden="true" />
          <span>{isListening ? 'Listening...' : 'Speak'}</span>
        </button>
      )}

      {/* Mobile Bottom Navigation (5 ergonomic thumb tabs) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#18191D]/95 backdrop-blur-md border-t border-[#E1E4EB] dark:border-[#2E313A] pb-safe transition-colors duration-150"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center min-h-[48px] text-[10px] font-medium transition-colors ${
                    isActive
                      ? 'text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                      : 'text-[#4B5563] dark:text-[#9CA3AF]'
                  }`
                }
              >
                <Icon className="w-5 h-5 mb-0.5" aria-hidden="true" />
                <span className="leading-none truncate max-w-full px-0.5">{item.label}</span>
              </NavLink>
            );
          })}

          <button
            type="button"
            aria-expanded={mobileToolsOpen}
            aria-haspopup="dialog"
            onClick={() => setMobileToolsOpen(true)}
            className={`flex flex-col items-center justify-center min-h-[48px] text-[10px] font-medium transition-colors ${
              isSecondaryRoute || mobileToolsOpen
                ? 'text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                : 'text-[#4B5563] dark:text-[#9CA3AF]'
            }`}
          >
            <LayoutGrid className="w-5 h-5 mb-0.5" aria-hidden="true" />
            <span className="leading-none">Tools</span>
          </button>
        </div>
      </nav>

      {/* Mobile Safety Tools Bottom Sheet */}
      {mobileToolsOpen && (
        <div
          ref={toolsSheetRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-tools-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileToolsOpen(false);
          }}
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-[#111827]/50 dark:bg-black/70 backdrop-blur-xs focus:outline-none"
        >
          <div className="w-full rounded-t-3xl bg-white dark:bg-[#18191D] border-t border-[#E1E4EB] dark:border-[#2E313A] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl space-y-4 max-h-[85dvh] overflow-y-auto">
            <div className="w-10 h-1 rounded-full bg-[#E1E4EB] dark:bg-[#2E313A] mx-auto" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <h2 id="mobile-tools-title" className="text-base font-bold text-[#111827] dark:text-[#F3F4F6]">
                Safety Tools & Settings
              </h2>
              <button
                type="button"
                onClick={() => setMobileToolsOpen(false)}
                aria-label="Close safety tools menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4B5563] dark:text-[#9CA3AF] hover:bg-[#EFF2F6] dark:hover:bg-[#20232A]"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2">
              {SECONDARY_NAV.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileToolsOpen(false)}
                    className={`flex items-center gap-3.5 p-3.5 rounded-2xl border min-h-[56px] transition-colors ${
                      active
                        ? 'bg-[#EFF2F6] dark:bg-[#20232A] border-[#2563EB]/35 dark:border-[#60A5FA]/40 text-[#2563EB] dark:text-[#60A5FA]'
                        : 'bg-[#F4F5F7] dark:bg-[#22242A] border-[#E1E4EB] dark:border-[#2E313A] text-[#111827] dark:text-[#F3F4F6]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">{item.label}</div>
                      <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">{item.desc}</div>
                    </div>
                  </Link>
                );
              })}

              <Link
                to="/language"
                onClick={() => setMobileToolsOpen(false)}
                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] min-h-[56px] text-[#111827] dark:text-[#F3F4F6]"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] flex items-center justify-center shrink-0">
                    <Globe className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold">Language</div>
                    <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">Current: {langCfg.nativeName}</div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">Change</span>
              </Link>

              <button
                type="button"
                onClick={toggleTheme}
                className="w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#22242A] min-h-[56px] text-left text-[#111827] dark:text-[#F3F4F6]"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] flex items-center justify-center shrink-0">
                    {isDark ? (
                      <Sun className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
                    ) : (
                      <Moon className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-semibold">Appearance</div>
                    <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                      Currently {isDark ? 'Dark Mode' : 'Light Mode'}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                  Switch
                </span>
              </button>

              {preferences.pinHash && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    lockAppNow();
                  }}
                  className="w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#EFF2F6] dark:bg-[#20232A] min-h-[56px] text-left text-[#2563EB] dark:text-[#60A5FA]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] flex items-center justify-center shrink-0">
                      <Lock className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold">Lock App Now</div>
                      <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">Require 4-digit PIN immediately</div>
                    </div>
                  </div>
                </button>
              )}
            </div>

            <PWAInstallButton />
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={`fixed top-16 left-3.5 right-3.5 sm:left-auto sm:right-4 z-50 sm:max-w-sm rounded-xl px-4 py-3 text-xs sm:text-sm font-medium shadow-lg border animate-rs-fade-up ${
            toast.tone === 'success'
              ? 'bg-[#2563EB] dark:bg-[#2563EB] text-white border-[#2563EB] dark:border-[#2563EB]'
              : toast.tone === 'warning'
              ? 'bg-[#FFFBEB] dark:bg-amber-950 text-[#78350F] dark:text-amber-100 border-[#F59E0B]/40 dark:border-amber-700/60'
              : 'bg-[#111827] dark:bg-[#292C34] text-white border-[#111827] dark:border-[#2E313A]'
          }`}
        >
          {toast.message}
        </div>
      )}

      <RecordingConsentModal />
      <CrisisSupportModal />
    </div>
  );
};

