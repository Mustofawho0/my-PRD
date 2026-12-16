import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deriveServerWorkspaceKey,
  deriveServerWorkspaceMetaKey,
  deriveServerWorkspacePinHash,
  handleCloudDbRequest,
  resolveServerBackend,
} from '../../api/cloud-db';
import {
  buildWorkspaceSignature,
  computeBrowserWorkspaceKey,
  computeBrowserWorkspaceMetaKey,
  computeBrowserWorkspacePinHash,
  fetchCloudDocuments,
  pushCloudDocuments,
  reconcileCloudDocuments,
  registerDirectWorkspacePinLock,
  verifyDirectWorkspacePinLock,
  WorkspacePinValidationError,
} from '../services/cloudSyncService';
import {
  createStarterPrdDocument,
  DEFAULT_CLOUD_SYNC_SETTINGS,
  type CloudSyncLedger,
} from '../services/storageService';
import type { PrdDocument } from '../types/prd';

function makeDoc(overrides: Partial<PrdDocument> & { id: string }): PrdDocument {
  return {
    id: overrides.id,
    title: overrides.title ?? 'Aplikasi Kasir Pintar',
    summary: overrides.summary ?? 'Ringkasan PRD kasir pintar.',
    status: overrides.status ?? 'draft',
    content:
      overrides.content ??
      '# Aplikasi Kasir Pintar\n\n## 1. Ringkasan Eksekutif\nDokumen spesifikasi kasir.',
    createdAt: overrides.createdAt ?? '2026-12-10T08:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-12-10T08:00:00.000Z',
    providerUsed: overrides.providerUsed ?? 'Gemini',
    modelUsed: overrides.modelUsed ?? 'gemini-2.5-flash',
    history: overrides.history ?? [],
  };
}

function createMockNodeReqRes(params: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}): {
  req: IncomingMessage;
  res: ServerResponse;
  getStatus: () => number;
  getJson: () => unknown;
} {
  const rawBody =
    params.body === undefined
      ? ''
      : typeof params.body === 'string'
        ? params.body
        : JSON.stringify(params.body);

  const stream = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf-8')] : []);
  const loweredHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.headers ?? {})) {
    loweredHeaders[k.toLowerCase()] = v;
  }

  const req = Object.assign(stream, {
    method: params.method,
    url: params.url,
    headers: loweredHeaders,
  }) as unknown as IncomingMessage;

  let statusCode = 200;
  let writableEnded = false;
  let responseText = '';
  const responseHeaders: Record<string, string> = {};

  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    get writableEnded() {
      return writableEnded;
    },
    setHeader(name: string, value: string) {
      responseHeaders[name.toLowerCase()] = value;
    },
    getHeader(name: string) {
      return responseHeaders[name.toLowerCase()];
    },
    end(chunk?: string | Buffer) {
      if (chunk) {
        responseText += Buffer.isBuffer(chunk) ? chunk.toString('utf-8') : chunk;
      }
      writableEnded = true;
    },
  } as unknown as ServerResponse;

  return {
    req,
    res,
    getStatus: () => statusCode,
    getJson: () => (responseText ? JSON.parse(responseText) : null),
  };
}

