import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AI_SETTINGS,
  detectModelFamily,
  mergeModelLists,
  PROVIDER_LIST,
} from '../config/aiProviders';
import { compareByRateLimit, estimateRateLimits } from '../config/rateLimits';
import {
  buildAvailableAiCandidates,
  fetchLiveFreeModels,
  generateAiCompletionStream,
} from '../services/aiClient';
import {
  buildCopilotSuggestionPrompts,
  buildDirectPromptPrdPrompts,
  buildLocalContextualRefineActions,
  buildPrdGenerationPrompts,
  buildPrdRefinePrompts,
  buildProductIdeaSuggestionPrompts,
  detectPrdLanguage,
  drawUnusedIdeaDomains,
  parseCopilotRefineSuggestions,
  parseProductIdeaSuggestions,
  QUICK_REFINE_ACTIONS,
} from '../services/prdPrompts';
import {
  createStarterPrdDocument,
  extractTitleFromMarkdown,
} from '../services/storageService';
import {
  extractTocHeadings,
  parseWorkspaceBackupJson,
  renderSafeMarkdownHtml,
} from '../utils/markdownAndExport';
import {
  applyPartialPrdCorrection,
  capitalizeFirstChar,
  convertLegacyDiagramBlockToText,
  ensureDocumentTitleHeading,
  formatPrdTitle,
  isPlaceholderOrEmptyContent,
  normalizePrdMarkdown,
  stripPrdPrefix,
  syncDocumentTitleInMarkdown,
} from '../utils/prdNormalizer';
import { compressPrdContextLongLLMLingua } from '../utils/llmlinguaCompressor';
import { parseReasoningStream } from '../utils/reasoningParser';

describe('parseReasoningStream (DeepSeek-R1 & Qwen3 thinking parser)', () => {
  it('separates closed <think> blocks from clean PRD markdown', () => {
    const raw =
      '<think>Analisis persona dan kebutuhan MVP kasir</think>\n# PRD: KasirPintar\n\n## 1. Ringkasan';
    const res = parseReasoningStream(raw);
    expect(res.isThinking).toBe(false);
    expect(res.reasoningContent).toBe('Analisis persona dan kebutuhan MVP kasir');
    expect(res.cleanContent).toBe('# PRD: KasirPintar\n\n## 1. Ringkasan');
  });

  it('detects active mid-stream unclosed <think> tags cleanly', () => {
    const raw = '<think>Menyusun arsitektur database PostgreSQL...';
    const res = parseReasoningStream(raw);
    expect(res.isThinking).toBe(true);
    expect(res.cleanContent).toBe('');
    expect(res.reasoningContent).toContain('Menyusun arsitektur database');
  });

  it('combines explicit reasoning_content delta with clean text', () => {
    const res = parseReasoningStream('# PRD: Aplikasi Web', 'Langkah penalaran 1');
    expect(res.isThinking).toBe(false);
    expect(res.reasoningContent).toBe('Langkah penalaran 1');
    expect(res.cleanContent).toBe('# PRD: Aplikasi Web');
  });
});

describe('renderSafeMarkdownHtml & extractTocHeadings', () => {
  it('renders sanitized GFM HTML with heading anchor IDs', () => {
    const md = `# Sistem Kasir\n\n## 1. Ringkasan Eksekutif\nParagraf **utama**.\n\n<script>alert("xss")</script>`;
    const html = renderSafeMarkdownHtml(md);

    expect(html).toContain('<h2 id="1-ringkasan-eksekutif">1. Ringkasan Eksekutif</h2>');
    expect(html).toContain('<strong>utama</strong>');
    expect(html).not.toContain('<script>');
  });

  it('extracts H2 and H3 headings while ignoring code fences', () => {
    const md = `# Judul Utama\n## 1. Ringkasan Eksekutif\n### 1.1 Visi Produk\n\`\`\`bash\n## komentar di dalam kode\n\`\`\`\n## 2. Metrik KPI`;
    const toc = extractTocHeadings(md);
    expect(toc).toHaveLength(3);
    expect(toc[0]).toMatchObject({ text: '1. Ringkasan Eksekutif', level: 2 });
    expect(toc[1]).toMatchObject({ text: '1.1 Visi Produk', level: 3 });
    expect(toc[2]).toMatchObject({ text: '2. Metrik KPI', level: 2 });
  });

  it('prevents white flash on refresh via synchronous theme script, critical dark/light CSS, and accessible boot loader in index.html', () => {
    const indexHtml = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');

    // Synchronous pre-paint theme restoration matching storageService key
    expect(indexHtml).toContain("localStorage.getItem('prd_studio_theme_v1')");
    expect(indexHtml).toContain("root.classList.add('dark')");

    // Critical light & dark canvas background before external CSS/JS bundles arrive
    expect(indexHtml).toContain('background-color: #f8fafc');
    expect(indexHtml).toContain('background-color: #090d16');

    // Accessible pre-React loading shell inside #root with reduced-motion support
    expect(indexHtml).toContain('role="status"');
    expect(indexHtml).toContain('Memuat PRD Studio AI...');
    expect(indexHtml).toContain('prefers-reduced-motion: reduce');
  });
});

