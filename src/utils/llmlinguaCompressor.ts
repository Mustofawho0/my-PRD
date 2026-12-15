/**
 * Hybrid Deterministic Prompt & Context Compressor combining:
 * 1. Microsoft LLMLingua / LongLLMLingua / LLMLingua-2
 *    (https://github.com/microsoft/LLMLingua): Coarse-to-Fine Budget Controller,
 *    Question-Aware Section Ranking, `force_tokens`, `force_reserve_digit`, `drop_consecutive`.
 * 2. Caveman & `caveman-compress`
 *    (https://github.com/JuliusBrussee/caveman): 3-tier linguistic compression
 *    (`lite` / `full` / `ultra`), ceremony/hedging elimination, terse verb distillation,
 *    YAML frontmatter preservation, file-path/code shielding, and secret safety refusal.
 */

export type CavemanLevel = 'lite' | 'full' | 'ultra';

export interface LLMLinguaOptions {
  /** Target token retention rate (0.2 to 1.0). Default: 0.85 */
  rate?: number;
  /** Explicit maximum token budget (overrides `rate` when stricter). */
  targetToken?: number;
  /**
   * Caveman compression tier:
   * - `lite`: strips ceremony, pleasantries, hedging & verbose phrases (~25-35% reduction on padded prose)
   * - `full`: also strips articles & filler modifiers unconditionally (~50-65% reduction)
   * - `ultra`: also strips low-perplexity auxiliaries/copulas for telegraphic density (~70%+ reduction)
   */
  cavemanLevel?: CavemanLevel;
  /** Always preserve tokens containing digits 0-9 (metrics, KPIs, IDs, SLAs). Default: true */
  forceReserveDigit?: boolean;
  /** Additional tokens/words that must never be dropped (case-insensitive). */
  forceTokens?: string[];
  /** Collapse consecutive blank lines, duplicate spaces, and table padding. Default: true */
  dropConsecutive?: boolean;
}

export interface LLMLinguaResult {
  compressedPrompt: string;
  originTokens: number;
  compressedTokens: number;
  savedTokens: number;
  ratio: number;
  skippedReason?: 'empty' | 'secret_detected';
}

export interface LongLLMLinguaPrdParams {
  currentContent: string;
  instruction: string;
  mode: 'append' | 'correct' | 'rewrite';
  /** Maximum token budget allocated for `currentContent`. */
  targetTokenBudget?: number;
}

export interface PromptPairBudgetParams {
  systemPrompt: string;
  userPrompt: string;
  /** Maximum combined input tokens allowed before dispatching to the model. */
  maxInputTokens: number;
}

export interface PromptPairBudgetResult {
  systemPrompt: string;
  userPrompt: string;
  originTokens: number;
  compressedTokens: number;
  wasCompressed: boolean;
}

/**
 * Critical negation, constraint, acceptance, and yysun/project-manager keywords
 * that must NEVER be pruned so business logic and requirements never invert.
 */
const PROTECTED_CONSTRAINT_WORDS = new Set([
  // Bahasa Indonesia negations & hard constraints
  'tidak',
  'jangan',
  'bukan',
  'tanpa',
  'belum',
  'dilarang',
  'hindari',
  'wajib',
  'harus',
  'minimal',
  'maksimal',
  'kurang',
  'lebih',
  'hanya',
  'kecuali',
  'apabila',
  'jika',
  'bila',
  'maka',
  'sebagai',
  'agar',
  'sehingga',
  'gagal',
  'error',
  'valid',
  // English negations, acceptance, and yysun/project-manager anchors
  'not',
  'no',
  'never',
  'without',
  'none',
  'neither',
  'nor',
  'cannot',
  'must',
  'shall',
  'should',
  'could',
  'wont',
  "won't",
  'only',
  'except',
  'unless',
  'least',
  'most',
  'given',
  'when',
  'then',
  'have',
  'blocked',
  'unknown',
]);

/**
 * Tier-1 Caveman `full` targets: articles, demonstratives, and filler intensifiers.
 */
const TIER1_LOW_ENTROPY_WORDS = new Set([
  // Bahasa Indonesia
  'sebuah',
  'suatu',
  'sang',
  'para',
  'tersebut',
  'sangat',
  'sekali',
  'amat',
  'cukup',
  'agak',
  'tentunya',
  'pastinya',
  'umumnya',
  'biasanya',
  'memang',
  'pula',
  'adapun',
  // English
  'the',
  'a',
  'an',
  'very',
  'really',
  'quite',
  'just',
  'actually',
  'literally',
  'simply',
  'generally',
  'typically',
  'basically',
  'essentially',
]);

