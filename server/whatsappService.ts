import crypto from 'crypto';
import type { ContactShieldDeliveryRecord } from '../src/types/recovery.ts';
import { serverStore } from './store.ts';

// Process-scoped session signing secret when SESSION_SECRET env var is unset
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32);

function getSessionSecret(): Buffer | string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SESSION_SECRET;
}

export interface SessionPayload {
  sub: string;
  caseId: string;
  iat: number;
  exp: number;
}

export function createSessionToken(caseId: string, ttlSeconds = 12 * 3600): {
  token: string;
  expiresAt: string;
  sub: string;
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const sub = `rs-user-${crypto.randomBytes(8).toString('hex')}`;
  const payload: SessionPayload = {
    sub,
    caseId,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return {
    token: `${payloadB64}.${sig}`,
    expiresAt: new Date((nowSec + ttlSeconds) * 1000).toISOString(),
    sub,
  };
}

export function verifySessionToken(authHeader?: string): SessionPayload | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/);
  if (!match) return null;

  const [payloadB64, providedSig] = match[1].split('.');
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.caseId || !parsed.sub || typeof parsed.exp !== 'number') return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface WhatsappPublicStatus {
  whatsappApiConfigured: boolean;
  apiVersion: string;
  templateConfigured: boolean;
  templateName: string | null;
  templateLang: string;
  webhookVerifyConfigured: boolean;
  webhookSignatureConfigured: boolean;
  note: string;
}

function sanitizeApiVersion(raw?: string): string {
  const trimmed = (raw || 'v22.0').trim();
  return /^v\d+\.\d+$/.test(trimmed) ? trimmed : 'v22.0';
}

export function isWhatsappConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

export function getPublicWhatsappStatus(): WhatsappPublicStatus {
  const configured = isWhatsappConfigured();
  const apiVersion = sanitizeApiVersion(process.env.WHATSAPP_API_VERSION);
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME?.trim() || null;
  const templateLang = (process.env.WHATSAPP_TEMPLATE_LANG || 'en_US').trim();
  const webhookVerifyConfigured = Boolean(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim());
  const webhookSignatureConfigured = Boolean(process.env.WHATSAPP_APP_SECRET?.trim());

  return {
    whatsappApiConfigured: configured,
    apiVersion,
    templateConfigured: Boolean(templateName),
    templateName,
    templateLang,
    webhookVerifyConfigured,
    webhookSignatureConfigured,
    note: configured
      ? 'WhatsApp Business Platform Cloud API credentials detected on server.'
      : 'WhatsApp Cloud API credentials are not configured. Copy & manual WhatsApp/SMS share fallback is active.',
  };
}

