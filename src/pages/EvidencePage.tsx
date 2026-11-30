import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Mic,
  Pencil,
  Phone,
  PhoneIncoming,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { CaseProgressTracker } from '../components/CaseProgressTracker.tsx';

type EvidenceFilter = 'all' | 'high' | 'audio' | 'calls';

export const EvidencePage: React.FC = () => {
  const {
    activeCase,
    evidenceList,
    progress,
    updateCaseDetails,
    updateEvidenceItem,
    deleteEvidenceItem,
    generateAllComplaints,
    showToast,
  } = useRecovery();

  const navigate = useNavigate();
  const [showOriginalIds, setShowOriginalIds] = useState<Record<string, boolean>>({});
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editDraftText, setEditDraftText] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [savingIncident, setSavingIncident] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<EvidenceFilter>('all');
  const [generating, setGenerating] = useState(false);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      await generateAllComplaints({ autoNavigate: true });
      navigate('/complaints');
    } finally {
      setGenerating(false);
    }
  };

  const downloadAudio = (dataUrl: string, title: string, mime?: string) => {
    const ext = mime?.includes('mp4')
      ? 'm4a'
      : mime?.includes('mpeg') || mime?.includes('mp3')
      ? 'mp3'
      : mime?.includes('wav')
      ? 'wav'
      : 'webm';
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(title || 'evidence-audio').replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`;
    a.click();
  };

  const handleExportSummaryTxt = () => {
    if (evidenceList.length === 0) return;
    const lines: string[] = [
      'RECOVERY SHIELD — EVIDENCE TIMELINE EXPORT',
      `Exported: ${new Date().toLocaleString('en-IN')}`,
      `Loan App Name: ${activeCase.loanAppName || '[Not specified]'}`,
      `Complainant: ${activeCase.complainantName || '[Not specified]'}`,
      `Contact: ${activeCase.complainantContact || '[Not specified]'}`,
      `City / State: ${activeCase.complainantLocation || '[Not specified]'}`,
      `Overall Reported Risk Level: ${activeCase.threatLevel.toUpperCase()}`,
      `Assessment Note: ${activeCase.threatExplanation}`,
      '',
      '------------------------------------------------------------',
      `DOCUMENTED INCIDENTS (${evidenceList.length})`,
      '------------------------------------------------------------',
      '',
    ];

    evidenceList.forEach((ev, index) => {
      lines.push(
        `[${index + 1}] ${ev.incidentId || ev.id} | ${ev.incidentDate} ${ev.incidentTime} | Threat: ${ev.threatLevel.toUpperCase()}`,
        `Type: ${ev.evidenceType} | Categories: ${ev.incidentCategories.join(', ')}`,
        `Transcript: "${ev.editedTranscript}"`,
        `Summary: ${ev.incidentSummary}`
      );
      if (ev.sourcePhoneNumbers.length > 0) {
        lines.push(`Reported Caller(s): ${ev.sourcePhoneNumbers.join(', ')}`);
      }
      lines.push('');
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Evidence_Timeline_${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported full evidence summary as .TXT file.', 'success');
  };

  const handleExportBundleJson = () => {
    if (evidenceList.length === 0) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      case: activeCase,
      evidenceCount: evidenceList.length,
      evidence: evidenceList.map(({ audioDataUrl, ...rest }) => ({
        ...rest,
        hasAudioAttached: Boolean(audioDataUrl),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Evidence_Bundle_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported structured evidence bundle as .JSON file.', 'success');
  };

  const filterCounts = useMemo(
    () => ({
      all: evidenceList.length,
      high: evidenceList.filter((i) => i.threatLevel === 'high').length,
      audio: evidenceList.filter((i) => Boolean(i.audioDataUrl)).length,
      calls: evidenceList.filter((i) => i.evidenceType === 'call_analysis').length,
    }),
    [evidenceList]
  );

  const filteredEvidence = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return evidenceList.filter((item) => {
      if (activeFilter === 'high' && item.threatLevel !== 'high') return false;
      if (activeFilter === 'audio' && !item.audioDataUrl) return false;
      if (activeFilter === 'calls' && item.evidenceType !== 'call_analysis') return false;
      if (!q) return true;
      const haystack = [
        item.incidentId || '',
        item.editedTranscript,
        item.originalTranscript,
        item.incidentSummary,
        item.incidentCategories.join(' '),
        item.sourcePhoneNumbers.join(' '),
        item.audioTitle || '',
        item.incidentDate,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [evidenceList, activeFilter, searchQuery]);

  const threatMeta =
    activeCase.threatLevel === 'high'
      ? {
          label: 'High',
          surface:
            'bg-[#FEF2F2] dark:bg-[#281517] border-[#DC2626]/30 dark:border-[#EF4444]/40',
          accent: 'text-[#DC2626] dark:text-[#FCA5A5]',
          icon: ShieldAlert,
        }
      : activeCase.threatLevel === 'medium'
      ? {
          label: 'Medium',
          surface:
            'bg-[#FFFBEB] dark:bg-[#261F12] border-[#F59E0B]/40 dark:border-[#F59E0B]/40',
          accent: 'text-[#B45309] dark:text-[#FBBF24]',
          icon: AlertTriangle,
        }
      : {
          label: 'Low',
          surface:
            'bg-[#EFF2F6] dark:bg-[#22242A] border-[#2563EB]/25 dark:border-[#2E313A]',
          accent: 'text-[#2563EB] dark:text-[#60A5FA]',
          icon: CheckCircle2,
        };

  const ThreatIcon = threatMeta.icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-[#F3F4F6]">
            Evidence Timeline &amp; Threat Assessment
          </h1>
          <p className="mt-1 text-sm text-[#4B5563] dark:text-[#9CA3AF]">
            Every incident, call risk analysis, and audio recording is organized chronologically with unique IDs and original transcripts preserved.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          <Link
            to="/calls"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 sm:px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs sm:text-sm font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
          >
            <PhoneIncoming className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
            <span>Analyze a Call</span>
          </Link>
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 sm:px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs sm:text-sm font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
          >
            <Mic className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
            <span>Add Voice Note</span>
          </Link>
          <button
            type="button"
            disabled={generating}
            aria-busy={generating}
            onClick={() => void handleGenerate()}
            className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
          >
            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{generating ? 'Drafting...' : 'Draft Complaints'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className={`lg:col-span-5 rounded-2xl border p-5 sm:p-6 transition-colors ${threatMeta.surface}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ThreatIcon className={`w-5 h-5 ${threatMeta.accent}`} aria-hidden="true" />
              <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6]">
                Reported Threat Assessment
              </h2>
            </div>
            <span className={`text-sm font-bold ${threatMeta.accent}`}>
              {threatMeta.label} Risk
            </span>
          </div>
          <p className="mt-3 text-sm text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
            {activeCase.threatExplanation}
          </p>
          <p className="mt-3 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
            This indicator reflects reported harassment patterns from your account to help prioritize safety steps. It is not a legally validated risk assessment or criminal finding.
          </p>
        </section>

        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-3 transition-colors">
          <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6]">
            Complainant &amp; Case Details (Saved to DB)
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
            Add only what you know. Blank fields stay as explicit placeholders in generated 9-section complaints.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="case-loan-app" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                Loan App Name
              </label>
              <input
                id="case-loan-app"
                type="text"
                value={activeCase.loanAppName}
                onChange={(e) => void updateCaseDetails({ loanAppName: e.target.value })}
                placeholder="e.g. QuickRupee Cash"
                className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
            </div>
            <div>
              <label htmlFor="case-complainant" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                Your Full Name
              </label>
              <input
                id="case-complainant"
                type="text"
                value={activeCase.complainantName}
                onChange={(e) => void updateCaseDetails({ complainantName: e.target.value })}
                placeholder="[Leave blank for placeholder]"
                className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
            </div>
            <div>
              <label htmlFor="case-contact" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                Contact Phone / Email
              </label>
              <input
                id="case-contact"
                type="text"
                value={activeCase.complainantContact || ''}
                onChange={(e) => void updateCaseDetails({ complainantContact: e.target.value })}
                placeholder="Optional (for formal complaint header)"
                className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
            </div>
            <div>
              <label htmlFor="case-location" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                City / State
              </label>
              <input
                id="case-location"
                type="text"
                value={activeCase.complainantLocation || ''}
                onChange={(e) => void updateCaseDetails({ complainantLocation: e.target.value })}
                placeholder="e.g. Kolkata, West Bengal"
                className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
            </div>
          </div>
        </section>
      </div>

      <CaseProgressTracker progress={progress} compact />

      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="text-lg font-bold text-[#111827] dark:text-[#F3F4F6]">
              Documented Incidents ({evidenceList.length})
            </h2>
            <span className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">Newest first</span>
          </div>

          {evidenceList.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportSummaryTxt}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                <span>Export .TXT Summary</span>
              </button>
              <button
                type="button"
                onClick={handleExportBundleJson}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                <span>Export .JSON Bundle</span>
              </button>
            </div>
          )}
        </div>

        {/* Search & Filter Toolbar */}
        {evidenceList.length > 0 && (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-3 transition-colors">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-[#4B5563] dark:text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Search documented incidents"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transcripts, caller numbers, categories, or IDs..."
                className="w-full min-h-[42px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] pl-10 pr-9 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/70 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F3F4F6]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="Filter incidents"
              className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EFF2F6] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A]"
            >
              {(
                [
                  { id: 'all', label: `All (${filterCounts.all})` },
                  { id: 'high', label: `High Risk (${filterCounts.high})` },
                  { id: 'audio', label: `Audio (${filterCounts.audio})` },
                  { id: 'calls', label: `Calls (${filterCounts.calls})` },
                ] as const
              ).map((tab) => {
                const active = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveFilter(tab.id)}
                    className={`no-3d min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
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
          </div>
        )}

        {evidenceList.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-8 sm:p-12 text-center space-y-3 transition-colors">
            <p className="text-base font-semibold text-[#111827] dark:text-[#F3F4F6]">
              No harassment incidents documented yet
            </p>
            <p className="text-sm text-[#4B5563] dark:text-[#9CA3AF] max-w-md mx-auto">
              Speak or type what happened on the Home screen, or analyze a call recording under Analyze a Call.
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <Link
                to="/"
                className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors"
              >
                <Mic className="w-4 h-4" aria-hidden="true" />
                <span>Record First Account</span>
              </Link>
              <Link
                to="/calls"
                className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-[#111827] dark:text-[#F3F4F6] text-sm font-semibold hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
              >
                <PhoneIncoming className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                <span>Analyze a Call</span>
              </Link>
            </div>
          </div>
        ) : filteredEvidence.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-8 text-center space-y-3 transition-colors">
            <p className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
              No incidents match your current search or filter
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveFilter('all');
              }}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] transition-colors"
            >
              <span>Clear search &amp; filters</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredEvidence.map((item) => {
              const hasEdits = item.originalTranscript.trim() !== item.editedTranscript.trim();
              const showingOriginal = Boolean(showOriginalIds[item.id]);
              const isEditingThis = editingItemId === item.id;
              const isConfirmingDelete = confirmDeleteId === item.id;

              return (
                <article
                  key={item.id}
                  className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-3.5 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular">
                      {item.incidentId && (
                        <>
                          <span className="font-bold text-[#2563EB] dark:text-[#60A5FA]">
                            {item.incidentId}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span className="font-semibold text-[#111827] dark:text-[#F3F4F6]">
                        {item.incidentDate}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.incidentTime}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.evidenceType === 'voice_account'
                          ? 'Voice account'
                          : item.evidenceType === 'audio_recording'
                          ? 'Audio recording'
                          : item.evidenceType === 'call_analysis'
                          ? 'Call analysis'
                          : 'Typed account'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.analysisSource === 'demo_simulated'
                          ? 'Demo Mode'
                          : item.analysisSource === 'manual_offline'
                          ? 'Offline draft'
                          : `AI Confidence ${Math.round(item.confidenceScore * 100)}%`}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingThis) {
                            setEditingItemId(null);
                          } else {
                            setEditingItemId(item.id);
                            setEditDraftText(item.editedTranscript);
                            setEditDate(item.incidentDate);
                            setEditTime(item.incidentTime);
                            setConfirmDeleteId(null);
                          }
                        }}
                        aria-label={`Edit incident ${item.incidentId || item.id}`}
                        className="min-h-[40px] px-2.5 inline-flex items-center gap-1 rounded-lg text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{isEditingThis ? 'Close' : 'Edit'}</span>
                      </button>

                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteEvidenceItem(item.id);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[38px] px-2.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold hover:bg-[#991B1B]"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[38px] px-2.5 rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] text-xs font-semibold text-[#4B5563] dark:text-[#9CA3AF]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`Delete evidence item ${item.incidentId || item.id}`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#281517] transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                    {item.needsConfirmation ? (
                      <span className="font-semibold text-[#B45309] dark:text-[#FBBF24]">
                        Needs confirmation · {item.incidentCategories.join(' / ')}
                      </span>
                    ) : (
                      item.incidentCategories.map((cat, idx) => (
                        <React.Fragment key={cat}>
                          {idx > 0 && <span className="text-[#4B5563] dark:text-[#9CA3AF]">·</span>}
                          <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">{cat}</span>
                        </React.Fragment>
                      ))
                    )}
                  </div>

                  {isEditingThis ? (
                    <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#2563EB]/40 dark:border-[#60A5FA]/40 p-3.5 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                            Incident Date
                          </label>
                          <input
                            type="text"
                            value={editDate}
                            onChange={(e) => setEditDate(e.target.value)}
                            className="w-full min-h-[40px] rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] px-3 text-sm font-mono-tabular text-[#111827] dark:text-[#F3F4F6]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                            Incident Time
                          </label>
                          <input
                            type="text"
                            value={editTime}
                            onChange={(e) => setEditTime(e.target.value)}
                            className="w-full min-h-[40px] rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] px-3 text-sm font-mono-tabular text-[#111827] dark:text-[#F3F4F6]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                          Edited Account (original transcript stays preserved separately)
                        </label>
                        <textarea
                          rows={3}
                          value={editDraftText}
                          onChange={(e) => setEditDraftText(e.target.value)}
                          className="w-full rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] p-3 text-sm text-[#111827] dark:text-[#F3F4F6]"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingItemId(null)}
                          className="min-h-[38px] px-3.5 rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] text-xs font-semibold text-[#4B5563] dark:text-[#9CA3AF]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingIncident || !editDraftText.trim()}
                          onClick={async () => {
                            setSavingIncident(true);
                            try {
                              await updateEvidenceItem(item.id, {
                                editedTranscript: editDraftText.trim(),
                                incidentDate: editDate.trim() || item.incidentDate,
                                incidentTime: editTime.trim() || item.incidentTime,
                              });
                              setEditingItemId(null);
                            } finally {
                              setSavingIncident(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#2563EB] dark:bg-[#2563EB] text-white text-xs font-semibold disabled:opacity-50"
                        >
                          <Save className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{savingIncident ? 'Saving...' : 'Save Incident'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm sm:text-base text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
                      “{showingOriginal ? item.originalTranscript : item.editedTranscript}”
                    </p>
                  )}

                  {/* Audio Playback, Rename, and Export */}
                  {item.audioDataUrl && (
                    <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-3.5 space-y-2 transition-colors">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        {editingTitleId === item.id ? (
                          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                            <input
                              type="text"
                              aria-label={`Audio title for incident ${item.incidentId || item.id}`}
                              value={titleDraft}
                              onChange={(e) => setTitleDraft(e.target.value)}
                              className="flex-1 min-w-[140px] min-h-[40px] sm:min-h-[34px] rounded-lg border border-[#2563EB] dark:border-[#60A5FA] bg-white dark:bg-[#18191D] px-2.5 text-base sm:text-xs text-[#111827] dark:text-[#F3F4F6]"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await updateEvidenceItem(item.id, { audioTitle: titleDraft });
                                setEditingTitleId(null);
                              }}
                              className="inline-flex items-center gap-1 px-3 min-h-[40px] sm:min-h-[34px] rounded-lg bg-[#2563EB] dark:bg-[#2563EB] text-white font-semibold"
                            >
                              <Save className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Save</span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-semibold text-[#111827] dark:text-[#F3F4F6] break-words">
                              {item.audioTitle || `Audio Recording (${item.incidentId || item.id})`}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTitleId(item.id);
                                setTitleDraft(item.audioTitle || '');
                              }}
                              className="min-h-[36px] px-1.5 text-[#2563EB] dark:text-[#60A5FA] hover:underline inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3 h-3" aria-hidden="true" />
                              <span>Rename</span>
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            downloadAudio(
                              item.audioDataUrl!,
                              item.audioTitle || item.incidentId || item.id,
                              item.audioMimeType
                            )
                          }
                          className="min-h-[36px] px-1.5 inline-flex items-center gap-1 text-[#2563EB] dark:text-[#60A5FA] font-semibold hover:underline"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Export Audio</span>
                        </button>
                      </div>
                      <audio controls src={item.audioDataUrl} className="w-full h-9" />
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#E1E4EB]/70 dark:border-[#2E313A] flex flex-wrap items-center justify-between gap-3 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                    <div className="space-y-1">
                      <div>
                        <strong className="text-[#111827] dark:text-[#F3F4F6]">Summary:</strong>{' '}
                        {item.incidentSummary}
                      </div>
                      {item.sourcePhoneNumbers.length > 0 && (
                        <div className="flex items-center gap-1.5 font-mono-tabular text-[#2563EB] dark:text-[#60A5FA]">
                          <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Reported caller(s): {item.sourcePhoneNumbers.join(', ')}</span>
                        </div>
                      )}
                    </div>

                    {hasEdits && (
                      <button
                        type="button"
                        aria-pressed={showingOriginal}
                        onClick={() =>
                          setShowOriginalIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                        }
                        className="min-h-[38px] px-1 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                      >
                        {showingOriginal ? 'Show edited version' : 'View original transcript'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
