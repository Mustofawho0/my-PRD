import type {
  CloudDbProviderType,
  CloudSyncSettings,
  PrdDocument,
  ServerCloudDbStatus,
} from '../types/prd';
import { normalizePrdMarkdown, stripPrdPrefix } from '../utils/prdNormalizer';
import {
  createStarterPrdDocument,
  extractTitleFromMarkdown,
  isUnmodifiedStarterDocument,
  type CloudSyncLedger,
} from './storageService';
import {
  createWorkspaceSupabaseClient,
  supabaseKey as envSupabaseKey,
  supabaseUrl as envSupabaseUrl,
} from '../utils/supabase';
import { isAppAccessRejected, withAppAccessHeaders } from './appAccess';

export class AppAccessRejectedError extends Error {
  readonly code = 'APP_ACCESS_REQUIRED';

  constructor(
    message = 'Kode akses aplikasi belum dimasukkan atau tidak sesuai.',
  ) {
    super(message);
    this.name = 'AppAccessRejectedError';
  }
}

export type WorkspacePinErrorCode =
  | 'WORKSPACE_PIN_REQUIRED'
  | 'WORKSPACE_PIN_INVALID'
  | 'WORKSPACE_PIN_NOT_USED';

export class WorkspacePinValidationError extends Error {
  readonly code: WorkspacePinErrorCode;

  constructor(code: WorkspacePinErrorCode, message: string) {
    super(message);
    this.name = 'WorkspacePinValidationError';
    this.code = code;
  }
}

export const WORKSPACE_META_DOC_ID = '__workspace_meta__';

interface WorkspaceLockMeta {
  kind: 'workspace_meta_v1';
  hasPin: boolean;
  pinHash: string;
  updatedAt: string;
}

function isWorkspacePinErrorCode(val: unknown): val is WorkspacePinErrorCode {
  return (
    val === 'WORKSPACE_PIN_REQUIRED' ||
    val === 'WORKSPACE_PIN_INVALID' ||
    val === 'WORKSPACE_PIN_NOT_USED'
  );
}

async function parseCloudErrorResponse(
  res: Response,
  fallbackMessage: string,
): Promise<Error> {
  const errPayload = (await res.json().catch(() => ({}))) as {
    code?: unknown;
    error?: string | { code?: string; message?: string };
  };
  const extractedMessage =
    typeof errPayload.error === 'string'
      ? errPayload.error
      : typeof errPayload.error?.message === 'string'
        ? errPayload.error.message
        : '';

  if (isAppAccessRejected(res)) {
    return new AppAccessRejectedError(
      extractedMessage ||
        'Kode akses aplikasi belum dimasukkan atau tidak sesuai.',
    );
  }
  const errorCode = isWorkspacePinErrorCode(errPayload.code)
    ? errPayload.code
    : typeof errPayload.error === 'object' &&
        isWorkspacePinErrorCode(errPayload.error?.code)
      ? errPayload.error.code
      : null;
  if (res.status === 401 && errorCode) {
    return new WorkspacePinValidationError(
      errorCode,
      extractedMessage || 'PIN / Kode Rahasia Workspace tidak valid.',
    );
  }
  return new Error(extractedMessage || fallbackMessage);
}

export const SUPABASE_SCHEMA_SQL = `-- PRD Studio AI — Skema Tabel Supabase (PostgreSQL Cloud Gratis)
-- Jalankan skrip ini 1 kali di menu "SQL Editor" dashboard Supabase Anda.

create table if not exists public.prd_studio_documents (
  workspace_key text not null,
  doc_id text not null,
  title text not null default '',
  status text not null default 'draft',
  updated_at timestamptz not null default now(),
  payload jsonb not null,
  primary key (workspace_key, doc_id)
);

create index if not exists idx_prd_studio_docs_ws_updated
  on public.prd_studio_documents (workspace_key, updated_at desc);

alter table public.prd_studio_documents enable row level security;

drop policy if exists "Workspace capability isolation" on public.prd_studio_documents;
create policy "Workspace capability isolation"
  on public.prd_studio_documents
  for all
  to anon, authenticated
  using (
    workspace_key = coalesce(
      nullif(current_setting('request.headers', true)::json->>'x-workspace-key', ''),
      substring(
        coalesce(current_setting('request.headers', true)::json->>'x-client-info', '')
        from 'prd-studio-ws/([a-f0-9]{64})'
      ),
      ''
    )
  )
  with check (
    workspace_key = coalesce(
      nullif(current_setting('request.headers', true)::json->>'x-workspace-key', ''),
      substring(
        coalesce(current_setting('request.headers', true)::json->>'x-client-info', '')
        from 'prd-studio-ws/([a-f0-9]{64})'
      ),
      ''
    )
  );`;

