import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnalysisResult,
  AppMode,
  CallAnalysisRecord,
  CaseProgressSummary,
  ComplaintDraft,
  ComplaintDraftStatus,
  ContactRecipient,
  ContactShieldDraft,
  DbSaveState,
  EvidenceItem,
  GuidedWorkflowStep,
  OfflineQueuedEvidence,
  RecoveryCase,
  SupportedLanguage,
  ThemePreference,
  ThreatLevel,
  UserPreferences,
  VoiceState,
} from '../types/recovery.ts';
import {
  DEFAULT_CONTACT_SHIELD_MESSAGE,
  DEMO_CONTACT_SHIELD_DRAFT,
  DEMO_SYNTHETIC_CASE,
  DEMO_SYNTHETIC_EVIDENCE,
} from '../data/demoData.ts';
import {
  buildComplaintsFromTemplates,
  CORE_COMPLAINT_TEMPLATES_BUNDLE,
  type OfflineComplaintTemplatesBundle,
} from '../data/complaintTemplates.ts';
import { getLanguageConfig } from '../data/languages.ts';
import { clearInMemorySessionToken, recoveryApi } from '../services/api.ts';
import {
  clearOfflineCaseData,
  loadTemplatesOfflineFirst,
  loadWorkspaceFromOfflineDb,
  saveWorkspaceToOfflineDb,
} from '../services/offlineStore.ts';
import {
  CapturedAudioMeta,
  DualEngineSttController,
  SttProviderName,
} from '../services/sttProvider.ts';
import { ttsService } from '../services/ttsService.ts';
import { generateSalt, hashPin, verifyPin } from '../services/cryptoPin.ts';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

const STORAGE_KEY = 'recovery_shield_state_v2';
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 60_000;

interface PersistedData {
  preferences: UserPreferences;
  liveCase: RecoveryCase;
  liveEvidence: EvidenceItem[];
  liveComplaints: ComplaintDraft[];
  liveCallAnalyses: CallAnalysisRecord[];
  liveContactShield: ContactShieldDraft;
  offlineQueue: OfflineQueuedEvidence[];
}

function createFreshLiveCase(): RecoveryCase {
  const now = new Date().toISOString();
  return {
    id: `live-case-${Date.now()}`,
    caseTitle: 'My Safety & Evidence Case',
    loanAppName: '',
    complainantName: '',
    complainantContact: '',
    complainantLocation: '',
    caseStatus: 'collecting',
    threatLevel: 'low',
    threatExplanation: 'No incidents recorded yet. Speak or type what happened to begin.',
    isDemo: false,
    createdAt: now,
    updatedAt: now,
  };
}

function createFreshContactShield(caseId: string): ContactShieldDraft {
  return {
    id: `cs-${Date.now()}`,
    caseId,
    messageContent: DEFAULT_CONTACT_SHIELD_MESSAGE,
    recipients: [],
    consentConfirmed: false,
    deliveryStatus: 'preview',
    deliveryLogs: [],
  };
}

const DEFAULT_PREFERENCES: UserPreferences = {
  preferredLanguage: 'hinglish',
  languageSelected: false,
  textSize: 'normal',
  highContrast: false,
  recordingConsentGranted: false,
  voiceTtsEnabled: true,
  useNeuralTtsFallback: true,
  ttsVoiceUri: null,
  ttsSpeed: 0.94,
  pinHash: null,
  pinSalt: null,
  biometricEnabled: false,
  disguiseTitle: 'Daily Khata',
  mode: 'live',
  theme: 'dark',
};

function loadPersistedData(): PersistedData {
  const fallbackCase = createFreshLiveCase();
  const fallback: PersistedData = {
    preferences: DEFAULT_PREFERENCES,
    liveCase: fallbackCase,
    liveEvidence: [],
    liveComplaints: [],
    liveCallAnalyses: [],
    liveContactShield: createFreshContactShield(fallbackCase.id),
    offlineQueue: [],
  };

  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem('recovery_shield_state_v1');
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedData>;
    return {
      preferences: { ...DEFAULT_PREFERENCES, ...(parsed.preferences || {}) },
      liveCase: parsed.liveCase || fallbackCase,
      liveEvidence: Array.isArray(parsed.liveEvidence) ? parsed.liveEvidence : [],
      liveComplaints: Array.isArray(parsed.liveComplaints) ? parsed.liveComplaints : [],
      liveCallAnalyses: Array.isArray(parsed.liveCallAnalyses) ? parsed.liveCallAnalyses : [],
      liveContactShield:
        parsed.liveContactShield ||
        createFreshContactShield(parsed.liveCase?.id || fallbackCase.id),
      offlineQueue: Array.isArray(parsed.offlineQueue) ? parsed.offlineQueue : [],
    };
  } catch {
    return fallback;
  }
}

export interface PendingEvidenceConfirmation {
  originalTranscript: string;
  editedTranscript: string;
  evidenceType: 'voice_account' | 'text_account' | 'audio_recording' | 'call_analysis';
  provider?: SttProviderName;
  analysis: AnalysisResult;
  analysisSource: 'ai' | 'demo_simulated' | 'manual_offline';
  capturedAudio?: CapturedAudioMeta;
  latencyMs?: number;
}

const CRISIS_REGEX =
  /\b(suicide|kill myself|end my life|self[- ]?harm|marna chahta|marna chahti|jaan de dunga|jaan de dungi|jeena nahi|khudkushi|aatmahatya|want to die|morbo|suicide korbo|bachbo na)\b/i;

function matchFastVoiceCommand(
  utterance: string
):
  | 'write_complaint'
  | 'read_complaint'
  | 'edit_complaint'
  | 'contact_shield'
  | 'check_status'
  | 'human_help'
  | 'crisis_help'
  | null {
  const u = utterance.toLowerCase().trim();
  if (CRISIS_REGEX.test(u)) return 'crisis_help';
  if (
    /(complaint\s*likh|write\s*(my\s*)?complaint|draft\s*(my\s*)?complaint|complaint\s*banao|complaint\s*taiyar|অভিযোগ\s*লিখ)/i.test(
      u
    )
  ) {
    return 'write_complaint';
  }
  if (
    /(padh\s*kar\s*sunao|read\s*(it|my\s*complaint|complaint)\s*(aloud|back|out)?|sunao|পড়ে\s*শোনা)/i.test(
      u
    )
  ) {
    return 'read_complaint';
  }
  if (
    /(contacts?\s*ko\s*(bata|warning|message|alert)|warn\s*(my\s*)?contacts|contact\s*shield)/i.test(
      u
    )
  ) {
    return 'contact_shield';
  }
  if (
    /(complaint\s*ka\s*kya\s*hua|case\s*(ka\s*)?status|progress\s*batao|what\s*happened\s*to\s*my\s*complaint)/i.test(
      u
    )
  ) {
    return 'check_status';
  }
  if (
    /(real\s*helper|human\s*help|helpline|kisi\s*insaan\s*se|ngo\s*se\s*baat|counselor|helper\s*se\s*baat)/i.test(
      u
    )
  ) {
    return 'human_help';
  }
  if (
    /(isko\s*theek\s*karo|isko\s*thoda\s*formal|loan\s*app\s*ka\s*naam\s*add|date\s*galat\s*hai|isme\s*correction)/i.test(
      u
    )
  ) {
    return 'edit_complaint';
  }
  return null;
}

interface RecoveryContextValue {
  preferences: UserPreferences;
  isOnline: boolean;
  activeCase: RecoveryCase;
  evidenceList: EvidenceItem[];
  complaints: ComplaintDraft[];
  callAnalyses: CallAnalysisRecord[];
  contactShield: ContactShieldDraft;
  offlineQueue: OfflineQueuedEvidence[];
  offlineTemplates: OfflineComplaintTemplatesBundle;
  progress: CaseProgressSummary;
  dbSaveState: DbSaveState;
  dbError: string | null;
  whatsappApiConfigured: boolean;
  whatsappStatus: {
    whatsappApiConfigured: boolean;
    apiVersion: string;
    templateConfigured: boolean;
    templateName: string | null;
    templateLang: string;
    webhookVerifyConfigured: boolean;
    webhookSignatureConfigured: boolean;
    note: string;
  };
  workflowStep: GuidedWorkflowStep;
  setWorkflowStep: (step: GuidedWorkflowStep) => void;

  // Voice Interaction State Machine
  voiceState: VoiceState;
  isPaused: boolean;
  liveTranscript: string;
  lastSttProvider: SttProviderName | null;
  assistantMessage: string;
  voiceError: string | null;
  ttsNotice: string | null;
  pendingEvidence: PendingEvidenceConfirmation | null;
  activeReadComplaintId: string | null;

  // Safety / Modals / Navigation bridge
  consentModalOpen: boolean;
  setConsentModalOpen: (open: boolean) => void;
  crisisModeActive: boolean;
  setCrisisModeActive: (active: boolean) => void;
  disguiseActive: boolean;
  activateDisguise: () => void;
  exitDisguise: () => void;
  isLocked: boolean;
  pinFailedAttempts: number;
  pinLockedUntil: number | null;
  unlockWithPin: (pin: string) => Promise<{ ok: boolean; lockedUntil?: number; remainingAttempts?: number }>;
  toast: { message: string; tone: 'info' | 'success' | 'warning' } | null;
  showToast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
  pendingRoute: string | null;
  clearPendingRoute: () => void;

  // Actions
  resolvedTheme: 'light' | 'dark';
  setTheme: (theme: ThemePreference) => void;
  toggleTheme: () => void;
  selectLanguage: (lang: SupportedLanguage, speakGreeting?: boolean) => void;
  completeOnboarding: () => void;
  setMode: (mode: AppMode) => void;
  updatePreferences: (patch: Partial<UserPreferences>) => void;
  toggleMuteVoice: () => void;
  setPin: (newPin: string | null) => Promise<void>;
  lockAppNow: () => void;
  grantRecordingConsent: (autoStartMic?: boolean) => void;
  updateCaseDetails: (
    patch: Partial<
      Pick<
        RecoveryCase,
        'loanAppName' | 'complainantName' | 'complainantContact' | 'complainantLocation' | 'caseTitle' | 'caseStatus'
      >
    >
  ) => Promise<boolean>;
  refreshFromDatabase: () => Promise<void>;

  // Voice actions
  startListening: (options?: { preferGeminiAudio?: boolean }) => void;
  pauseListening: () => void;
  resumeListening: () => void;
  stopListening: () => void;
  cancelVoice: () => void;
  speakText: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  simulateDemoVoiceInput: (utterance: string) => Promise<void>;
  submitTextUtterance: (text: string, options?: { forceReport?: boolean }) => Promise<void>;
  confirmPendingEvidence: (
    editedTranscript: string,
    loanAppName?: string,
    audioTitle?: string
  ) => Promise<boolean>;
  discardPendingEvidence: () => void;

