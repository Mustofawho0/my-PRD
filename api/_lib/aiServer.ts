import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { GoogleGenAI } from '@google/genai';
import {
  APP_ACCESS_HEADER,
  enforceAppAccess,
  getRequiredAppAccessCode,
  isAppAccessGranted,
  type EnvSource,
} from './appAccess.js';

export type ServerAiProviderId =
  | 'gemini'
  | 'openrouter'
  | 'groq'
  | 'huggingface'
  | 'custom';

export const SERVER_AI_PROVIDER_IDS: readonly ServerAiProviderId[] = [
  'gemini',
  'openrouter',
  'groq',
  'huggingface',
  'custom',
];

const MAX_BODY_BYTES = 2 * 1024 * 1024;

interface ServerKeySpec {
  envNames: readonly string[];
  /** Official hosts the key may be sent to. Prevents leaking the key to arbitrary URLs. */
  hosts: readonly string[];
  authHeader: 'Authorization' | 'x-goog-api-key';
}

const SERVER_KEY_SPECS: Record<Exclude<ServerAiProviderId, 'custom'>, ServerKeySpec> = {
  gemini: {
    envNames: ['GOOGLE_API_KEY', 'GEMINI_API_KEY'],
    hosts: ['generativelanguage.googleapis.com'],
    authHeader: 'x-goog-api-key',
  },
  openrouter: {
    envNames: ['OPENROUTER_API_KEY'],
    hosts: ['openrouter.ai'],
    authHeader: 'Authorization',
  },
  groq: {
    envNames: ['GROQ_API_KEY'],
    hosts: ['api.groq.com'],
    authHeader: 'Authorization',
  },
  huggingface: {
    envNames: ['HUGGINGFACE_API_KEY', 'HF_TOKEN'],
    hosts: ['router.huggingface.co', 'api-inference.huggingface.co'],
    authHeader: 'Authorization',
  },
};

export interface ResolvedServerKey {
  key: string;
  hosts: readonly string[];
  authHeader: ServerKeySpec['authHeader'];
}

function firstEnv(env: EnvSource, names: readonly string[]): string {
  for (const name of names) {
    const val = (env[name] || '').trim();
    if (val) return val;
  }
  return '';
}

export function getServerCustomBaseUrl(env: EnvSource): string {
  const raw = (env.CUSTOM_AI_BASE_URL || '').trim().replace(/\/+$/, '');
  return raw && isSafeCloudEndpoint(raw) ? raw : '';
}

export function resolveServerAiKey(
  provider: ServerAiProviderId,
  env: EnvSource,
): ResolvedServerKey | null {
  if (provider === 'custom') {
    const key = (env.CUSTOM_AI_API_KEY || '').trim();
    const baseUrl = getServerCustomBaseUrl(env);
    if (!key || !baseUrl) return null;
    return {
      key,
      hosts: [new URL(baseUrl).hostname.toLowerCase()],
      authHeader: 'Authorization',
    };
  }
  const spec = SERVER_KEY_SPECS[provider];
  const key = firstEnv(env, spec.envNames);
  return key ? { key, hosts: spec.hosts, authHeader: spec.authHeader } : null;
}

export function getServerAiProviders(
  env: EnvSource,
): Record<ServerAiProviderId, boolean> {
  const result = {} as Record<ServerAiProviderId, boolean>;
  for (const id of SERVER_AI_PROVIDER_IDS) {
    result[id] = resolveServerAiKey(id, env) !== null;
  }
  return result;
}

export function isSafeCloudEndpoint(rawUrl: string): boolean {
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
      host.startsWith('169.254.') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host);
  } catch {
    return false;
  }
}