export function formatCloudProviderLabel(
  provider: CloudDbProviderType | null,
  mode?: CloudSyncSettings['mode'],
): string {
  if (mode === 'custom-supabase') return 'Supabase Cloud';
  if (provider === 'supabase') return 'Supabase Cloud (Vercel)';
  if (provider === 'upstash-kv') return 'Vercel KV / Upstash Redis';
  if (provider === 'neon-postgres') return 'Vercel / Neon Postgres';
  return 'Cloud Database';
}

export function getViteEnvSupabaseDefaults(): {
  url: string;
  anonKey: string;
} {
  return {
    url: envSupabaseUrl,
    anonKey: envSupabaseKey,
  };
}

function formatSupabaseSdkError(error: {
  code?: string;
  message?: string;
  details?: string;
}): string {
  const combined = `${error.code || ''} ${error.message || ''} ${error.details || ''}`;
  if (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    combined.includes('prd_studio_documents')
  ) {
    return 'Tabel "prd_studio_documents" belum dibuat di Supabase. Buka SQL Editor di dashboard Supabase Anda, lalu jalankan skrip supabase-schema.sql (atau salin dari menu Cloud DB).';
  }
  return error.message || 'Gagal berkomunikasi dengan database Supabase.';
}

export function isCloudSyncConfigured(
  settings: CloudSyncSettings,
  serverStatus: ServerCloudDbStatus,
): boolean {
  if (!settings.enabled) return false;
  if (settings.mode === 'custom-supabase') {
    return Boolean(
      settings.customSupabaseUrl.trim() && settings.customSupabaseAnonKey.trim(),
    );
  }
  if (serverStatus.configuredOnServer) return true;
  if (serverStatus.requiresAppAccess) return false;
  const envDefaults = getViteEnvSupabaseDefaults();
  return Boolean(envDefaults.url && envDefaults.anonKey);
}

async function sha256HexBrowser(raw: string): Promise<string> {
  const encoded = new TextEncoder().encode(raw);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeBrowserWorkspaceKey(params: {
  workspaceId: string;
  passcode: string;
}): Promise<string> {
  const normalizedWs =
    (params.workspaceId || 'default').trim().toLowerCase() || 'default';
  const normalizedPin = (params.passcode || '').trim();
  return sha256HexBrowser(`prd-studio-cloud-v1::${normalizedWs}::${normalizedPin}`);
}

export async function computeBrowserWorkspaceMetaKey(
  workspaceId: string,
): Promise<string> {
  const normalizedWs =
    (workspaceId || 'default').trim().toLowerCase() || 'default';
  return sha256HexBrowser(`prd-studio-cloud-v1::ws-meta::${normalizedWs}`);
}

export async function computeBrowserWorkspacePinHash(params: {
  workspaceId: string;
  passcode: string;
}): Promise<string> {
  const normalizedWs =
    (params.workspaceId || 'default').trim().toLowerCase() || 'default';
  const normalizedPin = (params.passcode || '').trim();
  if (!normalizedPin) return '';
  return sha256HexBrowser(
    `prd-studio-cloud-v1::ws-pin::${normalizedWs}::${normalizedPin}`,
  );
}

function parseBrowserWorkspaceMeta(raw: unknown): WorkspaceLockMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.kind !== 'workspace_meta_v1' || typeof obj.hasPin !== 'boolean') {
    return null;
  }
  const pinHash = typeof obj.pinHash === 'string' ? obj.pinHash.trim() : '';
  if (obj.hasPin && !pinHash) return null;
  return {
    kind: 'workspace_meta_v1',
    hasPin: obj.hasPin,
    pinHash,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt
        ? obj.updatedAt
        : new Date().toISOString(),
  };
}

