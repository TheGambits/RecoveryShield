import type {
  CallAnalysisRecord,
  ComplaintDraft,
  ContactShieldDraft,
  EvidenceItem,
  OfflineQueuedEvidence,
  RecoveryCase,
} from '../types/recovery.ts';
import {
  CORE_COMPLAINT_TEMPLATES_BUNDLE,
  type OfflineComplaintTemplatesBundle,
} from '../data/complaintTemplates.ts';

export const OFFLINE_DB_NAME = 'recovery-shield-offline-db';
export const OFFLINE_DB_VERSION = 1;

export interface OfflineWorkspaceSnapshot {
  liveCase: RecoveryCase;
  liveEvidence: EvidenceItem[];
  liveComplaints: ComplaintDraft[];
  liveCallAnalyses: CallAnalysisRecord[];
  liveContactShield: ContactShieldDraft;
  offlineQueue: OfflineQueuedEvidence[];
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('templates')) {
          db.createObjectStore('templates', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cases')) {
          db.createObjectStore('cases', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('evidence')) {
          const evStore = db.createObjectStore('evidence', { keyPath: 'id' });
          evStore.createIndex('caseId', 'caseId', { unique: false });
        }
        if (!db.objectStoreNames.contains('complaints')) {
          const cmpStore = db.createObjectStore('complaints', { keyPath: 'id' });
          cmpStore.createIndex('caseId', 'caseId', { unique: false });
        }
        if (!db.objectStoreNames.contains('calls')) {
          const callStore = db.createObjectStore('calls', { keyPath: 'id' });
          callStore.createIndex('caseId', 'caseId', { unique: false });
        }
        if (!db.objectStoreNames.contains('contactShield')) {
          db.createObjectStore('contactShield', { keyPath: 'caseId' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function txPromise<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  executor: (tx: IDBTransaction) => Promise<T> | T
): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(stores, mode);
      let resolvedValue: T | null = null;
      let done = false;

      tx.oncomplete = () => {
        done = true;
        resolve(resolvedValue);
      };
      tx.onerror = () => {
        if (!done) resolve(null);
      };
      tx.onabort = () => {
        if (!done) resolve(null);
      };

      Promise.resolve(executor(tx))
        .then((val) => {
          resolvedValue = val;
        })
        .catch(() => {
          resolvedValue = null;
        });
    } catch {
      resolve(null);
    }
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function postMessageToServiceWorker(message: {
  type: string;
  payload?: unknown;
}): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage(message);
      return;
    }
    const reg = await navigator.serviceWorker.getRegistration();
    const target = reg?.active || reg?.waiting || reg?.installing;
    target?.postMessage(message);
  } catch {
    // Ignore messaging errors when SW is unavailable
  }
}