function isAiProviderId(value: unknown): value is ServerAiProviderId {
  return (
    typeof value === 'string' &&
    (SERVER_AI_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  if (res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  // Vercel's Node runtime may expose an already-parsed body.
  const preParsed = (req as IncomingMessage & { body?: unknown }).body;
  if (preParsed !== undefined && preParsed !== null) {
    if (typeof preParsed === 'string') {
      return preParsed.trim() ? JSON.parse(preParsed) : {};
    }
    if (Buffer.isBuffer(preParsed)) {
      const str = preParsed.toString('utf-8').trim();
      return str ? JSON.parse(str) : {};
    }
    return preParsed as Record<string, unknown>;
  }

  const raw = await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload terlalu besar (maksimal 2MB).'));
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

function resolveGeminiKey(clientKey: unknown, env: EnvSource): string {
  const fromClient = typeof clientKey === 'string' ? clientKey.trim() : '';
  return fromClient || resolveServerAiKey('gemini', env)?.key || '';
}

// ---------------------------------------------------------------------------
// GET /api/ai-status
// ---------------------------------------------------------------------------
export function handleAiStatus(
  req: IncomingMessage,
  res: ServerResponse,
  env: EnvSource,
): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed. Use GET.' });
    return;
  }
  const accessRequired = Boolean(getRequiredAppAccessCode(env));
  const accessGranted = isAppAccessGranted(req, env);
  const providers = getServerAiProviders(env);
  if (!accessGranted) {
    for (const id of SERVER_AI_PROVIDER_IDS) providers[id] = false;
  }
  sendJson(res, 200, {
    accessRequired,
    accessGranted,
    providers,
    customBaseUrl: accessGranted && providers.custom ? getServerCustomBaseUrl(env) : '',
  });
}

// ---------------------------------------------------------------------------
// POST /api/gemini-models
// ---------------------------------------------------------------------------
export async function handleGeminiModels(
  req: IncomingMessage,
  res: ServerResponse,
  env: EnvSource,
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }
  if (!enforceAppAccess(req, res, env)) return;

  try {
    const parsed = await readJsonBody(req);
    const effectiveKey = resolveGeminiKey(parsed.apiKey, env);
    if (!effectiveKey) {
      sendJson(res, 401, { error: { message: 'GEMINI_API_KEY belum tersedia.' } });
      return;
    }
    const ai = new GoogleGenAI({ apiKey: effectiveKey, apiVersion: 'v1beta' });
    const pager = await ai.models.list();
    const models: Array<{
      name: string;
      displayName?: string;
      description?: string;
      supportedActions?: string[];
    }> = [];
    for await (const item of pager) {
      if (!item.name) continue;
      const rawItem = item as { description?: string; supportedActions?: string[] };
      models.push({
        name: item.name,
        displayName: item.displayName,
        description: rawItem.description,
        supportedActions: rawItem.supportedActions,
      });
    }
    sendJson(res, 200, { models });
  } catch (err) {
    sendJson(res, 502, {
      error: { message: err instanceof Error ? err.message : 'Gagal memuat model Gemini.' },
    });
  }
}

// ---------------------------------------------------------------------------
// POST /api/gemini-genai (SSE streaming via @google/genai)
// ---------------------------------------------------------------------------
export async function handleGeminiGenai(
  req: IncomingMessage,
  res: ServerResponse,
  env: EnvSource,
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }
  if (!enforceAppAccess(req, res, env)) return;

  try {
    const parsed = await readJsonBody(req);
    const effectiveKey = resolveGeminiKey(parsed.apiKey, env);
    if (!effectiveKey) {
      sendJson(res, 401, {
        error: {
          message: 'GEMINI_API_KEY belum tersedia di server maupun di Pengaturan AI browser.',
        },
      });
      return;
    }

    const ai = new GoogleGenAI({ apiKey: effectiveKey, apiVersion: 'v1beta' });
    let requestedModel = typeof parsed.model === 'string' ? parsed.model.trim() : '';

    if (!requestedModel) {
      const pager = await ai.models.list();
      for await (const item of pager) {
        const rawId = item.name?.replace(/^models\//, '') || '';
        const actions = (item as { supportedActions?: string[] }).supportedActions;
        if (
          rawId.startsWith('gemini-') &&
          rawId.includes('flash') &&
          !/tts|image|embedding|audio|aqa/i.test(rawId) &&
          (!actions || actions.includes('generateContent'))
        ) {
          requestedModel = rawId;
          break;
        }
      }
      if (!requestedModel) {
        throw new Error('Tidak ditemukan model teks Gemini yang aktif pada API Key ini.');
      }
    }

    const activeStream = (await ai.models.generateContentStream({
      model: requestedModel,
      contents: typeof parsed.userPrompt === 'string' ? parsed.userPrompt : '',
      config: {
        systemInstruction:
          typeof parsed.systemPrompt === 'string' && parsed.systemPrompt
            ? parsed.systemPrompt
            : undefined,
        temperature: typeof parsed.temperature === 'number' ? parsed.temperature : 0.4,
      },
    })) as AsyncGenerator<unknown>;
    const usedModel = requestedModel;

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    for await (const rawChunk of activeStream) {
      if (clientClosed || res.writableEnded) break;
      const chunk = rawChunk as {
        text?: string;
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
      };
      const parts = chunk.candidates?.[0]?.content?.parts;
      if (parts && parts.length > 0) {
        for (const part of parts) {
          if (!part.text) continue;
          const payload = part.thought
            ? { thought: part.text, modelUsed: usedModel }
            : { text: part.text, modelUsed: usedModel };
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        }
      } else if (chunk.text) {
        res.write(`data: ${JSON.stringify({ text: chunk.text, modelUsed: usedModel })}\n\n`);
      }
    }

    if (!res.writableEnded) {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  } catch (err) {
    const status =
      err && typeof err === 'object' && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 502;
    const message = err instanceof Error ? err.message : 'Gagal memproses permintaan @google/genai.';
    if (!res.headersSent) {
      sendJson(res, status, { error: { message } });
    } else if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
  }
}

// ---------------------------------------------------------------------------
// POST /api/ai-proxy (OpenRouter, Groq, Hugging Face, Custom Cloud)
// ---------------------------------------------------------------------------
const STRIPPED_FORWARD_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  APP_ACCESS_HEADER,
]);