/**
 * Tier-2 Caveman `ultra` targets: low-perplexity copulas, auxiliaries, and redundant connectives.
 */
const TIER2_AUXILIARY_WORDS = new Set([
  // Bahasa Indonesia
  'yang',
  'adalah',
  'merupakan',
  'ialah',
  'bahwa',
  'secara',
  'telah',
  'sudah',
  'sedang',
  'dapat',
  'bisa',
  'hal',
  'dalam',
  'pada',
  // English
  'is',
  'are',
  'was',
  'were',
  'been',
  'being',
  'that',
  'which',
  'this',
  'these',
  'those',
]);

/**
 * Caveman `lite` + LLMLingua phrase distillation: strips ceremony, pleasantries,
 * hedging, and bureaucratic multi-word padding into terse, direct vocabulary.
 */
const LOW_ENTROPY_PHRASE_RULES: Array<[RegExp, string]> = [
  // Pleasantries & ceremony ("Kill Ceremony")
  [/\bmohon\s+bantuannya\s+untuk\s+/gi, ''],
  [/\btolong\s+bantu\s+saya\s+untuk\s+/gi, ''],
  [/\bsaya\s+ingin\s+meminta\s+(?:anda\s+)?(?:untuk\s+|agar\s+)/gi, ''],
  [/\bplease\s+kindly\s+/gi, ''],
  [/\bi\s+would\s+like\s+you\s+to\s+/gi, ''],
  [/\bcould\s+you\s+please\s+/gi, ''],
  [/\bi'd\s+be\s+happy\s+to\s+/gi, ''],
  // Hedging ("No Hedging")
  [/\bsebaiknya\s+mungkin\s+dapat\s+/gi, ''],
  [/\bmungkin\s+ada\s+baiknya\s+(?:untuk\s+)?/gi, ''],
  [/\bit\s+might\s+be\s+worth\s+considering\s+/gi, 'consider '],
  [/\bit\s+might\s+be\s+worth\s+/gi, ''],
  [/\byou\s+(?:might|could)\s+want\s+to\s+consider\s+/gi, 'consider '],
  [/\bit\s+would\s+be\s+good\s+to\s+/gi, ''],
  // Bureaucratic filler ("Low-Entropy Padding")
  [/\bperlu\s+diketahui\s+bahwa\s+/gi, ''],
  [/\bdapat\s+dijelaskan\s+bahwa\s+/gi, ''],
  [/\bpada\s+dasarnya,?\s+/gi, ''],
  [/\bdalam\s+hal\s+ini,?\s+/gi, ''],
  [/\bsehubungan\s+dengan\s+hal\s+tersebut,?\s+/gi, ''],
  [/\bsecara\s+keseluruhan\s+dapat\s+disimpulkan\s+bahwa\s+/gi, ''],
  [/\bdengan\s+tujuan\s+untuk\b/gi, 'untuk'],
  [/\bdalam\s+rangka\s+untuk\b/gi, 'untuk'],
  [/\bdalam\s+rangka\b/gi, 'untuk'],
  [/\bguna\s+memastikan\s+bahwa\b/gi, 'agar'],
  [/\bdikarenakan\s+oleh\s+fakta\s+bahwa\b/gi, 'karena'],
  [/\bdisebabkan\s+oleh\s+karena\b/gi, 'karena'],
  [/\boleh\s+karena\s+itu,?\s+maka\b/gi, 'sehingga'],
  [/\bsebagai\s+contoh\s+misalnya\b/gi, 'misalnya'],
  // Terse verb substitutions ("Terse Vocabulary")
  [/\bmelakukan\s+(?:proses\s+)?validasi\s+terhadap\b/gi, 'memvalidasi'],
  [/\bmelakukan\s+(?:proses\s+)?verifikasi\s+terhadap\b/gi, 'memverifikasi'],
  [/\bmelakukan\s+penyimpanan\s+data\b/gi, 'menyimpan data'],
  [/\bmelakukan\s+pengecekan\s+terhadap\b/gi, 'memeriksa'],
  [/\bmengimplementasikan\s+solusi\s+(?:perbaikan\s+)?untuk\b/gi, 'memperbaiki'],
  [/\bit\s+is\s+important\s+to\s+note\s+that\s+/gi, ''],
  [/\bit\s+should\s+be\s+noted\s+that\s+/gi, ''],
  [/\bas\s+a\s+matter\s+of\s+fact,?\s+/gi, ''],
  [/\bin\s+order\s+to\b/gi, 'to'],
  [/\bfor\s+the\s+purpose\s+of\b/gi, 'for'],
  [/\bdue\s+to\s+the\s+fact\s+that\b/gi, 'because'],
  [/\bin\s+the\s+event\s+that\b/gi, 'if'],
  [/\bat\s+(?:this\s+point\s+in|the\s+present)\s+time\b/gi, 'now'],
  [/\bimplement\s+a\s+solution\s+for\b/gi, 'fix'],
  [/\btake\s+into\s+consideration\b/gi, 'consider'],
  [/\bmake\s+adjustments\s+to\b/gi, 'adjust'],
];

/**
 * Domain synonym groups for LongLLMLingua question-aware document section scoring
 * aligned with `yysun/project-manager` (`brd-writer`, `project-manager`, `test-manager`).
 */
const PRD_DOMAIN_CLUSTERS: string[][] = [
  ['outcome', 'success', 'keberhasilan', 'kpi', 'metrik', 'metric', 'metrics', 'baseline', 'target', 'goal', 'tujuan', 'summary', 'ringkasan'],
  ['scope', 'lingkup', 'in-scope', 'out-of-scope', 'boundaries', 'batasan', 'current', 'proposed', 'pengguna', 'audience', 'stakeholder'],
  ['tech', 'stack', 'framework', 'frontend', 'backend', 'hosting', 'deployment', 'arsitektur', 'architecture', 'api', 'endpoint', 'rest', 'webhook', 'schema', 'skema', 'database', 'db', 'sql', 'tabel', 'data', 'field', 'interface', 'antarmuka', 'sistem'],
  ['requirements', 'kebutuhan', 'workflow', 'alur', 'flow', 'rules', 'aturan', 'acceptance', 'penerimaan', 'oracle', 'test', 'qa', 'suite', 'case', 'gate', 'evidence', 'bukti', 'gherkin', 'given', 'when', 'then'],
  ['risk', 'risks', 'risiko', 'trigger', 'mitigasi', 'mitigation', 'impact', 'dampak', 'decision', 'decisions', 'keputusan', 'asumsi', 'assumptions', 'impact_if_false', 'blocker', 'security', 'keamanan', 'nfr', 'error', 'gagal'],
  ['delivery', 'task', 'tasks', 'tugas', 'dependency', 'dependencies', 'dependensi', 'depends_on', 'blocks', 'milestone', 'traceability', 'review', 'assessment', 'release', 'rilis'],
];

/**
 * `caveman-compress` Safety Refusal: detects raw secrets, `.env` key assignments,
 * or PEM private keys so secret payloads are never mutated or corrupted.
 */
export function containsRawSecretMaterial(text: string): boolean {
  if (!text) return false;
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) return true;
  if (
    /^\s*(?:OPENAI|GEMINI|GOOGLE|GROQ|OPENROUTER|HF|HUGGINGFACE|ANTHROPIC|AWS|GITHUB)_[A-Z0-9_]*\s*=\s*['"]?[A-Za-z0-9_\-./+=]{12,}/m.test(
      text,
    )
  ) {
    return true;
  }
  if (
    /\b(?:sk-or-v1-[A-Za-z0-9]{20,}|gsk_[A-Za-z0-9]{20,}|AIzaSy[A-Za-z0-9_-]{25,}|hf_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{25,})\b/.test(
      text,
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Splits leading YAML frontmatter (`---\n...\n---\n`) off the top of Markdown files
 * so frontmatter metadata is preserved verbatim (`caveman-compress` rule).
 */
function splitLeadingYamlFrontmatter(text: string): {
  frontmatter: string;
  body: string;
} {
  const match = text.match(/^(---\r?\n[\s\S]*?\r?\n---\r?\n)([\s\S]*)$/);
  if (!match) {
    return { frontmatter: '', body: text };
  }
  return {
    frontmatter: match[1] ?? '',
    body: match[2] ?? '',
  };
}

/**
 * Estimates BPE token count deterministically for mixed Indonesian/English/Markdown text.
 */
export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;

  let tokens = 0;
  const parts = trimmed.match(/[A-Za-z0-9_]+|[^\sA-Za-z0-9_]+/g);
  if (!parts) return 0;

  for (const part of parts) {
    if (/^[A-Za-z0-9_]+$/.test(part)) {
      tokens += part.length <= 4 ? 1 : Math.ceil(part.length / 4.2);
    } else {
      const runs = part.match(/(.)\1*/g);
      tokens += runs ? Math.max(1, Math.ceil(runs.length * 0.7)) : 1;
    }
  }

  return tokens;
}

interface ShieldedText {
  masked: string;
  spans: string[];
}

/**
 * Protects fenced code blocks (JSON, SQL, TypeScript, etc.), inline code, URLs,
 * and file paths as atomic spans so token pruning never corrupts payloads.
 */
function shieldAtomicSpans(input: string): ShieldedText {
  const spans: string[] = [];
  const pushSpan = (match: string): string => {
    const id = spans.length;
    spans.push(match);
    return `@@LLMLINGUA_SPAN_${id}@@`;
  };

  // 1. Fenced code blocks (including unclosed trailing fences)
  let masked = input.replace(/```[\s\S]*?(?:```|$)/g, pushSpan);
  // 2. Inline code spans
  masked = masked.replace(/`[^`\n]+`/g, pushSpan);
  // 3. HTTP/HTTPS/file URLs
  masked = masked.replace(/(?:https?|file):\/\/[^\s)]+/g, pushSpan);
  // 4. Windows & multi-segment POSIX file paths (`C:\foo\bar.ts`, `./src/services/aiClient.ts`)
  masked = masked.replace(/[A-Za-z]:\\[^\s)'"`]+/g, pushSpan);
  masked = masked.replace(/(?<=\s|^)(?:\.{0,2}\/[A-Za-z0-9._-]+){2,}/gm, pushSpan);

  return { masked, spans };
}

