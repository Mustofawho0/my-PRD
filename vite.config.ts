import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { GoogleGenAI } from '@google/genai';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { handleCloudDbRequest } from './api/cloud-db';

const ALLOWED_CLOUD_HOSTS = new Set([
  'openrouter.ai',
  'api.groq.com',
  'generativelanguage.googleapis.com',
  'router.huggingface.co',
  'api-inference.huggingface.co',
  'dashscope-intl.aliyuncs.com',
  'dashscope.aliyuncs.com',
  'models.inference.ai.azure.com',
  'api.deepseek.com',
  'api.siliconflow.cn',
  'api.siliconflow.com',
  'api.together.xyz',
  'api.mistral.ai',
  'api.cerebras.ai',
]);

function isSafeCloudEndpoint(rawUrl: string): boolean {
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
      host.endsWith('.internal')
    ) {
      return false;
    }
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
      return false;
    }
    return ALLOWED_CLOUD_HOSTS.has(host) || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host);
  } catch {
    return false;
  }
}

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const MAX_BODY = 2 * 1024 * 1024;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('Payload terlalu besar (maksimal 2MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

function cloudAiProxyPlugin(
  serverGeminiKey: string,
  loadedEnv: Record<string, string>,
): Plugin {
  const attachMiddleware = (middlewares: {
    use: (route: string, fn: (req: IncomingMessage, res: ServerResponse) => void) => void;
  }) => {
    // 0. Endpoint Database Cloud Online (identik dengan Vercel Serverless Function api/cloud-db.ts)
    middlewares.use('/api/cloud-db', (req, res) => {
      void handleCloudDbRequest(req, res, { ...process.env, ...loadedEnv });
    });

    // 1. Endpoint status konfigurasi GEMINI_API_KEY di .env (tanpa mengekspos nilai key ke browser)
    middlewares.use('/api/gemini-status', (req, res) => {
      if (req.method !== 'GET') {
        res.statusCode = 405;
        res.end();
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          configuredOnServer: Boolean(serverGeminiKey),
        })
      );
    });

    // 1b. Endpoint sinkronisasi daftar model Gemini melalui @google/genai
    middlewares.use('/api/gemini-models', async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end();
        return;
      }
      try {
        const raw = await readRequestBody(req);
        const parsed = (raw ? JSON.parse(raw) : {}) as { apiKey?: string };
        const effectiveKey = parsed.apiKey?.trim() || serverGeminiKey;
        if (!effectiveKey) {
          res.statusCode = 401;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { message: 'GEMINI_API_KEY belum tersedia.' } }));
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
          if (item.name) {
            const rawItem = item as {
              description?: string;
              supportedActions?: string[];
            };
            models.push({
              name: item.name,
              displayName: item.displayName,
              description: rawItem.description,
              supportedActions: rawItem.supportedActions,
            });
          }
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ models }));
      } catch (err) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            error: {
              message: err instanceof Error ? err.message : 'Gagal memuat model Gemini.',
            },
          })
        );
      }
    });

    // 2. Endpoint resmi SDK @google/genai (streaming SSE + fallback otomatis jika 503 high demand)
    middlewares.use('/api/gemini-genai', async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Method not allowed. Use POST.' }));
        return;
      }

      try {
        const raw = await readRequestBody(req);
        const parsed = JSON.parse(raw) as {
          model?: string;
          systemPrompt?: string;
          userPrompt?: string;
          temperature?: number;
          apiKey?: string;
        };

        const effectiveKey = parsed.apiKey?.trim() || serverGeminiKey;
        if (!effectiveKey) {
          res.statusCode = 401;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: {
                message:
                  'GEMINI_API_KEY belum tersedia di .env maupun di Pengaturan AI browser.',
              },
            })
          );
          return;
        }

        let requestedModel = parsed.model?.trim() || '';
        const ai = new GoogleGenAI({
          apiKey: effectiveKey,
          apiVersion: 'v1beta',
        });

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
          contents: parsed.userPrompt || '',
          config: {
            systemInstruction: parsed.systemPrompt || undefined,
            temperature:
              typeof parsed.temperature === 'number' ? parsed.temperature : 0.4,
          },
        })) as AsyncGenerator<unknown>;
        const usedModel = requestedModel;

        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');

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
            res.write(
              `data: ${JSON.stringify({ text: chunk.text, modelUsed: usedModel })}\n\n`
            );
          }
        }

        if (!res.writableEnded) {
          res.write('data: [DONE]\n\n');
          res.end();
        }
      } catch (err) {
        const status =
          err &&
          typeof err === 'object' &&
          'status' in err &&
          typeof (err as { status?: unknown }).status === 'number'
            ? ((err as { status: number }).status)
            : 502;
        const message =
          err instanceof Error ? err.message : 'Gagal memproses permintaan @google/genai.';

        if (!res.headersSent) {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { message } }));
        } else if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
          res.end();
        }
      }
    });

    // 3. Generic Cloud AI Proxy untuk OpenRouter, Groq, Hugging Face, dan Custom Cloud
    middlewares.use('/api/ai-proxy', async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Method not allowed. Use POST.' }));
        return;
      }

      try {
        const raw = await readRequestBody(req);
        const parsed = JSON.parse(raw) as {
          targetUrl?: string;
          method?: string;
          headers?: Record<string, string>;
          body?: unknown;
        };

        if (!parsed.targetUrl || !isSafeCloudEndpoint(parsed.targetUrl)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: 'URL endpoint cloud AI tidak valid atau bukan HTTPS publik.',
            })
          );
          return;
        }

        const forwardMethod = (parsed.method || 'POST').toUpperCase();
        const forwardHeaders: Record<string, string> = {};
        if (parsed.headers && typeof parsed.headers === 'object') {
          for (const [key, val] of Object.entries(parsed.headers)) {
            const lower = key.toLowerCase();
            if (lower === 'host' || lower === 'content-length' || lower === 'connection') continue;
            if (typeof val === 'string') {
              forwardHeaders[key] = val;
            }
          }
        }

        const upstream = await fetch(parsed.targetUrl, {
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
        if (contentType) {
          res.setHeader('Content-Type', contentType);
        }
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');

        if (!upstream.body) {
          res.end();
          return;
        }

        const nodeStream = Readable.fromWeb(upstream.body as never);
        req.on('close', () => {
          nodeStream.destroy();
        });
        nodeStream.on('error', () => {
          if (!res.writableEnded) res.end();
        });
        nodeStream.pipe(res);
      } catch (err) {
        if (!res.headersSent) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
        }
        const message = err instanceof Error ? err.message : 'Gagal menghubungi server AI cloud.';
        if (!res.writableEnded) {
          res.end(JSON.stringify({ error: message }));
        }
      }
    });
  };

  return {
    name: 'prd-studio-cloud-ai-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const serverGeminiKey = (env.GOOGLE_API_KEY || env.GEMINI_API_KEY || '').trim();

  return {
    plugins: [react(), tailwindcss(), cloudAiProxyPlugin(serverGeminiKey, env)],
    server: {
      port: 5173,
      open: false,
    },
  };
});