/**
 * Validates per-workspace PIN lock when talking directly to Supabase from the browser
 * (custom Supabase mode or VITE_SUPABASE_* without /api/cloud-db).
 * Throws WorkspacePinValidationError on mismatch (missing PIN, wrong PIN, or PIN given when workspace has no PIN).
 */
export async function verifyDirectWorkspacePinLock(
  settings: CloudSyncSettings,
  options?: { preferServerProxy?: boolean },
): Promise<{ hasExistingMeta: boolean }> {
  if (options?.preferServerProxy) return { hasExistingMeta: false };
  const directCfg = resolveDirectSupabaseConfig(settings);
  if (!directCfg) return { hasExistingMeta: false };

  const workspaceId = (settings.workspaceId || 'default').trim() || 'default';
  const passcode = (settings.passcode || '').trim();
  const providedHasPin = Boolean(passcode);
  const metaKey = await computeBrowserWorkspaceMetaKey(workspaceId);
  const providedPinHash = await computeBrowserWorkspacePinHash({
    workspaceId,
    passcode,
  });

  const metaClient = createWorkspaceSupabaseClient({
    workspaceKey: metaKey,
    url: directCfg.url,
    apiKey: directCfg.anonKey,
  });
  if (!metaClient) return { hasExistingMeta: false };

  const { data: metaRows, error: metaErr } = await metaClient
    .from('prd_studio_documents')
    .select('payload')
    .eq('workspace_key', metaKey)
    .eq('doc_id', WORKSPACE_META_DOC_ID)
    .limit(1);

  if (metaErr) {
    throw new Error(formatSupabaseSdkError(metaErr));
  }

  const existingMeta = parseBrowserWorkspaceMeta(
    (metaRows as Array<{ payload?: unknown }> | null)?.[0]?.payload,
  );

  if (existingMeta) {
    if (existingMeta.hasPin && !providedHasPin) {
      throw new WorkspacePinValidationError(
        'WORKSPACE_PIN_REQUIRED',
        `Workspace "${workspaceId}" dilindungi PIN. Masukkan PIN / Kode Rahasia yang benar untuk mengaksesnya.`,
      );
    }
    if (existingMeta.hasPin && existingMeta.pinHash !== providedPinHash) {
      throw new WorkspacePinValidationError(
        'WORKSPACE_PIN_INVALID',
        `PIN / Kode Rahasia untuk Workspace "${workspaceId}" salah. Periksa kembali PIN Anda.`,
      );
    }
    if (!existingMeta.hasPin && providedHasPin) {
      throw new WorkspacePinValidationError(
        'WORKSPACE_PIN_NOT_USED',
        `Workspace "${workspaceId}" tidak menggunakan PIN. Kosongkan kolom PIN / Kode Rahasia untuk mengaksesnya.`,
      );
    }
    return { hasExistingMeta: true };
  }

  // Legacy workspace check (created without PIN before metadata existed)
  if (providedHasPin) {
    const noPinKey = await computeBrowserWorkspaceKey({
      workspaceId,
      passcode: '',
    });
    const noPinClient = createWorkspaceSupabaseClient({
      workspaceKey: noPinKey,
      url: directCfg.url,
      apiKey: directCfg.anonKey,
    });
    if (noPinClient) {
      const { data: legacyRows, error: legacyErr } = await noPinClient
        .from('prd_studio_documents')
        .select('doc_id')
        .eq('workspace_key', noPinKey)
        .limit(1);
      if (!legacyErr && Array.isArray(legacyRows) && legacyRows.length > 0) {
        await registerDirectWorkspacePinLock(
          { ...settings, passcode: '' },
          { preferServerProxy: false },
        );
        throw new WorkspacePinValidationError(
          'WORKSPACE_PIN_NOT_USED',
          `Workspace "${workspaceId}" tidak menggunakan PIN. Kosongkan kolom PIN / Kode Rahasia untuk mengaksesnya.`,
        );
      }
    }
  }

  return { hasExistingMeta: false };
}

