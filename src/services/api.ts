import {
  AnalysisResult,
  CallAnalysisRecord,
  CaseProgressSummary,
  ComplaintDraft,
  ComplaintDraftStatus,
  ComplaintType,
  ContactShieldDeliveryRecord,
  ContactShieldDraft,
  EvidenceItem,
  RecoveryCase,
  SupportedLanguage,
  VoiceIntentResult,
} from '../types/recovery.ts';

// Kept exclusively in JS memory (never written to localStorage/sessionStorage)
let inMemoryBearerToken: string | null = null;
let inMemoryTokenCaseId: string | null = null;

export function clearInMemorySessionToken(): void {
  inMemoryBearerToken = null;
  inMemoryTokenCaseId = null;
}

async function ensureBearerToken(caseId: string): Promise<string> {
  if (inMemoryBearerToken && inMemoryTokenCaseId === caseId) {
    return inMemoryBearerToken;
  }
  const session = await apiRequest<{ token: string; expiresAt: string; sub: string }>(
    '/api/auth/session',
    {
      method: 'POST',
      body: JSON.stringify({ caseId }),
    }
  );
  inMemoryBearerToken = session.token;
  inMemoryTokenCaseId = caseId;
  return session.token;
}

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
      data?: unknown;
    };
    err.status = res.status;
    err.code = data?.code;
    err.data = data;
    throw err;
  }
  return data as T;
}

