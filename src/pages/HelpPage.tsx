import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Copy,
  ExternalLink,
  HeartHandshake,
  PhoneCall,
  ShieldCheck,
} from 'lucide-react';
import { VERIFIED_HELPLINES, VerifiedHelpline } from '../data/languages.ts';
import { useRecovery } from '../context/RecoveryContext.tsx';

type HelplineCategory = 'all' | 'cyber_rbi' | 'emergency' | 'counseling';

function matchesHelplineCategory(item: VerifiedHelpline, cat: HelplineCategory): boolean {
  if (cat === 'all') return true;
  if (cat === 'cyber_rbi') return item.id === 'cyber-1930' || item.id === 'rbi-sachet';
  if (cat === 'emergency') return item.id === 'erss-112' || item.id === 'ncw-181';
  if (cat === 'counseling') return item.id === 'tele-manas' || item.id === 'kiran';
  return true;
}

export const HelpPage: React.FC = () => {
  const { setCrisisModeActive, showToast } = useRecovery();
  const [category, setCategory] = useState<HelplineCategory>('all');

  const visibleHelplines = useMemo(
    () => VERIFIED_HELPLINES.filter((h) => matchesHelplineCategory(h, category)),
    [category]
  );

  const handleCopyNumber = async (name: string, num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      showToast(`Copied ${name} number (${num}).`, 'success');
    } catch {
      showToast(`Helpline number: ${num}`, 'info');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-[#F3F4F6]">
            Human Support &amp; Verified Helplines
          </h1>
          <p className="mt-1 text-sm text-[#4B5563] dark:text-[#9CA3AF]">
            Recovery Shield assists you in preparing evidence, while official government portals and trained counselors provide direct human help.
          </p>
        </div>

        <Link
          to="/"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-sm font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] whitespace-nowrap shrink-0 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Return to Voice Assistant</span>
        </Link>
      </div>

      {/* Emotional Distress Quick Banner */}
      <div className="rounded-2xl bg-[#EFF2F6] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors">
        <div className="flex items-start gap-3">
          <HeartHandshake className="w-6 h-6 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6]">
              Feeling overwhelmed, anxious, or unsafe right now?
            </h2>
            <p className="text-xs sm:text-sm text-[#4B5563] dark:text-[#9CA3AF] mt-0.5">
              You are not alone, and harassment is never your fault. Free 24/7 confidential counseling is one call away.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCrisisModeActive(true)}
          className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-xs sm:text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 transition-colors"
        >
          Open Immediate Support
        </button>
      </div>

      {/* Category Filter Tabs */}
      <div
        role="group"
        aria-label="Filter helplines"
        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EFF2F6] dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A]"
      >
        {(
          [
            { id: 'all', label: 'All Helplines' },
            { id: 'cyber_rbi', label: 'Cyber Crime & RBI' },
            { id: 'emergency', label: 'Police & Safety' },
            { id: 'counseling', label: 'Mental Health Support' },
          ] as const
        ).map((tab) => {
          const active = category === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => setCategory(tab.id)}
              className={`no-3d min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] shadow-xs'
                  : 'text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Verified Helplines Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleHelplines.map((item) => (
          <article
            key={item.id}
            className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 flex flex-col justify-between gap-4 transition-colors"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#4B5563] dark:text-[#9CA3AF]">
                  {item.availability}
                </span>
                {item.verified ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Verified Official</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-semibold text-[#B45309] dark:text-[#FBBF24]">
                    <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Verify Locally</span>
                  </span>
                )}
              </div>

              <h3 className="text-lg font-bold text-[#111827] dark:text-[#F3F4F6]">{item.name}</h3>
              <p className="text-sm text-[#4B5563] dark:text-[#9CA3AF] leading-relaxed">
                {item.description}
              </p>
            </div>

            <div className="pt-3 border-t border-[#E1E4EB]/70 dark:border-[#2E313A] flex flex-wrap items-center gap-2">
              {item.verified && (
                <>
                  <a
                    href={`tel:${item.number.replace(/[^0-9]/g, '')}`}
                    aria-label={`Call ${item.name} at ${item.number}`}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] font-mono-tabular transition-colors"
                  >
                    <PhoneCall className="w-4 h-4" aria-hidden="true" />
                    <span>Call {item.number}</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopyNumber(item.name, item.number)}
                    aria-label={`Copy ${item.name} number ${item.number}`}
                    title={`Copy ${item.number}`}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                    <span>Copy</span>
                  </button>
                </>
              )}

              {item.url && (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Visit ${item.name} portal (opens in new tab)`}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] text-xs sm:text-sm font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
                >
                  <ExternalLink className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                  <span>Visit Portal</span>
                </a>
              )}
            </div>
          </article>
        ))}
      </div>

      {/* Practical Next-Steps Checklist */}
      <section className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-3 transition-colors">
        <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6]">
          Practical Safety Steps While Reporting
        </h2>
        <ul className="space-y-2 text-sm text-[#4B5563] dark:text-[#9CA3AF] list-disc list-inside leading-relaxed">
          <li>Take screenshots of threatening messages, caller numbers, and the loan app listing before uninstalling the app.</li>
          <li>Revoke Contacts, Photos, and SMS permissions for the abusive loan app in your phone Settings.</li>
          <li>Do not pay extra extortion demands under threat—document each threat in your Evidence Timeline instead.</li>
          <li>Share a calm heads-up with close family using <strong>Contact Shield</strong> so they ignore suspicious calls.</li>
        </ul>
      </section>
    </div>
  );
};