export async function registerDirectWorkspacePinLock(
  settings: CloudSyncSettings,
  options?: { preferServerProxy?: boolean },
): Promise<void> {
  if (options?.preferServerProxy) return;
  const directCfg = resolveDirectSupabaseConfig(settings);
  if (!directCfg) return;

  const workspaceId = (settings.workspaceId || 'default').trim() || 'default';
  const passcode = (settings.passcode || '').trim();
  const metaKey = await computeBrowserWorkspaceMetaKey(workspaceId);
  const pinHash = await computeBrowserWorkspacePinHash({
    workspaceId,
    passcode,
  });

  const metaClient = createWorkspaceSupabaseClient({
    workspaceKey: metaKey,
    url: directCfg.url,
    apiKey: directCfg.anonKey,
  });
  if (!metaClient) return;

  const nowIso = new Date().toISOString();
  const meta: WorkspaceLockMeta = {
    kind: 'workspace_meta_v1',
    hasPin: Boolean(passcode),
    pinHash,
    updatedAt: nowIso,
  };

  await metaClient.from('prd_studio_documents').upsert(
    [
      {
        workspace_key: metaKey,
        doc_id: WORKSPACE_META_DOC_ID,
        title: '__workspace_meta__',
        status: 'meta',
        updated_at: nowIso,
        payload: meta,
      },
    ],
    { onConflict: 'workspace_key,doc_id' },
  );
}

export function buildWorkspaceSignature(settings: CloudSyncSettings): string {
  const ws = (settings.workspaceId || 'default').trim().toLowerCase() || 'default';
  const target =
    settings.mode === 'custom-supabase'
      ? settings.customSupabaseUrl.trim().toLowerCase()
      : 'server';
  const hasPin = settings.passcode.trim() ? 'pin' : 'nopin';
  // Use deterministic non-secret fingerprint for local ledger Partitioning
  let pinHash = 0;
  for (let i = 0; i < settings.passcode.length; i++) {
    pinHash = (pinHash * 31 + settings.passcode.charCodeAt(i)) | 0;
  }
  return `${target}::${ws}::${hasPin}:${Math.abs(pinHash).toString(36)}`;
}

function normalizeIncomingRemoteDoc(doc: PrdDocument): PrdDocument {
  const strippedTitle = stripPrdPrefix(doc.title);
  const cleanContent = doc.content.trim() ? normalizePrdMarkdown(doc.content) : '';
  const isGenericTitle =
    !strippedTitle ||
    strippedTitle === 'Dokumen Tanpa Judul' ||
    strippedTitle === 'Dokumen Baru';
  const resolvedTitle =
    isGenericTitle && cleanContent
      ? extractTitleFromMarkdown(cleanContent, 'Dokumen Tanpa Judul')
      : strippedTitle || 'Dokumen Tanpa Judul';
  return {
    ...doc,
    title: resolvedTitle,
    content: cleanContent,
    history: Array.isArray(doc.history) ? doc.history : [],
  };
}

function buildCloudRequestHeaders(settings: CloudSyncSettings): Record<string, string> {
  const headers: Record<string, string> = withAppAccessHeaders({
    'Content-Type': 'application/json',
    'x-workspace-id': (settings.workspaceId || 'default').trim() || 'default',
    'x-workspace-passcode': settings.passcode.trim(),
  });

  if (settings.mode === 'custom-supabase') {
    headers['x-supabase-url'] = settings.customSupabaseUrl.trim();
    headers['x-supabase-anon-key'] = settings.customSupabaseAnonKey.trim();
  }

  return headers;
}

