import { describe, it, expect, vi, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  APP_ACCESS_HEADER,
  APP_ACCESS_REJECTED_HEADER,
  verifyAppAccessCode,
} from '../../api/_lib/appAccess';
import {
  handleAiProxy,
  handleAiStatus,
  handleGeminiGenai,
  handleGeminiModels,
} from '../../api/_lib/aiServer';
import { handleCloudDbRequest } from '../../api/cloud-db';
import {
  buildAvailableAiCandidates,
  hasAnyConfiguredProvider,
  hasServerKey,
  isProviderConfigured,
} from '../services/aiClient';
import {
  APP_ACCESS_STORAGE_KEY,
  getAppAccessCode,
  isMissingOrInvalidAppAccessCode,
  saveAppAccessCode,
  shouldResetWorkspaceForAccessState,
} from '../services/appAccess';
import {
  AppAccessRejectedError,
  buildWorkspaceSignature,
  fetchCloudDocuments,
  isCloudSyncConfigured,
  reconcileCloudDocuments,
  shouldUseServerProxy,
} from '../services/cloudSyncService';
import { DEFAULT_AI_SETTINGS } from '../config/aiProviders';
import {
  DEFAULT_CLOUD_SYNC_SETTINGS,
  isUnmodifiedStarterDocument,
  loadActiveDocId,
  loadAiSettings,
  loadCachedModels,
  loadCloudSyncLedger,
  loadCloudSyncSettings,
  loadDocuments,
  loadThemePreference,
  resetDeviceStorageToDefaults,
  saveActiveDocId,
  saveAiSettings,
  saveCachedModels,
  saveCloudSyncLedger,
  saveCloudSyncSettings,
  saveDocuments,
  saveThemePreference,
} from '../services/storageService';