export async function handleAiProxy(
  req: IncomingMessage,
  res: ServerResponse,
  env: EnvSource,
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }
  if (!enforceAppAccess(req, res, env)) return;

  try {
    const parsed = await readJsonBody(req);
    const targetUrl = typeof parsed.targetUrl === 'string' ? parsed.targetUrl : '';
    if (!targetUrl || !isSafeCloudEndpoint(targetUrl)) {
      sendJson(res, 400, { error: 'URL endpoint cloud AI tidak valid atau bukan HTTPS publik.' });
      return;
    }

    const forwardMethod = (typeof parsed.method === 'string' ? parsed.method : 'POST').toUpperCase();
    const forwardHeaders: Record<string, string> = {};
    if (parsed.headers && typeof parsed.headers === 'object') {
      for (const [key, val] of Object.entries(parsed.headers as Record<string, unknown>)) {
        if (STRIPPED_FORWARD_HEADERS.has(key.toLowerCase())) continue;
        if (typeof val === 'string') forwardHeaders[key] = val;
      }
    }

    if (parsed.serverKeyProvider !== undefined) {
      if (!isAiProviderId(parsed.serverKeyProvider)) {
        sendJson(res, 400, { error: 'Provider AI tidak dikenal.' });
        return;
      }
      const serverKey = resolveServerAiKey(parsed.serverKeyProvider, env);
      if (!serverKey) {
        sendJson(res, 400, {
          error: `API Key server untuk provider "${parsed.serverKeyProvider}" belum diatur di Environment Variables.`,
        });
        return;
      }
      const targetHost = new URL(targetUrl).hostname.toLowerCase();
      if (!serverKey.hosts.includes(targetHost)) {
        sendJson(res, 400, {
          error: 'Key server hanya boleh dikirim ke endpoint resmi provider terkait.',
        });
        return;
      }
      for (const key of Object.keys(forwardHeaders)) {
        const lower = key.toLowerCase();
        if (lower === 'authorization' || lower === 'x-goog-api-key') delete forwardHeaders[key];
      }
      forwardHeaders[serverKey.authHeader] =
        serverKey.authHeader === 'Authorization' ? `Bearer ${serverKey.key}` : serverKey.key;
    }

    const upstream = await fetch(targetUrl, {
      method: forwardMethod,
      headers: forwardHeaders,
      body:
        forwardMethod === 'GET' || forwardMethod === 'HEAD' || parsed.body === undefined
          ? undefined
          : typeof parsed.body === 'string'
            ? parsed.body
            : JSON.stringify(parsed.body),
    });

    res.statusCode = upstream.status;
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');

    if (!upstream.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstream.body as never);
    req.on('close', () => nodeStream.destroy());
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    sendJson(res, 502, {
      error: err instanceof Error ? err.message : 'Gagal menghubungi server AI cloud.',
    });
  }
}
