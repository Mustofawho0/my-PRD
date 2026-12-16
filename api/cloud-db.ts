import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  enforceAppAccess,
  getRequiredAppAccessCode,
  isAppAccessGranted,
} from './_lib/appAccess.js';

export type ServerCloudProvider = 'supabase' | 'upstash-kv' | 'neon-postgres';

export interface CloudPrdVersionSnapshot {
  id: string;
  timestamp: string;
  label: string;
  content: string;
}

export interface CloudPrdDocument {
  id: string;
  title: string;
  summary: string;
  status: 'draft' | 'review' | 'approved';
  content: string;
  createdAt: string;
  updatedAt: string;
  providerUsed?: string;
  modelUsed?: string;
  reasoningLog?: string;
  history: CloudPrdVersionSnapshot[];
}

export type EnvSource = Record<string, string | undefined>;

const MAX_BODY_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_DOCS_PER_BATCH = 200;
export const WORKSPACE_META_DOC_ID = '__workspace_meta__';

interface WorkspaceLockMeta {
  kind: 'workspace_meta_v1';
  hasPin: boolean;
  pinHash: string;
  updatedAt: string;
}

export type WorkspacePinErrorCode =
  | 'WORKSPACE_PIN_REQUIRED'
  | 'WORKSPACE_PIN_INVALID'
  | 'WORKSPACE_PIN_NOT_USED';

interface ResolvedBackendConfig {
  provider: ServerCloudProvider;
  source: 'server-env' | 'client-supabase';
  supabase?: {
    url: string;
    key: string;
    table: string;
  };
  upstash?: {
    url: string;
    token: string;
  };
  neon?: {
    connectionString: string;
    endpointUrl: string;
  };
}

let neonSchemaInitializedForHost: string | null = null;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  if (res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.end(JSON.stringify(data));
}

function getHeaderValue(req: IncomingMessage, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0]?.trim() ?? '';
  return typeof val === 'string' ? val.trim() : '';
}

function isValidSupabaseHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return host.endsWith('.supabase.co') || host.endsWith('.supabase.in') || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host);
  } catch {
    return false;
  }
}