function restoreAtomicSpans(masked: string, spans: string[]): string {
  return masked.replace(/@@LLMLINGUA_SPAN_(\d+)@@/g, (full, idxStr: string) => {
    const idx = Number(idxStr);
    return spans[idx] ?? full;
  });
}

function normalizeConsecutiveFormatting(maskedText: string): string {
  return maskedText
    .replace(/\r\n/g, '\n')
    .replace(/\|[ \t]*(:?)-{3,}(:?)[ \t]*(?=\|)/g, '| $1---$2 ')
    .replace(/[ \t]+$/gm, '')
    .replace(/(\S)[ \t]{2,}/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n');
}

function applyPhraseDistillation(maskedText: string): string {
  let out = maskedText;
  for (const [pattern, replacement] of LOW_ENTROPY_PHRASE_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function isProtectedWord(
  rawWord: string,
  forceReserveDigit: boolean,
  customForceSet: Set<string>,
): boolean {
  const cleaned = rawWord.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '');
  if (!cleaned) return true;

  if (rawWord.includes('@@LLMLINGUA_SPAN_')) return true;
  if (forceReserveDigit && /\d/.test(cleaned)) return true;
  if (/[A-Z]{2,}|[a-z][A-Z]/.test(cleaned)) return true;
  if (/^\*+|\*+$/.test(rawWord)) return true;

  const lower = cleaned.toLowerCase();
  if (PROTECTED_CONSTRAINT_WORDS.has(lower)) return true;
  if (customForceSet.has(lower)) return true;

  return false;
}

function pruneLineWords(params: {
  line: string;
  allowTier2: boolean;
  forceReserveDigit: boolean;
  customForceSet: Set<string>;
  budgetTracker: { tokensToDrop: number };
}): string {
  const { line, allowTier2, forceReserveDigit, customForceSet, budgetTracker } = params;
  if (budgetTracker.tokensToDrop <= 0) return line;

  const trimmed = line.trim();
  if (
    !trimmed ||
    /^#{1,6}\s/.test(trimmed) ||
    trimmed.startsWith('|') ||
    trimmed.startsWith('>') ||
    /^@@LLMLINGUA_SPAN_\d+@@$/.test(trimmed)
  ) {
    return line;
  }

  const listMatch = line.match(/^(\s*(?:[-*+]|\d+[.)])\s+)(.*)$/);
  const prefix = listMatch ? listMatch[1] : (line.match(/^\s*/)?.[0] ?? '');
  const content = listMatch ? listMatch[2] : line.slice(prefix.length);

  const rawTokens = content.split(/[ \t]+/);
  if (rawTokens.length <= 3) return line;

  const kept: string[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    if (!tok) continue;

    const hasBoundaryPunct = /[,:;?!.()[\]"]/.test(tok);
    const lowerClean = tok.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '').toLowerCase();
    const isLeadingArticle = i === 0 && TIER1_LOW_ENTROPY_WORDS.has(lowerClean);

    if (
      (!isLeadingArticle && i === 0) ||
      i === rawTokens.length - 1 ||
      hasBoundaryPunct ||
      budgetTracker.tokensToDrop <= 0 ||
      isProtectedWord(tok, forceReserveDigit, customForceSet)
    ) {
      kept.push(tok);
      continue;
    }

    if (TIER1_LOW_ENTROPY_WORDS.has(lowerClean)) {
      budgetTracker.tokensToDrop -= 1;
      continue;
    }
    if (allowTier2 && TIER2_AUXILIARY_WORDS.has(lowerClean)) {
      budgetTracker.tokensToDrop -= 1;
      continue;
    }

    kept.push(tok);
  }

  return `${prefix}${kept.join(' ')}`;
}

/**
 * Compresses a prompt or text block using hybrid LLMLingua-2 × Caveman rules:
 * secret refusal, YAML frontmatter preservation, atomic code/URL/path shielding,
 * ceremony/hedging distillation (`lite`), article/filler stripping (`full`),
 * and auxiliary compaction (`ultra`) with `force_reserve_digit` and negation protection.
 */
export function compressTextLLMLingua(
  text: string,
  options?: LLMLinguaOptions,
): LLMLinguaResult {
  const originTokens = estimateTokenCount(text);
  if (!text.trim() || originTokens === 0) {
    return {
      compressedPrompt: text,
      originTokens: 0,
      compressedTokens: 0,
      savedTokens: 0,
      ratio: 1,
      skippedReason: 'empty',
    };
  }

  // `caveman-compress` safety guardrail: never mutate raw credentials or private keys
  if (containsRawSecretMaterial(text)) {
    return {
      compressedPrompt: text,
      originTokens,
      compressedTokens: originTokens,
      savedTokens: 0,
      ratio: 1,
      skippedReason: 'secret_detected',
    };
  }

  const { frontmatter, body } = splitLeadingYamlFrontmatter(text);
  if (!body.trim()) {
    return {
      compressedPrompt: text,
      originTokens,
      compressedTokens: originTokens,
      savedTokens: 0,
      ratio: 1,
    };
  }

  const cavemanLevel = options?.cavemanLevel;
  const defaultRateForLevel =
    cavemanLevel === 'ultra' ? 0.45 : cavemanLevel === 'full' ? 0.65 : 0.85;
  const rate = Math.min(1, Math.max(0.2, options?.rate ?? defaultRateForLevel));
  const forceReserveDigit = options?.forceReserveDigit ?? true;
  const dropConsecutive = options?.dropConsecutive ?? true;
  const customForceSet = new Set(
    (options?.forceTokens ?? []).map((t) => t.toLowerCase().trim()).filter(Boolean),
  );

  const frontmatterTokens = estimateTokenCount(frontmatter);
  const bodyOriginTokens = Math.max(1, originTokens - frontmatterTokens);
  const desiredBodyTokens =
    options?.targetToken !== undefined
      ? Math.min(
          Math.ceil(bodyOriginTokens * rate),
          Math.max(1, options.targetToken - frontmatterTokens),
        )
      : Math.ceil(bodyOriginTokens * rate);

  const { masked, spans } = shieldAtomicSpans(body);
  let working = dropConsecutive ? normalizeConsecutiveFormatting(masked) : masked;
  working = applyPhraseDistillation(working);

  let restoredBody = restoreAtomicSpans(working, spans).trim();
  let currentBodyTokens = estimateTokenCount(restoredBody);

  // Pass 1 (Caveman `full` / Tier-1 articles & filler): runs when explicitly `full`/`ultra` or over budget
  const forceFullPass = cavemanLevel === 'full' || cavemanLevel === 'ultra';
  if (forceFullPass || currentBodyTokens > desiredBodyTokens) {
    const tracker = {
      tokensToDrop: forceFullPass
        ? Number.MAX_SAFE_INTEGER
        : currentBodyTokens - desiredBodyTokens,
    };
    const lines = working.split('\n').map((line) =>
      pruneLineWords({
        line,
        allowTier2: false,
        forceReserveDigit,
        customForceSet,
        budgetTracker: tracker,
      }),
    );
    working = lines.join('\n');
    restoredBody = restoreAtomicSpans(working, spans).trim();
    currentBodyTokens = estimateTokenCount(restoredBody);
  }

  // Pass 2 (Caveman `ultra` / Tier-2 auxiliaries & copulas): runs when explicitly `ultra` or tight budget still exceeded
  const forceUltraPass = cavemanLevel === 'ultra';
  if (forceUltraPass || (cavemanLevel !== 'lite' && currentBodyTokens > desiredBodyTokens)) {
    const tracker = {
      tokensToDrop: forceUltraPass
        ? Number.MAX_SAFE_INTEGER
        : currentBodyTokens - desiredBodyTokens,
    };
    const lines = working.split('\n').map((line) =>
      pruneLineWords({
        line,
        allowTier2: true,
        forceReserveDigit,
        customForceSet,
        budgetTracker: tracker,
      }),
    );
    working = lines.join('\n');
    restoredBody = restoreAtomicSpans(working, spans).trim();
    currentBodyTokens = estimateTokenCount(restoredBody);
  }

  const finalOutput = frontmatter ? `${frontmatter}${restoredBody}` : restoredBody;
  const currentTokens = estimateTokenCount(finalOutput);
  const savedTokens = Math.max(0, originTokens - currentTokens);

  return {
    compressedPrompt: finalOutput,
    originTokens,
    compressedTokens: currentTokens,
    savedTokens,
    ratio: originTokens > 0 ? Number((currentTokens / originTokens).toFixed(3)) : 1,
  };
}

interface ParsedPrdSection {
  index: number;
  headingLine: string;
  body: string;
}

function splitPrdIntoH2Sections(markdown: string): {
  preamble: string;
  sections: ParsedPrdSection[];
} {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const preambleLines: string[] = [];
  const sections: ParsedPrdSection[] = [];

  let inFence = false;
  let current: ParsedPrdSection | null = null;
  let bodyBuffer: string[] = [];

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }

    if (!inFence && /^##\s+/.test(line)) {
      if (current) {
        current.body = bodyBuffer.join('\n').trim();
        sections.push(current);
      }
      current = {
        index: sections.length,
        headingLine: line.trim(),
        body: '',
      };
      bodyBuffer = [];
      continue;
    }

    if (current) {
      bodyBuffer.push(line);
    } else {
      preambleLines.push(line);
    }
  }

  if (current) {
    current.body = bodyBuffer.join('\n').trim();
    sections.push(current);
  }

  return {
    preamble: preambleLines.join('\n').trim(),
    sections,
  };
}

