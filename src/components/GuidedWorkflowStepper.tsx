import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Database,
  FileText,
  Globe,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { GuidedWorkflowStep } from '../types/recovery.ts';

interface StepMeta {
  id: GuidedWorkflowStep;
  num: number;
  label: string;
  shortLabel: string;
}

const WORKFLOW_STEPS: StepMeta[] = [
  { id: 'language', num: 1, label: 'Language', shortLabel: 'Lang' },
  { id: 'capture', num: 2, label: 'Incident Capture', shortLabel: 'Capture' },
  { id: 'transcript', num: 3, label: 'Transcript', shortLabel: 'Text' },
  { id: 'classification', num: 4, label: 'Classification', shortLabel: 'Classify' },
  { id: 'review', num: 5, label: 'Review & Details', shortLabel: 'Review' },
  { id: 'generate', num: 6, label: 'Complaint Drafts', shortLabel: 'Generate' },
  { id: 'save', num: 7, label: 'Database Save', shortLabel: 'Save' },
  { id: 'actions', num: 8, label: 'Available Actions', shortLabel: 'Actions' },
  { id: 'tracking', num: 9, label: 'Status Tracking', shortLabel: 'Track' },
];

export const GuidedWorkflowStepper: React.FC = () => {
  const {
    preferences,
    workflowStep,
    setWorkflowStep,
    activeCase,
    evidenceList,
    complaints,
    pendingEvidence,
    voiceState,
    dbSaveState,
    dbError,
    generateAllComplaints,
    confirmComplaintDraft,
    refreshFromDatabase,
    showToast,
  } = useRecovery();

  const navigate = useNavigate();

  const currentIdx = Math.max(
    0,
    WORKFLOW_STEPS.findIndex((s) => s.id === workflowStep)
  );
  const currentStep = WORKFLOW_STEPS[currentIdx];

  const stepDoneMap: Record<GuidedWorkflowStep, boolean> = {
    language: preferences.languageSelected,
    capture: Boolean(pendingEvidence) || evidenceList.length > 0,
    transcript: Boolean(pendingEvidence?.editedTranscript) || evidenceList.length > 0,
    classification: Boolean(pendingEvidence?.analysis) || evidenceList.length > 0,
    review: evidenceList.length > 0 && !pendingEvidence,
    generate: complaints.length > 0,
    save: dbSaveState === 'saved' || (complaints.length > 0 && dbSaveState !== 'failed'),
    actions: complaints.some(
      (c) =>
        c.draftStatus === 'reviewed' ||
        c.draftStatus === 'confirmed_ready' ||
        c.draftStatus === 'submitted_manual' ||
        c.draftStatus === 'simulated_submitted'
    ),
    tracking:
      activeCase.caseStatus === 'submitted_manual' ||
      activeCase.caseStatus === 'submitted_simulated' ||
      complaints.some(
        (c) => c.draftStatus === 'submitted_manual' || c.draftStatus === 'simulated_submitted'
      ),
  };

  const handleBack = () => {
    if (currentIdx === 0) return;
    setWorkflowStep(WORKFLOW_STEPS[currentIdx - 1].id);
  };

  const handleContinue = async () => {
    if (workflowStep === 'language') {
      setWorkflowStep('capture');
      return;
    }
    if (workflowStep === 'capture' || workflowStep === 'transcript' || workflowStep === 'classification') {
      if (!pendingEvidence && evidenceList.length === 0) {
        showToast('Please speak or type your incident above before continuing.', 'warning');
        return;
      }
      setWorkflowStep(pendingEvidence ? 'review' : 'generate');
      return;
    }
    if (workflowStep === 'review') {
      if (pendingEvidence) {
        showToast('Please confirm or discard your pending incident card above first.', 'warning');
        return;
      }
      setWorkflowStep('generate');
      return;
    }
    if (workflowStep === 'generate') {
      if (complaints.length === 0) {
        await generateAllComplaints({ autoNavigate: false });
      } else {
        setWorkflowStep('save');
      }
      return;
    }
    if (workflowStep === 'save') {
      if (dbSaveState === 'failed') {
        await refreshFromDatabase();
      }
      setWorkflowStep('actions');
      return;
    }
    if (workflowStep === 'actions') {
      if (complaints[0] && complaints[0].draftStatus === 'draft') {
        await confirmComplaintDraft(complaints[0].id, 'confirm');
      }
      setWorkflowStep('tracking');
      return;
    }
  };

  const progressPct = Math.round(((currentIdx + 1) / WORKFLOW_STEPS.length) * 100);

  return (
    <section className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-4 sm:p-5 space-y-4 transition-colors duration-150">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-[#111827] dark:text-[#F3F4F6]">
            Guided Safety & Complaint Workflow
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
            Step {currentStep.num} of {WORKFLOW_STEPS.length}:{' '}
            <strong className="text-[#2563EB] dark:text-[#60A5FA]">{currentStep.label}</strong>
          </p>
        </div>

        {/* Honest Database Persistence Badge */}
        <div className="flex items-center gap-2 text-xs" role="status" aria-live="polite">
          {dbSaveState === 'saving' && (
            <span className="inline-flex items-center gap-1.5 text-[#2563EB] dark:text-[#60A5FA] font-semibold">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Saving to database...</span>
            </span>
          )}
          {dbSaveState === 'saved' && (
            <span className="inline-flex items-center gap-1.5 text-[#2563EB] dark:text-[#60A5FA] font-semibold">
              <Database className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Saved in SQLite DB</span>
            </span>
          )}
          {dbSaveState === 'failed' && (
            <span className="inline-flex items-center gap-1.5 text-[#DC2626] dark:text-red-300 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sync issue — retry available</span>
            </span>
          )}
        </div>
      </div>

      {/* Thin progress bar */}
      <div className="h-1.5 w-full rounded-full bg-[#EFF2F6] dark:bg-[#20232A] overflow-hidden" aria-hidden="true">
        <div
          className="h-full rounded-full bg-[#2563EB] dark:bg-[#2563EB] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* 9-Step Compact Horizontal Stepper */}
      <ol
        className="flex overflow-x-auto sm:grid sm:grid-cols-9 gap-1.5 list-none m-0 p-0 pb-1 sm:pb-0 snap-x"
        aria-label="Workflow steps"
      >
        {WORKFLOW_STEPS.map((s) => {
          const isCurrent = s.id === workflowStep;
          const isDone = stepDoneMap[s.id];
          return (
            <li key={s.id} className="shrink-0 snap-start min-w-[74px] sm:min-w-0">
              <button
                type="button"
                onClick={() => setWorkflowStep(s.id)}
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={`Step ${s.num}: ${s.label}${isCurrent ? ' (current step)' : isDone ? ' (completed)' : ''}`}
                className={`w-full min-h-[44px] rounded-xl px-2 py-2 text-left border transition-colors flex flex-col gap-1 ${
                  isCurrent
                    ? 'bg-[#2563EB] dark:bg-[#2563EB] text-white border-[#2563EB] dark:border-[#2563EB]'
                    : isDone
                    ? 'bg-[#EFF2F6] dark:bg-[#20232A] text-[#111827] dark:text-[#F3F4F6] border-[#2563EB]/25 dark:border-[#60A5FA]/30'
                    : 'bg-[#F4F5F7] dark:bg-[#22242A] text-[#4B5563] dark:text-[#9CA3AF] border-[#E1E4EB] dark:border-[#2E313A]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] font-mono-tabular">
                  <span aria-hidden="true">0{s.num}</span>
                  {isDone && !isCurrent && (
                    <Check className="w-3 h-3 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                  )}
                </div>
                <div className="text-[11px] font-semibold leading-tight truncate">
                  {s.shortLabel}
                </div>
              </button>
            </li>
          );
        })}
      </ol>

      {/* Contextual Action Strip for Current Step */}
      <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-[#111827] dark:text-[#F3F4F6] space-y-1">
          {workflowStep === 'language' && (
            <>
              <div className="font-semibold flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>Language selected: {preferences.preferredLanguage.toUpperCase()}</span>
              </div>
              <p className="text-[#4B5563] dark:text-[#9CA3AF]">
                You can switch between Hindi, Hinglish, Bengali, and English anytime.{' '}
                <Link to="/language" className="text-[#2563EB] dark:text-[#60A5FA] font-semibold underline">
                  Change language
                </Link>
              </p>
            </>
          )}
          {(workflowStep === 'capture' || workflowStep === 'transcript' || workflowStep === 'classification') && (
            <>
              <div className="font-semibold">
                Speak or type what happened — or analyze a suspicious call
              </div>
              <p className="text-[#4B5563] dark:text-[#9CA3AF]">
                {evidenceList.length} incident(s) saved so far. Use the microphone above, type text, or open{' '}
                <Link to="/calls" className="text-[#2563EB] dark:text-[#60A5FA] font-semibold underline">
                  Analyze a Call
                </Link>
                .
              </p>
            </>
          )}
          {workflowStep === 'review' && (
            <>
              <div className="font-semibold">
                {pendingEvidence
                  ? 'Review your captured transcript & categories in the card above, then tap Confirm.'
                  : `${evidenceList.length} evidence item(s) reviewed and saved. Ready to draft complaints.`}
              </div>
              <p className="text-[#4B5563] dark:text-[#9CA3AF]">
                You can also edit optional loan app & complainant details on the{' '}
                <Link to="/evidence" className="text-[#2563EB] dark:text-[#60A5FA] font-semibold underline">
                  Evidence Timeline
                </Link>
                .
              </p>
            </>
          )}
          {workflowStep === 'generate' && (
            <>
              <div className="font-semibold flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>Generate 9-section formal complaint drafts</span>
              </div>
              <p className="text-[#4B5563] dark:text-[#9CA3AF]">
                Creates tailored complaints for RBI Sachet, Cybercrime Portal, and Local Police from your evidence.
              </p>
            </>
          )}
          {workflowStep === 'save' && (
            <>
              <div className="font-semibold">
                {dbSaveState === 'failed'
                  ? `Database save warning: ${dbError || 'Could not confirm save.'}`
                  : `${complaints.length} complaint draft(s) confirmed and persisted in SQLite database.`}
              </div>
              <p className="text-[#4B5563] dark:text-[#9CA3AF]">
                Saved drafts remain available even if you refresh the page or restart the app.
              </p>
            </>
          )}
          {workflowStep === 'actions' && (
            <>
              <div className="font-semibold flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>Review, Download, Copy, Share, or Open Official Portal</span>
              </div>
              <p className="text-[#4B5563] dark:text-[#9CA3AF]">
                Recovery Shield never submits to government portals automatically—you stay in control.
              </p>
            </>
          )}
          {workflowStep === 'tracking' && (
            <>
              <div className="font-semibold">
                Current Status:{' '}
                {activeCase.caseStatus === 'submitted_manual'
                  ? 'Marked Submitted on Official Portal'
                  : activeCase.caseStatus === 'submitted_simulated'
                  ? 'Demo Mode Simulation'
                  : 'Draft Saved — Awaiting Portal Submission'}
              </div>
              <p className="text-[#4B5563] dark:text-[#9CA3AF]">
                Update portal status or record your acknowledgement reference in Complaint Centre.
              </p>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
          {currentIdx > 0 && (
            <button
              type="button"
              onClick={handleBack}
              className="flex-1 sm:flex-none justify-center inline-flex items-center gap-1 min-h-[44px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}

          {workflowStep === 'actions' || workflowStep === 'tracking' ? (
            <button
              type="button"
              onClick={() => navigate('/complaints')}
              className="flex-1 sm:flex-none justify-center inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors"
            >
              <span>Open Complaint Centre</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={voiceState === 'processing'}
              onClick={() => void handleContinue()}
              className="flex-1 sm:flex-none justify-center inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors"
            >
              <span>
                {workflowStep === 'generate' && complaints.length === 0
                  ? 'Generate Complaints'
                  : 'Continue'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
