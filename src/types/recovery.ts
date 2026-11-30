export type SupportedLanguage = 'hi' | 'hinglish' | 'ta' | 'te' | 'bn' | 'mr' | 'en';

export type VoiceState =
  | 'idle'
  | 'listening'
  | 'transcribing'
  | 'processing'
  | 'responding'
  | 'confirmation_required'
  | 'error';

export type GuidedWorkflowStep =
  | 'language'
  | 'capture'
  | 'transcript'
  | 'classification'
  | 'review'
  | 'generate'
  | 'save'
  | 'actions'
  | 'tracking';

export type DbSaveState = 'idle' | 'saving' | 'saved' | 'failed';

export type HarassmentCategory =
  | 'Abuse'
  | 'Threat'
  | 'Repeated calls'
  | 'Contact-shaming'
  | 'Photo blackmail'
  | 'Intimidation'
  | 'Payment pressure'
  | 'Other';

export type ThreatLevel = 'low' | 'medium' | 'high';

export type CaseStatus =
  | 'collecting'
  | 'draft_ready'
  | 'confirmed_ready'
  | 'submitted_simulated'
  | 'submitted_manual';

export type ComplaintType = 'rbi_sachet' | 'cyber_crime' | 'police';

export type ComplaintDraftStatus =
  | 'draft'
  | 'reviewed'
  | 'confirmed_ready'
  | 'simulated_submitted'
  | 'submitted_manual'
  | 'follow_up';

export type AppMode = 'live' | 'demo';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface RecoveryCase {
  id: string;
  caseTitle: string;
  loanAppName: string;
  complainantName: string;
  complainantContact?: string;
  complainantLocation?: string;
  caseStatus: CaseStatus;
  threatLevel: ThreatLevel;
  threatExplanation: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceItem {
  id: string;
  incidentId?: string;
  caseId: string;
  evidenceType: 'voice_account' | 'text_account' | 'audio_recording' | 'call_analysis';
  originalTranscript: string;
  editedTranscript: string;
  incidentCategories: HarassmentCategory[];
  incidentSummary: string;
  incidentDate: string;
  incidentTime: string;
  sourcePhoneNumbers: string[];
  missingInformation: string[];
  confidenceScore: number;
  needsConfirmation: boolean;
  threatLevel: ThreatLevel;
  explanation: string;
  analysisSource: 'ai' | 'demo_simulated' | 'manual_offline';
  audioDataUrl?: string;
  audioMimeType?: string;
  audioTitle?: string;
  callAnalysisId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ComplaintDraft {
  id: string;
  complaintNumber?: string;
  requestKey?: string;
  caseId: string;
  complaintType: ComplaintType;
  title: string;
  portalName: string;
  portalUrl: string;
  complaintContent: string;
  draftStatus: ComplaintDraftStatus;
  readBackCompleted: boolean;
  isSimulatedSubmission: boolean;
  linkedEvidenceIds?: string[];
  portalReferenceNumber?: string;
  disclaimer: string;
  createdAt: string;
  updatedAt: string;
}

export interface CallAnalysisRecord {
  id: string;
  incidentId: string;
  caseId: string;
  callerNumber: string;
  callDirection: 'incoming' | 'outgoing' | 'missed';
  callTimestamp: string;
  loanAppClaimed: string;
  transcriptOrNotes: string;
  riskLevel: ThreatLevel;
  riskScore: number;
  reasons: string[];
  uncertaintyNote: string;
  recommendedNextStep: string;
  audioTitle?: string;
  audioMimeType?: string;
  audioDataUrl?: string;
  linkedEvidenceId?: string;
  analysisSource: 'ai' | 'manual_offline';
  createdAt: string;
  updatedAt: string;
}

export interface ContactRecipient {
  id: string;
  name: string;
  relation: string;
  phoneMasked: string;
  selected: boolean;
  isSynthetic: boolean;
  optInConfirmed?: boolean;
}

export type ContactShieldMessageStatus =
  | 'sending'
  | 'accepted'
  | 'pending'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'not_sent_fallback';

export interface ContactShieldDeliveryRecord {
  id: string;
  recipientId: string;
  recipientName: string;
  phoneNumber: string;
  messageId?: string;
  idempotencyKey?: string;
  templateUsed?: string;
  status: ContactShieldMessageStatus;
  via: 'whatsapp_cloud_api' | 'manual_copy_fallback' | 'demo_simulation';
  error?: string;
  errorCode?: string;
  timestamp: string;
  statusUpdatedAt?: string;
}

export interface ContactShieldDraft {
  id: string;
  caseId: string;
  messageContent: string;
  recipients: ContactRecipient[];
  consentConfirmed: boolean;
  useTemplate?: boolean;
  idempotencyKey?: string;
  deliveryStatus:
    | 'preview'
    | 'sending'
    | 'accepted'
    | 'pending'
    | 'sent'
    | 'delivered'
    | 'failed'
    | 'simulated_sent';
  deliveryLogs?: ContactShieldDeliveryRecord[];
  sentAt?: string;
}

export interface FollowUpItem {
  id: string;
  complaintId: string;
  reminderDate: string;
  status: 'pending' | 'completed';
  notes: string;
}

export interface AnalysisResult {
  incident_category: HarassmentCategory[];
  incident_summary: string;
  threat_level: ThreatLevel;
  explanation: string;
  relevant_dates: string[];
  relevant_phone_numbers: string[];
  missing_information: string[];
  confidence_score: number;
  detected_loan_app: string;
  distress_detected: boolean;
  spoken_reply: string;
  follow_up_question?: string;
  detected_language?: SupportedLanguage;
}

export type VoiceIntentType =
  | 'report_incident'
  | 'write_complaint'
  | 'read_complaint'
  | 'edit_complaint'
  | 'contact_shield'
  | 'check_status'
  | 'human_help'
  | 'confirm_yes'
  | 'confirm_edit'
  | 'crisis_help'
  | 'unknown';

export interface VoiceIntentResult {
  intent: VoiceIntentType;
  spokenResponse: string;
  editInstruction?: string;
  targetComplaintType?: ComplaintType;
  confidence: number;
}

export interface UserPreferences {
  preferredLanguage: SupportedLanguage;
  languageSelected: boolean;
  textSize: 'normal' | 'large';
  highContrast: boolean;
  recordingConsentGranted: boolean;
  voiceTtsEnabled: boolean;
  useNeuralTtsFallback: boolean;
  ttsVoiceUri: string | null;
  ttsSpeed: number;
  pinHash: string | null;
  pinSalt: string | null;
  biometricEnabled: boolean;
  disguiseTitle: string;
  mode: AppMode;
  theme: ThemePreference;
}

export interface OfflineQueuedEvidence {
  id: string;
  transcript: string;
  evidenceType: 'voice_account' | 'text_account';
  createdAt: string;
}

export interface CaseProgressSummary {
  caseId: string;
  proofCollected: boolean;
  evidenceCount: number;
  complaintReady: boolean;
  complaintsReadyCount: number;
  complaintSent: boolean;
  sentType: 'none' | 'simulated' | 'manual_marked';
  statusSummaryHindi: string;
  statusSummaryEnglish: string;
}