function extractQueryKeywords(instruction: string): Set<string> {
  const rawWords = instruction.toLowerCase().match(/[a-z0-9-]{3,}/g) ?? [];
  const keywords = new Set<string>();

  for (const w of rawWords) {
    if (!TIER1_LOW_ENTROPY_WORDS.has(w) && !TIER2_AUXILIARY_WORDS.has(w)) {
      keywords.add(w);
    }
  }

  for (const cluster of PRD_DOMAIN_CLUSTERS) {
    if (cluster.some((term) => keywords.has(term))) {
      for (const term of cluster) {
        keywords.add(term);
      }
    }
  }

  return keywords;
}

function extractExplicitSectionNumbers(instruction: string): Set<number> {
  const nums = new Set<number>();
  const matches = instruction.matchAll(
    /(?:\b(?:bab|bagian|section|nomor)\s+|##\s*)(\d+)(?:\.\d+)?\b|\b(\d+)\.\d+\b/gi,
  );
  for (const m of matches) {
    const raw = m[1] ?? m[2];
    if (raw) {
      const parsed = Number(raw);
      if (Number.isInteger(parsed) && parsed >= 1) {
        nums.add(parsed);
      }
    }
  }
  return nums;
}

function scoreSectionRelevance(
  section: ParsedPrdSection,
  queryKeywords: Set<string>,
  explicitSectionNumbers?: Set<number>,
): number {
  const fullText = `${section.headingLine}\n${section.body}`.toLowerCase();
  const headingLower = section.headingLine.toLowerCase();

  let score = 0;
  // Direct hit when user explicitly names "Bab N" / "Section N" / "N.M"
  if (explicitSectionNumbers?.has(section.index + 1)) {
    score += 100;
  }

  for (const kw of queryKeywords) {
    if (headingLower.includes(kw)) {
      score += 4;
    } else if (fullText.includes(kw)) {
      score += 1.5;
    }
  }

  // Anchor Section 1 (Summary & OKRs) so product identity and target outcomes remain anchored
  if (section.index === 0) {
    score += 2.5;
  }

  return score;
}

/**
 * Distills a low-relevance PRD section using Caveman `ultra` density while keeping
 * its exact `## N.` heading, `###` subheadings, requirement IDs, metrics/digits,
 * and table schemas intact.
 */
function distillLowRelevanceSectionBody(body: string): string {
  if (!body.trim()) return '';

  const lines = body.split('\n');
  const distilled: string[] = [];
  let inFence = false;
  let tableRowsKept = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (!trimmed) continue;

    if (/^#{3,6}\s+/.test(trimmed)) {
      tableRowsKept = 0;
      distilled.push(trimmed);
      continue;
    }

    if (trimmed.startsWith('|')) {
      if (tableRowsKept < 4) {
        distilled.push(trimmed);
        tableRowsKept += 1;
      }
      continue;
    }
    tableRowsKept = 0;

    if (/\b(?:FR|US|NFR|KPI|KR|AC)-\d+\b|\d+\s*(?:%|ms|detik|menit|jam|MB|GB|RPS|RPM|TPM)\b/i.test(trimmed)) {
      const firstSentence = trimmed.split(/(?<=[.!?])\s+/)[0] ?? trimmed;
      distilled.push(firstSentence);
      continue;
    }

    if (/^(?:[-*+]|\d+[.)])\s+/.test(trimmed) || distilled.length === 0) {
      const firstSentence = trimmed.split(/(?<=[.!?])\s+/)[0] ?? trimmed;
      distilled.push(firstSentence);
    }
  }

  return compressTextLLMLingua(distilled.join('\n'), {
    cavemanLevel: 'ultra',
    forceReserveDigit: true,
  }).compressedPrompt;
}

