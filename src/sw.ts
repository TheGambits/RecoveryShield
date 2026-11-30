/// <reference lib="es2022" />

declare global {
  interface Window {
    __WB_MANIFEST?: Array<{ url: string; revision?: string | null } | string>;
  }
}

interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwFetchEvent extends SwExtendableEvent {
  readonly request: Request;
  respondWith(response: Response | Promise<Response>): void;
}

interface SwMessageEvent extends SwExtendableEvent {
  readonly data: { type?: string; payload?: unknown } | null;
}

interface SwGlobalScope {
  readonly caches: CacheStorage;
  readonly indexedDB: IDBFactory;
  readonly location: Location;
  readonly clients: {
    claim(): Promise<void>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
}

const sw = self as unknown as SwGlobalScope;

const PRECACHE_NAME = 'rs-precache-v2';
const TEMPLATES_CACHE = 'rs-templates-v2';
const API_DATA_CACHE = 'rs-api-data-v2';
const STATIC_CACHE = 'rs-static-v2';
const FONTS_CACHE = 'rs-fonts-v2';

const ACTIVE_CACHES = new Set([
  PRECACHE_NAME,
  TEMPLATES_CACHE,
  API_DATA_CACHE,
  STATIC_CACHE,
  FONTS_CACHE,
]);

const OFFLINE_DB_NAME = 'recovery-shield-offline-db';
const OFFLINE_DB_VERSION = 1;

const CORE_SHELL_URLS = [
  '/',
  '/index.html',
  '/offline-complaint-templates.json',
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
];

const EMBEDDED_CORE_TEMPLATES_FALLBACK = {
  version: '1.0.0',
  updatedAt: '2026-11-29T00:00:00.000Z',
  disclaimer:
    'Recovery Shield is an AI-assisted safety and complaint preparation tool. It is NOT a law firm, police service, RBI authority, or substitute for official reporting. Always review generated text and verify accuracy before submitting on an official government or regulatory portal.',
  emergencyHelplines: [
    { name: 'National Cyber Crime Helpline', number: '1930', url: 'https://cybercrime.gov.in' },
    { name: 'Emergency Response Support System (Police)', number: '112', url: 'https://digitalpolice.gov.in' },
    { name: 'RBI Sachet Portal', number: '14440', url: 'https://sachet.rbi.org.in' },
    { name: 'Tele-MANAS Mental Health Helpline', number: '14416', url: 'https://telemanas.mohfw.gov.in' },
  ],
  templates: [
    {
      complaintType: 'rbi_sachet',
      codePrefix: 'CMP-RBI',
      title: 'RBI Sachet Portal Complaint Draft',
      portalName: 'RBI Sachet (sachet.rbi.org.in)',
      portalUrl: 'https://sachet.rbi.org.in',
      recipientHeader: 'To,\nThe Reserve Bank of India — Sachet Portal',
      subjectTemplate:
        'Complaint regarding alleged unauthorized digital lending and coercive recovery practices by {{loanAppName}}',
      reliefRequested:
        'Verification of lending authorization of the reported digital app and regulatory action against coercive recovery practices.',
      sectionPlaceholders: [
        '1. RECIPIENT / AUTHORITY',
        '2. DATE & PLACE',
        '3. SUBJECT',
        '4. COMPLAINANT DETAILS',
        '5. OPPOSITE PARTY / APP / AGENT DETAILS',
        '6. CHRONOLOGICAL FACTUAL STATEMENT',
        '7. AVAILABLE SUPPORTING EVIDENCE',
        '8. SPECIFIC RELIEF REQUESTED',
        '9. DECLARATION & VERIFICATION',
      ],
    },
    {
      complaintType: 'cyber_crime',
      codePrefix: 'CMP-CYB',
      title: 'National Cyber Crime Portal Draft',
      portalName: 'National Cyber Crime Portal (cybercrime.gov.in)',
      portalUrl: 'https://cybercrime.gov.in',
      recipientHeader: 'To,\nThe National Cyber Crime Reporting Portal / Cyber Crime Cell',
      subjectTemplate:
        'Formal complaint regarding digital intimidation, threats, and contact-shaming linked to {{loanAppName}}',
      reliefRequested:
        'Investigation of the reported phone numbers and digital handles, preservation of telecom/messaging records, and protective cyber action.',
      sectionPlaceholders: [
        '1. RECIPIENT / AUTHORITY',
        '2. DATE & PLACE',
        '3. SUBJECT',
        '4. COMPLAINANT DETAILS',
        '5. OPPOSITE PARTY / APP / AGENT DETAILS',
        '6. CHRONOLOGICAL FACTUAL STATEMENT',
        '7. AVAILABLE SUPPORTING EVIDENCE',
        '8. SPECIFIC RELIEF REQUESTED',
        '9. DECLARATION & VERIFICATION',
      ],
    },
    {
      complaintType: 'police',
      codePrefix: 'CMP-POL',
      title: 'Local Police Station Complaint Draft',
      portalName: 'Local Police Station / ERSS 112',
      portalUrl: 'https://digitalpolice.gov.in',
      recipientHeader:
        'To,\nThe Station House Officer (SHO),\n[Local Police Station — To be filled]',
      subjectTemplate:
        'Written complaint regarding criminal intimidation, abusive calls, and harassment linked to {{loanAppName}}',
      reliefRequested:
        'Registration of complaint/DDR and preventive action to stop ongoing threats, extortion demands, and contact harassment.',
      sectionPlaceholders: [
        '1. RECIPIENT / AUTHORITY',
        '2. DATE & PLACE',
        '3. SUBJECT',
        '4. COMPLAINANT DETAILS',
        '5. OPPOSITE PARTY / APP / AGENT DETAILS',
        '6. CHRONOLOGICAL FACTUAL STATEMENT',
        '7. AVAILABLE SUPPORTING EVIDENCE',
        '8. SPECIFIC RELIEF REQUESTED',
        '9. DECLARATION & VERIFICATION',
      ],
    },
  ],
};

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!sw.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = sw.indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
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
    } catch {
      resolve(null);
    }
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function jsonResponse(payload: unknown, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extraHeaders || {}),
    },
  });
}

