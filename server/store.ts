import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import type {
  CallAnalysisRecord,
  ComplaintDraft,
  ContactShieldDeliveryRecord,
  ContactShieldDraft,
  EvidenceItem,
  RecoveryCase,
} from '../src/types/recovery.ts';

function resolveWritableDataDir(): string {
  const primary = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(primary)) {
      fs.mkdirSync(primary, { recursive: true });
    }
    fs.accessSync(primary, fs.constants.W_OK);
    return primary;
  } catch {
    const fallback = path.join(os.tmpdir(), 'recovery-shield-data');
    if (!fs.existsSync(fallback)) {
      fs.mkdirSync(fallback, { recursive: true });
    }
    return fallback;
  }
}

const DATA_DIR = resolveWritableDataDir();
const DB_PATH = path.join(DATA_DIR, 'recovery_shield.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS cases (
    id TEXT PRIMARY KEY,
    is_demo INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    payload TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS evidence (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    incident_id TEXT,
    created_at TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_evidence_case_id ON evidence(case_id);

  CREATE TABLE IF NOT EXISTS complaints (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    complaint_type TEXT NOT NULL,
    request_key TEXT,
    updated_at TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_complaints_case_id ON complaints(case_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_complaints_req_type ON complaints(case_id, request_key, complaint_type);

  CREATE TABLE IF NOT EXISTS call_analyses (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    incident_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_calls_case_id ON call_analyses(case_id);

  CREATE TABLE IF NOT EXISTS contact_shields (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cs_case_id ON contact_shields(case_id);

  CREATE TABLE IF NOT EXISTS contact_shield_messages (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    recipient_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    whatsapp_message_id TEXT,
    status TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cs_msg_case_id ON contact_shield_messages(case_id);
  CREATE INDEX IF NOT EXISTS idx_cs_msg_wamid ON contact_shield_messages(whatsapp_message_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_cs_msg_idemp ON contact_shield_messages(case_id, idempotency_key, recipient_id);
`);

function parsePayload<T>(raw: unknown): T | null {
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export const serverStore = {
  getDbPath(): string {
    return DB_PATH;
  },

  upsertCase(c: RecoveryCase): RecoveryCase {
    const stmt = db.prepare(`
      INSERT INTO cases (id, is_demo, updated_at, payload)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        is_demo = excluded.is_demo,
        updated_at = excluded.updated_at,
        payload = excluded.payload
    `);
    stmt.run(c.id, c.isDemo ? 1 : 0, c.updatedAt, JSON.stringify(c));
    return c;
  },

  getCase(id: string): RecoveryCase | undefined {
    const row = db.prepare('SELECT payload FROM cases WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    return row ? parsePayload<RecoveryCase>(row.payload) || undefined : undefined;
  },

  listCases(includeDemo = false): RecoveryCase[] {
    const rows = (includeDemo
      ? db.prepare('SELECT payload FROM cases ORDER BY updated_at DESC').all()
      : db.prepare('SELECT payload FROM cases WHERE is_demo = 0 ORDER BY updated_at DESC').all()) as Array<{
      payload: string;
    }>;
    return rows
      .map((r) => parsePayload<RecoveryCase>(r.payload))
      .filter((x): x is RecoveryCase => Boolean(x));
  },

  deleteCase(id: string): boolean {
    const info = db.prepare('DELETE FROM cases WHERE id = ?').run(id);
    db.prepare('DELETE FROM evidence WHERE case_id = ?').run(id);
    db.prepare('DELETE FROM complaints WHERE case_id = ?').run(id);
    db.prepare('DELETE FROM call_analyses WHERE case_id = ?').run(id);
    db.prepare('DELETE FROM contact_shields WHERE case_id = ?').run(id);
    db.prepare('DELETE FROM contact_shield_messages WHERE case_id = ?').run(id);
    return Number(info.changes) > 0;
  },

  saveEvidence(item: EvidenceItem): EvidenceItem {
    const stmt = db.prepare(`
      INSERT INTO evidence (id, case_id, incident_id, created_at, payload)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        case_id = excluded.case_id,
        incident_id = excluded.incident_id,
        payload = excluded.payload
    `);
    stmt.run(
      item.id,
      item.caseId,
      item.incidentId || null,
      item.createdAt,
      JSON.stringify(item)
    );
    return item;
  },

  getEvidence(id: string): EvidenceItem | undefined {
    const row = db.prepare('SELECT payload FROM evidence WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    return row ? parsePayload<EvidenceItem>(row.payload) || undefined : undefined;
  },

  getEvidenceForCase(caseId: string): EvidenceItem[] {
    const rows = db
      .prepare('SELECT payload FROM evidence WHERE case_id = ? ORDER BY created_at DESC')
      .all(caseId) as Array<{ payload: string }>;
    return rows
      .map((r) => parsePayload<EvidenceItem>(r.payload))
      .filter((x): x is EvidenceItem => Boolean(x));
  },

  deleteEvidence(id: string): boolean {
    const info = db.prepare('DELETE FROM evidence WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  },

  findComplaintsByRequestKey(caseId: string, requestKey: string): ComplaintDraft[] {
    const rows = db
      .prepare(
        'SELECT payload FROM complaints WHERE case_id = ? AND request_key = ? ORDER BY updated_at DESC'
      )
      .all(caseId, requestKey) as Array<{ payload: string }>;
    return rows
      .map((r) => parsePayload<ComplaintDraft>(r.payload))
      .filter((x): x is ComplaintDraft => Boolean(x));
  },

  saveComplaint(draft: ComplaintDraft): ComplaintDraft {
    if (draft.requestKey) {
      const existing = db
        .prepare(
          'SELECT payload FROM complaints WHERE case_id = ? AND request_key = ? AND complaint_type = ?'
        )
        .get(draft.caseId, draft.requestKey, draft.complaintType) as
        | { payload: string }
        | undefined;
      if (existing) {
        const parsed = parsePayload<ComplaintDraft>(existing.payload);
        if (parsed && parsed.id !== draft.id) {
          // Idempotent reuse of original complaint id on retry
          const merged: ComplaintDraft = {
            ...draft,
            id: parsed.id,
            complaintNumber: parsed.complaintNumber || draft.complaintNumber,
            createdAt: parsed.createdAt,
          };
          db.prepare('UPDATE complaints SET updated_at = ?, payload = ? WHERE id = ?').run(
            merged.updatedAt,
            JSON.stringify(merged),
            merged.id
          );
          return merged;
        }
      }
    }

    const stmt = db.prepare(`
      INSERT INTO complaints (id, case_id, complaint_type, request_key, updated_at, payload)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        case_id = excluded.case_id,
        complaint_type = excluded.complaint_type,
        request_key = COALESCE(complaints.request_key, excluded.request_key),
        updated_at = excluded.updated_at,
        payload = excluded.payload
    `);
    stmt.run(
      draft.id,
      draft.caseId,
      draft.complaintType,
      draft.requestKey || null,
      draft.updatedAt,
      JSON.stringify(draft)
    );
    return draft;
  },

  getComplaint(id: string): ComplaintDraft | undefined {
    const row = db.prepare('SELECT payload FROM complaints WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    return row ? parsePayload<ComplaintDraft>(row.payload) || undefined : undefined;
  },

  getComplaintsForCase(caseId: string): ComplaintDraft[] {
    const rows = db
      .prepare('SELECT payload FROM complaints WHERE case_id = ? ORDER BY updated_at DESC')
      .all(caseId) as Array<{ payload: string }>;
    return rows
      .map((r) => parsePayload<ComplaintDraft>(r.payload))
      .filter((x): x is ComplaintDraft => Boolean(x));
  },

  listAllComplaints(): ComplaintDraft[] {
    const rows = db
      .prepare('SELECT payload FROM complaints ORDER BY updated_at DESC')
      .all() as Array<{ payload: string }>;
    return rows
      .map((r) => parsePayload<ComplaintDraft>(r.payload))
      .filter((x): x is ComplaintDraft => Boolean(x));
  },

  deleteComplaint(id: string): boolean {
    const info = db.prepare('DELETE FROM complaints WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  },

  saveCallAnalysis(record: CallAnalysisRecord): CallAnalysisRecord {
    const stmt = db.prepare(`
      INSERT INTO call_analyses (id, case_id, incident_id, created_at, payload)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        case_id = excluded.case_id,
        payload = excluded.payload
    `);
    stmt.run(
      record.id,
      record.caseId,
      record.incidentId,
      record.createdAt,
      JSON.stringify(record)
    );
    return record;
  },

  getCallAnalysis(id: string): CallAnalysisRecord | undefined {
    const row = db.prepare('SELECT payload FROM call_analyses WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    return row ? parsePayload<CallAnalysisRecord>(row.payload) || undefined : undefined;
  },

  getCallsForCase(caseId: string): CallAnalysisRecord[] {
    const rows = db
      .prepare('SELECT payload FROM call_analyses WHERE case_id = ? ORDER BY created_at DESC')
      .all(caseId) as Array<{ payload: string }>;
    return rows
      .map((r) => parsePayload<CallAnalysisRecord>(r.payload))
      .filter((x): x is CallAnalysisRecord => Boolean(x));
  },

  deleteCallAnalysis(id: string): boolean {
    const info = db.prepare('DELETE FROM call_analyses WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  },

  saveContactShield(draft: ContactShieldDraft): ContactShieldDraft {
    const stmt = db.prepare(`
      INSERT INTO contact_shields (id, case_id, updated_at, payload)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        case_id = excluded.case_id,
        updated_at = excluded.updated_at,
        payload = excluded.payload
    `);
    stmt.run(
      draft.id,
      draft.caseId,
      draft.sentAt || new Date().toISOString(),
      JSON.stringify(draft)
    );
    return draft;
  },

  getContactShieldForCase(caseId: string): ContactShieldDraft | undefined {
    const row = db
      .prepare('SELECT payload FROM contact_shields WHERE case_id = ? ORDER BY updated_at DESC LIMIT 1')
      .get(caseId) as { payload: string } | undefined;
    return row ? parsePayload<ContactShieldDraft>(row.payload) || undefined : undefined;
  },

  findContactShieldMessageByIdempotency(
    caseId: string,
    idempotencyKey: string,
    recipientId: string
  ): import('../src/types/recovery.ts').ContactShieldDeliveryRecord | undefined {
    const row = db
      .prepare(
        'SELECT payload FROM contact_shield_messages WHERE case_id = ? AND idempotency_key = ? AND recipient_id = ?'
      )
      .get(caseId, idempotencyKey, recipientId) as { payload: string } | undefined;
    return row
      ? parsePayload<import('../src/types/recovery.ts').ContactShieldDeliveryRecord>(row.payload) ||
          undefined
      : undefined;
  },

  upsertContactShieldMessage(
    caseId: string,
    idempotencyKey: string,
    record: import('../src/types/recovery.ts').ContactShieldDeliveryRecord
  ): import('../src/types/recovery.ts').ContactShieldDeliveryRecord {
    const now = record.statusUpdatedAt || record.timestamp || new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO contact_shield_messages (
        id, case_id, recipient_id, idempotency_key, whatsapp_message_id, status, updated_at, payload
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        whatsapp_message_id = COALESCE(excluded.whatsapp_message_id, contact_shield_messages.whatsapp_message_id),
        status = excluded.status,
        updated_at = excluded.updated_at,
        payload = excluded.payload
    `);
    stmt.run(
      record.id,
      caseId,
      record.recipientId,
      idempotencyKey,
      record.messageId || null,
      record.status,
      now,
      JSON.stringify(record)
    );
    return record;
  },

  listContactShieldMessagesForCase(
    caseId: string
  ): import('../src/types/recovery.ts').ContactShieldDeliveryRecord[] {
    const rows = db
      .prepare('SELECT payload FROM contact_shield_messages WHERE case_id = ? ORDER BY updated_at DESC')
      .all(caseId) as Array<{ payload: string }>;
    return rows
      .map((r) =>
        parsePayload<import('../src/types/recovery.ts').ContactShieldDeliveryRecord>(r.payload)
      )
      .filter((x): x is import('../src/types/recovery.ts').ContactShieldDeliveryRecord =>
        Boolean(x)
      );
  },

  updateWhatsappMessageStatusByWamid(params: {
    wamid: string;
    status: 'sent' | 'delivered' | 'read' | 'failed';
    timestamp: string;
    errorCode?: string;
    errorMessage?: string;
  }): {
    updated: boolean;
    caseId?: string;
    record?: import('../src/types/recovery.ts').ContactShieldDeliveryRecord;
  } {
    const row = db
      .prepare('SELECT id, case_id, payload FROM contact_shield_messages WHERE whatsapp_message_id = ?')
      .get(params.wamid) as { id: string; case_id: string; payload: string } | undefined;

    if (!row) {
      return { updated: false };
    }

    const existing = parsePayload<import('../src/types/recovery.ts').ContactShieldDeliveryRecord>(
      row.payload
    );
    if (!existing) {
      return { updated: false };
    }

    const rank: Record<string, number> = {
      sending: 1,
      accepted: 2,
      pending: 2,
      sent: 3,
      delivered: 4,
      read: 5,
    };
    const currRank = rank[existing.status] || 0;
    const nextRank = rank[params.status] || 0;

    // Never regress an already delivered/read status back to sent
    let finalStatus = existing.status;
    if (params.status === 'failed') {
      if (currRank < 4) {
        finalStatus = 'failed';
      }
    } else if (nextRank >= currRank) {
      finalStatus = params.status;
    }

    const updatedRecord: import('../src/types/recovery.ts').ContactShieldDeliveryRecord = {
      ...existing,
      status: finalStatus,
      statusUpdatedAt: params.timestamp,
      ...(params.errorCode ? { errorCode: params.errorCode } : {}),
      ...(params.errorMessage ? { error: params.errorMessage } : {}),
    };

    db.prepare(
      'UPDATE contact_shield_messages SET status = ?, updated_at = ?, payload = ? WHERE id = ?'
    ).run(finalStatus, params.timestamp, JSON.stringify(updatedRecord), row.id);

    // Synchronize the parent contact_shields draft logs & aggregate deliveryStatus
    const csRow = db
      .prepare('SELECT id, payload FROM contact_shields WHERE case_id = ? ORDER BY updated_at DESC LIMIT 1')
      .get(row.case_id) as { id: string; payload: string } | undefined;
    if (csRow) {
      const draft = parsePayload<ContactShieldDraft>(csRow.payload);
      if (draft) {
        const nextLogs = (draft.deliveryLogs || []).map((log) =>
          log.messageId === params.wamid || log.id === updatedRecord.id ? updatedRecord : log
        );
        const statuses = nextLogs.map((l) => l.status);
        let aggregate: ContactShieldDraft['deliveryStatus'] = draft.deliveryStatus;
        if (statuses.some((s) => s === 'delivered' || s === 'read')) {
          aggregate = 'delivered';
        } else if (statuses.some((s) => s === 'sent')) {
          aggregate = 'sent';
        } else if (statuses.some((s) => s === 'accepted')) {
          aggregate = 'accepted';
        } else if (statuses.every((s) => s === 'failed')) {
          aggregate = 'failed';
        }
        const nextDraft: ContactShieldDraft = {
          ...draft,
          deliveryLogs: nextLogs,
          deliveryStatus: aggregate,
        };
        db.prepare('UPDATE contact_shields SET updated_at = ?, payload = ? WHERE id = ?').run(
          params.timestamp,
          JSON.stringify(nextDraft),
          csRow.id
        );
      }
    }

    return { updated: true, caseId: row.case_id, record: updatedRecord };
  },

  clearAll(): void {
    db.exec(`
      DELETE FROM cases;
      DELETE FROM evidence;
      DELETE FROM complaints;
      DELETE FROM call_analyses;
      DELETE FROM contact_shields;
      DELETE FROM contact_shield_messages;
    `);
  },
};