function resolveDirectSupabaseConfig(settings: CloudSyncSettings): {
  url: string;
  anonKey: string;
} | null {
  if (settings.mode === 'custom-supabase') {
    const url = settings.customSupabaseUrl.trim().replace(/\/+$/, '');
    const anonKey = settings.customSupabaseAnonKey.trim();
    return url && anonKey ? { url, anonKey } : null;
  }
  const envDefaults = getViteEnvSupabaseDefaults();
  if (envDefaults.url && envDefaults.anonKey) {
    return {
      url: envDefaults.url.replace(/\/+$/, ''),
      anonKey: envDefaults.anonKey,
    };
  }
  return null;
}

/**
 * Server-managed credentials (Vercel env) take priority over browser-embedded VITE_SUPABASE_*
 * so every device shares one backend and the APP_ACCESS_CODE gate is enforced.
 * Custom Supabase mode always talks to the user's own project directly.
 */
export function shouldUseServerProxy(
  settings: CloudSyncSettings,
  serverStatus: ServerCloudDbStatus,
): boolean {
  if (settings.mode === 'custom-supabase') return false;
  return serverStatus.configuredOnServer || serverStatus.requiresAccessCode;
}

export async function checkServerCloudDbStatus(
  signal?: AbortSignal,
): Promise<ServerCloudDbStatus> {
  try {
    const res = await fetch('/api/cloud-db?action=status', {
      method: 'GET',
      headers: withAppAccessHeaders(),
      signal,
    });
    if (!res.ok) {
      return {
        configuredOnServer: false,
        provider: null,
        requiresAccessCode: false,
      };
    }
    const data = (await res.json()) as Partial<ServerCloudDbStatus>;
    return {
      configuredOnServer: Boolean(data.configuredOnServer),
      provider: data.provider ?? null,
      requiresAccessCode: Boolean(data.requiresAccessCode),
      requiresAppAccess: Boolean(data.requiresAppAccess),
    };
  } catch {
    return {
      configuredOnServer: false,
      provider: null,
      requiresAccessCode: false,
    };
  }
}

export async function fetchCloudDocuments(
  settings: CloudSyncSettings,
  options?: {
    signal?: AbortSignal;
    preferServerProxy?: boolean;
  },
): Promise<{
  documents: PrdDocument[];
  provider: CloudDbProviderType;
  syncedAt: string;
}> {
  const directCfg = resolveDirectSupabaseConfig(settings);

  // Primary path when @supabase/supabase-js client credentials (VITE_SUPABASE_* or custom) are present
  if (directCfg && !options?.preferServerProxy) {
    const workspaceKey = await computeBrowserWorkspaceKey({
      workspaceId: settings.workspaceId,
      passcode: settings.passcode,
    });
    const client = createWorkspaceSupabaseClient({
      workspaceKey,
      url: directCfg.url,
      apiKey: directCfg.anonKey,
    });
    if (client) {
      const { data, error } = await client
        .from('prd_studio_documents')
        .select('doc_id,updated_at,payload')
        .eq('workspace_key', workspaceKey)
        .order('updated_at', { ascending: false });

      if (error) {
        throw new Error(formatSupabaseSdkError(error));
      }

      const rows = (data ?? []) as Array<{ payload?: PrdDocument }>;
      const docs = rows
        .map((r) => r.payload)
        .filter(
          (d): d is PrdDocument =>
            Boolean(
              d &&
                typeof d.id === 'string' &&
                d.id !== WORKSPACE_META_DOC_ID,
            ),
        )
        .map(normalizeIncomingRemoteDoc);

      return {
        documents: docs,
        provider: 'supabase',
        syncedAt: new Date().toISOString(),
      };
    }
  }

  // Server-managed cloud database path (/api/cloud-db: Upstash KV, Neon Postgres, or Server-only Supabase)
  const res = await fetch('/api/cloud-db', {
    method: 'GET',
    headers: buildCloudRequestHeaders(settings),
    signal: options?.signal,
  });

  if (!res.ok) {
    throw await parseCloudErrorResponse(
      res,
      `Gagal memuat dokumen dari Cloud Database (HTTP ${res.status}).`,
    );
  }
  const data = (await res.json()) as {
    documents?: PrdDocument[];
    provider?: CloudDbProviderType;
    syncedAt?: string;
  };
  return {
    documents: (data.documents ?? []).map(normalizeIncomingRemoteDoc),
    provider: data.provider ?? 'supabase',
    syncedAt: data.syncedAt ?? new Date().toISOString(),
  };
}

