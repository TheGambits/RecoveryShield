import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AnalysisResult,
  CallAnalysisRecord,
  ComplaintDraft,
  ComplaintType,
  EvidenceItem,
  HarassmentCategory,
  RecoveryCase,
  SupportedLanguage,
  VoiceIntentResult,
} from '../src/types/recovery.ts';
import {
  detectTextLanguage,
  OFFICIAL_DISCLAIMER,
  segmentTextByLanguage,
} from '../src/data/languages.ts';
import { formatNineSectionComplaint } from '../src/data/demoData.ts';

function getAiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.'
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 503;
    err.code = 'MISSING_API_KEY';
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '');
  const code = (err as { status?: number; statusCode?: number })?.status ||
    (err as { statusCode?: number })?.statusCode;
  return (
    code === 503 ||
    code === 429 ||
    msg.includes('"code":503') ||
    msg.includes('"code":429') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('RESOURCE_EXHAUSTED')
  );
}

function isModelUnavailableError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '');
  const code = (err as { status?: number; statusCode?: number })?.status ||
    (err as { statusCode?: number })?.statusCode;
  return (
    code === 404 ||
    msg.includes('"code":404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('is not found') ||
    msg.includes('is not supported for generateContent')
  );
}

async function generateTextResilient(
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const ai = getAiClient();
  const modelsToTry = [params.model || 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: unknown;

  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const adjustedConfig =
          model === 'gemini-3.1-flash-lite' && params.config && 'thinkingConfig' in params.config
            ? {
                ...params.config,
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              }
            : params.config;
        return await ai.models.generateContent({
          ...params,
          model,
          config: adjustedConfig,
        });
      } catch (err) {
        lastError = err;
        if (isModelUnavailableError(err)) {
          break;
        }
        if (isTransientError(err)) {
          await sleep(350 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
  }
  throw lastError;
}

const VALID_CATEGORIES: HarassmentCategory[] = [
  'Abuse',
  'Threat',
  'Repeated calls',
  'Contact-shaming',
  'Photo blackmail',
  'Intimidation',
  'Payment pressure',
  'Other',
];

const CRISIS_REGEX =
  /\b(suicide|kill myself|end my life|self[- ]?harm|marna chahta|marna chahti|jaan de dunga|jaan de dungi|jeena nahi|khudkushi|aatmahatya|hanging myself|want to die|morbo|suicide korbo|bachbo na)\b/i;

export function detectSelfHarmLocally(text: string): boolean {
  return CRISIS_REGEX.test(text);
}

const LANGUAGE_NAME_MAP: Record<SupportedLanguage, string> = {
  hi: 'simple, clear conversational Hindi in Devanagari script (use respectful "aap", natural words, never robotic)',
  hinglish:
    'warm, natural Hinglish (everyday Hindi in Roman English script naturally mixed with common English words like loan app, agent, complaint, evidence)',
  en: 'clear, calm, empathetic Indian English',
  ta: 'simple supportive Tamil (Tamil script)',
  te: 'simple supportive Telugu (Telugu script)',
  bn: 'simple, natural, respectful Bengali in Bengali script (বাংলা, use "আপনি")',
  mr: 'simple supportive Marathi (Devanagari script)',
};

export async function analyzeHarassmentTranscript(params: {
  transcript: string;
  language: SupportedLanguage;
  existingLoanApp?: string;
}): Promise<AnalysisResult> {
  const { transcript, language, existingLoanApp } = params;
  const detectedLang = detectTextLanguage(transcript, language);

  if (detectSelfHarmLocally(transcript)) {
    let reply =
      'Kripya ek pal rukiye. Aap akele nahi hain aur abhi madad uplabdh hai. Kripya Tele-MANAS helpline 14416 par call karein ya kisi bharosemand vyakti se baat karein.';
    if (language === 'en') {
      reply =
        'Please pause for a moment. You are not alone and help is available right now. Please call Tele-MANAS at 14416 or talk to someone you trust.';
    } else if (language === 'bn' || detectedLang === 'bn') {
      reply =
        'অনুগ্রহ করে একটু থামুন। আপনি একা নন, এখনই সাহায্য পাওয়া যাচ্ছে। অনুগ্রহ করে Tele-MANAS হেল্পলাইন 14416 নম্বরে কল করুন বা কাছের কারও সঙ্গে কথা বলুন।';
    } else if (language === 'hi') {
      reply =
        'कृपया एक पल रुकिए। आप अकेले नहीं हैं और अभी मदद उपलब्ध है। कृपया टेली-मानस हेल्पलाइन 14416 पर कॉल करें या किसी भरोसेमंद व्यक्ति से बात करें।';
    }

    return {
      incident_category: ['Other'],
      incident_summary: 'User expressed severe emotional distress requiring immediate human support.',
      threat_level: 'high',
      explanation:
        'Emotional safety alert: Routine complaint steps are paused so immediate support is shown.',
      relevant_dates: [],
      relevant_phone_numbers: [],
      missing_information: [],
      confidence_score: 1,
      detected_loan_app: existingLoanApp || '',
      distress_detected: true,
      spoken_reply: reply,
      detected_language: detectedLang,
    };
  }

  const targetLang = detectedLang === 'en' && language !== 'en' ? language : detectedLang;
  const langLabel =
    LANGUAGE_NAME_MAP[targetLang] || LANGUAGE_NAME_MAP[language] || LANGUAGE_NAME_MAP.hinglish;

  const segmentNotes = segmentTextByLanguage(transcript, language)
    .map((s) => `[${s.bcp47}] ${s.text}`)
    .join('\n');

  const systemInstruction = `You are Recovery Shield, a calm, reassuring, non-judgmental safety assistant helping people in India document alleged harassment from illegal or abusive digital lending apps.

STRICT RESPONSIBLE AI & MULTILINGUAL RULES:
1. Never blame or shame the user for borrowing money.
2. Never invent dates, phone numbers, loan app names, or legal findings. Only extract details explicitly present in the transcript.
3. Always use careful phrasing like "Reported harassment" rather than "Confirmed criminal activity".
4. Preserve the user's original language/script details faithfully in incident_summary if helpful, and handle Hindi (Devanagari), Hinglish (code-switched Roman Hindi + English), Bengali (বাংলা), Tamil, Telugu, Marathi, numbers, and common Indian names cleanly.
5. If the user expresses suicidal thoughts, self-harm, or severe crisis, set distress_detected=true and provide a calm crisis reply urging them to call Tele-MANAS (14416) or Emergency (112).
6. Classify into one or more of these exact categories: ${VALID_CATEGORIES.join(', ')}.
7. Set confidence_score between 0.0 and 1.0 honestly; if the transcript is vague or unclear, keep confidence_score below 0.68.
8. Write spoken_reply in ${langLabel}: keep it 1 to 2 calm, mature, natural sentences suitable for speaking aloud (never use abbreviations or weird symbols that sound robotic when read aloud).`;

  const response = await generateTextResilient({
    model: 'gemini-4-hydrogen',
    contents: `Preferred UI language: ${language}\nPer-segment language check:\n${segmentNotes}\n\nOriginal transcript:\n"${transcript}"\nKnown loan app (if any): "${existingLoanApp || 'Not yet provided'}"`,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          incident_category: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          incident_summary: { type: Type.STRING },
          threat_level: { type: Type.STRING },
          explanation: { type: Type.STRING },
          relevant_dates: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          relevant_phone_numbers: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          missing_information: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          confidence_score: { type: Type.NUMBER },
          detected_loan_app: { type: Type.STRING },
          distress_detected: { type: Type.BOOLEAN },
          spoken_reply: { type: Type.STRING },
          follow_up_question: { type: Type.STRING },
        },
        required: [
          'incident_category',
          'incident_summary',
          'threat_level',
          'explanation',
          'relevant_dates',
          'relevant_phone_numbers',
          'missing_information',
          'confidence_score',
          'distress_detected',
          'spoken_reply',
        ],
      },
    },
  });

  const raw = JSON.parse((response.text ?? '{}').trim());
  const filteredCats: HarassmentCategory[] = Array.isArray(raw.incident_category)
    ? raw.incident_category.filter((c: string): c is HarassmentCategory =>
        VALID_CATEGORIES.includes(c as HarassmentCategory)
      )
    : ['Other'];

  const threat =
    raw.threat_level === 'high' || raw.threat_level === 'medium' || raw.threat_level === 'low'
      ? raw.threat_level
      : 'medium';

  return {
    incident_category: filteredCats.length > 0 ? filteredCats : ['Other'],
    incident_summary: raw.incident_summary || transcript.slice(0, 180),
    threat_level: threat,
    explanation:
      raw.explanation ||
      'Reported harassment has been logged. Please review and confirm the details.',
    relevant_dates: Array.isArray(raw.relevant_dates) ? raw.relevant_dates : [],
    relevant_phone_numbers: Array.isArray(raw.relevant_phone_numbers)
      ? raw.relevant_phone_numbers
      : [],
    missing_information: Array.isArray(raw.missing_information) ? raw.missing_information : [],
    confidence_score:
      typeof raw.confidence_score === 'number'
        ? Math.max(0, Math.min(1, raw.confidence_score))
        : 0.65,
    detected_loan_app: raw.detected_loan_app || existingLoanApp || '',
    distress_detected: Boolean(raw.distress_detected),
    spoken_reply:
      raw.spoken_reply ||
      'Main samajh raha hoon. Chaliye, is baat ko safely record karte hain.',
    follow_up_question: raw.follow_up_question || '',
    detected_language: detectedLang,
  };
}

