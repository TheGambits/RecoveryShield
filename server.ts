import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  analyzeCallDetailsAI,
  analyzeHarassmentTranscript,
  classifyVoiceIntentAI,
  editComplaintWithAI,
  generateComplaintDraftsAI,
  generateContactShieldMessageAI,
  synthesizeSpeechWithGemini,
  transcribeAudioWithGemini,
} from './server/geminiService.ts';
import { serverStore } from './server/store.ts';
import {
  createSessionToken,
  dispatchWhatsappCloudMessage,
  getPublicWhatsappStatus,
  isWhatsappConfigured,
  normalizePhoneForWhatsapp,
  processWhatsappWebhookPayload,
  verifySessionToken,
  verifyWebhookChallenge,
  verifyWebhookSignature,
} from './server/whatsappService.ts';
import { CORE_COMPLAINT_TEMPLATES_BUNDLE } from './src/data/complaintTemplates.ts';
import type {
  CallAnalysisRecord,
  CaseProgressSummary,
  ComplaintDraft,
  ContactShieldDeliveryRecord,
  ContactShieldDraft,
  EvidenceItem,
  RecoveryCase,
  SupportedLanguage,
} from './src/types/recovery.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_LANGUAGES = new Set<SupportedLanguage>([
  'hi',
  'hinglish',
  'ta',
  'te',
  'bn',
  'mr',
  'en',
]);

function sanitizeLang(value: unknown): SupportedLanguage {
  if (typeof value === 'string' && VALID_LANGUAGES.has(value as SupportedLanguage)) {
    return value as SupportedLanguage;
  }
  return 'hinglish';
}

