import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Info,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import { ContactShieldMessageStatus } from '../types/recovery.ts';

function statusBadgeStyle(status: ContactShieldMessageStatus, via: string): {
  label: string;
  classes: string;
} {
  switch (status) {
    case 'sending':
      return {
        label: 'Sending',
        classes:
          'bg-[#FFFBEB] dark:bg-[#261F12] text-[#B45309] dark:text-[#FBBF24] border-[#F59E0B]/40',
      };
    case 'accepted':
      return {
        label: 'Accepted (Awaiting Webhook)',
        classes:
          'bg-[#EFF4FF] dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] border-[#2563EB]/30 dark:border-[#60A5FA]/35',
      };
    case 'sent':
      return {
        label: 'Sent',
        classes:
          'bg-[#EFF4FF] dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] border-[#2563EB]/40 dark:border-[#60A5FA]/40',
      };
    case 'delivered':
      return {
        label: 'Delivered',
        classes:
          'bg-[#DCFCE7] dark:bg-[#14261C] text-[#166534] dark:text-[#86EFAC] border-[#16A34A]/40',
      };
    case 'read':
      return {
        label: 'Read',
        classes:
          'bg-[#DCFCE7] dark:bg-[#14261C] text-[#166534] dark:text-[#86EFAC] border-[#16A34A]/40',
      };
    case 'failed':
      return {
        label: 'Failed',
        classes:
          'bg-[#FEF2F2] dark:bg-[#281517] text-[#DC2626] dark:text-[#FCA5A5] border-[#DC2626]/35 dark:border-[#EF4444]/40',
      };
    case 'not_sent_fallback':
      return {
        label: via === 'demo_simulation' ? 'Demo Preview' : 'Manual Only (Not Sent)',
        classes:
          'bg-[#F4F5F7] dark:bg-[#141518] text-[#4B5563] dark:text-[#9CA3AF] border-[#E1E4EB] dark:border-[#2E313A]',
      };
    default:
      return {
        label: 'Pending',
        classes:
          'bg-[#FFFBEB] dark:bg-[#261F12] text-[#B45309] dark:text-[#FBBF24] border-[#F59E0B]/40',
      };
  }
}