async function seedTemplatesInCacheAndIdb(): Promise<void> {
  let templateBundle: Record<string, unknown> = EMBEDDED_CORE_TEMPLATES_FALLBACK;
  try {
    const res = await fetch('/offline-complaint-templates.json', { cache: 'no-cache' });
    if (res.ok) {
      const cache = await sw.caches.open(TEMPLATES_CACHE);
      await cache.put('/offline-complaint-templates.json', res.clone());
      const parsed = (await res.json()) as Record<string, unknown>;
      if (parsed && Array.isArray(parsed.templates)) {
        templateBundle = parsed;
      }
    }
  } catch {
    // Use embedded fallback if offline during install
    try {
      const cache = await sw.caches.open(TEMPLATES_CACHE);
      await cache.put(
        '/offline-complaint-templates.json',
        jsonResponse(templateBundle, { 'X-Recovery-Shield-Templates': 'embedded-seed' })
      );
    } catch {
      // Ignore cache failure
    }
  }

  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction(['templates'], 'readwrite');
    tx.objectStore('templates').put({ id: 'core_bundle', ...templateBundle });
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

interface SnapshotPayload {
  activeCase?: Record<string, unknown> & { id?: string };
  evidence?: Array<Record<string, unknown> & { id?: string; caseId?: string }>;
  complaints?: Array<Record<string, unknown> & { id?: string; caseId?: string }>;
  callAnalyses?: Array<Record<string, unknown> & { id?: string; caseId?: string }>;
  contactShield?: (Record<string, unknown> & { caseId?: string }) | null;
  offlineQueue?: Array<Record<string, unknown>>;
}

async function persistSnapshotToIdbAndCache(payload: SnapshotPayload): Promise<void> {
  const activeCase = payload.activeCase;
  const evidence = Array.isArray(payload.evidence) ? payload.evidence : [];
  const complaints = Array.isArray(payload.complaints) ? payload.complaints : [];
  const calls = Array.isArray(payload.callAnalyses) ? payload.callAnalyses : [];
  const contactShield = payload.contactShield || null;
  const caseId = typeof activeCase?.id === 'string' ? activeCase.id : undefined;

  const db = await openOfflineDb();
  if (db) {
    try {
      const tx = db.transaction(
        ['cases', 'evidence', 'complaints', 'calls', 'contactShield', 'meta'],
        'readwrite'
      );
      const casesStore = tx.objectStore('cases');
      const evStore = tx.objectStore('evidence');
      const cmpStore = tx.objectStore('complaints');
      const callStore = tx.objectStore('calls');
      const csStore = tx.objectStore('contactShield');
      const metaStore = tx.objectStore('meta');

      if (activeCase && caseId) {
        casesStore.put(activeCase);
        metaStore.put({ key: 'active_case_id', value: caseId });

        const existingEv = (await idbReq(evStore.getAll())) as Array<{ id: string; caseId?: string }>;
        const nextEvIds = new Set(evidence.map((e) => e.id).filter(Boolean));
        for (const item of existingEv) {
          if (item.caseId === caseId && !nextEvIds.has(item.id)) {
            evStore.delete(item.id);
          }
        }

        const existingCmp = (await idbReq(cmpStore.getAll())) as Array<{
          id: string;
          caseId?: string;
        }>;
        const nextCmpIds = new Set(complaints.map((c) => c.id).filter(Boolean));
        for (const item of existingCmp) {
          if (item.caseId === caseId && !nextCmpIds.has(item.id)) {
            cmpStore.delete(item.id);
          }
        }

        const existingCalls = (await idbReq(callStore.getAll())) as Array<{
          id: string;
          caseId?: string;
        }>;
        const nextCallIds = new Set(calls.map((c) => c.id).filter(Boolean));
        for (const item of existingCalls) {
          if (item.caseId === caseId && !nextCallIds.has(item.id)) {
            callStore.delete(item.id);
          }
        }
      }

      for (const item of evidence) {
        if (item.id) evStore.put(item);
      }
      for (const item of complaints) {
        if (item.id) cmpStore.put(item);
      }
      for (const item of calls) {
        if (item.id) callStore.put(item);
      }
      if (contactShield && caseId) {
        csStore.put({ ...contactShield, caseId });
      }
      if (Array.isArray(payload.offlineQueue)) {
        metaStore.put({ key: 'offline_queue', value: payload.offlineQueue });
      }

      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } finally {
      db.close();
    }
  }

  // Also synthesize fresh API cache entries so GET /api/cases, /api/evidence, /api/complaints work offline even before a fresh GET
  try {
    const apiCache = await sw.caches.open(API_DATA_CACHE);
    const workspaceBody = {
      cases: activeCase ? [activeCase] : [],
      latestCase: activeCase || null,
      evidence,
      complaints,
      callAnalyses: calls,
      contactShield,
    };
    await apiCache.put('/api/cases', jsonResponse(workspaceBody));
    if (caseId) {
      await apiCache.put(
        `/api/cases?caseId=${encodeURIComponent(caseId)}`,
        jsonResponse(workspaceBody)
      );
      await apiCache.put(
        `/api/evidence?caseId=${encodeURIComponent(caseId)}`,
        jsonResponse({ evidence })
      );
      await apiCache.put(
        `/api/complaints?caseId=${encodeURIComponent(caseId)}`,
        jsonResponse({ complaints })
      );
      await apiCache.put(
        `/api/calls?caseId=${encodeURIComponent(caseId)}`,
        jsonResponse({ calls })
      );
    }
    await apiCache.put('/api/evidence', jsonResponse({ evidence }));
    await apiCache.put('/api/complaints', jsonResponse({ complaints }));
  } catch {
    // Ignore cache write errors
  }
}

async function clearOfflineCaseRecords(caseId?: string): Promise<void> {
  const db = await openOfflineDb();
  if (db) {
    try {
      const tx = db.transaction(
        ['cases', 'evidence', 'complaints', 'calls', 'contactShield', 'meta'],
        'readwrite'
      );
      if (!caseId) {
        tx.objectStore('cases').clear();
        tx.objectStore('evidence').clear();
        tx.objectStore('complaints').clear();
        tx.objectStore('calls').clear();
        tx.objectStore('contactShield').clear();
        tx.objectStore('meta').clear();
      } else {
        tx.objectStore('cases').delete(caseId);
        tx.objectStore('contactShield').delete(caseId);
        const evStore = tx.objectStore('evidence');
        const evItems = (await idbReq(evStore.getAll())) as Array<{ id: string; caseId?: string }>;
        for (const item of evItems) {
          if (item.caseId === caseId) evStore.delete(item.id);
        }
        const cmpStore = tx.objectStore('complaints');
        const cmpItems = (await idbReq(cmpStore.getAll())) as Array<{
          id: string;
          caseId?: string;
        }>;
        for (const item of cmpItems) {
          if (item.caseId === caseId) cmpStore.delete(item.id);
        }
        const callStore = tx.objectStore('calls');
        const callItems = (await idbReq(callStore.getAll())) as Array<{
          id: string;
          caseId?: string;
        }>;
        for (const item of callItems) {
          if (item.caseId === caseId) callStore.delete(item.id);
        }
      }
      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } finally {
      db.close();
    }
  }

  try {
    await sw.caches.delete(API_DATA_CACHE);
  } catch {
    // Ignore
  }
}

async function syncApiResponseIntoIdb(url: URL, data: unknown): Promise<void> {
  if (!data || typeof data !== 'object') return;
  const record = data as Record<string, unknown>;
  const db = await openOfflineDb();
  if (!db) return;

  try {
    const tx = db.transaction(
      ['cases', 'evidence', 'complaints', 'calls', 'contactShield', 'meta'],
      'readwrite'
    );
    const casesStore = tx.objectStore('cases');
    const evStore = tx.objectStore('evidence');
    const cmpStore = tx.objectStore('complaints');
    const callStore = tx.objectStore('calls');
    const csStore = tx.objectStore('contactShield');
    const metaStore = tx.objectStore('meta');

    if (Array.isArray(record.cases)) {
      for (const c of record.cases) {
        if (c && typeof c === 'object' && (c as { id?: string }).id) {
          casesStore.put(c);
        }
      }
    }

    const singleCase = (record.latestCase || record.case) as
      | (Record<string, unknown> & { id?: string })
      | undefined;
    if (singleCase && singleCase.id) {
      casesStore.put(singleCase);
      metaStore.put({ key: 'active_case_id', value: singleCase.id });
    }

    if (Array.isArray(record.evidence)) {
      for (const ev of record.evidence) {
        if (ev && typeof ev === 'object' && (ev as { id?: string }).id) {
          evStore.put(ev);
        }
      }
    } else if (record.evidence && typeof record.evidence === 'object') {
      const ev = record.evidence as { id?: string };
      if (ev.id) evStore.put(ev);
    }

    if (Array.isArray(record.complaints)) {
      for (const cmp of record.complaints) {
        if (cmp && typeof cmp === 'object' && (cmp as { id?: string }).id) {
          cmpStore.put(cmp);
        }
      }
    } else if (record.complaint && typeof record.complaint === 'object') {
      const cmp = record.complaint as { id?: string };
      if (cmp.id) cmpStore.put(cmp);
    }

    const callsArr = record.callAnalyses || record.calls;
    if (Array.isArray(callsArr)) {
      for (const call of callsArr) {
        if (call && typeof call === 'object' && (call as { id?: string }).id) {
          callStore.put(call);
        }
      }
    } else if (record.callAnalysis && typeof record.callAnalysis === 'object') {
      const call = record.callAnalysis as { id?: string };
      if (call.id) callStore.put(call);
    }

    if (record.contactShield && typeof record.contactShield === 'object') {
      const cs = record.contactShield as { caseId?: string };
      if (cs.caseId) csStore.put(cs);
    }

    // Handle DELETE responses cleanly so deleted items don't resurrect offline
    if (record.deleted === true && typeof record.id === 'string') {
      if (url.pathname.startsWith('/api/evidence/')) evStore.delete(record.id);
      if (url.pathname.startsWith('/api/complaints/')) cmpStore.delete(record.id);
      if (url.pathname.startsWith('/api/calls/')) callStore.delete(record.id);
      if (url.pathname.startsWith('/api/cases/')) casesStore.delete(record.id);
    }
    if (record.cleared === true) {
      casesStore.clear();
      evStore.clear();
      cmpStore.clear();
      callStore.clear();
      csStore.clear();
      metaStore.clear();
    }

    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

async function buildOfflineResponseFromIdb(url: URL): Promise<Response | null> {
  const db = await openOfflineDb();
  if (!db) return null;

  try {
    const pathname = url.pathname;
    const requestedCaseId = url.searchParams.get('caseId') || '';

    if (pathname === '/api/cases' || /^\/api\/cases\/[^/]+$/.test(pathname)) {
      const tx = db.transaction(
        ['cases', 'evidence', 'complaints', 'calls', 'contactShield', 'meta'],
        'readonly'
      );
      const allCases = ((await idbReq(tx.objectStore('cases').getAll())) as Array<
        Record<string, unknown> & { id: string; updatedAt?: string }
      >).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

      const activeMeta = (await idbReq(tx.objectStore('meta').get('active_case_id'))) as
        | { value?: string }
        | undefined;
      const paramId = pathname.startsWith('/api/cases/')
        ? decodeURIComponent(pathname.replace('/api/cases/', ''))
        : requestedCaseId || activeMeta?.value || '';

      const targetCase = (paramId ? allCases.find((c) => c.id === paramId) : undefined) || allCases[0] || null;
      const caseId = targetCase?.id || paramId;

      const allEv = (await idbReq(tx.objectStore('evidence').getAll())) as Array<
        Record<string, unknown> & { caseId?: string; createdAt?: string }
      >;
      const allCmp = (await idbReq(tx.objectStore('complaints').getAll())) as Array<
        Record<string, unknown> & { caseId?: string; updatedAt?: string }
      >;
      const allCalls = (await idbReq(tx.objectStore('calls').getAll())) as Array<
        Record<string, unknown> & { caseId?: string; createdAt?: string }
      >;

      const evidence = (caseId ? allEv.filter((e) => e.caseId === caseId) : allEv).sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );
      const complaints = (caseId ? allCmp.filter((c) => c.caseId === caseId) : allCmp).sort(
        (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')
      );
      const callAnalyses = (caseId ? allCalls.filter((c) => c.caseId === caseId) : allCalls).sort(
        (a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')
      );
      const contactShield = caseId
        ? await idbReq(tx.objectStore('contactShield').get(caseId))
        : null;

      if (pathname === '/api/cases') {
        return jsonResponse(
          {
            cases: allCases,
            latestCase: targetCase,
            evidence,
            complaints,
            callAnalyses,
            contactShield: contactShield || null,
            offlineCached: true,
          },
          { 'X-Recovery-Shield-Offline': 'sw-indexeddb' }
        );
      }

      if (!targetCase) {
        return new Response(JSON.stringify({ error: 'Case not found offline.' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return jsonResponse(
        {
          case: targetCase,
          evidence,
          complaints,
          callAnalyses,
          contactShield: contactShield || null,
          offlineCached: true,
        },
        { 'X-Recovery-Shield-Offline': 'sw-indexeddb' }
      );
    }

    if (/^\/api\/cases\/[^/]+\/progress$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split('/')[3] || '');
      const tx = db.transaction(['cases', 'evidence', 'complaints'], 'readonly');
      const found = (await idbReq(tx.objectStore('cases').get(id))) as
        | { caseStatus?: string }
        | undefined;
      const evidence = ((await idbReq(tx.objectStore('evidence').getAll())) as Array<{
        caseId?: string;
      }>).filter((e) => e.caseId === id);
      const complaints = ((await idbReq(tx.objectStore('complaints').getAll())) as Array<{
        caseId?: string;
        draftStatus?: string;
      }>).filter((c) => c.caseId === id);

      const proofCollected = evidence.length > 0;
      const complaintReady = complaints.length > 0;
      const simulatedSent = complaints.some((c) => c.draftStatus === 'simulated_submitted');
      const manualSent =
        found?.caseStatus === 'submitted_manual' ||
        complaints.some((c) => c.draftStatus === 'submitted_manual');

      return jsonResponse(
        {
          caseId: id,
          proofCollected,
          evidenceCount: evidence.length,
          complaintReady,
          complaintsReadyCount: complaints.length,
          complaintSent: simulatedSent || manualSent,
          sentType: simulatedSent ? 'simulated' : manualSent ? 'manual_marked' : 'none',
          statusSummaryHindi: complaintReady
            ? 'Offline mode: Aapka evidence aur complaint drafts device par surakshit hain.'
            : proofCollected
            ? 'Offline mode: Aapka evidence device par save hai. Aap offline complaint drafts bana sakte hain.'
            : 'Offline mode: Evidence add karein ya offline templates open karein.',
          statusSummaryEnglish: complaintReady
            ? 'Offline mode: Your evidence and complaint drafts are safely cached on this device.'
            : proofCollected
            ? 'Offline mode: Your evidence is cached on this device. You can prepare complaint drafts offline.'
            : 'Offline mode: Document an incident or generate offline complaint templates.',
          offlineCached: true,
        },
        { 'X-Recovery-Shield-Offline': 'sw-indexeddb' }
      );
    }

    if (pathname === '/api/evidence') {
      const tx = db.transaction(['evidence'], 'readonly');
      const allEv = (await idbReq(tx.objectStore('evidence').getAll())) as Array<
        Record<string, unknown> & { caseId?: string; createdAt?: string }
      >;
      const filtered = (requestedCaseId
        ? allEv.filter((e) => e.caseId === requestedCaseId)
        : allEv
      ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      return jsonResponse(
        { evidence: filtered, offlineCached: true },
        { 'X-Recovery-Shield-Offline': 'sw-indexeddb' }
      );
    }

    if (pathname === '/api/complaints') {
      const tx = db.transaction(['complaints'], 'readonly');
      const allCmp = (await idbReq(tx.objectStore('complaints').getAll())) as Array<
        Record<string, unknown> & { caseId?: string; updatedAt?: string }
      >;
      const filtered = (requestedCaseId
        ? allCmp.filter((c) => c.caseId === requestedCaseId)
        : allCmp
      ).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

      return jsonResponse(
        { complaints: filtered, offlineCached: true },
        { 'X-Recovery-Shield-Offline': 'sw-indexeddb' }
      );
    }

    if (/^\/api\/complaints\/[^/]+$/.test(pathname)) {
      const id = decodeURIComponent(pathname.replace('/api/complaints/', ''));
      const tx = db.transaction(['complaints'], 'readonly');
      const draft = await idbReq(tx.objectStore('complaints').get(id));
      if (!draft) return null;
      return jsonResponse(
        { complaint: draft, offlineCached: true },
        { 'X-Recovery-Shield-Offline': 'sw-indexeddb' }
      );
    }

    if (pathname === '/api/calls') {
      const tx = db.transaction(['calls'], 'readonly');
      const allCalls = (await idbReq(tx.objectStore('calls').getAll())) as Array<
        Record<string, unknown> & { caseId?: string; createdAt?: string }
      >;
      const filtered = (requestedCaseId
        ? allCalls.filter((c) => c.caseId === requestedCaseId)
        : allCalls
      ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      return jsonResponse(
        { calls: filtered, offlineCached: true },
        { 'X-Recovery-Shield-Offline': 'sw-indexeddb' }
      );
    }

    return null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

async function handleCoreTemplatesRequest(request: Request): Promise<Response> {
  const cache = await sw.caches.open(TEMPLATES_CACHE);
  const cached = (await cache.match(request)) || (await cache.match('/offline-complaint-templates.json'));

  const networkFetch = fetch(request)
    .then(async (res) => {
      if (res.ok) {
        await cache.put(request, res.clone());
        await cache.put('/offline-complaint-templates.json', res.clone());
        try {
          const parsed = (await res.clone().json()) as Record<string, unknown>;
          const db = await openOfflineDb();
          if (db) {
            const tx = db.transaction(['templates'], 'readwrite');
            tx.objectStore('templates').put({ id: 'core_bundle', ...parsed });
            db.close();
          }
        } catch {
          // Ignore IDB update error
        }
      }
      return res;
    })
    .catch(() => null);

  if (cached) {
    // Revalidate in the background while immediately serving precached template
    void networkFetch;
    return cached;
  }

  const networkRes = await networkFetch;
  if (networkRes && networkRes.ok) {
    return networkRes;
  }

  // Fallback to IndexedDB templates store
  const db = await openOfflineDb();
  if (db) {
    try {
      const tx = db.transaction(['templates'], 'readonly');
      const stored = (await idbReq(tx.objectStore('templates').get('core_bundle'))) as
        | Record<string, unknown>
        | undefined;
      if (stored && Array.isArray(stored.templates)) {
        return jsonResponse(stored, { 'X-Recovery-Shield-Templates': 'sw-indexeddb' });
      }
    } catch {
      // Ignore
    } finally {
      db.close();
    }
  }

  // Final guaranteed offline template fallback
  return jsonResponse(EMBEDDED_CORE_TEMPLATES_FALLBACK, {
    'X-Recovery-Shield-Templates': 'sw-embedded',
  });
}

async function handleNavigationRequest(request: Request): Promise<Response> {
  const precache = await sw.caches.open(PRECACHE_NAME);
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const networkRes = await fetch(request, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (networkRes && networkRes.ok) {
      await precache.put('/index.html', networkRes.clone());
      return networkRes;
    }
  } catch {
    // Offline or network timeout -> serve cached SPA shell
  }

  const cachedShell =
    (await precache.match('/index.html')) ||
    (await precache.match('/')) ||
    (await sw.caches.match('/index.html')) ||
    (await sw.caches.match('/'));

  if (cachedShell) {
    return cachedShell;
  }

  return new Response(
    '<!doctype html><html><head><meta charset="utf-8"><title>Recovery Shield Offline</title></head><body><main><h1>Recovery Shield</h1><p>You are offline. Reconnect once to finish caching the application shell.</p></main></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

async function handleApiGetWithOfflineFallback(request: Request, url: URL): Promise<Response> {
  const apiCache = await sw.caches.open(API_DATA_CACHE);

  try {
    const networkRes = await fetch(request);
    if (networkRes.ok) {
      await apiCache.put(request, networkRes.clone());
      try {
        const parsed = await networkRes.clone().json();
        await syncApiResponseIntoIdb(url, parsed);
      } catch {
        // Ignore JSON parse errors
      }
    }
    return networkRes;
  } catch {
    // Completely offline — serve from SW Cache Storage or IndexedDB
    if (url.pathname === '/api/contact-shield/status') {
      const cachedStatus = await apiCache.match(request);
      if (cachedStatus) return cachedStatus;
      return jsonResponse(
        {
          whatsappApiConfigured: false,
          apiVersion: 'v22.0',
          templateConfigured: false,
          templateName: null,
          templateLang: 'en_US',
          webhookVerifyConfigured: false,
          webhookSignatureConfigured: false,
          note: 'Offline — WhatsApp Cloud API requires internet. Copy or SMS fallback remains available.',
        },
        { 'X-Recovery-Shield-Offline': 'sw-fallback' }
      );
    }

    const idbRes = await buildOfflineResponseFromIdb(url);
    if (idbRes) return idbRes;

    const cached = await apiCache.match(request);
    if (cached) return cached;

    return new Response(
      JSON.stringify({
        error: 'Offline and no cached server record found for this endpoint.',
        offline: true,
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

// --- SERVICE WORKER LIFECYCLE ---

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const wbManifest = self.__WB_MANIFEST;
      const manifestEntries = Array.isArray(wbManifest) ? wbManifest : [];
      const manifestUrls = manifestEntries
        .map((entry) => (typeof entry === 'string' ? entry : entry.url))
        .map((u) => (u.startsWith('/') ? u : `/${u}`));

      const urlsToPrecache = Array.from(new Set([...CORE_SHELL_URLS, ...manifestUrls]));
      const precache = await sw.caches.open(PRECACHE_NAME);

      await Promise.allSettled(
        urlsToPrecache.map(async (url) => {
          try {
            const res = await fetch(url, { cache: 'reload' });
            if (res.ok) {
              await precache.put(url, res);
            }
          } catch {
            // Skip unreachable URLs during dev/offline install
          }
        })
      );

      await seedTemplatesInCacheAndIdb();
      await sw.skipWaiting();
    })()
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await sw.caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith('rs-') && !ACTIVE_CACHES.has(name))
          .map((name) => sw.caches.delete(name))
      );

      const db = await openOfflineDb();
      if (db) db.close();

      await seedTemplatesInCacheAndIdb();
      await sw.clients.claim();
    })()
  );
});

sw.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg.type !== 'string') return;

  if (msg.type === 'SKIP_WAITING') {
    event.waitUntil(sw.skipWaiting());
    return;
  }

  if (msg.type === 'CACHE_WORKSPACE_SNAPSHOT' && msg.payload) {
    event.waitUntil(persistSnapshotToIdbAndCache(msg.payload as SnapshotPayload));
    return;
  }

  if (msg.type === 'WARM_OFFLINE_CACHE') {
    event.waitUntil(seedTemplatesInCacheAndIdb());
    return;
  }

  if (msg.type === 'CLEAR_OFFLINE_DATA') {
    const payload = msg.payload as { caseId?: string } | undefined;
    event.waitUntil(clearOfflineCaseRecords(payload?.caseId));
  }
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Passive online mutation mirroring into IndexedDB so saved evidence/complaints stay warm offline
  if (request.method !== 'GET') {
    if (
      url.origin === sw.location.origin &&
      (url.pathname.startsWith('/api/evidence') ||
        url.pathname.startsWith('/api/complaints') ||
        url.pathname.startsWith('/api/cases') ||
        url.pathname.startsWith('/api/calls') ||
        url.pathname === '/api/session/all')
    ) {
      event.respondWith(
        fetch(request).then((res) => {
          if (res.ok) {
            event.waitUntil(
              res
                .clone()
                .json()
                .then((data) => syncApiResponseIntoIdb(url, data))
                .catch(() => {})
            );
          }
          return res;
        })
      );
    }
    return;
  }

  // Core complaint templates (always available offline)
  if (
    url.origin === sw.location.origin &&
    (url.pathname === '/offline-complaint-templates.json' ||
      url.pathname === '/api/templates/complaints')
  ) {
    event.respondWith(handleCoreTemplatesRequest(request));
    return;
  }

  // SPA navigation routes (/evidence, /complaints, /calls, /contact-shield, /privacy, /help, /language)
  if (request.mode === 'navigate' && url.origin === sw.location.origin) {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  // API GET routes for documented evidence, cases, complaints, and calls
  if (
    url.origin === sw.location.origin &&
    (url.pathname.startsWith('/api/cases') ||
      url.pathname.startsWith('/api/evidence') ||
      url.pathname.startsWith('/api/complaints') ||
      url.pathname.startsWith('/api/calls') ||
      url.pathname === '/api/contact-shield/status')
  ) {
    event.respondWith(handleApiGetWithOfflineFallback(request, url));
    return;
  }

  // Google Fonts caching
  if (
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  ) {
    event.respondWith(
      (async () => {
        const cache = await sw.caches.open(FONTS_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        const res = await fetch(request);
        if (res.ok || res.type === 'opaque') {
          await cache.put(request, res.clone());
        }
        return res;
      })()
    );
    return;
  }

  // Same-origin static assets (JS, CSS, SVG, PNG, manifest) -> Stale-While-Revalidate
  if (url.origin === sw.location.origin && !url.pathname.startsWith('/api/')) {
    event.respondWith(
      (async () => {
        const precache = await sw.caches.open(PRECACHE_NAME);
        const precached = await precache.match(request);
        const staticCache = await sw.caches.open(STATIC_CACHE);
        const cached = precached || (await staticCache.match(request));

        const fetchPromise = fetch(request)
          .then(async (res) => {
            if (res.ok) {
              await staticCache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          void fetchPromise;
          return cached;
        }

        const networkRes = await fetchPromise;
        if (networkRes) return networkRes;

        return new Response('', { status: 504, statusText: 'Offline asset unavailable' });
      })()
    );
  }
});
