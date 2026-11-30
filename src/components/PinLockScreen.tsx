import React, { useEffect, useState } from 'react';
import { Lock, Shield, Delete, ShieldAlert } from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';

export const PinLockScreen: React.FC = () => {
  const {
    isLocked,
    disguiseActive,
    pinLockedUntil,
    unlockWithPin,
    activateDisguise,
  } = useRecovery();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);

  // Clear entered PIN digits and errors on every lock/unlock/disguise/visibility transition
  useEffect(() => {
    setPin('');
    setError('');
  }, [isLocked, disguiseActive]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        setPin('');
        setError('');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Live lockout countdown
  useEffect(() => {
    if (!pinLockedUntil) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((pinLockedUntil - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [pinLockedUntil]);

  const isTimedOut = secondsLeft > 0;

  const handleDigit = async (digit: string) => {
    if (isTimedOut) return;
    setError('');
    if (pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    if (next.length === 4) {
      const result = await unlockWithPin(next);
      setPin('');
      if (!result.ok) {
        if (result.lockedUntil && result.lockedUntil > Date.now()) {
          setError('Too many failed attempts. Temporarily locked for 60 seconds.');
        } else if (typeof result.remainingAttempts === 'number') {
          setError(
            `Incorrect PIN. ${result.remainingAttempts} attempt${
              result.remainingAttempts === 1 ? '' : 's'
            } remaining.`
          );
        } else {
          setError('Incorrect PIN. Please try again.');
        }
      }
    }
  };

  useEffect(() => {
    if (!isLocked || disguiseActive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        void handleDigit(event.key);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        setPin((p) => p.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!isLocked || disguiseActive) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-lock-title"
      aria-describedby="pin-lock-desc"
      className="fixed inset-0 z-50 bg-[#F4F5F7] dark:bg-[#111214] flex flex-col items-center justify-center p-6 transition-colors duration-150"
    >
      <div className="w-full max-w-xs text-center">
        <div
          className="w-14 h-14 mx-auto rounded-2xl bg-[#2563EB] dark:bg-[#2563EB] text-white flex items-center justify-center mb-4 shadow-md"
          aria-hidden="true"
        >
          <Shield className="w-7 h-7" />
        </div>
        <h1 id="pin-lock-title" className="text-xl font-bold text-[#111827] dark:text-[#F3F4F6]">
          Enter Your Safety PIN
        </h1>
        <p id="pin-lock-desc" className="mt-1 text-sm text-[#4B5563] dark:text-[#9CA3AF]">
          Your evidence and complaint drafts are protected.
        </p>

        <div
          role="status"
          aria-live="polite"
          aria-label={`${pin.length} of 4 PIN digits entered`}
          className="mt-6 flex items-center justify-center gap-4"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              aria-hidden="true"
              className={`w-4 h-4 rounded-full border-2 transition-colors ${
                pin.length > idx
                  ? 'bg-[#2563EB] dark:bg-[#60A5FA] border-[#2563EB] dark:border-[#60A5FA]'
                  : 'bg-transparent border-[#2563EB]/40 dark:border-[#60A5FA]/40'
              }`}
            />
          ))}
        </div>

        {isTimedOut ? (
          <div
            role="alert"
            aria-live="assertive"
            className="mt-4 rounded-xl bg-[#FEF2F2] dark:bg-red-950/50 border border-[#DC2626]/30 dark:border-red-800/60 px-3 py-2 text-xs font-semibold text-[#991B1B] dark:text-red-200 inline-flex items-center gap-1.5"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Locked for {secondsLeft}s due to failed attempts</span>
          </div>
        ) : (
          error && (
            <p role="alert" aria-live="assertive" className="mt-3 text-xs font-medium text-[#DC2626] dark:text-red-300">
              {error}
            </p>
          )
        )}

        <div className="mt-8 grid grid-cols-3 gap-3" role="group" aria-label="PIN keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              disabled={isTimedOut}
              onClick={() => void handleDigit(d)}
              className="btn-3d min-h-[56px] rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] text-xl font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#20232A] font-mono-tabular disabled:opacity-40"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPin('');
              setError('');
              activateDisguise();
            }}
            aria-label="Quick Exit to Calculator decoy"
            className="btn-3d min-h-[56px] rounded-2xl bg-[#EFF2F6] dark:bg-[#20232A] text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] transition-colors"
          >
            Quick Exit
          </button>
          <button
            type="button"
            disabled={isTimedOut}
            onClick={() => void handleDigit('0')}
            className="btn-3d min-h-[56px] rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] text-xl font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#20232A] font-mono-tabular disabled:opacity-40"
          >
            0
          </button>
          <button
            type="button"
            disabled={isTimedOut}
            onClick={() => setPin((p) => p.slice(0, -1))}
            aria-label="Backspace PIN digit"
            className="btn-3d min-h-[56px] rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] text-[#4B5563] dark:text-[#9CA3AF] flex items-center justify-center hover:bg-[#EFF2F6] dark:hover:bg-[#20232A] disabled:opacity-40"
          >
            <Delete className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-6 flex items-center justify-center gap-1.5 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Salted SHA-256 PIN lock · Never stored in plaintext</span>
        </div>
      </div>
    </div>
  );
};