export async function pushCloudDocuments(
  settings: CloudSyncSettings,
  documents: PrdDocument[],
  options?: {
    signal?: AbortSignal;
    preferServerProxy?: boolean;
  },
): Promise<{ syncedAt: string }> {
  if (documents.length === 0) {
    return { syncedAt: new Date().toISOString() };
  }

  const directCfg = resolveDirectSupabaseConfig(settings);
  if (directCfg && !options?.preferServerProxy) {
    const workspaceKey = await computeBrowserWorkspaceKey({
      workspaceId: settings.workspaceId,
      passcode: settings.passcode,
    });
    const client = createWorkspaceSupabaseClient({
      workspaceKey,
      url: directCfg.url,
      apiKey: directCfg.anonKey,
    });
    if (client) {
      const rows = documents.map((doc) => ({
        workspace_key: workspaceKey,
        doc_id: doc.id,
        title: doc.title,
        status: doc.status,
        updated_at: doc.updatedAt,
        payload: doc,
      }));

      const { error } = await client
        .from('prd_studio_documents')
        .upsert(rows, { onConflict: 'workspace_key,doc_id' });

      if (error) {
        throw new Error(formatSupabaseSdkError(error));
      }

      return { syncedAt: new Date().toISOString() };
    }
  }

  const res = await fetch('/api/cloud-db', {
    method: 'POST',
    headers: buildCloudRequestHeaders(settings),
    body: JSON.stringify({ documents }),
    signal: options?.signal,
  });

  if (!res.ok) {
    throw await parseCloudErrorResponse(
      res,
      `Gagal menyimpan dokumen ke Cloud Database (HTTP ${res.status}).`,
    );
  }
  const data = (await res.json()) as { syncedAt?: string };
  return { syncedAt: data.syncedAt ?? new Date().toISOString() };
}

export async function deleteCloudDocument(
  settings: CloudSyncSettings,
  docId: string,
  options?: {
    signal?: AbortSignal;
    preferServerProxy?: boolean;
  },
): Promise<{ syncedAt: string }> {
  const directCfg = resolveDirectSupabaseConfig(settings);
  if (directCfg && !options?.preferServerProxy) {
    const workspaceKey = await computeBrowserWorkspaceKey({
      workspaceId: settings.workspaceId,
      passcode: settings.passcode,
    });
    const client = createWorkspaceSupabaseClient({
      workspaceKey,
      url: directCfg.url,
      apiKey: directCfg.anonKey,
    });
    if (client) {
      const { error } = await client
        .from('prd_studio_documents')
        .delete()
        .eq('workspace_key', workspaceKey)
        .eq('doc_id', docId);

      if (error) {
        throw new Error(formatSupabaseSdkError(error));
      }

      return { syncedAt: new Date().toISOString() };
    }
  }

  const res = await fetch(
    `/api/cloud-db?docId=${encodeURIComponent(docId)}`,
    {
      method: 'DELETE',
      headers: buildCloudRequestHeaders(settings),
      signal: options?.signal,
    },
  );

  if (!res.ok) {
    throw await parseCloudErrorResponse(
      res,
      `Gagal menghapus dokumen dari Cloud Database (HTTP ${res.status}).`,
    );
  }
  const data = (await res.json()) as { syncedAt?: string };
  return { syncedAt: data.syncedAt ?? new Date().toISOString() };
}

export interface ReconcileDocumentsResult {
  mergedDocuments: PrdDocument[];
  documentsToUpload: PrdDocument[];
  documentIdsToDeleteRemotely: string[];
  migratedFromLocalCount: number;
  nextLedger: CloudSyncLedger;
}

/**
 * Pure deterministic reconciliation engine handling:
 * 1. Cross-device pull (newer remote versions & remote deletions).
 * 2. Automatic one-time migration of pre-existing localStorage PRD documents.
 * 3. Offline edit & offline deletion queue replay on reconnect.
 * 4. Strict workspace boundary isolation when switching workspace IDs.
 */