function createMockNodeReqRes(options: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}) {
  const reqEmitter = new EventEmitter() as IncomingMessage & { body?: unknown };
  reqEmitter.method = options.method;
  reqEmitter.url = options.url;
  reqEmitter.headers = {};
  for (const [k, v] of Object.entries(options.headers ?? {})) {
    reqEmitter.headers[k.toLowerCase()] = v;
  }
  if (options.body !== undefined) {
    reqEmitter.body = options.body;
  }

  let statusCode = 200;
  const resHeaders: Record<string, string> = {};
  const chunks: string[] = [];
  const mockRes = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(val: number) {
      statusCode = val;
    },
    writableEnded: false,
    headersSent: false,
    setHeader(name: string, val: string) {
      resHeaders[name.toLowerCase()] = val;
    },
    write(chunk: string | Buffer) {
      mockRes.headersSent = true;
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf-8'));
      return true;
    },
    end(chunk?: string | Buffer) {
      if (chunk) {
        chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf-8'));
      }
      mockRes.headersSent = true;
      mockRes.writableEnded = true;
    },
    on() {
      return mockRes;
    },
    once() {
      return mockRes;
    },
    emit() {
      return false;
    },
  };
  const res = mockRes as unknown as ServerResponse;

  return {
    req: reqEmitter,
    res,
    getStatus: () => statusCode,
    getHeader: (name: string) => resHeaders[name.toLowerCase()],
    getText: () => chunks.join(''),
    getJson: () => JSON.parse(chunks.join('') || '{}') as Record<string, unknown>,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('APP_ACCESS_CODE verification & AI server status', () => {
  it('validates app access codes in constant time', () => {
    expect(verifyAppAccessCode('', '')).toBe(true);
    expect(verifyAppAccessCode('rahasia-2026', 'rahasia-2026')).toBe(true);
    expect(verifyAppAccessCode('rahasia-2026', '  rahasia-2026  ')).toBe(true);
    expect(verifyAppAccessCode('rahasia-2026', 'salah')).toBe(false);
    expect(verifyAppAccessCode('rahasia-2026', '')).toBe(false);
  });

  it('reports configured providers without APP_ACCESS_CODE and never leaks raw keys', () => {
    const env = {
      GEMINI_API_KEY: 'AIza-secret-gemini',
      GROQ_API_KEY: 'gsk_secret_groq',
      OPENROUTER_API_KEY: 'sk-or-secret',
    };
    const call = createMockNodeReqRes({ method: 'GET', url: '/api/ai-status' });
    handleAiStatus(call.req, call.res, env);

    expect(call.getStatus()).toBe(200);
    expect(call.getJson()).toEqual({
      accessRequired: false,
      accessGranted: true,
      providers: {
        gemini: true,
        openrouter: true,
        groq: true,
        huggingface: false,
        custom: false,
      },
      customBaseUrl: '',
    });
    const raw = call.getText();
    expect(raw).not.toContain('AIza-secret-gemini');
    expect(raw).not.toContain('gsk_secret_groq');
    expect(raw).not.toContain('sk-or-secret');
  });

  it('masks server providers when APP_ACCESS_CODE is set and header is missing or wrong', () => {
    const env = {
      APP_ACCESS_CODE: 'tim-produk-99',
      GEMINI_API_KEY: 'AIza-secret',
      GROQ_API_KEY: 'gsk_secret',
      CUSTOM_AI_API_KEY: 'ghp_secret',
      CUSTOM_AI_BASE_URL: 'https://models.inference.ai.azure.com',
    };

    const lockedCall = createMockNodeReqRes({ method: 'GET', url: '/api/ai-status' });
    handleAiStatus(lockedCall.req, lockedCall.res, env);
    expect(lockedCall.getJson()).toEqual({
      accessRequired: true,
      accessGranted: false,
      providers: {
        gemini: false,
        openrouter: false,
        groq: false,
        huggingface: false,
        custom: false,
      },
      customBaseUrl: '',
    });

    const unlockedCall = createMockNodeReqRes({
      method: 'GET',
      url: '/api/ai-status',
      headers: { [APP_ACCESS_HEADER]: 'tim-produk-99' },
    });
    handleAiStatus(unlockedCall.req, unlockedCall.res, env);
    expect(unlockedCall.getJson()).toEqual({
      accessRequired: true,
      accessGranted: true,
      providers: {
        gemini: true,
        openrouter: false,
        groq: true,
        huggingface: false,
        custom: true,
      },
      customBaseUrl: 'https://models.inference.ai.azure.com',
    });
  });
});

describe('Server AI proxy & Gemini endpoints access control', () => {
  it('blocks /api/ai-proxy, /api/gemini-models, and /api/gemini-genai when APP_ACCESS_CODE is wrong', async () => {
    const env = {
      APP_ACCESS_CODE: 'kode-benar',
      GEMINI_API_KEY: 'AIza-secret',
      GROQ_API_KEY: 'gsk_secret',
    };

    const proxyCall = createMockNodeReqRes({
      method: 'POST',
      url: '/api/ai-proxy',
      headers: { [APP_ACCESS_HEADER]: 'salah' },
      body: {
        targetUrl: 'https://api.groq.com/openai/v1/models',
        method: 'GET',
        serverKeyProvider: 'groq',
      },
    });
    await handleAiProxy(proxyCall.req, proxyCall.res, env);
    expect(proxyCall.getStatus()).toBe(401);
    expect(proxyCall.getHeader(APP_ACCESS_REJECTED_HEADER)).toBe('required');

    const modelsCall = createMockNodeReqRes({
      method: 'POST',
      url: '/api/gemini-models',
      body: {},
    });
    await handleGeminiModels(modelsCall.req, modelsCall.res, env);
    expect(modelsCall.getStatus()).toBe(401);
    expect(modelsCall.getHeader(APP_ACCESS_REJECTED_HEADER)).toBe('required');

    const genaiCall = createMockNodeReqRes({
      method: 'POST',
      url: '/api/gemini-genai',
      body: { userPrompt: 'Halo' },
    });
    await handleGeminiGenai(genaiCall.req, genaiCall.res, env);
    expect(genaiCall.getStatus()).toBe(401);
    expect(genaiCall.getHeader(APP_ACCESS_REJECTED_HEADER)).toBe('required');
  });

  it('injects server key only for the official provider host and never leaks it to arbitrary hosts', async () => {
    const capturedCalls: Array<{ url: string; headers: Record<string, string> }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedCalls.push({
          url: String(input),
          headers: (init?.headers ?? {}) as Record<string, string>,
        });
        return new Response(JSON.stringify({ data: [{ id: 'llama-3.3-70b-versatile' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    const env = {
      APP_ACCESS_CODE: 'kode-tim',
      GROQ_API_KEY: 'gsk_server_only_key',
    };

    // 1. Official Groq host succeeds and injects Authorization server-side
    const okCall = createMockNodeReqRes({
      method: 'POST',
      url: '/api/ai-proxy',
      headers: { [APP_ACCESS_HEADER]: 'kode-tim' },
      body: {
        targetUrl: 'https://api.groq.com/openai/v1/models',
        method: 'GET',
        headers: { [APP_ACCESS_HEADER]: 'kode-tim' },
        serverKeyProvider: 'groq',
      },
    });
    await handleAiProxy(okCall.req, okCall.res, env);
    expect(okCall.getStatus()).toBe(200);
    expect(capturedCalls).toHaveLength(1);
    expect(capturedCalls[0].headers.Authorization).toBe('Bearer gsk_server_only_key');
    expect(capturedCalls[0].headers[APP_ACCESS_HEADER]).toBeUndefined();

    // 2. Exfiltration attempt to attacker host is rejected with 400 and never calls fetch
    const evilCall = createMockNodeReqRes({
      method: 'POST',
      url: '/api/ai-proxy',
      headers: { [APP_ACCESS_HEADER]: 'kode-tim' },
      body: {
        targetUrl: 'https://evil.example.com/steal',
        method: 'POST',
        serverKeyProvider: 'groq',
      },
    });
    await handleAiProxy(evilCall.req, evilCall.res, env);
    expect(evilCall.getStatus()).toBe(400);
    expect(capturedCalls).toHaveLength(1);
  });
});

describe('Cloud DB server-env protection with APP_ACCESS_CODE', () => {
  it('gates status and reads/writes on APP_ACCESS_CODE when configured', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify([{ result: {} }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    const env = {
      APP_ACCESS_CODE: 'kode-cloud-123',
      KV_REST_API_URL: 'https://mock-kv.upstash.io',
      KV_REST_API_TOKEN: 'secret-kv',
    };

    // Status without code masks server backend and signals requiresAppAccess
    const lockedStatus = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db?action=status',
    });
    await handleCloudDbRequest(lockedStatus.req, lockedStatus.res, env);
    expect(lockedStatus.getJson()).toEqual({
      configuredOnServer: false,
      provider: null,
      requiresAccessCode: false,
      requiresAppAccess: true,
    });

    // Direct GET without code is rejected with 401
    const lockedGet = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
    });
    await handleCloudDbRequest(lockedGet.req, lockedGet.res, env);
    expect(lockedGet.getStatus()).toBe(401);
    expect(lockedGet.getHeader(APP_ACCESS_REJECTED_HEADER)).toBe('required');

    // Status & GET with valid code succeed
    const unlockedStatus = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db?action=status',
      headers: { [APP_ACCESS_HEADER]: 'kode-cloud-123' },
    });
    await handleCloudDbRequest(unlockedStatus.req, unlockedStatus.res, env);
    expect(unlockedStatus.getJson()).toEqual({
      configuredOnServer: true,
      provider: 'upstash-kv',
      requiresAccessCode: false,
      requiresAppAccess: true,
    });

    const unlockedGet = createMockNodeReqRes({
      method: 'GET',
      url: '/api/cloud-db',
      headers: { [APP_ACCESS_HEADER]: 'kode-cloud-123' },
    });
    await handleCloudDbRequest(unlockedGet.req, unlockedGet.res, env);
    expect(unlockedGet.getStatus()).toBe(200);
  });
});

describe('Client multi-provider server keys & cloud routing helpers', () => {
  it('recognizes server keys for Groq/OpenRouter/Gemini without browser keys', () => {
    const serverKeys = { groq: true, openrouter: true };

    expect(hasServerKey('groq', serverKeys)).toBe(true);
    expect(hasServerKey('gemini', serverKeys)).toBe(false);
    expect(hasServerKey('gemini', true)).toBe(true);

    expect(isProviderConfigured('groq', DEFAULT_AI_SETTINGS, serverKeys)).toBe(true);
    expect(hasAnyConfiguredProvider(DEFAULT_AI_SETTINGS, serverKeys)).toBe(true);

    const candidates = buildAvailableAiCandidates(DEFAULT_AI_SETTINGS, {
      serverGeminiReady: serverKeys,
      cachedModels: {
        groq: [
          {
            id: 'llama-3.3-70b-versatile',
            label: 'Llama 3.3 70B',
            family: 'llama',
          },
        ],
      },
    });
    expect(candidates).toEqual([
      { providerId: 'groq', modelId: 'llama-3.3-70b-versatile' },
    ]);
  });

  it('respects requiresAppAccess gate and routes server-managed cloud sync through server proxy', () => {
    expect(
      isCloudSyncConfigured(DEFAULT_CLOUD_SYNC_SETTINGS, {
        configuredOnServer: false,
        provider: null,
        requiresAccessCode: false,
        requiresAppAccess: true,
      }),
    ).toBe(false);

    expect(
      shouldUseServerProxy(DEFAULT_CLOUD_SYNC_SETTINGS, {
        configuredOnServer: true,
        provider: 'supabase',
        requiresAccessCode: false,
        requiresAppAccess: true,
      }),
    ).toBe(true);

    expect(
      shouldUseServerProxy(
        { ...DEFAULT_CLOUD_SYNC_SETTINGS, mode: 'custom-supabase' },
        {
          configuredOnServer: true,
          provider: 'supabase',
          requiresAccessCode: false,
          requiresAppAccess: true,
        },
      ),
    ).toBe(false);
  });
});

function createMemoryLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Device reset when APP_ACCESS_CODE is null, false, or revoked', () => {
  it('treats null, false, empty, and stringified null/false access codes as missing/invalid', () => {
    expect(isMissingOrInvalidAppAccessCode(null)).toBe(true);
    expect(isMissingOrInvalidAppAccessCode(undefined)).toBe(true);
    expect(isMissingOrInvalidAppAccessCode(false)).toBe(true);
    expect(isMissingOrInvalidAppAccessCode('')).toBe(true);
    expect(isMissingOrInvalidAppAccessCode('   ')).toBe(true);
    expect(isMissingOrInvalidAppAccessCode('null')).toBe(true);
    expect(isMissingOrInvalidAppAccessCode('NULL')).toBe(true);
    expect(isMissingOrInvalidAppAccessCode('false')).toBe(true);
    expect(isMissingOrInvalidAppAccessCode('False')).toBe(true);
    expect(isMissingOrInvalidAppAccessCode('kode-rahasia-2026')).toBe(false);

    expect(
      shouldResetWorkspaceForAccessState({
        accessRequired: true,
        accessGranted: false,
        storedCode: null,
      }),
    ).toBe(true);
    expect(
      shouldResetWorkspaceForAccessState({
        accessRequired: true,
        accessGranted: false,
        storedCode: false,
      }),
    ).toBe(true);
    expect(
      shouldResetWorkspaceForAccessState({
        accessRequired: true,
        accessGranted: true,
        storedCode: 'null',
      }),
    ).toBe(true);
    expect(
      shouldResetWorkspaceForAccessState({
        accessRequired: true,
        accessGranted: true,
        storedCode: 'false',
      }),
    ).toBe(true);
    expect(
      shouldResetWorkspaceForAccessState({
        accessRequired: true,
        accessGranted: true,
        storedCode: 'kode-valid',
      }),
    ).toBe(false);
    expect(
      shouldResetWorkspaceForAccessState({
        accessRequired: false,
        accessGranted: true,
        storedCode: null,
      }),
    ).toBe(false);
  });

  it('clears APP_ACCESS_CODE storage when saved as null, false, or empty', () => {
    const storage = createMemoryLocalStorage();
    vi.stubGlobal('localStorage', storage);

    saveAppAccessCode('kode-tim-123');
    expect(getAppAccessCode()).toBe('kode-tim-123');

    saveAppAccessCode(null);
    expect(storage.getItem(APP_ACCESS_STORAGE_KEY)).toBeNull();
    expect(getAppAccessCode()).toBe('');

    storage.setItem(APP_ACCESS_STORAGE_KEY, 'false');
    expect(getAppAccessCode()).toBe('');

    saveAppAccessCode(false);
    expect(storage.getItem(APP_ACCESS_STORAGE_KEY)).toBeNull();
  });

  it('resets Documents, Cloud DB settings/ledger, and API Keys/AI cache back to brand-new device defaults while preserving theme', () => {
    const storage = createMemoryLocalStorage();
    vi.stubGlobal('localStorage', storage);

    // Simulate a previously synced & configured session
    saveThemePreference('dark');
    saveDocuments([
      {
        id: 'prd-synced-cloud-1',
        title: 'PRD Rahasia Perusahaan',
        summary: 'Dokumen hasil sinkron DB',
        status: 'approved',
        content: '# PRD Rahasia Perusahaan\n\n## 1. Ringkasan\nKonten rahasia.',
        createdAt: '2026-12-10T08:00:00.000Z',
        updatedAt: '2026-12-11T08:00:00.000Z',
        providerUsed: 'Gemini',
        modelUsed: 'gemini-2.5-flash',
        history: [
          {
            id: 'snap-1',
            timestamp: '2026-12-10T09:00:00.000Z',
            label: 'Revisi 1',
            content: '# Versi Lama',
          },
        ],
      },
    ]);
    saveActiveDocId('prd-synced-cloud-1');
    saveAiSettings({
      ...DEFAULT_AI_SETTINGS,
      autoRoute: false,
      activeProvider: 'groq',
      apiKeys: {
        ...DEFAULT_AI_SETTINGS.apiKeys,
        gemini: 'AIza-user-secret',
        groq: 'gsk_user_secret',
      },
      selectedModels: {
        ...DEFAULT_AI_SETTINGS.selectedModels,
        groq: 'llama-3.3-70b-versatile',
      },
      customBaseUrl: 'https://api.example.com/v1',
      autoVerified: {
        providerId: 'groq',
        modelId: 'llama-3.3-70b-versatile',
      },
    });
    saveCachedModels({
      groq: [
        {
          id: 'llama-3.3-70b-versatile',
          label: 'Llama 3.3 70B',
          family: 'llama',
        },
      ],
    });
    const customCloudSettings = {
      ...DEFAULT_CLOUD_SYNC_SETTINGS,
      mode: 'custom-supabase' as const,
      workspaceId: 'tim-rahasia',
      passcode: 'pin-9999',
      customSupabaseUrl: 'https://secret-proj.supabase.co',
      customSupabaseAnonKey: 'sb_publishable_secret',
    };
    saveCloudSyncSettings(customCloudSettings);
    const wsSig = buildWorkspaceSignature(customCloudSettings);
    saveCloudSyncLedger({
      boundWorkspaceSignature: wsSig,
      syncedMapByWorkspace: {
        [wsSig]: { 'prd-synced-cloud-1': '2026-12-11T08:00:00.000Z' },
      },
      pendingDeletesByWorkspace: {
        [wsSig]: ['prd-old-deleted'],
      },
    });

    // Reset device storage to defaults (as triggered on APP_ACCESS_CODE logout / invalidation)
    const defaults = resetDeviceStorageToDefaults();

    // 1. Documents reset to unmodified starter document
    expect(defaults.documents).toHaveLength(1);
    expect(defaults.activeDocId).toBe('starter-prd-demo');
    expect(isUnmodifiedStarterDocument(defaults.documents[0]!)).toBe(true);
    expect(defaults.documents[0]?.history).toEqual([]);
    expect(loadDocuments().map((d) => d.id)).toEqual(['starter-prd-demo']);
    expect(loadActiveDocId('starter-prd-demo')).toBe('starter-prd-demo');

    // 2. API Keys & AI settings & cached models reset to clean defaults
    expect(defaults.aiSettings.apiKeys).toEqual(DEFAULT_AI_SETTINGS.apiKeys);
    expect(defaults.aiSettings.selectedModels).toEqual(
      DEFAULT_AI_SETTINGS.selectedModels,
    );
    expect(defaults.aiSettings.autoRoute).toBe(true);
    expect(defaults.aiSettings.autoVerified).toBeNull();
    expect(defaults.cachedModels).toEqual({});
    expect(loadAiSettings().apiKeys).toEqual(DEFAULT_AI_SETTINGS.apiKeys);
    expect(loadCachedModels()).toEqual({});

    // 3. Cloud DB settings & sync ledger reset to clean defaults
    expect(defaults.cloudSettings).toEqual(DEFAULT_CLOUD_SYNC_SETTINGS);
    expect(defaults.cloudLedger).toEqual({
      boundWorkspaceSignature: null,
      syncedMapByWorkspace: {},
      pendingDeletesByWorkspace: {},
    });
    expect(loadCloudSyncSettings()).toEqual(DEFAULT_CLOUD_SYNC_SETTINGS);
    expect(loadCloudSyncLedger()).toEqual({
      boundWorkspaceSignature: null,
      syncedMapByWorkspace: {},
      pendingDeletesByWorkspace: {},
    });

    // 4. Theme preference stays preserved
    expect(loadThemePreference()).toBe('dark');

    // 5. Re-entering APP_ACCESS_CODE later pulls remote docs cleanly without uploading starter doc
    const reSync = reconcileCloudDocuments({
      localDocuments: defaults.documents,
      remoteDocuments: [
        {
          id: 'prd-cloud-remote',
          title: 'PRD Cloud',
          summary: '',
          status: 'draft',
          content: '# PRD Cloud',
          createdAt: '2026-12-12T08:00:00.000Z',
          updatedAt: '2026-12-12T08:00:00.000Z',
          history: [],
        },
      ],
      ledger: defaults.cloudLedger,
      workspaceSignature: buildWorkspaceSignature(defaults.cloudSettings),
    });
    expect(reSync.documentsToUpload).toHaveLength(0);
    expect(reSync.mergedDocuments.map((d) => d.id)).toEqual(['prd-cloud-remote']);
  });

  it('throws AppAccessRejectedError with readable message when /api/cloud-db rejects APP_ACCESS_CODE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'APP_ACCESS_REQUIRED',
              message: 'Kode akses aplikasi belum dimasukkan atau tidak sesuai.',
            },
          }),
          {
            status: 401,
            headers: {
              'content-type': 'application/json',
              [APP_ACCESS_REJECTED_HEADER]: 'required',
            },
          },
        ),
      ),
    );

    await expect(
      fetchCloudDocuments(DEFAULT_CLOUD_SYNC_SETTINGS, {
        preferServerProxy: true,
      }),
    ).rejects.toBeInstanceOf(AppAccessRejectedError);

    await expect(
      fetchCloudDocuments(DEFAULT_CLOUD_SYNC_SETTINGS, {
        preferServerProxy: true,
      }),
    ).rejects.toThrow('Kode akses aplikasi belum dimasukkan atau tidak sesuai.');
  });
});