export const recoveryApi = {
  health: () =>
    apiRequest<{
      status: string;
      aiConfigured: boolean;
      whatsappConfigured: boolean;
      dbReady: boolean;
    }>('/api/health'),

  getPortalsStatus: () =>
    apiRequest<{
      checkedAt: string;
      cached: boolean;
      portals: Array<{
        id: string;
        name: string;
        url: string;
        reachable: boolean;
        statusCode: number | null;
        latencyMs: number;
      }>;
    }>('/api/portals/status'),

  loadWorkspace: (caseId?: string) =>
    apiRequest<{
      cases: RecoveryCase[];
      latestCase: RecoveryCase | null;
      evidence: EvidenceItem[];
      complaints: ComplaintDraft[];
      callAnalyses: CallAnalysisRecord[];
      contactShield: ContactShieldDraft | null;
    }>(caseId ? `/api/cases?caseId=${encodeURIComponent(caseId)}` : '/api/cases'),

  upsertCase: (caseData: RecoveryCase) =>
    apiRequest<{ case: RecoveryCase; saved: boolean }>('/api/cases', {
      method: 'POST',
      body: JSON.stringify(caseData),
    }),

  getCaseProgress: (caseId: string) =>
    apiRequest<CaseProgressSummary>(`/api/cases/${encodeURIComponent(caseId)}/progress`),

  deleteCase: (caseId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/cases/${encodeURIComponent(caseId)}`, {
      method: 'DELETE',
    }),

  clearSession: () =>
    apiRequest<{ cleared: boolean }>('/api/session/all', {
      method: 'DELETE',
    }),

  listEvidence: (caseId?: string) =>
    apiRequest<{ evidence: EvidenceItem[]; offlineCached?: boolean }>(
      caseId ? `/api/evidence?caseId=${encodeURIComponent(caseId)}` : '/api/evidence'
    ),

  saveEvidence: (evidence: EvidenceItem) =>
    apiRequest<{ evidence: EvidenceItem; saved: boolean }>('/api/evidence', {
      method: 'POST',
      body: JSON.stringify(evidence),
    }),

  patchEvidence: (
    id: string,
    patch: {
      audioTitle?: string;
      editedTranscript?: string;
      incidentDate?: string;
      incidentTime?: string;
    }
  ) =>
    apiRequest<{ evidence: EvidenceItem; saved: boolean }>(
      `/api/evidence/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  deleteEvidence: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/evidence/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  analyzeEvidence: (params: {
    transcript: string;
    language: SupportedLanguage;
    existingLoanApp?: string;
  }) =>
    apiRequest<{ analysis: AnalysisResult; latencyMs: number }>('/api/evidence/analyze', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  analyzeCall: (params: {
    caseId: string;
    callerNumber: string;
    callDirection: 'incoming' | 'outgoing' | 'missed';
    callTimestamp: string;
    loanAppClaimed?: string;
    transcriptOrNotes?: string;
    audioBase64?: string;
    audioMimeType?: string;
    audioTitle?: string;
    language: SupportedLanguage;
    saveToEvidence?: boolean;
  }) =>
    apiRequest<{
      callAnalysis: CallAnalysisRecord;
      evidence: EvidenceItem | null;
      saved: boolean;
    }>('/api/calls/analyze', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  deleteCallAnalysis: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/calls/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  generateComplaints: (params: {
    caseData: RecoveryCase;
    evidenceList: EvidenceItem[];
    language: SupportedLanguage;
    requestKey?: string;
  }) =>
    apiRequest<{
      complaints: ComplaintDraft[];
      saved: boolean;
      deduplicated?: boolean;
      latencyMs: number;
    }>('/api/complaints/generate', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  saveComplaint: (draft: ComplaintDraft) =>
    apiRequest<{ complaint: ComplaintDraft; saved: boolean }>('/api/complaints', {
      method: 'POST',
      body: JSON.stringify(draft),
    }),

  patchComplaint: (
    id: string,
    params: {
      complaintContent?: string;
      aiEditInstruction?: string;
      complaintType?: ComplaintType;
      language?: SupportedLanguage;
      currentDraft?: ComplaintDraft;
      draftStatus?: ComplaintDraftStatus;
      portalReferenceNumber?: string;
    }
  ) =>
    apiRequest<{ complaint: ComplaintDraft; saved?: boolean; spokenConfirmation?: string }>(
      `/api/complaints/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(params),
      }
    ),

  confirmComplaint: (
    id: string,
    params: {
      action: 'review' | 'confirm' | 'simulate_submit' | 'submitted_manual';
      readBackCompleted?: boolean;
      currentDraft?: ComplaintDraft;
      portalReferenceNumber?: string;
    }
  ) =>
    apiRequest<{ complaint?: ComplaintDraft; saved?: boolean; confirmed?: boolean }>(
      `/api/complaints/${encodeURIComponent(id)}/confirm`,
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    ),

  deleteComplaint: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/complaints/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getContactShieldStatus: () =>
    apiRequest<{
      whatsappApiConfigured: boolean;
      apiVersion: string;
      templateConfigured: boolean;
      templateName: string | null;
      templateLang: string;
      webhookVerifyConfigured: boolean;
      webhookSignatureConfigured: boolean;
      note: string;
    }>('/api/contact-shield/status'),

  getContactShieldMessages: async (caseId: string) => {
    const token = await ensureBearerToken(caseId);
    return apiRequest<{
      messages: ContactShieldDeliveryRecord[];
      contactShield: ContactShieldDraft | null;
    }>(`/api/contact-shield/messages?caseId=${encodeURIComponent(caseId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  previewContactShield: (params: {
    loanAppName: string;
    language: SupportedLanguage;
    customNote?: string;
  }) =>
    apiRequest<{ message: string; spokenResponse: string }>('/api/contact-shield/preview', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  sendContactShield: async (params: {
    draft: ContactShieldDraft;
    consentConfirmed: boolean;
    idempotencyKey: string;
    useTemplate?: boolean;
  }) => {
    const token = await ensureBearerToken(params.draft.caseId || 'active-case');
    return apiRequest<{
      contactShield: ContactShieldDraft;
      whatsappApiUsed: boolean;
      simulated: boolean;
      deduplicated?: boolean;
      note: string;
    }>('/api/contact-shield/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(params),
    });
  },

  confirmContactShield: async (params: {
    draft: ContactShieldDraft;
    consentConfirmed: boolean;
    deliveryMode: 'whatsapp_api' | 'manual_fallback' | 'demo';
    idempotencyKey?: string;
  }) => {
    const headers: Record<string, string> = {};
    if (params.deliveryMode === 'whatsapp_api') {
      const token = await ensureBearerToken(params.draft.caseId || 'active-case');
      headers.Authorization = `Bearer ${token}`;
    }
    return apiRequest<{
      contactShield: ContactShieldDraft;
      whatsappApiUsed: boolean;
      simulated: boolean;
      deduplicated?: boolean;
      note: string;
    }>('/api/contact-shield/confirm', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
  },

  transcribeAudio: (params: {
    audioBase64: string;
    mimeType: string;
    language: SupportedLanguage;
  }) =>
    apiRequest<{ transcript: string; provider: string; latencyMs: number }>(
      '/api/voice/transcribe',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    ),

  classifyIntent: (params: {
    utterance: string;
    language: SupportedLanguage;
    caseSummary: string;
  }) =>
    apiRequest<VoiceIntentResult>('/api/voice/intent', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  synthesizeTts: (
    params: { text: string; language: SupportedLanguage; voiceName?: string },
    signal?: AbortSignal
  ) =>
    apiRequest<{ audioBase64: string; mimeType: string }>('/api/voice/tts', {
      method: 'POST',
      body: JSON.stringify(params),
      signal,
    }),
};
