import React from 'react';
import { Link } from 'react-router-dom';
import { Check, Circle, FileCheck2, Send, ShieldCheck } from 'lucide-react';
import { CaseProgressSummary } from '../types/recovery.ts';

interface Props {
  progress: CaseProgressSummary;
  compact?: boolean;
}

export const CaseProgressTracker: React.FC<Props> = ({ progress, compact = false }) => {
  const steps = [
    {
      num: 1,
      to: '/evidence',
      label: 'Proof collected',
      sub: progress.proofCollected
        ? `${progress.evidenceCount} item(s) saved`
        : 'Pending account',
      done: progress.proofCollected,
      icon: ShieldCheck,
    },
    {
      num: 2,
      to: '/complaints',
      label: 'Complaint ready',
      sub: progress.complaintReady
        ? `${progress.complaintsReadyCount} draft(s) ready`
        : 'Not drafted yet',
      done: progress.complaintReady,
      icon: FileCheck2,
    },
    {
      num: 3,
      to: '/complaints',
      label: 'Complaint sent',
      sub:
        progress.sentType === 'simulated'
          ? 'Demo Mode (Simulated)'
          : progress.sentType === 'manual_marked'
          ? 'Marked submitted'
          : 'Not sent (Draft only)',
      done: progress.complaintSent,
      isSimulated: progress.sentType === 'simulated',
      icon: Send,
    },
  ];

  const completedSteps = [
    progress.proofCollected,
    progress.complaintReady,
    progress.complaintSent,
  ].filter(Boolean).length;

  return (
    <section
      aria-label={`Case Progress: ${completedSteps} of 3 steps complete`}
      className={`rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] transition-colors duration-150 ${
        compact ? 'p-4' : 'p-5'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-bold text-[#111827] dark:text-[#F3F4F6]">Case Progress</h3>
        <span className="text-xs text-[#4B5563] dark:text-[#9CA3AF] font-mono-tabular">
          {completedSteps}/3 steps
        </span>
      </div>

      <ol className="grid grid-cols-1 sm:grid-cols-3 gap-3 list-none m-0 p-0">
        {steps.map((step) => (
          <li key={step.num}>
            <Link
              to={step.to}
              className={`btn-3d flex items-start gap-3 rounded-xl p-3 border ${
                step.done
                  ? step.isSimulated
                    ? 'bg-[#FFFBEB] dark:bg-amber-950/45 border-[#F59E0B]/40 dark:border-amber-700/50 hover:border-[#B45309]'
                    : 'bg-[#EFF2F6] dark:bg-[#20232A] border-[#2563EB]/25 dark:border-[#60A5FA]/30 hover:border-[#2563EB]'
                  : 'bg-[#F4F5F7] dark:bg-[#22242A] border-[#E1E4EB] dark:border-[#2E313A] hover:border-[#2563EB]/40 dark:hover:border-[#60A5FA]/40'
              }`}
            >
              <div
                aria-hidden="true"
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                  step.done
                    ? step.isSimulated
                      ? 'bg-[#B45309] text-white'
                      : 'bg-[#2563EB] dark:bg-[#2563EB] text-white'
                    : 'bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] text-[#4B5563] dark:text-[#9CA3AF]'
                }`}
              >
                {step.done ? <Check className="w-4 h-4" /> : <Circle className="w-3 h-3" />}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6] leading-snug">
                  {step.num}. {step.label}
                  <span className="sr-only"> ({step.done ? 'Completed' : 'Pending'})</span>
                </div>
                <div
                  className={`text-xs mt-0.5 ${
                    step.isSimulated
                      ? 'text-[#B45309] dark:text-amber-300 font-medium'
                      : 'text-[#4B5563] dark:text-[#9CA3AF]'
                  }`}
                >
                  {step.sub}
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
};