/**
 * LongLLMLingua × Caveman question-aware context compressor for PRD refinement:
 * - `rewrite`: preserves every section, table row, and code block while applying
 *   Caveman `lite`/`full` pruning to fit `targetTokenBudget`.
 * - `append`: ranks existing `## N.` sections against `instruction`, keeps top-relevance
 *   sections at `lite` fidelity, medium sections at `full`, and unrelated sections at `ultra`.
 */
export function compressPrdContextLongLLMLingua(
  params: LongLLMLinguaPrdParams,
): LLMLinguaResult {
  const { currentContent, instruction, mode } = params;
  const originTokens = estimateTokenCount(currentContent);

  if (!currentContent.trim() || originTokens === 0) {
    return {
      compressedPrompt: currentContent,
      originTokens: 0,
      compressedTokens: 0,
      savedTokens: 0,
      ratio: 1,
      skippedReason: 'empty',
    };
  }

  if (containsRawSecretMaterial(currentContent)) {
    return {
      compressedPrompt: currentContent,
      originTokens,
      compressedTokens: originTokens,
      savedTokens: 0,
      ratio: 1,
      skippedReason: 'secret_detected',
    };
  }

  if (mode === 'rewrite') {
    const budget = params.targetTokenBudget ?? 5500;
    if (originTokens <= budget) {
      return compressTextLLMLingua(currentContent, {
        cavemanLevel: 'lite',
        rate: 0.96,
        forceReserveDigit: true,
      });
    }
    return compressTextLLMLingua(currentContent, {
      rate: 0.72,
      targetToken: budget,
      forceReserveDigit: true,
    });
  }

  const budget = params.targetTokenBudget ?? (mode === 'correct' ? 3600 : 2200);
  const { preamble, sections } = splitPrdIntoH2Sections(currentContent);

  if (mode === 'correct' && originTokens <= budget) {
    // Keep targeted document verbatim when within budget so surgical edits lose zero original detail
    return {
      compressedPrompt: currentContent.trim(),
      originTokens,
      compressedTokens: originTokens,
      savedTokens: 0,
      ratio: 1,
    };
  }

  if (originTokens <= budget || sections.length <= 2) {
    return compressTextLLMLingua(currentContent, {
      cavemanLevel: 'lite',
      rate: 0.92,
      targetToken: budget,
      forceReserveDigit: true,
    });
  }

  const queryKeywords = extractQueryKeywords(instruction);
  const explicitNumbers = extractExplicitSectionNumbers(instruction);
  const scored = sections.map((sec) => ({
    sec,
    score: scoreSectionRelevance(sec, queryKeywords, explicitNumbers),
  }));

  const sortedByScore = [...scored].sort((a, b) => b.score - a.score);
  const highRelevanceCount = Math.max(2, explicitNumbers.size);
  const highRelevanceIndices = new Set(
    sortedByScore.slice(0, highRelevanceCount).map((item) => item.sec.index),
  );
  const mediumRelevanceIndices = new Set(
    sortedByScore
      .slice(highRelevanceCount, highRelevanceCount + 2)
      .map((item) => item.sec.index),
  );

  const rebuiltSections = sections.map((sec) => {
    if (!sec.body) return sec.headingLine;

    if (highRelevanceIndices.has(sec.index)) {
      // In `correct` mode, preserve targeted sections 100% verbatim so existing prose/tables can be edited accurately
      if (mode === 'correct') {
        return `${sec.headingLine}\n${sec.body}`;
      }
      const compressedBody = compressTextLLMLingua(sec.body, {
        cavemanLevel: 'lite',
        rate: 0.88,
        forceReserveDigit: true,
      }).compressedPrompt;
      return `${sec.headingLine}\n${compressedBody}`;
    }

    if (mediumRelevanceIndices.has(sec.index)) {
      const compressedBody = compressTextLLMLingua(sec.body, {
        cavemanLevel: 'full',
        rate: 0.62,
        forceReserveDigit: true,
      }).compressedPrompt;
      return `${sec.headingLine}\n${compressedBody}`;
    }

    const distilledBody = distillLowRelevanceSectionBody(sec.body);
    return distilledBody ? `${sec.headingLine}\n${distilledBody}` : sec.headingLine;
  });

  const assembled = [preamble, ...rebuiltSections].filter(Boolean).join('\n\n');
  const finalPass =
    estimateTokenCount(assembled) > budget
      ? compressTextLLMLingua(assembled, {
          targetToken: budget,
          rate: 0.72,
          forceReserveDigit: true,
        }).compressedPrompt
      : assembled;

  const compressedTokens = estimateTokenCount(finalPass);
  return {
    compressedPrompt: finalPass,
    originTokens,
    compressedTokens,
    savedTokens: Math.max(0, originTokens - compressedTokens),
    ratio: originTokens > 0 ? Number((compressedTokens / originTokens).toFixed(3)) : 1,
  };
}

