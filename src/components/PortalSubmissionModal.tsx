import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Info,
  Mail,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ComplaintDraft } from '../types/recovery.ts';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import { recoveryApi } from '../services/api.ts';

interface PortalSubmissionModalProps {
  draft: ComplaintDraft | null;
  isOpen: boolean;
  onClose: () => void;
}

interface PortalStatusEntry {
  id: string;
  name: string;
  url: string;
  reachable: boolean;
  statusCode: number | null;
  latencyMs: number;
}

function getPortalInstructions(type: ComplaintDraft['complaintType']) {
  if (type === 'rbi_sachet') {
    return {
      portalTitle: 'RBI Sachet Portal (sachet.rbi.org.in)',
      secondaryPortal: {
        label: 'RBI Ombudsman CMS (if app claims RBI-registered NBFC)',
        url: 'https://cms.rbi.org.in',
      },
      helpline: '14440',
      steps: [
        'Click "Copy Complaint & Open RBI Sachet" below. The full 9-section statement is copied automatically.',
        'On sachet.rbi.org.in, select "File a Complaint" -> verify your mobile number via OTP and enter the CAPTCHA.',
        'Paste the Loan App name, caller numbers, and Factual Statement using the 1-click Copy buttons below, then upload call audio or screenshots if prompted.',
        'Submit on the RBI portal, copy the official Sachet Complaint ID, and paste it in Step 3 below.',
      ],
    };
  }
  if (type === 'cyber_crime') {
    return {
      portalTitle: 'National Cyber Crime Portal (cybercrime.gov.in)',
      secondaryPortal: null,
      helpline: '1930',
      steps: [
        'Click "Copy Complaint & Open Cyber Crime Portal" below. Your complaint is copied automatically.',
        'On cybercrime.gov.in, choose "File a Complaint" -> "Citizen Login" using your mobile number & OTP.',
        'Select "Report Cyber Crime" (or Financial Fraud / Cyber Bullying), paste the Incident Narrative & Caller Numbers below, and attach saved screenshots/audio.',
        'Submit on the NCRP portal, note your official Acknowledgement Number, and record it in Step 3 below.',
      ],
    };
  }
  return {
    portalTitle: 'Digital Police / Local Police Station',
    secondaryPortal: null,
    helpline: '112',
    steps: [
      'Click "Copy Complaint & Open Digital Police" below to access National/State Police citizen services.',
      'Select your State Police Citizen Portal -> Complaint / e-FIR / Character & Reporting section (requires mobile OTP/CAPTCHA).',
      'Alternatively, download the .TXT or Print PDF copy and submit two signed copies at your local Police Station to obtain a stamped receiving copy / DD number.',
      'Enter the DD / CSR / Portal Acknowledgement number in Step 3 below to track follow-up.',
    ],
  };
}

function extractSection(content: string, sectionNumber: number, nextSectionNumber?: number): string {
  const startRegex = new RegExp(`(?:^|\\n)${sectionNumber}\\.\\s+[^\\n]*\\n`, 'i');
  const startMatch = startRegex.exec(content);
  if (!startMatch) return '';
  const startIdx = startMatch.index + startMatch[0].length;
  if (!nextSectionNumber) return content.slice(startIdx).trim();
  const endRegex = new RegExp(`\\n${nextSectionNumber}\\.\\s+`, 'i');
  const endMatch = endRegex.exec(content.slice(startIdx));
  if (!endMatch) return content.slice(startIdx).trim();
  return content.slice(startIdx, startIdx + endMatch.index).trim();
}