export async function generateComplaintDraftsAI(params: {
  caseData: RecoveryCase;
  evidenceList: EvidenceItem[];
  language: SupportedLanguage;
  requestKey?: string;
}): Promise<ComplaintDraft[]> {
  const { caseData, evidenceList, requestKey } = params;
  const baseId = Date.now();

  const evidenceBlock = evidenceList
    .map(
      (ev, i) =>
        `Incident ${i + 1} (ID: ${ev.incidentId || ev.id}):
- Date/Time: ${ev.incidentDate || '[Not provided]'} ${ev.incidentTime || ''}
- Categories: ${ev.incidentCategories.join(', ')}
- Source Numbers: ${ev.sourcePhoneNumbers.join(', ') || '[Not provided]'}
- [User-Provided Account]: "${ev.editedTranscript}"`
    )
    .join('\n\n');

  const systemInstruction = `You draft formal, factual, structured administrative complaints for Indian citizens reporting alleged harassment from digital lending apps.
Generate three separate complaint drafts:
1. rbi_sachet — Addressed to RBI Sachet Portal (unauthorized digital lending & coercive recovery practices).
2. cyber_crime — Addressed to National Cyber Crime Reporting Portal (MHA) / Cyber Crime Cell.
3. police — Addressed to the Station House Officer (SHO), Local Police Station.

MANDATORY 9-SECTION STRUCTURE FOR EVERY DRAFT:
1. RECIPIENT / AUTHORITY
2. DATE & PLACE
3. SUBJECT
4. COMPLAINANT DETAILS
5. OPPOSITE PARTY / APP / AGENT DETAILS
6. CHRONOLOGICAL FACTUAL STATEMENT (Explicitly label "[User-Provided Fact]" for exact user statements vs "[Structured Summary]" for AI organization)
7. AVAILABLE SUPPORTING EVIDENCE (List incident IDs, dates, and attachable proof placeholders)
8. SPECIFIC RELIEF REQUESTED
9. DECLARATION & VERIFICATION + Signature Placeholder + Disclaimer: "${OFFICIAL_DISCLAIMER}"

STRICT FACTUAL INTEGRITY RULES:
- NEVER invent names, dates, phone numbers, loan amounts, transaction IDs, official complaint numbers, FIR numbers, or definitive legal verdicts.
- Use clear placeholders like [To be filled by complainant] for any missing field.
- Write in clear, formal, respectful administrative English suitable for pasting directly into Indian government portals.`;

  const response = await generateTextResilient({
    model: 'gemini-4-hydrogen',
    contents: `Today Date: ${new Date().toISOString().slice(0, 10)}
Case Title: ${caseData.caseTitle}
Loan Application Name: ${caseData.loanAppName || '[Loan App Name — To be filled by complainant]'}
Complainant Name: ${caseData.complainantName || '[Complainant Full Name — To be filled by complainant]'}
Complainant Contact: ${caseData.complainantContact || '[Phone / Email — To be filled by complainant]'}
Complainant Location: ${caseData.complainantLocation || '[City / State — To be filled by complainant]'}
Reported Threat Level: ${caseData.threatLevel}

Documented Evidence Timeline:
${evidenceBlock || 'No specific incidents logged yet — create the strict 9-section template with clear [To be filled by complainant] placeholders.'}`,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          rbi_sachet: { type: Type.STRING },
          cyber_crime: { type: Type.STRING },
          police: { type: Type.STRING },
        },
        required: ['rbi_sachet', 'cyber_crime', 'police'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  const now = new Date().toISOString();
  const evidenceIds = evidenceList.map((e) => e.id);

  const definitions: Array<{
    type: ComplaintType;
    codePrefix: string;
    title: string;
    portalName: string;
    portalUrl: string;
    content: string;
    fallbackRecipient: string;
    fallbackSubject: string;
    fallbackRelief: string;
  }> = [
    {
      type: 'rbi_sachet',
      codePrefix: 'CMP-RBI',
      title: 'RBI Sachet Portal Complaint Draft',
      portalName: 'RBI Sachet (sachet.rbi.org.in)',
      portalUrl: 'https://sachet.rbi.org.in',
      content: parsed.rbi_sachet,
      fallbackRecipient: 'To,\nThe Reserve Bank of India — Sachet Portal',
      fallbackSubject: `Complaint regarding alleged harassment by ${caseData.loanAppName || '[Loan App]'}`,
      fallbackRelief: 'Verification of lending authorization and action on unfair recovery practices.',
    },
    {
      type: 'cyber_crime',
      codePrefix: 'CMP-CYB',
      title: 'National Cyber Crime Portal Draft',
      portalName: 'National Cyber Crime Portal (cybercrime.gov.in)',
      portalUrl: 'https://cybercrime.gov.in',
      content: parsed.cyber_crime,
      fallbackRecipient: 'To,\nThe National Cyber Crime Reporting Portal / Cyber Crime Cell',
      fallbackSubject: `Formal complaint regarding digital harassment linked to ${caseData.loanAppName || '[Loan App]'}`,
      fallbackRelief: 'Investigation of reported phone numbers, messaging handles, and digital threats.',
    },
    {
      type: 'police',
      codePrefix: 'CMP-POL',
      title: 'Local Police Station Complaint Draft',
      portalName: 'Local Police Station / ERSS 112',
      portalUrl: 'https://digitalpolice.gov.in',
      content: parsed.police,
      fallbackRecipient: 'To,\nThe Station House Officer (SHO),\n[Local Police Station — To be filled]',
      fallbackSubject: `Written complaint regarding threats and intimidation linked to ${caseData.loanAppName || '[Loan App]'}`,
      fallbackRelief: 'Protective action to stop threats, abusive calls, and contact-shaming.',
    },
  ];

  return definitions.map((d, idx) => {
    const compNum = `${d.codePrefix}-${String(baseId + idx).slice(-6)}`;
    const content =
      d.content && d.content.trim().length > 80
        ? d.content.includes(OFFICIAL_DISCLAIMER)
          ? d.content
          : `${d.content}\n\nDisclaimer: ${OFFICIAL_DISCLAIMER}`
        : formatNineSectionComplaint({
            recipientHeader: d.fallbackRecipient,
            subject: d.fallbackSubject,
            reliefRequested: d.fallbackRelief,
            caseItem: caseData,
            evidence: evidenceList,
            draftReference: compNum,
          });

    return {
      id: `comp-${d.type}-${baseId + idx}`,
      complaintNumber: compNum,
      requestKey,
      caseId: caseData.id,
      complaintType: d.type,
      title: d.title,
      portalName: d.portalName,
      portalUrl: d.portalUrl,
      complaintContent: content,
      draftStatus: 'draft',
      readBackCompleted: false,
      isSimulatedSubmission: false,
      linkedEvidenceIds: evidenceIds,
      disclaimer: OFFICIAL_DISCLAIMER,
      createdAt: now,
      updatedAt: now,
    };
  });
}

export async function analyzeCallDetailsAI(params: {
  callerNumber: string;
  loanAppClaimed?: string;
  transcriptOrNotes: string;
  language: SupportedLanguage;
}): Promise<{
  riskLevel: 'low' | 'medium' | 'high';
  riskScore: number;
  reasons: string[];
  uncertaintyNote: string;
  recommendedNextStep: string;
}> {
  const langLabel = LANGUAGE_NAME_MAP[params.language] || LANGUAGE_NAME_MAP.hinglish;

  const response = await generateTextResilient({
    model: 'gemini-4-hydrogen',
    contents: `Caller Number: ${params.callerNumber || '[Unknown]'}
Claimed Loan App / Agency: ${params.loanAppClaimed || '[Not stated]'}
Call Transcript or User Notes:
"${params.transcriptOrNotes}"`,
    config: {
      systemInstruction: `You evaluate reported suspicious or recovery calls for potential scam, intimidation, or illegal recovery risk patterns.

STRICT HONESTY & ACCURACY RULES:
1. NEVER make a definitive claim like "This caller is a confirmed criminal/fraudster" unless purely summarizing user-reported words. Always frame results as an estimated risk pattern based on reported indicators.
2. Include a clear uncertaintyNote explaining that automated call screening cannot verify caller identity or telecom registration by itself.
3. Provide 2-5 concise, concrete reasons grounded strictly in the provided caller notes/transcript (e.g., demand for immediate UPI transfer under deadline, threat to message contacts, morphing threat, refusing RBI-registered lender disclosure, abusive language).
4. Set riskScore (0-100) and riskLevel ('low' | 'medium' | 'high') conservatively and proportionately.
5. Write recommendedNextStep clearly in ${langLabel} (or Indian English if unclear) advising calm safety steps (do not pay under coercion, save recording/screenshots, block after documenting).`,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          riskLevel: { type: Type.STRING },
          riskScore: { type: Type.NUMBER },
          reasons: { type: Type.ARRAY, items: { type: Type.STRING } },
          uncertaintyNote: { type: Type.STRING },
          recommendedNextStep: { type: Type.STRING },
        },
        required: ['riskLevel', 'riskScore', 'reasons', 'uncertaintyNote', 'recommendedNextStep'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  const level =
    parsed.riskLevel === 'high' || parsed.riskLevel === 'medium' || parsed.riskLevel === 'low'
      ? parsed.riskLevel
      : 'medium';

  return {
    riskLevel: level,
    riskScore:
      typeof parsed.riskScore === 'number'
        ? Math.max(0, Math.min(100, Math.round(parsed.riskScore)))
        : 55,
    reasons:
      Array.isArray(parsed.reasons) && parsed.reasons.length > 0
        ? parsed.reasons.slice(0, 6)
        : ['Call notes indicate potential recovery pressure; manual review recommended.'],
    uncertaintyNote:
      parsed.uncertaintyNote ||
      'Estimated risk only — web analysis cannot verify telecom caller ID registration or confirm legal liability automatically.',
    recommendedNextStep:
      parsed.recommendedNextStep ||
      'Save this call log in your Evidence Timeline, avoid sending money under intimidation, and include the caller number in your complaint draft.',
  };
}

export async function editComplaintWithAI(params: {
  currentContent: string;
  instruction: string;
  complaintType: ComplaintType;
  language: SupportedLanguage;
}): Promise<{ updatedContent: string; spokenConfirmation: string }> {
  const langLabel = LANGUAGE_NAME_MAP[params.language] || LANGUAGE_NAME_MAP.hinglish;

  const response = await generateTextResilient({
    model: 'gemini-4-hydrogen',
    contents: `Current complaint draft (${params.complaintType}):\n${params.currentContent}\n\nUser edit request:\n"${params.instruction}"`,
    config: {
      systemInstruction: `Update the complaint draft strictly according to the user's request while preserving the formal 9-section structure.
- Do NOT invent new facts, phone numbers, dates, or loan amounts not provided by the user.
- Preserve placeholders for unknown details and preserve the disclaimer "${OFFICIAL_DISCLAIMER}".
- Return updatedContent and a 1-sentence calm spokenConfirmation in ${langLabel}.`,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          updatedContent: { type: Type.STRING },
          spokenConfirmation: { type: Type.STRING },
        },
        required: ['updatedContent', 'spokenConfirmation'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  return {
    updatedContent: parsed.updatedContent || params.currentContent,
    spokenConfirmation:
      parsed.spokenConfirmation || 'Maine aapka complaint draft update kar diya hai.',
  };
}

export async function generateContactShieldMessageAI(params: {
  loanAppName: string;
  language: SupportedLanguage;
  customNote?: string;
}): Promise<{ message: string; spokenResponse: string }> {
  const langLabel = LANGUAGE_NAME_MAP[params.language] || LANGUAGE_NAME_MAP.hinglish;

  const response = await generateTextResilient({
    model: 'gemini-4-hydrogen',
    contents: `Draft a dignified, calm warning message for the user's trusted contacts (family/friends/colleagues) alerting them to ignore suspicious or threatening calls/messages from recovery agents.
Loan app name (optional, keep generic if empty): "${params.loanAppName || ''}"
Extra user note: "${params.customNote || ''}"
Write the message in ${langLabel}. Keep it clear, respectful, 3–4 sentences, never shaming or blaming the sender. Also include a 1-sentence spokenResponse.`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          message: { type: Type.STRING },
          spokenResponse: { type: Type.STRING },
        },
        required: ['message', 'spokenResponse'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  return {
    message: parsed.message,
    spokenResponse:
      parsed.spokenResponse ||
      'Maine aapke trusted contacts ke liye warning message taiyar kar diya hai. Bhejne se pehle ise zaroor check karein.',
  };
}

export async function classifyVoiceIntentAI(params: {
  utterance: string;
  language: SupportedLanguage;
  caseSummary: string;
}): Promise<VoiceIntentResult> {
  if (detectSelfHarmLocally(params.utterance)) {
    return {
      intent: 'crisis_help',
      spokenResponse:
        params.language === 'en'
          ? 'Please stay safe. You are not alone. Opening immediate crisis support now.'
          : params.language === 'bn'
          ? 'অনুগ্রহ করে নিরাপদে থাকুন। আপনি একা নন। এখনই জরুরি সহায়তা স্ক্রিন খোলা হচ্ছে।'
          : 'Kripya apna khayal rakhein. Aap akele nahi hain. Main abhi immediate support screen khol raha hoon.',
      confidence: 1,
    };
  }

  const detectedLang = detectTextLanguage(params.utterance, params.language);
  const langLabel =
    LANGUAGE_NAME_MAP[detectedLang] || LANGUAGE_NAME_MAP[params.language] || LANGUAGE_NAME_MAP.hinglish;

  const response = await generateTextResilient({
    model: 'gemini-4-hydrogen',
    contents: `User utterance: "${params.utterance}"\nCurrent case state: ${params.caseSummary}`,
    config: {
      systemInstruction: `Classify the user's spoken Hindi, Hinglish, Bengali, English, or Indian-language utterance into exactly one intent:
- report_incident: user is describing harassment, threats, abusive calls, contact-shaming, photo blackmail, or loan app intimidation.
- write_complaint: user asks to write/draft/prepare a complaint (e.g. "Complaint likho", "Draft complaint", "অভিযোগ লিখুন").
- read_complaint: user asks to read the complaint aloud ("Meri complaint padh kar sunao", "অভিযোগ পড়ে শোনান").
- edit_complaint: user asks to fix/change/edit a complaint ("Isko theek karo", "Loan app ka naam add karo").
- contact_shield: user asks to warn or notify their contacts ("Mere contacts ko bata do", "আমার পরিচিতদের সতর্ক বার্তা তৈরি করুন").
- check_status: user asks about case/complaint progress ("Meri complaint ka kya hua?", "Status batao").
- human_help: user asks to talk to a real human helper/NGO/helpline ("Mujhe real helper se baat karni hai").
- confirm_yes: user confirms ("Haan sahi hai", "Confirm", "Save karo").
- confirm_edit: user wants to edit transcript ("Edit karo", "Isme correction karo").
- crisis_help: user expresses severe distress or self-harm.
- unknown: unclear or unrelated.

Write spokenResponse in ${langLabel} (1–2 calm short sentences). Never invent official complaint numbers or claim a draft was submitted.`,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          intent: { type: Type.STRING },
          spokenResponse: { type: Type.STRING },
          editInstruction: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
        },
        required: ['intent', 'spokenResponse', 'confidence'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  return {
    intent: parsed.intent || 'report_incident',
    spokenResponse: parsed.spokenResponse || 'Main sun raha hoon.',
    editInstruction: parsed.editInstruction || undefined,
    confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.8,
  };
}

function normalizeAudioMimeType(mimeType: string): string {
  const base = mimeType.split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  return base || 'audio/webm';
}

export async function transcribeAudioWithGemini(params: {
  base64Audio: string;
  mimeType: string;
  language: SupportedLanguage;
}): Promise<string> {
  const cleanBase64 = params.base64Audio.replace(/^data:[^;]+;base64,/, '').trim();
  const normalizedMime = normalizeAudioMimeType(params.mimeType);

  const langPromptMap: Record<SupportedLanguage, string> = {
    hi: 'Transcribe spoken Hindi accurately in Devanagari script. Keep common loan-app English terms (loan app, WhatsApp, recovery agent, EMI) cleanly spelled. Do NOT translate to English and do NOT spell words letter-by-letter.',
    hinglish:
      'Transcribe natural Hinglish speech (Hindi + English code-switching) faithfully in Roman script (or Devanagari if clearly spoken purely in formal Hindi) without translating to pure English. Preserve Indian names, phone numbers, and amounts accurately.',
    bn: 'Transcribe spoken Bengali (বাংলা) accurately in Bengali script (preserving any mixed English words like loan app, WhatsApp, EMI cleanly). Do NOT translate into Hindi or English.',
    en: 'Transcribe spoken Indian English accurately word-for-word, preserving Indian names, phone numbers, and loan-app references.',
    ta: 'Transcribe spoken Tamil accurately in Tamil script, keeping mixed English terms cleanly.',
    te: 'Transcribe spoken Telugu accurately in Telugu script, keeping mixed English terms cleanly.',
    mr: 'Transcribe spoken Marathi accurately in Devanagari script, keeping mixed English terms cleanly.',
  };

  const promptText = `${langPromptMap[params.language] || langPromptMap.hinglish} Return ONLY the verbatim transcript text without extra commentary. If the clip contains no clear speech, return an empty string.`;

  const attempts: Array<{ apiVersion?: string; model: string }> = [
    { apiVersion: 'v1beta', model: 'gemini-3.5-transcribe' },
    { model: 'gemini-4-hydrogen' },
    { apiVersion: 'v1beta', model: 'gemini-4-hydrogen' },
    { model: 'gemini-3.1-flash-lite' },
  ];

  let lastError: unknown;
  for (const attemptTarget of attempts) {
    for (let retry = 0; retry < 2; retry++) {
      try {
        const client = getAiClient(attemptTarget.apiVersion);
        const response = await client.models.generateContent({
          model: attemptTarget.model,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: normalizedMime,
                  data: cleanBase64,
                },
              },
              {
                text: promptText,
              },
            ],
          },
        });
        return (response.text ?? '').trim();
      } catch (err) {
        lastError = err;
        if (isModelUnavailableError(err)) {
          break;
        }
        if (isTransientError(err)) {
          await sleep(350 * (retry + 1));
          continue;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Audio transcription failed across available Gemini models.');
}

const VALID_GEMINI_VOICES = new Set(['Charon', 'Kore', 'Zephyr', 'Fenrir', 'Puck']);

export async function synthesizeSpeechWithGemini(params: {
  text: string;
  language: SupportedLanguage;
  voiceName?: string;
}): Promise<string> {
  const detectedLang = detectTextLanguage(params.text, params.language);
  const voice =
    params.voiceName && VALID_GEMINI_VOICES.has(params.voiceName)
      ? params.voiceName
      : 'Charon';

  const langGuidance =
    detectedLang === 'bn'
      ? 'Speak natural, clear Bengali (বাংলা) at a calm, steady, reassuring pace. Pronounce complete Bengali words smoothly; never spell letters individually.'
      : detectedLang === 'hi'
      ? 'Speak natural, clear Hindi at a calm, steady, mature, reassuring pace. Pronounce complete Hindi words smoothly; never spell words letter by letter.'
      : detectedLang === 'hinglish'
      ? 'Speak natural Indian Hinglish (conversational Hindi mixed with Indian English words) at a calm, mature, reassuring pace with natural sentence phrasing. Never read words letter-by-letter.'
      : 'Speak calm, clear, mature, gender-neutral-sounding Indian English at a reassuring, moderate pace with natural punctuation pauses.';

  const attempts: Array<{
    apiVersion?: string;
    model: string;
    includeSpeechMetadata: boolean;
    includeSpeechConfig: boolean;
  }> = [
    { apiVersion: 'v1beta', model: 'gemini-3.8-flash-lite-tts', includeSpeechMetadata: true, includeSpeechConfig: true },
    { apiVersion: 'v1alpha', model: 'gemini-3.8-flash-lite-tts', includeSpeechMetadata: true, includeSpeechConfig: true },
    { apiVersion: 'v1beta', model: 'gemini-3.8-flash-tts', includeSpeechMetadata: true, includeSpeechConfig: true },
    { apiVersion: 'v1alpha', model: 'gemini-3.8-flash-lite-tts', includeSpeechMetadata: false, includeSpeechConfig: false },
    { apiVersion: 'v1beta', model: 'gemini-3.8-flash-lite-tts', includeSpeechMetadata: false, includeSpeechConfig: false },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const client = getAiClient(attempt.apiVersion);
      const part: Record<string, unknown> = { text: params.text };
      if (attempt.includeSpeechMetadata) {
        part.speechMetadata = { style: langGuidance };
      }
      const config: Record<string, unknown> = {
        responseModalities: ['AUDIO'],
      };
      if (attempt.includeSpeechConfig) {
        config.speechConfig = {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice },
          },
        };
      }

      const response = await client.models.generateContent({
        model: attempt.model,
        contents: [{ role: 'user', parts: [part as never] }],
        config: config as never,
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (base64Audio) {
        return base64Audio;
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('TTS model returned no audio data');
}

export type { CallAnalysisRecord };
