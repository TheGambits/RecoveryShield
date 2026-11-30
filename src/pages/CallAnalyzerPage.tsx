import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Download,
  FileAudio,
  Info,
  Mic,
  PhoneIncoming,
  ShieldAlert,
  Smartphone,
  Square,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';
import {
  blobToBase64,
  createAudioContextForGesture,
  createSilenceMonitor,
  type SilenceMonitorHandle,
} from '../services/sttProvider.ts';

export const CallAnalyzerPage: React.FC = () => {
  const {
    preferences,
    isOnline,
    callAnalyses,
    analyzeCallEntry,
    deleteCallEntry,
    setConsentModalOpen,
    showToast,
  } = useRecovery();

  const [callerNumber, setCallerNumber] = useState('');
  const [callDirection, setCallDirection] = useState<'incoming' | 'outgoing' | 'missed'>('incoming');
  const [callTimestamp, setCallTimestamp] = useState(() => new Date().toISOString().slice(0, 16));
  const [loanAppClaimed, setLoanAppClaimed] = useState('');
  const [notes, setNotes] = useState('');
  const [audioTitle, setAudioTitle] = useState('');
  const [audioFileMeta, setAudioFileMeta] = useState<{
    base64: string;
    mimeType: string;
    dataUrl: string;
    name: string;
  } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const silenceMonitorRef = useRef<SilenceMonitorHandle | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 9 * 1024 * 1024) {
      showToast('Audio file exceeds 9 MB limit. Please trim or use a shorter clip.', 'warning');
      return;
    }
    try {
      const base64 = await blobToBase64(file);
      const mimeType = file.type || 'audio/mpeg';
      setAudioFileMeta({
        base64,
        mimeType,
        dataUrl: `data:${mimeType};base64,${base64}`,
        name: file.name,
      });
      if (!audioTitle) setAudioTitle(file.name.replace(/\.[^.]+$/, ''));
      showToast(`Attached audio file: ${file.name}`, 'info');
    } catch {
      showToast('Could not read audio file.', 'warning');
    }
  };

  const stopCallNoteRecording = useCallback(() => {
    setIsRecording(false);
    silenceMonitorRef.current?.stop();
    silenceMonitorRef.current = null;
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    mediaRecorderRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      silenceMonitorRef.current?.stop();
      silenceMonitorRef.current = null;
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      mediaRecorderRef.current = null;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    };
  }, []);

  const startCallNoteRecording = async () => {
    if (!preferences.recordingConsentGranted) {
      setConsentModalOpen(true);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Audio recording is unavailable in this browser. You can upload an audio file or type notes.', 'warning');
      return;
    }
    const gestureAudioCtx = createAudioContextForGesture();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        silenceMonitorRef.current?.stop();
        silenceMonitorRef.current = null;
        const mime = rec.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        if (blob.size > 400) {
          const base64 = await blobToBase64(blob);
          setAudioFileMeta({
            base64,
            mimeType: mime,
            dataUrl: `data:${mime};base64,${base64}`,
            name: `Recorded-Call-${Date.now()}.webm`,
          });
          if (!audioTitle) setAudioTitle(`Recorded Call Note ${new Date().toLocaleTimeString('en-IN')}`);
        }
      };
      mediaRecorderRef.current = rec;
      rec.start(250);
      setIsRecording(true);

      silenceMonitorRef.current?.stop();
      silenceMonitorRef.current = createSilenceMonitor({
        stream,
        audioContext: gestureAudioCtx,
        silenceAfterSpeechMs: 1500,
        initialNoSpeechMs: 5000,
        onSilenceTimeout: (hadSpeech) => {
          stopCallNoteRecording();
          if (!hadSpeech) {
            showToast('No speech detected — microphone stopped automatically.', 'info');
          } else {
            showToast('Recording stopped automatically after silence.', 'info');
          }
        },
      });
    } catch {
      if (gestureAudioCtx && gestureAudioCtx.state !== 'closed') {
        void gestureAudioCtx.close().catch(() => {});
      }
      showToast('Microphone permission denied or unavailable.', 'warning');
    }
  };

  const handleAnalyzeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showToast('Call risk analysis needs internet access. You can save a voice note on the Home screen offline.', 'warning');
      return;
    }
    if (!notes.trim() && !audioFileMeta) {
      showToast('Enter what the caller said or attach/record an audio clip.', 'warning');
      return;
    }
    setAnalyzing(true);
    try {
      const res = await analyzeCallEntry({
        callerNumber: callerNumber.trim() || 'Unknown',
        callDirection,
        callTimestamp: callTimestamp ? new Date(callTimestamp).toISOString() : new Date().toISOString(),
        loanAppClaimed: loanAppClaimed.trim(),
        transcriptOrNotes: notes.trim(),
        audioBase64: audioFileMeta?.base64,
        audioMimeType: audioFileMeta?.mimeType,
        audioTitle: audioTitle.trim() || audioFileMeta?.name,
        saveToEvidence: true,
      });
      if (res) {
        setCallerNumber('');
        setLoanAppClaimed('');
        setNotes('');
        setAudioTitle('');
        setAudioFileMeta(null);
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const exportAudioFile = (dataUrl: string, title: string, mime?: string) => {
    const ext = mime?.includes('mp4')
      ? 'm4a'
      : mime?.includes('mpeg') || mime?.includes('mp3')
      ? 'mp3'
      : mime?.includes('wav')
      ? 'wav'
      : 'webm';
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(title || 'call-evidence').replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`;
    a.click();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-[#F3F4F6]">
            Analyze a Call &amp; Audio Evidence
          </h1>
          <p className="mt-1 text-sm text-[#4B5563] dark:text-[#9CA3AF]">
            Evaluate suspicious recovery calls, transcribe uploaded call recordings with Gemini, and save timestamped risk reports into your Evidence Timeline.
          </p>
        </div>

        <Link
          to="/evidence"
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs sm:text-sm font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] shrink-0 transition-colors"
        >
          <span>View Evidence Timeline</span>
        </Link>
      </div>

      {/* Honest Web/PWA Platform Disclosure + Android Native Module Requirements */}
      <div className="rounded-2xl bg-[#EFF2F6] dark:bg-[#22242A] border border-[#E1E4EB] dark:border-[#2E313A] p-5 space-y-2.5 transition-colors">
        <div className="flex items-start gap-2.5 text-sm font-bold text-[#111827] dark:text-[#F3F4F6]">
          <Info className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
          <span>Honest Platform Capabilities (Web/PWA vs. Native Android)</span>
        </div>
        <p className="text-xs sm:text-sm text-[#111827] dark:text-[#F3F4F6] leading-relaxed">
          <strong>Web / PWA Scope:</strong> Browsers and PWAs cannot intercept live cellular or WhatsApp phone calls system-wide or silently record phone call streams. Use this <strong>Analyze a Call</strong> workflow to evaluate caller numbers, call notes, uploaded call recordings, or consent-based mic voice memos.
        </p>
        <div className="rounded-xl bg-white/80 dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-3 text-xs text-[#4B5563] dark:text-[#9CA3AF] space-y-1">
          <div className="font-semibold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
            <span>Required Native Android Integration for Live Incoming Call Screening:</span>
          </div>
          <p>
            Automatic live call screening on Android requires a native Kotlin/Java Android module implementing{' '}
            <code>CallScreeningService</code> (with <code>RoleManager.ROLE_CALL_SCREENING</code>), <code>READ_PHONE_STATE</code> /{' '}
            <code>READ_CALL_LOG</code> (subject to Google Play Restricted Permissions policy), and explicit user-consented audio handling (Android 10+ restricts third-party call audio recording via <code>VOICE_CALL</code>).
          </p>
        </div>
      </div>

      {!isOnline && (
        <div
          role="status"
          className="rounded-2xl bg-[#FFFBEB] dark:bg-[#261F12] border border-[#F59E0B]/40 p-4 flex items-start gap-3 text-xs sm:text-sm text-[#78350F] dark:text-[#FDE68A]"
        >
          <WifiOff className="w-5 h-5 text-[#B45309] dark:text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            You are currently offline. Gemini audio transcription and call risk scoring require an active internet connection. Previously analyzed calls remain visible below.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Call Analysis Form */}
        <form
          onSubmit={(e) => void handleAnalyzeSubmit(e)}
          className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 sm:p-6 space-y-4 transition-colors"
        >
          <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-2">
            <PhoneIncoming className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
            <span>Analyze Suspicious Call or Audio Recording</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="call-number" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                Caller Phone Number
              </label>
              <input
                id="call-number"
                type="text"
                value={callerNumber}
                onChange={(e) => setCallerNumber(e.target.value)}
                placeholder="e.g. +91-98000-00101"
                className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-base sm:text-sm font-mono-tabular text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
            </div>

            <div>
              <label htmlFor="call-app" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                Claimed Loan App / Caller Identity
              </label>
              <input
                id="call-app"
                type="text"
                value={loanAppClaimed}
                onChange={(e) => setLoanAppClaimed(e.target.value)}
                placeholder="e.g. FastRupee / Unknown agent"
                className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
            </div>

            <div>
              <label htmlFor="call-dir" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                Call Direction
              </label>
              <select
                id="call-dir"
                value={callDirection}
                onChange={(e) =>
                  setCallDirection(e.target.value as 'incoming' | 'outgoing' | 'missed')
                }
                className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              >
                <option value="incoming">Incoming Call</option>
                <option value="missed">Missed / Repeated Ring</option>
                <option value="outgoing">Outgoing / Callback</option>
              </select>
            </div>

            <div>
              <label htmlFor="call-time" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
                Date &amp; Time of Call
              </label>
              <input
                id="call-time"
                type="datetime-local"
                value={callTimestamp}
                onChange={(e) => setCallTimestamp(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-3 text-base sm:text-sm font-mono-tabular text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="call-notes" className="block text-xs font-medium text-[#4B5563] dark:text-[#9CA3AF] mb-1">
              What did the caller say? (Optional if uploading/recording audio below)
            </label>
            <textarea
              id="call-notes"
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Example: Caller threatened to message my contacts and demanded double repayment via personal UPI within 2 hours..."
              className="w-full rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] p-3.5 text-base sm:text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-[#4B5563]/60 dark:placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
            />
          </div>

          {/* Consent-based Audio Recording OR Audio File Upload */}
          <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-4 space-y-3 transition-colors">
            <div className="text-xs font-semibold text-[#111827] dark:text-[#F3F4F6]">
              Optional: Attach Call Audio or Record Voice Memo (Explicit Consent)
            </div>
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
              <label className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-3.5 rounded-xl border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-xs font-semibold text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34] cursor-pointer focus-within:ring-2 focus-within:ring-[#2563EB] focus-within:ring-offset-2 transition-colors">
                <Upload className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                <span>Upload Audio File</span>
                <input
                  type="file"
                  accept="audio/*"
                  aria-label="Upload call audio file"
                  onChange={(e) => void handleAudioUpload(e)}
                  className="sr-only"
                />
              </label>

              <button
                type="button"
                aria-pressed={isRecording}
                onClick={() =>
                  isRecording ? stopCallNoteRecording() : void startCallNoteRecording()
                }
                className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                  isRecording
                    ? 'bg-[#DC2626] text-white'
                    : 'border border-[#E1E4EB] dark:border-[#2E313A] bg-white dark:bg-[#18191D] text-[#111827] dark:text-[#F3F4F6] hover:bg-[#EFF2F6] dark:hover:bg-[#292C34]'
                }`}
              >
                {isRecording ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>Stop Recording</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                    <span>Record Voice Memo</span>
                  </>
                )}
              </button>
            </div>

            {isRecording && (
              <p role="status" className="text-xs font-medium text-[#DC2626] dark:text-[#FCA5A5]">
                Recording voice memo — stops automatically after 1.5s of silence.
              </p>
            )}

            {audioFileMeta && (
              <div className="rounded-xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] flex items-center gap-1.5 min-w-0 truncate">
                    <FileAudio className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{audioFileMeta.name}</span>
                  </span>
                  <button
                    type="button"
                    aria-label="Remove attached audio"
                    onClick={() => setAudioFileMeta(null)}
                    className="min-h-[36px] px-2 text-xs text-[#DC2626] dark:text-[#FCA5A5] font-medium shrink-0"
                  >
                    Remove
                  </button>
                </div>
                <input
                  type="text"
                  aria-label="Recording title for evidence"
                  value={audioTitle}
                  onChange={(e) => setAudioTitle(e.target.value)}
                  placeholder="Recording title for evidence..."
                  className="w-full min-h-[40px] sm:min-h-[36px] rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] bg-[#F4F5F7] dark:bg-[#141518] px-2.5 text-base sm:text-xs text-[#111827] dark:text-[#F3F4F6]"
                />
                <audio controls src={audioFileMeta.dataUrl} className="w-full h-9" />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={analyzing || !isOnline}
            aria-busy={analyzing}
            className="w-full min-h-[48px] px-5 rounded-xl bg-[#2563EB] dark:bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] dark:hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
          >
            {analyzing
              ? 'Analyzing with Gemini & Saving...'
              : !isOnline
              ? 'Internet Required for Call Risk AI'
              : 'Analyze Call Risk & Save to Evidence'}
          </button>
        </form>

        {/* Right: Saved Call Risk Reports */}
        <section className="lg:col-span-6 space-y-4">
          <h2 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6]">
            Saved Call Risk Analyses ({callAnalyses.length})
          </h2>

          {callAnalyses.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-8 text-center space-y-2 transition-colors">
              <PhoneIncoming className="w-8 h-8 mx-auto text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6]">
                No call analyses saved yet
              </p>
              <p className="text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                Analyze a suspicious call or upload an audio recording on the left to generate a timestamped risk report and link it to your complaints.
              </p>
            </div>
          ) : (
            callAnalyses.map((call) => {
              const riskTextClass =
                call.riskLevel === 'high'
                  ? 'text-[#DC2626] dark:text-[#FCA5A5]'
                  : call.riskLevel === 'medium'
                  ? 'text-[#B45309] dark:text-[#FBBF24]'
                  : 'text-[#2563EB] dark:text-[#60A5FA]';

              const isConfirmingDelete = confirmDeleteId === call.id;

              return (
                <article
                  key={call.id}
                  className="rounded-2xl bg-white dark:bg-[#18191D] border border-[#E1E4EB] dark:border-[#2E313A] p-5 space-y-3 transition-colors"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono-tabular text-[#4B5563] dark:text-[#9CA3AF]">
                        {call.incidentId} · {call.callDirection} ·{' '}
                        {new Date(call.callTimestamp).toLocaleString('en-IN')}
                      </div>
                      <h3 className="text-base font-bold text-[#111827] dark:text-[#F3F4F6] font-mono-tabular mt-0.5">
                        {call.callerNumber}{' '}
                        {call.loanAppClaimed ? `(${call.loanAppClaimed})` : ''}
                      </h3>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-bold uppercase font-mono-tabular ${riskTextClass}`}>
                        {call.riskLevel} Risk · {call.riskScore}/100
                      </span>

                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteCallEntry(call.id);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold hover:bg-[#991B1B]"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[36px] px-2.5 rounded-lg border border-[#E1E4EB] dark:border-[#2E313A] text-xs font-semibold text-[#4B5563] dark:text-[#9CA3AF]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(call.id)}
                          aria-label={`Delete call report for ${call.callerNumber}`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#4B5563] dark:text-[#9CA3AF] hover:text-[#DC2626] dark:hover:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#281517] transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-[#111827] dark:text-[#F3F4F6] bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] rounded-xl p-3">
                    “{call.transcriptOrNotes}”
                  </p>

                  {call.audioDataUrl && (
                    <div className="rounded-xl bg-[#F4F5F7] dark:bg-[#141518] border border-[#E1E4EB] dark:border-[#2E313A] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#111827] dark:text-[#F3F4F6]">
                          {call.audioTitle || 'Attached Call Audio'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            exportAudioFile(
                              call.audioDataUrl!,
                              call.audioTitle || call.incidentId,
                              call.audioMimeType
                            )
                          }
                          className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#60A5FA] font-semibold hover:underline"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Export Audio</span>
                        </button>
                      </div>
                      <audio controls src={call.audioDataUrl} className="w-full h-9" />
                    </div>
                  )}

                  <div className="space-y-1.5 text-xs">
                    <div className="font-semibold text-[#111827] dark:text-[#F3F4F6] flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" aria-hidden="true" />
                      <span>Observed Risk Indicators:</span>
                    </div>
                    <ul className="list-disc list-inside text-[#4B5563] dark:text-[#9CA3AF] space-y-0.5">
                      {call.reasons.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl bg-[#EFF2F6] dark:bg-[#22242A] p-3 text-xs text-[#111827] dark:text-[#F3F4F6] space-y-1">
                    <div>
                      <strong>Recommended Next Step:</strong> {call.recommendedNextStep}
                    </div>
                    <div className="text-[#4B5563] dark:text-[#9CA3AF] flex items-start gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
                      <span>{call.uncertaintyNote}</span>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </section>
      </div>
    </div>
  );
};