export function reconcileCloudDocuments(params: {
  localDocuments: PrdDocument[];
  remoteDocuments: PrdDocument[];
  ledger: CloudSyncLedger;
  workspaceSignature: string;
}): ReconcileDocumentsResult {
  const { localDocuments, remoteDocuments, ledger, workspaceSignature } = params;

  const isFirstEverCloudBinding = ledger.boundWorkspaceSignature === null;
  const isSameBoundWorkspace =
    ledger.boundWorkspaceSignature === workspaceSignature;
  const canMergeLocalDocs = isFirstEverCloudBinding || isSameBoundWorkspace;

  const prevSyncedMap = {
    ...(ledger.syncedMapByWorkspace[workspaceSignature] ?? {}),
  };
  const pendingDeleteSet = new Set(
    ledger.pendingDeletesByWorkspace[workspaceSignature] ?? [],
  );

  const documentIdsToDeleteRemotely: string[] = [];
  const filteredRemote: PrdDocument[] = [];
  for (const rDoc of remoteDocuments) {
    if (pendingDeleteSet.has(rDoc.id)) {
      documentIdsToDeleteRemotely.push(rDoc.id);
    } else {
      filteredRemote.push(rDoc);
    }
  }

  const remoteById = new Map(filteredRemote.map((d) => [d.id, d]));
  const mergedById = new Map<string, PrdDocument>(remoteById);
  const documentsToUpload: PrdDocument[] = [];
  let migratedFromLocalCount = 0;

  if (canMergeLocalDocs) {
    for (const lDoc of localDocuments) {
      if (pendingDeleteSet.has(lDoc.id)) continue;

      const rDoc = remoteById.get(lDoc.id);
      const lastSyncedUpdatedAt = prevSyncedMap[lDoc.id];

      if (!rDoc) {
        // Skip pushing unmodified starter template if remote workspace already has real documents
        if (filteredRemote.length > 0 && isUnmodifiedStarterDocument(lDoc)) {
          continue;
        }

        // If this document was already synced at this exact timestamp and is now missing remotely,
        // another device deleted it -> honor the remote deletion instead of resurrecting it.
        if (lastSyncedUpdatedAt && lastSyncedUpdatedAt >= lDoc.updatedAt) {
          continue;
        }

        // Brand-new local document (pre-existing localStorage PRD or created offline) -> migrate/upload!
        mergedById.set(lDoc.id, lDoc);
        documentsToUpload.push(lDoc);
        if (!lastSyncedUpdatedAt && isFirstEverCloudBinding && !isUnmodifiedStarterDocument(lDoc)) {
          migratedFromLocalCount += 1;
        }
      } else {
        // Both local and remote exist: compare ISO-8601 updatedAt timestamps (Last-Write-Wins)
        if (lDoc.updatedAt > rDoc.updatedAt && !isUnmodifiedStarterDocument(lDoc)) {
          mergedById.set(lDoc.id, lDoc);
          documentsToUpload.push(lDoc);
        } else {
          mergedById.set(rDoc.id, rDoc);
        }
      }
    }
  }

  let mergedDocuments = Array.from(mergedById.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );

  if (mergedDocuments.length === 0) {
    const starter = createStarterPrdDocument();
    mergedDocuments = [starter];
    documentsToUpload.push(starter);
  }

  const nextSyncedForWorkspace: Record<string, string> = {};
  for (const doc of mergedDocuments) {
    nextSyncedForWorkspace[doc.id] = doc.updatedAt;
  }

  const nextLedger: CloudSyncLedger = {
    boundWorkspaceSignature: workspaceSignature,
    syncedMapByWorkspace: {
      ...ledger.syncedMapByWorkspace,
      [workspaceSignature]: nextSyncedForWorkspace,
    },
    pendingDeletesByWorkspace: {
      ...ledger.pendingDeletesByWorkspace,
      [workspaceSignature]: [],
    },
  };

  return {
    mergedDocuments,
    documentsToUpload,
    documentIdsToDeleteRemotely,
    migratedFromLocalCount,
    nextLedger,
  };
}
