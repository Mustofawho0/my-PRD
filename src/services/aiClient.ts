import {
  AI_PROVIDERS,
  detectModelFamily,
  mergeModelLists,
} from '../config/aiProviders';
import type {
  AiCandidate,
  AiModelOption,
  AiProviderId,
  AiSettings,
  ServerAiKeys,
  StreamCallbacks,
} from '../types/prd';
import { parseReasoningStream } from '../utils/reasoningParser';
import { withoutPmpromptPractices } from './prdPrompts';
import {
  compressPromptPairForBudget,
  estimateTokenCount,
} from '../utils/llmlinguaCompressor';
import {
  compareByRateLimit,
  estimateRateLimits,
  type RateLimitProfile,
} from '../config/rateLimits';
import { isAppAccessRejected, withAppAccessHeaders } from './appAccess';

/**
 * Which providers have a server-side key. `true`/`false` is the legacy form meaning
 * "Gemini key on server"; an object lists every provider configured on the server.
 */
export type ServerKeyAvailability = boolean | ServerAiKeys;

export function hasServerKey(
  providerId: AiProviderId,
  availability: ServerKeyAvailability | undefined,
): boolean {
  if (typeof availability === 'boolean') {
    return providerId === 'gemini' && availability;
  }
  return Boolean(availability?.[providerId]);
}

const AUTO_PROVIDER_ORDER: AiProviderId[] = [
  'gemini',
  'groq',
  'openrouter',
  'huggingface',
  'custom',
];

const MAX_AUTO_FAILOVER_CANDIDATES = 6;
const MAX_GROQ_SUGGESTION_CANDIDATES = 2;
const SUGGESTION_MAX_OUTPUT_TOKENS = 1400;

export type AiTaskProfile = 'document' | 'suggestion';

function rankGroqQwenSuggestionModel(modelId: string): number {
  const lower = modelId.toLowerCase();
  if (/qwen3\.8/.test(lower)) return 0;
  if (/qwen3/.test(lower)) return 1;
  if (detectModelFamily(lower) === 'qwen') return 2;
  return 99;
}

function resolveGroqQwenSuggestionCandidates(
  settings: AiSettings,
  serverGeminiReady: ServerKeyAvailability,
  cachedModels: Partial<Record<AiProviderId, AiModelOption[]>>,
): AiCandidate[] {
  if (!isProviderConfigured('groq', settings, serverGeminiReady)) {
    return [];
  }

  const groqPool = mergeModelLists(
    AI_PROVIDERS.groq.defaultModels,
    cachedModels.groq ?? [],
  );
  const candidateIds = new Set<string>();
  for (const model of groqPool) {
    if (detectModelFamily(model.id) === 'qwen') {
      candidateIds.add(model.id.trim());
    }
  }
  const manualGroqModel = settings.selectedModels.groq?.trim();
  if (manualGroqModel && detectModelFamily(manualGroqModel) === 'qwen') {
    candidateIds.add(manualGroqModel);
  }

  return Array.from(candidateIds)
    .sort((a, b) => {
      const rankDiff =
        rankGroqQwenSuggestionModel(a) - rankGroqQwenSuggestionModel(b);
      if (rankDiff !== 0) return rankDiff;
      return b.localeCompare(a);
    })
    .slice(0, MAX_GROQ_SUGGESTION_CANDIDATES)
    .map((modelId) => ({ providerId: 'groq' as const, modelId }));
}

export function isProviderConfigured(
  providerId: AiProviderId,
  settings: AiSettings,
  serverGeminiReady: ServerKeyAvailability,
): boolean {
  if (hasServerKey(providerId, serverGeminiReady)) {
    return true;
  }
  return Boolean(settings.apiKeys[providerId]?.trim());
}

export function hasAnyConfiguredProvider(
  settings: AiSettings,
  serverGeminiReady: ServerKeyAvailability,
): boolean {
  if (!settings.autoRoute) {
    return isProviderConfigured(
      settings.activeProvider,
      settings,
      serverGeminiReady,
    );
  }
  return AUTO_PROVIDER_ORDER.some((prov) =>
    isProviderConfigured(prov, settings, serverGeminiReady),
  );
}

/**
 * Builds an ordered priority queue of available AI (provider + model) candidates
 * from live fetched provider catalogs (without relying on hardcoded model arrays).
 */
