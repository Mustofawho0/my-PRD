import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_SETTINGS } from '../config/aiProviders';
import { generateAiCompletionStream } from '../services/aiClient';
import {
  buildDirectPromptPrdPrompts,
  buildPrdGenerationPrompts,
  buildPrdRefinePrompts,
  QUICK_REFINE_ACTIONS,
  withoutPmpromptPractices,
} from '../services/prdPrompts';
import {
  compressPrdContextLongLLMLingua,
  compressPromptPairForBudget,
  compressTextLLMLingua,
  containsRawSecretMaterial,
  estimateTokenCount,
} from '../utils/llmlinguaCompressor';
import { countH2Sections } from '../utils/prdNormalizer';

describe('LLMLingua × Caveman Hybrid Prompt Compressor & yysun/project-manager Prompts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('prunes low-entropy filler phrases while preserving digits, IDs, negations, paths, and JSON code blocks', () => {
    const verboseText = `Mohon bantuannya untuk memperhatikan bahwa sebuah sistem pembayaran kasir tersebut sangat membutuhkan proses validasi stok otomatis dengan tujuan untuk mencegah selisih transaksi pada gudang utama.
Pada dasarnya, dalam hal ini pengguna tidak boleh menghapus tiket FR-01 maupun US-02 tanpa otorisasi supervisor pada file ./src/services/orderValidator.ts dengan batas latensi p95 < 250 ms dan rasio sukses >= 99.5%.


\`\`\`json
{
  "endpoint": "POST /api/v1/orders",
  "expectedStatus": 201
}
\`\`\`

It is important to note that the background worker must never drop webhook retries in order to maintain SLA 99.9% on https://api.example.com/v1/webhooks.`;

    const res = compressTextLLMLingua(verboseText, {
      cavemanLevel: 'full',
      forceReserveDigit: true,
      forceTokens: ['supervisor'],
    });

    expect(res.compressedTokens).toBeLessThan(res.originTokens);
    expect(res.savedTokens).toBeGreaterThan(12);
    expect(res.ratio).toBeLessThan(1);

    // Ceremony, pleasantries & low-entropy filler removed
    expect(res.compressedPrompt.toLowerCase()).not.toContain('mohon bantuannya untuk');
    expect(res.compressedPrompt.toLowerCase()).not.toContain('pada dasarnya');
    expect(res.compressedPrompt.toLowerCase()).not.toContain('it is important to note that');
    expect(res.compressedPrompt.toLowerCase()).not.toContain('in order to');

    // Digits, metrics, requirement IDs, and custom forceTokens preserved 100%
    expect(res.compressedPrompt).toContain('FR-01');
    expect(res.compressedPrompt).toContain('US-02');
    expect(res.compressedPrompt).toContain('250');
    expect(res.compressedPrompt).toContain('99.5%');
    expect(res.compressedPrompt).toContain('99.9%');
    expect(res.compressedPrompt).toContain('supervisor');

    // Negations and constraints preserved 100%
    expect(res.compressedPrompt).toContain('tidak');
    expect(res.compressedPrompt).toContain('tanpa');
    expect(res.compressedPrompt).toContain('must');
    expect(res.compressedPrompt).toContain('never');

    // Atomic spans (JSON code block, POSIX file path & URL) untouched
    expect(res.compressedPrompt).toContain(
      '```json\n{\n  "endpoint": "POST /api/v1/orders",\n  "expectedStatus": 201\n}\n```',
    );
    expect(res.compressedPrompt).toContain('./src/services/orderValidator.ts');
    expect(res.compressedPrompt).toContain('https://api.example.com/v1/webhooks');
  });

  it('enforces Caveman lite > full > ultra progressive compression tiers and preserves YAML frontmatter', () => {
    const docWithFrontmatter = `---
name: sample-doc
version: 1.2.0
---
Please kindly note that the authentication service is really responsible for the session token validation that is generally executed in the background worker in order to protect the customer account.`;

    const lite = compressTextLLMLingua(docWithFrontmatter, { cavemanLevel: 'lite' });
    const full = compressTextLLMLingua(docWithFrontmatter, { cavemanLevel: 'full' });
    const ultra = compressTextLLMLingua(docWithFrontmatter, { cavemanLevel: 'ultra' });

    for (const variant of [lite, full, ultra]) {
      expect(variant.compressedPrompt.startsWith('---\nname: sample-doc\nversion: 1.2.0\n---\n')).toBe(
        true,
      );
    }

    expect(lite.compressedTokens).toBeLessThan(lite.originTokens);
    expect(full.compressedTokens).toBeLessThan(lite.compressedTokens);
    expect(ultra.compressedTokens).toBeLessThan(full.compressedTokens);
  });

  it('refuses to mutate raw secrets, .env credentials, or private keys (caveman-compress safety refusal)', () => {
    const envSecret = 'GEMINI_API_KEY=AIzaSyDummySecretValueForUnitTesting123456\nNote: the key is active.';
    expect(containsRawSecretMaterial(envSecret)).toBe(true);

    const res = compressTextLLMLingua(envSecret, { cavemanLevel: 'ultra' });
    expect(res.skippedReason).toBe('secret_detected');
    expect(res.compressedPrompt).toBe(envSecret);
    expect(res.savedTokens).toBe(0);
  });

  it('applies LongLLMLingua question-aware section compression in append mode while keeping all H2 headings', () => {
    const longParagraph = (topic: string) =>
      Array.from(
        { length: 8 },
        (_, idx) =>
          `Perlu diketahui bahwa pada bagian ${topic} tahap ${idx + 1}, sebuah proses operasional tersebut secara umum dijalankan oleh petugas lapangan dengan berbagai catatan administrasi tambahan yang cukup panjang dalam sistem internal.`,
      ).join(' ');

    const multiSectionPrd = `# Sistem Manajemen Gudang Terpadu

## 1. Ringkasan Eksekutif, Objectives & Key Results (OKR)
Target efisiensi pemrosesan barang naik dari 60% ke >= 90% pada Q3 2026. ${longParagraph('ringkasan')}

## 2. Latar Belakang, Why Now & Masalah
${longParagraph('latar belakang manual')}

## 3. Segmen Pengguna (JTBD) & Value Proposition
${longParagraph('profil staf gudang')}

## 4. Alur Bisnis & User Stories
- **US-01**: Admin memindai barcode palet dalam < 2 detik. ${longParagraph('alur barcode')}

## 5. Arsitektur Sistem, Database & Endpoint REST API
Layanan backend memakai PostgreSQL 16 dan Redis cache untuk endpoint \`POST /api/inventory/sync\` dengan batas SLA p95 < 180 ms (FR-04). ${longParagraph('integrasi database dan rest api')}

## 6. Outcome Roadmap & Pre-Mortem Risiko
${longParagraph('jadwal rilis bertahap')}`;

    const compressed = compressPrdContextLongLLMLingua({
      currentContent: multiSectionPrd,
      instruction:
        'Tambahkan bab spesifikasi detail skema tabel database SQL dan kontrak endpoint REST API beserta kode status error.',
      mode: 'append',
      targetTokenBudget: 420,
    });

    expect(compressed.compressedTokens).toBeLessThan(compressed.originTokens);
    expect(countH2Sections(compressed.compressedPrompt)).toBe(6);
    expect(compressed.compressedPrompt).toContain('## 1. Ringkasan Eksekutif, Objectives & Key Results (OKR)');
    expect(compressed.compressedPrompt).toContain('## 5. Arsitektur Sistem, Database & Endpoint REST API');
    expect(compressed.compressedPrompt).toContain('## 6. Outcome Roadmap & Pre-Mortem Risiko');

    expect(compressed.compressedPrompt).toContain('PostgreSQL 16');
    expect(compressed.compressedPrompt).toContain('`POST /api/inventory/sync`');
    expect(compressed.compressedPrompt).toContain('180 ms');
    expect(compressed.compressedPrompt).toContain('FR-04');
  });

  it('embeds yysun/project-manager (brd-writer + project-manager + test-manager) + LLMLingua × Caveman rules in text-only prompts and quick actions', () => {
    const genId = buildPrdGenerationPrompts({
      productName: 'KasirKilat',
      problemAndIdea: 'Aplikasi kasir toko kelontong offline-first dengan sinkronisasi stok otomatis.',
      targetUsers: 'Pemilik warung',
      platforms: ['Web App'],
      keyFeatures: 'Scan barcode, laporan harian',
      depth: 'standard',
      language: 'id',
    });
    expect(genId.systemPrompt).toContain('YYSUN/PROJECT-MANAGER');
    expect(genId.systemPrompt).toContain('brd-writer');
    expect(genId.systemPrompt).toContain('project-manager');
    expect(genId.systemPrompt).toContain('test-manager');
    expect(genId.systemPrompt).toContain('LLMLINGUA x CAVEMAN LITE');
    expect(genId.systemPrompt).toContain('MURNI TEKS & TABEL');
    expect(genId.systemPrompt).toContain('JANGAN MENGARANG FAKTA ATAU ANGKA');
    expect(genId.systemPrompt).toContain('WAJIB 100% BAHASA INDONESIA BAKU');
    expect(genId.systemPrompt).toContain('Pemahaman & Keselarasan Tech Stack');
    expect(genId.systemPrompt).not.toContain('PM-EXECUTION');
    expect(genId.systemPrompt).not.toContain('PHURYN');
    expect(genId.systemPrompt).not.toContain('Paper Tigers');
    expect(genId.userPrompt).toContain('Keputusan Terbuka & Asumsi');
    expect(genId.userPrompt).toContain('Rencana Pengiriman, Ketergantungan & Risiko');

    const genEn = buildPrdGenerationPrompts({
      productName: 'SwiftPOS',
      problemAndIdea: 'Offline-first point of sale web app with automatic recipe inventory deduction.',
      targetUsers: 'Store managers',
      platforms: ['Web App'],
      keyFeatures: 'Barcode checkout',
      depth: 'lean',
      language: 'en',
    });
    expect(genEn.systemPrompt).toContain('YYSUN/PROJECT-MANAGER FRAMEWORK');
    expect(genEn.systemPrompt).toContain('LLMLINGUA x CAVEMAN LITE');
    expect(genEn.systemPrompt).toContain('STRICTLY TEXT & TABLES ONLY');
    expect(genEn.systemPrompt).toContain('NEVER FABRICATE FACTS OR METRICS');
    expect(genEn.userPrompt).toContain('Brief document structure');
    expect(genEn.userPrompt).toContain('Open Decisions and Assumptions');

    const direct = buildDirectPromptPrdPrompts('Aplikasi manajemen jadwal dokter klinik');
    expect(direct.systemPrompt).toContain('YYSUN/PROJECT-MANAGER');
    expect(direct.systemPrompt).toContain('LLMLINGUA x CAVEMAN LITE');

    for (const prompt of [genId.systemPrompt, direct.systemPrompt]) {
      expect(prompt).toContain('PRAKTIK PRODUCT MANAGEMENT PMPROMPT');
      expect(prompt).toContain('Saat [situasi], saya ingin [motivasi], agar [hasil]');
      expect(prompt).toContain('Terhambat');
    }
    expect(genEn.systemPrompt).toContain('PMPROMPT PRODUCT MANAGEMENT PRACTICES');
    expect(genEn.systemPrompt).toContain('Ready with Caveats');

    // Low-TPM models drop only this block and keep every core rule within budget.
    const coreOnly = withoutPmpromptPractices(genId.systemPrompt);
    expect(coreOnly).not.toContain('PMPROMPT');
    expect(coreOnly).toContain('YYSUN/PROJECT-MANAGER');
    expect(
      estimateTokenCount(coreOnly) + estimateTokenCount(genId.userPrompt),
    ).toBeLessThanOrEqual(Math.floor(6000 * 0.52));

    const actionIds = QUICK_REFINE_ACTIONS.map((a) => a.id);
    expect(actionIds).toContain('business_flow');
    expect(actionIds).toContain('delivery_plan');
    expect(actionIds).toContain('acceptance_qa');
    expect(actionIds).toContain('risk_impact');
    expect(actionIds).toContain('review_assessment');
  });

  it('adapts prompt pair token size automatically when dispatching to a low-TPM model (Groq 6k TPM)', async () => {
    const hugeContext = Array.from(
      { length: 45 },
      (_, i) =>
        `## ${i + 1}. Bagian Modul Operasional ${i + 1}\nPerlu diketahui bahwa sebuah layanan modul ${i + 1} tersebut sangat bergantung pada proses sinkronisasi data transaksi harian dalam rangka untuk menjaga konsistensi laporan cabang regional dengan target SLA < ${100 + i} ms.`,
    ).join('\n\n');

    const { systemPrompt, userPrompt } = buildPrdRefinePrompts({
      currentContent: `# Enterprise ERP\n\n${hugeContext}`,
      instruction: 'Revisi dan rapikan seluruh spesifikasi modul di atas.',
      mode: 'rewrite',
    });

    const rawCombinedTokens =
      estimateTokenCount(systemPrompt) + estimateTokenCount(userPrompt);
    expect(rawCombinedTokens).toBeGreaterThan(3200);

    const budgeted = compressPromptPairForBudget({
      systemPrompt,
      userPrompt,
      maxInputTokens: 3120,
    });
    expect(budgeted.wasCompressed).toBe(true);
    expect(budgeted.compressedTokens).toBeLessThan(budgeted.originTokens);

    let capturedBody = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = String(init?.body ?? '');
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '# Enterprise ERP\n\n## 1. Ringkasan\nBerhasil direvisi.',
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    await generateAiCompletionStream({
      settings: {
        ...DEFAULT_AI_SETTINGS,
        autoRoute: false,
        activeProvider: 'groq',
        useLocalProxy: false,
        selectedModels: {
          ...DEFAULT_AI_SETTINGS.selectedModels,
          groq: 'qwen/qwen3-32b',
        },
        apiKeys: {
          ...DEFAULT_AI_SETTINGS.apiKeys,
          groq: 'gsk_test_budget_key',
        },
      },
      cachedModels: {
        groq: [{ id: 'qwen/qwen3-32b', label: 'Qwen 3 32B', family: 'qwen' }],
      },
      systemPrompt,
      userPrompt,
      callbacks: {
        onUpdate: () => {},
      },
    });

    const parsedPayload = JSON.parse(capturedBody) as {
      messages: Array<{ role: string; content: string }>;
    };
    const sentSys = parsedPayload.messages[0]?.content ?? '';
    const sentUsr = parsedPayload.messages[1]?.content ?? '';
    const sentTokens = estimateTokenCount(sentSys) + estimateTokenCount(sentUsr);

    expect(sentTokens).toBeLessThan(rawCombinedTokens);
  });
});
