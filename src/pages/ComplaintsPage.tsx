import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Edit3,
  FileText,
  Globe,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Send,
  Share2,
  Square,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { CaseProgressTracker } from '../components/CaseProgressTracker.tsx';
import { PortalSubmissionModal } from '../components/PortalSubmissionModal.tsx';
import { OFFICIAL_DISCLAIMER } from '../data/languages.ts';
import { ComplaintDraftStatus, FollowUpItem, SupportedLanguage } from '../types/recovery.ts';

const FOLLOWUPS_STORAGE_KEY = 'recovery_shield_followups_v1';

function getQuickAiEdits(lang: SupportedLanguage): string[] {
  if (lang === 'en') {
    return [
      'Make the tone more formal.',
      'Highlight the loan app name in the subject line.',
      'Organize the harassment timeline into clear bullet points.',
    ];
  }
  if (lang === 'bn') {
    return [
      'ভাষাটি আরও আনুষ্ঠানিক করুন।',
      'বিষয় লাইনে লোন অ্যাপের নাম স্পষ্টভাবে উল্লেখ করুন।',
      'হয়রানির সময়রেখা বুলেট পয়েন্টে স্পষ্ট করুন।',
    ];
  }
  return [
    'Isko thoda formal banao.',
    'Loan app ka naam subject line mein highlight karo.',
    'Harassment timeline ko bullet points mein clear karo.',
  ];
}

function getStatusLabel(status: ComplaintDraftStatus | string) {
  switch (status) {
    case 'simulated_submitted':
      return { text: 'Demo Mode — Simulated Submission', tone: 'text-[#B45309] dark:text-[#FBBF24]' };
    case 'submitted_manual':
      return {
        text: 'Submitted Manually on Official Portal',
        tone: 'text-[#2563EB] dark:text-[#60A5FA]',
      };
    case 'follow_up':
      return { text: 'Follow-Up Pending', tone: 'text-[#B45309] dark:text-[#FBBF24]' };
    case 'confirmed_ready':
      return {
        text: 'Confirmed & Saved Ready for Portal',
        tone: 'text-[#2563EB] dark:text-[#60A5FA]',
      };
    case 'reviewed':
      return { text: 'Reviewed — Awaiting Confirm', tone: 'text-[#2563EB] dark:text-[#60A5FA]' };
    default:
      return { text: 'Draft Saved — Not Submitted', tone: 'text-[#4B5563] dark:text-[#9CA3AF]' };
  }
}

function loadFollowUps(): FollowUpItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FOLLOWUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FollowUpItem[]) : [];
  } catch {
    return [];
  }
}