  // Evidence, Calls, Complaints & Contact Shield
  updateEvidenceItem: (
    id: string,
    patch: {
      audioTitle?: string;
      editedTranscript?: string;
      incidentDate?: string;
      incidentTime?: string;
    }
  ) => Promise<boolean>;
  deleteEvidenceItem: (id: string) => Promise<void>;
  analyzeCallEntry: (params: {
    callerNumber: string;
    callDirection: 'incoming' | 'outgoing' | 'missed';
    callTimestamp: string;
    loanAppClaimed?: string;
    transcriptOrNotes?: string;
    audioBase64?: string;
    audioMimeType?: string;
    audioTitle?: string;
    saveToEvidence?: boolean;
  }) => Promise<CallAnalysisRecord | null>;
  deleteCallEntry: (id: string) => Promise<void>;
  syncOfflineQueue: () => Promise<void>;
  generateAllComplaints: (options?: { autoNavigate?: boolean }) => Promise<ComplaintDraft[]>;
  updateComplaintContent: (id: string, content: string) => Promise<boolean>;
  updateComplaintStatus: (
    id: string,
    status: ComplaintDraftStatus,
    portalRef?: string
  ) => Promise<boolean>;
  deleteComplaintDraft: (id: string) => Promise<boolean>;
  applyAiComplaintEdit: (id: string, instruction: string) => Promise<void>;
  readComplaintAloud: (id: string) => Promise<void>;
  confirmComplaintDraft: (
    id: string,
    action: 'review' | 'confirm' | 'simulate_submit' | 'submitted_manual',
    options?: { portalReferenceNumber?: string }
  ) => Promise<boolean>;
  updateContactShield: (patch: Partial<ContactShieldDraft>) => void;
  regenerateContactShieldMessage: (customNote?: string) => Promise<void>;
  toggleRecipient: (recipientId: string) => void;
  toggleRecipientOptIn: (recipientId: string) => void;
  addCustomRecipient: (name: string, relation: string, phoneMasked: string, optInConfirmed?: boolean) => void;
  removeRecipient: (recipientId: string) => void;
  refreshWhatsappStatus: () => Promise<void>;
  refreshContactShieldMessages: () => Promise<void>;
  confirmContactShieldSend: (
    deliveryMode?: 'whatsapp_api' | 'manual_fallback' | 'demo',
    options?: { idempotencyKey?: string; useTemplate?: boolean; targetRecipientIds?: string[] }
  ) => Promise<{ ok: boolean; note: string }>;

  // Reset / Delete
  deleteActiveCase: () => Promise<void>;
  deleteAllAppData: () => Promise<void>;
  resetDemoCase: () => void;
}

const RecoveryContext = createContext<RecoveryContextValue | null>(null);

function computeOverallThreat(items: EvidenceItem[]): { level: ThreatLevel; explanation: string } {
  if (items.length === 0) {
    return {
      level: 'low',
      explanation: 'No incidents recorded yet. Speak or type what happened to begin.',
    };
  }
  const hasHigh = items.find(
    (e) =>
      e.threatLevel === 'high' ||
      e.incidentCategories.includes('Photo blackmail') ||
      e.incidentCategories.includes('Contact-shaming') ||
      e.incidentCategories.includes('Threat')
  );
  if (hasHigh) {
    return {
      level: 'high',
      explanation: `High: Reported harassment involves ${hasHigh.incidentCategories
        .slice(0, 2)
        .join(' & ')
        .toLowerCase()}.`,
    };
  }
  const hasMed = items.find((e) => e.threatLevel === 'medium');
  if (hasMed) {
    return {
      level: 'medium',
      explanation: `Medium: Reported harassment includes ${hasMed.incidentCategories
        .slice(0, 2)
        .join(' & ')
        .toLowerCase()}.`,
    };
  }
  return {
    level: 'low',
    explanation:
      'Low: Initial account recorded. Add any threatening messages or repeated calls if they occur.',
  };
}