function generateIncidentCode(prefix = 'INC'): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${datePart}-${randPart}`;
}

function handleApiError(res: Response, error: unknown, fallbackMessage: string) {
  const err = error as Error & { statusCode?: number; status?: number; code?: string };
  console.error('[RecoveryShield API Error]', err?.message || err);
  const status =
    err?.statusCode || (err?.status && err.status >= 400 && err.status < 600 ? err.status : 502);
  res.status(status).json({
    error: err?.message || fallbackMessage,
    code: err?.code || 'AI_SERVICE_ERROR',
  });
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  // Bounded JSON limit (supports base64 audio fallback up to ~12MB) + rawBody capture for Meta webhook HMAC
  app.use(
    express.json({
      limit: '16mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // --- SESSION AUTH (Server-signed Bearer token for protected messaging routes) ---
  app.post('/api/auth/session', (req: Request, res: Response) => {
    const origin = req.headers.origin;
    const expectedHost = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
    if (origin && expectedHost) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== expectedHost) {
          return res.status(403).json({ error: 'Origin mismatch.' });
        }
      } catch {
        return res.status(403).json({ error: 'Invalid Origin header.' });
      }
    }
    const { caseId } = req.body || {};
    const safeCaseId =
      typeof caseId === 'string' && caseId.trim().length > 0
        ? caseId.trim().slice(0, 120)
        : 'active-case';
    const session = createSessionToken(safeCaseId);
    return res.json(session);
  });

  // Health & Capability status
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      whatsappConfigured: isWhatsappConfigured(),
      dbReady: true,
      timestamp: new Date().toISOString(),
    });
  });

  // Live reachability check for official Indian government reporting portals (60s cache)
  const PORTAL_TARGETS = [
    { id: 'rbi_sachet', name: 'RBI Sachet Portal', url: 'https://sachet.rbi.org.in' },
    { id: 'rbi_cms', name: 'RBI Ombudsman CMS', url: 'https://cms.rbi.org.in' },
    { id: 'cyber_crime', name: 'National Cyber Crime Portal', url: 'https://cybercrime.gov.in' },
    { id: 'police', name: 'Digital Police Portal', url: 'https://digitalpolice.gov.in' },
  ];
  let cachedPortalsCheck: {
    checkedAt: number;
    portals: Array<{
      id: string;
      name: string;
      url: string;
      reachable: boolean;
      statusCode: number | null;
      latencyMs: number;
    }>;
  } | null = null;

  app.get('/api/portals/status', async (_req: Request, res: Response) => {
    const now = Date.now();
    if (cachedPortalsCheck && now - cachedPortalsCheck.checkedAt < 60_000) {
      return res.json({
        checkedAt: new Date(cachedPortalsCheck.checkedAt).toISOString(),
        cached: true,
        portals: cachedPortalsCheck.portals,
      });
    }

    const results = await Promise.all(
      PORTAL_TARGETS.map(async (target) => {
        const started = Date.now();
        try {
          const response = await fetch(target.url, {
            method: 'HEAD',
            signal: AbortSignal.timeout(3500),
            redirect: 'follow',
          });
          return {
            ...target,
            reachable: response.status > 0 && response.status < 500,
            statusCode: response.status,
            latencyMs: Date.now() - started,
          };
        } catch {
          try {
            const fallback = await fetch(target.url, {
              method: 'GET',
              signal: AbortSignal.timeout(3500),
              redirect: 'follow',
            });
            return {
              ...target,
              reachable: fallback.status > 0 && fallback.status < 500,
              statusCode: fallback.status,
              latencyMs: Date.now() - started,
            };
          } catch {
            return {
              ...target,
              reachable: false,
              statusCode: null,
              latencyMs: Date.now() - started,
            };
          }
        }
      })
    );

    cachedPortalsCheck = { checkedAt: now, portals: results };
    return res.json({
      checkedAt: new Date(now).toISOString(),
      cached: false,
      portals: results,
    });
  });

  // --- CASES ---
  app.get('/api/cases', (req: Request, res: Response) => {
    const includeDemo = req.query.includeDemo === 'true';
    const cases = serverStore.listCases(includeDemo);
    const activeCaseId =
      typeof req.query.caseId === 'string' && req.query.caseId.trim()
        ? req.query.caseId.trim()
        : cases[0]?.id;

    const latestCase = activeCaseId
      ? serverStore.getCase(activeCaseId) || cases[0] || null
      : null;

    if (!latestCase) {
      return res.json({
        cases: [],
        latestCase: null,
        evidence: [],
        complaints: [],
        callAnalyses: [],
        contactShield: null,
      });
    }

    return res.json({
      cases,
      latestCase,
      evidence: serverStore.getEvidenceForCase(latestCase.id),
      complaints: serverStore.getComplaintsForCase(latestCase.id),
      callAnalyses: serverStore.getCallsForCase(latestCase.id),
      contactShield: serverStore.getContactShieldForCase(latestCase.id) || null,
    });
  });

  app.post('/api/cases', (req: Request, res: Response) => {
    const body = req.body as Partial<RecoveryCase>;
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ error: 'Invalid case payload.' });
    }
    const now = new Date().toISOString();
    const id =
      typeof body.id === 'string' && body.id.trim().length > 0
        ? body.id.trim()
        : `case-${Date.now()}`;
    const record: RecoveryCase = {
      id,
      caseTitle:
        typeof body.caseTitle === 'string' && body.caseTitle.trim()
          ? body.caseTitle.trim().slice(0, 180)
          : 'My Safety & Evidence Case',
      loanAppName:
        typeof body.loanAppName === 'string' ? body.loanAppName.trim().slice(0, 120) : '',
      complainantName:
        typeof body.complainantName === 'string' ? body.complainantName.trim().slice(0, 120) : '',
      complainantContact:
        typeof body.complainantContact === 'string'
          ? body.complainantContact.trim().slice(0, 120)
          : '',
      complainantLocation:
        typeof body.complainantLocation === 'string'
          ? body.complainantLocation.trim().slice(0, 120)
          : '',
      caseStatus: body.caseStatus || 'collecting',
      threatLevel: body.threatLevel || 'low',
      threatExplanation:
        typeof body.threatExplanation === 'string' ? body.threatExplanation.slice(0, 400) : '',
      isDemo: Boolean(body.isDemo),
      createdAt: body.createdAt || now,
      updatedAt: now,
    };
    serverStore.upsertCase(record);
    return res.status(201).json({ case: record, saved: true });
  });

  app.get('/api/cases/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const found = serverStore.getCase(id);
    if (!found) {
      return res.status(404).json({ error: 'Case not found in persistent database.' });
    }
    return res.json({
      case: found,
      evidence: serverStore.getEvidenceForCase(id),
      complaints: serverStore.getComplaintsForCase(id),
      callAnalyses: serverStore.getCallsForCase(id),
      contactShield: serverStore.getContactShieldForCase(id) || null,
    });
  });

  app.get('/api/cases/:id/progress', (req: Request, res: Response) => {
    const id = req.params.id;
    const found = serverStore.getCase(id);
    const evidence = serverStore.getEvidenceForCase(id);
    const complaints = serverStore.getComplaintsForCase(id);

    const proofCollected = evidence.length > 0;
    const complaintReady = complaints.length > 0;
    const simulatedSent = complaints.some((c) => c.draftStatus === 'simulated_submitted');
    const manualSent =
      found?.caseStatus === 'submitted_manual' ||
      complaints.some((c) => c.draftStatus === 'submitted_manual');

    let statusSummaryHindi =
      'Abhi tak koi evidence save nahi hua hai. Aap bolkar ya type karke apni baat shuru kar sakte hain.';
    let statusSummaryEnglish =
      'No evidence has been saved yet. You can speak or type your account to begin.';

    if (simulatedSent) {
      statusSummaryHindi =
        'Demo Mode: Aapki complaint ka simulated submission record hai. Real portal par official submission aap khud review karke kar sakte hain.';
      statusSummaryEnglish =
        'Demo Mode: A simulated submission was recorded. For real cases, please review and submit on the official portal.';
    } else if (manualSent) {
      statusSummaryHindi =
        'Aapne is complaint ko official portal par submit mark kiya hai. Aap apne evidence aur drafts kabhi bhi dekh sakte hain.';
      statusSummaryEnglish =
        'You marked this complaint as submitted on the official portal. Your evidence and drafts remain accessible anytime.';
    } else if (complaintReady) {
      statusSummaryHindi =
        'Aapki complaint ka draft database mein save hai. Abhi tak official submission confirm nahi hua hai.';
      statusSummaryEnglish =
        'Your complaint draft is saved in the database. Official submission has not been confirmed yet.';
    } else if (proofCollected) {
      statusSummaryHindi =
        'Aapka evidence timeline mein save hai. Ab aap "Complaint likho" bolkar complaint drafts taiyar kar sakte hain.';
      statusSummaryEnglish =
        'Your evidence is saved in the timeline. Say "Write complaint" to prepare complaint drafts.';
    }

    const progress: CaseProgressSummary = {
      caseId: id,
      proofCollected,
      evidenceCount: evidence.length,
      complaintReady,
      complaintsReadyCount: complaints.length,
      complaintSent: simulatedSent || manualSent,
      sentType: simulatedSent ? 'simulated' : manualSent ? 'manual_marked' : 'none',
      statusSummaryHindi,
      statusSummaryEnglish,
    };

    return res.json(progress);
  });

  app.delete('/api/cases/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const deleted = serverStore.deleteCase(id);
    return res.json({ deleted, id });
  });

  app.delete('/api/session/all', (_req: Request, res: Response) => {
    serverStore.clearAll();
    return res.json({ cleared: true });
  });

  // --- EVIDENCE ---
  app.get('/api/evidence', (req: Request, res: Response) => {
    const caseId = typeof req.query.caseId === 'string' ? req.query.caseId.trim() : '';
    if (caseId) {
      return res.json({ evidence: serverStore.getEvidenceForCase(caseId) });
    }
    const cases = serverStore.listCases(false);
    const evidence = cases.flatMap((c) => serverStore.getEvidenceForCase(c.id));
    return res.json({ evidence });
  });

  app.post('/api/evidence', (req: Request, res: Response) => {
    const body = req.body as Partial<EvidenceItem>;
    if (!body || typeof body.editedTranscript !== 'string' || !body.editedTranscript.trim()) {
      return res.status(400).json({ error: 'Transcript is required to save evidence.' });
    }
    const now = new Date().toISOString();
    const caseId =
      typeof body.caseId === 'string' && body.caseId ? body.caseId : 'active-case';

    // Ensure parent case exists if missing
    if (!serverStore.getCase(caseId)) {
      serverStore.upsertCase({
        id: caseId,
        caseTitle: 'My Safety & Evidence Case',
        loanAppName: '',
        complainantName: '',
        caseStatus: 'collecting',
        threatLevel: body.threatLevel || 'medium',
        threatExplanation: 'Incident recorded in Evidence Timeline.',
        isDemo: false,
        createdAt: now,
        updatedAt: now,
      });
    }

    const item: EvidenceItem = {
      id: typeof body.id === 'string' && body.id ? body.id : `ev-${Date.now()}`,
      incidentId:
        typeof body.incidentId === 'string' && body.incidentId
          ? body.incidentId
          : generateIncidentCode('INC'),
      caseId,
      evidenceType: body.evidenceType || 'voice_account',
      originalTranscript: (body.originalTranscript || body.editedTranscript).slice(0, 6000),
      editedTranscript: body.editedTranscript.slice(0, 6000),
      incidentCategories:
        Array.isArray(body.incidentCategories) && body.incidentCategories.length > 0
          ? body.incidentCategories
          : ['Other'],
      incidentSummary: (body.incidentSummary || body.editedTranscript.slice(0, 180)).slice(0, 600),
      incidentDate: body.incidentDate || now.slice(0, 10),
      incidentTime:
        body.incidentTime ||
        new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      sourcePhoneNumbers: Array.isArray(body.sourcePhoneNumbers)
        ? body.sourcePhoneNumbers.slice(0, 10)
        : [],
      missingInformation: Array.isArray(body.missingInformation)
        ? body.missingInformation.slice(0, 10)
        : [],
      confidenceScore: typeof body.confidenceScore === 'number' ? body.confidenceScore : 0.75,
      needsConfirmation: Boolean(body.needsConfirmation),
      threatLevel: body.threatLevel || 'medium',
      explanation: body.explanation || 'Reported harassment recorded for your timeline.',
      analysisSource: body.analysisSource || 'ai',
      audioDataUrl:
        typeof body.audioDataUrl === 'string' && body.audioDataUrl.startsWith('data:audio/')
          ? body.audioDataUrl.slice(0, 8_000_000)
          : undefined,
      audioMimeType: typeof body.audioMimeType === 'string' ? body.audioMimeType.slice(0, 60) : undefined,
      audioTitle: typeof body.audioTitle === 'string' ? body.audioTitle.trim().slice(0, 120) : undefined,
      callAnalysisId: typeof body.callAnalysisId === 'string' ? body.callAnalysisId : undefined,
      createdAt: body.createdAt || now,
      updatedAt: now,
    };
    serverStore.saveEvidence(item);
    return res.status(201).json({ evidence: item, saved: true });
  });

  app.patch('/api/evidence/:id', (req: Request, res: Response) => {
    const existing = serverStore.getEvidence(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Evidence record not found.' });
    }
    const { audioTitle, editedTranscript, incidentDate, incidentTime } = req.body || {};
    const updated: EvidenceItem = {
      ...existing,
      audioTitle:
        typeof audioTitle === 'string' ? audioTitle.trim().slice(0, 120) : existing.audioTitle,
      editedTranscript:
        typeof editedTranscript === 'string' && editedTranscript.trim()
          ? editedTranscript.trim().slice(0, 6000)
          : existing.editedTranscript,
      incidentDate:
        typeof incidentDate === 'string' && incidentDate.trim()
          ? incidentDate.trim().slice(0, 30)
          : existing.incidentDate,
      incidentTime:
        typeof incidentTime === 'string' && incidentTime.trim()
          ? incidentTime.trim().slice(0, 30)
          : existing.incidentTime,
      updatedAt: new Date().toISOString(),
    };
    serverStore.saveEvidence(updated);
    return res.json({ evidence: updated, saved: true });
  });

  app.delete('/api/evidence/:id', (req: Request, res: Response) => {
    const deleted = serverStore.deleteEvidence(req.params.id);
    return res.json({ deleted, id: req.params.id });
  });

  app.post('/api/evidence/analyze', async (req: Request, res: Response) => {
    const { transcript, language, existingLoanApp } = req.body || {};
    if (typeof transcript !== 'string' || transcript.trim().length < 3) {
      return res.status(400).json({ error: 'Please provide a spoken or typed account to analyze.' });
    }
    if (transcript.length > 5000) {
      return res.status(400).json({ error: 'Transcript exceeds maximum length of 5000 characters.' });
    }

    try {
      const startedAt = Date.now();
      const analysis = await analyzeHarassmentTranscript({
        transcript: transcript.trim(),
        language: sanitizeLang(language),
        existingLoanApp:
          typeof existingLoanApp === 'string' ? existingLoanApp.trim().slice(0, 120) : '',
      });
      return res.json({
        analysis,
        latencyMs: Date.now() - startedAt,
      });
    } catch (error) {
      return handleApiError(res, error, 'Could not analyze transcript right now.');
    }
  });

  // --- CALL ANALYZER & AUDIO EVIDENCE ---
  app.get('/api/calls', (req: Request, res: Response) => {
    const caseId = typeof req.query.caseId === 'string' ? req.query.caseId : '';
    if (!caseId) {
      return res.status(400).json({ error: 'caseId query parameter is required.' });
    }
    return res.json({ calls: serverStore.getCallsForCase(caseId) });
  });

  app.post('/api/calls/analyze', async (req: Request, res: Response) => {
    const {
      caseId,
      callerNumber,
      callDirection,
      callTimestamp,
      loanAppClaimed,
      transcriptOrNotes,
      audioBase64,
      audioMimeType,
      audioTitle,
      language,
      saveToEvidence,
    } = req.body || {};

    const cleanNotes = typeof transcriptOrNotes === 'string' ? transcriptOrNotes.trim() : '';
    const hasAudio = typeof audioBase64 === 'string' && audioBase64.length > 20;

    if (!cleanNotes && !hasAudio) {
      return res
        .status(400)
        .json({ error: 'Provide call notes/transcript or upload/record an audio clip to analyze.' });
    }

    const safeLang = sanitizeLang(language);
    const allowedMimes = [
      'audio/webm',
      'audio/mp4',
      'audio/x-m4a',
      'audio/m4a',
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/wave',
      'audio/x-wav',
      'audio/ogg',
      'audio/aac',
      'audio/flac',
    ];
    const safeMime =
      typeof audioMimeType === 'string' && allowedMimes.some((m) => audioMimeType.toLowerCase().startsWith(m))
        ? audioMimeType.split(';')[0]
        : 'audio/webm';

    try {
      let resolvedTranscript = cleanNotes;
      if (hasAudio && !resolvedTranscript) {
        resolvedTranscript = await transcribeAudioWithGemini({
          base64Audio: audioBase64,
          mimeType: safeMime,
          language: safeLang,
        });
      }

      if (!resolvedTranscript || resolvedTranscript.trim().length < 2) {
        return res.status(422).json({
          error: 'Could not extract clear speech from the audio. Please add brief call notes and retry.',
        });
      }

      const aiRisk = await analyzeCallDetailsAI({
        callerNumber: typeof callerNumber === 'string' ? callerNumber.trim().slice(0, 40) : '',
        loanAppClaimed: typeof loanAppClaimed === 'string' ? loanAppClaimed.trim().slice(0, 120) : '',
        transcriptOrNotes: resolvedTranscript.slice(0, 4000),
        language: safeLang,
      });

      const now = new Date().toISOString();
      const targetCaseId = typeof caseId === 'string' && caseId ? caseId : 'active-case';
      const incidentId = generateIncidentCode('CALL');
      const callId = `call-${Date.now()}`;

      let linkedEvidenceId: string | undefined;
      let createdEvidence: EvidenceItem | undefined;

      if (saveToEvidence !== false) {
        linkedEvidenceId = `ev-call-${Date.now()}`;
        const safeDataUrl =
          hasAudio && audioBase64.length < 7_000_000
            ? `data:${safeMime};base64,${audioBase64}`
            : undefined;

        createdEvidence = {
          id: linkedEvidenceId,
          incidentId,
          caseId: targetCaseId,
          evidenceType: hasAudio ? 'audio_recording' : 'call_analysis',
          originalTranscript: resolvedTranscript.slice(0, 6000),
          editedTranscript: resolvedTranscript.slice(0, 6000),
          incidentCategories:
            aiRisk.riskLevel === 'high'
              ? ['Threat', 'Intimidation']
              : aiRisk.riskLevel === 'medium'
              ? ['Payment pressure', 'Repeated calls']
              : ['Other'],
          incidentSummary: `Call analysis (${callerNumber || 'Unknown number'}): ${aiRisk.reasons[0] || resolvedTranscript.slice(0, 120)}`,
          incidentDate: (callTimestamp || now).slice(0, 10),
          incidentTime: new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          sourcePhoneNumbers: callerNumber ? [String(callerNumber).trim()] : [],
          missingInformation: [],
          confidenceScore: Math.max(0.55, Math.min(0.95, aiRisk.riskScore / 100)),
          needsConfirmation: aiRisk.riskScore < 65,
          threatLevel: aiRisk.riskLevel,
          explanation: `${aiRisk.reasons.join(' ')} (${aiRisk.uncertaintyNote})`,
          analysisSource: 'ai',
          audioDataUrl: safeDataUrl,
          audioMimeType: hasAudio ? safeMime : undefined,
          audioTitle:
            typeof audioTitle === 'string' && audioTitle.trim()
              ? audioTitle.trim().slice(0, 120)
              : hasAudio
              ? `Call Recording ${incidentId}`
              : undefined,
          callAnalysisId: callId,
          createdAt: now,
          updatedAt: now,
        };
        serverStore.saveEvidence(createdEvidence);
      }

      const record: CallAnalysisRecord = {
        id: callId,
        incidentId,
        caseId: targetCaseId,
        callerNumber: typeof callerNumber === 'string' ? callerNumber.trim().slice(0, 40) : 'Unknown',
        callDirection:
          callDirection === 'outgoing' || callDirection === 'missed' ? callDirection : 'incoming',
        callTimestamp: typeof callTimestamp === 'string' && callTimestamp ? callTimestamp : now,
        loanAppClaimed:
          typeof loanAppClaimed === 'string' ? loanAppClaimed.trim().slice(0, 120) : '',
        transcriptOrNotes: resolvedTranscript.slice(0, 4000),
        riskLevel: aiRisk.riskLevel,
        riskScore: aiRisk.riskScore,
        reasons: aiRisk.reasons,
        uncertaintyNote: aiRisk.uncertaintyNote,
        recommendedNextStep: aiRisk.recommendedNextStep,
        audioTitle:
          typeof audioTitle === 'string' && audioTitle.trim()
            ? audioTitle.trim().slice(0, 120)
            : hasAudio
            ? `Call Recording ${incidentId}`
            : undefined,
        audioMimeType: hasAudio ? safeMime : undefined,
        audioDataUrl:
          hasAudio && audioBase64.length < 7_000_000
            ? `data:${safeMime};base64,${audioBase64}`
            : undefined,
        linkedEvidenceId,
        analysisSource: 'ai',
        createdAt: now,
        updatedAt: now,
      };

      serverStore.saveCallAnalysis(record);
      return res.status(201).json({
        callAnalysis: record,
        evidence: createdEvidence || null,
        saved: true,
      });
    } catch (error) {
      return handleApiError(res, error, 'Could not analyze call details right now.');
    }
  });

  app.delete('/api/calls/:id', (req: Request, res: Response) => {
    const deleted = serverStore.deleteCallAnalysis(req.params.id);
    return res.json({ deleted, id: req.params.id });
  });

  // --- COMPLAINTS ---
  app.get('/api/templates/complaints', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.json(CORE_COMPLAINT_TEMPLATES_BUNDLE);
  });

  app.get('/api/complaints', (req: Request, res: Response) => {
    const caseId = typeof req.query.caseId === 'string' ? req.query.caseId.trim() : '';
    const complaints = caseId
      ? serverStore.getComplaintsForCase(caseId)
      : serverStore.listAllComplaints();
    return res.json({ complaints });
  });

  app.post('/api/complaints/generate', async (req: Request, res: Response) => {
    const { caseData, evidenceList, language, requestKey } = req.body || {};
    if (!caseData || typeof caseData !== 'object') {
      return res.status(400).json({ error: 'Case data is required to generate complaint drafts.' });
    }
    const safeEvidence: EvidenceItem[] = Array.isArray(evidenceList) ? evidenceList.slice(0, 25) : [];
    const safeCaseId = typeof caseData.id === 'string' && caseData.id ? caseData.id : 'active-case';
    const cleanReqKey =
      typeof requestKey === 'string' && requestKey.trim()
        ? requestKey.trim().slice(0, 80)
        : undefined;

    // Duplicate prevention: if same requestKey already completed, return saved DB drafts
    if (cleanReqKey) {
      const existingBatch = serverStore.findComplaintsByRequestKey(safeCaseId, cleanReqKey);
      if (existingBatch.length >= 3) {
        return res.json({
          complaints: existingBatch,
          deduplicated: true,
          saved: true,
          latencyMs: 0,
        });
      }
    }

    try {
      const startedAt = Date.now();
      serverStore.upsertCase({
        ...caseData,
        id: safeCaseId,
        updatedAt: new Date().toISOString(),
      });
      const drafts = await generateComplaintDraftsAI({
        caseData,
        evidenceList: safeEvidence,
        language: sanitizeLang(language),
        requestKey: cleanReqKey,
      });
      const savedDrafts = drafts.map((d) => serverStore.saveComplaint(d));
      return res.json({
        complaints: savedDrafts,
        saved: true,
        latencyMs: Date.now() - startedAt,
      });
    } catch (error) {
      return handleApiError(res, error, 'Could not generate AI complaint drafts.');
    }
  });

  app.post('/api/complaints', (req: Request, res: Response) => {
    const draft = req.body as Partial<ComplaintDraft>;
    if (!draft || typeof draft.complaintContent !== 'string' || !draft.complaintContent.trim()) {
      return res.status(400).json({ error: 'Complaint draft content is required.' });
    }
    const now = new Date().toISOString();
    const record: ComplaintDraft = {
      id: draft.id || `comp-${draft.complaintType || 'custom'}-${Date.now()}`,
      complaintNumber: draft.complaintNumber || generateIncidentCode('CMP'),
      requestKey: draft.requestKey,
      caseId: draft.caseId || 'active-case',
      complaintType: draft.complaintType || 'cyber_crime',
      title: draft.title || 'Formal Complaint Draft',
      portalName: draft.portalName || 'Official Portal',
      portalUrl: draft.portalUrl || 'https://cybercrime.gov.in',
      complaintContent: draft.complaintContent.slice(0, 16000),
      draftStatus: draft.draftStatus || 'draft',
      readBackCompleted: Boolean(draft.readBackCompleted),
      isSimulatedSubmission: Boolean(draft.isSimulatedSubmission),
      linkedEvidenceIds: Array.isArray(draft.linkedEvidenceIds) ? draft.linkedEvidenceIds : [],
      portalReferenceNumber: draft.portalReferenceNumber || '',
      disclaimer:
        draft.disclaimer ||
        'Recovery Shield helps prepare complaint drafts. It is not a legal service and does not provide legal advice.',
      createdAt: draft.createdAt || now,
      updatedAt: now,
    };
    const saved = serverStore.saveComplaint(record);
    return res.status(201).json({ complaint: saved, saved: true });
  });

  app.get('/api/complaints/:id', (req: Request, res: Response) => {
    const draft = serverStore.getComplaint(req.params.id);
    if (!draft) {
      return res.status(404).json({ error: 'Complaint draft not found.' });
    }
    return res.json({ complaint: draft });
  });

  app.patch('/api/complaints/:id', async (req: Request, res: Response) => {
    const { id } = req.params;
    const {
      complaintContent,
      aiEditInstruction,
      complaintType,
      language,
      currentDraft,
      draftStatus,
      portalReferenceNumber,
    } = req.body || {};

    const existing = serverStore.getComplaint(id) || (currentDraft as ComplaintDraft | undefined);
    const now = new Date().toISOString();

    if (typeof aiEditInstruction === 'string' && aiEditInstruction.trim().length > 0) {
      const baseText =
        typeof complaintContent === 'string' && complaintContent.trim()
          ? complaintContent
          : existing?.complaintContent || '';
      if (!baseText) {
        return res.status(400).json({ error: 'No complaint text available to edit.' });
      }
      try {
        const result = await editComplaintWithAI({
          currentContent: baseText,
          instruction: aiEditInstruction.trim().slice(0, 500),
          complaintType: existing?.complaintType || complaintType || 'cyber_crime',
          language: sanitizeLang(language),
        });
        const updated: ComplaintDraft = existing
          ? {
              ...existing,
              complaintContent: result.updatedContent,
              updatedAt: now,
            }
          : {
              id,
              complaintNumber: generateIncidentCode('CMP'),
              caseId: 'active-case',
              complaintType: complaintType || 'cyber_crime',
              title: 'Updated Complaint Draft',
              portalName: 'Official Reporting Portal',
              portalUrl: 'https://cybercrime.gov.in',
              complaintContent: result.updatedContent,
              draftStatus: 'draft',
              readBackCompleted: false,
              isSimulatedSubmission: false,
              disclaimer:
                'Recovery Shield helps prepare complaint drafts. It is not a legal service and does not provide legal advice.',
              createdAt: now,
              updatedAt: now,
            };
        serverStore.saveComplaint(updated);
        return res.json({
          complaint: updated,
          saved: true,
          spokenConfirmation: result.spokenConfirmation,
        });
      } catch (error) {
        return handleApiError(res, error, 'Could not apply AI edit to complaint draft.');
      }
    }

    if (existing) {
      const updated: ComplaintDraft = {
        ...existing,
        complaintContent:
          typeof complaintContent === 'string' && complaintContent.trim()
            ? complaintContent.slice(0, 16000)
            : existing.complaintContent,
        draftStatus: draftStatus || existing.draftStatus,
        portalReferenceNumber:
          typeof portalReferenceNumber === 'string'
            ? portalReferenceNumber.trim().slice(0, 80)
            : existing.portalReferenceNumber,
        updatedAt: now,
      };
      serverStore.saveComplaint(updated);
      return res.json({ complaint: updated, saved: true });
    }

    return res.status(404).json({ error: 'Complaint draft not found to update.' });
  });

  app.post('/api/complaints/:id/confirm', (req: Request, res: Response) => {
    const { id } = req.params;
    const { action, readBackCompleted, currentDraft, portalReferenceNumber } = req.body || {};
    const existing = serverStore.getComplaint(id) || (currentDraft as ComplaintDraft | undefined);
    const now = new Date().toISOString();

    const nextStatus =
      action === 'simulate_submit'
        ? 'simulated_submitted'
        : action === 'submitted_manual'
        ? 'submitted_manual'
        : action === 'confirm'
        ? 'confirmed_ready'
        : 'reviewed';

    if (existing) {
      const updated: ComplaintDraft = {
        ...existing,
        draftStatus: nextStatus,
        readBackCompleted: Boolean(readBackCompleted ?? existing.readBackCompleted),
        isSimulatedSubmission: action === 'simulate_submit',
        portalReferenceNumber:
          typeof portalReferenceNumber === 'string' && portalReferenceNumber.trim()
            ? portalReferenceNumber.trim().slice(0, 80)
            : existing.portalReferenceNumber,
        updatedAt: now,
      };
      serverStore.saveComplaint(updated);
      return res.json({ complaint: updated, saved: true });
    }

    return res.status(404).json({ error: 'Complaint draft not found.' });
  });

  app.delete('/api/complaints/:id', (req: Request, res: Response) => {
    const deleted = serverStore.deleteComplaint(req.params.id);
    return res.json({ deleted, id: req.params.id });
  });

  // --- CONTACT SHIELD (Real WhatsApp Cloud API + Honest Fallback + Verified Webhooks) ---
  app.get('/api/contact-shield/status', (_req: Request, res: Response) => {
    return res.json(getPublicWhatsappStatus());
  });

  app.get('/api/contact-shield/messages', (req: Request, res: Response) => {
    const session = verifySessionToken(req.headers.authorization);
    if (!session) {
      return res.status(401).json({
        error: 'Authentication required to view Contact Shield delivery status.',
        code: 'AUTH_REQUIRED',
      });
    }
    const caseId =
      typeof req.query.caseId === 'string' && req.query.caseId.trim()
        ? req.query.caseId.trim()
        : session.caseId;
    if (caseId !== session.caseId) {
      return res.status(403).json({
        error: 'Session is not authorized for this case.',
        code: 'CASE_ACCESS_DENIED',
      });
    }
    const messages = serverStore.listContactShieldMessagesForCase(caseId);
    const contactShield = serverStore.getContactShieldForCase(caseId) || null;
    return res.json({ messages, contactShield });
  });

  app.post('/api/contact-shield/preview', async (req: Request, res: Response) => {
    const { loanAppName, language, customNote } = req.body || {};
    try {
      const draft = await generateContactShieldMessageAI({
        loanAppName: typeof loanAppName === 'string' ? loanAppName.trim().slice(0, 120) : '',
        language: sanitizeLang(language),
        customNote: typeof customNote === 'string' ? customNote.trim().slice(0, 300) : '',
      });
      return res.json(draft);
    } catch (error) {
      return handleApiError(res, error, 'Could not draft Contact Shield message.');
    }
  });

  async function handleWhatsappCloudSend(req: Request, res: Response) {
    const session = verifySessionToken(req.headers.authorization);
    if (!session) {
      return res.status(401).json({
        error: 'Session authentication required before sending WhatsApp messages.',
        code: 'AUTH_REQUIRED',
      });
    }

    const { draft, consentConfirmed, idempotencyKey, useTemplate } = req.body || {};
    if (!consentConfirmed) {
      return res.status(400).json({
        error: 'Explicit user consent is required before sending Contact Shield messages.',
        code: 'CONSENT_REQUIRED',
      });
    }
    if (!draft || typeof draft.messageContent !== 'string' || !draft.messageContent.trim()) {
      return res.status(400).json({
        error: 'Warning message content is required.',
        code: 'MESSAGE_REQUIRED',
      });
    }
    if (draft.messageContent.trim().length > 4096) {
      return res.status(400).json({
        error: 'Message exceeds WhatsApp 4096-character limit.',
        code: 'MESSAGE_TOO_LONG',
      });
    }

    const typedDraft = draft as ContactShieldDraft;
    const caseId =
      typeof typedDraft.caseId === 'string' && typedDraft.caseId.trim()
        ? typedDraft.caseId.trim()
        : session.caseId;
    if (caseId !== session.caseId) {
      return res.status(403).json({
        error: 'Session token does not match this case.',
        code: 'CASE_ACCESS_DENIED',
      });
    }

    const selectedRecipients = (typedDraft.recipients || []).filter((r) => r.selected);
    if (selectedRecipients.length === 0) {
      return res.status(400).json({
        error: 'Select at least one trusted recipient before sending.',
        code: 'NO_RECIPIENT_SELECTED',
      });
    }

    const unoptedRecipient = selectedRecipients.find((r) => r.optInConfirmed === false);
    if (unoptedRecipient) {
      return res.status(400).json({
        error: `Recipient "${unoptedRecipient.name}" has not confirmed opt-in to receive alerts.`,
        code: 'OPT_IN_REQUIRED',
      });
    }

    if (selectedRecipients.some((r) => r.isSynthetic)) {
      return res.status(400).json({
        error: 'Demo synthetic contacts cannot be messaged via the live WhatsApp API.',
        code: 'SYNTHETIC_RECIPIENT_BLOCKED',
      });
    }

    const reqKey =
      typeof idempotencyKey === 'string' && idempotencyKey.trim()
        ? idempotencyKey.trim().slice(0, 80)
        : typeof typedDraft.idempotencyKey === 'string' && typedDraft.idempotencyKey.trim()
        ? typedDraft.idempotencyKey.trim().slice(0, 80)
        : `cs-send-${Date.now()}`;

    const now = new Date().toISOString();

    if (!isWhatsappConfigured()) {
      const fallbackLogs: ContactShieldDeliveryRecord[] = selectedRecipients.map((r) => ({
        id: `log-${r.id}-${Date.now()}`,
        recipientId: r.id,
        recipientName: r.name,
        phoneNumber: r.phoneMasked,
        idempotencyKey: reqKey,
        status: 'not_sent_fallback',
        via: 'manual_copy_fallback',
        error: 'WhatsApp Cloud API credentials are not configured on the server.',
        errorCode: 'WHATSAPP_NOT_CONFIGURED',
        timestamp: now,
      }));
      const saved: ContactShieldDraft = {
        ...typedDraft,
        caseId,
        consentConfirmed: true,
        deliveryStatus: 'failed',
        deliveryLogs: fallbackLogs,
        sentAt: now,
      };
      serverStore.saveContactShield(saved);
      return res.status(503).json({
        error:
          'WhatsApp Cloud API credentials are not configured on the server. Message was NOT sent; use Copy Message or Share instead.',
        code: 'WHATSAPP_NOT_CONFIGURED',
        contactShield: saved,
      });
    }

    const deliveryLogs: ContactShieldDeliveryRecord[] = [];
    let acceptedCount = 0;
    let deduplicatedCount = 0;
    let lastHttpFailure = 400;
    let lastErrorCode = 'WHATSAPP_SEND_FAILED';
    let lastErrorMsg = '';

    for (const recipient of selectedRecipients) {
      // Prevent duplicate sends on repeated clicks for same idempotencyKey + recipient
      const existing = serverStore.findContactShieldMessageByIdempotency(
        caseId,
        reqKey,
        recipient.id
      );
      if (
        existing &&
        (existing.status === 'sending' ||
          existing.status === 'accepted' ||
          existing.status === 'sent' ||
          existing.status === 'delivered' ||
          existing.status === 'read')
      ) {
        deduplicatedCount++;
        if (existing.status !== 'sending') acceptedCount++;
        deliveryLogs.push(existing);
        continue;
      }

      const normalized = normalizePhoneForWhatsapp(recipient.phoneMasked || '');
      if (!normalized) {
        lastHttpFailure = 400;
        lastErrorCode = 'INVALID_RECIPIENT';
        lastErrorMsg = `Invalid phone number for "${recipient.name}". Provide a 10-digit Indian or E.164 number.`;
        const failedRecord: ContactShieldDeliveryRecord = {
          id: `msg-${recipient.id}-${Date.now()}`,
          recipientId: recipient.id,
          recipientName: recipient.name,
          phoneNumber: recipient.phoneMasked,
          idempotencyKey: reqKey,
          status: 'failed',
          via: 'whatsapp_cloud_api',
          error: lastErrorMsg,
          errorCode: 'INVALID_RECIPIENT',
          timestamp: new Date().toISOString(),
          statusUpdatedAt: new Date().toISOString(),
        };
        deliveryLogs.push(failedRecord);
        continue;
      }

      const msgRecordId = existing?.id || `msg-${recipient.id}-${Date.now()}`;
      const sendingRecord: ContactShieldDeliveryRecord = {
        id: msgRecordId,
        recipientId: recipient.id,
        recipientName: recipient.name,
        phoneNumber: `+${normalized}`,
        idempotencyKey: reqKey,
        status: 'sending',
        via: 'whatsapp_cloud_api',
        timestamp: now,
        statusUpdatedAt: now,
      };
      serverStore.upsertContactShieldMessage(caseId, reqKey, sendingRecord);

      const apiResult = await dispatchWhatsappCloudMessage({
        recipientE164: normalized,
        messageContent: typedDraft.messageContent,
        useTemplate: Boolean(useTemplate ?? typedDraft.useTemplate),
      });

      const completedAt = new Date().toISOString();
      if (apiResult.ok && apiResult.messageId) {
        acceptedCount++;
        const acceptedRecord: ContactShieldDeliveryRecord = {
          ...sendingRecord,
          messageId: apiResult.messageId,
          templateUsed: apiResult.templateUsed,
          status: 'accepted',
          error: undefined,
          errorCode: undefined,
          statusUpdatedAt: completedAt,
        };
        serverStore.upsertContactShieldMessage(caseId, reqKey, acceptedRecord);
        deliveryLogs.push(acceptedRecord);
      } else {
        lastHttpFailure = apiResult.httpStatus;
        lastErrorCode = apiResult.errorCode || 'WHATSAPP_API_ERROR';
        lastErrorMsg = apiResult.errorMessage || 'WhatsApp API rejected message.';
        const failedRecord: ContactShieldDeliveryRecord = {
          ...sendingRecord,
          templateUsed: apiResult.templateUsed,
          status: 'failed',
          error: lastErrorMsg,
          errorCode: lastErrorCode,
          statusUpdatedAt: completedAt,
        };
        serverStore.upsertContactShieldMessage(caseId, reqKey, failedRecord);
        deliveryLogs.push(failedRecord);
      }
    }

    // Merge prior accepted logs for other recipients in this draft so retry doesn't wipe accepted status
    const existingDraft = serverStore.getContactShieldForCase(caseId);
    const priorLogs = existingDraft?.deliveryLogs || [];
    const mergedLogs = [
      ...deliveryLogs,
      ...priorLogs.filter(
        (p) =>
          p.via === 'whatsapp_cloud_api' &&
          (p.status === 'accepted' || p.status === 'sent' || p.status === 'delivered' || p.status === 'read') &&
          !deliveryLogs.some((d) => d.recipientId === p.recipientId)
      ),
    ];

    const anyDelivered = mergedLogs.some((l) => l.status === 'delivered' || l.status === 'read');
    const anyAccepted = mergedLogs.some((l) => l.status === 'accepted' || l.status === 'sent');
    const overallStatus: ContactShieldDraft['deliveryStatus'] = anyDelivered
      ? 'delivered'
      : anyAccepted
      ? 'accepted'
      : 'failed';

    const saved: ContactShieldDraft = {
      ...typedDraft,
      caseId,
      consentConfirmed: true,
      idempotencyKey: reqKey,
      deliveryStatus: overallStatus,
      deliveryLogs: mergedLogs,
      sentAt: now,
    };
    serverStore.saveContactShield(saved);

    if (acceptedCount === 0 && deduplicatedCount === 0) {
      return res.status(lastHttpFailure).json({
        error: lastErrorMsg || 'WhatsApp Cloud API could not accept the message.',
        code: lastErrorCode,
        contactShield: saved,
        whatsappApiUsed: true,
        deduplicated: false,
      });
    }

    const note =
      deduplicatedCount > 0 && acceptedCount === deduplicatedCount
        ? 'Duplicate send prevented — returning previously accepted WhatsApp message status.'
        : acceptedCount === selectedRecipients.length
        ? `Accepted by WhatsApp Cloud API for ${acceptedCount} recipient(s). Awaiting webhook delivery confirmation.`
        : `Accepted for ${acceptedCount}/${selectedRecipients.length} recipient(s). Review failed recipient details to retry.`;

    return res.json({
      contactShield: saved,
      whatsappApiUsed: true,
      simulated: false,
      deduplicated: deduplicatedCount > 0,
      note,
    });
  }

  app.post('/api/contact-shield/send', handleWhatsappCloudSend);

  app.post('/api/contact-shield/confirm', async (req: Request, res: Response) => {
    const { draft, consentConfirmed, deliveryMode } = req.body || {};
    if (deliveryMode === 'whatsapp_api') {
      return handleWhatsappCloudSend(req, res);
    }

    if (!consentConfirmed) {
      return res.status(400).json({
        error: 'Explicit user consent is required before confirming Contact Shield action.',
      });
    }
    if (!draft || typeof draft.messageContent !== 'string' || !draft.messageContent.trim()) {
      return res.status(400).json({ error: 'Contact Shield draft content is required.' });
    }

    const now = new Date().toISOString();
    const typedDraft = draft as ContactShieldDraft;
    const selectedRecipients = (typedDraft.recipients || []).filter((r) => r.selected);

    if (deliveryMode === 'demo') {
      const demoLogs: ContactShieldDeliveryRecord[] = selectedRecipients.map((r) => ({
        id: `log-${r.id}-${Date.now()}`,
        recipientId: r.id,
        recipientName: r.name,
        phoneNumber: r.phoneMasked,
        status: 'not_sent_fallback',
        via: 'demo_simulation',
        timestamp: now,
      }));
      const saved: ContactShieldDraft = {
        ...typedDraft,
        consentConfirmed: true,
        deliveryStatus: 'simulated_sent',
        deliveryLogs: demoLogs,
        sentAt: now,
      };
      serverStore.saveContactShield(saved);
      return res.json({
        contactShield: saved,
        whatsappApiUsed: false,
        simulated: true,
        note: 'Demo Mode preview only — no real WhatsApp or SMS message was transmitted.',
      });
    }

    const saved: ContactShieldDraft = {
      ...typedDraft,
      consentConfirmed: true,
      deliveryStatus: 'preview',
      deliveryLogs: selectedRecipients.map((r) => ({
        id: `log-${r.id}-${Date.now()}`,
        recipientId: r.id,
        recipientName: r.name,
        phoneNumber: r.phoneMasked,
        status: 'not_sent_fallback',
        via: 'manual_copy_fallback',
        timestamp: now,
      })),
      sentAt: now,
    };
    serverStore.saveContactShield(saved);
    return res.json({
      contactShield: saved,
      whatsappApiUsed: false,
      simulated: false,
      note: 'Saved as manual copy/share fallback (NOT sent automatically via WhatsApp API).',
    });
  });

  // Meta WhatsApp Webhook Verification & Delivery Status Events
  app.get('/api/contact-shield/webhook', (req: Request, res: Response) => {
    const check = verifyWebhookChallenge(req.query as Record<string, unknown>);
    return res.status(check.status).type('text/plain').send(check.body);
  });

  app.post('/api/contact-shield/webhook', (req: Request, res: Response) => {
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    const signature = req.headers['x-hub-signature-256'];
    const sigCheck = verifyWebhookSignature(
      rawBody,
      typeof signature === 'string' ? signature : undefined
    );
    if (!sigCheck.ok) {
      return res.status(sigCheck.status).json({ error: sigCheck.error });
    }

    const result = processWhatsappWebhookPayload(req.body);
    return res.status(200).json({
      received: true,
      processed: result.processed,
      updated: result.updatedRecords.length,
    });
  });

  // --- VOICE SERVICES ---
  app.post('/api/voice/transcribe', async (req: Request, res: Response) => {
    const { audioBase64, mimeType, language } = req.body || {};
    if (typeof audioBase64 !== 'string' || audioBase64.length < 20) {
      return res.status(400).json({ error: 'Valid audio recording payload is required.' });
    }
    const allowedMimes = [
      'audio/webm',
      'audio/mp4',
      'audio/x-m4a',
      'audio/m4a',
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/wave',
      'audio/x-wav',
      'audio/ogg',
      'audio/aac',
      'audio/flac',
    ];
    const safeMime =
      typeof mimeType === 'string' && allowedMimes.some((m) => mimeType.toLowerCase().startsWith(m))
        ? mimeType.split(';')[0]
        : 'audio/webm';

    try {
      const startedAt = Date.now();
      const transcript = await transcribeAudioWithGemini({
        base64Audio: audioBase64,
        mimeType: safeMime,
        language: sanitizeLang(language),
      });
      return res.json({
        transcript,
        provider: 'gemini-3.5-transcribe',
        latencyMs: Date.now() - startedAt,
      });
    } catch (error) {
      return handleApiError(res, error, 'Audio transcription failed.');
    }
  });

  app.post('/api/voice/intent', async (req: Request, res: Response) => {
    const { utterance, language, caseSummary } = req.body || {};
    if (typeof utterance !== 'string' || !utterance.trim()) {
      return res.status(400).json({ error: 'Spoken utterance is required.' });
    }
    try {
      const intentResult = await classifyVoiceIntentAI({
        utterance: utterance.trim().slice(0, 1500),
        language: sanitizeLang(language),
        caseSummary: typeof caseSummary === 'string' ? caseSummary.slice(0, 600) : '',
      });
      return res.json(intentResult);
    } catch (error) {
      return handleApiError(res, error, 'Could not determine voice command intent.');
    }
  });

  app.post('/api/voice/tts', async (req: Request, res: Response) => {
    const { text, language, voiceName } = req.body || {};
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Text is required for speech synthesis.' });
    }
    try {
      const audioBase64 = await synthesizeSpeechWithGemini({
        text: text.trim().slice(0, 1400),
        language: sanitizeLang(language),
        voiceName: typeof voiceName === 'string' ? voiceName : undefined,
      });
      return res.json({
        audioBase64,
        mimeType: 'audio/wav',
      });
    } catch (error) {
      return handleApiError(res, error, 'Speech synthesis failed.');
    }
  });

  // --- VITE / STATIC FRONTEND ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Recovery Shield server listening on http://0.0.0.0:${PORT} (SQLite DB: ${serverStore.getDbPath()})`
    );
  });
}

startServer();