export function buildAvailableAiCandidates(
  settings: AiSettings,
  options?: {
    serverGeminiReady?: ServerKeyAvailability;
    cachedModels?: Partial<Record<AiProviderId, AiModelOption[]>>;
    taskProfile?: AiTaskProfile;
  },
): AiCandidate[] {
  const serverGeminiReady = options?.serverGeminiReady ?? false;
  const cachedModels = options?.cachedModels ?? {};
  const taskProfile = options?.taskProfile ?? 'document';

  const withSuggestionFastLane = (baseCandidates: AiCandidate[]): AiCandidate[] => {
    if (taskProfile !== 'suggestion') {
      return baseCandidates;
    }
    const groqQwenCandidates = resolveGroqQwenSuggestionCandidates(
      settings,
      serverGeminiReady,
      cachedModels,
    );
    if (groqQwenCandidates.length === 0) {
      return baseCandidates;
    }
    const merged: AiCandidate[] = [];
    const seenKeys = new Set<string>();
    for (const item of [...groqQwenCandidates, ...baseCandidates]) {
      const key = `${item.providerId}::${item.modelId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      merged.push(item);
    }
    return merged.slice(0, MAX_AUTO_FAILOVER_CANDIDATES);
  };

  // Manual pinned mode
  if (!settings.autoRoute) {
    if (
      !isProviderConfigured(
        settings.activeProvider,
        settings,
        serverGeminiReady,
      )
    ) {
      return withSuggestionFastLane([]);
    }
    const livePool = mergeModelLists(
      AI_PROVIDERS[settings.activeProvider].defaultModels,
      cachedModels[settings.activeProvider] ?? [],
    );
    const pinnedModel =
      settings.selectedModels[settings.activeProvider]?.trim();
    const resolvedManual = pinnedModel || livePool[0]?.id || '';
    return withSuggestionFastLane(
      resolvedManual
        ? [{ providerId: settings.activeProvider, modelId: resolvedManual }]
        : [],
    );
  }

  // Auto-route mode: pool every live model of every configured provider, then
  // rank by estimated free-tier capacity (TPM first, then RPM) so long PRD
  // generations are less likely to be rate-limited or cut off mid-document.
  const configuredProviders = AUTO_PROVIDER_ORDER.filter((prov) =>
    isProviderConfigured(prov, settings, serverGeminiReady),
  );

  const pooled: AiCandidate[] = [];
  const seen = new Set<string>();
  const addToPool = (providerId: AiProviderId, modelId: string | undefined) => {
    const clean = modelId?.trim();
    if (!clean) return;
    const key = `${providerId}::${clean}`;
    if (seen.has(key)) return;
    seen.add(key);
    pooled.push({ providerId, modelId: clean });
  };

  for (const provId of configuredProviders) {
    const pool = mergeModelLists(
      AI_PROVIDERS[provId].defaultModels,
      cachedModels[provId] ?? [],
    );
    if (pool.length > 0) {
      for (const model of pool) addToPool(provId, model.id);
    } else {
      // No live catalog yet: fall back to the stored model ID, if any.
      addToPool(provId, settings.selectedModels[provId]);
    }
  }

  // Array.prototype.sort is stable, so ties keep provider order + catalog order.
  const ranked = [...pooled].sort((a, b) =>
    compareByRateLimit(
      estimateRateLimits(a.providerId, a.modelId),
      estimateRateLimits(b.providerId, b.modelId),
    ),
  );

  // A candidate that already passed the auto connection test goes first.
  const verified = settings.autoVerified;
  if (verified) {
    const idx = ranked.findIndex(
      (c) =>
        c.providerId === verified.providerId && c.modelId === verified.modelId,
    );
    if (idx > 0) {
      ranked.unshift(...ranked.splice(idx, 1));
    }
  }

  return withSuggestionFastLane(ranked.slice(0, MAX_AUTO_FAILOVER_CANDIDATES));
}

interface CloudFetchOptions {
  targetUrl: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: unknown;
  useLocalProxy: boolean;
  signal?: AbortSignal;
  /** Ask the server proxy to inject its own key for this provider (key never reaches the browser). */
  serverKeyProvider?: AiProviderId;
}

async function cloudFetch({
  targetUrl,
  method = 'POST',
  headers = {},
  body,
  useLocalProxy,
  signal,
  serverKeyProvider,
}: CloudFetchOptions): Promise<Response> {
  if (useLocalProxy || serverKeyProvider) {
    try {
      const proxyRes = await fetch('/api/ai-proxy', {
        method: 'POST',
        headers: withAppAccessHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          targetUrl,
          method,
          headers,
          body,
          serverKeyProvider,
        }),
        signal,
      });

      // A server key can only be used through the proxy, so surface its response as-is.
      if (serverKeyProvider) return proxyRes;
      if (proxyRes.status !== 404 && !isAppAccessRejected(proxyRes)) {
        return proxyRes;
      }
    } catch (err) {
      if (signal?.aborted || serverKeyProvider) throw err;
    }
  }

  return fetch(targetUrl, {
    method,
    headers,
    body:
      method === 'GET' || body === undefined
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
    signal,
  });
}

async function extractReadableError(
  response: Response,
  providerId: AiProviderId,
  modelId: string,
): Promise<string> {
  let rawText = '';
  try {
    rawText = await response.text();
  } catch {
    rawText = '';
  }

  let detail = '';
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText) as {
        error?: { message?: string; metadata?: { raw?: string } } | string;
        message?: string;
      };
      if (typeof parsed.error === 'string') {
        detail = parsed.error;
      } else if (parsed.error?.message) {
        detail = parsed.error.message;
        if (parsed.error.metadata?.raw) {
          detail += ` (${parsed.error.metadata.raw.slice(0, 160)})`;
        }
      } else if (parsed.message) {
        detail = parsed.message;
      }
    } catch {
      detail = rawText.slice(0, 240);
    }
  }

  const providerName = AI_PROVIDERS[providerId].shortName;
  const status = response.status;

  if (status === 401 || status === 403) {
    return `Autentikasi gagal (${status}) pada ${providerName}. Pastikan API Key valid dan aktif.${detail ? ` Detail: ${detail}` : ''}`;
  }
  if (status === 429) {
    return `Batas kuota gratis / rate-limit tercapai (429) pada model "${modelId}" di ${providerName}.${detail ? ` Detail: ${detail}` : ''}`;
  }
  if (status === 404) {
    return `Model "${modelId}" tidak ditemukan (404) di ${providerName}.${detail ? ` Detail: ${detail}` : ''}`;
  }

  return `Permintaan ke ${providerName} (${modelId}) gagal (HTTP ${status}).${detail ? ` Detail: ${detail}` : ''}`;
}

async function consumeSseStream(
  response: Response,
  onDataPayload: (jsonStr: string) => void,
): Promise<void> {
  if (!response.body) {
    throw new Error('Respons streaming kosong dari server AI cloud.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;

        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        onDataPayload(payload);
      }
    }

    const trailing = buffer.trim();
    if (trailing.startsWith('data:')) {
      const payload = trailing.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        onDataPayload(payload);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function executeSingleCandidateStream(params: {
  candidate: AiCandidate;
  settings: AiSettings;
  systemPrompt: string;
  userPrompt: string;
  callbacks: StreamCallbacks;
  serverKeys: ServerKeyAvailability;
  taskProfile?: AiTaskProfile;
}): Promise<{
  cleanContent: string;
  reasoningContent: string;
  providerId: AiProviderId;
  providerName: string;
  modelId: string;
}> {
  const {
    candidate,
    settings,
    systemPrompt,
    userPrompt,
    callbacks,
    serverKeys,
    taskProfile = 'document',
  } = params;
  const providerId = candidate.providerId;
  const providerConfig = AI_PROVIDERS[providerId];
  const apiKey = settings.apiKeys[providerId]?.trim();
  let effectiveModelId = candidate.modelId;

  // LLMLingua Coarse-to-Fine Budget Controller: adapt input prompt size to
  // the candidate model's free-tier TPM ceiling so low-TPM fallbacks (e.g. Groq 6k-12k TPM,
  // GitHub Models 8k TPM) reserve enough token budget for full PRD output.
  const candidateLimits = estimateRateLimits(providerId, effectiveModelId);
  const safeMaxInputTokens =
    taskProfile === 'suggestion'
      ? Math.min(2600, Math.max(1200, Math.floor(candidateLimits.tpm * 0.4)))
      : Math.max(1600, Math.floor(candidateLimits.tpm * 0.52));
  const fitsBudget =
    estimateTokenCount(systemPrompt) + estimateTokenCount(userPrompt) <=
    safeMaxInputTokens;
  const budgeted = compressPromptPairForBudget({
    systemPrompt: fitsBudget ? systemPrompt : withoutPmpromptPractices(systemPrompt),
    userPrompt,
    maxInputTokens: safeMaxInputTokens,
  });
  const effectiveSystemPrompt = budgeted.systemPrompt;
  const effectiveUserPrompt = budgeted.userPrompt;

  let accumulatedText = '';
  let accumulatedReasoning = '';

  const emitProgress = () => {
    const parsed = parseReasoningStream(accumulatedText, accumulatedReasoning);
    callbacks.onUpdate(parsed);
  };

  if (providerId === 'gemini') {
    let handledBySdkBackend = false;
    try {
      const sdkRes = await fetch('/api/gemini-genai', {
        method: 'POST',
        headers: withAppAccessHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          model: effectiveModelId,
          systemPrompt: effectiveSystemPrompt,
          userPrompt: effectiveUserPrompt,
          temperature: settings.temperature,
          apiKey: apiKey || undefined,
        }),
        signal: callbacks.signal,
      });

      if (sdkRes.status !== 404 && !isAppAccessRejected(sdkRes)) {
        handledBySdkBackend = true;
        if (!sdkRes.ok) {
          throw new Error(
            await extractReadableError(sdkRes, providerId, effectiveModelId),
          );
        }

        await consumeSseStream(sdkRes, (jsonStr) => {
          const frame = JSON.parse(jsonStr) as {
            text?: string;
            thought?: string;
            modelUsed?: string;
            error?: string;
          };
          if (frame.error) {
            throw new Error(frame.error);
          }
          if (frame.modelUsed) {
            effectiveModelId = frame.modelUsed;
          }
          if (frame.thought) {
            accumulatedReasoning += frame.thought;
          }
          if (frame.text) {
            accumulatedText += frame.text;
          }
          emitProgress();
        });
      }
    } catch (err) {
      if (callbacks.signal?.aborted) throw err;
      if (handledBySdkBackend) throw err;
    }

    if (!handledBySdkBackend) {
      if (!apiKey) {
        throw new Error(`API Key untuk ${providerConfig.name} belum diisi.`);
      }

      const baseUrl = providerConfig.defaultBaseUrl.replace(/\/+$/, '');
      const targetUrl = `${baseUrl}/models/${encodeURIComponent(effectiveModelId)}:streamGenerateContent?alt=sse`;

      const response = await cloudFetch({
        targetUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: {
          systemInstruction: { parts: [{ text: effectiveSystemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: effectiveUserPrompt }] }],
          generationConfig: { temperature: settings.temperature },
        },
        useLocalProxy: settings.useLocalProxy,
        signal: callbacks.signal,
      });

      if (!response.ok) {
        throw new Error(
          await extractReadableError(response, providerId, effectiveModelId),
        );
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await response.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          }>;
        };
        for (const part of data.candidates?.[0]?.content?.parts ?? []) {
          if (!part.text) continue;
          if (part.thought) accumulatedReasoning += part.text;
          else accumulatedText += part.text;
        }
        emitProgress();
      } else {
        await consumeSseStream(response, (jsonStr) => {
          try {
            const chunk = JSON.parse(jsonStr) as {
              candidates?: Array<{
                content?: {
                  parts?: Array<{ text?: string; thought?: boolean }>;
                };
              }>;
            };
            for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
              if (!part.text) continue;
              if (part.thought) accumulatedReasoning += part.text;
              else accumulatedText += part.text;
            }
            emitProgress();
          } catch {
            // Ignore partial frame
          }
        });
      }
    }
  } else {
    const useServerKey = !apiKey && hasServerKey(providerId, serverKeys);
    if (!apiKey && !useServerKey) {
      throw new Error(`API Key untuk ${providerConfig.name} belum diisi.`);
    }

    const rawBase =
      providerId === 'custom'
        ? settings.customBaseUrl.trim() || providerConfig.defaultBaseUrl
        : providerConfig.defaultBaseUrl;
    const baseUrl = rawBase.replace(/\/+$/, '');
    const targetUrl = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    if (providerId === 'openrouter') {
      headers['HTTP-Referer'] =
        typeof window !== 'undefined'
          ? window.location.origin
          : 'http://localhost:5173';
      headers['X-Title'] = 'PRD Studio AI';
    }

    const requestBody: Record<string, unknown> = {
      model: effectiveModelId,
      stream: true,
      temperature: settings.temperature,
      messages: [
        { role: 'system', content: effectiveSystemPrompt },
        { role: 'user', content: effectiveUserPrompt },
      ],
    };
    const shouldDisableGroqReasoning =
      taskProfile === 'suggestion' &&
      providerId === 'groq' &&
      /qwen3/i.test(effectiveModelId);
    if (taskProfile === 'suggestion') {
      requestBody.max_tokens = SUGGESTION_MAX_OUTPUT_TOKENS;
    }
    if (shouldDisableGroqReasoning) {
      requestBody.reasoning_effort = 'none';
    }

    let response = await cloudFetch({
      targetUrl,
      method: 'POST',
      headers,
      body: requestBody,
      useLocalProxy: settings.useLocalProxy,
      signal: callbacks.signal,
      serverKeyProvider: useServerKey ? providerId : undefined,
    });

    if (!response.ok && response.status === 400 && shouldDisableGroqReasoning) {
      const retryBody = { ...requestBody };
      delete retryBody.reasoning_effort;
      response = await cloudFetch({
        targetUrl,
        method: 'POST',
        headers,
        body: retryBody,
        useLocalProxy: settings.useLocalProxy,
        signal: callbacks.signal,
        serverKeyProvider: useServerKey ? providerId : undefined,
      });
    }

    if (!response.ok) {
      throw new Error(
        await extractReadableError(response, providerId, effectiveModelId),
      );
    }

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await response.json()) as {
        choices?: Array<{
          message?: {
            content?: string;
            reasoning_content?: string;
            reasoning?: string;
          };
        }>;
      };
      const msg = data.choices?.[0]?.message;
      if (msg?.reasoning_content || msg?.reasoning) {
        accumulatedReasoning += msg.reasoning_content || msg.reasoning || '';
      }
      if (msg?.content) {
        accumulatedText += msg.content;
      }
      emitProgress();
    } else {
      await consumeSseStream(response, (jsonStr) => {
        try {
          const chunk = JSON.parse(jsonStr) as {
            error?: { message?: string };
            choices?: Array<{
              delta?: {
                content?: string | null;
                reasoning_content?: string | null;
                reasoning?: string | null;
              };
            }>;
          };
          if (chunk.error?.message) {
            throw new Error(chunk.error.message);
          }
          const delta = chunk.choices?.[0]?.delta;
          if (!delta) return;

          const deltaReasoning = delta.reasoning_content ?? delta.reasoning;
          if (deltaReasoning) accumulatedReasoning += deltaReasoning;
          if (delta.content) accumulatedText += delta.content;
          emitProgress();
        } catch (err) {
          if (err instanceof Error && !err.message.includes('JSON')) {
            throw err;
          }
        }
      });
    }
  }

  const finalParsed = parseReasoningStream(
    accumulatedText,
    accumulatedReasoning,
  );
  if (!finalParsed.cleanContent.trim()) {
    throw new Error(
      `Model "${effectiveModelId}" di ${providerConfig.shortName} tidak mengembalikan konten.`,
    );
  }

  return {
    cleanContent: finalParsed.cleanContent,
    reasoningContent: finalParsed.reasoningContent,
    providerId,
    providerName: providerConfig.shortName,
    modelId: effectiveModelId,
  };
}

export interface GenerateAiStreamParams {
  settings: AiSettings;
  systemPrompt: string;
  userPrompt: string;
  callbacks: StreamCallbacks;
  serverGeminiReady?: ServerKeyAvailability;
  cachedModels?: Partial<Record<AiProviderId, AiModelOption[]>>;
  onModelsDiscovered?: (
    providerId: AiProviderId,
    models: AiModelOption[],
  ) => void;
  /** `'suggestion'` prioritizes fast Groq Qwen (e.g. Qwen 3.8) with reasoning disabled even in manual mode, with automatic fallback. */
  taskProfile?: AiTaskProfile;
}

export async function generateAiCompletionStream({
  settings,
  systemPrompt,
  userPrompt,
  callbacks,
  serverGeminiReady = false as ServerKeyAvailability,
  cachedModels = {},
  onModelsDiscovered,
  taskProfile = 'document',
}: GenerateAiStreamParams): Promise<{
  cleanContent: string;
  reasoningContent: string;
  providerId: AiProviderId;
  providerName: string;
  modelId: string;
}> {
  const hasSuggestionGroq =
    taskProfile === 'suggestion' &&
    isProviderConfigured('groq', settings, serverGeminiReady);

  if (!hasSuggestionGroq && !hasAnyConfiguredProvider(settings, serverGeminiReady)) {
    throw new Error(
      'Belum ada AI yang tersedia. Tambahkan minimal 1 API Key gratis (mis. Gemini di .env, OpenRouter, atau Groq) melalui menu Pengaturan AI.',
    );
  }

  const workingCache: Partial<Record<AiProviderId, AiModelOption[]>> = {
    ...cachedModels,
  };

  const providersToEnsure: AiProviderId[] = settings.autoRoute
    ? AUTO_PROVIDER_ORDER.filter((prov) =>
        isProviderConfigured(prov, settings, serverGeminiReady),
      )
    : isProviderConfigured(settings.activeProvider, settings, serverGeminiReady)
      ? [settings.activeProvider]
      : [];

  if (hasSuggestionGroq && !providersToEnsure.includes('groq')) {
    providersToEnsure.unshift('groq');
  }

  const missingProviders = providersToEnsure.filter(
    (prov) => (workingCache[prov]?.length ?? 0) === 0,
  );

  if (missingProviders.length > 0) {
    callbacks.onStatus?.(
      'Sedang memeriksa ketersediaan model AI yang aktif dan menyiapkan kerangka dokumen...',
    );
    await Promise.all(
      missingProviders.map(async (prov) => {
        try {
          const liveModels = await fetchLiveFreeModels(prov, settings, {
            serverGeminiReady,
            signal: callbacks.signal,
          });
          if (liveModels.length > 0) {
            workingCache[prov] = liveModels;
            onModelsDiscovered?.(prov, liveModels);
          }
        } catch {
          // Individual provider discovery errors are tolerated if another configured provider or manual model ID succeeds
        }
      }),
    );
  }

  const candidates = buildAvailableAiCandidates(settings, {
    serverGeminiReady,
    cachedModels: workingCache,
    taskProfile,
  });

  if (candidates.length === 0) {
    throw new Error(
      'Tidak ditemukan model AI yang aktif dari provider yang terkonfigurasi. Silakan buka Pengaturan AI untuk memuat ulang daftar model atau periksa API Key Anda.',
    );
  }

  const errors: string[] = [];
  const allowFailover = settings.autoRoute || taskProfile === 'suggestion';

  for (let idx = 0; idx < candidates.length; idx++) {
    const candidate = candidates[idx];
    const providerLabel = AI_PROVIDERS[candidate.providerId].shortName;

    if (idx === 0) {
      callbacks.onStatus?.(
        'Sedang mempelajari kebutuhan produk dan menyiapkan kerangka dokumen...',
      );
    } else {
      callbacks.onStatus?.(
        'Menyesuaikan jalur layanan terbaik agar penyusunan dokumen tetap berjalan lancar...',
      );
    }

    try {
      return await executeSingleCandidateStream({
        candidate,
        settings,
        systemPrompt,
        userPrompt,
        callbacks,
        serverKeys: serverGeminiReady,
        taskProfile,
      });
    } catch (err) {
      if (callbacks.signal?.aborted) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${providerLabel} (${candidate.modelId}): ${msg}`);

      // If failover is disabled or last candidate, rethrow
      if (!allowFailover || idx === candidates.length - 1) {
        if (errors.length === 1) {
          throw new Error(msg);
        }
        throw new Error(
          `Semua kandidat AI yang tersedia sedang sibuk atau gagal dihubungi. Rincian terakhir: ${msg}`,
        );
      }
    }
  }

  throw new Error(
    'Tidak ada kandidat AI yang berhasil menyelesaikan permintaan.',
  );
}

function detectIsReasoningModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return (
    lower.includes('r1') ||
    lower.includes('qwq') ||
    lower.includes('thinking') ||
    lower.includes('qwen3') ||
    lower.includes('reasoner')
  );
}

function rankModelFamily(family: string): number {
  if (family === 'deepseek') return 0;
  if (family === 'qwen') return 1;
  if (family === 'gemini') return 2;
  if (family === 'llama') return 3;
  return 4;
}

function rankGeminiModelId(id: string): number {
  const lower = id.toLowerCase();
  const isExperimental = /exp|preview|001|8b/.test(lower);
  if (
    lower === 'gemini-flash-latest' ||
    /^gemini-\d+(\.\d+)?-flash$/.test(lower)
  ) {
    return 0;
  }
  if (
    lower === 'gemini-flash-lite-latest' ||
    /^gemini-\d+(\.\d+)?-flash-lite$/.test(lower)
  ) {
    return 1;
  }
  if (lower.includes('flash') && !isExperimental) {
    return 2;
  }
  if (lower.includes('pro') && !isExperimental) {
    return 3;
  }
  if (lower.startsWith('gemini-')) {
    return 4;
  }
  return 5;
}

const NON_TEXT_MODEL_REGEX =
  /(?:whisper|tts|guard|safeguard|playai|embed|embedding|rerank|bge-|flux|stable-diffusion|sdxl|dall-e|imagen|veo|kokoro|orpheus|moderation|aqa|robotics|computer-use)/i;