export const RecoveryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initial = useMemo(() => loadPersistedData(), []);
  const isOnline = useOnlineStatus();

  const [preferences, setPreferences] = useState<UserPreferences>(initial.preferences);
  const [liveCase, setLiveCase] = useState<RecoveryCase>(initial.liveCase);
  const [liveEvidence, setLiveEvidence] = useState<EvidenceItem[]>(initial.liveEvidence);
  const [liveComplaints, setLiveComplaints] = useState<ComplaintDraft[]>(initial.liveComplaints);
  const [liveCallAnalyses, setLiveCallAnalyses] = useState<CallAnalysisRecord[]>(
    initial.liveCallAnalyses
  );
  const [liveContactShield, setLiveContactShield] = useState<ContactShieldDraft>(
    initial.liveContactShield
  );
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedEvidence[]>(initial.offlineQueue);
  const [offlineTemplates, setOfflineTemplates] = useState<OfflineComplaintTemplatesBundle>(
    CORE_COMPLAINT_TEMPLATES_BUNDLE
  );

  // Separate in-memory Demo Mode state so Demo Mode never alters real user data
  const [demoCase, setDemoCase] = useState<RecoveryCase>(DEMO_SYNTHETIC_CASE);
  const [demoEvidence, setDemoEvidence] = useState<EvidenceItem[]>(DEMO_SYNTHETIC_EVIDENCE);
  const [demoComplaints, setDemoComplaints] = useState<ComplaintDraft[]>([]);
  const [demoCallAnalyses, setDemoCallAnalyses] = useState<CallAnalysisRecord[]>([]);
  const [demoContactShield, setDemoContactShield] =
    useState<ContactShieldDraft>(DEMO_CONTACT_SHIELD_DRAFT);

  // Persistent DB & Capability State
  const [dbSaveState, setDbSaveState] = useState<DbSaveState>('idle');
  const [dbError, setDbError] = useState<string | null>(null);
  const [whatsappApiConfigured, setWhatsappApiConfigured] = useState(false);
  const [whatsappStatus, setWhatsappStatus] = useState<{
    whatsappApiConfigured: boolean;
    apiVersion: string;
    templateConfigured: boolean;
    templateName: string | null;
    templateLang: string;
    webhookVerifyConfigured: boolean;
    webhookSignatureConfigured: boolean;
    note: string;
  }>({
    whatsappApiConfigured: false,
    apiVersion: 'v22.0',
    templateConfigured: false,
    templateName: null,
    templateLang: 'en_US',
    webhookVerifyConfigured: false,
    webhookSignatureConfigured: false,
    note: 'Checking server WhatsApp Cloud API configuration...',
  });

  // Guided Workflow Step
  const [workflowStep, setWorkflowStep] = useState<GuidedWorkflowStep>(() =>
    initial.liveComplaints.length > 0
      ? 'actions'
      : initial.liveEvidence.length > 0
      ? 'generate'
      : 'capture'
  );

  // Voice Interaction State Machine
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [isPaused, setIsPaused] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [lastSttProvider, setLastSttProvider] = useState<SttProviderName | null>(null);
  const [assistantMessage, setAssistantMessage] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);
  const [pendingEvidence, setPendingEvidence] = useState<PendingEvidenceConfirmation | null>(null);
  const [activeReadComplaintId, setActiveReadComplaintId] = useState<string | null>(null);

  // Safety, Modals, PIN Lockout & Navigation
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [crisisModeActive, setCrisisModeActive] = useState(false);
  const [disguiseActive, setDisguiseActive] = useState(false);
  const [isLocked, setIsLocked] = useState<boolean>(Boolean(initial.preferences.pinHash));
  const [pinFailedAttempts, setPinFailedAttempts] = useState(0);
  const [pinLockedUntil, setPinLockedUntil] = useState<number | null>(null);
  const [pendingRoute, setPendingRoute] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    tone: 'info' | 'success' | 'warning';
  } | null>(null);

  const sttRef = useRef<DualEngineSttController | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pendingMicStartAfterConsent = useRef<boolean>(false);
  const contactShieldSendingRef = useRef<boolean>(false);

  const isDemo = preferences.mode === 'demo';
  const activeCase = isDemo ? demoCase : liveCase;
  const evidenceList = isDemo ? demoEvidence : liveEvidence;
  const complaints = isDemo ? demoComplaints : liveComplaints;
  const callAnalyses = isDemo ? demoCallAnalyses : liveCallAnalyses;
  const contactShield = isDemo ? demoContactShield : liveContactShield;

  // Keep centralized AudioController mute state strictly synchronized
  useEffect(() => {
    ttsService.setMuted(!preferences.voiceTtsEnabled || disguiseActive || isLocked);
    if (!preferences.voiceTtsEnabled || disguiseActive || isLocked) {
      setActiveReadComplaintId(null);
      setVoiceState((prev) => (prev === 'responding' ? 'idle' : prev));
    }
  }, [preferences.voiceTtsEnabled, disguiseActive, isLocked]);

  // Persist local mirror + IndexedDB + Service Worker offline cache (never contains raw PIN—only salted SHA-256 hash)
  useEffect(() => {
    const payload: PersistedData = {
      preferences,
      liveCase,
      liveEvidence,
      liveComplaints,
      liveCallAnalyses,
      liveContactShield,
      offlineQueue,
    };

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Fallback: strip large base64 audio payloads from localStorage so metadata/transcripts still save;
      // full audio recordings persist safely in IndexedDB & Service Worker cache below.
      try {
        const slimPayload: PersistedData = {
          ...payload,
          liveEvidence: liveEvidence.map((e) => ({ ...e, audioDataUrl: undefined })),
          liveCallAnalyses: liveCallAnalyses.map((c) => ({ ...c, audioDataUrl: undefined })),
        };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slimPayload));
      } catch {
        // Ignore if storage completely blocked
      }
    }

    void saveWorkspaceToOfflineDb({
      liveCase,
      liveEvidence,
      liveComplaints,
      liveCallAnalyses,
      liveContactShield,
      offlineQueue,
    });
  }, [
    preferences,
    liveCase,
    liveEvidence,
    liveComplaints,
    liveCallAnalyses,
    liveContactShield,
    offlineQueue,
  ]);

  // Re-sync snapshot to Service Worker as soon as SW registration becomes active
  useEffect(() => {
    const handleSwReady = () => {
      void saveWorkspaceToOfflineDb({
        liveCase,
        liveEvidence,
        liveComplaints,
        liveCallAnalyses,
        liveContactShield,
        offlineQueue,
      });
    };
    window.addEventListener('rs-sw-ready', handleSwReady);
    return () => window.removeEventListener('rs-sw-ready', handleSwReady);
  }, [
    liveCase,
    liveEvidence,
    liveComplaints,
    liveCallAnalyses,
    liveContactShield,
    offlineQueue,
  ]);

  // Load core complaint templates & IndexedDB evidence backup (including offline audio recordings) on mount
  useEffect(() => {
    let active = true;
    void loadTemplatesOfflineFirst().then(({ bundle }) => {
      if (active) setOfflineTemplates(bundle);
    });

    void loadWorkspaceFromOfflineDb().then((idbData) => {
      if (!active || !idbData) return;

      if (idbData.liveEvidence && idbData.liveEvidence.length > 0) {
        setLiveEvidence((prev) => {
          if (prev.length === 0) return idbData.liveEvidence!;
          const idbMap = new Map(idbData.liveEvidence!.map((item) => [item.id, item]));
          const merged = prev.map((item) => {
            const stored = idbMap.get(item.id);
            if (!stored) return item;
            return {
              ...stored,
              ...item,
              audioDataUrl: item.audioDataUrl || stored.audioDataUrl,
            };
          });
          for (const item of idbData.liveEvidence!) {
            if (!merged.some((m) => m.id === item.id)) {
              merged.push(item);
            }
          }
          return merged.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        });
      }

      if (idbData.liveComplaints && idbData.liveComplaints.length > 0) {
        setLiveComplaints((prev) => {
          if (prev.length === 0) return idbData.liveComplaints!;
          const merged = [...prev];
          for (const cmp of idbData.liveComplaints!) {
            if (!merged.some((m) => m.id === cmp.id)) {
              merged.push(cmp);
            }
          }
          return merged.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        });
      }

      if (idbData.liveCallAnalyses && idbData.liveCallAnalyses.length > 0) {
        setLiveCallAnalyses((prev) => {
          if (prev.length === 0) return idbData.liveCallAnalyses!;
          const idbMap = new Map(idbData.liveCallAnalyses!.map((item) => [item.id, item]));
          const merged = prev.map((item) => {
            const stored = idbMap.get(item.id);
            if (!stored) return item;
            return {
              ...stored,
              ...item,
              audioDataUrl: item.audioDataUrl || stored.audioDataUrl,
            };
          });
          for (const item of idbData.liveCallAnalyses!) {
            if (!merged.some((m) => m.id === item.id)) {
              merged.push(item);
            }
          }
          return merged.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        });
      }

      if (idbData.liveCase && !window.localStorage.getItem(STORAGE_KEY)) {
        setLiveCase(idbData.liveCase);
      }
      if (idbData.liveContactShield && !window.localStorage.getItem(STORAGE_KEY)) {
        setLiveContactShield(idbData.liveContactShield);
      }
      if (idbData.offlineQueue && idbData.offlineQueue.length > 0) {
        setOfflineQueue((prev) => (prev.length > 0 ? prev : idbData.offlineQueue!));
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const refreshWhatsappStatus = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const status = await recoveryApi.getContactShieldStatus();
      setWhatsappStatus(status);
      setWhatsappApiConfigured(Boolean(status.whatsappApiConfigured));
    } catch {
      // ignore if offline
    }
  }, []);

  // Hydrate live records from persistent SQLite backend on startup / online reconnect (and offline SW cache)
  const refreshFromDatabase = useCallback(async () => {
    if (!navigator.onLine) {
      const idbData = await loadWorkspaceFromOfflineDb();
      if (idbData?.liveCase) setLiveCase(idbData.liveCase);
      if (idbData?.liveEvidence?.length) setLiveEvidence(idbData.liveEvidence);
      if (idbData?.liveComplaints?.length) setLiveComplaints(idbData.liveComplaints);
      if (idbData?.liveCallAnalyses?.length) setLiveCallAnalyses(idbData.liveCallAnalyses);
      if (idbData?.liveContactShield) setLiveContactShield(idbData.liveContactShield);
      return;
    }
    try {
      const waStatus = await recoveryApi.getContactShieldStatus();
      setWhatsappStatus(waStatus);
      setWhatsappApiConfigured(Boolean(waStatus.whatsappApiConfigured));

      const data = await recoveryApi.loadWorkspace(liveCase.id);
      if (data.latestCase) {
        setLiveCase(data.latestCase);
        setLiveEvidence(data.evidence || []);
        setLiveComplaints(data.complaints || []);
        setLiveCallAnalyses(data.callAnalyses || []);
        if (data.contactShield) {
          setLiveContactShield(data.contactShield);
        }
        setDbSaveState('saved');
        setDbError(null);
      } else if (liveEvidence.length > 0 || liveComplaints.length > 0) {
        // Sync existing browser live records into SQLite if DB is empty
        await recoveryApi.upsertCase(liveCase);
        for (const ev of liveEvidence) {
          await recoveryApi.saveEvidence(ev);
        }
        for (const comp of liveComplaints) {
          await recoveryApi.saveComplaint(comp);
        }
        setDbSaveState('saved');
      }
    } catch {
      // Keep local mirror intact if server momentarily unreachable
    }
  }, [liveCase, liveEvidence, liveComplaints]);

  useEffect(() => {
    void refreshFromDatabase();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const resolvedTheme: 'light' | 'dark' =
    preferences.theme === 'dark' || (preferences.theme === 'system' && systemPrefersDark)
      ? 'dark'
      : 'light';

  // Apply Theme, Accessibility & Disguise document classes/title
  useEffect(() => {
    const root = document.documentElement;
    const isDark = resolvedTheme === 'dark';
    root.classList.toggle('dark', isDark);
    root.classList.toggle('high-contrast', preferences.highContrast);
    root.classList.toggle('text-scale-large', preferences.textSize === 'large');

    try {
      window.localStorage.setItem('recovery_shield_theme', preferences.theme || 'dark');
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.setAttribute('content', isDark ? '#111214' : '#2563EB');
      }
    } catch {
      // ignore storage errors
    }

    document.title = disguiseActive
      ? `${preferences.disguiseTitle || 'Daily Khata'} — Expense Calculator`
      : 'Recovery Shield — Voice-First AI Safety & Complaint Assistant';
  }, [
    resolvedTheme,
    preferences.theme,
    preferences.highContrast,
    preferences.textSize,
    preferences.disguiseTitle,
    disguiseActive,
  ]);

  const showToast = useCallback(
    (message: string, tone: 'info' | 'success' | 'warning' = 'info') => {
      setToast({ message, tone });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), 4500);
    },
    []
  );

  const progress = useMemo<CaseProgressSummary>(() => {
    const proofCollected = evidenceList.length > 0;
    const complaintReady = complaints.length > 0;
    const simulatedSent = complaints.some((c) => c.draftStatus === 'simulated_submitted');
    const manualSent =
      activeCase.caseStatus === 'submitted_manual' ||
      complaints.some((c) => c.draftStatus === 'submitted_manual');

    let statusSummaryHindi =
      'Abhi tak koi evidence save nahi hua hai. Aap mic daba kar apni baat bol sakte hain.';
    let statusSummaryEnglish =
      'No evidence has been saved yet. Tap the microphone to share what happened.';

    if (simulatedSent) {
      statusSummaryHindi =
        'Demo Mode: Aapka evidence save hai aur complaint ka simulated submission record hai. Real portal par submission aap khud review karke kar sakte hain.';
      statusSummaryEnglish =
        'Demo Mode: Evidence is saved and a simulated submission was recorded. For live cases, review and submit on the official portal.';
    } else if (manualSent) {
      statusSummaryHindi =
        'Aapne apni complaint ko official portal par submit mark kiya hai. Aapke saare records database mein safe hain.';
      statusSummaryEnglish =
        'You marked your complaint as submitted on the official portal. All your records remain safely stored in the database.';
    } else if (complaintReady) {
      statusSummaryHindi =
        'Aapka evidence aur complaint draft database mein save ho gaya hai. Abhi tak official submission confirm nahi hua hai.';
      statusSummaryEnglish =
        'Your evidence and complaint draft are saved in the database. Official submission has not been confirmed yet.';
    } else if (proofCollected) {
      statusSummaryHindi =
        'Aapka evidence save ho gaya hai. Ab aap "Complaint likho" bolkar complaint drafts taiyar kar sakte hain.';
      statusSummaryEnglish =
        'Your evidence is saved in the timeline. Say "Complaint likho" to generate complaint drafts.';
    }

    return {
      caseId: activeCase.id,
      proofCollected,
      evidenceCount: evidenceList.length,
      complaintReady,
      complaintsReadyCount: complaints.length,
      complaintSent: simulatedSent || manualSent,
      sentType: simulatedSent ? 'simulated' : manualSent ? 'manual_marked' : 'none',
      statusSummaryHindi,
      statusSummaryEnglish,
    };
  }, [activeCase.id, activeCase.caseStatus, evidenceList.length, complaints]);

  const speakText = useCallback(
    async (text: string) => {
      setAssistantMessage(text);
      setTtsNotice(null);
      if (!preferences.voiceTtsEnabled || disguiseActive || isLocked) {
        ttsService.stop();
        return;
      }
      setVoiceState((prev) => (prev === 'confirmation_required' ? prev : 'responding'));
      const outcome = await ttsService.speak(text, preferences.preferredLanguage, {
        useNeuralFallback: preferences.useNeuralTtsFallback,
        preferredVoiceUri: preferences.ttsVoiceUri,
        speed: preferences.ttsSpeed,
        onUnsupportedVoice: (msg) => {
          setTtsNotice(msg);
        },
        onEnd: () => {
          setVoiceState((prev) => (prev === 'responding' ? 'idle' : prev));
        },
      });
      if (outcome.reason === 'unsupported_voice' && outcome.message) {
        setTtsNotice(outcome.message);
      }
    },
    [
      preferences.voiceTtsEnabled,
      preferences.preferredLanguage,
      preferences.useNeuralTtsFallback,
      preferences.ttsVoiceUri,
      preferences.ttsSpeed,
      disguiseActive,
      isLocked,
    ]
  );

  const stopSpeaking = useCallback(() => {
    ttsService.stop();
    setActiveReadComplaintId(null);
    setVoiceState((prev) => (prev === 'responding' ? 'idle' : prev));
  }, []);

  const updatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    if (patch.voiceTtsEnabled === false) {
      ttsService.setMuted(true);
      setActiveReadComplaintId(null);
      setVoiceState((prev) => (prev === 'responding' ? 'idle' : prev));
    } else if (patch.voiceTtsEnabled === true) {
      ttsService.setMuted(false);
    }
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const setTheme = useCallback((theme: ThemePreference) => {
    setPreferences((prev) => ({ ...prev, theme }));
  }, []);

  const toggleTheme = useCallback(() => {
    setPreferences((prev) => {
      const currentlyDark =
        prev.theme === 'dark' || (prev.theme === 'system' && systemPrefersDark);
      return { ...prev, theme: currentlyDark ? 'light' : 'dark' };
    });
  }, [systemPrefersDark]);

  const toggleMuteVoice = useCallback(() => {
    setPreferences((prev) => {
      const nextEnabled = !prev.voiceTtsEnabled;
      ttsService.setMuted(!nextEnabled);
      if (!nextEnabled) {
        setActiveReadComplaintId(null);
        setVoiceState((v) => (v === 'responding' ? 'idle' : v));
      }
      return { ...prev, voiceTtsEnabled: nextEnabled };
    });
  }, []);

  const selectLanguage = useCallback(
    (lang: SupportedLanguage, shouldSpeak = true) => {
      setPreferences((prev) => ({ ...prev, preferredLanguage: lang }));
      setTtsNotice(null);
      if (shouldSpeak && preferences.voiceTtsEnabled) {
        const cfg = getLanguageConfig(lang);
        const greeting = `${cfg.greetingLine1} ${cfg.greetingLine2}`;
        setAssistantMessage(greeting);
        void ttsService.speak(greeting, lang, {
          useNeuralFallback: preferences.useNeuralTtsFallback,
          preferredVoiceUri: preferences.ttsVoiceUri,
          speed: preferences.ttsSpeed,
          onUnsupportedVoice: (msg) => setTtsNotice(msg),
        });
      }
    },
    [
      preferences.voiceTtsEnabled,
      preferences.useNeuralTtsFallback,
      preferences.ttsVoiceUri,
      preferences.ttsSpeed,
    ]
  );

  const completeOnboarding = useCallback(() => {
    setPreferences((prev) => ({ ...prev, languageSelected: true }));
    setWorkflowStep('capture');
    setPendingRoute('/');
  }, []);

  const setMode = useCallback(
    (mode: AppMode) => {
      ttsService.stop();
      setPreferences((prev) => ({ ...prev, mode }));
      setPendingEvidence(null);
      setVoiceError(null);
      setDbSaveState('idle');
      showToast(
        mode === 'demo'
          ? 'Demo Mode active — preloaded synthetic case & guided walkthrough ready.'
          : 'Live Mode active — real voice, Gemini AI, and SQLite database persistence.',
        mode === 'demo' ? 'warning' : 'info'
      );
    },
    [showToast]
  );

  const setPin = useCallback(async (newPin: string | null) => {
    if (!newPin) {
      setPreferences((prev) => ({ ...prev, pinHash: null, pinSalt: null }));
      setIsLocked(false);
      setPinFailedAttempts(0);
      setPinLockedUntil(null);
      return;
    }
    const salt = generateSalt();
    const hashed = await hashPin(newPin, salt);
    setPreferences((prev) => ({ ...prev, pinHash: hashed, pinSalt: salt }));
    setPinFailedAttempts(0);
    setPinLockedUntil(null);
  }, []);

  const unlockWithPin = useCallback(
    async (
      pin: string
    ): Promise<{ ok: boolean; lockedUntil?: number; remainingAttempts?: number }> => {
      const now = Date.now();
      if (pinLockedUntil && now < pinLockedUntil) {
        return { ok: false, lockedUntil: pinLockedUntil, remainingAttempts: 0 };
      }

      const ok = await verifyPin(pin, preferences.pinSalt, preferences.pinHash);
      if (ok) {
        setPinFailedAttempts(0);
        setPinLockedUntil(null);
        setIsLocked(false);
        setDisguiseActive(false);
        return { ok: true };
      }

      const nextAttempts = pinFailedAttempts + 1;
      if (nextAttempts >= MAX_PIN_ATTEMPTS) {
        const until = now + PIN_LOCKOUT_MS;
        setPinFailedAttempts(nextAttempts);
        setPinLockedUntil(until);
        return { ok: false, lockedUntil: until, remainingAttempts: 0 };
      }

      setPinFailedAttempts(nextAttempts);
      return {
        ok: false,
        remainingAttempts: MAX_PIN_ATTEMPTS - nextAttempts,
      };
    },
    [preferences.pinHash, preferences.pinSalt, pinFailedAttempts, pinLockedUntil]
  );

  const activateDisguise = useCallback(() => {
    sttRef.current?.stopImmediate();
    ttsService.stop();
    setActiveReadComplaintId(null);
    setVoiceState('idle');
    setIsPaused(false);
    setLiveTranscript('');
    setDisguiseActive(true);
    clearInMemorySessionToken();
    try {
      window.history.replaceState(null, '', '/');
    } catch {
      // ignore
    }
  }, []);

  const exitDisguise = useCallback(() => {
    ttsService.stop();
    setDisguiseActive(false);
    if (preferences.pinHash) {
      setIsLocked(true);
    }
  }, [preferences.pinHash]);

  const lockAppNow = useCallback(() => {
    if (!preferences.pinHash) return;
    sttRef.current?.stopImmediate();
    ttsService.stop();
    setActiveReadComplaintId(null);
    setVoiceState('idle');
    setIsPaused(false);
    clearInMemorySessionToken();
    setIsLocked(true);
  }, [preferences.pinHash]);

  const setActiveCaseUpdater = useCallback(
    (updater: (prev: RecoveryCase) => RecoveryCase) => {
      if (isDemo) {
        setDemoCase(updater);
      } else {
        setLiveCase(updater);
      }
    },
    [isDemo]
  );

  const setActiveEvidenceUpdater = useCallback(
    (updater: (prev: EvidenceItem[]) => EvidenceItem[]) => {
      if (isDemo) {
        setDemoEvidence(updater);
      } else {
        setLiveEvidence(updater);
      }
    },
    [isDemo]
  );

  const setActiveComplaintsUpdater = useCallback(
    (updater: (prev: ComplaintDraft[]) => ComplaintDraft[]) => {
      if (isDemo) {
        setDemoComplaints(updater);
      } else {
        setLiveComplaints(updater);
      }
    },
    [isDemo]
  );

  const setActiveCallAnalysesUpdater = useCallback(
    (updater: (prev: CallAnalysisRecord[]) => CallAnalysisRecord[]) => {
      if (isDemo) {
        setDemoCallAnalyses(updater);
      } else {
        setLiveCallAnalyses(updater);
      }
    },
    [isDemo]
  );

  const setActiveContactShieldUpdater = useCallback(
    (updater: (prev: ContactShieldDraft) => ContactShieldDraft) => {
      if (isDemo) {
        setDemoContactShield(updater);
      } else {
        setLiveContactShield(updater);
      }
    },
    [isDemo]
  );

  const updateCaseDetails = useCallback(
    async (
      patch: Partial<
        Pick<
          RecoveryCase,
          | 'loanAppName'
          | 'complainantName'
          | 'complainantContact'
          | 'complainantLocation'
          | 'caseTitle'
          | 'caseStatus'
        >
      >
    ): Promise<boolean> => {
      const next: RecoveryCase = {
        ...activeCase,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      setActiveCaseUpdater(() => next);
      if (navigator.onLine && !isDemo) {
        setDbSaveState('saving');
        setDbError(null);
        try {
          await recoveryApi.upsertCase(next);
          setDbSaveState('saved');
          return true;
        } catch (err) {
          setDbSaveState('failed');
          setDbError((err as Error)?.message || 'Database save failed.');
          return false;
        }
      }
      return true;
    },
    [activeCase, isDemo, setActiveCaseUpdater]
  );

  // --- COMPLAINT ACTIONS ---
  const generateAllComplaints = useCallback(
    async (options?: { autoNavigate?: boolean }): Promise<ComplaintDraft[]> => {
      setVoiceState('processing');
      setWorkflowStep('generate');
      setDbSaveState('saving');
      setDbError(null);

      const intro =
        preferences.preferredLanguage === 'en'
          ? 'I am preparing your formal complaint drafts now. I will read them back to you before any action.'
          : preferences.preferredLanguage === 'bn'
          ? 'আমি এখন আপনার আনুষ্ঠানিক অভিযোগের খসড়া তৈরি করছি। প্রথমে আপনাকে পড়ে শোনাব।'
          : 'Main aapki formal complaint taiyar kar raha hoon. Pehle main ise aapko padh kar sunaunga.';
      setAssistantMessage(intro);
      if (preferences.voiceTtsEnabled) {
        void ttsService.speak(intro, preferences.preferredLanguage, {
          useNeuralFallback: preferences.useNeuralTtsFallback,
          preferredVoiceUri: preferences.ttsVoiceUri,
          speed: preferences.ttsSpeed,
        });
      }

      const requestKey = `req-${activeCase.id}-${evidenceList.map((e) => e.id).join('_')}-${evidenceList.length}`;

      try {
        if (!navigator.onLine) {
          throw new Error('Offline — cannot reach server database or Gemini AI.');
        }

        const res = await recoveryApi.generateComplaints({
          caseData: activeCase,
          evidenceList,
          language: preferences.preferredLanguage,
          requestKey,
        });

        setActiveComplaintsUpdater(() => res.complaints);
        setActiveCaseUpdater((prev) => ({
          ...prev,
          caseStatus: prev.caseStatus === 'collecting' ? 'draft_ready' : prev.caseStatus,
          updatedAt: new Date().toISOString(),
        }));
        setDbSaveState(res.saved ? 'saved' : 'idle');
        setWorkflowStep('save');
        setVoiceState('idle');
        showToast(
          res.deduplicated
            ? 'Loaded existing saved complaint drafts (duplicate prevented).'
            : 'Generated and saved RBI Sachet, Cyber Crime & Police complaint drafts to database.',
          'success'
        );
        if (options?.autoNavigate) setPendingRoute('/complaints');
        return res.complaints;
      } catch (err) {
        const reason = (err as Error)?.message || 'AI or database service unavailable';
        const { bundle } = await loadTemplatesOfflineFirst();
        setOfflineTemplates(bundle);
        const manualDrafts = buildComplaintsFromTemplates(
          bundle,
          activeCase,
          evidenceList,
          requestKey
        );

        // Attempt to persist manual templates to SQLite if online (e.g. AI failed but DB works)
        let dbConfirmed = false;
        if (navigator.onLine) {
          try {
            await recoveryApi.upsertCase(activeCase);
            for (const d of manualDrafts) {
              await recoveryApi.saveComplaint(d);
            }
            dbConfirmed = true;
          } catch {
            dbConfirmed = false;
          }
        }

        setActiveComplaintsUpdater(() => manualDrafts);
        setActiveCaseUpdater((prev) => ({
          ...prev,
          caseStatus: prev.caseStatus === 'collecting' ? 'draft_ready' : prev.caseStatus,
          updatedAt: new Date().toISOString(),
        }));
        setDbSaveState(dbConfirmed ? 'saved' : 'failed');
        setDbError(
          dbConfirmed
            ? null
            : navigator.onLine
            ? `Drafts created locally but DB save failed: ${reason}`
            : 'Offline: Drafts built from precached templates & saved on device.'
        );
        setWorkflowStep('save');
        setVoiceState('idle');
        showToast(
          dbConfirmed
            ? `AI draft service unavailable (${reason}). Saved 9-section manual templates to database.`
            : `Offline: Generated 9-section drafts from cached templates and saved on device.`,
          'warning'
        );
        if (options?.autoNavigate) setPendingRoute('/complaints');
        return manualDrafts;
      }
    },
    [
      activeCase,
      evidenceList,
      preferences.preferredLanguage,
      preferences.voiceTtsEnabled,
      preferences.useNeuralTtsFallback,
      preferences.ttsVoiceUri,
      preferences.ttsSpeed,
      setActiveComplaintsUpdater,
      setActiveCaseUpdater,
      showToast,
    ]
  );

  const updateComplaintContent = useCallback(
    async (id: string, content: string): Promise<boolean> => {
      const existing = complaints.find((c) => c.id === id);
      if (!existing) return false;

      const updated: ComplaintDraft = {
        ...existing,
        complaintContent: content,
        updatedAt: new Date().toISOString(),
      };

      if (navigator.onLine) {
        setDbSaveState('saving');
        setDbError(null);
        try {
          const res = await recoveryApi.patchComplaint(id, {
            complaintContent: content,
            currentDraft: updated,
          });
          setActiveComplaintsUpdater((prev) =>
            prev.map((c) => (c.id === id ? res.complaint : c))
          );
          setDbSaveState('saved');
          showToast('Complaint draft saved to database.', 'success');
          return true;
        } catch (err) {
          setDbSaveState('failed');
          setDbError((err as Error)?.message || 'Failed to save draft to database.');
          showToast('Database save failed — your edits are kept in memory to retry.', 'warning');
          return false;
        }
      } else {
        setActiveComplaintsUpdater((prev) => prev.map((c) => (c.id === id ? updated : c)));
        setDbSaveState('failed');
        setDbError('Offline: changes stored on device only until synced.');
        showToast('Offline: changes saved on this device only.', 'warning');
        return true;
      }
    },
    [complaints, setActiveComplaintsUpdater, showToast]
  );

  const updateComplaintStatus = useCallback(
    async (
      id: string,
      status: ComplaintDraftStatus,
      portalRef?: string
    ): Promise<boolean> => {
      const existing = complaints.find((c) => c.id === id);
      if (!existing) return false;
      const now = new Date().toISOString();

      if (navigator.onLine) {
        setDbSaveState('saving');
        try {
          const res = await recoveryApi.patchComplaint(id, {
            draftStatus: status,
            portalReferenceNumber: portalRef ?? existing.portalReferenceNumber,
            currentDraft: existing,
          });
          setActiveComplaintsUpdater((prev) =>
            prev.map((c) => (c.id === id ? res.complaint : c))
          );
          if (status === 'submitted_manual') {
            await updateCaseDetails({ caseStatus: 'submitted_manual' });
          }
          setDbSaveState('saved');
          setWorkflowStep('tracking');
          showToast('Complaint status updated and saved.', 'success');
          return true;
        } catch (err) {
          setDbSaveState('failed');
          setDbError((err as Error)?.message || 'Could not update status in database.');
          showToast('Failed to save status update to database.', 'warning');
          return false;
        }
      } else {
        setActiveComplaintsUpdater((prev) =>
          prev.map((c) =>
            c.id === id
              ? {
                  ...c,
                  draftStatus: status,
                  portalReferenceNumber: portalRef ?? c.portalReferenceNumber,
                  updatedAt: now,
                }
              : c
          )
        );
        return true;
      }
    },
    [complaints, setActiveComplaintsUpdater, updateCaseDetails, showToast]
  );

  const deleteComplaintDraft = useCallback(
    async (id: string): Promise<boolean> => {
      if (navigator.onLine && !isDemo) {
        setDbSaveState('saving');
        try {
          await recoveryApi.deleteComplaint(id);
          setActiveComplaintsUpdater((prev) => prev.filter((c) => c.id !== id));
          setDbSaveState('saved');
          showToast('Complaint draft deleted from database.', 'info');
          return true;
        } catch (err) {
          setDbSaveState('failed');
          setDbError((err as Error)?.message || 'Delete failed.');
          showToast('Could not delete draft from database.', 'warning');
          return false;
        }
      } else {
        if (navigator.onLine && isDemo) {
          await recoveryApi.deleteComplaint(id).catch(() => {});
        }
        setActiveComplaintsUpdater((prev) => prev.filter((c) => c.id !== id));
        showToast(isDemo ? 'Demo draft removed.' : 'Draft removed locally.', 'info');
        return true;
      }
    },
    [isDemo, setActiveComplaintsUpdater, showToast]
  );

  const applyAiComplaintEdit = useCallback(
    async (id: string, instruction: string) => {
      const current = complaints.find((c) => c.id === id);
      if (!current) return;
      setVoiceState('processing');
      setDbSaveState('saving');
      try {
        const res = await recoveryApi.patchComplaint(id, {
          complaintContent: current.complaintContent,
          aiEditInstruction: instruction,
          complaintType: current.complaintType,
          language: preferences.preferredLanguage,
          currentDraft: current,
        });
        setActiveComplaintsUpdater((prev) =>
          prev.map((c) =>
            c.id === id
              ? {
                  ...c,
                  complaintContent: res.complaint.complaintContent,
                  updatedAt: new Date().toISOString(),
                }
              : c
          )
        );
        setDbSaveState('saved');
        const msg = res.spokenConfirmation || 'Maine aapka complaint draft update kar diya hai.';
        setVoiceState('idle');
        await speakText(msg);
        showToast('Draft updated and saved to database.', 'success');
      } catch (err) {
        setDbSaveState('failed');
        setVoiceState('error');
        const message = (err as Error)?.message || 'Could not apply edit automatically.';
        setVoiceError(message);
        showToast('AI edit failed — you can edit the text directly below.', 'warning');
      }
    },
    [complaints, preferences.preferredLanguage, setActiveComplaintsUpdater, speakText, showToast]
  );

  const readComplaintAloud = useCallback(
    async (id: string) => {
      const draft = complaints.find((c) => c.id === id);
      if (!draft) return;
      if (!preferences.voiceTtsEnabled) {
        showToast('Voice playback is muted. Unmute in the top bar to listen.', 'info');
        return;
      }
      setActiveReadComplaintId(id);
      setVoiceState('responding');
      const closingPrompt =
        preferences.preferredLanguage === 'en'
          ? 'Is this complaint accurate? You can confirm, edit, or save the draft.'
          : preferences.preferredLanguage === 'bn'
          ? 'এই অভিযোগটি কি সঠিক? আপনি এটি নিশ্চিত করতে, এডিট করতে বা সেভ করতে পারেন।'
          : 'Kya yeh complaint sahi hai? Aap ise confirm, edit, ya save draft kar sakte hain.';

      setAssistantMessage(`Reading ${draft.title}...`);
      const outcome = await ttsService.speak(
        `${draft.title}. ${draft.complaintContent.slice(0, 1400)}. ${closingPrompt}`,
        preferences.preferredLanguage,
        {
          useNeuralFallback: preferences.useNeuralTtsFallback,
          preferredVoiceUri: preferences.ttsVoiceUri,
          speed: preferences.ttsSpeed,
          onUnsupportedVoice: (msg) => setTtsNotice(msg),
        }
      );

      setActiveReadComplaintId(null);
      if (outcome.spoken) {
        setActiveComplaintsUpdater((prev) =>
          prev.map((c) =>
            c.id === id
              ? {
                  ...c,
                  readBackCompleted: true,
                  draftStatus: c.draftStatus === 'draft' ? 'reviewed' : c.draftStatus,
                }
              : c
          )
        );
        setAssistantMessage(closingPrompt);
      }
      setVoiceState('idle');
    },
    [
      complaints,
      preferences.voiceTtsEnabled,
      preferences.preferredLanguage,
      preferences.useNeuralTtsFallback,
      preferences.ttsVoiceUri,
      preferences.ttsSpeed,
      setActiveComplaintsUpdater,
      showToast,
    ]
  );

  const confirmComplaintDraft = useCallback(
    async (
      id: string,
      action: 'review' | 'confirm' | 'simulate_submit' | 'submitted_manual',
      options?: { portalReferenceNumber?: string }
    ): Promise<boolean> => {
      const current = complaints.find((c) => c.id === id);
      if (!current) return false;
      const cleanPortalRef = options?.portalReferenceNumber?.trim();

      if (navigator.onLine) {
        setDbSaveState('saving');
        setDbError(null);
        try {
          const res = await recoveryApi.confirmComplaint(id, {
            action,
            readBackCompleted: current.readBackCompleted,
            currentDraft: current,
            portalReferenceNumber: cleanPortalRef,
          });
          const confirmedDraft = res.complaint || {
            ...current,
            draftStatus:
              action === 'simulate_submit'
                ? 'simulated_submitted'
                : action === 'submitted_manual'
                ? 'submitted_manual'
                : action === 'confirm'
                ? 'confirmed_ready'
                : 'reviewed',
            isSimulatedSubmission: action === 'simulate_submit',
            portalReferenceNumber: cleanPortalRef || current.portalReferenceNumber,
            updatedAt: new Date().toISOString(),
          };
          setActiveComplaintsUpdater((prev) =>
            prev.map((c) => (c.id === id ? confirmedDraft : c))
          );
          if (action === 'simulate_submit') {
            await updateCaseDetails({ caseStatus: 'submitted_simulated' });
          } else if (action === 'submitted_manual') {
            await updateCaseDetails({ caseStatus: 'submitted_manual' });
          } else if (action === 'confirm') {
            await updateCaseDetails({
              caseStatus:
                activeCase.caseStatus === 'collecting' || activeCase.caseStatus === 'draft_ready'
                  ? 'confirmed_ready'
                  : activeCase.caseStatus,
            });
          }
          setDbSaveState('saved');
          setWorkflowStep(
            action === 'simulate_submit' || action === 'submitted_manual' ? 'tracking' : 'actions'
          );
        } catch (err) {
          setDbSaveState('failed');
          setDbError((err as Error)?.message || 'Failed to confirm draft in database.');
          showToast('Database confirmation failed. Please retry.', 'warning');
          return false;
        }
      } else {
        setDbSaveState('failed');
        setDbError('Offline: cannot confirm to server database.');
        showToast('Offline — saved locally only until internet returns.', 'warning');
      }

      if (action === 'simulate_submit') {
        showToast(
          'Demo Mode: Simulated submission recorded. Real official filing requires reviewing and submitting on the official portal.',
          'warning'
        );
        await speakText(
          'Aapka evidence save ho gaya hai. Demo submission record ho gaya hai. Real complaint ke liye aap ise official portal par submit kar sakte hain.'
        );
      } else if (action === 'submitted_manual') {
        showToast(
          cleanPortalRef
            ? `Official portal submission recorded (Ref: ${cleanPortalRef}).`
            : 'Marked as submitted on official portal and saved.',
          'success'
        );
        await speakText(
          preferences.preferredLanguage === 'en'
            ? 'Your official portal submission record has been saved to the database.'
            : 'Aapki official portal submission aur acknowledgement record database mein save ho gayi hai.'
        );
      } else {
        showToast('Complaint draft verified and saved to database.', 'success');
        await speakText(
          preferences.preferredLanguage === 'en'
            ? 'Your complaint draft is confirmed and saved in the database. You can download, copy, or open the official portal.'
            : preferences.preferredLanguage === 'bn'
            ? 'আপনার অভিযোগের খসড়া ডাটাবেসে সেভ হয়েছে। এখন আপনি ডাউনলোড বা অফিসিয়াল পোর্টালে জমা দিতে পারেন।'
            : 'Aapki complaint confirm aur database mein save ho gayi hai. Aap ise download, copy, ya official portal par submit kar sakte hain.'
        );
      }
      return true;
    },
    [
      complaints,
      activeCase.caseStatus,
      setActiveComplaintsUpdater,
      updateCaseDetails,
      showToast,
      speakText,
      preferences.preferredLanguage,
    ]
  );

  // --- VOICE UTTERANCE PROCESSING ---
  const processUtteranceInternal = useCallback(
    async (
      rawText: string,
      evidenceType: 'voice_account' | 'text_account' | 'audio_recording' | 'call_analysis',
      provider?: SttProviderName,
      forceReport = false,
      capturedAudio?: CapturedAudioMeta
    ) => {
      const trimmed = rawText.trim();
      if (!trimmed) {
        setVoiceState('error');
        setVoiceError(getLanguageConfig(preferences.preferredLanguage).noiseFallback);
        return;
      }

      setVoiceError(null);
      setLiveTranscript(trimmed);
      setWorkflowStep('transcript');
      setVoiceState('processing');

      if (CRISIS_REGEX.test(trimmed)) {
        setCrisisModeActive(true);
        setVoiceState('idle');
        const msg =
          preferences.preferredLanguage === 'en'
            ? 'Please pause. You are not alone. Help is available right now. Please call Tele-MANAS at 14416 or speak with someone you trust.'
            : preferences.preferredLanguage === 'bn'
            ? 'অনুগ্রহ করে একটু থামুন। আপনি একা নন। এখনই সাহায্য পাওয়া যাচ্ছে। Tele-MANAS 14416 নম্বরে কল করুন।'
            : 'Kripya ek pal rukiye. Aap akele nahi hain. Abhi madad uplabdh hai. Kripya Tele-MANAS helpline 14416 par call karein ya kisi apne se baat karein.';
        await speakText(msg);
        return;
      }

      if (!forceReport) {
        const fastCmd = matchFastVoiceCommand(trimmed);
        if (fastCmd === 'write_complaint') {
          await generateAllComplaints({ autoNavigate: true });
          return;
        }
        if (fastCmd === 'read_complaint') {
          if (complaints.length === 0) {
            const generated = await generateAllComplaints({ autoNavigate: true });
            if (generated[0]) {
              await readComplaintAloud(generated[0].id);
            }
          } else {
            setPendingRoute('/complaints');
            await readComplaintAloud(complaints[0].id);
          }
          return;
        }
        if (fastCmd === 'edit_complaint') {
          if (complaints.length > 0) {
            setPendingRoute('/complaints');
            await applyAiComplaintEdit(complaints[0].id, trimmed);
          } else {
            await speakText(
              'Abhi koi complaint draft nahi bana hai. Pehle "Complaint likho" bolein.'
            );
          }
          return;
        }
        if (fastCmd === 'contact_shield') {
          setPendingRoute('/contact-shield');
          setVoiceState('idle');
          await speakText(
            preferences.preferredLanguage === 'en'
              ? 'Opening Contact Shield. Please review the warning message and recipients before confirming.'
              : 'Main aapke trusted contacts ke liye warning message taiyar kar raha hoon. Bhejne se pehle ise zaroor check karein.'
          );
          return;
        }
        if (fastCmd === 'check_status') {
          setWorkflowStep('tracking');
          setVoiceState('idle');
          const statusMsg =
            preferences.preferredLanguage === 'en'
              ? progress.statusSummaryEnglish
              : progress.statusSummaryHindi;
          await speakText(statusMsg);
          return;
        }
        if (fastCmd === 'human_help') {
          setPendingRoute('/help');
          setVoiceState('idle');
          await speakText(
            preferences.preferredLanguage === 'en'
              ? 'Opening verified human support helplines and official portals now.'
              : 'Main verified helplines aur human support screen khol raha hoon. Aap kabhi bhi wapas aa sakte hain.'
          );
          return;
        }
      }

      if (!navigator.onLine) {
        const offlineAnalysis: AnalysisResult = {
          incident_category: ['Other'],
          incident_summary: trimmed.slice(0, 180),
          threat_level: 'medium',
          explanation:
            'Saved offline on your device. AI category analysis requires an internet connection and can run once you are back online.',
          relevant_dates: [],
          relevant_phone_numbers: [],
          missing_information: ['Requires internet for AI category analysis'],
          confidence_score: 0.4,
          detected_loan_app: activeCase.loanAppName || '',
          distress_detected: false,
          spoken_reply:
            'Internet connected nahi hai, lekin maine aapki baat safely device par save karne ke liye taiyar kar li hai.',
        };
        setPendingEvidence({
          originalTranscript: trimmed,
          editedTranscript: trimmed,
          evidenceType: capturedAudio ? 'audio_recording' : evidenceType,
          provider,
          analysis: offlineAnalysis,
          analysisSource: 'manual_offline',
          capturedAudio,
        });
        setWorkflowStep('review');
        setVoiceState('confirmation_required');
        await speakText(
          `${offlineAnalysis.spoken_reply} ${getLanguageConfig(preferences.preferredLanguage).confirmQuestion}`
        );
        return;
      }

      try {
        setWorkflowStep('classification');
        const { analysis, latencyMs } = await recoveryApi.analyzeEvidence({
          transcript: trimmed,
          language: preferences.preferredLanguage,
          existingLoanApp: activeCase.loanAppName,
        });

        if (analysis.distress_detected) {
          setCrisisModeActive(true);
          setVoiceState('idle');
          await speakText(analysis.spoken_reply);
          return;
        }

        setPendingEvidence({
          originalTranscript: trimmed,
          editedTranscript: trimmed,
          evidenceType: capturedAudio ? 'audio_recording' : evidenceType,
          provider,
          analysis,
          analysisSource: 'ai',
          capturedAudio,
          latencyMs,
        });
        setWorkflowStep('review');
        setVoiceState('confirmation_required');
        const askConfirm = getLanguageConfig(preferences.preferredLanguage).confirmQuestion;
        await speakText(`${analysis.spoken_reply} ${askConfirm}`);
      } catch (err) {
        const errMsg = (err as Error)?.message || 'AI analysis service is temporarily unavailable.';
        const fallbackAnalysis: AnalysisResult = {
          incident_category: ['Other'],
          incident_summary: trimmed.slice(0, 180),
          threat_level: 'medium',
          explanation: `AI analysis could not be completed (${errMsg}). Your account is preserved and needs manual confirmation.`,
          relevant_dates: [],
          relevant_phone_numbers: [],
          missing_information: ['Category needs confirmation'],
          confidence_score: 0.45,
          detected_loan_app: activeCase.loanAppName || '',
          distress_detected: false,
          spoken_reply:
            'AI analysis abhi unavailable hai, lekin maine aapki baat safely rakh li hai. Aap ise check karke save kar sakte hain.',
        };
        setPendingEvidence({
          originalTranscript: trimmed,
          editedTranscript: trimmed,
          evidenceType: capturedAudio ? 'audio_recording' : evidenceType,
          provider,
          analysis: fallbackAnalysis,
          analysisSource: 'manual_offline',
          capturedAudio,
        });
        setVoiceError(errMsg);
        setWorkflowStep('review');
        setVoiceState('confirmation_required');
        showToast('AI analysis unavailable — your transcript is preserved safely.', 'warning');
      }
    },
    [
      preferences.preferredLanguage,
      activeCase.loanAppName,
      complaints,
      progress,
      speakText,
      generateAllComplaints,
      readComplaintAloud,
      applyAiComplaintEdit,
      showToast,
    ]
  );

  // --- MIC CONTROLS ---
  const startListeningActual = useCallback(
    (preferGeminiAudio = false) => {
      ttsService.stop();
      setVoiceError(null);
      setLiveTranscript('');
      setIsPaused(false);
      setWorkflowStep('capture');
      setVoiceState('listening');

      if (!sttRef.current) {
        sttRef.current = new DualEngineSttController();
      }

      void sttRef.current.start(
        preferences.preferredLanguage,
        {
          onInterimTranscript: (text) => {
            setLiveTranscript(text);
          },
          onFinalTranscript: (text, provider, capturedAudio) => {
            setLastSttProvider(provider);
            setLiveTranscript(text);
            void processUtteranceInternal(
              text,
              capturedAudio ? 'audio_recording' : 'voice_account',
              provider,
              false,
              capturedAudio
            );
          },
          onStatusChange: (status) => {
            if (status === 'transcribing') setVoiceState('transcribing');
            else if (status === 'listening') setVoiceState('listening');
            else if (status === 'stopped') {
              setIsPaused(false);
              setVoiceState((prev) =>
                prev === 'listening' || prev === 'transcribing' ? 'idle' : prev
              );
            }
          },
          onError: (_code, message) => {
            setVoiceState('error');
            setVoiceError(message);
            void speakText(message);
          },
        },
        preferGeminiAudio
      );
    },
    [preferences.preferredLanguage, processUtteranceInternal, speakText]
  );

  const startListening = useCallback(
    (options?: { preferGeminiAudio?: boolean }) => {
      if (!preferences.recordingConsentGranted) {
        pendingMicStartAfterConsent.current = true;
        setConsentModalOpen(true);
        return;
      }
      startListeningActual(Boolean(options?.preferGeminiAudio));
    },
    [preferences.recordingConsentGranted, startListeningActual]
  );

  const grantRecordingConsent = useCallback(
    (autoStartMic = true) => {
      setPreferences((prev) => ({ ...prev, recordingConsentGranted: true }));
      setConsentModalOpen(false);
      if (autoStartMic && pendingMicStartAfterConsent.current) {
        pendingMicStartAfterConsent.current = false;
        startListeningActual(false);
      }
    },
    [startListeningActual]
  );

  const pauseListening = useCallback(() => {
    sttRef.current?.pause();
    setIsPaused(true);
  }, []);

  const resumeListening = useCallback(() => {
    sttRef.current?.resume();
    setIsPaused(false);
  }, []);

  const stopListening = useCallback(() => {
    setIsPaused(false);
    void sttRef.current?.finishAndTranscribe();
  }, []);

  const cancelVoice = useCallback(() => {
    sttRef.current?.stopImmediate();
    ttsService.stop();
    setIsPaused(false);
    setLiveTranscript('');
    setVoiceError(null);
    setVoiceState('idle');
  }, []);

  const simulateDemoVoiceInput = useCallback(
    async (utterance: string) => {
      ttsService.stop();
      setVoiceError(null);
      setLiveTranscript('');
      setVoiceState('listening');

      const words = utterance.split(' ');
      for (let i = 0; i < words.length; i++) {
        await new Promise((r) => setTimeout(r, 75));
        setLiveTranscript(words.slice(0, i + 1).join(' '));
      }
      setLastSttProvider('web_speech_api');
      await processUtteranceInternal(utterance, 'voice_account', 'web_speech_api');
    },
    [processUtteranceInternal]
  );

  const submitTextUtterance = useCallback(
    async (text: string, options?: { forceReport?: boolean }) => {
      await processUtteranceInternal(
        text,
        'text_account',
        undefined,
        Boolean(options?.forceReport)
      );
    },
    [processUtteranceInternal]
  );

  const confirmPendingEvidence = useCallback(
    async (editedTranscript: string, loanAppName?: string, audioTitle?: string): Promise<boolean> => {
      if (!pendingEvidence) return false;
      const now = new Date();
      const iso = now.toISOString();
      const cleanEdited = editedTranscript.trim() || pendingEvidence.originalTranscript;
      const incidentId = `INC-${iso.slice(0, 10).replace(/-/g, '')}-${Math.random()
        .toString(36)
        .slice(2, 6)
        .toUpperCase()}`;

      const hasAudio = Boolean(pendingEvidence.capturedAudio?.dataUrl);
      const newEvidence: EvidenceItem = {
        id: `ev-${Date.now()}`,
        incidentId,
        caseId: activeCase.id,
        evidenceType: hasAudio ? 'audio_recording' : pendingEvidence.evidenceType,
        originalTranscript: pendingEvidence.originalTranscript,
        editedTranscript: cleanEdited,
        incidentCategories: pendingEvidence.analysis.incident_category,
        incidentSummary: pendingEvidence.analysis.incident_summary,
        incidentDate: pendingEvidence.analysis.relevant_dates[0] || iso.slice(0, 10),
        incidentTime: now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        sourcePhoneNumbers: pendingEvidence.analysis.relevant_phone_numbers,
        missingInformation: pendingEvidence.analysis.missing_information,
        confidenceScore: pendingEvidence.analysis.confidence_score,
        needsConfirmation: pendingEvidence.analysis.confidence_score < 0.7,
        threatLevel: pendingEvidence.analysis.threat_level,
        explanation: pendingEvidence.analysis.explanation,
        analysisSource: pendingEvidence.analysisSource,
        audioDataUrl:
          hasAudio && pendingEvidence.capturedAudio!.dataUrl.length < 7_000_000
            ? pendingEvidence.capturedAudio!.dataUrl
            : undefined,
        audioMimeType: pendingEvidence.capturedAudio?.mimeType,
        audioTitle: hasAudio ? audioTitle?.trim() || `Voice Recording ${incidentId}` : undefined,
        createdAt: iso,
        updatedAt: iso,
      };

      const nextList = [newEvidence, ...evidenceList];
      const resolvedLoanApp =
        (loanAppName && loanAppName.trim()) ||
        pendingEvidence.analysis.detected_loan_app ||
        activeCase.loanAppName;

      const risk = computeOverallThreat(nextList);
      const updatedCase: RecoveryCase = {
        ...activeCase,
        loanAppName: resolvedLoanApp,
        caseTitle: resolvedLoanApp
          ? `${resolvedLoanApp} — Reported Harassment Case`
          : activeCase.caseTitle,
        threatLevel: risk.level,
        threatExplanation: risk.explanation,
        updatedAt: iso,
      };

      if (!navigator.onLine && !isDemo) {
        setActiveEvidenceUpdater(() => nextList);
        setActiveCaseUpdater(() => updatedCase);
        setOfflineQueue((prev) => [
          ...prev,
          {
            id: newEvidence.id,
            transcript: cleanEdited,
            evidenceType:
              pendingEvidence.evidenceType === 'text_account' ? 'text_account' : 'voice_account',
            createdAt: iso,
          },
        ]);
        setDbSaveState('failed');
        setDbError('Offline — saved on device, pending server database sync.');
        showToast('Offline: saved on device. Will sync when online.', 'warning');
      } else {
        setDbSaveState('saving');
        setDbError(null);
        try {
          await recoveryApi.upsertCase(updatedCase);
          const savedRes = await recoveryApi.saveEvidence(newEvidence);
          const persistedItem = savedRes.evidence || newEvidence;
          setActiveEvidenceUpdater(() => [persistedItem, ...evidenceList]);
          setActiveCaseUpdater(() => updatedCase);
          setDbSaveState('saved');
          showToast('Incident confirmed & saved to database.', 'success');
        } catch (err) {
          setDbSaveState('failed');
          setDbError((err as Error)?.message || 'Failed to save incident to database.');
          showToast('Database save failed — your transcript is preserved here to retry.', 'warning');
          return false;
        }
      }

      setPendingEvidence(null);
      setLiveTranscript('');
      setWorkflowStep('generate');
      setVoiceState('idle');
      await speakText(
        preferences.preferredLanguage === 'en'
          ? 'Your evidence is safely saved in the database. Whenever you are ready, click Continue or say "Write complaint".'
          : preferences.preferredLanguage === 'bn'
          ? 'আপনার প্রমাণ নিরাপদে সেভ হয়েছে। প্রস্তুত হলে "অভিযোগ লিখুন" বলুন বা Continue চাপুন।'
          : 'Aapka evidence database mein safely save ho gaya hai. Jab aap taiyar hon, "Complaint likho" bolein.'
      );
      return true;
    },
    [
      pendingEvidence,
      activeCase,
      evidenceList,
      isDemo,
      preferences.preferredLanguage,
      setActiveEvidenceUpdater,
      setActiveCaseUpdater,
      showToast,
      speakText,
    ]
  );

  const discardPendingEvidence = useCallback(() => {
    setPendingEvidence(null);
    setLiveTranscript('');
    setVoiceState('idle');
    setWorkflowStep('capture');
  }, []);

  const updateEvidenceItem = useCallback(
    async (
      id: string,
      patch: {
        audioTitle?: string;
        editedTranscript?: string;
        incidentDate?: string;
        incidentTime?: string;
      }
    ): Promise<boolean> => {
      if (navigator.onLine && !isDemo) {
        setDbSaveState('saving');
        try {
          const res = await recoveryApi.patchEvidence(id, patch);
          setActiveEvidenceUpdater((prev) =>
            prev.map((ev) => (ev.id === id ? res.evidence : ev))
          );
          setDbSaveState('saved');
          showToast('Evidence updated in database.', 'success');
          return true;
        } catch (err) {
          setDbSaveState('failed');
          setDbError((err as Error)?.message || 'Failed to update evidence.');
          showToast('Could not save evidence edit to database.', 'warning');
          return false;
        }
      } else {
        setActiveEvidenceUpdater((prev) =>
          prev.map((ev) => (ev.id === id ? { ...ev, ...patch, updatedAt: new Date().toISOString() } : ev))
        );
        showToast(isDemo ? 'Demo evidence updated.' : 'Saved edit locally on device.', 'success');
        return true;
      }
    },
    [isDemo, setActiveEvidenceUpdater, showToast]
  );

  const deleteEvidenceItem = useCallback(
    async (id: string) => {
      if (navigator.onLine && !isDemo) {
        try {
          await recoveryApi.deleteEvidence(id);
        } catch {
          showToast('Could not delete from server database.', 'warning');
          return;
        }
      }
      const next = evidenceList.filter((e) => e.id !== id);
      setActiveEvidenceUpdater(() => next);
      const risk = computeOverallThreat(next);
      setActiveCaseUpdater((prev) => ({
        ...prev,
        threatLevel: risk.level,
        threatExplanation: risk.explanation,
        updatedAt: new Date().toISOString(),
      }));
      showToast('Evidence entry removed.', 'info');
    },
    [evidenceList, isDemo, setActiveEvidenceUpdater, setActiveCaseUpdater, showToast]
  );

  // --- CALL ANALYZER ---
  const analyzeCallEntry = useCallback(
    async (params: {
      callerNumber: string;
      callDirection: 'incoming' | 'outgoing' | 'missed';
      callTimestamp: string;
      loanAppClaimed?: string;
      transcriptOrNotes?: string;
      audioBase64?: string;
      audioMimeType?: string;
      audioTitle?: string;
      saveToEvidence?: boolean;
    }): Promise<CallAnalysisRecord | null> => {
      setDbSaveState('saving');
      setDbError(null);
      try {
        const res = await recoveryApi.analyzeCall({
          caseId: activeCase.id,
          ...params,
          language: preferences.preferredLanguage,
        });
        setActiveCallAnalysesUpdater((prev) => [res.callAnalysis, ...prev]);
        if (res.evidence) {
          setActiveEvidenceUpdater((prev) => [res.evidence!, ...prev]);
          const nextEvList = [res.evidence, ...evidenceList];
          const risk = computeOverallThreat(nextEvList);
          setActiveCaseUpdater((prev) => ({
            ...prev,
            threatLevel: risk.level,
            threatExplanation: risk.explanation,
            updatedAt: new Date().toISOString(),
          }));
        }
        setDbSaveState('saved');
        showToast('Call risk analysis complete and saved to Evidence Timeline.', 'success');
        return res.callAnalysis;
      } catch (err) {
        const msg = (err as Error)?.message || 'Call analysis failed.';
        setDbSaveState('failed');
        setDbError(msg);
        showToast(msg, 'warning');
        return null;
      }
    },
    [
      activeCase.id,
      evidenceList,
      preferences.preferredLanguage,
      setActiveCallAnalysesUpdater,
      setActiveEvidenceUpdater,
      setActiveCaseUpdater,
      showToast,
    ]
  );

  const deleteCallEntry = useCallback(
    async (id: string) => {
      if (navigator.onLine && !isDemo) {
        try {
          await recoveryApi.deleteCallAnalysis(id);
        } catch {
          showToast('Failed to delete call analysis from server.', 'warning');
          return;
        }
      } else if (navigator.onLine && isDemo) {
        await recoveryApi.deleteCallAnalysis(id).catch(() => {});
      }
      setActiveCallAnalysesUpdater((prev) => prev.filter((c) => c.id !== id));
      showToast('Call analysis removed.', 'info');
    },
    [isDemo, setActiveCallAnalysesUpdater, showToast]
  );

  const syncOfflineQueue = useCallback(async () => {
    if (!navigator.onLine || offlineQueue.length === 0) return;
    let syncedCount = 0;
    const remaining: OfflineQueuedEvidence[] = [];
    for (const queued of offlineQueue) {
      try {
        const { analysis } = await recoveryApi.analyzeEvidence({
          transcript: queued.transcript,
          language: preferences.preferredLanguage,
          existingLoanApp: liveCase.loanAppName,
        });
        const existingItem = liveEvidence.find((e) => e.id === queued.id);
        if (existingItem) {
          const updatedItem: EvidenceItem = {
            ...existingItem,
            incidentCategories: analysis.incident_category,
            incidentSummary: analysis.incident_summary,
            threatLevel: analysis.threat_level,
            explanation: analysis.explanation,
            confidenceScore: analysis.confidence_score,
            needsConfirmation: analysis.confidence_score < 0.7,
            analysisSource: 'ai',
          };
          await recoveryApi.upsertCase(liveCase);
          await recoveryApi.saveEvidence(updatedItem);
          setLiveEvidence((prev) =>
            prev.map((ev) => (ev.id === queued.id ? updatedItem : ev))
          );
        }
        syncedCount++;
      } catch {
        remaining.push(queued);
      }
    }
    setOfflineQueue(remaining);
    if (syncedCount > 0) {
      setDbSaveState('saved');
      showToast(`Analyzed & synced ${syncedCount} offline evidence draft(s).`, 'success');
    }
  }, [offlineQueue, preferences.preferredLanguage, liveCase, liveEvidence, showToast]);

  const prevOnlineRef = useRef(isOnline);
  useEffect(() => {
    if (!prevOnlineRef.current && isOnline) {
      if (offlineQueue.length > 0) {
        void syncOfflineQueue();
      } else {
        void refreshFromDatabase();
      }
    }
    prevOnlineRef.current = isOnline;
  }, [isOnline, offlineQueue.length, syncOfflineQueue, refreshFromDatabase]);

  // --- CONTACT SHIELD ---
  const updateContactShield = useCallback(
    (patch: Partial<ContactShieldDraft>) => {
      setActiveContactShieldUpdater((prev) => ({ ...prev, ...patch }));
    },
    [setActiveContactShieldUpdater]
  );

  const regenerateContactShieldMessage = useCallback(
    async (customNote?: string) => {
      setVoiceState('processing');
      try {
        const res = await recoveryApi.previewContactShield({
          loanAppName: activeCase.loanAppName,
          language: preferences.preferredLanguage,
          customNote,
        });
        setActiveContactShieldUpdater((prev) => ({
          ...prev,
          messageContent: res.message,
          deliveryStatus: 'preview',
        }));
        setVoiceState('idle');
        await speakText(res.spokenResponse);
      } catch {
        setVoiceState('idle');
        showToast('Using default safe warning message template.', 'warning');
      }
    },
    [
      activeCase.loanAppName,
      preferences.preferredLanguage,
      setActiveContactShieldUpdater,
      speakText,
      showToast,
    ]
  );

  const toggleRecipient = useCallback(
    (recipientId: string) => {
      setActiveContactShieldUpdater((prev) => ({
        ...prev,
        recipients: prev.recipients.map((r) =>
          r.id === recipientId ? { ...r, selected: !r.selected } : r
        ),
      }));
    },
    [setActiveContactShieldUpdater]
  );

  const toggleRecipientOptIn = useCallback(
    (recipientId: string) => {
      setActiveContactShieldUpdater((prev) => ({
        ...prev,
        recipients: prev.recipients.map((r) =>
          r.id === recipientId
            ? { ...r, optInConfirmed: !(r.optInConfirmed ?? true) }
            : r
        ),
      }));
    },
    [setActiveContactShieldUpdater]
  );

  const addCustomRecipient = useCallback(
    (name: string, relation: string, phoneMasked: string, optInConfirmed = true) => {
      const cleanName = name.trim();
      if (!cleanName) return;
      const newRec: ContactRecipient = {
        id: `rec-${Date.now()}`,
        name: cleanName,
        relation: relation.trim() || 'Trusted Contact',
        phoneMasked: phoneMasked.trim() || 'Manual share',
        selected: true,
        isSynthetic: false,
        optInConfirmed,
      };
      setActiveContactShieldUpdater((prev) => ({
        ...prev,
        recipients: [...prev.recipients, newRec],
      }));
    },
    [setActiveContactShieldUpdater]
  );

  const removeRecipient = useCallback(
    (recipientId: string) => {
      setActiveContactShieldUpdater((prev) => ({
        ...prev,
        recipients: prev.recipients.filter((r) => r.id !== recipientId),
      }));
      showToast('Recipient removed from list.', 'info');
    },
    [setActiveContactShieldUpdater, showToast]
  );

  const refreshContactShieldMessages = useCallback(async () => {
    if (!navigator.onLine || isDemo) return;
    try {
      const res = await recoveryApi.getContactShieldMessages(activeCase.id);
      if (res.contactShield) {
        setLiveContactShield(res.contactShield);
      } else if (res.messages.length > 0) {
        setLiveContactShield((prev) => ({ ...prev, deliveryLogs: res.messages }));
      }
    } catch {
      // ignore transient poll failures
    }
  }, [activeCase.id, isDemo]);

  const confirmContactShieldSend = useCallback(
    async (
      deliveryMode?: 'whatsapp_api' | 'manual_fallback' | 'demo',
      options?: { idempotencyKey?: string; useTemplate?: boolean; targetRecipientIds?: string[] }
    ): Promise<{ ok: boolean; note: string }> => {
      if (contactShieldSendingRef.current) {
        return { ok: false, note: 'Send already in progress — duplicate request blocked.' };
      }

      const resolvedMode =
        deliveryMode ||
        (isDemo ? 'demo' : whatsappApiConfigured ? 'whatsapp_api' : 'manual_fallback');

      const scopedRecipients = options?.targetRecipientIds?.length
        ? contactShield.recipients.map((r) => ({
            ...r,
            selected: options.targetRecipientIds!.includes(r.id),
          }))
        : contactShield.recipients;

      const reqKey = options?.idempotencyKey || contactShield.idempotencyKey || `cs-req-${Date.now()}`;

      const pendingDraft: ContactShieldDraft = {
        ...contactShield,
        caseId: activeCase.id,
        recipients: scopedRecipients,
        consentConfirmed: true,
        idempotencyKey: reqKey,
        useTemplate: options?.useTemplate ?? contactShield.useTemplate,
        deliveryStatus: resolvedMode === 'whatsapp_api' ? 'sending' : contactShield.deliveryStatus,
      };

      if (resolvedMode === 'whatsapp_api') {
        setActiveContactShieldUpdater(() => pendingDraft);
      }

      contactShieldSendingRef.current = true;
      try {
        const res =
          resolvedMode === 'whatsapp_api'
            ? await recoveryApi.sendContactShield({
                draft: pendingDraft,
                consentConfirmed: true,
                idempotencyKey: reqKey,
                useTemplate: options?.useTemplate ?? contactShield.useTemplate,
              })
            : await recoveryApi.confirmContactShield({
                draft: pendingDraft,
                consentConfirmed: true,
                deliveryMode: resolvedMode,
                idempotencyKey: reqKey,
              });

        setActiveContactShieldUpdater((prev) => ({
          ...res.contactShield,
          // Restore full recipient list selections if scoped retry was executed
          recipients: options?.targetRecipientIds?.length ? prev.recipients : res.contactShield.recipients,
        }));
        showToast(res.note, res.whatsappApiUsed ? 'success' : 'info');
        await speakText(
          res.whatsappApiUsed
            ? preferences.preferredLanguage === 'en'
              ? 'WhatsApp Business API accepted the request. Status will update once webhook confirms delivery.'
              : 'WhatsApp Business API ne request accept kar li hai. Delivery confirmation webhook se update hoga.'
            : preferences.preferredLanguage === 'en'
            ? 'Warning message prepared. Note that it was not sent via WhatsApp API automatically — copy or share it yourself.'
            : 'Warning message taiyar hai. Yeh automatically WhatsApp API se nahi bheja gaya hai — aap ise copy ya share kar sakte hain.'
        );
        return { ok: true, note: res.note };
      } catch (err) {
        const errData = (err as Error & { data?: { contactShield?: ContactShieldDraft } })?.data;
        if (errData?.contactShield) {
          setActiveContactShieldUpdater((prev) => ({
            ...errData.contactShield!,
            recipients: options?.targetRecipientIds?.length ? prev.recipients : errData.contactShield!.recipients,
          }));
        } else {
          setActiveContactShieldUpdater((prev) => ({ ...prev, deliveryStatus: 'failed' }));
        }
        const msg = (err as Error)?.message || 'WhatsApp API delivery failed.';
        showToast(msg, 'warning');
        return { ok: false, note: msg };
      } finally {
        contactShieldSendingRef.current = false;
      }
    },
    [
      isDemo,
      whatsappApiConfigured,
      contactShield,
      activeCase.id,
      setActiveContactShieldUpdater,
      showToast,
      speakText,
      preferences.preferredLanguage,
    ]
  );

  // --- DELETE / RESET ---
  const deleteActiveCase = useCallback(async () => {
    clearInMemorySessionToken();
    if (navigator.onLine) {
      await recoveryApi.deleteCase(activeCase.id).catch(() => {});
    }
    if (isDemo) {
      setDemoCase({ ...DEMO_SYNTHETIC_CASE, caseStatus: 'collecting' });
      setDemoEvidence([]);
      setDemoComplaints([]);
      setDemoCallAnalyses([]);
      setDemoContactShield({
        ...DEMO_CONTACT_SHIELD_DRAFT,
        deliveryStatus: 'preview',
        consentConfirmed: false,
      });
    } else {
      await clearOfflineCaseData(activeCase.id);
      const fresh = createFreshLiveCase();
      setLiveCase(fresh);
      setLiveEvidence([]);
      setLiveComplaints([]);
      setLiveCallAnalyses([]);
      setLiveContactShield(createFreshContactShield(fresh.id));
      setOfflineQueue([]);
    }
    setPendingEvidence(null);
    setWorkflowStep('capture');
    showToast('Current case and all associated evidence deleted.', 'info');
  }, [activeCase.id, isDemo, showToast]);

  const deleteAllAppData = useCallback(async () => {
    clearInMemorySessionToken();
    sttRef.current?.stopImmediate();
    ttsService.stop();
    if (navigator.onLine) {
      await recoveryApi.clearSession().catch(() => {});
    }
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem('recovery_shield_state_v1');
    window.localStorage.removeItem('recovery_shield_theme');
    window.localStorage.removeItem('recovery_shield_followups_v1');
    await clearOfflineCaseData();
    const fresh = createFreshLiveCase();
    setPreferences(DEFAULT_PREFERENCES);
    setLiveCase(fresh);
    setLiveEvidence([]);
    setLiveComplaints([]);
    setLiveCallAnalyses([]);
    setLiveContactShield(createFreshContactShield(fresh.id));
    setOfflineQueue([]);
    setDemoCase(DEMO_SYNTHETIC_CASE);
    setDemoEvidence(DEMO_SYNTHETIC_EVIDENCE);
    setDemoComplaints([]);
    setDemoCallAnalyses([]);
    setDemoContactShield(DEMO_CONTACT_SHIELD_DRAFT);
    setPendingEvidence(null);
    setPinFailedAttempts(0);
    setPinLockedUntil(null);
    setIsLocked(false);
    setDisguiseActive(false);
    setWorkflowStep('capture');
    showToast('All application data has been permanently erased.', 'info');
  }, [showToast]);

  const resetDemoCase = useCallback(() => {
    setDemoCase(DEMO_SYNTHETIC_CASE);
    setDemoEvidence(DEMO_SYNTHETIC_EVIDENCE);
    setDemoComplaints([]);
    setDemoCallAnalyses([]);
    setDemoContactShield(DEMO_CONTACT_SHIELD_DRAFT);
    setPendingEvidence(null);
    showToast('Synthetic Demo Case reset to initial state.', 'info');
  }, [showToast]);

  const clearPendingRoute = useCallback(() => setPendingRoute(null), []);

  const value: RecoveryContextValue = {
    preferences,
    isOnline,
    activeCase,
    evidenceList,
    complaints,
    callAnalyses,
    contactShield,
    offlineQueue,
    offlineTemplates,
    progress,
    dbSaveState,
    dbError,
    whatsappApiConfigured,
    whatsappStatus,
    workflowStep,
    setWorkflowStep,
    voiceState,
    isPaused,
    liveTranscript,
    lastSttProvider,
    assistantMessage,
    voiceError,
    ttsNotice,
    pendingEvidence,
    activeReadComplaintId,
    consentModalOpen,
    setConsentModalOpen,
    crisisModeActive,
    setCrisisModeActive,
    disguiseActive,
    activateDisguise,
    exitDisguise,
    isLocked,
    pinFailedAttempts,
    pinLockedUntil,
    unlockWithPin,
    toast,
    showToast,
    pendingRoute,
    clearPendingRoute,
    resolvedTheme,
    setTheme,
    toggleTheme,
    selectLanguage,
    completeOnboarding,
    setMode,
    updatePreferences,
    toggleMuteVoice,
    setPin,
    lockAppNow,
    grantRecordingConsent,
    updateCaseDetails,
    refreshFromDatabase,
    startListening,
    pauseListening,
    resumeListening,
    stopListening,
    cancelVoice,
    speakText,
    stopSpeaking,
    simulateDemoVoiceInput,
    submitTextUtterance,
    confirmPendingEvidence,
    discardPendingEvidence,
    updateEvidenceItem,
    deleteEvidenceItem,
    analyzeCallEntry,
    deleteCallEntry,
    syncOfflineQueue,
    generateAllComplaints,
    updateComplaintContent,
    updateComplaintStatus,
    deleteComplaintDraft,
    applyAiComplaintEdit,
    readComplaintAloud,
    confirmComplaintDraft,
    updateContactShield,
    regenerateContactShieldMessage,
    toggleRecipient,
    toggleRecipientOptIn,
    addCustomRecipient,
    removeRecipient,
    refreshWhatsappStatus,
    refreshContactShieldMessages,
    confirmContactShieldSend,
    deleteActiveCase,
    deleteAllAppData,
    resetDemoCase,
  };

  return <RecoveryContext.Provider value={value}>{children}</RecoveryContext.Provider>;
};

export function useRecovery() {
  const ctx = useContext(RecoveryContext);
  if (!ctx) throw new Error('useRecovery must be used inside RecoveryProvider');
  return ctx;
}