export function resolveServerBackend(
  env: EnvSource,
  clientSupabase?: { url?: string; anonKey?: string },
): ResolvedBackendConfig | null {
  // 1. Server Environment: Supabase
  const envSupabaseUrl = (
    env.SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    env.VITE_SUPABASE_URL ||
    ''
  ).trim();
  const envSupabaseKey = (
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_SECRET_KEY ||
    env.SUPABASE_PUBLISHABLE_KEY ||
    env.SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const supabaseTable = (env.SUPABASE_PRD_TABLE || 'prd_studio_documents').trim();

  if (envSupabaseUrl && envSupabaseKey && isValidSupabaseHttpsUrl(envSupabaseUrl)) {
    return {
      provider: 'supabase',
      source: 'server-env',
      supabase: {
        url: envSupabaseUrl.replace(/\/+$/, ''),
        key: envSupabaseKey,
        table: supabaseTable,
      },
    };
  }

  // 2. Server Environment: Upstash Redis / Vercel KV
  const kvUrl = (env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '').trim();
  const kvToken = (env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (kvUrl && kvToken) {
    return {
      provider: 'upstash-kv',
      source: 'server-env',
      upstash: {
        url: kvUrl.replace(/\/+$/, ''),
        token: kvToken,
      },
    };
  }

  // 3. Server Environment: Neon Serverless Postgres (Vercel Postgres)
  const pgConn = (
    env.DATABASE_URL ||
    env.POSTGRES_URL ||
    env.NEON_DATABASE_URL ||
    ''
  ).trim();
  if (pgConn) {
    try {
      const parsed = new URL(pgConn);
      if (parsed.hostname.toLowerCase().endsWith('.neon.tech')) {
        return {
          provider: 'neon-postgres',
          source: 'server-env',
          neon: {
            connectionString: pgConn,
            endpointUrl: `https://${parsed.hostname}/sql`,
          },
        };
      }
    } catch {
      // Invalid DATABASE_URL ignored
    }
  }

  // 4. Client-provided Supabase credentials (proxy mode for CORS-free requests)
  const customUrl = clientSupabase?.url?.trim() || '';
  const customKey = clientSupabase?.anonKey?.trim() || '';
  if (customUrl && customKey && isValidSupabaseHttpsUrl(customUrl)) {
    return {
      provider: 'supabase',
      source: 'client-supabase',
      supabase: {
        url: customUrl.replace(/\/+$/, ''),
        key: customKey,
        table: supabaseTable,
      },
    };
  }

  return null;
}

export function deriveServerWorkspaceKey(params: {
  workspaceId: string;
  passcode: string;
  pepper?: string;
}): string {
  const normalizedWs = (params.workspaceId || 'default').trim().toLowerCase() || 'default';
  const normalizedPin = (params.passcode || '').trim();
  const effectivePepper = (params.pepper || 'prd-studio-cloud-v1').trim();
  return createHash('sha256')
    .update(`${effectivePepper}::${normalizedWs}::${normalizedPin}`)
    .digest('hex');
}

export function deriveServerWorkspaceMetaKey(params: {
  workspaceId: string;
  pepper?: string;
}): string {
  const normalizedWs = (params.workspaceId || 'default').trim().toLowerCase() || 'default';
  const effectivePepper = (params.pepper || 'prd-studio-cloud-v1').trim();
  return createHash('sha256')
    .update(`${effectivePepper}::ws-meta::${normalizedWs}`)
    .digest('hex');
}

export function deriveServerWorkspacePinHash(params: {
  workspaceId: string;
  passcode: string;
  pepper?: string;
}): string {
  const normalizedWs = (params.workspaceId || 'default').trim().toLowerCase() || 'default';
  const normalizedPin = (params.passcode || '').trim();
  if (!normalizedPin) return '';
  const effectivePepper = (params.pepper || 'prd-studio-cloud-v1').trim();
  return createHash('sha256')
    .update(`${effectivePepper}::ws-pin::${normalizedWs}::${normalizedPin}`)
    .digest('hex');
}

function parseWorkspaceLockMeta(raw: unknown): WorkspaceLockMeta | null {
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

function verifyOptionalServerAccessCode(expected: string, provided: string): boolean {
  if (!expected) return true;
  const a = Buffer.from(expected, 'utf-8');
  const b = Buffer.from(provided, 'utf-8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function verifyPinHashConstantTime(expectedHash: string, providedHash: string): boolean {
  if (!expectedHash || !providedHash) return false;
  const a = Buffer.from(expectedHash, 'utf-8');
  const b = Buffer.from(providedHash, 'utf-8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function readIncomingJsonBody(req: IncomingMessage): Promise<unknown> {
  const preParsed = (req as IncomingMessage & { body?: unknown }).body;
  if (preParsed !== undefined && preParsed !== null) {
    if (typeof preParsed === 'string') {
      return preParsed.trim() ? JSON.parse(preParsed) : {};
    }
    if (Buffer.isBuffer(preParsed)) {
      const str = preParsed.toString('utf-8').trim();
      return str ? JSON.parse(str) : {};
    }
    return preParsed;
  }

  const raw = await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Ukuran dokumen melebihi batas maksimal sinkronisasi (4MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });

  return raw.trim() ? JSON.parse(raw) : {};
}

function sanitizeCloudDocument(raw: unknown): CloudPrdDocument | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!id || id.length > 160 || id === WORKSPACE_META_DOC_ID) return null;

  const nowIso = new Date().toISOString();
  const statusRaw = obj.status;
  const status: CloudPrdDocument['status'] =
    statusRaw === 'review' || statusRaw === 'approved' ? statusRaw : 'draft';

  const historyRaw = Array.isArray(obj.history) ? obj.history : [];
  const history: CloudPrdVersionSnapshot[] = historyRaw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, 15)
    .map((snap, index) => ({
      id: typeof snap.id === 'string' && snap.id ? snap.id : `snap-${index}`,
      timestamp: typeof snap.timestamp === 'string' && snap.timestamp ? snap.timestamp : nowIso,
      label: typeof snap.label === 'string' ? snap.label.slice(0, 200) : 'Snapshot',
      content: typeof snap.content === 'string' ? snap.content : '',
    }));

  return {
    id,
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim().slice(0, 200)
        : 'Dokumen Tanpa Judul',
    summary: typeof obj.summary === 'string' ? obj.summary.slice(0, 500) : '',
    status,
    content: typeof obj.content === 'string' ? obj.content : '',
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : nowIso,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : nowIso,
    providerUsed: typeof obj.providerUsed === 'string' ? obj.providerUsed.slice(0, 120) : undefined,
    modelUsed: typeof obj.modelUsed === 'string' ? obj.modelUsed.slice(0, 160) : undefined,
    reasoningLog: typeof obj.reasoningLog === 'string' ? obj.reasoningLog : undefined,
    history,
  };
}

// ---------------------------------------------------------------------------
// Backend Driver 1: Supabase PostgREST (Supports both modern sb_publishable_/sb_secret_ & legacy JWT keys)
// ---------------------------------------------------------------------------
function isLegacySupabaseJwt(apiKey: string): boolean {
  const trimmed = apiKey.trim();
  if (trimmed.startsWith('sb_publishable_') || trimmed.startsWith('sb_secret_')) {
    return false;
  }
  return trimmed.split('.').length === 3;
}

function buildSupabaseHeaders(
  apiKey: string,
  workspaceKey: string,
  extra?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: apiKey,
    'Content-Type': 'application/json',
    'x-workspace-key': workspaceKey,
    'x-client-info': `prd-studio-ws/${workspaceKey}`,
    ...extra,
  };
  if (isLegacySupabaseJwt(apiKey)) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

async function parseSupabaseError(res: Response, tableName: string): Promise<string> {
  let raw = '';
  try {
    raw = await res.text();
  } catch {
    raw = '';
  }
  if (raw.includes('42P01') || raw.includes('PGRST205') || raw.includes(tableName)) {
    if (res.status === 404 || raw.includes('42P01') || raw.includes('PGRST205')) {
      return `Tabel "${tableName}" belum ditemukan di Supabase. Buka menu Cloud Database -> klik "Salin Skrip SQL Supabase", lalu jalankan di SQL Editor Supabase Anda.`;
    }
  }
  if (res.status === 401 || res.status === 403) {
    return 'Autentikasi Supabase ditolak (401/403). Periksa SUPABASE_URL, API Key, dan kebijakan RLS tabel.';
  }
  return `Permintaan ke Supabase gagal (HTTP ${res.status})${raw ? `: ${raw.slice(0, 200)}` : '.'}`;
}

async function supabaseListDocuments(
  cfg: NonNullable<ResolvedBackendConfig['supabase']>,
  workspaceKey: string,
): Promise<CloudPrdDocument[]> {
  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(cfg.table)}?select=doc_id,updated_at,payload&workspace_key=eq.${encodeURIComponent(workspaceKey)}&order=updated_at.desc`;
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: buildSupabaseHeaders(cfg.key, workspaceKey),
  });
  if (!res.ok) {
    throw new Error(await parseSupabaseError(res, cfg.table));
  }
  const rows = (await res.json()) as Array<{ payload?: unknown }>;
  const docs: CloudPrdDocument[] = [];
  for (const row of rows) {
    const clean = sanitizeCloudDocument(row.payload);
    if (clean) docs.push(clean);
  }
  return docs;
}

async function supabaseUpsertDocuments(
  cfg: NonNullable<ResolvedBackendConfig['supabase']>,
  workspaceKey: string,
  documents: CloudPrdDocument[],
): Promise<void> {
  if (documents.length === 0) return;
  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(cfg.table)}?on_conflict=workspace_key,doc_id`;
  const rows = documents.map((doc) => ({
    workspace_key: workspaceKey,
    doc_id: doc.id,
    title: doc.title,
    status: doc.status,
    updated_at: doc.updatedAt,
    payload: doc,
  }));

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: buildSupabaseHeaders(cfg.key, workspaceKey, {
      Prefer: 'resolution=merge-duplicates,return=minimal',
    }),
    body: JSON.stringify(rows),
  });
  if (!res.ok) {
    throw new Error(await parseSupabaseError(res, cfg.table));
  }
}