export const PortalSubmissionModal: React.FC<PortalSubmissionModalProps> = ({
  draft,
  isOpen,
  onClose,
}) => {
  const {
    activeCase,
    evidenceList,
    isOnline,
    updateCaseDetails,
    updateComplaintContent,
    confirmComplaintDraft,
    showToast,
  } = useRecovery();

  const modalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(modalRef, isOpen, onClose);

  const [portalStatuses, setPortalStatuses] = useState<PortalStatusEntry[]>([]);
  const [checkingPortals, setCheckingPortals] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [ackNumber, setAckNumber] = useState('');
  const [savingAck, setSavingAck] = useState(false);
  const [applyingCaseDetails, setApplyingCaseDetails] = useState(false);

  const [nameInput, setNameInput] = useState(activeCase.complainantName || '');
  const [contactInput, setContactInput] = useState(activeCase.complainantContact || '');
  const [locationInput, setLocationInput] = useState(activeCase.complainantLocation || '');
  const [loanAppInput, setLoanAppInput] = useState(activeCase.loanAppName || '');

  useEffect(() => {
    if (isOpen && draft) {
      setAckNumber(draft.portalReferenceNumber || '');
      setNameInput(activeCase.complainantName || '');
      setContactInput(activeCase.complainantContact || '');
      setLocationInput(activeCase.complainantLocation || '');
      setLoanAppInput(activeCase.loanAppName || '');
    }
  }, [
    isOpen,
    draft?.id,
    draft?.portalReferenceNumber,
    activeCase.complainantName,
    activeCase.complainantContact,
    activeCase.complainantLocation,
    activeCase.loanAppName,
  ]);

  const checkLivePortals = async () => {
    if (!navigator.onLine) return;
    setCheckingPortals(true);
    try {
      const res = await recoveryApi.getPortalsStatus();
      setPortalStatuses(res.portals || []);
    } catch {
      // ignore transient reachability probe failure
    } finally {
      setCheckingPortals(false);
    }
  };

  useEffect(() => {
    if (isOpen && isOnline) {
      void checkLivePortals();
    }
  }, [isOpen, isOnline]);

  const extractedFields = useMemo(() => {
    if (!draft) {
      return {
        subject: '',
        oppositeParty: '',
        narrative: '',
        placeholdersCount: 0,
      };
    }
    const content = draft.complaintContent || '';
    const subject =
      extractSection(content, 3, 4) ||
      `Complaint regarding unauthorized digital lending and harassment by ${activeCase.loanAppName || 'loan app agent'}`;
    const oppositeParty =
      extractSection(content, 5, 6) ||
      `Loan App: ${activeCase.loanAppName || 'Not specified'}`;
    const statement = extractSection(content, 6, 7);
    const evidenceSec = extractSection(content, 7, 8);
    const narrative = [statement, evidenceSec ? `Supporting Evidence:\n${evidenceSec}` : '']
      .filter(Boolean)
      .join('\n\n') || content;

    const placeholders = content.match(/\[[^\]]*(?:To be filled|Complainant|Loan App|Placeholder)[^\]]*\]/gi) || [];
    return {
      subject,
      oppositeParty,
      narrative,
      placeholdersCount: placeholders.length,
    };
  }, [draft, activeCase.loanAppName]);

  if (!isOpen || !draft) return null;

  const instructions = getPortalInstructions(draft.complaintType);
  const matchingPortalStatus = portalStatuses.find((p) => p.id === draft.complaintType);

  const copyField = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      showToast(`${label} copied — paste directly into the official portal.`, 'success');
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === key ? null : prev));
      }, 2500);
    } catch {
      showToast(`Could not auto-copy ${label}. Please copy manually.`, 'warning');
    }
  };

  const handleApplyDetailsToDraft = async () => {
    setApplyingCaseDetails(true);
    try {
      await updateCaseDetails({
        complainantName: nameInput.trim(),
        complainantContact: contactInput.trim(),
        complainantLocation: locationInput.trim(),
        loanAppName: loanAppInput.trim(),
      });

      let updatedText = draft.complaintContent;
      if (nameInput.trim()) {
        updatedText = updatedText
          .replace(/\[Complainant Full Name[^\]]*\]/gi, nameInput.trim())
          .replace(/(Name:\s*)\[[^\]]+\]/gi, `$1${nameInput.trim()}`);
      }
      if (contactInput.trim()) {
        updatedText = updatedText.replace(
          /\[Phone \/ Email[^\]]*\]/gi,
          contactInput.trim()
        );
      }
      if (locationInput.trim()) {
        updatedText = updatedText.replace(
          /\[City \/ State[^\]]*\]/gi,
          locationInput.trim()
        );
      }
      if (loanAppInput.trim()) {
        updatedText = updatedText.replace(
          /\[Loan App Name[^\]]*\]/gi,
          loanAppInput.trim()
        );
      }

      if (updatedText !== draft.complaintContent) {
        await updateComplaintContent(draft.id, updatedText);
      } else {
        showToast('Complainant & case details saved.', 'success');
      }
    } finally {
      setApplyingCaseDetails(false);
    }
  };

  const handleDownloadTxt = () => {
    const blob = new Blob([draft.complaintContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.complaintNumber || draft.complaintType}_${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded formal complaint .TXT file.', 'success');
  };

  const handleRecordSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAck(true);
    try {
      const ok = await confirmComplaintDraft(draft.id, 'submitted_manual', {
        portalReferenceNumber: ackNumber.trim(),
      });
      if (ok) {
        onClose();
      }
    } finally {
      setSavingAck(false);
    }
  };

  const mailtoHref = `mailto:?subject=${encodeURIComponent(extractedFields.subject)}&body=${encodeURIComponent(
    draft.complaintContent.slice(0, 1800)
  )}`;

  return (
    <div
      ref={modalRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="portal-submit-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#111827]/70 dark:bg-black/75 backdrop-blur-xs p-0 sm:p-4 focus:outline-none"
    >
      <div className="w-full sm:max-w-3xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] shadow-2xl p-5 sm:p-7 space-y-5 animate-rs-fade-up">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E1E4EB] dark:border-[#2E313A] pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#2563EB] dark:text-[#60A5FA] font-semibold">
              <Globe className="w-4 h-4" aria-hidden="true" />
              <span>Live Official Portal Filing Assistant</span>
              {matchingPortalStatus && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      matchingPortalStatus.reachable
                        ? 'text-[#2563EB] dark:text-[#60A5FA]'
                        : 'text-[#B45309] dark:text-[#FBBF24]'
                    }
                  >
                    {matchingPortalStatus.reachable
                      ? `Portal Online (${matchingPortalStatus.latencyMs}ms)`
                      : 'Portal Slow / Unreachable from Server'}
                  </span>
                </>
              )}
            </div>
            <h2
              id="portal-submit-modal-title"
              className="font-display text-lg sm:text-xl font-bold text-[#111827] dark:text-[#F3F4F6]"
            >
              Submit to {instructions.portalTitle}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close portal submission assistant"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4B5563] dark:text-[#9CA3AF] hover:bg-[#EFF2F6] dark:hover:bg-[#22242A] shrink-0 transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Honest Gov Portal Requirement Disclosure */}
        <div className="rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-3.5 flex items-start gap-2.5 text-xs text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
          <Info className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Why Filing Completes on the Government Website:</strong> Official Indian portals (RBI Sachet, cybercrime.gov.in, Digital Police) require your live mobile OTP and CAPTCHA directly on their `.gov.in` / `.org.in` page. Use the 1-click Copy tools below to submit cleanly on the official portal and save your Acknowledgement ID here.
          </span>
        </div>

        {/* Step 1: Readiness & Missing Details Quick-Fill */}
        <section className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2">
              {extractedFields.placeholdersCount > 0 ? (
                <AlertTriangle className="w-4 h-4 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              )}
              <span>Step 1: Verify Your Filing Details</span>
            </h3>
            <span className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
              {extractedFields.placeholdersCount > 0
                ? `${extractedFields.placeholdersCount} placeholder(s) remaining`
                : 'Details ready for official form'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              aria-label="Complainant full name"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Your Full Name"
              className="min-h-[42px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] px-3 text-sm text-[#111827] dark:text-[#F3F4F6]"
            />
            <input
              type="text"
              aria-label="Complainant phone or email"
              value={contactInput}
              onChange={(e) => setContactInput(e.target.value)}
              placeholder="Phone Number / Email"
              className="min-h-[42px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] px-3 text-sm text-[#111827] dark:text-[#F3F4F6]"
            />
            <input
              type="text"
              aria-label="City and State"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              placeholder="City, State"
              className="min-h-[42px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] px-3 text-sm text-[#111827] dark:text-[#F3F4F6]"
            />
            <input
              type="text"
              aria-label="Loan app name"
              value={loanAppInput}
              onChange={(e) => setLoanAppInput(e.target.value)}
              placeholder="Accused Loan App Name"
              className="min-h-[42px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] px-3 text-sm text-[#111827] dark:text-[#F3F4F6]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#4B5563] dark:text-[#9CA3AF]">
              {evidenceList.length} evidence incident(s) linked to this filing.
            </span>
            <button
              type="button"
              disabled={applyingCaseDetails}
              onClick={() => void handleApplyDetailsToDraft()}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] text-xs font-semibold hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] disabled:opacity-50 transition-colors"
            >
              {applyingCaseDetails ? 'Updating Draft...' : 'Save & Fill Details Into Draft'}
            </button>
          </div>
        </section>

        {/* Step 2: Copy Portal Fields & Launch Official Portal */}
        <section className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#111827] dark:text-[#F3F4F6]">
              Step 2: Copy Fields &amp; Submit on Official Portal
            </h3>
            {isOnline && (
              <button
                type="button"
                disabled={checkingPortals}
                onClick={() => void checkLivePortals()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingPortals ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Check Portal Status</span>
              </button>
            )}
          </div>

          <ol className="list-decimal list-inside space-y-1.5 text-xs text-[#4B5563] dark:text-[#9CA3AF] leading-relaxed">
            {instructions.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>

          {/* 1-Click Field Copy Kit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => void copyField('subject', extractedFields.subject, 'Subject Line')}
              className="flex items-center justify-between gap-2 min-h-[44px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:border-[#2563EB] dark:hover:border-[#60A5FA] transition-colors text-left"
            >
              <span className="truncate">1. Copy Subject Line</span>
              {copiedField === 'subject' ? (
                <Check className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#4B5563] dark:text-[#9CA3AF] shrink-0" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                void copyField('party', extractedFields.oppositeParty, 'App & Caller Details')
              }
              className="flex items-center justify-between gap-2 min-h-[44px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:border-[#2563EB] dark:hover:border-[#60A5FA] transition-colors text-left"
            >
              <span className="truncate">2. Copy Loan App &amp; Numbers</span>
              {copiedField === 'party' ? (
                <Check className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#4B5563] dark:text-[#9CA3AF] shrink-0" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                void copyField(
                  'narrative',
                  extractedFields.narrative,
                  'Chronological Statement & Evidence'
                )
              }
              className="flex items-center justify-between gap-2 min-h-[44px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:border-[#2563EB] dark:hover:border-[#60A5FA] transition-colors text-left"
            >
              <span className="truncate">3. Copy Incident Narrative</span>
              {copiedField === 'narrative' ? (
                <Check className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#4B5563] dark:text-[#9CA3AF] shrink-0" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadTxt}
              className="flex items-center justify-between gap-2 min-h-[44px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:border-[#2563EB] dark:hover:border-[#60A5FA] transition-colors text-left"
            >
              <span className="truncate">4. Download .TXT Attachment</span>
              <Download className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 pt-1">
            <a
              href={draft.portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void copyField('full', draft.complaintContent, 'Full 9-section complaint')}
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors text-center"
            >
              <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Copy Full Complaint &amp; Open {draft.portalName.split('(')[0].trim()}</span>
            </a>

            <a
              href={mailtoHref}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs sm:text-sm font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
            >
              <Mail className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <span>Open in Email App</span>
            </a>
          </div>

          {instructions.secondaryPortal && (
            <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF] flex flex-wrap items-center justify-between gap-2 pt-1">
              <span>If the lender is an RBI-registered bank or NBFC:</span>
              <a
                href={instructions.secondaryPortal.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline"
              >
                <span>{instructions.secondaryPortal.label}</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          )}
        </section>

        {/* Step 3: Record Real Official Portal Acknowledgement */}
        <form
          onSubmit={(e) => void handleRecordSubmission(e)}
          className="rounded-xl bg-[#EFF2F6]/75 dark:bg-[#22242A] border border-[#2563EB]/25 dark:border-[#2E313A] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <span>Step 3: Record Official Portal Submission</span>
            </h3>
            <span className="text-[11px] font-mono-tabular text-[#4B5563] dark:text-[#9CA3AF]">
              Helpline {instructions.helpline}
            </span>
          </div>

          <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
            Once you have submitted on the official government website above, enter the Acknowledgement / Reference Number you received and confirm below to update your permanent case timeline.
          </p>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              aria-label="Official portal acknowledgement reference number"
              value={ackNumber}
              onChange={(e) => setAckNumber(e.target.value)}
              placeholder="Enter Portal Acknowledgement # (e.g. NCRP / RBI Sachet ref)"
              className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] px-3.5 text-sm font-mono-tabular text-[#111827] dark:text-[#F3F4F6]"
            />
            <button
              type="submit"
              disabled={savingAck}
              aria-busy={savingAck}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-xs sm:text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-60 shrink-0 transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>
                {savingAck ? 'Saving Record...' : 'Confirm Official Submission'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