describe('AI Provider Config & Backup Validation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('auto-discovers live models just-in-time and emits natural Indonesian loading status without raw model IDs', async () => {
    const statusLogs: string[] = [];
    const discoveredCache: Record<string, string[]> = {};
    let completionAttempts = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/models')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: 'deepseek/deepseek-chat-v3:free',
                  name: 'DeepSeek V3 Free',
                  pricing: { prompt: '0', completion: '0' },
                },
                {
                  id: 'qwen/qwen3-32b:free',
                  name: 'Qwen 3 32B Free',
                  pricing: { prompt: '0', completion: '0' },
                },
              ],
            }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' },
            },
          );
        }

        completionAttempts += 1;
        if (completionAttempts === 1) {
          return new Response(JSON.stringify({ error: { message: 'Rate limit' } }), {
            status: 429,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '# Kasir Kopi\n\n## 1. Ringkasan\nAplikasi kasir.',
                },
              },
            ],
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        );
      }),
    );

    const result = await generateAiCompletionStream({
      settings: {
        ...DEFAULT_AI_SETTINGS,
        autoRoute: true,
        activeProvider: 'openrouter',
        useLocalProxy: false,
        selectedModels: {
          ...DEFAULT_AI_SETTINGS.selectedModels,
          openrouter: 'retired/old-hardcoded-model:free',
        },
        apiKeys: {
          ...DEFAULT_AI_SETTINGS.apiKeys,
          openrouter: 'sk-or-test-key',
        },
      },
      onModelsDiscovered: (prov, list) => {
        discoveredCache[prov] = list.map((m) => m.id);
      },
      systemPrompt: 'System',
      userPrompt: 'Buatkan aplikasi kasir kopi',
      callbacks: {
        onStatus: (msg) => statusLogs.push(msg),
        onUpdate: () => {},
      },
    });

    expect(result.cleanContent).toContain('# Kasir Kopi');
    expect(result.modelId).toBe('qwen/qwen3-32b:free');
    expect(discoveredCache.openrouter).toEqual([
      'deepseek/deepseek-chat-v3:free',
      'qwen/qwen3-32b:free',
    ]);
    expect(statusLogs).toContain(
      'Sedang mempelajari kebutuhan produk dan menyiapkan kerangka dokumen...',
    );
    expect(statusLogs).toContain(
      'Menyesuaikan jalur layanan terbaik agar penyusunan dokumen tetap berjalan lancar...',
    );
    for (const log of statusLogs) {
      expect(log).not.toContain('AI Otomatis memilih');
      expect(log).not.toContain('OpenRouter');
      expect(log).not.toContain('deepseek');
    }
  });

  it('detects DeepSeek, Qwen, Gemini, and Llama model families', () => {
    expect(detectModelFamily('deepseek/deepseek-r1:free')).toBe('deepseek');
    expect(detectModelFamily('qwen/qwen3-235b-a22b:free')).toBe('qwen');
    expect(detectModelFamily('gemini-2.5-flash')).toBe('gemini');
    expect(detectModelFamily('llama-3.3-70b-versatile')).toBe('llama');
  });

  it('has zero hardcoded models in aiProviders.ts and enables live model sync across all 5 providers', () => {
    expect(DEFAULT_AI_SETTINGS.activeProvider).toBe('gemini');
    expect(DEFAULT_AI_SETTINGS.autoRoute).toBe(true);
    for (const prov of PROVIDER_LIST) {
      expect(prov.defaultModels).toEqual([]);
      expect(prov.supportsLiveModelSync).toBe(true);
      expect(DEFAULT_AI_SETTINGS.selectedModels[prov.id]).toBe('');
    }
  });

  it('fetches and filters live available text models across Gemini, HuggingFace, and Custom Cloud', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/gemini-models')) {
          return new Response(
            JSON.stringify({
              models: [
                {
                  name: 'models/gemini-2.5-flash',
                  displayName: 'Gemini 2.5 Flash',
                  supportedActions: ['generateContent'],
                },
                {
                  name: 'models/gemini-embedding-001',
                  displayName: 'Gemini Embedding',
                  supportedActions: ['embedContent'],
                },
                {
                  name: 'models/gemini-2.5-flash-preview-tts',
                  displayName: 'Gemini TTS',
                  supportedActions: ['generateContent'],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (url.includes('router.huggingface.co/v1/models')) {
          return new Response(
            JSON.stringify({
              data: [
                { id: 'Qwen/Qwen3-32B' },
                { id: 'openai/whisper-large-v3' },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify([
            {
              name: 'DeepSeek-V3-0324',
              friendly_name: 'DeepSeek V3',
              task: 'chat-completion',
            },
            {
              name: 'text-embedding-3-small',
              friendly_name: 'Embedding Small',
              task: 'embeddings',
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    const testSettings = {
      ...DEFAULT_AI_SETTINGS,
      useLocalProxy: false,
    };

    const geminiLive = await fetchLiveFreeModels('gemini', testSettings, {
      serverGeminiReady: true,
    });
    expect(geminiLive.map((m) => m.id)).toEqual(['gemini-2.5-flash']);

    const hfLive = await fetchLiveFreeModels('huggingface', testSettings);
    expect(hfLive.map((m) => m.id)).toEqual(['Qwen/Qwen3-32B']);

    const customLive = await fetchLiveFreeModels('custom', testSettings);
    expect(customLive.map((m) => m.id)).toEqual(['DeepSeek-V3-0324']);
  });

  it('auto-selects available live AI even when activeProvider has no API key', () => {
    const candidates = buildAvailableAiCandidates(
      {
        ...DEFAULT_AI_SETTINGS,
        autoRoute: true,
        activeProvider: 'openrouter',
      },
      {
        serverGeminiReady: true,
        cachedModels: {
          gemini: [
            { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', family: 'gemini' },
            { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', family: 'gemini' },
          ],
        },
      },
    );

    expect(candidates.length).toBeGreaterThanOrEqual(2);
    expect(candidates[0]).toEqual({
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash-lite',
    });
    expect(candidates[1]).toEqual({
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash',
    });
  });

  it('ranks auto-route candidates by estimated TPM first, then RPM, across providers', () => {
    const candidates = buildAvailableAiCandidates(
      {
        ...DEFAULT_AI_SETTINGS,
        autoRoute: true,
        activeProvider: 'groq',
        apiKeys: {
          ...DEFAULT_AI_SETTINGS.apiKeys,
          groq: 'gsk_test_key',
          openrouter: 'sk-or-test',
        },
      },
      {
        serverGeminiReady: true,
        cachedModels: {
          groq: [
            { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B', family: 'qwen' },
            { id: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Scout', family: 'llama' },
          ],
          openrouter: [
            { id: 'deepseek/deepseek-r1:free', label: 'DeepSeek R1', family: 'deepseek' },
          ],
          gemini: [{ id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', family: 'gemini' }],
        },
      },
    );

    expect(candidates.map((c) => c.modelId)).toEqual([
      'gemini-2.5-flash',
      'deepseek/deepseek-r1:free',
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'qwen/qwen3-32b',
    ]);
  });

  it('puts the auto-test verified candidate first in auto-route mode', () => {
    const candidates = buildAvailableAiCandidates(
      {
        ...DEFAULT_AI_SETTINGS,
        autoRoute: true,
        autoVerified: { providerId: 'gemini', modelId: 'gemini-2.5-flash' },
      },
      {
        serverGeminiReady: true,
        cachedModels: {
          gemini: [
            { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', family: 'gemini' },
            { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', family: 'gemini' },
          ],
        },
      },
    );

    expect(candidates[0]).toEqual({ providerId: 'gemini', modelId: 'gemini-2.5-flash' });
  });

  it('estimates free-tier rate limits and compares TPM before RPM', () => {
    expect(estimateRateLimits('groq', 'qwen/qwen3-32b')).toEqual({ rpm: 60, tpm: 6_000 });
    expect(estimateRateLimits('gemini', 'gemma-3-27b-it').tpm).toBe(15_000);
    expect(estimateRateLimits('custom', 'anything')).toEqual({ rpm: 10, tpm: 8_000 });
    expect(
      compareByRateLimit({ rpm: 5, tpm: 250_000 }, { rpm: 60, tpm: 6_000 }),
    ).toBeLessThan(0);
    expect(
      compareByRateLimit({ rpm: 15, tpm: 250_000 }, { rpm: 10, tpm: 250_000 }),
    ).toBeLessThan(0);
  });

  it('pools multiple configured providers from live fetched catalogs into a deduplicated failover queue', () => {
    const candidates = buildAvailableAiCandidates(
      {
        ...DEFAULT_AI_SETTINGS,
        autoRoute: true,
        apiKeys: {
          ...DEFAULT_AI_SETTINGS.apiKeys,
          groq: 'gsk_test_key',
          openrouter: 'sk-or-test',
        },
      },
      {
        serverGeminiReady: true,
        cachedModels: {
          gemini: [{ id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', family: 'gemini' }],
          groq: [{ id: 'qwen/qwen3-32b', label: 'Qwen 3 32B', family: 'qwen' }],
          openrouter: [
            { id: 'deepseek/deepseek-r1:free', label: 'DeepSeek R1', family: 'deepseek' },
          ],
        },
      },
    );

    const providersInQueue = new Set(candidates.map((c) => c.providerId));
    expect(providersInQueue.has('gemini')).toBe(true);
    expect(providersInQueue.has('groq')).toBe(true);
    expect(providersInQueue.has('openrouter')).toBe(true);
  });

  it('builds a full text-only BRD/PRD prompt directly from a 1-line quick prompt without PRD: prefix', () => {
    const { systemPrompt, userPrompt } = buildDirectPromptPrdPrompts(
      'Buatkan PRD aplikasi reservasi klinik gigi berbasis web',
    );
    expect(systemPrompt).toContain('yysun/project-manager');
    expect(systemPrompt).toContain('# <Nama Produk>');
    expect(systemPrompt).toContain('MURNI TEKS & TABEL');
    expect(systemPrompt).not.toContain('# PRD:');
    expect(userPrompt).toContain('reservasi klinik gigi');
    expect(userPrompt).toContain('tanpa blok kode diagram');
  });

  it('prioritizes and deduplicates live fetched models exclusively over stale defaults', () => {
    const staleDefaults = [
      {
        id: 'retired/stale-model',
        label: 'Stale Default',
        family: 'other' as const,
      },
    ];
    const merged = mergeModelLists(staleDefaults, [
      {
        id: 'qwen/qwen3-14b:free',
        label: 'Qwen 3 14B Free',
        family: 'qwen',
      },
      {
        id: 'qwen/qwen3-14b:free',
        label: 'Qwen 3 14B Duplicate',
        family: 'qwen',
      },
    ]);
    const ids = merged.map((m) => m.id);
    expect(ids).toEqual(['qwen/qwen3-14b:free']);
  });

  it('builds structured text-only BRD/PRD prompt with workflow, delivery plan, and QA sections', () => {
    const { systemPrompt, userPrompt } = buildPrdGenerationPrompts({
      productName: 'EduPintar',
      problemAndIdea: 'Platform belajar adaptif berbasis active recall untuk mahasiswa.',
      targetUsers: 'Mahasiswa',
      platforms: ['Web App'],
      keyFeatures: 'Generator kuis otomatis',
      depth: 'standard',
      language: 'id',
    });
    expect(systemPrompt).toContain('yysun/project-manager');
    expect(systemPrompt).toContain('# <Nama Produk>');
    expect(systemPrompt).toContain('MURNI TEKS & TABEL');
    expect(systemPrompt).not.toContain('# PRD:');
    expect(userPrompt).toContain('EduPintar');
    expect(userPrompt).toContain('Aturan Bisnis, Tech Stack, Data & Antarmuka Sistem');
    expect(QUICK_REFINE_ACTIONS.some((a) => a.id === 'business_flow')).toBe(true);
    expect(QUICK_REFINE_ACTIONS.some((a) => a.id === 'delivery_plan')).toBe(true);
  });

  it('validates imported workspace JSON backup and strips legacy PRD: prefixes', () => {
    const validPayload = JSON.stringify({
      documents: [
        {
          id: 'doc-1',
          title: 'PRD: Uji Backup',
          content: '# PRD: Uji Backup',
        },
      ],
    });
    const docs = parseWorkspaceBackupJson(validPayload);
    expect(docs).toHaveLength(1);
    expect(docs[0]?.title).toBe('Uji Backup');
    expect(docs[0]?.content).toBe('# Uji Backup');
    expect(() => parseWorkspaceBackupJson('{"documents":[]}')).toThrow();
  });
});

describe('Anti-Slop Cleanup, Text-Only Flow Conversion & Deterministic PRD Numbering (prdNormalizer)', () => {
  it('detects and strips legacy "PRD: Dokumen Baru" placeholder slop completely', () => {
    const legacyStubOnly =
      '# PRD: Dokumen Baru\n\nMulai tulis atau gunakan tombol **Buat PRD Baru (AI)**.';
    expect(isPlaceholderOrEmptyContent(legacyStubOnly)).toBe(true);
    expect(normalizePrdMarkdown(legacyStubOnly)).toBe('');

    const pollutedAppendedDoc = `# PRD: Dokumen Baru\n\nMulai tulis atau gunakan tombol **Buat PRD Baru (AI)**.\n\n---\n\n# PRD: Aplikasi Kasir UMKM\n\n## 2. Ringkasan Eksekutif\nIsi ringkasan.\n\n## Detail User Stories\nIsi stories.`;
    const cleaned = normalizePrdMarkdown(pollutedAppendedDoc);

    expect(cleaned).not.toContain('PRD: Dokumen Baru');
    expect(cleaned).not.toContain('Mulai tulis atau gunakan tombol');
    expect(cleaned).toContain('# Aplikasi Kasir UMKM');
    expect(cleaned).not.toContain('# PRD:');
    expect(cleaned).toContain('## 1. Ringkasan Eksekutif');
    expect(cleaned).toContain('## 2. Detail User Stories');
  });

  it('strips single, repeated, bolded, and streaming PRD: prefixes and uses pure text in starter document', () => {
    expect(stripPrdPrefix('PRD: Aplikasi Kasir')).toBe('Aplikasi Kasir');
    expect(stripPrdPrefix('PRD: PRD: Klinik Pintar')).toBe('Klinik Pintar');
    expect(stripPrdPrefix('**PRD:** Sistem Gudang')).toBe('Sistem Gudang');
    expect(stripPrdPrefix('**PRD: Sistem Gudang**')).toBe('Sistem Gudang');
    expect(stripPrdPrefix('PRD Studio AI')).toBe('PRD Studio AI');

    expect(
      normalizePrdMarkdown('# PRD: Kasir Cepat', { isStreaming: true }),
    ).toBe('# Kasir Cepat');

    const starter = createStarterPrdDocument();
    expect(starter.title.startsWith('PRD:')).toBe(false);
    expect(starter.content.startsWith('# TaskFlow:')).toBe(true);
    expect(starter.content).toContain('## 5. Arsitektur & Alur Integrasi Sistem');
    expect(starter.content).toContain('1. **Pengiriman Spesifikasi Fitur');
    expect(starter.content).not.toContain('```');

    expect(extractTitleFromMarkdown('# PRD: Portal Warga', 'Dokumen Tanpa Judul')).toBe(
      'Portal Warga',
    );
    expect(extractTitleFromMarkdown('## 1. Ringkasan Produk', 'Dokumen Tanpa Judul')).toBe(
      'Ringkasan Produk',
    );
  });

  it('enforces detailed text-only workflow prompts and converts legacy diagram fences to numbered text', () => {
    const { systemPrompt, userPrompt } = buildDirectPromptPrdPrompts('Aplikasi kasir toko roti');
    expect(systemPrompt).toContain('JANGAN TERLALU SINGKAT');
    expect(userPrompt).toContain('## 5. Kebutuhan & Alur Kerja Bisnis');
    expect(userPrompt).toContain('2-4 kalimat utuh');

    const seqText = convertLegacyDiagramBlockToText(`sequenceDiagram
      participant Kasir as Kasir Toko
      participant POS as Layanan POS
      Kasir->>POS: Pilih menu roti
      POS-->>Kasir: Cetak struk transaksi`);

    expect(seqText).toContain('1. **Kasir Toko ke Layanan POS**: Pilih menu roti.');
    expect(seqText).toContain('2. **Layanan POS ke Kasir Toko**: Cetak struk transaksi.');

    const legacyDocWithFlowchart = `# Kasir Roti

## 1. Ringkasan Eksekutif
Ringkasan produk.

## 2. Alur Bisnis
\`\`\`flowchart
flowchart TD
  Start(["Kasir Pilih Menu"]) --> Check{"Stok Cukup?"}
  Check -->|"Ya"| Pay["Proses Pembayaran QRIS"]
\`\`\``;

    const normalized = normalizePrdMarkdown(legacyDocWithFlowchart);
    expect(normalized).not.toContain('flowchart TD');
    expect(normalized).toContain('1. **Kasir Pilih Menu** berlanjut ke tahap **Stok Cukup?**.');
    expect(normalized).toContain('2. **Stok Cukup?** (apabila *Ya*) berlanjut ke tahap **Proses Pembayaran QRIS**.');
  });

  it('renumbers mismatched H2 sections, H3 sub-sections, and broken ordered lists while leaving technical code blocks intact', () => {
    const brokenMd = `Tentu, berikut adalah dokumen PRD Anda:

# PRD: PRD: Klinik Pintar — Sistem Antrean

## 1. Ringkasan
Ringkasan singkat.

## 4. Arsitektur & Alur
### 5.1 Alur Pendaftaran
1. Pasien memilih poli
   - Sub catatan
1. Sistem menerbitkan nomor antrean
4. Dokter memanggil pasien

### Kontrak Payload JSON
\`\`\`json
{
  "step": "1. Input",
  "next": "3. Output"
}
\`\`\`

## Tambahan KPI
1. Waktu tunggu < 10 menit

Paragraf pemisah daftar baru.

5. Tingkat kepuasan >= 90%

Semoga dokumen PRD ini membantu!`;

    const normalized = normalizePrdMarkdown(brokenMd);

    expect(normalized.startsWith('# Klinik Pintar: Sistem Antrean')).toBe(true);
    expect(normalized).not.toContain('# PRD:');
    expect(normalized).not.toContain('Semoga dokumen PRD ini membantu');

    expect(normalized).toContain('## 1. Ringkasan');
    expect(normalized).toContain('## 2. Arsitektur & Alur');
    expect(normalized).toContain('### 2.1 Alur Pendaftaran');
    expect(normalized).toContain('### 2.2 Kontrak Payload JSON');
    expect(normalized).toContain('## 3. Tambahan KPI');

    expect(normalized).toContain('1. Pasien memilih poli');
    expect(normalized).toContain('2. Sistem menerbitkan nomor antrean');
    expect(normalized).toContain('3. Dokter memanggil pasien');
    expect(normalized).toContain('1. Tingkat kepuasan >= 90%');

    // Leaves technical JSON code fence untouched
    expect(normalized).toContain('"step": "1. Input"');
    expect(normalized).toContain('"next": "3. Output"');
  });

  it('calculates exact next section number when appending new PRD section', () => {
    const current = `# PRD: Demo\n\n## 1. Ringkasan\nA\n\n## 2. Masalah\nB`;
    const { systemPrompt, userPrompt } = buildPrdRefinePrompts({
      currentContent: current,
      instruction: 'Tambahkan bab KPI',
      mode: 'append',
    });
    expect(systemPrompt).toContain('## 3.');
    expect(userPrompt).toContain('bab ke-3');
  });

  it('builds surgical partial-revision prompt for mode="correct" and preserves targeted section verbatim in LongLLMLingua', () => {
    const basePrd = `# KasirPintar

## 1. Ringkasan Eksekutif
Aplikasi kasir UMKM ritel dengan target aktivasi >= 75%.

## 2. Latar Belakang & Masalah
Pencatatan stok manual di buku sering menyebabkan selisih kas bulanan.

## 3. Arsitektur Sistem & Tech Stack
Frontend memakai React 19, backend memakai Node.js dan database MySQL 8.

## 4. Metrik Keberhasilan (KPI)
Waktu transaksi rata-rata < 20 detik.`;

    const { systemPrompt, userPrompt } = buildPrdRefinePrompts({
      currentContent: basePrd,
      instruction: 'Ubah database pada Bab 3 menjadi PostgreSQL 16 dan tambahkan Redis cache.',
      mode: 'correct',
    });

    expect(systemPrompt).toContain('revisi sebagian secara terarah');
    expect(systemPrompt).toContain('HANYA bab yang direvisi');
    expect(systemPrompt).toContain('DILARANG KERAS menulis ulang');
    expect(userPrompt).toContain('Instruksi Revisi Sebagian');
    expect(userPrompt).toContain('## <NomorAsli>. <Judul Bab>');

    // Even under a tight context budget, explicit "Bab 3" keeps Section 3 100% verbatim
    const compressedCtx = compressPrdContextLongLLMLingua({
      currentContent: basePrd,
      instruction: 'Ubah database pada Bab 3 menjadi PostgreSQL 16',
      mode: 'correct',
      targetTokenBudget: 60,
    });
    expect(compressedCtx.compressedPrompt).toContain(
      'Frontend memakai React 19, backend memakai Node.js dan database MySQL 8.',
    );
  });

  it('surgically merges partial section, misnumbered topic section, and sub-section updates without touching other sections', () => {
    const basePrd = `# KasirPintar

## 1. Ringkasan Eksekutif
Aplikasi kasir UMKM ritel dengan target aktivasi >= 75%.

## 2. Alur Pengguna & User Stories
### 2.1 Alur Kasir
1. Kasir memindai produk.

### 2.2 Daftar User Stories
- **US-01**: Kasir mencatat pembayaran tunai.

## 3. Arsitektur Sistem & Tech Stack
Frontend memakai React 19 dan database MySQL 8.

## 4. Metrik Keberhasilan (KPI)
Waktu transaksi rata-rata < 20 detik.`;

    // 1. Direct numbered section patch (with stray LLM omission comment stripped)
    const patchedByNumber = applyPartialPrdCorrection(
      basePrd,
      `[Bab lainnya tetap sama]\n\n## 3. Arsitektur Sistem & Tech Stack\nFrontend memakai React 19, database PostgreSQL 16, dan Redis 7 untuk cache sesi.\n\n...`,
    );
    expect(patchedByNumber).toContain('Aplikasi kasir UMKM ritel dengan target aktivasi >= 75%.');
    expect(patchedByNumber).toContain('### 2.1 Alur Kasir');
    expect(patchedByNumber).toContain('PostgreSQL 16, dan Redis 7');
    expect(patchedByNumber).not.toContain('MySQL 8');
    expect(patchedByNumber).not.toContain('Bab lainnya tetap sama');
    expect(patchedByNumber).toContain('## 4. Metrik Keberhasilan (KPI)\nWaktu transaksi rata-rata < 20 detik.');

    // 2. Misnumbered single section output (`## 1. Arsitektur Sistem...`) still patches Section 3 safely, NOT Section 1!
    const patchedMisnumbered = applyPartialPrdCorrection(
      basePrd,
      `## 1. Arsitektur Sistem & Tech Stack\nBackend dimigrasikan ke Go dan PostgreSQL 16.`,
    );
    expect(patchedMisnumbered).toContain(
      '## 1. Ringkasan Eksekutif\nAplikasi kasir UMKM ritel dengan target aktivasi >= 75%.',
    );
    expect(patchedMisnumbered).toContain(
      '## 3. Arsitektur Sistem & Tech Stack\nBackend dimigrasikan ke Go dan PostgreSQL 16.',
    );

    // 3. Sub-section-only patch (`### 2.2 ...`) updates ONLY 2.2 while keeping 2.1 and Sections 1, 3, 4 intact
    const patchedSubSection = applyPartialPrdCorrection(
      basePrd,
      `### 2.2 Daftar User Stories\n- **US-01**: Kasir mencatat pembayaran tunai & QRIS dinamis.\n- **US-02**: Supervisor membatalkan transaksi salah input.`,
    );
    expect(patchedSubSection).toContain('### 2.1 Alur Kasir\n1. Kasir memindai produk.');
    expect(patchedSubSection).toContain('QRIS dinamis');
    expect(patchedSubSection).toContain('US-02');
    expect(patchedSubSection).toContain('database MySQL 8.');
  });
});

describe('Dynamic AI Product Idea Suggestions (buildProductIdeaSuggestionPrompts & parseProductIdeaSuggestions)', () => {
  it('builds varied JSON-only prompts and passes previously seen ideas as exclusions', () => {
    const first = buildProductIdeaSuggestionPrompts({
      language: 'id',
      count: 3,
      seed: 101,
    });
    const second = buildProductIdeaSuggestionPrompts({
      language: 'id',
      count: 3,
      seed: 202,
      excludeNames: ['Logistik Dingin', 'Klinik Antre'],
    });

    expect(first.systemPrompt).toContain('JSON array');
    expect(first.userPrompt).not.toEqual(second.userPrompt);
    expect(second.userPrompt).toContain('Logistik Dingin');
    expect(second.userPrompt).toContain('Klinik Antre');
  });

  it('parses fenced JSON, normalizes platforms, and filters out previously shown ideas', () => {
    const aiResponse = `Berikut sarannya:
\`\`\`json
[
  {
    "name": "Logistik Dingin",
    "productName": "DinginPantau: Monitoring Suhu Armada Cold-Chain",
    "problemAndIdea": "Distributor obat sering gagal mendeteksi lonjakan suhu di boks pendingin truk saat pengiriman berlangsung. Aplikasi mencatat data sensor berkala dan mengirim peringatan dini sebelum muatan rusak.",
    "targetUsers": "Manajer Logistik, Sopir Armada",
    "platforms": ["Web App", "Platform Tidak Valid"],
    "keyFeatures": "Log suhu otomatis, peringatan batas suhu, bukti serah terima"
  },
  {
    "name": "Jadwal Teknisi",
    "productName": "TekniRoute: Penjadwalan Teknisi Lapangan",
    "problemAndIdea": "Koordinator servis AC dan mesin kantor kesulitan membagi rute teknisi sehingga kunjungan darurat sering terlambat. Sistem menyusun jadwal berdasarkan lokasi, keahlian, dan status suku cadang.",
    "targetUsers": "Dispatcher Servis, Teknisi Lapangan",
    "platforms": ["Mobile Responsive (PWA)", "Web App"],
    "keyFeatures": "Penugasan berbasis wilayah, checklist servis, laporan foto bukti kerja"
  }
]
\`\`\``;

    const firstOpen = parseProductIdeaSuggestions(aiResponse);
    expect(firstOpen).toHaveLength(2);
    expect(firstOpen[0].platforms).toEqual(['Web App']);
    expect(firstOpen[1].platforms).toEqual(['Mobile Responsive (PWA)', 'Web App']);

    // Second open excludes "Logistik Dingin", so only the fresh idea remains (including near-duplicate variations)
    const secondOpen = parseProductIdeaSuggestions(aiResponse, ['Pantau Logistik Dingin']);
    expect(secondOpen).toHaveLength(1);
    expect(secondOpen[0].name).toBe('Jadwal Teknisi');

    // Shuffle-bag domain deck yields non-repeating sectors across consecutive clicks
    const deck: string[] = [];
    const batch1 = drawUnusedIdeaDomains(deck, 3, 11);
    const batch2 = drawUnusedIdeaDomains(deck, 3, 22);
    const batch3 = drawUnusedIdeaDomains(deck, 3, 33);
    const uniqueAcrossBatches = new Set([...batch1, ...batch2, ...batch3]);
    expect(uniqueAcrossBatches.size).toBe(9);
  });

  it('auto-detects English vs Bahasa Indonesia for direct prompts and document refinements', () => {
    expect(
      detectPrdLanguage('Create a clinic appointment booking system with reminders'),
    ).toBe('en');
    expect(
      detectPrdLanguage('Buatkan sistem reservasi klinik gigi untuk pasien'),
    ).toBe('id');

    // Direct English prompt uses English system prompt & STRICT ENGLISH ONLY lock
    const directEn = buildDirectPromptPrdPrompts(
      'Build a warehouse stock tracking web application for regional distributors',
    );
    expect(directEn.systemPrompt).toContain('STRICT ENGLISH ONLY');
    expect(directEn.userPrompt).toContain('## 1. Summary and Requested Decision');

    // Refining an English document stays in English even if an Indonesian quick-action is clicked
    const englishDoc = `# FleetPulse\n\n## 1. Summary and Requested Decision\nThis system tracks delivery vehicles and cold-chain temperature alerts for regional distributors.\n\n## 2. Scope\nIn scope: live temperature alerts and dispatch scheduling.`;
    const refineEn = buildPrdRefinePrompts({
      currentContent: englishDoc,
      instruction: 'Tambahkan bab Strategi QA & Gerbang Rilis.',
      mode: 'append',
    });
    expect(refineEn.systemPrompt).toContain('STRICT ENGLISH ONLY');
    expect(refineEn.userPrompt).toContain('Write Section 3 directly');

    // Explicit instruction to translate/switch to English overrides Indonesian doc language
    const translateToEn = buildPrdRefinePrompts({
      currentContent: '# KasirKilat\n\n## 1. Ringkasan\nAplikasi kasir untuk toko ritel.',
      instruction: 'Ubah seluruh dokumen ke bahasa Inggris.',
      mode: 'rewrite',
    });
    expect(translateToEn.systemPrompt).toContain('STRICT ENGLISH ONLY');
  });

  it('capitalizes prompt titles cleanly and guarantees an H1 title heading inside the document', () => {
    expect(capitalizeFirstChar('aplikasi kasir toko')).toBe('Aplikasi kasir toko');
    expect(formatPrdTitle('sistem manajemen stok untuk UMKM')).toBe(
      'Sistem Manajemen Stok untuk UMKM',
    );
    expect(formatPrdTitle('TaskFlow: workspace manajemen sprint')).toBe(
      'TaskFlow: Workspace Manajemen Sprint',
    );

    // Document missing H1 gets `# <Formatted Title>` prepended
    const withoutH1 = '## 1. Ringkasan\nSistem pencatatan stok gudang.';
    expect(
      ensureDocumentTitleHeading(withoutH1, 'sistem pencatatan stok gudang'),
    ).toBe('# Sistem Pencatatan Stok Gudang\n\n## 1. Ringkasan\nSistem pencatatan stok gudang.');

    // Document with lowercase H1 gets capitalized cleanly
    const lowercaseH1 = '# aplikasi antrean klinik\n\n## 1. Ringkasan\nIsi dokumen.';
    expect(normalizePrdMarkdown(lowercaseH1)).toContain('# Aplikasi Antrean Klinik');

    // Editing document title syncs the H1 heading inside the document body
    expect(
      syncDocumentTitleInMarkdown(
        '# Judul Lama\n\n## 1. Ringkasan\nIsi.',
        'Aplikasi Baru',
      ),
    ).toBe('# Aplikasi Baru\n\n## 1. Ringkasan\nIsi.');
  });

  it('generates document-aware local Co-Pilot actions instead of static templates across domains and languages', () => {
    // Blank document produces no irrelevant refine chips
    expect(
      buildLocalContextualRefineActions({ title: 'Dokumen Tanpa Judul', content: '' }),
    ).toEqual([]);

    // Indonesian payment + RBAC document produces domain-specific suggestions & targeted section sharpen
    const qrisDoc = `# KasirKilat: Aplikasi POS UMKM
## 1. Ringkasan
KasirKilat membantu kasir dan pemilik toko menerima pembayaran QRIS secara cepat.
## 2. Alur Kerja Transaksi
Kasir memindai barang dan membuat kode QRIS untuk dibayar pembeli.`;

    const idActions = buildLocalContextualRefineActions({
      title: 'KasirKilat: Aplikasi POS UMKM',
      content: qrisDoc,
    });
    expect(idActions.length).toBeGreaterThanOrEqual(4);
    expect(idActions.some((a) => /QRIS|Pembayaran Gagal/i.test(a.label))).toBe(true);
    expect(
      idActions.some((a) => a.mode === 'correct' && a.label.includes('Bab 2')),
    ).toBe(true);

    // English document with API/sync generates English contextual chips
    const enDoc = `# FleetSync: Cold-Chain Dispatch
## 1. Summary
FleetSync connects drivers and dispatchers with offline sync and REST API telemetry.
## 2. Core Workflows
Drivers log temperature checkpoints while offline and sync automatically on reconnect.`;

    const enActions = buildLocalContextualRefineActions({
      title: 'FleetSync: Cold-Chain Dispatch',
      content: enDoc,
    });
    expect(enActions.length).toBeGreaterThanOrEqual(4);
    expect(enActions.some((a) => /API|Offline/i.test(a.label))).toBe(true);
    expect(
      enActions.some((a) => a.mode === 'correct' && a.label.includes('Sec 2')),
    ).toBe(true);
  });

  it('builds and parses on-demand AI Co-Pilot suggestions grounded in document outline and deduplicated against prior labels', () => {
    const doc = `# MediTrack: Klinik Gigi Digital
## 1. Ringkasan
Aplikasi reservasi pasien dan pencatatan rekam medis gigi.
## 2. Alur Pendaftaran Pasien
Pasien memilih jadwal dokter gigi dan menerima konfirmasi WhatsApp.`;

    const prompts = buildCopilotSuggestionPrompts({
      title: 'MediTrack: Klinik Gigi Digital',
      content: doc,
      summary: 'Aplikasi reservasi pasien klinik gigi',
      excludeLabels: ['+ Matriks Hak Akses Dokter'],
      count: 4,
    });
    expect(prompts.userPrompt).toContain('## 1. Ringkasan');
    expect(prompts.userPrompt).toContain('## 2. Alur Pendaftaran Pasien');
    expect(prompts.userPrompt).toContain('Matriks Hak Akses Dokter');
    expect(prompts.systemPrompt).toContain('JSON array');

    const rawAiReply = `\`\`\`json
[
  {
    "label": "+ Matriks Hak Akses Dokter",
    "mode": "append",
    "prompt": "Tambahkan matriks hak akses untuk dokter gigi dan resepsionis.",
    "reason": "Sudah pernah muncul sebelumnya."
  },
  {
    "label": "Alur Pembatalan & Reschedule Janji",
    "mode": "append",
    "prompt": "Tambahkan bab baru alur pembatalan dan penjadwalan ulang janji pasien termasuk batas waktu H-2.",
    "reason": "Belum ada aturan pembatalan janji."
  },
  {
    "label": "Pertajam Bab 2: Validasi Bentrok Jadwal",
    "mode": "correct",
    "prompt": "Perbaiki Bab 2 dengan menambahkan validasi bentrok kursi dokter dan kegagalan kirim notifikasi WhatsApp.",
    "reason": "Bab 2 belum menangani kondisi bentrok slot."
  }
]
\`\`\``;

    const parsed = parseCopilotRefineSuggestions(rawAiReply, [
      '+ Matriks Hak Akses Dokter',
    ]);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      label: '+ Alur Pembatalan & Reschedule Janji',
      mode: 'append',
      reason: 'Belum ada aturan pembatalan janji.',
    });
    expect(parsed[1]).toMatchObject({
      label: 'Pertajam Bab 2: Validasi Bentrok Jadwal',
      mode: 'correct',
    });
  });

  it('detects broader domains (scheduling, inventory, AI guardrails) and flags thin arbitrary sections by exact heading', () => {
    // Broad domain: scheduling + AI recommendation + WhatsApp notification
    const salonAiDoc = `# GlamourBook: Reservasi Salon Pintar
## 1. Ringkasan
Aplikasi booking kursi salon dengan rekomendasi gaya rambut berbasis AI dan pengingat WhatsApp.
## 2. Alur Pemesanan
Pelanggan memilih jadwal kapster dan mengonfirmasi reservasi.`;

    const salonActions = buildLocalContextualRefineActions({
      title: 'GlamourBook: Reservasi Salon Pintar',
      content: salonAiDoc,
    });
    expect(
      salonActions.some((a) => /Bentrok Jadwal|Reschedule/i.test(a.label)),
    ).toBe(true);
    expect(
      salonActions.some((a) => /Guardrail AI/i.test(a.label)),
    ).toBe(true);

    // Niche domain without predefined keywords: thin section gets targeted sharpen by exact title
    const nicheDoc = `# TambakNusa: Pemantauan Budidaya Udang
## 1. Ringkasan
Catatan operasional budidaya udang vaname untuk petambak mandiri.
## 2. Pengukuran Kualitas Air
Petambak mencatat kadar pH dan salinitas kolam setiap pagi.
## 3. Strategi QA & Kriteria Penerimaan
Pengujian dilakukan pada form pencatatan pH dengan skenario gagal input di luar rentang.`;

    const nicheActions = buildLocalContextualRefineActions({
      title: 'TambakNusa: Pemantauan Budidaya Udang',
      content: nicheDoc,
    });
    expect(
      nicheActions.some(
        (a) =>
          a.mode === 'correct' &&
          a.label.includes('Bab 2') &&
          /Pengukuran Kualitas/i.test(a.label),
      ),
    ).toBe(true);

    // AI Co-Pilot prompt annotates section depth & missing failure handling in outline
    const aiPrompt = buildCopilotSuggestionPrompts({
      title: 'TambakNusa: Pemantauan Budidaya Udang',
      content: nicheDoc,
    });
    expect(aiPrompt.userPrompt).toContain(
      '## 2. Pengukuran Kualitas Air (ringkas',
    );
    expect(aiPrompt.userPrompt).toContain('belum ada skenario gagal');
    expect(aiPrompt.systemPrompt).toContain('Logika Bisnis & Domain Produk');
    expect(aiPrompt.systemPrompt).toContain('Pengalaman Pengguna (UX)');
  });
});

describe('Suggestion Fast-Lane Routing (Groq Qwen 3.8 priority in Manual & Auto modes)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps high-TPM models first for documents while prioritizing Groq Qwen 3.8 for suggestions in both Auto and Manual modes', () => {
    expect(estimateRateLimits('groq', 'qwen/qwen3.8-27b')).toEqual({
      rpm: 30,
      tpm: 8_000,
    });

    const cachedModels = {
      gemini: [
        { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', family: 'gemini' as const },
      ],
      groq: [
        { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B', family: 'qwen' as const },
        { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B', family: 'qwen' as const },
        { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B', family: 'llama' as const },
      ],
    };

    const autoSettings = {
      ...DEFAULT_AI_SETTINGS,
      autoRoute: true,
      apiKeys: {
        ...DEFAULT_AI_SETTINGS.apiKeys,
        groq: 'gsk_test_key',
      },
    };

    // Document profile: Gemini (250k TPM) ranks ahead of Groq models
    const docCandidates = buildAvailableAiCandidates(autoSettings, {
      serverGeminiReady: true,
      cachedModels,
      taskProfile: 'document',
    });
    expect(docCandidates[0]).toEqual({
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash',
    });

    // Suggestion profile (Auto mode): Groq Qwen 3.8 ranks first, with fallback intact
    const autoSuggestionCandidates = buildAvailableAiCandidates(autoSettings, {
      serverGeminiReady: true,
      cachedModels,
      taskProfile: 'suggestion',
    });
    expect(autoSuggestionCandidates[0]).toEqual({
      providerId: 'groq',
      modelId: 'qwen/qwen3.8-27b',
    });
    expect(autoSuggestionCandidates[1]).toEqual({
      providerId: 'groq',
      modelId: 'qwen/qwen3-32b',
    });
    expect(autoSuggestionCandidates[2]).toEqual({
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash',
    });

    // Suggestion profile (Manual mode pinned to Gemini): STILL tries Groq Qwen 3.8 first, then manual Gemini
    const manualSettings = {
      ...autoSettings,
      autoRoute: false,
      activeProvider: 'gemini' as const,
      selectedModels: {
        ...DEFAULT_AI_SETTINGS.selectedModels,
        gemini: 'gemini-2.5-pro',
      },
    };
    const manualSuggestionCandidates = buildAvailableAiCandidates(manualSettings, {
      serverGeminiReady: true,
      cachedModels,
      taskProfile: 'suggestion',
    });
    expect(manualSuggestionCandidates.map((c) => `${c.providerId}:${c.modelId}`)).toEqual([
      'groq:qwen/qwen3.8-27b',
      'groq:qwen/qwen3-32b',
      'gemini:gemini-2.5-pro',
    ]);
  });

  it('auto-discovers Groq Qwen 3.8 in manual mode, disables thinking mode, and falls back to manual model on 429', async () => {
    const dispatchedRequests: Array<{ url: string; body?: Record<string, unknown> }> = [];
    let groqHits = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const parsedBody =
          typeof init?.body === 'string'
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : undefined;
        dispatchedRequests.push({ url, body: parsedBody });

        if (url === 'https://api.groq.com/openai/v1/models') {
          return new Response(
            JSON.stringify({
              data: [
                { id: 'llama-3.3-70b-versatile', active: true },
                { id: 'qwen/qwen3.8-27b', active: true },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (url === 'https://api.groq.com/openai/v1/chat/completions') {
          groqHits += 1;
          if (groqHits === 1) {
            // First test: verify reasoning_effort: 'none' and max_tokens succeed directly
            return new Response(
              JSON.stringify({
                choices: [{ message: { content: '[{"name":"Ide Cepat"}]' } }],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          // Second test: simulate Groq 429 TPM hit so manual fallback runs
          return new Response(
            JSON.stringify({ error: { message: 'TPM limit reached' } }),
            { status: 429, headers: { 'content-type': 'application/json' } },
          );
        }

        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '[{"name":"Ide Fallback"}]' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    const manualOpenRouterSettings = {
      ...DEFAULT_AI_SETTINGS,
      autoRoute: false,
      activeProvider: 'openrouter' as const,
      useLocalProxy: false,
      selectedModels: {
        ...DEFAULT_AI_SETTINGS.selectedModels,
        openrouter: 'deepseek/deepseek-chat-v3:free',
      },
      apiKeys: {
        ...DEFAULT_AI_SETTINGS.apiKeys,
        groq: 'gsk_test_key',
        openrouter: 'sk-or-test-key',
      },
    };

    // 1. Even in manual OpenRouter mode, suggestions auto-discover and use Groq Qwen 3.8 with reasoning_effort: 'none'
    const fastRes = await generateAiCompletionStream({
      settings: manualOpenRouterSettings,
      taskProfile: 'suggestion',
      systemPrompt: 'System',
      userPrompt: 'Buat 5 saran',
      callbacks: { onUpdate: () => {} },
    });
    expect(fastRes.providerId).toBe('groq');
    expect(fastRes.modelId).toBe('qwen/qwen3.8-27b');

    const groqChatCall = dispatchedRequests.find(
      (r) => r.url === 'https://api.groq.com/openai/v1/chat/completions',
    );
    expect(groqChatCall?.body?.reasoning_effort).toBe('none');
    expect(groqChatCall?.body?.max_tokens).toBe(1400);

    // 2. When Groq hits 429, suggestion seamlessly falls back to the manual OpenRouter model
    const fallbackRes = await generateAiCompletionStream({
      settings: manualOpenRouterSettings,
      taskProfile: 'suggestion',
      cachedModels: {
        groq: [{ id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8', family: 'qwen' }],
      },
      systemPrompt: 'System',
      userPrompt: 'Buat 5 saran',
      callbacks: { onUpdate: () => {} },
    });
    expect(fallbackRes.providerId).toBe('openrouter');
    expect(fallbackRes.modelId).toBe('deepseek/deepseek-chat-v3:free');
  });
});