export const ComplaintsPage: React.FC = () => {
  const {
    preferences,
    isOnline,
    evidenceList,
    complaints,
    offlineTemplates,
    progress,
    dbSaveState,
    dbError,
    voiceState,
    activeReadComplaintId,
    generateAllComplaints,
    updateComplaintContent,
    updateComplaintStatus,
    deleteComplaintDraft,
    applyAiComplaintEdit,
    readComplaintAloud,
    stopSpeaking,
    confirmComplaintDraft,
    refreshFromDatabase,
    setMode,
    showToast,
  } = useRecovery();

  const [selectedId, setSelectedId] = useState<string | null>(complaints[0]?.id || null);
  const [isEditingManual, setIsEditingManual] = useState(false);
  const [manualText, setManualText] = useState('');
  const [aiEditPrompt, setAiEditPrompt] = useState('');
  const [portalRefInput, setPortalRefInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSavingManual, setIsSavingManual] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [portalModalOpen, setPortalModalOpen] = useState(false);
  const [pendingLivePortalOpen, setPendingLivePortalOpen] = useState(false);

  // Local follow-up reminder tracker (cleared automatically on "Erase All Data")
  const [followUps, setFollowUps] = useState<FollowUpItem[]>(loadFollowUps);
  const [reminderDate, setReminderDate] = useState(() => {
    const d = new Date(Date.now() + 7 * 86400_000);
    return d.toISOString().slice(0, 10);
  });
  const [reminderNotes, setReminderNotes] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(FOLLOWUPS_STORAGE_KEY, JSON.stringify(followUps));
    } catch {
      // ignore storage errors
    }
  }, [followUps]);

  useEffect(() => {
    if (complaints.length > 0 && (!selectedId || !complaints.some((c) => c.id === selectedId))) {
      setSelectedId(complaints[0].id);
    }
  }, [complaints, selectedId]);

  const activeDraft = complaints.find((c) => c.id === selectedId) || complaints[0] || null;
  const quickAiEdits = useMemo(
    () => getQuickAiEdits(preferences.preferredLanguage),
    [preferences.preferredLanguage]
  );

  const activeDraftFollowUps = useMemo(
    () => (activeDraft ? followUps.filter((f) => f.complaintId === activeDraft.id) : []),
    [followUps, activeDraft]
  );

  useEffect(() => {
    if (activeDraft) {
      setManualText(activeDraft.complaintContent);
      setPortalRefInput(activeDraft.portalReferenceNumber || '');
      setIsEditingManual(false);
    }
  }, [activeDraft?.id, activeDraft?.complaintContent, activeDraft?.portalReferenceNumber]);

  useEffect(() => {
    if (!pendingLivePortalOpen || preferences.mode !== 'live') return;
    let cancelled = false;
    setPendingLivePortalOpen(false);
    const openAfterSwitch = async () => {
      if (complaints.length === 0) {
        setIsGenerating(true);
        try {
          const created = await generateAllComplaints();
          if (!cancelled && created[0]) {
            setSelectedId(created[0].id);
            setPortalModalOpen(true);
          }
        } finally {
          if (!cancelled) setIsGenerating(false);
        }
      } else {
        setPortalModalOpen(true);
      }
    };
    void openAfterSwitch();
    return () => {
      cancelled = true;
    };
  }, [pendingLivePortalOpen, preferences.mode, complaints.length, generateAllComplaints]);

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      const created = await generateAllComplaints();
      if (created[0]) setSelectedId(created[0].id);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Complaint draft copied to clipboard.', 'success');
    } catch {
      showToast('Could not copy automatically — please select and copy the text.', 'warning');
    }
  };

  const handleShare = async (title: string, text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title, text });
        return;
      } catch {
        // User cancelled
      }
    }
    await handleCopy(text);
  };

  const handleDownloadTxt = (draft: NonNullable<typeof activeDraft>) => {
    const blob = new Blob([draft.complaintContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.complaintNumber || draft.complaintType}_${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded formal complaint as .txt file.', 'success');
  };

  const handleDownloadJson = (draft: NonNullable<typeof activeDraft>) => {
    const payload = {
      complaintNumber: draft.complaintNumber,
      complaintType: draft.complaintType,
      portalName: draft.portalName,
      portalUrl: draft.portalUrl,
      draftStatus: draft.draftStatus,
      portalReferenceNumber: draft.portalReferenceNumber || null,
      linkedEvidenceIds: draft.linkedEvidenceIds || [],
      content: draft.complaintContent,
      disclaimer: draft.disclaimer,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.complaintNumber || draft.complaintType}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported complaint package as .json file.', 'success');
  };

  const handleAiEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDraft || !aiEditPrompt.trim()) return;
    const instruction = aiEditPrompt.trim();
    setAiEditPrompt('');
    await applyAiComplaintEdit(activeDraft.id, instruction);
  };

  const handleAddFollowUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDraft) return;
    const note = reminderNotes.trim() || `Check ${activeDraft.portalName} acknowledgement status`;
    const newItem: FollowUpItem = {
      id: `fu-${Date.now()}`,
      complaintId: activeDraft.id,
      reminderDate: reminderDate || new Date().toISOString().slice(0, 10),
      status: 'pending',
      notes: note,
    };
    setFollowUps((prev) => [newItem, ...prev]);
    setReminderNotes('');
    showToast('Follow-up reminder saved on this device.', 'success');
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-[#F3F4F6]">
            Complaint Centre
          </h1>
          <p className="mt-1 text-sm text-[#4B5563] dark:text-[#9CA3AF]">
            Prepare 9-section formal complaint drafts for RBI Sachet, National Cyber Crime Portal, and Local Police. Core templates and saved evidence remain available offline on this device.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => void refreshFromDatabase()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
          >
            <Database className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
            <span>{isOnline ? 'Reload from DB' : 'Reload Cached Data'}</span>
          </button>

          <button
            type="button"
            disabled={isGenerating || voiceState === 'processing'}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 sm:px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-60 text-center transition-colors"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${isGenerating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>
              {complaints.length > 0
                ? 'Regenerate All 3 Drafts'
                : isOnline
                ? 'Generate 3 Complaint Drafts'
                : 'Load 3 Offline Complaint Templates'}
            </span>
          </button>
        </div>
      </div>

      {/* Database Save Confirmation & Honest Disclaimer */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-8 rounded-2xl bg-[#EFF2F6] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] px-4 py-3 text-xs sm:text-sm text-[#111827] dark:text-[#F3F4F6] transition-colors">
          <strong>Important Notice:</strong> {OFFICIAL_DISCLAIMER} Recovery Shield never claims a draft was officially filed unless you confirm submitting it yourself.
        </div>

        <div
          role="status"
          aria-live="polite"
          className={`lg:col-span-4 rounded-2xl border px-4 py-3 text-xs flex items-center gap-2 transition-colors ${
            dbSaveState === 'failed'
              ? 'bg-[#FEF2F2] dark:bg-[#281517] border-[#DC2626]/30 dark:border-[#EF4444]/40 text-[#991B1B] dark:text-[#FCA5A5]'
              : 'bg-white dark:bg-[#18191D] border-[#E1E4EB] dark:border-[#2E313A] text-[#111827] dark:text-[#F3F4F6]'
          }`}
        >
          {!isOnline ? (
            <>
              <Database className="w-4 h-4 text-[#B45309] dark:text-[#FBBF24] shrink-0" aria-hidden="true" />
              <span>
                Offline ready: {offlineTemplates.templates.length} core templates &amp; {evidenceList.length} cached evidence entry(s) available
              </span>
            </>
          ) : dbSaveState === 'failed' ? (
            <>
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{dbError || 'Database sync pending — retry save.'}</span>
            </>
          ) : (
            <>
              <Database className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
              <span>
                {dbSaveState === 'saving'
                  ? 'Saving changes to SQLite DB...'
                  : `${complaints.length} saved draft(s) synced with SQLite DB`}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="no-print">
        <CaseProgressTracker progress={progress} compact />
      </div>

      {complaints.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-8 sm:p-12 text-center space-y-4 transition-colors">
          <FileText className="w-10 h-10 mx-auto text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#111827] dark:text-[#F3F4F6]">
              Ready to draft your complaints
            </h2>
            <p className="text-sm text-[#4B5563] dark:text-[#9CA3AF] max-w-lg mx-auto">
              {evidenceList.length > 0
                ? `You have ${evidenceList.length} documented incident(s). Generate tailored 9-section formal drafts for RBI Sachet, Cyber Crime Portal, and Local Police${isOnline ? '.' : ' directly from offline templates.'}`
                : 'You can load structured 9-section core templates right now—even offline—with explicit placeholders, or record your account on the Home screen first.'}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
            {offlineTemplates.templates.map((tpl) => (
              <span
                key={tpl.complaintType}
                className="px-3 py-1.5 rounded-lg bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] font-medium text-[#111827] dark:text-[#F3F4F6]"
              >
                {tpl.title}
              </span>
            ))}
          </div>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors"
          >
            <FileText className="w-4 h-4" aria-hidden="true" />
            <span>
              {isGenerating
                ? 'Preparing & Saving Drafts...'
                : isOnline
                ? 'Generate RBI Sachet, Cyber Crime & Police Drafts'
                : 'Draft Using Offline Core Templates'}
            </span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="no-print grid grid-cols-1 md:grid-cols-3 gap-4">
            {complaints.map((draft) => {
              const isSelected = activeDraft?.id === draft.id;
              const isReadingThis = activeReadComplaintId === draft.id;
              const statusMeta = getStatusLabel(draft.draftStatus);
              const isConfirmingDelete = confirmDeleteId === draft.id;

              return (
                <div
                  key={draft.id}
                  className={`rounded-2xl p-5 border transition-colors flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'bg-white dark:bg-[#18191D] border-[#2563EB] dark:border-[#60A5FA] ring-1 ring-[#2563EB] dark:ring-[#60A5FA]'
                      : 'bg-white dark:bg-[#18191D] border-[#E1E4EB] dark:border-[#2E313A] hover:border-[#2563EB]/50 dark:hover:border-[#60A5FA]/50'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-semibold ${statusMeta.tone}`}>
                        {statusMeta.text}
                      </span>
                      {draft.complaintNumber && (
                        <span className="text-[11px] font-mono-tabular text-[#4B5563] dark:text-[#9CA3AF]">
                          {draft.complaintNumber}
                        </span>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6] leading-snug">
                      {draft.title}
                    </h2>
                    <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                      {draft.portalName}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E1E4EB]/70 dark:border-[#2E313A]">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`${isSelected ? 'Viewing' : 'View'} ${draft.title}`}
                        onClick={() => setSelectedId(draft.id)}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                          isSelected
                            ? 'bg-[#2563EB] dark:bg-[#2563EB] text-white'
                            : 'bg-[#EFF2F6] dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#E5E9F0] dark:hover:bg-[#292C34]'
                        }`}
                      >
                        {isSelected ? 'Viewing' : 'View'}
                      </button>

                      <button
                        type="button"
                        aria-pressed={isReadingThis}
                        aria-label={isReadingThis ? `Stop reading ${draft.title}` : `Read ${draft.title} aloud`}
                        onClick={() =>
                          isReadingThis ? stopSpeaking() : void readComplaintAloud(draft.id)
                        }
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#141518] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] transition-colors"
                      >
                        {isReadingThis ? (
                          <>
                            <Square className="w-3.5 h-3.5 text-[#DC2626] dark:text-[#FCA5A5]" aria-hidden="true" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                            <span>Read</span>
                          </>
                        )}
                      </button>
                    </div>

                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteComplaintDraft(draft.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold hover:bg-[#991B1B]"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-2 rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] text-xs text-[#4B5563] dark:text-[#9CA3AF]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(draft.id)}
                        aria-label={`Delete ${draft.title}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#281517] transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {activeDraft && (
            <section className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-4 sm:p-7 space-y-5 transition-colors">
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-start justify-between gap-4 border-b border-[#E1E4EB] dark:border-[#2E313A] pb-4">
                <div>
                  <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF] font-mono-tabular">
                    {activeDraft.complaintNumber ? `${activeDraft.complaintNumber} · ` : ''}
                    {activeDraft.portalName} · Updated{' '}
                    {new Date(activeDraft.updatedAt).toLocaleString('en-IN', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </div>
                  <h3 className="text-xl font-bold text-[#111827] dark:text-[#F3F4F6] mt-1">
                    {activeDraft.title}
                  </h3>
                </div>

                {/* Complete Post-Save Action Suite */}
                <div className="no-print grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    aria-pressed={activeReadComplaintId === activeDraft.id}
                    onClick={() =>
                      activeReadComplaintId === activeDraft.id
                        ? stopSpeaking()
                        : void readComplaintAloud(activeDraft.id)
                    }
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] text-xs font-semibold hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] transition-colors"
                  >
                    {activeReadComplaintId === activeDraft.id ? (
                      <>
                        <Square className="w-4 h-4 text-[#DC2626] dark:text-[#FCA5A5]" aria-hidden="true" />
                        <span>Stop Reading</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                        <span>Read Aloud</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    aria-expanded={isEditingManual}
                    onClick={() => setIsEditingManual((v) => !v)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#141518] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] transition-colors"
                  >
                    <Edit3 className="w-4 h-4" aria-hidden="true" />
                    <span>{isEditingManual ? 'Cancel Edit' : 'Edit'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadTxt(activeDraft)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#141518] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] transition-colors"
                  >
                    <Download className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                    <span>.TXT</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadJson(activeDraft)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#141518] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] transition-colors"
                  >
                    <Download className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                    <span>.JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#141518] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] transition-colors"
                  >
                    <Printer className="w-4 h-4 text-[#4B5563] dark:text-[#9CA3AF]" aria-hidden="true" />
                    <span>Print / PDF</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopy(activeDraft.complaintContent)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#141518] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] transition-colors"
                  >
                    <Copy className="w-4 h-4" aria-hidden="true" />
                    <span>Copy</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleShare(activeDraft.title, activeDraft.complaintContent)
                    }
                    className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#141518] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] transition-colors"
                  >
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                    <span>Share</span>
                  </button>
                </div>
              </div>

              {isEditingManual ? (
                <div className="space-y-3">
                  <label htmlFor="manual-complaint-editor" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF]">
                    Edit formal complaint content
                  </label>
                  <textarea
                    id="manual-complaint-editor"
                    rows={16}
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    className="w-full rounded-xl border border-[#2563EB] dark:border-[#60A5FA] bg-[#F4F5F7] dark:bg-[#141518] p-3.5 sm:p-4 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] leading-relaxed font-mono-tabular focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={isSavingManual}
                      aria-busy={isSavingManual}
                      onClick={async () => {
                        setIsSavingManual(true);
                        const ok = await updateComplaintContent(activeDraft.id, manualText);
                        setIsSavingManual(false);
                        if (ok) setIsEditingManual(false);
                      }}
                      className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-60"
                    >
                      <Save className="w-4 h-4" aria-hidden="true" />
                      <span>{isSavingManual ? 'Saving to DB...' : 'Save Changes to DB'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-4 sm:p-6 whitespace-pre-wrap text-sm text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
                  {activeDraft.complaintContent}
                </div>
              )}

              <div className="no-print rounded-xl bg-[#EFF2F6]/70 dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#111827] dark:text-[#F3F4F6]">
                  <Wand2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                  <span>Ask AI to refine this draft (preserves 9-section structure &amp; facts)</span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {quickAiEdits.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={voiceState === 'processing'}
                      onClick={() => void applyAiComplaintEdit(activeDraft.id, preset)}
                      className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] text-xs font-medium text-[#111827] dark:text-[#F3F4F6] hover:border-[#2563EB] dark:hover:border-[#60A5FA] transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => void handleAiEditSubmit(e)}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    aria-label="Instruction to refine complaint draft with AI"
                    value={aiEditPrompt}
                    onChange={(e) => setAiEditPrompt(e.target.value)}
                    placeholder="Type an edit request (e.g. Add phone number +91-98... or make tone more formal)..."
                    className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] px-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
                  />
                  <button
                    type="submit"
                    disabled={voiceState === 'processing' || !aiEditPrompt.trim()}
                    aria-busy={voiceState === 'processing'}
                    className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-xs sm:text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors"
                  >
                    Apply Edit
                  </button>
                </form>
              </div>

              {/* Status Tracking, Portal Action & Portal Reference Tracking */}
              <div className="no-print pt-4 border-t border-[#E1E4EB] dark:border-[#2E313A] space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="draft-status-select"
                      className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1"
                    >
                      Track Submission Status
                    </label>
                    <select
                      id="draft-status-select"
                      value={activeDraft.draftStatus}
                      onChange={(e) =>
                        void updateComplaintStatus(
                          activeDraft.id,
                          e.target.value as ComplaintDraftStatus,
                          portalRefInput
                        )
                      }
                      className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
                    >
                      <option value="draft">Draft Saved — Not Submitted</option>
                      <option value="reviewed">Reviewed — Ready to Confirm</option>
                      <option value="confirmed_ready">Confirmed Ready for Official Portal</option>
                      <option value="submitted_manual">Submitted Manually on Official Portal</option>
                      <option value="follow_up">Follow-Up Needed</option>
                      {preferences.mode === 'demo' && (
                        <option value="simulated_submitted">Demo Mode — Simulated Submission</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="portal-ref-input"
                      className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1"
                    >
                      Official Portal Acknowledgement ID (enter only after you submit)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="portal-ref-input"
                        type="text"
                        value={portalRefInput}
                        onChange={(e) => setPortalRefInput(e.target.value)}
                        placeholder="e.g. Official portal acknowledgement #"
                        className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3 text-base sm:text-sm font-mono-tabular text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void updateComplaintStatus(
                            activeDraft.id,
                            activeDraft.draftStatus,
                            portalRefInput
                          )
                        }
                        className="min-h-[44px] px-3.5 rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] text-xs font-semibold hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] shrink-0 transition-colors"
                      >
                        Save Ref
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3">
                  {preferences.mode === 'demo' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingLivePortalOpen(true);
                          setMode('live');
                        }}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors"
                      >
                        <Globe className="w-4 h-4" aria-hidden="true" />
                        <span>File for Real on Official Portal (Switch to Live)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void confirmComplaintDraft(activeDraft.id, 'simulate_submit')}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl border border-[#B45309] dark:border-[#F59E0B]/50 bg-[#FFFBEB] dark:bg-[#261F12] text-[#92400E] dark:text-[#FDE68A] text-sm font-semibold hover:bg-[#FEF3C7] dark:hover:bg-[#342A17] transition-colors"
                      >
                        <Send className="w-4 h-4" aria-hidden="true" />
                        <span>Preview Demo Simulation</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setPortalModalOpen(true)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors"
                      >
                        <Globe className="w-4 h-4" aria-hidden="true" />
                        <span>Submit on Official Portal</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void confirmComplaintDraft(activeDraft.id, 'confirm')}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl border border-[#2563EB] dark:border-[#60A5FA]/50 bg-white dark:bg-[#141518] text-[#2563EB] dark:text-[#60A5FA] text-sm font-semibold hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>Confirm &amp; Save Ready Draft</span>
                      </button>

                      {activeDraft.draftStatus !== 'submitted_manual' && (
                        <button
                          type="button"
                          onClick={() =>
                            void confirmComplaintDraft(activeDraft.id, 'submitted_manual', {
                              portalReferenceNumber: portalRefInput.trim() || undefined,
                            })
                          }
                          className="w-full sm:w-auto min-h-[44px] px-3 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                        >
                          Mark as Submitted Manually
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* Follow-Up Reminder Log */}
                <div className="pt-4 border-t border-[#E1E4EB]/70 dark:border-[#2E313A] space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#111827] dark:text-[#F3F4F6]">
                    <CalendarClock className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                    <span>Follow-Up Reminders for {activeDraft.portalName}</span>
                  </div>

                  <form onSubmit={handleAddFollowUp} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="date"
                      aria-label="Follow-up reminder date"
                      value={reminderDate}
                      onChange={(e) => setReminderDate(e.target.value)}
                      className="min-h-[42px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3 text-sm font-mono-tabular text-[#111827] dark:text-[#F3F4F6]"
                    />
                    <input
                      type="text"
                      aria-label="Follow-up note"
                      value={reminderNotes}
                      onChange={(e) => setReminderNotes(e.target.value)}
                      placeholder="Reminder note (e.g. Check Cyber Crime portal status after 7 days)..."
                      className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] text-xs font-semibold hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] shrink-0 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add Reminder</span>
                    </button>
                  </form>

                  {activeDraftFollowUps.length > 0 && (
                    <div className="space-y-1.5">
                      {activeDraftFollowUps.map((fu) => (
                        <div
                          key={fu.id}
                          className="flex items-center justify-between gap-3 rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] px-3 py-2 text-xs"
                        >
                          <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={fu.status === 'completed'}
                              onChange={() =>
                                setFollowUps((prev) =>
                                  prev.map((item) =>
                                    item.id === fu.id
                                      ? {
                                          ...item,
                                          status: item.status === 'completed' ? 'pending' : 'completed',
                                        }
                                      : item
                                  )
                                )
                              }
                              className="w-4 h-4 accent-[#2563EB] shrink-0"
                            />
                            <span
                              className={`truncate ${
                                fu.status === 'completed'
                                  ? 'line-through text-[#4B5563] dark:text-[#9CA3AF]'
                                  : 'text-[#111827] dark:text-[#F3F4F6]'
                              }`}
                            >
                              <strong className="font-mono-tabular">{fu.reminderDate}</strong> ·{' '}
                              {fu.notes}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setFollowUps((prev) => prev.filter((item) => item.id !== fu.id))
                            }
                            aria-label="Remove follow-up reminder"
                            className="p-1.5 rounded-lg text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      <PortalSubmissionModal
        draft={activeDraft}
        isOpen={portalModalOpen}
        onClose={() => setPortalModalOpen(false)}
      />
    </div>
  );
};