describe('Cloud Sync Engine: Cross-Device Sync, Auto-Migration & Offline Fallback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('produces identical SHA-256 workspace capability keys on Browser WebCrypto and Vercel Node Server', async () => {
    const browserKey = await computeBrowserWorkspaceKey({
      workspaceId: 'Tim-Produk-Alpha',
      passcode: 'pin-rahasia-99',
    });
    const serverKey = deriveServerWorkspaceKey({
      workspaceId: 'tim-produk-alpha',
      passcode: 'pin-rahasia-99',
    });

    expect(browserKey).toHaveLength(64);
    expect(browserKey).toBe(serverKey);
  });

  it('automatically migrates pre-existing localStorage PRD documents on first Cloud DB connection', () => {
    const localDoc1 = makeDoc({
      id: 'prd-local-1',
      title: 'Sistem Logistik Gudang',
      updatedAt: '2026-12-11T10:00:00.000Z',
    });
    const localDoc2 = makeDoc({
      id: 'prd-local-2',
      title: 'Portal HRIS Karyawan',
      updatedAt: '2026-12-12T12:00:00.000Z',
    });

    const initialLedger: CloudSyncLedger = {
      boundWorkspaceSignature: null,
      syncedMapByWorkspace: {},
      pendingDeletesByWorkspace: {},
    };
    const wsSig = buildWorkspaceSignature(DEFAULT_CLOUD_SYNC_SETTINGS);

    const result = reconcileCloudDocuments({
      localDocuments: [localDoc2, localDoc1],
      remoteDocuments: [],
      ledger: initialLedger,
      workspaceSignature: wsSig,
    });

    expect(result.migratedFromLocalCount).toBe(2);
    expect(result.documentsToUpload.map((d) => d.id)).toEqual([
      'prd-local-2',
      'prd-local-1',
    ]);
    expect(result.mergedDocuments.map((d) => d.id)).toEqual([
      'prd-local-2',
      'prd-local-1',
    ]);
    expect(result.nextLedger.boundWorkspaceSignature).toBe(wsSig);
  });

  it('pulls remote PRD documents onto a new device (e.g. smartphone) without uploading the unmodified starter demo', () => {
    const unmodifiedStarter = createStarterPrdDocument();
    const remoteFromLaptop = makeDoc({
      id: 'prd-laptop-1',
      title: 'Aplikasi Klinik Gigi',
      updatedAt: '2026-12-13T02:00:00.000Z',
    });

    const freshPhoneLedger: CloudSyncLedger = {
      boundWorkspaceSignature: null,
      syncedMapByWorkspace: {},
      pendingDeletesByWorkspace: {},
    };
    const wsSig = buildWorkspaceSignature(DEFAULT_CLOUD_SYNC_SETTINGS);

    const result = reconcileCloudDocuments({
      localDocuments: [unmodifiedStarter],
      remoteDocuments: [remoteFromLaptop],
      ledger: freshPhoneLedger,
      workspaceSignature: wsSig,
    });

    expect(result.migratedFromLocalCount).toBe(0);
    expect(result.documentsToUpload).toHaveLength(0);
    expect(result.mergedDocuments).toHaveLength(1);
    expect(result.mergedDocuments[0]?.id).toBe('prd-laptop-1');
  });

  it('honors cross-device deletions while preserving newer offline edits and replaying offline delete queues', () => {
    const wsSig = buildWorkspaceSignature(DEFAULT_CLOUD_SYNC_SETTINGS);

    // Doc A was previously synced and untouched locally, then deleted on Smartphone -> absent in remoteDocuments
    const docDeletedOnPhone = makeDoc({
      id: 'prd-deleted-remotely',
      updatedAt: '2026-12-10T09:00:00.000Z',
    });

    // Doc B was edited offline on Laptop -> local updatedAt is newer than remote updatedAt
    const docEditedOfflineLocal = makeDoc({
      id: 'prd-edited-offline',
      title: 'Versi Edit Offline Terbaru',
      updatedAt: '2026-12-13T05:00:00.000Z',
    });
    const docEditedOfflineRemoteOld = makeDoc({
      id: 'prd-edited-offline',
      title: 'Versi Lama di Server',
      updatedAt: '2026-12-12T05:00:00.000Z',
    });

    // Doc C was deleted offline on Laptop while still present on Server -> must be queued for remote DELETE
    const docDeletedOfflineStillOnServer = makeDoc({
      id: 'prd-queued-delete',
      updatedAt: '2026-12-11T05:00:00.000Z',
    });

    const existingLedger: CloudSyncLedger = {
      boundWorkspaceSignature: wsSig,
      syncedMapByWorkspace: {
        [wsSig]: {
          'prd-deleted-remotely': '2026-12-10T09:00:00.000Z',
          'prd-edited-offline': '2026-12-12T05:00:00.000Z',
        },
      },
      pendingDeletesByWorkspace: {
        [wsSig]: ['prd-queued-delete'],
      },
    };

    const result = reconcileCloudDocuments({
      localDocuments: [docDeletedOnPhone, docEditedOfflineLocal],
      remoteDocuments: [docEditedOfflineRemoteOld, docDeletedOfflineStillOnServer],
      ledger: existingLedger,
      workspaceSignature: wsSig,
    });

    expect(result.mergedDocuments.map((d) => d.id)).toEqual([
      'prd-edited-offline',
    ]);
    expect(result.mergedDocuments[0]?.title).toBe('Versi Edit Offline Terbaru');
    expect(result.documentsToUpload.map((d) => d.id)).toEqual([
      'prd-edited-offline',
    ]);
    expect(result.documentIdsToDeleteRemotely).toEqual(['prd-queued-delete']);
    expect(result.nextLedger.pendingDeletesByWorkspace[wsSig]).toEqual([]);
  });

  it('isolates cached local documents when switching to a different Workspace ID', () => {
    const wsAlpha = buildWorkspaceSignature({
      ...DEFAULT_CLOUD_SYNC_SETTINGS,
      workspaceId: 'alpha',
    });
    const wsBeta = buildWorkspaceSignature({
      ...DEFAULT_CLOUD_SYNC_SETTINGS,
      workspaceId: 'beta',
    });

    const alphaCachedDoc = makeDoc({ id: 'prd-alpha-secret' });
    const betaRemoteDoc = makeDoc({ id: 'prd-beta-only' });

    const ledgerBoundToAlpha: CloudSyncLedger = {
      boundWorkspaceSignature: wsAlpha,
      syncedMapByWorkspace: {
        [wsAlpha]: { 'prd-alpha-secret': alphaCachedDoc.updatedAt },
      },
      pendingDeletesByWorkspace: {},
    };

    const result = reconcileCloudDocuments({
      localDocuments: [alphaCachedDoc],
      remoteDocuments: [betaRemoteDoc],
      ledger: ledgerBoundToAlpha,
      workspaceSignature: wsBeta,
    });

    expect(result.documentsToUpload).toHaveLength(0);
    expect(result.mergedDocuments.map((d) => d.id)).toEqual(['prd-beta-only']);
    expect(result.nextLedger.boundWorkspaceSignature).toBe(wsBeta);
  });
});