export async function saveWorkspaceToOfflineDb(
  snapshot: OfflineWorkspaceSnapshot
): Promise<void> {
  const db = await openOfflineDb();
  if (db) {
    await txPromise(
      db,
      ['cases', 'evidence', 'complaints', 'calls', 'contactShield', 'meta'],
      'readwrite',
      async (tx) => {
        const casesStore = tx.objectStore('cases');
        const evStore = tx.objectStore('evidence');
        const cmpStore = tx.objectStore('complaints');
        const callStore = tx.objectStore('calls');
        const csStore = tx.objectStore('contactShield');
        const metaStore = tx.objectStore('meta');

        // Persist active case and meta pointers
        casesStore.put(snapshot.liveCase);
        metaStore.put({ key: 'active_case_id', value: snapshot.liveCase.id });
        metaStore.put({ key: 'offline_queue', value: snapshot.offlineQueue });
        metaStore.put({ key: 'last_synced_at', value: new Date().toISOString() });

        // Replace evidence records for this case cleanly so deletions stay accurate offline
        const existingEv = (await reqToPromise(evStore.getAll())) as EvidenceItem[];
        const nextEvIds = new Set(snapshot.liveEvidence.map((e) => e.id));
        for (const item of existingEv) {
          if (item.caseId === snapshot.liveCase.id && !nextEvIds.has(item.id)) {
            evStore.delete(item.id);
          }
        }
        for (const item of snapshot.liveEvidence) {
          evStore.put(item);
        }

        // Replace complaint drafts for this case cleanly
        const existingCmp = (await reqToPromise(cmpStore.getAll())) as ComplaintDraft[];
        const nextCmpIds = new Set(snapshot.liveComplaints.map((c) => c.id));
        for (const cmp of existingCmp) {
          if (cmp.caseId === snapshot.liveCase.id && !nextCmpIds.has(cmp.id)) {
            cmpStore.delete(cmp.id);
          }
        }
        for (const cmp of snapshot.liveComplaints) {
          cmpStore.put(cmp);
        }

        // Replace call analyses for this case cleanly
        const existingCalls = (await reqToPromise(callStore.getAll())) as CallAnalysisRecord[];
        const nextCallIds = new Set(snapshot.liveCallAnalyses.map((c) => c.id));
        for (const call of existingCalls) {
          if (call.caseId === snapshot.liveCase.id && !nextCallIds.has(call.id)) {
            callStore.delete(call.id);
          }
        }
        for (const call of snapshot.liveCallAnalyses) {
          callStore.put(call);
        }

        csStore.put({
          ...snapshot.liveContactShield,
          caseId: snapshot.liveCase.id,
        });
      }
    );
    db.close();
  }

  // Mirror snapshot to active Service Worker cache so GET /api/cases, /api/evidence, /api/complaints serve latest offline data
  await postMessageToServiceWorker({
    type: 'CACHE_WORKSPACE_SNAPSHOT',
    payload: {
      activeCase: snapshot.liveCase,
      evidence: snapshot.liveEvidence,
      complaints: snapshot.liveComplaints,
      callAnalyses: snapshot.liveCallAnalyses,
      contactShield: snapshot.liveContactShield,
      offlineQueue: snapshot.offlineQueue,
    },
  });
}

