import React, { useRef, useState } from 'react';
import { Download, WifiOff, RefreshCw, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const iosDialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(iosDialogRef, showIOSGuide, () => setShowIOSGuide(false));

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-xl border border-[#2563EB]/25 dark:border-[#60A5FA]/30 bg-[#EFF2F6] dark:bg-[#20232A] text-[#2563EB] dark:text-[#60A5FA] font-medium hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'min-h-[40px] px-3 text-xs' : 'min-h-[44px] px-4 py-2 text-sm w-full'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-haspopup="dialog"
          aria-expanded={showIOSGuide}
          className={`inline-flex items-center justify-center gap-2 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#22242A] text-[#111827] dark:text-[#F3F4F6] font-medium hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'min-h-[40px] px-3 text-xs' : 'min-h-[44px] px-4 py-2 text-sm w-full'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Add to Home</span>
        </button>

        {showIOSGuide && (
          <div
            ref={iosDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/50 dark:bg-black/70 backdrop-blur-xs p-4 focus:outline-none"
          >
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-6 shadow-xl">
              <div className="flex items-start justify-between gap-4">
                <h3 id="ios-install-title" className="text-lg font-bold text-[#111827] dark:text-[#F3F4F6]">
                  Install on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close installation guide"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#4B5563] dark:text-[#9CA3AF] hover:bg-[#EFF2F6] dark:hover:bg-[#20232A]"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-[#4B5563] dark:text-[#9CA3AF] list-decimal list-inside leading-relaxed">
                <li>
                  Tap the <strong className="text-[#111827] dark:text-[#F3F4F6]">Share</strong> button in Safari’s bottom toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#111827] dark:text-[#F3F4F6]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#111827] dark:text-[#F3F4F6]">Add</strong> to launch Recovery Shield like a native app.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const { isOnline, offlineQueue, syncOfflineQueue } = useRecovery();
  const [syncing, setSyncing] = useState(false);

  if (isOnline && offlineQueue.length === 0) return null;

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncOfflineQueue();
    } finally {
      setSyncing(false);
    }
  };

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="w-full bg-[#FEF3C7] dark:bg-amber-950/50 border-b border-[#F59E0B]/40 dark:border-amber-700/50 text-[#78350F] dark:text-amber-200 px-4 py-2.5 text-xs sm:text-sm"
      >
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0 text-[#B45309] dark:text-amber-300" aria-hidden="true" />
            <span>
              <strong>Offline Mode:</strong> Your notes and evidence drafts are saved locally on this device. Cloud AI analysis and audio transcription require internet.
            </span>
          </div>
          {offlineQueue.length > 0 && (
            <span className="font-mono-tabular font-medium">
              {offlineQueue.length} draft(s) queued for sync
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-[#EFF2F6] dark:bg-[#20232A] border-b border-[#E1E4EB] dark:border-[#2E313A] text-[#111827] dark:text-[#F3F4F6] px-4 py-2 text-xs sm:text-sm"
    >
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <span>
          Back online · <strong>{offlineQueue.length}</strong> offline evidence draft(s) ready for AI analysis.
        </span>
        <button
          type="button"
          disabled={syncing}
          aria-busy={syncing}
          onClick={() => void handleSync()}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[#2563EB] dark:bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{syncing ? 'Syncing...' : 'Analyze Queued Drafts'}</span>
        </button>
      </div>
    </div>
  );
};