async function supabaseDeleteDocument(
  cfg: NonNullable<ResolvedBackendConfig['supabase']>,
  workspaceKey: string,
  docId: string,
): Promise<void> {
  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(cfg.table)}?workspace_key=eq.${encodeURIComponent(workspaceKey)}&doc_id=eq.${encodeURIComponent(docId)}`;
  const res = await fetch(endpoint, {
    method: 'DELETE',
    headers: buildSupabaseHeaders(cfg.key, workspaceKey, {
      Prefer: 'return=minimal',
    }),
  });
  if (!res.ok) {
    throw new Error(await parseSupabaseError(res, cfg.table));
  }
}

async function supabaseGetWorkspaceMeta(
  cfg: NonNullable<ResolvedBackendConfig['supabase']>,
  metaKey: string,
): Promise<WorkspaceLockMeta | null> {
  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(cfg.table)}?select=payload&workspace_key=eq.${encodeURIComponent(metaKey)}&doc_id=eq.${encodeURIComponent(WORKSPACE_META_DOC_ID)}&limit=1`;
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: buildSupabaseHeaders(cfg.key, metaKey),
  });
  if (!res.ok) {
    throw new Error(await parseSupabaseError(res, cfg.table));
  }
  const rows = (await res.json()) as Array<{ payload?: unknown }>;
  return parseWorkspaceLockMeta(rows[0]?.payload);
}