export async function fetchLiveFreeModels(
  providerId: AiProviderId,
  settings: AiSettings,
  options?: {
    serverGeminiReady?: ServerKeyAvailability;
    signal?: AbortSignal;
  },
): Promise<AiModelOption[]> {
  const apiKey = settings.apiKeys[providerId]?.trim();
  const serverKeys = options?.serverGeminiReady ?? false;
  const signal = options?.signal;
  const serverKeyProvider =
    !apiKey && hasServerKey(providerId, serverKeys) ? providerId : undefined;
  const bearerHeaders: Record<string, string> = apiKey
    ? { Authorization: `Bearer ${apiKey}` }
    : {};

  if (providerId === 'openrouter') {
    const res = await cloudFetch({
      targetUrl: 'https://openrouter.ai/api/v1/models',
      method: 'GET',
      headers: bearerHeaders,
      useLocalProxy: settings.useLocalProxy,
      signal,
      serverKeyProvider,
    });
    if (!res.ok) {
      throw new Error(
        `Gagal memuat katalog model OpenRouter (HTTP ${res.status}).`,
      );
    }
    const payload = (await res.json()) as {
      data?: Array<{
        id: string;
        name?: string;
        description?: string;
        pricing?: { prompt?: string; completion?: string };
        architecture?: { output_modalities?: string[] };
      }>;
    };

    const freeModels = (payload.data ?? []).filter((m) => {
      if (!m.id || NON_TEXT_MODEL_REGEX.test(m.id)) return false;
      if (
        Array.isArray(m.architecture?.output_modalities) &&
        m.architecture.output_modalities.length > 0 &&
        !m.architecture.output_modalities.includes('text')
      ) {
        return false;
      }
      const isFreeSuffix = m.id.endsWith(':free');
      const zeroPricing =
        m.pricing !== undefined &&
        Number(m.pricing.prompt ?? '1') === 0 &&
        Number(m.pricing.completion ?? '1') === 0;
      return isFreeSuffix || zeroPricing;
    });

    const badgeMap: Record<string, string> = {
      deepseek: 'DeepSeek Free',
      qwen: 'Qwen Free',
      gemini: 'Google Free',
      llama: 'Llama Free',
      other: 'Cloud Free',
    };

    return freeModels
      .map((m) => {
        const family = detectModelFamily(m.id);
        return {
          id: m.id,
          label: m.name ? `${m.name}` : m.id,
          family,
          badge: badgeMap[family],
          isReasoning: detectIsReasoningModel(m.id),
        };
      })
      .sort((a, b) => {
        const rankDiff = rankModelFamily(a.family) - rankModelFamily(b.family);
        return rankDiff !== 0 ? rankDiff : a.label.localeCompare(b.label);
      });
  }

  if (providerId === 'groq') {
    if (!apiKey && !serverKeyProvider) {
      throw new Error(
        'Masukkan API Key Groq terlebih dahulu untuk memuat daftar model yang tersedia.',
      );
    }
    const res = await cloudFetch({
      targetUrl: 'https://api.groq.com/openai/v1/models',
      method: 'GET',
      headers: bearerHeaders,
      useLocalProxy: settings.useLocalProxy,
      signal,
      serverKeyProvider,
    });
    if (!res.ok) {
      throw new Error(await extractReadableError(res, 'groq', 'models'));
    }
    const payload = (await res.json()) as {
      data?: Array<{ id: string; active?: boolean }>;
    };

    const textModels = (payload.data ?? []).filter(
      (m) =>
        Boolean(m.id) && m.active !== false && !NON_TEXT_MODEL_REGEX.test(m.id),
    );

    return textModels
      .map((m) => {
        const family = detectModelFamily(m.id);
        return {
          id: m.id,
          label: `${m.id} (Groq LPU)`,
          family,
          badge:
            family === 'qwen'
              ? 'Qwen Fast'
              : family === 'deepseek'
                ? 'DeepSeek Fast'
                : 'Groq Active',
          isReasoning: detectIsReasoningModel(m.id),
        };
      })
      .sort((a, b) => {
        const rank = (f: string) =>
          f === 'qwen' ? 0 : f === 'deepseek' ? 1 : f === 'llama' ? 2 : 3;
        const diff = rank(a.family) - rank(b.family);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
  }

  if (providerId === 'gemini') {
    const filterAndSortGeminiModels = (
      rawList: Array<{
        name: string;
        displayName?: string;
        supportedActions?: string[];
        supportedGenerationMethods?: string[];
      }>,
      badgeLabel: string,
    ): AiModelOption[] => {
      return rawList
        .filter((m) => {
          const id = m.name.replace(/^models\//, '');
          if (!id.startsWith('gemini-') && !id.startsWith('gemma-'))
            return false;
          if (NON_TEXT_MODEL_REGEX.test(id) || /image|audio/i.test(id))
            return false;
          if (
            Array.isArray(m.supportedActions) &&
            m.supportedActions.length > 0 &&
            !m.supportedActions.includes('generateContent')
          ) {
            return false;
          }
          if (
            Array.isArray(m.supportedGenerationMethods) &&
            m.supportedGenerationMethods.length > 0 &&
            !m.supportedGenerationMethods.includes('generateContent')
          ) {
            return false;
          }
          return true;
        })
        .map((m) => {
          const id = m.name.replace(/^models\//, '');
          return {
            id,
            label: m.displayName ? `${m.displayName} (${id})` : id,
            family: 'gemini' as const,
            badge: badgeLabel,
            isReasoning: detectIsReasoningModel(id),
          };
        })
        .sort((a, b) => {
          const rankDiff = rankGeminiModelId(a.id) - rankGeminiModelId(b.id);
          return rankDiff !== 0 ? rankDiff : b.id.localeCompare(a.id);
        });
    };

    if (apiKey || hasServerKey('gemini', serverKeys)) {
      try {
        const sdkRes = await fetch('/api/gemini-models', {
          method: 'POST',
          headers: withAppAccessHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ apiKey: apiKey || undefined }),
          signal,
        });
        if (sdkRes.status !== 404 && !isAppAccessRejected(sdkRes)) {
          if (!sdkRes.ok) {
            throw new Error(
              await extractReadableError(sdkRes, 'gemini', 'models'),
            );
          }
          const payload = (await sdkRes.json()) as {
            models?: Array<{
              name: string;
              displayName?: string;
              supportedActions?: string[];
            }>;
          };
          return filterAndSortGeminiModels(payload.models ?? [], 'Gemini Live');
        }
      } catch (err) {
        if (signal?.aborted) throw err;
        if (!apiKey) throw err;
      }
    }

    if (!apiKey) {
      throw new Error(
        'Masukkan API Key Gemini (atau atur GEMINI_API_KEY di .env) untuk memuat daftar model yang tersedia.',
      );
    }
    const res = await cloudFetch({
      targetUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
      useLocalProxy: settings.useLocalProxy,
      signal,
    });
    if (!res.ok) {
      throw new Error(await extractReadableError(res, 'gemini', 'models'));
    }
    const payload = (await res.json()) as {
      models?: Array<{
        name: string;
        displayName?: string;
        supportedGenerationMethods?: string[];
      }>;
    };

    return filterAndSortGeminiModels(payload.models ?? [], 'Google Cloud');
  }

  if (providerId === 'huggingface') {
    const res = await cloudFetch({
      targetUrl: 'https://router.huggingface.co/v1/models',
      method: 'GET',
      headers: bearerHeaders,
      useLocalProxy: settings.useLocalProxy,
      signal,
      serverKeyProvider,
    });
    if (!res.ok) {
      throw new Error(await extractReadableError(res, 'huggingface', 'models'));
    }
    const payload = (await res.json()) as
      | {
          data?: Array<{
            id: string;
            architecture?: { output_modalities?: string[] };
          }>;
        }
      | Array<{ id?: string; name?: string }>;

    const rawItems = Array.isArray(payload) ? payload : (payload.data ?? []);
    return rawItems
      .filter((item) => {
        const id =
          ('id' in item && item.id) || ('name' in item && item.name) || '';
        if (!id || NON_TEXT_MODEL_REGEX.test(id)) return false;
        if (
          'architecture' in item &&
          Array.isArray(item.architecture?.output_modalities) &&
          item.architecture.output_modalities.length > 0 &&
          !item.architecture.output_modalities.includes('text')
        ) {
          return false;
        }
        return true;
      })
      .map((item) => {
        const id = (
          ('id' in item && item.id) ||
          ('name' in item && item.name) ||
          ''
        ).trim();
        const family = detectModelFamily(id);
        return {
          id,
          label: `${id} (HF Router)`,
          family,
          badge:
            family === 'deepseek'
              ? 'DeepSeek HF'
              : family === 'qwen'
                ? 'Qwen HF'
                : 'HF Live',
          isReasoning: detectIsReasoningModel(id),
        };
      })
      .sort((a, b) => {
        const rankDiff = rankModelFamily(a.family) - rankModelFamily(b.family);
        return rankDiff !== 0 ? rankDiff : a.label.localeCompare(b.label);
      });
  }

  // Custom OpenAI-compatible Cloud (GitHub Models, Alibaba DashScope, SiliconFlow, etc.)
  const rawBase =
    settings.customBaseUrl.trim() || AI_PROVIDERS.custom.defaultBaseUrl;
  const cleanBase = rawBase
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '');
  const modelsUrl = cleanBase.endsWith('/models')
    ? cleanBase
    : `${cleanBase}/models`;

  const res = await cloudFetch({
    targetUrl: modelsUrl,
    method: 'GET',
    headers: bearerHeaders,
    useLocalProxy: settings.useLocalProxy,
    signal,
    serverKeyProvider,
  });

  if (!res.ok) {
    if ((res.status === 401 || res.status === 403) && !apiKey && !serverKeyProvider) {
      throw new Error(
        'Masukkan API Key / Token terlebih dahulu untuk memuat daftar model dari endpoint Custom Cloud ini.',
      );
    }
    throw new Error(await extractReadableError(res, 'custom', 'models'));
  }

  interface CustomModelCatalogItem {
    id?: string;
    name?: string;
    friendly_name?: string;
    display_name?: string;
    task?: string;
  }

  const payload = (await res.json()) as
    | { data?: CustomModelCatalogItem[] }
    | CustomModelCatalogItem[];

  const rawItems = Array.isArray(payload) ? payload : (payload.data ?? []);
  return rawItems
    .filter((item) => {
      const id = (item.id || item.name || '').trim();
      if (!id || NON_TEXT_MODEL_REGEX.test(id)) return false;
      if (item.task && !/chat|completion|text/i.test(item.task)) {
        return false;
      }
      return true;
    })
    .map((item) => {
      const id = (item.id || item.name || '').trim();
      const friendly =
        item.friendly_name || item.display_name || item.name || id;
      const family = detectModelFamily(id);
      return {
        id,
        label: friendly !== id ? `${friendly}` : id,
        family,
        badge: 'Custom Live',
        isReasoning: detectIsReasoningModel(id),
      };
    })
    .sort((a, b) => {
      const rankDiff = rankModelFamily(a.family) - rankModelFamily(b.family);
      return rankDiff !== 0 ? rankDiff : a.label.localeCompare(b.label);
    });
}

/**
 * Fetches live available models in parallel for all currently configured providers
 * (plus providers that support keyless public model discovery when requested).
 */
export async function syncConfiguredProvidersModels(params: {
  settings: AiSettings;
  serverGeminiReady: ServerKeyAvailability;
  includeKeylessPublic?: boolean;
  signal?: AbortSignal;
}): Promise<Partial<Record<AiProviderId, AiModelOption[]>>> {
  const {
    settings,
    serverGeminiReady,
    includeKeylessPublic = false,
    signal,
  } = params;

  const targetProviders = AUTO_PROVIDER_ORDER.filter(
    (prov) =>
      isProviderConfigured(prov, settings, serverGeminiReady) ||
      (includeKeylessPublic && !AI_PROVIDERS[prov].requiresKeyForSync),
  );

  const discovered: Partial<Record<AiProviderId, AiModelOption[]>> = {};

  await Promise.all(
    targetProviders.map(async (prov) => {
      try {
        const models = await fetchLiveFreeModels(prov, settings, {
          serverGeminiReady,
          signal,
        });
        if (models.length > 0) {
          discovered[prov] = models;
        }
      } catch {
        // Ignore individual unconfigured/offline provider during background batch sync
      }
    }),
  );

  return discovered;
}

export async function testProviderConnection(
  settings: AiSettings,
  serverGeminiReady: ServerKeyAvailability = false,
  cachedModels: Partial<Record<AiProviderId, AiModelOption[]>> = {},
  onModelsDiscovered?: (
    providerId: AiProviderId,
    models: AiModelOption[],
  ) => void,
): Promise<{
  latencyMs: number;
  previewReply: string;
  providerUsed: string;
  modelUsed: string;
}> {
  const start = performance.now();
  let latest = '';

  // Test specifically the currently selected provider tab in Settings modal
  const manualSettingsForTab: AiSettings = {
    ...settings,
    autoRoute: false,
  };

  const result = await generateAiCompletionStream({
    settings: manualSettingsForTab,
    serverGeminiReady,
    cachedModels,
    onModelsDiscovered,
    systemPrompt:
      'Kamu adalah asisten penguji koneksi. Balas sangat singkat maksimal 8 kata.',
    userPrompt:
      'Balas dengan kalimat singkat: "Koneksi AI Cloud siap digunakan!"',
    callbacks: {
      onUpdate: ({ cleanContent }) => {
        latest = cleanContent;
      },
    },
  });

  const latencyMs = Math.round(performance.now() - start);
  return {
    latencyMs,
    previewReply: (result.cleanContent || latest).trim().slice(0, 140),
    providerUsed: result.providerName,
    modelUsed: result.modelId,
  };
}

/**
 * Tests auto-route mode: walks the capacity-ranked candidate queue (highest
 * TPM/RPM first) and returns the first candidate that answers successfully.
 * Any previously verified pin is ignored so the ranking is re-evaluated.
 */
export async function testAutoRouteConnection(
  settings: AiSettings,
  serverGeminiReady: ServerKeyAvailability = false,
  cachedModels: Partial<Record<AiProviderId, AiModelOption[]>> = {},
  onModelsDiscovered?: (
    providerId: AiProviderId,
    models: AiModelOption[],
  ) => void,
): Promise<{
  latencyMs: number;
  previewReply: string;
  providerUsed: string;
  verified: AiCandidate;
  limits: RateLimitProfile;
}> {
  const start = performance.now();
  let latest = '';

  const result = await generateAiCompletionStream({
    settings: { ...settings, autoRoute: true, autoVerified: null },
    serverGeminiReady,
    cachedModels,
    onModelsDiscovered,
    systemPrompt:
      'Kamu adalah asisten penguji koneksi. Balas sangat singkat maksimal 8 kata.',
    userPrompt:
      'Balas dengan kalimat singkat: "Koneksi AI Cloud siap digunakan!"',
    callbacks: {
      onUpdate: ({ cleanContent }) => {
        latest = cleanContent;
      },
    },
  });

  return {
    latencyMs: Math.round(performance.now() - start),
    previewReply: (result.cleanContent || latest).trim().slice(0, 140),
    providerUsed: result.providerName,
    verified: { providerId: result.providerId, modelId: result.modelId },
    limits: estimateRateLimits(result.providerId, result.modelId),
  };
}