export const ContactShieldPage: React.FC = () => {
  const {
    preferences,
    contactShield,
    whatsappApiConfigured,
    whatsappStatus,
    refreshWhatsappStatus,
    refreshContactShieldMessages,
    updateContactShield,
    regenerateContactShieldMessage,
    toggleRecipient,
    toggleRecipientOptIn,
    addCustomRecipient,
    removeRecipient,
    confirmContactShieldSend,
    speakText,
    showToast,
    voiceState,
  } = useRecovery();

  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [recipientFormError, setRecipientFormError] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [consentChecked, setConsentChecked] = useState(contactShield.consentConfirmed);
  const [sending, setSending] = useState(false);
  const [checkingConfig, setCheckingConfig] = useState(false);
  const [pollingStatus, setPollingStatus] = useState(false);
  const [useTemplate, setUseTemplate] = useState(Boolean(contactShield.useTemplate));
  const [sendAttemptKey, setSendAttemptKey] = useState(
    () => contactShield.idempotencyKey || `cs-req-${Date.now()}`
  );

  useEffect(() => {
    setConsentChecked(contactShield.consentConfirmed);
  }, [contactShield.id, contactShield.consentConfirmed, preferences.mode]);

  const selectedRecipients = useMemo(
    () => contactShield.recipients.filter((r) => r.selected),
    [contactShield.recipients]
  );
  const selectedCount = selectedRecipients.length;
  const hasUnoptedSelected = selectedRecipients.some((r) => r.optInConfirmed === false);

  const selectionSignature = useMemo(
    () =>
      `${contactShield.messageContent}::${selectedRecipients
        .map((r) => r.id)
        .sort()
        .join(',')}::${useTemplate ? 'tpl' : 'txt'}`,
    [contactShield.messageContent, selectedRecipients, useTemplate]
  );

  useEffect(() => {
    setSendAttemptKey(`cs-req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  }, [selectionSignature]);

  const hasAwaitingWebhook = useMemo(
    () =>
      Boolean(
        contactShield.deliveryLogs?.some(
          (l) =>
            l.via === 'whatsapp_cloud_api' &&
            (l.status === 'accepted' || l.status === 'sent')
        )
      ),
    [contactShield.deliveryLogs]
  );

  useEffect(() => {
    if (!hasAwaitingWebhook || preferences.mode === 'demo') return;
    let ticks = 0;
    const intervalId = window.setInterval(() => {
      ticks += 1;
      void refreshContactShieldMessages();
      if (ticks >= 12) {
        window.clearInterval(intervalId);
      }
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [hasAwaitingWebhook, preferences.mode, refreshContactShieldMessages]);

  const failedWhatsappRecipients = useMemo(() => {
    const logs = contactShield.deliveryLogs || [];
    const acceptedOrBetter = new Set(
      logs
        .filter(
          (l) =>
            l.via === 'whatsapp_cloud_api' &&
            (l.status === 'accepted' ||
              l.status === 'sent' ||
              l.status === 'delivered' ||
              l.status === 'read')
        )
        .map((l) => l.recipientId)
    );
    return logs
      .filter(
        (l) =>
          l.via === 'whatsapp_cloud_api' &&
          l.status === 'failed' &&
          !acceptedOrBetter.has(l.recipientId)
      )
      .map((l) => l.recipientId);
  }, [contactShield.deliveryLogs]);

  const handleAddRecipient = (e: React.FormEvent) => {
    e.preventDefault();
    setRecipientFormError('');
    if (!newName.trim()) {
      setRecipientFormError('Please enter a name for the trusted contact.');
      return;
    }
    const rawPhone = newPhone.trim();
    if (rawPhone) {
      const digits = rawPhone.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 15) {
        setRecipientFormError('Enter a valid 10-digit Indian or E.164 phone number (or leave blank for manual copy).');
        return;
      }
    }
    addCustomRecipient(newName, newRelation, rawPhone, true);
    setNewName('');
    setNewRelation('');
    setNewPhone('');
    showToast('Trusted recipient added.', 'success');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(contactShield.messageContent);
      showToast('Warning message copied — paste it into WhatsApp or SMS.', 'success');
    } catch {
      showToast('Please select and copy the message text.', 'warning');
    }
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Important Alert — Loan App Harassment',
          text: contactShield.messageContent,
        });
      } catch {
        // User cancelled share
      }
    } else {
      await handleCopy();
    }
  };

  const handleCheckConfig = async () => {
    setCheckingConfig(true);
    try {
      await refreshWhatsappStatus();
      showToast('Checked server WhatsApp Cloud API configuration.', 'info');
    } finally {
      setCheckingConfig(false);
    }
  };

  const handleRefreshDelivery = async () => {
    setPollingStatus(true);
    try {
      await refreshContactShieldMessages();
      showToast('Refreshed WhatsApp delivery statuses.', 'info');
    } finally {
      setPollingStatus(false);
    }
  };

  const handleSendAction = async (mode: 'whatsapp_api' | 'manual_fallback' | 'demo') => {
    if (sending) return;
    setSending(true);
    try {
      await confirmContactShieldSend(mode, {
        idempotencyKey: sendAttemptKey,
        useTemplate,
      });
    } finally {
      setSending(false);
    }
  };

  const handleRetryFailedOnly = async () => {
    if (sending || failedWhatsappRecipients.length === 0) return;
    setSending(true);
    const retryKey = `cs-retry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      await confirmContactShieldSend('whatsapp_api', {
        idempotencyKey: retryKey,
        useTemplate,
        targetRecipientIds: failedWhatsappRecipients,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-[#F3F4F6]">
            Contact Shield
          </h1>
          <p className="mt-1 text-sm text-[#4B5563] dark:text-[#9CA3AF]">
            Warn trusted family members, friends, or colleagues calmly before recovery agents try
            contact-shaming. Messages require explicit review &amp; consent before any delivery.
          </p>
        </div>

        <button
          type="button"
          disabled={voiceState === 'processing'}
          onClick={() => void regenerateContactShieldMessage()}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs sm:text-sm font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] whitespace-nowrap shrink-0 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${voiceState === 'processing' ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Redraft with AI</span>
        </button>
      </div>

      {/* Honest WhatsApp Business Cloud API Status Banner */}
      <div
        className={`rounded-2xl border p-4 text-xs sm:text-sm flex flex-col sm:flex-row sm:items-start justify-between gap-3 transition-colors ${
          whatsappApiConfigured
            ? 'bg-[#EFF2F6] dark:bg-[#22242A] border-[#2563EB]/30 dark:border-[#2E313A] text-[#111827] dark:text-[#F3F4F6]'
            : 'bg-[#FFFBEB] dark:bg-[#261F12] border-[#F59E0B]/40 text-[#78350F] dark:text-[#FDE68A]'
        }`}
      >
        <div className="flex items-start gap-3">
          {whatsappApiConfigured ? (
            <CheckCircle2 className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-[#B45309] dark:text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <div className="space-y-1">
            {whatsappApiConfigured ? (
              <>
                <div>
                  <strong>WhatsApp Business Platform Cloud API Ready</strong> (Graph{' '}
                  <code>{whatsappStatus.apiVersion}</code>): Server-side delivery is enabled for
                  selected, opted-in recipients after explicit confirmation.
                </div>
                <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                  {whatsappStatus.templateConfigured
                    ? `Approved template available: ${whatsappStatus.templateName} (${whatsappStatus.templateLang}). `
                    : 'No approved template configured (24-hour active window freeform text only). '}
                  {whatsappStatus.webhookSignatureConfigured
                    ? 'Signed delivery webhook active.'
                    : 'Set WHATSAPP_APP_SECRET & webhook URL to receive live delivery confirmations.'}
                </div>
              </>
            ) : (
              <>
                <div>
                  <strong>WhatsApp Cloud API Not Configured:</strong> Direct WhatsApp API sending is
                  unavailable until server-side <code>WHATSAPP_ACCESS_TOKEN</code> and{' '}
                  <code>WHATSAPP_PHONE_NUMBER_ID</code> are configured in environment secrets.
                </div>
                <div className="text-xs">
                  Use <strong>Copy Message</strong> or <strong>Share via WhatsApp / SMS</strong>{' '}
                  below. Messages are never marked Sent or Delivered without an API response and
                  webhook confirmation.
                </div>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleCheckConfig()}
          disabled={checkingConfig}
          aria-busy={checkingConfig}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#F4F5F7] dark:hover:bg-[#292C34] shrink-0 self-start transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checkingConfig ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Check Config</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Message Preview & Fallback Actions */}
        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-4 transition-colors">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6]">
              Exact Warning Message Preview
            </h2>
            <button
              type="button"
              onClick={() => void speakText(contactShield.messageContent)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[#EFF2F6] dark:bg-[#22242A] text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Listen</span>
            </button>
          </div>

          <textarea
            rows={6}
            value={contactShield.messageContent}
            onChange={(e) =>
              updateContactShield({ messageContent: e.target.value, deliveryStatus: 'preview' })
            }
            aria-label="Edit warning message for trusted contacts"
            className="w-full rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] p-3.5 sm:p-4 text-base text-[#111827] dark:text-[#F3F4F6] leading-relaxed focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
          />

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] transition-colors"
            >
              <Copy className="w-4 h-4" aria-hidden="true" />
              <span>Copy Message</span>
            </button>

            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#141518] text-[#111827] dark:text-[#F3F4F6] text-sm font-semibold hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] transition-colors"
            >
              <Share2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <span>Share via WhatsApp / SMS</span>
            </button>
          </div>

          <div className="rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] p-3.5 flex items-start gap-2.5 text-xs text-[#111827] dark:text-[#F3F4F6]">
            <ShieldCheck className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Consent-First Design:</strong> Recovery Shield never reads your device address
              book automatically and never auto-blasts contacts. Only manually selected, opted-in
              recipients receive the exact message above.
            </span>
          </div>

          <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-3.5 flex items-start gap-2.5 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
            <Info className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>WhatsApp Business Policy &amp; 24-Hour Rule:</strong> Freeform text alerts
              require an active 24-hour conversation window with your recipient. Outside that window,
              Meta requires a pre-approved template (<code>WHATSAPP_TEMPLATE_NAME</code>).
            </span>
          </div>
        </section>

        {/* Right: Recipient Selection, Explicit Confirmation & Real/Fallback Delivery Tracking */}
        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-5 transition-colors">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                <span>Trusted Recipients</span>
              </h2>
              <span className="text-xs text-[#4B5563] dark:text-[#9CA3AF] font-mono-tabular">
                {selectedCount} selected
              </span>
            </div>
            <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF] mt-1">
              {preferences.mode === 'demo'
                ? 'Demo Mode uses synthetic contacts for preview.'
                : 'Add 10-digit Indian or E.164 phone numbers and confirm each contact opted in.'}
            </p>
          </div>

          {contactShield.recipients.length > 0 ? (
            <div className="space-y-2">
              {contactShield.recipients.map((rec) => {
                const isOptedIn = rec.optInConfirmed !== false;
                const isConfirmingRemove = confirmRemoveId === rec.id;

                return (
                  <div
                    key={rec.id}
                    className={`p-3.5 rounded-xl border transition-colors space-y-2 ${
                      rec.selected
                        ? 'bg-[#EFF2F6]/80 dark:bg-[#22242A] border-[#2563EB]/40 dark:border-[#60A5FA]/40'
                        : 'bg-[#F4F5F7] dark:bg-[#141518] border-[#E1E4EB] dark:border-[#2E313A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rec.selected}
                          onChange={() => toggleRecipient(rec.id)}
                          className="w-5 h-5 accent-[#2563EB] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6] truncate">
                            {rec.name}
                          </div>
                          <div className="text-xs text-[#4B5563] dark:text-[#9CA3AF] font-mono-tabular">
                            {rec.relation} · {rec.phoneMasked}
                          </div>
                        </div>
                      </label>

                      {isConfirmingRemove ? (
                        <div className="inline-flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              removeRecipient(rec.id);
                              setConfirmRemoveId(null);
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold"
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(null)}
                            className="min-h-[34px] px-2 rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] text-xs text-[#4B5563] dark:text-[#9CA3AF]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(rec.id)}
                          aria-label={`Remove ${rec.name}`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#281517] shrink-0 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {!rec.isSynthetic && (
                      <div className="pl-8 flex items-center justify-between gap-2 text-xs sm:text-[11px]">
                        <label className="inline-flex items-center gap-2 min-h-[36px] text-[#4B5563] dark:text-[#9CA3AF] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isOptedIn}
                            onChange={() => toggleRecipientOptIn(rec.id)}
                            className="w-4 h-4 accent-[#2563EB]"
                          />
                          <span>
                            {isOptedIn ? 'Recipient opt-in confirmed' : 'Opt-in required to send'}
                          </span>
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-4 text-xs text-[#4B5563] dark:text-[#9CA3AF]">
              No recipients listed yet. Add a trusted contact below or use “Copy Message” /
              “Share” directly.
            </div>
          )}

          <form onSubmit={handleAddRecipient} className="space-y-2.5 pt-2 border-t border-[#E1E4EB] dark:border-[#2E313A]">
            <div className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]">
              Add Trusted Contact
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                aria-label="Trusted contact name"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (recipientFormError) setRecipientFormError('');
                }}
                placeholder="Name"
                className="min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
              <input
                type="text"
                aria-label="Relationship to trusted contact"
                value={newRelation}
                onChange={(e) => setNewRelation(e.target.value)}
                placeholder="Relation (e.g. Sister)"
                className="min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="tel"
                aria-label="Trusted contact phone number"
                value={newPhone}
                onChange={(e) => {
                  setNewPhone(e.target.value);
                  if (recipientFormError) setRecipientFormError('');
                }}
                placeholder="+91 98xxxxxxxx"
                className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3 text-base sm:text-sm font-mono-tabular text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 min-h-[44px] px-4 rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] text-[#2563EB] dark:text-[#60A5FA] text-xs font-semibold hover:bg-[#E5E9F0] dark:hover:bg-[#292C34] shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>
            {recipientFormError && (
              <p role="alert" className="text-xs text-[#DC2626] dark:text-[#FCA5A5] font-medium">
                {recipientFormError}
              </p>
            )}
          </form>

          <div className="pt-3 border-t border-[#E1E4EB] dark:border-[#2E313A] space-y-3">
            {/* Approved template option when configured */}
            {preferences.mode !== 'demo' && whatsappStatus.templateConfigured && (
              <label className="flex items-start gap-2.5 rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-3 text-xs text-[#111827] dark:text-[#F3F4F6] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useTemplate}
                  onChange={(e) => setUseTemplate(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#2563EB]"
                />
                <span>
                  Use approved WhatsApp template (<code>{whatsappStatus.templateName}</code>) for
                  recipients outside the 24-hour message window.
                </span>
              </label>
            )}

            {/* Pre-Send Confirmation Summary */}
            {selectedCount > 0 && preferences.mode !== 'demo' && (
              <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-3 text-xs space-y-1.5">
                <div className="font-semibold text-[#111827] dark:text-[#F3F4F6]">
                  Pre-Send Review ({selectedCount} recipient{selectedCount > 1 ? 's' : ''})
                </div>
                <div className="text-[#4B5563] dark:text-[#9CA3AF]">
                  Sending only to:{' '}
                  <span className="font-medium text-[#111827] dark:text-[#F3F4F6]">
                    {selectedRecipients.map((r) => `${r.name} (${r.phoneMasked})`).join(', ')}
                  </span>
                </div>
                <div className="text-[#4B5563] dark:text-[#9CA3AF] line-clamp-2 italic">
                  “{contactShield.messageContent.trim()}”
                </div>
                {hasUnoptedSelected && (
                  <div className="text-[#DC2626] dark:text-[#FCA5A5] font-medium">
                    Confirm opt-in on every selected recipient above before sending via API.
                  </div>
                )}
              </div>
            )}

            <label className="flex items-start gap-2.5 py-1 text-xs text-[#111827] dark:text-[#F3F4F6] cursor-pointer">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="w-5 h-5 mt-0.5 accent-[#2563EB] shrink-0"
              />
              <span>
                I have reviewed the exact recipients and message preview above, confirm recipient
                opt-in, and explicitly consent to send/prepare it now.
              </span>
            </label>

            {preferences.mode === 'demo' ? (
              <button
                type="button"
                disabled={!consentChecked || sending}
                onClick={() => void handleSendAction('demo')}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl border border-[#B45309] dark:border-[#F59E0B]/50 bg-[#FFFBEB] dark:bg-[#261F12] text-[#92400E] dark:text-[#FDE68A] text-sm font-semibold hover:bg-[#FEF3C7] dark:hover:bg-[#342A17] disabled:opacity-45 transition-colors"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>Confirm &amp; Simulate Send (Demo Preview)</span>
              </button>
            ) : whatsappApiConfigured ? (
              <button
                type="button"
                disabled={!consentChecked || selectedCount === 0 || hasUnoptedSelected || sending}
                aria-busy={sending}
                onClick={() => void handleSendAction('whatsapp_api')}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-45 transition-colors"
              >
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
                <span>
                  {sending
                    ? 'Sending via WhatsApp Cloud API...'
                    : `Send via WhatsApp (${selectedCount})`}
                </span>
              </button>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#E5E9F0] dark:bg-[#22242A] text-[#4B5563] dark:text-[#9CA3AF] text-sm font-semibold cursor-not-allowed"
                >
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  <span>Send via WhatsApp (API Unavailable)</span>
                </button>
                <button
                  type="button"
                  disabled={!consentChecked || sending}
                  onClick={() => void handleSendAction('manual_fallback')}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] text-[#111827] dark:text-[#F3F4F6] text-xs font-semibold hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] disabled:opacity-45 transition-colors"
                >
                  <Send className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                  <span>Record Manual Share Only (Not Sent via API)</span>
                </button>
              </div>
            )}

            {/* Delivery Status Tracking Table */}
            {contactShield.deliveryLogs && contactShield.deliveryLogs.length > 0 && (
              <div
                aria-live="polite"
                aria-label="WhatsApp delivery tracking"
                className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-3.5 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-1.5">
                    {contactShield.deliveryStatus === 'sending' ? (
                      <Clock className="w-3.5 h-3.5 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
                    ) : contactShield.deliveryStatus === 'failed' ? (
                      <XCircle className="w-3.5 h-3.5 text-[#DC2626] dark:text-[#FCA5A5]" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                    )}
                    <span>
                      Delivery Tracking ({contactShield.deliveryStatus.replace('_', ' ').toUpperCase()})
                    </span>
                  </div>

                  {preferences.mode !== 'demo' && whatsappApiConfigured && (
                    <button
                      type="button"
                      onClick={() => void handleRefreshDelivery()}
                      disabled={pollingStatus}
                      aria-busy={pollingStatus}
                      className="inline-flex items-center gap-1 min-h-[36px] px-2 text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${pollingStatus ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Refresh Status</span>
                    </button>
                  )}
                </div>

                {contactShield.deliveryLogs.map((log) => {
                  const badge = statusBadgeStyle(log.status, log.via);
                  return (
                    <div
                      key={log.id}
                      className="flex flex-col gap-1 pt-2 border-t border-[#E1E4EB]/60 dark:border-[#2E313A]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#111827] dark:text-[#F3F4F6]">
                            {log.recipientName} ({log.phoneNumber})
                          </div>
                          {log.messageId && (
                            <div className="text-[11px] font-mono-tabular text-[#4B5563] dark:text-[#9CA3AF] break-all">
                              Message ID: {log.messageId}
                            </div>
                          )}
                          {log.templateUsed && (
                            <div className="text-[11px] text-[#4B5563] dark:text-[#9CA3AF]">
                              Template: <code>{log.templateUsed}</code>
                            </div>
                          )}
                        </div>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border font-semibold text-[10px] uppercase shrink-0 ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                      </div>

                      {log.error && (
                        <div className="text-[11px] text-[#DC2626] dark:text-[#FCA5A5]">
                          {log.error}
                          {log.errorCode === 'TEMPLATE_REQUIRED' && (
                            <span className="block text-[#78350F] dark:text-[#FDE68A] mt-0.5">
                              Configure an approved template in <code>WHATSAPP_TEMPLATE_NAME</code>{' '}
                              to reach recipients outside the 24h window.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {failedWhatsappRecipients.length > 0 && whatsappApiConfigured && (
                  <button
                    type="button"
                    disabled={sending || !consentChecked}
                    onClick={() => void handleRetryFailedOnly()}
                    className="w-full mt-2 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-[#DC2626]/40 dark:border-[#EF4444]/40 bg-white dark:bg-[#18191D] text-[#DC2626] dark:text-[#FCA5A5] text-xs font-semibold hover:bg-[#FEF2F2] dark:hover:bg-[#281517] disabled:opacity-45"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      Retry Failed Only ({failedWhatsappRecipients.length}) — Skips Already Accepted
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