async function supabaseSetWorkspaceMeta(
  cfg: NonNullable<ResolvedBackendConfig['supabase']>,
  metaKey: string,
  meta: WorkspaceLockMeta,
): Promise<void> {
  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(cfg.table)}?on_conflict=workspace_key,doc_id`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: buildSupabaseHeaders(cfg.key, metaKey, {
      Prefer: 'resolution=merge-duplicates,return=minimal',
    }),
    body: JSON.stringify([
      {
        workspace_key: metaKey,
        doc_id: WORKSPACE_META_DOC_ID,
        title: '__workspace_meta__',
        status: 'meta',
        updated_at: meta.updatedAt,
        payload: meta,
      },
    ]),
  });
  if (!res.ok) {
    throw new Error(await parseSupabaseError(res, cfg.table));
  }
}

// ---------------------------------------------------------------------------
// Backend Driver 2: Upstash Redis / Vercel KV REST Pipeline
// ---------------------------------------------------------------------------
function buildUpstashRedisKey(workspaceKey: string): string {
  return `prd_studio:v1:ws:${workspaceKey}`;
}

async function runUpstashPipeline(
  cfg: NonNullable<ResolvedBackendConfig['upstash']>,
  commands: string[][],
): Promise<Array<{ result?: unknown; error?: string }>> {
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(
      `Koneksi ke Vercel KV / Upstash Redis gagal (HTTP ${res.status})${detail ? `: ${detail.slice(0, 180)}` : '.'}`,
    );
  }
  const results = (await res.json()) as Array<{ result?: unknown; error?: string }>;
  const firstErr = results.find((r) => r.error);
  if (firstErr?.error) {
    throw new Error(`Error Upstash Redis: ${firstErr.error}`);
  }
  return results;
}

async function upstashListDocuments(
  cfg: NonNullable<ResolvedBackendConfig['upstash']>,
  workspaceKey: string,
): Promise<CloudPrdDocument[]> {
  const redisKey = buildUpstashRedisKey(workspaceKey);
  const results = await runUpstashPipeline(cfg, [['HGETALL', redisKey]]);
  const rawResult = results[0]?.result;
  const docs: CloudPrdDocument[] = [];

  if (Array.isArray(rawResult)) {
    for (let i = 1; i < rawResult.length; i += 2) {
      const jsonVal = rawResult[i];
      if (typeof jsonVal !== 'string') continue;
      try {
        const clean = sanitizeCloudDocument(JSON.parse(jsonVal));
        if (clean) docs.push(clean);
      } catch {
        // Ignore malformed entry
      }
    }
  } else if (rawResult && typeof rawResult === 'object') {
    for (const val of Object.values(rawResult as Record<string, unknown>)) {
      if (typeof val !== 'string') continue;
      try {
        const clean = sanitizeCloudDocument(JSON.parse(val));
        if (clean) docs.push(clean);
      } catch {
        // Ignore malformed entry
      }
    }
  }

  return docs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function upstashUpsertDocuments(
  cfg: NonNullable<ResolvedBackendConfig['upstash']>,
  workspaceKey: string,
  documents: CloudPrdDocument[],
): Promise<void> {
  if (documents.length === 0) return;
  const redisKey = buildUpstashRedisKey(workspaceKey);
  const commands = documents.map((doc) => ['HSET', redisKey, doc.id, JSON.stringify(doc)]);
  await runUpstashPipeline(cfg, commands);
}

async function upstashDeleteDocument(
  cfg: NonNullable<ResolvedBackendConfig['upstash']>,
  workspaceKey: string,
  docId: string,
): Promise<void> {
  const redisKey = buildUpstashRedisKey(workspaceKey);
  await runUpstashPipeline(cfg, [['HDEL', redisKey, docId]]);
}

async function upstashGetWorkspaceMeta(
  cfg: NonNullable<ResolvedBackendConfig['upstash']>,
  metaKey: string,
): Promise<WorkspaceLockMeta | null> {
  const redisKey = buildUpstashRedisKey(metaKey);
  const results = await runUpstashPipeline(cfg, [['HGETALL', redisKey]]);
  const rawResult = results[0]?.result;
  if (Array.isArray(rawResult)) {
    for (let i = 0; i < rawResult.length - 1; i += 2) {
      if (rawResult[i] === WORKSPACE_META_DOC_ID && typeof rawResult[i + 1] === 'string') {
        try {
          return parseWorkspaceLockMeta(JSON.parse(rawResult[i + 1] as string));
        } catch {
          return null;
        }
      }
    }
  } else if (rawResult && typeof rawResult === 'object') {
    const rawVal = (rawResult as Record<string, unknown>)[WORKSPACE_META_DOC_ID];
    if (typeof rawVal === 'string') {
      try {
        return parseWorkspaceLockMeta(JSON.parse(rawVal));
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function upstashSetWorkspaceMeta(
  cfg: NonNullable<ResolvedBackendConfig['upstash']>,
  metaKey: string,
  meta: WorkspaceLockMeta,
): Promise<void> {
  const redisKey = buildUpstashRedisKey(metaKey);
  await runUpstashPipeline(cfg, [
    ['HSET', redisKey, WORKSPACE_META_DOC_ID, JSON.stringify(meta)],
  ]);
}

// ---------------------------------------------------------------------------
// Backend Driver 3: Neon Serverless Postgres (Vercel Postgres over HTTPS)
// ---------------------------------------------------------------------------
async function executeNeonSql(
  cfg: NonNullable<ResolvedBackendConfig['neon']>,
  query: string,
  params: unknown[] = [],
): Promise<{ rows: Array<Record<string, unknown>> }> {
  const res = await fetch(cfg.endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Neon-Connection-String': cfg.connectionString,
    },
    body: JSON.stringify({ query, params }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(
      `Permintaan ke Neon / Vercel Postgres gagal (HTTP ${res.status})${detail ? `: ${detail.slice(0, 200)}` : '.'}`,
    );
  }
  const parsed = (await res.json()) as { rows?: Array<Record<string, unknown>> };
  return { rows: parsed.rows ?? [] };
}

async function ensureNeonTable(cfg: NonNullable<ResolvedBackendConfig['neon']>): Promise<void> {
  if (neonSchemaInitializedForHost === cfg.endpointUrl) return;
  await executeNeonSql(
    cfg,
    `CREATE TABLE IF NOT EXISTS prd_studio_documents (
      workspace_key TEXT NOT NULL,
      doc_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      payload JSONB NOT NULL,
      PRIMARY KEY (workspace_key, doc_id)
    )`,
  );
  neonSchemaInitializedForHost = cfg.endpointUrl;
}

async function neonListDocuments(
  cfg: NonNullable<ResolvedBackendConfig['neon']>,
  workspaceKey: string,
): Promise<CloudPrdDocument[]> {
  await ensureNeonTable(cfg);
  const { rows } = await executeNeonSql(
    cfg,
    'SELECT payload FROM prd_studio_documents WHERE workspace_key = $1 ORDER BY updated_at DESC',
    [workspaceKey],
  );
  const docs: CloudPrdDocument[] = [];
  for (const row of rows) {
    const rawPayload =
      typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
    const clean = sanitizeCloudDocument(rawPayload);
    if (clean) docs.push(clean);
  }
  return docs;
}

async function neonUpsertDocuments(
  cfg: NonNullable<ResolvedBackendConfig['neon']>,
  workspaceKey: string,
  documents: CloudPrdDocument[],
): Promise<void> {
  if (documents.length === 0) return;
  await ensureNeonTable(cfg);
  for (const doc of documents) {
    await executeNeonSql(
      cfg,
      `INSERT INTO prd_studio_documents (workspace_key, doc_id, title, status, updated_at, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (workspace_key, doc_id) DO UPDATE SET
         title = EXCLUDED.title,
         status = EXCLUDED.status,
         updated_at = EXCLUDED.updated_at,
         payload = EXCLUDED.payload`,
      [workspaceKey, doc.id, doc.title, doc.status, doc.updatedAt, JSON.stringify(doc)],
    );
  }
}

async function neonDeleteDocument(
  cfg: NonNullable<ResolvedBackendConfig['neon']>,
  workspaceKey: string,
  docId: string,
): Promise<void> {
  await ensureNeonTable(cfg);
  await executeNeonSql(
    cfg,
    'DELETE FROM prd_studio_documents WHERE workspace_key = $1 AND doc_id = $2',
    [workspaceKey, docId],
  );
}

async function neonGetWorkspaceMeta(
  cfg: NonNullable<ResolvedBackendConfig['neon']>,
  metaKey: string,
): Promise<WorkspaceLockMeta | null> {
  await ensureNeonTable(cfg);
  const { rows } = await executeNeonSql(
    cfg,
    'SELECT payload FROM prd_studio_documents WHERE workspace_key = $1 AND doc_id = $2 LIMIT 1',
    [metaKey, WORKSPACE_META_DOC_ID],
  );
  const rawPayload = rows[0]?.payload;
  if (!rawPayload) return null;
  try {
    const parsed = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
    return parseWorkspaceLockMeta(parsed);
  } catch {
    return null;
  }
}

async function neonSetWorkspaceMeta(
  cfg: NonNullable<ResolvedBackendConfig['neon']>,
  metaKey: string,
  meta: WorkspaceLockMeta,
): Promise<void> {
  await ensureNeonTable(cfg);
  await executeNeonSql(
    cfg,
    `INSERT INTO prd_studio_documents (workspace_key, doc_id, title, status, updated_at, payload)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     ON CONFLICT (workspace_key, doc_id) DO UPDATE SET
       updated_at = EXCLUDED.updated_at,
       payload = EXCLUDED.payload`,
    [metaKey, WORKSPACE_META_DOC_ID, '__workspace_meta__', 'meta', meta.updatedAt, JSON.stringify(meta)],
  );
}

async function backendListDocuments(
  backend: ResolvedBackendConfig,
  workspaceKey: string,
): Promise<CloudPrdDocument[]> {
  if (backend.provider === 'supabase' && backend.supabase) {
    return supabaseListDocuments(backend.supabase, workspaceKey);
  }
  if (backend.provider === 'upstash-kv' && backend.upstash) {
    return upstashListDocuments(backend.upstash, workspaceKey);
  }
  if (backend.provider === 'neon-postgres' && backend.neon) {
    return neonListDocuments(backend.neon, workspaceKey);
  }
  return [];
}

async function backendGetWorkspaceMeta(
  backend: ResolvedBackendConfig,
  metaKey: string,
): Promise<WorkspaceLockMeta | null> {
  if (backend.provider === 'supabase' && backend.supabase) {
    return supabaseGetWorkspaceMeta(backend.supabase, metaKey);
  }
  if (backend.provider === 'upstash-kv' && backend.upstash) {
    return upstashGetWorkspaceMeta(backend.upstash, metaKey);
  }
  if (backend.provider === 'neon-postgres' && backend.neon) {
    return neonGetWorkspaceMeta(backend.neon, metaKey);
  }
  return null;
}

async function backendSetWorkspaceMeta(
  backend: ResolvedBackendConfig,
  metaKey: string,
  meta: WorkspaceLockMeta,
): Promise<void> {
  if (backend.provider === 'supabase' && backend.supabase) {
    await supabaseSetWorkspaceMeta(backend.supabase, metaKey, meta);
  } else if (backend.provider === 'upstash-kv' && backend.upstash) {
    await upstashSetWorkspaceMeta(backend.upstash, metaKey, meta);
  } else if (backend.provider === 'neon-postgres' && backend.neon) {
    await neonSetWorkspaceMeta(backend.neon, metaKey, meta);
  }
}

// ---------------------------------------------------------------------------
// Unified HTTP Request Handler (Vercel Serverless & Vite Dev Middleware)
// ---------------------------------------------------------------------------
export async function handleCloudDbRequest(
  req: IncomingMessage,
  res: ServerResponse,
  env: EnvSource = process.env,
): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || '/api/cloud-db', 'http://localhost');
  const action = reqUrl.searchParams.get('action');

  const clientSupabaseUrl = getHeaderValue(req, 'x-supabase-url');
  const clientSupabaseKey = getHeaderValue(req, 'x-supabase-anon-key');

  const serverOnlyBackend = resolveServerBackend(env);
  const requiredAccessCode = (env.CLOUD_WORKSPACE_ACCESS_CODE || '').trim();

  // 1. Endpoint status konfigurasi server Vercel (tanpa membocorkan secret/URL)
  if (req.method === 'GET' && action === 'status') {
    const requiresAppAccess = Boolean(getRequiredAppAccessCode(env));
    const appAccessGranted = isAppAccessGranted(req, env);
    sendJson(res, 200, {
      configuredOnServer: Boolean(serverOnlyBackend) && appAccessGranted,
      provider: appAccessGranted ? (serverOnlyBackend?.provider ?? null) : null,
      requiresAccessCode: Boolean(requiredAccessCode),
      ...(requiresAppAccess ? { requiresAppAccess: true } : {}),
    });
    return;
  }

  const effectiveBackend = resolveServerBackend(env, {
    url: clientSupabaseUrl,
    anonKey: clientSupabaseKey,
  });

  if (!effectiveBackend) {
    sendJson(res, 503, {
      error:
        'Database Cloud belum dikonfigurasi di Environment Variables Vercel (Supabase / Vercel KV Upstash / Neon Postgres) maupun di menu Cloud Database.',
    });
    return;
  }

  // Server-owned credentials are only usable with the app access code (APP_ACCESS_CODE).
  if (effectiveBackend.source === 'server-env' && !enforceAppAccess(req, res, env)) {
    return;
  }

  const workspaceId = getHeaderValue(req, 'x-workspace-id') || 'default';
  const passcode = getHeaderValue(req, 'x-workspace-passcode');

  if (effectiveBackend.source === 'server-env' && requiredAccessCode) {
    if (!passcode) {
      sendJson(res, 401, {
        code: 'WORKSPACE_PIN_REQUIRED' as WorkspacePinErrorCode,
        error:
          'Server mewajibkan PIN / Kode Rahasia untuk mengakses Workspace Cloud Database. Masukkan PIN terlebih dahulu.',
      });
      return;
    }
    if (!verifyOptionalServerAccessCode(requiredAccessCode, passcode)) {
      sendJson(res, 401, {
        code: 'WORKSPACE_PIN_INVALID' as WorkspacePinErrorCode,
        error:
          'Kode Akses Workspace (PIN) tidak sesuai dengan CLOUD_WORKSPACE_ACCESS_CODE pada server Vercel.',
      });
      return;
    }
  }

  const effectivePepper =
    effectiveBackend.source === 'server-env' ? env.CLOUD_SYNC_SECRET : undefined;
  const workspaceKey = deriveServerWorkspaceKey({
    workspaceId,
    passcode,
    pepper: effectivePepper,
  });
  const metaKey = deriveServerWorkspaceMetaKey({
    workspaceId,
    pepper: effectivePepper,
  });
  const providedHasPin = Boolean(passcode);
  const providedPinHash = deriveServerWorkspacePinHash({
    workspaceId,
    passcode,
    pepper: effectivePepper,
  });

  try {
    // Per-workspace PIN lock validation (handles both PIN-protected and non-PIN workspaces)
    let workspaceMeta = await backendGetWorkspaceMeta(effectiveBackend, metaKey);

    if (workspaceMeta) {
      if (workspaceMeta.hasPin && !providedHasPin) {
        sendJson(res, 401, {
          code: 'WORKSPACE_PIN_REQUIRED' as WorkspacePinErrorCode,
          error: `Workspace "${workspaceId}" dilindungi PIN. Masukkan PIN / Kode Rahasia yang benar untuk mengaksesnya.`,
        });
        return;
      }
      if (
        workspaceMeta.hasPin &&
        !verifyPinHashConstantTime(workspaceMeta.pinHash, providedPinHash)
      ) {
        sendJson(res, 401, {
          code: 'WORKSPACE_PIN_INVALID' as WorkspacePinErrorCode,
          error: `PIN / Kode Rahasia untuk Workspace "${workspaceId}" salah. Periksa kembali PIN Anda.`,
        });
        return;
      }
      if (!workspaceMeta.hasPin && providedHasPin) {
        sendJson(res, 401, {
          code: 'WORKSPACE_PIN_NOT_USED' as WorkspacePinErrorCode,
          error: `Workspace "${workspaceId}" tidak menggunakan PIN. Kosongkan kolom PIN / Kode Rahasia untuk mengaksesnya.`,
        });
        return;
      }
    } else if (providedHasPin) {
      // Legacy workspace check: if this workspace already has documents stored without a PIN,
      // block accessing it with a PIN and backfill its non-PIN metadata record.
      const noPinKey = deriveServerWorkspaceKey({
        workspaceId,
        passcode: '',
        pepper: effectivePepper,
      });
      const legacyNoPinDocs = await backendListDocuments(effectiveBackend, noPinKey);
      if (legacyNoPinDocs.length > 0) {
        await backendSetWorkspaceMeta(effectiveBackend, metaKey, {
          kind: 'workspace_meta_v1',
          hasPin: false,
          pinHash: '',
          updatedAt: new Date().toISOString(),
        });
        sendJson(res, 401, {
          code: 'WORKSPACE_PIN_NOT_USED' as WorkspacePinErrorCode,
          error: `Workspace "${workspaceId}" tidak menggunakan PIN. Kosongkan kolom PIN / Kode Rahasia untuk mengaksesnya.`,
        });
        return;
      }
    }

    if (req.method === 'GET') {
      const documents = await backendListDocuments(effectiveBackend, workspaceKey);
      if (!workspaceMeta && documents.length > 0) {
        workspaceMeta = {
          kind: 'workspace_meta_v1',
          hasPin: providedHasPin,
          pinHash: providedPinHash,
          updatedAt: new Date().toISOString(),
        };
        await backendSetWorkspaceMeta(effectiveBackend, metaKey, workspaceMeta);
      }

      sendJson(res, 200, {
        documents,
        provider: effectiveBackend.provider,
        syncedAt: new Date().toISOString(),
      });
      return;
    }

    if (req.method === 'POST') {
      const body = (await readIncomingJsonBody(req)) as {
        documents?: unknown[];
        document?: unknown;
      };
      const rawList = Array.isArray(body.documents)
        ? body.documents
        : body.document
          ? [body.document]
          : [];

      if (rawList.length > MAX_DOCS_PER_BATCH) {
        sendJson(res, 400, {
          error: `Maksimal ${MAX_DOCS_PER_BATCH} dokumen per sinkronisasi batch.`,
        });
        return;
      }

      const validDocs = rawList
        .map(sanitizeCloudDocument)
        .filter((d): d is CloudPrdDocument => d !== null);

      if (validDocs.length > 0) {
        if (effectiveBackend.provider === 'supabase' && effectiveBackend.supabase) {
          await supabaseUpsertDocuments(effectiveBackend.supabase, workspaceKey, validDocs);
        } else if (effectiveBackend.provider === 'upstash-kv' && effectiveBackend.upstash) {
          await upstashUpsertDocuments(effectiveBackend.upstash, workspaceKey, validDocs);
        } else if (effectiveBackend.provider === 'neon-postgres' && effectiveBackend.neon) {
          await neonUpsertDocuments(effectiveBackend.neon, workspaceKey, validDocs);
        }

        if (!workspaceMeta) {
          await backendSetWorkspaceMeta(effectiveBackend, metaKey, {
            kind: 'workspace_meta_v1',
            hasPin: providedHasPin,
            pinHash: providedPinHash,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      sendJson(res, 200, {
        ok: true,
        savedCount: validDocs.length,
        provider: effectiveBackend.provider,
        syncedAt: new Date().toISOString(),
      });
      return;
    }

    if (req.method === 'DELETE') {
      const queryDocId = reqUrl.searchParams.get('docId')?.trim() || '';
      let targetDocId = queryDocId;
      if (!targetDocId) {
        const body = (await readIncomingJsonBody(req)) as { docId?: string };
        targetDocId = typeof body.docId === 'string' ? body.docId.trim() : '';
      }

      if (!targetDocId) {
        sendJson(res, 400, { error: 'Parameter docId wajib disertakan untuk penghapusan.' });
        return;
      }

      if (effectiveBackend.provider === 'supabase' && effectiveBackend.supabase) {
        await supabaseDeleteDocument(effectiveBackend.supabase, workspaceKey, targetDocId);
      } else if (effectiveBackend.provider === 'upstash-kv' && effectiveBackend.upstash) {
        await upstashDeleteDocument(effectiveBackend.upstash, workspaceKey, targetDocId);
      } else if (effectiveBackend.provider === 'neon-postgres' && effectiveBackend.neon) {
        await neonDeleteDocument(effectiveBackend.neon, workspaceKey, targetDocId);
      }

      sendJson(res, 200, {
        ok: true,
        deletedId: targetDocId,
        provider: effectiveBackend.provider,
        syncedAt: new Date().toISOString(),
      });
      return;
    }

    sendJson(res, 405, { error: 'Method tidak didukung.' });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Terjadi kesalahan pada layanan Database Cloud.';
    sendJson(res, 502, { error: message });
  }
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  await handleCloudDbRequest(req, res, process.env);
}