export function normalizePhoneForWhatsapp(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  // Reject masked placeholders containing 'x' or 'X' or letters
  if (/[a-zA-Z]/.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) {
    // 10-digit Indian mobile numbers typically start 6-9; still accept 10 digits with 91 prefix
    return `91${digits}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export interface WhatsappSendResult {
  ok: boolean;
  httpStatus: number;
  messageId?: string;
  status: 'accepted' | 'failed';
  templateUsed?: string;
  errorCode?: string;
  errorMessage?: string;
}

function mapMetaApiError(
  httpStatus: number,
  waJson: { error?: { message?: string; code?: number; error_subcode?: number; type?: string } }
): { httpStatus: number; errorCode: string; errorMessage: string } {
  const code = waJson.error?.code;
  const rawMsg = waJson.error?.message || `Meta Cloud API returned HTTP ${httpStatus}`;

  if (httpStatus === 401 || code === 190) {
    return {
      httpStatus: 401,
      errorCode: 'INVALID_TOKEN',
      errorMessage:
        'WhatsApp Cloud API access token is invalid or expired on the server. Update WHATSAPP_ACCESS_TOKEN in server environment secrets.',
    };
  }
  if (httpStatus === 429 || code === 4 || code === 80007 || code === 130429 || code === 131056) {
    return {
      httpStatus: 429,
      errorCode: 'RATE_LIMITED',
      errorMessage: 'WhatsApp Cloud API rate limit reached. Please wait briefly before retrying.',
    };
  }
  if (code === 131047 || code === 131026) {
    return {
      httpStatus: 400,
      errorCode: 'TEMPLATE_REQUIRED',
      errorMessage:
        'WhatsApp policy requires an approved Message Template because this recipient has not messaged your business number in the last 24 hours. Configure WHATSAPP_TEMPLATE_NAME or use Copy / Share.',
    };
  }
  if (code === 132000 || code === 132001 || code === 132005 || code === 132012) {
    return {
      httpStatus: 400,
      errorCode: 'TEMPLATE_ERROR',
      errorMessage: `Approved WhatsApp template error (${code}): ${rawMsg}`,
    };
  }
  if (code === 100 || code === 131009) {
    return {
      httpStatus: 400,
      errorCode: 'INVALID_PARAMETERS',
      errorMessage: `WhatsApp API rejected parameters (${code}): ${rawMsg}`,
    };
  }
  return {
    httpStatus: httpStatus >= 400 && httpStatus < 600 ? httpStatus : 502,
    errorCode: code ? `META_${code}` : 'WHATSAPP_API_ERROR',
    errorMessage: rawMsg,
  };
}

export async function dispatchWhatsappCloudMessage(params: {
  recipientE164: string;
  messageContent: string;
  useTemplate?: boolean;
}): Promise<WhatsappSendResult> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const apiVersion = sanitizeApiVersion(process.env.WHATSAPP_API_VERSION);
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME?.trim();
  const templateLang = (process.env.WHATSAPP_TEMPLATE_LANG || 'en_US').trim();

  if (!token || !phoneNumberId) {
    return {
      ok: false,
      httpStatus: 503,
      status: 'failed',
      errorCode: 'WHATSAPP_NOT_CONFIGURED',
      errorMessage:
        'WhatsApp Cloud API credentials are not configured on the server. Use Copy Message or Share instead.',
    };
  }

  if (params.useTemplate && !templateName) {
    return {
      ok: false,
      httpStatus: 400,
      status: 'failed',
      errorCode: 'TEMPLATE_NOT_CONFIGURED',
      errorMessage:
        'Approved template mode was selected, but WHATSAPP_TEMPLATE_NAME is not configured on the server.',
    };
  }

  const useApprovedTemplate = Boolean(params.useTemplate && templateName);
  const payload = useApprovedTemplate
    ? {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: params.recipientE164,
        type: 'template',
        template: {
          name: templateName,
          language: { code: templateLang },
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: params.recipientE164,
        type: 'text',
        text: {
          preview_url: false,
          body: params.messageContent.trim().slice(0, 4096),
        },
      };

  const url = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(
    phoneNumberId
  )}/messages`;

  try {
    const waRes = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });

    const waJson = (await waRes.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string; message_status?: string }>;
      error?: { message?: string; code?: number; error_subcode?: number; type?: string };
    };

    if (waRes.ok && waJson.messages?.[0]?.id) {
      return {
        ok: true,
        httpStatus: 200,
        status: 'accepted',
        messageId: waJson.messages[0].id,
        templateUsed: useApprovedTemplate ? templateName : undefined,
      };
    }

    const mapped = mapMetaApiError(waRes.status, waJson);
    return {
      ok: false,
      httpStatus: mapped.httpStatus,
      status: 'failed',
      templateUsed: useApprovedTemplate ? templateName : undefined,
      errorCode: mapped.errorCode,
      errorMessage: mapped.errorMessage,
    };
  } catch (err) {
    const isTimeout = (err as Error)?.name === 'TimeoutError' || (err as Error)?.name === 'AbortError';
    return {
      ok: false,
      httpStatus: 502,
      status: 'failed',
      errorCode: isTimeout ? 'NETWORK_TIMEOUT' : 'NETWORK_ERROR',
      errorMessage: isTimeout
        ? 'Timed out waiting for WhatsApp Cloud API response.'
        : 'Network error communicating with WhatsApp Cloud API.',
    };
  }
}