describe('Vercel Serverless Handler (/api/cloud-db): Multi-Provider & Security Verification', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('auto-detects Supabase, Upstash KV, and Neon Serverless Postgres from Vercel environment variables', () => {
    expect(
      resolveServerBackend({
        SUPABASE_URL: 'https://demo.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'secret-role-key',
      })?.provider,
    ).toBe('supabase');

    expect(
      resolveServerBackend({
        KV_REST_API_URL: 'https://grateful-cat-12345.upstash.io',
        KV_REST_API_TOKEN: 'upstash-token',
      })?.provider,
    ).toBe('upstash-kv');

    expect(
      resolveServerBackend({
        DATABASE_URL:
          'postgresql://neondb_owner:pass@ep-cool-sky-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require',
      })?.provider,
    ).toBe('neon-postgres');

    // Rejects localhost / private SSRF URLs for client-supplied Supabase URL
    expect(
      resolveServerBackend(
        {},
        { url: 'http://localhost:54321', anonKey: 'test-key' },
      ),
    ).toBeNull();
  });

  it('handles status check, access code protection, and CRUD roundtrip on Upstash KV without exposing secrets', async () => {
    const inMemoryRedisHash = new Map<string, Map<string, string>>();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const commands = JSON.parse(String(init?.body ?? '[]')) as string[][];
        const pipelineOut: Array<{ result: unknown }> = [];

        for (const cmd of commands) {
          const [op, key, field, val] = cmd;
          if (op === 'HSET') {
            if (!inMemoryRedisHash.has(key)) {
              inMemoryRedisHash.set(key, new Map());
            }
            inMemoryRedisHash.get(key)!.set(field, val);
            pipelineOut.push({ result: 1 });
          } else if (op === 'HGETALL') {
            const bucket = inMemoryRedisHash.get(key);
            const flat: string[] = [];
            if (bucket) {
              for (const [f, v] of bucket.entries()) {
                flat.push(f, v);
              }
            }
            pipelineOut.push({ result: flat });
          } else if (op === 'HDEL') {
            inMemoryRedisHash.get(key)?.delete(field);
            pipelineOut.push({ result: 1 });
          }
        }

        return new Response(JSON.stringify(pipelineOut), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    const mockEnv = {
      KV_REST_API_URL: 'https://mock-kv.upstash.io',
      KV_REST_API_TOKEN: 'super-secret-kv-token',
      CLOUD_WORKSPACE_ACCESS_CODE: 'pin-tim-2026',
    };

    // 1. Status endpoint never leaks token or URL
    const statusCall = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db?action=status',
    });
    await handleCloudDbRequest(statusCall.req, statusCall.res, mockEnv);
    expect(statusCall.getStatus()).toBe(200);
    expect(statusCall.getJson()).toEqual({
      configuredOnServer: true,
      provider: 'upstash-kv',
      requiresAccessCode: true,
    });
    expect(JSON.stringify(statusCall.getJson())).not.toContain('super-secret-kv-token');

    // 2. Wrong passcode returns 401 Unauthorized
    const unauthorizedCall = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: {
        'x-workspace-id': 'default',
        'x-workspace-passcode': 'salah-pin',
      },
    });
    await handleCloudDbRequest(unauthorizedCall.req, unauthorizedCall.res, mockEnv);
    expect(unauthorizedCall.getStatus()).toBe(401);

    // 3. Valid passcode upserts document & strips stray unexpected properties (e.g. accidental apiKeys)
    const sampleDoc = {
      ...makeDoc({ id: 'prd-cloud-101', title: 'Aplikasi EduTech' }),
      apiKeys: { gemini: 'SHOULD_NEVER_BE_STORED' },
    };
    const postCall = createMockNodeReqRes({
      method: 'POST',
      url: '/api/cloud-db',
      headers: {
        'x-workspace-id': 'tim-edutech',
        'x-workspace-passcode': 'pin-tim-2026',
      },
      body: { documents: [sampleDoc] },
    });
    await handleCloudDbRequest(postCall.req, postCall.res, mockEnv);
    expect(postCall.getStatus()).toBe(200);
    expect(postCall.getJson()).toMatchObject({ ok: true, savedCount: 1 });

    // 4. GET retrieves the synced document cleanly without leaked apiKeys
    const getCall = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: {
        'x-workspace-id': 'tim-edutech',
        'x-workspace-passcode': 'pin-tim-2026',
      },
    });
    await handleCloudDbRequest(getCall.req, getCall.res, mockEnv);
    expect(getCall.getStatus()).toBe(200);
    const getPayload = getCall.getJson() as { documents: Array<Record<string, unknown>> };
    expect(getPayload.documents).toHaveLength(1);
    expect(getPayload.documents[0]?.id).toBe('prd-cloud-101');
    expect(getPayload.documents[0]).not.toHaveProperty('apiKeys');

    // 5. DELETE removes the document
    const delCall = createMockNodeReqRes({
      method: 'DELETE',
      url: '/api/cloud-db?docId=prd-cloud-101',
      headers: {
        'x-workspace-id': 'tim-edutech',
        'x-workspace-passcode': 'pin-tim-2026',
      },
    });
    await handleCloudDbRequest(delCall.req, delCall.res, mockEnv);
    expect(delCall.getStatus()).toBe(200);

    const getAfterDel = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: {
        'x-workspace-id': 'tim-edutech',
        'x-workspace-passcode': 'pin-tim-2026',
      },
    });
    await handleCloudDbRequest(getAfterDel.req, getAfterDel.res, mockEnv);
    expect((getAfterDel.getJson() as { documents: unknown[] }).documents).toHaveLength(0);
  });

  it('queries Supabase directly via @supabase/supabase-js with CORS-safe x-client-info header and without Bearer sb_publishable_ JWT header', async () => {
    const capturedRequests: Array<{ url: string; headers: Record<string, string> }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const normalizedHeaders = Object.fromEntries(
          new Headers(init?.headers).entries(),
        );
        capturedRequests.push({ url, headers: normalizedHeaders });

        if (url.startsWith('/api/cloud-db')) {
          return new Response('Not Found', { status: 404 });
        }

        if ((init?.method || 'GET').toUpperCase() === 'POST') {
          return new Response('[]', {
            status: 201,
            headers: { 'content-type': 'application/json' },
          });
        }

        return new Response(
          JSON.stringify([
            {
              doc_id: 'prd-direct-1',
              updated_at: '2026-12-13T01:00:00.000Z',
              payload: makeDoc({ id: 'prd-direct-1', title: 'PRD Direct Supabase' }),
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    const directSettings = {
      ...DEFAULT_CLOUD_SYNC_SETTINGS,
      mode: 'custom-supabase' as const,
      workspaceId: 'pribadi',
      passcode: '1234',
      customSupabaseUrl: 'https://myproj.supabase.co',
      customSupabaseAnonKey: 'sb_publishable_testKeyOpaqueFormat_12345',
    };

    await pushCloudDocuments(directSettings, [makeDoc({ id: 'prd-direct-1' })]);
    const fetched = await fetchCloudDocuments(directSettings);

    expect(fetched.documents).toHaveLength(1);
    expect(fetched.documents[0]?.title).toBe('PRD Direct Supabase');

    const supabaseCalls = capturedRequests.filter((r) =>
      r.url.includes('myproj.supabase.co'),
    );
    expect(supabaseCalls).toHaveLength(2);
    for (const call of supabaseCalls) {
      expect(call.headers['apikey']).toBe('sb_publishable_testKeyOpaqueFormat_12345');
      // Modern sb_publishable_ keys must NOT be sent as Authorization: Bearer (prevents PGRST301 JWSError)
      expect(call.headers).not.toHaveProperty('authorization');
      expect(call.headers['x-client-info']).toMatch(/prd-studio-ws\/[a-f0-9]{64}/);
      expect(call.headers).not.toHaveProperty('x-workspace-key');
    }
  });

  it('validates per-workspace PIN lock in both directions (PIN required/wrong AND PIN rejected on non-PIN workspace) plus legacy workspaces', async () => {
    // Parity check between browser WebCrypto and Node server crypto for meta & pin hash
    expect(await computeBrowserWorkspaceMetaKey('Tim-Alpha')).toBe(
      deriveServerWorkspaceMetaKey({ workspaceId: 'tim-alpha' }),
    );
    expect(
      await computeBrowserWorkspacePinHash({
        workspaceId: 'Tim-Alpha',
        passcode: '1234',
      }),
    ).toBe(
      deriveServerWorkspacePinHash({
        workspaceId: 'tim-alpha',
        passcode: '1234',
      }),
    );

    const inMemoryRedisHash = new Map<string, Map<string, string>>();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const commands = JSON.parse(String(init?.body ?? '[]')) as string[][];
        const pipelineOut: Array<{ result: unknown }> = [];

        for (const cmd of commands) {
          const [op, key, field, val] = cmd;
          if (op === 'HSET') {
            if (!inMemoryRedisHash.has(key)) {
              inMemoryRedisHash.set(key, new Map());
            }
            inMemoryRedisHash.get(key)!.set(field, val);
            pipelineOut.push({ result: 1 });
          } else if (op === 'HGETALL') {
            const bucket = inMemoryRedisHash.get(key);
            const flat: string[] = [];
            if (bucket) {
              for (const [f, v] of bucket.entries()) {
                flat.push(f, v);
              }
            }
            pipelineOut.push({ result: flat });
          } else if (op === 'HDEL') {
            inMemoryRedisHash.get(key)?.delete(field);
            pipelineOut.push({ result: 1 });
          }
        }

        return new Response(JSON.stringify(pipelineOut), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    const mockEnv = {
      KV_REST_API_URL: 'https://mock-kv.upstash.io',
      KV_REST_API_TOKEN: 'kv-secret',
    };

    // --- Case A: Workspace created WITH PIN ---
    const createWithPin = createMockNodeReqRes({
      method: 'POST',
      url: '/api/cloud-db',
      headers: { 'x-workspace-id': 'tim-pin', 'x-workspace-passcode': 'rahasia-123' },
      body: { documents: [makeDoc({ id: 'prd-pin-1', title: 'PRD Terproteksi PIN' })] },
    });
    await handleCloudDbRequest(createWithPin.req, createWithPin.res, mockEnv);
    expect(createWithPin.getStatus()).toBe(200);

    // Accessing PIN-protected workspace with EMPTY PIN -> 401 WORKSPACE_PIN_REQUIRED
    const emptyPinAttempt = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: { 'x-workspace-id': 'tim-pin', 'x-workspace-passcode': '' },
    });
    await handleCloudDbRequest(emptyPinAttempt.req, emptyPinAttempt.res, mockEnv);
    expect(emptyPinAttempt.getStatus()).toBe(401);
    expect(emptyPinAttempt.getJson()).toMatchObject({
      code: 'WORKSPACE_PIN_REQUIRED',
    });

    // Accessing PIN-protected workspace with WRONG PIN -> 401 WORKSPACE_PIN_INVALID
    const wrongPinAttempt = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: { 'x-workspace-id': 'tim-pin', 'x-workspace-passcode': 'salah-999' },
    });
    await handleCloudDbRequest(wrongPinAttempt.req, wrongPinAttempt.res, mockEnv);
    expect(wrongPinAttempt.getStatus()).toBe(401);
    expect(wrongPinAttempt.getJson()).toMatchObject({
      code: 'WORKSPACE_PIN_INVALID',
    });

    // Accessing PIN-protected workspace with CORRECT PIN -> 200 OK
    const validPinAttempt = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: { 'x-workspace-id': 'tim-pin', 'x-workspace-passcode': 'rahasia-123' },
    });
    await handleCloudDbRequest(validPinAttempt.req, validPinAttempt.res, mockEnv);
    expect(validPinAttempt.getStatus()).toBe(200);
    expect(
      (validPinAttempt.getJson() as { documents: Array<{ id: string }> }).documents.map(
        (d) => d.id,
      ),
    ).toEqual(['prd-pin-1']);

    // --- Case B: Workspace created WITHOUT PIN ("begitupun sebaliknya") ---
    const createNoPin = createMockNodeReqRes({
      method: 'POST',
      url: '/api/cloud-db',
      headers: { 'x-workspace-id': 'tim-terbuka', 'x-workspace-passcode': '' },
      body: { documents: [makeDoc({ id: 'prd-open-1', title: 'PRD Tanpa PIN' })] },
    });
    await handleCloudDbRequest(createNoPin.req, createNoPin.res, mockEnv);
    expect(createNoPin.getStatus()).toBe(200);

    // Providing a PIN for a workspace that has NO PIN -> 401 WORKSPACE_PIN_NOT_USED
    const unexpectedPinAttempt = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: { 'x-workspace-id': 'tim-terbuka', 'x-workspace-passcode': '1234' },
    });
    await handleCloudDbRequest(
      unexpectedPinAttempt.req,
      unexpectedPinAttempt.res,
      mockEnv,
    );
    expect(unexpectedPinAttempt.getStatus()).toBe(401);
    expect(unexpectedPinAttempt.getJson()).toMatchObject({
      code: 'WORKSPACE_PIN_NOT_USED',
    });

    // Accessing non-PIN workspace with EMPTY PIN -> 200 OK
    const validNoPinAttempt = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: { 'x-workspace-id': 'tim-terbuka', 'x-workspace-passcode': '' },
    });
    await handleCloudDbRequest(validNoPinAttempt.req, validNoPinAttempt.res, mockEnv);
    expect(validNoPinAttempt.getStatus()).toBe(200);

    // --- Case C: Legacy non-PIN workspace (has docs in DB before meta existed) ---
    const legacyNoPinWsKey = deriveServerWorkspaceKey({
      workspaceId: 'legacy-nopin',
      passcode: '',
    });
    inMemoryRedisHash.set(
      `prd_studio:v1:ws:${legacyNoPinWsKey}`,
      new Map([['prd-legacy-1', JSON.stringify(makeDoc({ id: 'prd-legacy-1' }))]]),
    );

    const legacyPinAttempt = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: { 'x-workspace-id': 'legacy-nopin', 'x-workspace-passcode': '5555' },
    });
    await handleCloudDbRequest(legacyPinAttempt.req, legacyPinAttempt.res, mockEnv);
    expect(legacyPinAttempt.getStatus()).toBe(401);
    expect(legacyPinAttempt.getJson()).toMatchObject({
      code: 'WORKSPACE_PIN_NOT_USED',
    });
  });

  it('surfaces WorkspacePinValidationError on client for both server proxy and direct Supabase mode', async () => {
    // 1. Server proxy 401 -> WorkspacePinValidationError
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            code: 'WORKSPACE_PIN_INVALID',
            error: 'PIN / Kode Rahasia untuk Workspace "tim-pin" salah.',
          }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    await expect(
      fetchCloudDocuments(
        { ...DEFAULT_CLOUD_SYNC_SETTINGS, workspaceId: 'tim-pin', passcode: 'salah' },
        { preferServerProxy: true },
      ),
    ).rejects.toMatchObject({
      name: 'WorkspacePinValidationError',
      code: 'WORKSPACE_PIN_INVALID',
    });

    // 2. Direct Supabase verifyDirectWorkspacePinLock + registerDirectWorkspacePinLock
    const tableRows = new Map<string, Record<string, unknown>>();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url,
        );
        const method = (init?.method || 'GET').toUpperCase();
        if (method === 'POST') {
          const rows = JSON.parse(String(init?.body ?? '[]')) as Array<
            Record<string, unknown>
          >;
          for (const row of rows) {
            tableRows.set(`${row.workspace_key}::${row.doc_id}`, row);
          }
          return new Response('[]', {
            status: 201,
            headers: { 'content-type': 'application/json' },
          });
        }

        const wsParam = (url.searchParams.get('workspace_key') || '').replace(/^eq\./, '');
        const docParam = (url.searchParams.get('doc_id') || '').replace(/^eq\./, '');
        const matched: Array<Record<string, unknown>> = [];
        for (const row of tableRows.values()) {
          if (wsParam && row.workspace_key !== wsParam) continue;
          if (docParam && row.doc_id !== docParam) continue;
          matched.push(row);
        }
        return new Response(JSON.stringify(matched), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    const baseDirect = {
      ...DEFAULT_CLOUD_SYNC_SETTINGS,
      mode: 'custom-supabase' as const,
      customSupabaseUrl: 'https://myproj.supabase.co',
      customSupabaseAnonKey: 'sb_publishable_testKeyOpaqueFormat_12345',
    };

    // Register workspace with PIN
    await registerDirectWorkspacePinLock({
      ...baseDirect,
      workspaceId: 'ws-direct-pin',
      passcode: '4321',
    });

    await expect(
      verifyDirectWorkspacePinLock({
        ...baseDirect,
        workspaceId: 'ws-direct-pin',
        passcode: '0000',
      }),
    ).rejects.toBeInstanceOf(WorkspacePinValidationError);

    await expect(
      verifyDirectWorkspacePinLock({
        ...baseDirect,
        workspaceId: 'ws-direct-pin',
        passcode: '',
      }),
    ).rejects.toMatchObject({ code: 'WORKSPACE_PIN_REQUIRED' });

    await expect(
      verifyDirectWorkspacePinLock({
        ...baseDirect,
        workspaceId: 'ws-direct-pin',
        passcode: '4321',
      }),
    ).resolves.toEqual({ hasExistingMeta: true });

    // Register workspace without PIN and reject non-empty PIN
    await registerDirectWorkspacePinLock({
      ...baseDirect,
      workspaceId: 'ws-direct-open',
      passcode: '',
    });

    await expect(
      verifyDirectWorkspacePinLock({
        ...baseDirect,
        workspaceId: 'ws-direct-open',
        passcode: '9999',
      }),
    ).rejects.toMatchObject({ code: 'WORKSPACE_PIN_NOT_USED' });
  });
});
