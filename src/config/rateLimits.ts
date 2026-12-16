import type { AiProviderId } from '../types/prd';

/**
 * Estimated free-tier rate limits per provider/model.
 *
 * Provider catalog endpoints do not expose rate limits, so these values are
 * conservative estimates taken from each provider's published free-tier tables.
 * They are only used to ORDER auto-route candidates; they never block a request.
 *
 * TPM is ranked before RPM: a single PRD generation consumes ~6k-15k tokens
 * (prompt + output). A model with a low TPM budget gets rate-limited or cut off
 * mid-document, while RPM barely matters for one long request.
 */
export interface RateLimitProfile {
  rpm: number;
  tpm: number;
}

interface RateLimitRule {
  pattern: RegExp;
  limits: RateLimitProfile;
}

const GEMINI_RULES: RateLimitRule[] = [
  { pattern: /^gemma-/, limits: { rpm: 30, tpm: 15_000 } },
  { pattern: /gemini-2\.0-flash-lite/, limits: { rpm: 30, tpm: 1_000_000 } },
  { pattern: /gemini-2\.0-flash/, limits: { rpm: 15, tpm: 1_000_000 } },
  { pattern: /(exp|preview)/, limits: { rpm: 5, tpm: 250_000 } },
  { pattern: /flash-lite/, limits: { rpm: 15, tpm: 250_000 } },
  { pattern: /pro/, limits: { rpm: 5, tpm: 250_000 } },
  { pattern: /flash/, limits: { rpm: 10, tpm: 250_000 } },
];

const GROQ_RULES: RateLimitRule[] = [
  { pattern: /llama-4-scout/, limits: { rpm: 30, tpm: 30_000 } },
  { pattern: /llama-3\.3-70b/, limits: { rpm: 30, tpm: 12_000 } },
  { pattern: /kimi-k2/, limits: { rpm: 60, tpm: 10_000 } },
  { pattern: /qwen3\.8/, limits: { rpm: 30, tpm: 8_000 } },
  { pattern: /gpt-oss/, limits: { rpm: 30, tpm: 8_000 } },
  { pattern: /qwen3?-32b/, limits: { rpm: 60, tpm: 6_000 } },
];

const PROVIDER_DEFAULTS: Record<AiProviderId, RateLimitProfile> = {
  gemini: { rpm: 10, tpm: 250_000 },
  // OpenRouter :free models: 20 RPM published; TPM not published (estimate).
  openrouter: { rpm: 20, tpm: 40_000 },
  // Groq free tier: most models sit at 30 RPM / 6k TPM.
  groq: { rpm: 30, tpm: 6_000 },
  // Hugging Face uses monthly credits; per-minute limits are not published.
  huggingface: { rpm: 10, tpm: 20_000 },
  // GitHub Models free tier: ~15 RPM with 8k input / 4k output per request.
  custom: { rpm: 10, tpm: 8_000 },
};

export function estimateRateLimits(
  providerId: AiProviderId,
  modelId: string,
): RateLimitProfile {
  const id = modelId.toLowerCase();
  const rules =
    providerId === 'gemini'
      ? GEMINI_RULES
      : providerId === 'groq'
        ? GROQ_RULES
        : [];
  const match = rules.find((rule) => rule.pattern.test(id));
  return match ? match.limits : PROVIDER_DEFAULTS[providerId];
}

/** Negative when `a` has higher capacity than `b` (TPM first, then RPM). */
export function compareByRateLimit(
  a: RateLimitProfile,
  b: RateLimitProfile,
): number {
  if (a.tpm !== b.tpm) return b.tpm - a.tpm;
  return b.rpm - a.rpm;
}

export function formatRateLimits(limits: RateLimitProfile): string {
  const fmt = new Intl.NumberFormat('id-ID');
  return `±${fmt.format(limits.rpm)} RPM / ±${fmt.format(limits.tpm)} TPM`;
}