/**
 * Coarse-to-Fine Budget Controller (LLMLingua × Caveman) for `{ systemPrompt, userPrompt }`.
 * Keeps combined input tokens within a candidate model's safe TPM input ceiling.
 */
export function compressPromptPairForBudget(
  params: PromptPairBudgetParams,
): PromptPairBudgetResult {
  const { systemPrompt, userPrompt, maxInputTokens } = params;
  const sysOrigin = estimateTokenCount(systemPrompt);
  const usrOrigin = estimateTokenCount(userPrompt);
  const originTokens = sysOrigin + usrOrigin;

  if (originTokens <= maxInputTokens) {
    return {
      systemPrompt,
      userPrompt,
      originTokens,
      compressedTokens: originTokens,
      wasCompressed: false,
    };
  }

  const sysBudget = Math.max(250, Math.min(sysOrigin, Math.floor(maxInputTokens * 0.35)));
  const compressedSystem = compressTextLLMLingua(systemPrompt, {
    rate: 0.82,
    targetToken: sysBudget,
    forceReserveDigit: true,
  });

  const remainingUserBudget = Math.max(
    350,
    maxInputTokens - compressedSystem.compressedTokens,
  );

  const docBlockMatch = userPrompt.match(/^([\s\S]*?\n---\n)([\s\S]*?)(\n---\n[\s\S]*)$/);
  let nextUserPrompt: string;

  if (docBlockMatch) {
    const [, beforeBlock, docBody, afterBlock] = docBlockMatch;
    const framingTokens =
      estimateTokenCount(beforeBlock) + estimateTokenCount(afterBlock);
    const contextBudget = Math.max(250, remainingUserBudget - framingTokens);
    const isAppendPrompt = /Penambahan Bab ke-/i.test(afterBlock);
    const isCorrectPrompt = /Instruksi Revisi Sebagian/i.test(afterBlock);
    const detectedMode: 'append' | 'correct' | 'rewrite' = isAppendPrompt
      ? 'append'
      : isCorrectPrompt
        ? 'correct'
        : 'rewrite';

    const compressedContext = compressPrdContextLongLLMLingua({
      currentContent: docBody,
      instruction: afterBlock,
      mode: detectedMode,
      targetTokenBudget: contextBudget,
    });

    nextUserPrompt = `${beforeBlock}${compressedContext.compressedPrompt}${afterBlock}`;
  } else {
    nextUserPrompt = compressTextLLMLingua(userPrompt, {
      rate: 0.72,
      targetToken: remainingUserBudget,
      forceReserveDigit: true,
    }).compressedPrompt;
  }

  const compressedTokens =
    estimateTokenCount(compressedSystem.compressedPrompt) +
    estimateTokenCount(nextUserPrompt);

  return {
    systemPrompt: compressedSystem.compressedPrompt,
    userPrompt: nextUserPrompt,
    originTokens,
    compressedTokens,
    wasCompressed: compressedTokens < originTokens,
  };
}