export function verifyWebhookChallenge(query: Record<string, unknown>): {
  ok: boolean;
  status: number;
  body: string;
} {
  const expectedToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
  if (!expectedToken) {
    return { ok: false, status: 503, body: 'Webhook verify token is not configured on server.' };
  }

  const mode = typeof query['hub.mode'] === 'string' ? query['hub.mode'] : '';
  const token = typeof query['hub.verify_token'] === 'string' ? query['hub.verify_token'] : '';
  const challenge = typeof query['hub.challenge'] === 'string' ? query['hub.challenge'] : '';

  if (mode !== 'subscribe' || !token || !challenge) {
    return { ok: false, status: 403, body: 'Invalid webhook verification query.' };
  }

  const a = Buffer.from(token, 'utf8');
  const b = Buffer.from(expectedToken, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 403, body: 'Webhook verify token mismatch.' };
  }

  return { ok: true, status: 200, body: challenge };
}

export function verifyWebhookSignature(rawBody: Buffer | undefined, signatureHeader?: string): {
  ok: boolean;
  status: number;
  error?: string;
} {
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!appSecret) {
    return {
      ok: false,
      status: 503,
      error: 'WHATSAPP_APP_SECRET is not configured on server to verify webhook authenticity.',
    };
  }

  if (!rawBody || rawBody.length === 0) {
    return { ok: false, status: 400, error: 'Missing raw webhook payload.' };
  }

  if (!signatureHeader || typeof signatureHeader !== 'string') {
    return { ok: false, status: 401, error: 'Missing X-Hub-Signature-256 header.' };
  }

  const match = signatureHeader.match(/^sha256=([a-fA-F0-9]{64})$/);
  if (!match) {
    return { ok: false, status: 401, error: 'Malformed X-Hub-Signature-256 header.' };
  }

  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const providedBuf = Buffer.from(match[1].toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');

  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, status: 401, error: 'Invalid webhook HMAC signature.' };
  }

  return { ok: true, status: 200 };
}

export function processWhatsappWebhookPayload(payload: unknown): {
  processed: number;
  updatedRecords: ContactShieldDeliveryRecord[];
} {
  const updatedRecords: ContactShieldDeliveryRecord[] = [];
  let processed = 0;

  if (!payload || typeof payload !== 'object') {
    return { processed, updatedRecords };
  }

  const entries = Array.isArray((payload as { entry?: unknown[] }).entry)
    ? ((payload as { entry: unknown[] }).entry as Array<{
        changes?: Array<{
          field?: string;
          value?: {
            statuses?: Array<{
              id?: string;
              status?: string;
              timestamp?: string;
              errors?: Array<{ code?: number; title?: string; message?: string }>;
            }>;
          };
        }>;
      }>)
    : [];

  for (const entry of entries) {
    for (const change of entry?.changes || []) {
      const statuses = change?.value?.statuses;
      if (!Array.isArray(statuses)) continue;

      for (const st of statuses) {
        if (!st?.id || !st?.status) continue;
        const normalizedStatus = st.status.toLowerCase();
        if (
          normalizedStatus !== 'sent' &&
          normalizedStatus !== 'delivered' &&
          normalizedStatus !== 'read' &&
          normalizedStatus !== 'failed'
        ) {
          continue;
        }
        processed++;
        const isoTs =
          st.timestamp && /^\d+$/.test(st.timestamp)
            ? new Date(Number(st.timestamp) * 1000).toISOString()
            : new Date().toISOString();
        const firstErr = Array.isArray(st.errors) && st.errors[0] ? st.errors[0] : undefined;

        const res = serverStore.updateWhatsappMessageStatusByWamid({
          wamid: st.id,
          status: normalizedStatus,
          timestamp: isoTs,
          errorCode: firstErr?.code ? String(firstErr.code) : undefined,
          errorMessage: firstErr?.message || firstErr?.title || undefined,
        });
        if (res.updated && res.record) {
          updatedRecords.push(res.record);
        }
      }
    }
  }

  return { processed, updatedRecords };
}