export async function loadWorkspaceFromOfflineDb(): Promise<Partial<OfflineWorkspaceSnapshot> | null> {
  const db = await openOfflineDb();
  if (!db) return null;

  const result = await txPromise(
    db,
    ['cases', 'evidence', 'complaints', 'calls', 'contactShield', 'meta'],
    'readonly',
    async (tx) => {
      const metaStore = tx.objectStore('meta');
      const casesStore = tx.objectStore('cases');
      const evStore = tx.objectStore('evidence');
      const cmpStore = tx.objectStore('complaints');
      const callStore = tx.objectStore('calls');
      const csStore = tx.objectStore('contactShield');

      const activeCaseMeta = (await reqToPromise(metaStore.get('active_case_id'))) as
        | { key: string; value: string }
        | undefined;
      const offlineQueueMeta = (await reqToPromise(metaStore.get('offline_queue'))) as
        | { key: string; value: OfflineQueuedEvidence[] }
        | undefined;

      const allCases = ((await reqToPromise(casesStore.getAll())) as RecoveryCase[]).sort((a, b) =>
        (b.updatedAt || '').localeCompare(a.updatedAt || '')
      );
      const targetCase =
        (activeCaseMeta?.value
          ? allCases.find((c) => c.id === activeCaseMeta.value)
          : undefined) || allCases[0];

      const allEvidence = (await reqToPromise(evStore.getAll())) as EvidenceItem[];
      const allComplaints = (await reqToPromise(cmpStore.getAll())) as ComplaintDraft[];
      const allCalls = (await reqToPromise(callStore.getAll())) as CallAnalysisRecord[];

      const caseId = targetCase?.id;
      const scopedEvidence = (
        caseId ? allEvidence.filter((e) => e.caseId === caseId) : allEvidence
      ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const scopedComplaints = (
        caseId ? allComplaints.filter((c) => c.caseId === caseId) : allComplaints
      ).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

      const scopedCalls = (
        caseId ? allCalls.filter((c) => c.caseId === caseId) : allCalls
      ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const contactShield = caseId
        ? ((await reqToPromise(csStore.get(caseId))) as ContactShieldDraft | undefined)
        : undefined;

      return {
        liveCase: targetCase,
        liveEvidence: scopedEvidence,
        liveComplaints: scopedComplaints,
        liveCallAnalyses: scopedCalls,
        liveContactShield: contactShield,
        offlineQueue: Array.isArray(offlineQueueMeta?.value) ? offlineQueueMeta.value : [],
      };
    }
  );

  db.close();
  return result;
}

export async function saveTemplatesToOfflineDb(
  bundle: OfflineComplaintTemplatesBundle
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  await txPromise(db, ['templates'], 'readwrite', (tx) => {
    tx.objectStore('templates').put({ id: 'core_bundle', ...bundle });
  });
  db.close();
}

export async function loadTemplatesOfflineFirst(): Promise<{
  bundle: OfflineComplaintTemplatesBundle;
  source: 'network_or_sw_cache' | 'indexeddb' | 'embedded';
}> {
  // 1. Try Service Worker / static precached JSON first (works both online & offline via SW)
  try {
    const res = await fetch('/offline-complaint-templates.json', { cache: 'default' });
    if (res.ok) {
      const parsed = (await res.json()) as OfflineComplaintTemplatesBundle;
      if (parsed && Array.isArray(parsed.templates) && parsed.templates.length > 0) {
        void saveTemplatesToOfflineDb(parsed);
        return { bundle: parsed, source: 'network_or_sw_cache' };
      }
    }
  } catch {
    // Fallback below
  }

  // 2. Try IndexedDB templates store
  const db = await openOfflineDb();
  if (db) {
    const stored = await txPromise(db, ['templates'], 'readonly', async (tx) => {
      return (await reqToPromise(tx.objectStore('templates').get('core_bundle'))) as
        | (OfflineComplaintTemplatesBundle & { id?: string })
        | undefined;
    });
    db.close();
    if (stored && Array.isArray(stored.templates) && stored.templates.length > 0) {
      return { bundle: stored, source: 'indexeddb' };
    }
  }

  // 3. Embedded resilient fallback (persisted to IDB for next read)
  void saveTemplatesToOfflineDb(CORE_COMPLAINT_TEMPLATES_BUNDLE);
  return { bundle: CORE_COMPLAINT_TEMPLATES_BUNDLE, source: 'embedded' };
}

export async function clearOfflineCaseData(caseIdOnly?: string): Promise<void> {
  const db = await openOfflineDb();
  if (db) {
    await txPromise(
      db,
      ['cases', 'evidence', 'complaints', 'calls', 'contactShield', 'meta'],
      'readwrite',
      async (tx) => {
        if (!caseIdOnly) {
          tx.objectStore('cases').clear();
          tx.objectStore('evidence').clear();
          tx.objectStore('complaints').clear();
          tx.objectStore('calls').clear();
          tx.objectStore('contactShield').clear();
          tx.objectStore('meta').clear();
        } else {
          tx.objectStore('cases').delete(caseIdOnly);
          tx.objectStore('contactShield').delete(caseIdOnly);
          const evStore = tx.objectStore('evidence');
          const evList = (await reqToPromise(evStore.getAll())) as EvidenceItem[];
          for (const e of evList) {
            if (e.caseId === caseIdOnly) evStore.delete(e.id);
          }
          const cmpStore = tx.objectStore('complaints');
          const cmpList = (await reqToPromise(cmpStore.getAll())) as ComplaintDraft[];
          for (const c of cmpList) {
            if (c.caseId === caseIdOnly) cmpStore.delete(c.id);
          }
          const callStore = tx.objectStore('calls');
          const callList = (await reqToPromise(callStore.getAll())) as CallAnalysisRecord[];
          for (const call of callList) {
            if (call.caseId === caseIdOnly) callStore.delete(call.id);
          }
        }
      }
    );
    db.close();
  }

  await postMessageToServiceWorker({
    type: 'CLEAR_OFFLINE_DATA',
    payload: caseIdOnly ? { caseId: caseIdOnly } : undefined,
  });
}
