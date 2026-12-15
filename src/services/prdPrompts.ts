import type { PrdDepth, PrdWizardInput } from '../types/prd';
import {
  compressPrdContextLongLLMLingua,
  compressTextLLMLingua,
} from '../utils/llmlinguaCompressor';
import { countH2Sections } from '../utils/prdNormalizer';

/**
 * Core writing style & anti-slop discipline adapted from `yysun/project-manager`
 * (`brd-writer`: write like an experienced colleague, conclusion first, direct & concrete,
 * no fabricated metrics, no filler buzzwords, text & tables only).
 */
const WRITING_STYLE_RULES_ID = `
ATURAN GAYA PENULISAN & KEDALAMAN TEKS (BRD-WRITER / YYSUN/PROJECT-MANAGER, WAJIB):
1. Tulis seperti rekan kerja produk & engineering yang berpengalaman, bukan generator template. Letakkan kesimpulan, keputusan yang diminta, atau tindakan utama di bagian paling awal.
2. Langsung ke fakta, keputusan, kebutuhan, batasan, antarmuka, contoh aturan, dan skenario gagal. Dilarang memakai pembuka klise ("Di era digital...", "Dalam lanskap bisnis saat ini..."), kata sifat promosi ("revolusioner", "komprehensif", "seamless", "robust", "holistic", "cutting-edge", "leverage", "empower"), ungkapan pengisi ("penting untuk dicatat", "pada intinya"), atau kontras "bukan sekadar X, melainkan Y".
3. JANGAN MENGARANG FAKTA ATAU ANGKA: Jangan mengarang persentase target, baseline, target latensi, kebijakan, persetujuan, nama kolom sistem, atau tenggat waktu hanya agar dokumen tampak lengkap. Jika angka/ambang belum tersedia di brief, catat secara eksplisit di bagian Keputusan Terbuka atau Asumsi (beserta dampak jika keliru).
4. JANGAN TERLALU SINGKAT: Setiap alur kerja bisnis, alur pengguna, interaksi sistem, dan kebutuhan utama wajib dijelaskan secara utuh dalam teks aktif (2 sampai 4 kalimat per tahap) mencakup pelaku spesifik, urutan normal yang dialami pengguna, aturan validasi/izin, serta perilaku saat gagal atau pengecualian.
5. MURNI TEKS & TABEL: Dilarang membuat blok kode diagram visual dalam format apa pun. Sajikan alur kerja, perbandingan kondisi saat ini vs usulan, tabel keputusan aturan bisnis, rencana delivery, dan cakupan uji melalui daftar bernomor dan tabel Markdown yang ringkas.
6. Satu ide di satu tempat: jangan mengulang ringkasan sebagai tujuan, nilai bisnis, manfaat, dan kesimpulan. Jangan meninggalkan baris placeholder, judul kosong, "TBD", tanda pisah panjang em-dash (—), sapaan/penutup chatbot, atau narasi tentang proses penulisan.
7. PENOMORAN KETAT: Setiap bab utama wajib bernomor urut "## 1. ...", "## 2. ...", "## 3. ..." tanpa lompat atau ganda. Sub-bab mengikuti bab induk ("### 1.1 ...", "### 4.1 ..."). Daftar bernomor wajib urut "1.", "2.", "3.".
`;

const WRITING_STYLE_RULES_EN = `
WRITING STYLE & TEXT-ONLY DEPTH RULES (BRD-WRITER / YYSUN/PROJECT-MANAGER, MANDATORY):
1. Write like an experienced product and engineering colleague, not a template filler or content generator. Put the conclusion, decision, or requested action first.
2. Prefer concrete decisions, requirements, constraints, interfaces, examples, and failure cases over explanatory fluff. Never use throat-clearing openers ("In today's fast-paced digital landscape..."), buzzwords ("revolutionary", "comprehensive", "seamless", "robust", "holistic", "cutting-edge", "leverage", "empower"), filler phrases ("it is important to note", "at its core"), or "not just X, but Y" contrasts.
3. NEVER FABRICATE FACTS OR METRICS: Never invent percentages, baselines, latency targets, adoption goals, policies, approvals, field names, or deadlines to make the document look complete. When evidence or thresholds are missing from the brief, record them explicitly under Open Decisions or labeled Assumptions (with impact if false).
4. DO NOT BE OVERLY BRIEF: Explain each business workflow, user journey, service interaction, and requirement thoroughly in active prose (2 to 4 full sentences per step) naming concrete actors, normal user order, permissions/validation rules, and exception or failure behavior.
5. STRICTLY TEXT & TABLES ONLY: Never output visual diagram code blocks of any kind. Express workflows, current-vs-proposed comparisons, business rule decision tables, delivery tasks, and QA coverage strictly through numbered prose and compact Markdown tables.
6. Keep one idea in one place: do not repeat the summary as objectives, business value, benefits, and a conclusion. Never leave placeholder rows, empty headings, "TBD", em-dashes (—), chatbot greetings/sign-offs, or narration about the drafting process.
7. STRICT NUMBERING: Number top-level sections sequentially "## 1. ...", "## 2. ...", "## 3. ..." with no skipped or repeated numbers. Number sub-sections to match their parent ("### 1.1 ...", "### 4.1 ..."). Keep ordered lists sequential ("1.", "2.", "3.").
`;

/**
 * Delivery, requirements, and risk-based QA principles adapted from `yysun/project-manager`
 * (`brd-writer`, `project-manager`, and `test-manager`).
 */
const YYSUN_PM_PRINCIPLES_ID = `
KERANGKA KERJA YYSUN/PROJECT-MANAGER (BRD-WRITER + PROJECT-MANAGER + TEST-MANAGER, WAJIB):
1. Pemisahan Fakta, Asumsi, Rekomendasi & Keputusan Terbuka (brd-writer): bedakan tegas fakta dari brief, rekomendasi yang didukung alasan, asumsi berlabel (dengan impact_if_false), dan Keputusan Terbuka (owner bila diketahui, kenapa penting, rekomendasi). Jangan pernah menyajikan asumsi sebagai kebutuhan yang sudah disepakati.
2. Kebutuhan Berbasis Alur Kerja & Outcome (brd-writer): kelompokkan kebutuhan berdasarkan alur kerja pengguna atau kapabilitas bisnis (bukan taksonomi template kaku). Pisahkan hasil yang diwajibkan (required outcome) dari saran implementasi teknis; beri ID stabil (REQ-01 dst.) bila diperlukan untuk pelacakan, persetujuan, atau pengujian.
3. Dekomposisi Delivery & Dependensi Nyata (project-manager): pecah rencana kerja menjadi tugas berorientasi outcome yang dapat diverifikasi secara mandiri (bukan label aktivitas seperti "backend/frontend/testing"). Deklarasikan dependensi (depends_on / blocks) HANYA bila satu outcome benar-benar menghalangi dimulainya outcome lain; catat risiko dengan pemicu (trigger) spesifik, mitigasi, dan pemilik (owner).
4. Verifikasi & QA Berbasis Risiko (test-manager): tulis kriteria penerimaan sebagai hasil yang dapat diamati (observable outcomes) mencakup alur normal, alur gagal penting, serta batas peran/state (gunakan Gherkin hanya bila membuat aturan stateful jauh lebih jelas). Pilih level uji terkecil yang mampu membuktikan risiko, bedakan status kesiapan dari hasil eksekusi, dan wajibkan bukti teramati sebelum dinyatakan selesai (done).
5. Integritas Bukti & Penilaian (project-manager): progres, kesiapan rilis, dan penyelesaian tidak boleh didasarkan pada klaim sepihak atau sekadar keberadaan artefak; pisahkan fakta terverifikasi dari hal yang masih unknown.
`;

const YYSUN_PM_PRINCIPLES_EN = `
YYSUN/PROJECT-MANAGER FRAMEWORK (BRD-WRITER + PROJECT-MANAGER + TEST-MANAGER, MANDATORY):
1. Separate Facts, Assumptions, Recommendations & Open Decisions (brd-writer): strictly distinguish known facts from the brief, evidence-backed recommendations, labeled assumptions (with impact_if_false), and Open Decisions (owner when known, why it matters, recommendation). Never present an inference as an agreed requirement.
2. Workflow-Grouped Requirements & Outcome Boundary (brd-writer): group requirements by user workflow or business capability rather than generic template taxonomies. Separate required business outcomes from suggested technical implementation; assign stable IDs (REQ-01, etc.) when individual referencing, approval, or traceability is warranted.
3. Outcome-Based Delivery & Real Gating Dependencies (project-manager): decompose delivery work into independently verifiable outcomes rather than activity slices ("backend/frontend/testing"). Declare dependencies (depends_on / blocks) ONLY when one task genuinely cannot start without another finishing; log risks with a concrete trigger, mitigation, and owner.
4. Observable Acceptance & Risk-Based QA (test-manager): write acceptance criteria as observable outcomes covering happy paths, critical failure paths, and role/state boundaries (use Gherkin only when Given/When/Then genuinely clarifies stateful rules). Match test levels to the smallest level that proves each risk, separate readiness from execution result, and require observable evidence before marking done.
5. Evidence-Backed Discipline (project-manager): never claim completion, readiness, or schedule precision without supporting evidence; keep unverified items explicitly marked unknown or open.
`;

/**
 * Hybrid token-efficiency rules combining Microsoft LLMLingua information density
 * with Caveman Lite for crisp, non-truncated specifications.
 */
const LLMLINGUA_CAVEMAN_RULES_ID = `
PRINSIP EFISIENSI TOKEN LLMLINGUA x CAVEMAN LITE (PADAT FAKTA & ANTI-TERPOTONG, WAJIB):
1. Pola kalimat padat langsung ke inti: [Aktor/Komponen] [Aksi/Validasi] [Hasil/Batasan]. Hapus basa-basi, hedging ("mungkin sebaiknya"), dan kalimat berputar.
2. Gunakan kata kerja lugas ("memvalidasi" bukan "melakukan proses validasi terhadap") sambil mempertahankan penjelasan 2-4 kalimat utuh per tahapan alur kerja/fitur.
3. Pertahankan 100% jangkar presisi (ID REQ-01/T-01/TC-01, angka dari brief, batasan izin, path API, dan kata negasi/pengecualian).
4. Satu fakta satu kali: rujuk langsung ID terkait (misal "mengacu REQ-02") agar seluruh bab tuntas tanpa terpotong batas token.
`;

const LLMLINGUA_CAVEMAN_RULES_EN = `
LLMLINGUA x CAVEMAN LITE TOKEN EFFICIENCY PRINCIPLES (HIGH-DENSITY & ANTI-TRUNCATION, MANDATORY):
1. Direct sentence pattern: [Actor/Component] [Action/Validation] [Outcome/Constraint]. Strip ceremony, hedging ("might be worth"), and circular phrasing.
2. Use terse verbs ("validate" not "perform a validation process on") while preserving complete 2-4 sentence operational explanations per workflow stage/feature.
3. Preserve 100% of precision anchors (IDs like REQ-01/T-01/TC-01, brief numbers, permission bounds, API paths, and negations/exceptions).
4. State each fact once: cross-reference IDs directly (e.g., "see REQ-02") so token budget completes every section without truncation.
`;

/**
 * Maps PrdDepth (`lean` | `standard` | `enterprise`) to `brd-writer` document sizes
 * (`Brief` | `Standard` | `Controlled`) integrated with `project-manager` & `test-manager`.
 */
function getDepthOutline(depth: PrdDepth, lang: 'id' | 'en'): string {
  if (lang === 'en') {
    if (depth === 'lean') {
      return `Use this exact sequential Brief document structure (pure text & Markdown tables, zero diagram blocks):
## 1. Summary and Requested Decision (2-3 short paragraphs: problem, intended change, who benefits, and the decision requested)
## 2. Why This Matters (current workflow situation grounded in brief evidence: observable cost, risk, user difficulty, or missed opportunity)
## 3. Outcome and Success (desired business outcome before features; state measurable criteria only if grounded in the brief, otherwise note what baseline/target remains open)
## 4. Scope (concise In Scope and Out of Scope lists preventing misunderstanding; keep future ideas separate)
## 5. Requirements and Business Workflow (group by user workflow/capability: open with 2-3 sentence context, write each workflow stage as a numbered step with bold title and 2-3 full sentences covering actors, normal user order, validation/permissions, and failure handling; separate required outcome from suggested implementation)
## 6. Acceptance Criteria (short list of observable outcomes covering happy path, key failure paths, and role/state boundaries)
## 7. Open Decisions and Assumptions (unresolved points that change scope/behavior/release readiness with owner when known, why it matters, recommendation, plus labeled assumptions with impact_if_false)`;
    }

    if (depth === 'enterprise') {
      return `Use this exact sequential Controlled document structure (pure text & Markdown tables, zero diagram blocks):
## 1. Executive Summary, Requested Decision and Approvals (problem, intended change, beneficiaries, formal decision/approvals needed)
## 2. Why This Matters and Current vs Proposed State (evidence-based problem context plus compact Current vs Proposed comparison table)
## 3. Outcome and Success Criteria (desired business outcomes; use only evidence-backed baselines/targets or explicitly mark unestablished thresholds as open decisions)
## 4. Scope and Boundaries (In Scope, Out of Scope, and future ideas kept strictly separate from committed scope)
## 5. Requirements and Business Workflows (stable IDs REQ-01+, grouped by user workflow/business capability: opening context paragraph + numbered steps of 2-4 full sentences each covering user order, permissions, validation, exceptions, and failure recovery; distinguish required outcomes from suggested implementation)
## 6. Business Rules, Data Inventory and System Interfaces (compact decision tables/formulas where helpful, data compatibility/migration rules grounded in brief, system/API ownership, dependencies, and data sensitivity)
## 7. Non-Functional Requirements and Operational Constraints (relevant accessibility, performance, privacy, security, reliability, and operational constraints; mark unverified thresholds as open rather than inventing numbers)
## 8. Acceptance Criteria, Risk-Based QA Strategy and Release Gate (observable acceptance criteria, test-manager risk-based test levels, entry/exit criteria, evidence requirements, defect triage rules, and release gate boundaries)
## 9. Delivery Plan, Dependencies, Risks and Traceability (project-manager outcome-based tasks with stable IDs T-01+, independently verifiable criteria, real gating depends_on/blocks dependencies, critical-path/parallelism notes, prioritized risks with trigger + mitigation + owner, and REQ-to-Task/Test traceability table)
## 10. Open Decisions, Assumptions and Change Control (unresolved decisions with owner, why it matters, and recommendation; assumptions with impact_if_false; change impact & re-verification triggers)`;
    }

    return `Use this exact sequential Standard document structure (pure text & Markdown tables, zero diagram blocks):
## 1. Summary and Requested Decision (2-3 short paragraphs: problem, intended change, who benefits, and requested decision)
## 2. Why This Matters and Current vs Proposed State (current workflow pain grounded in available evidence + compact Current vs Proposed table)
## 3. Outcome and Success Criteria (desired business outcomes before features; state measurable targets only when grounded in the brief, otherwise flag missing baselines/targets as Open Decisions)
## 4. Scope (concise In Scope, Out of Scope, and separate Future Ideas)
## 5. Requirements and Business Workflows (group by user workflow/business capability with stable IDs REQ-01+: start with 2-3 sentence context, write each workflow stage as a detailed numbered step with bold title and 2-4 full sentences covering user order, business rules, permissions, validation, and failure recovery; keep required outcomes distinct from suggested implementation)
## 6. Business Rules, Data and System Interfaces (decision tables/examples for interacting rules, data rules, external system/API ownership, dependencies, data sensitivity, and relevant non-functional constraints)
## 7. Acceptance Criteria and Risk-Based Verification (observable acceptance outcomes covering happy paths, critical failure paths, and role/state boundaries, paired with test-manager risk-based verification levels and required evidence)
## 8. Delivery Plan, Dependencies and Risks (project-manager outcome-based tasks T-01+ that are independently verifiable, real gating dependencies only, prioritized risks with concrete trigger, mitigation, and owner)
## 9. Open Decisions and Assumptions (unresolved decisions with owner when known, why it matters, and recommendation; labeled assumptions with impact_if_false)`;
  }

  // Bahasa Indonesia outlines based on yysun/project-manager (brd-writer + project-manager + test-manager)
  if (depth === 'lean') {
    return `Gunakan urutan bab bernomor format Brief (brd-writer) berikut secara persis melalui teks & tabel Markdown (tanpa blok kode diagram apa pun):
## 1. Ringkasan & Keputusan yang Diminta (2-3 paragraf singkat: masalah inti, perubahan yang diusulkan, pihak yang diuntungkan, dan keputusan yang dibutuhkan)
## 2. Mengapa Ini Penting (kondisi alur kerja saat ini berdasarkan informasi brief: biaya, risiko, hambatan pengguna, atau peluang yang terlewat)
## 3. Target Outcome & Kriteria Keberhasilan (hasil bisnis yang diinginkan sebelum daftar fitur; tulis metrik terukur hanya jika ada dasar dari brief, jika belum ada catat sebagai keputusan terbuka tanpa mengarang angka)
## 4. Ruang Lingkup (daftar ringkas In Scope dan Out of Scope yang mencegah salah paham; pisahkan ide masa depan dari komitmen saat ini)
## 5. Kebutuhan & Alur Kerja Utama (kelompokkan per alur kerja pengguna/kapabilitas bisnis: awali paragraf pengantar 2-3 kalimat, lalu jabarkan tiap tahap dalam daftar bernomor berjudul tebal berisi 2-3 kalimat utuh mencakup urutan normal pengguna, validasi/izin, dan perilaku gagal; pisahkan hasil wajib dari saran implementasi)
## 6. Kriteria Penerimaan (daftar ringkas hasil yang dapat diamati mencakup alur normal, alur gagal penting, serta perbedaan peran/state)
## 7. Keputusan Terbuka & Asumsi (poin belum diputuskan yang memengaruhi ruang lingkup/perilaku/kesiapan rilis beserta owner bila diketahui, alasan pentingnya, rekomendasi, serta daftar asumsi dengan impact_if_false)`;
  }

  if (depth === 'enterprise') {
    return `Gunakan urutan bab bernomor format Controlled (brd-writer + project-manager + test-manager) berikut secara persis melalui teks & tabel Markdown (tanpa blok kode diagram apa pun):
## 1. Ringkasan Eksekutif, Keputusan & Persetujuan (masalah inti, perubahan yang diusulkan, penerima manfaat, dan persetujuan formal yang diperlukan)
## 2. Mengapa Ini Penting & Perbandingan Kondisi Saat Ini vs Usulan (konteks bukti saat ini dilengkapi tabel ringkas Kondisi Saat Ini vs Usulan)
## 3. Target Outcome & Kriteria Keberhasilan (hasil bisnis yang diharapkan; gunakan baseline/target berbasis brief atau catat ambang yang belum disepakati sebagai Keputusan Terbuka tanpa mengarang angka)
## 4. Ruang Lingkup & Batasan (In Scope, Out of Scope, serta ide masa depan yang dipisahkan dari komitmen rilis)
## 5. Kebutuhan & Alur Kerja Bisnis (ID stabil REQ-01 dst., dikelompokkan per alur kerja/kapabilitas: paragraf pengantar + langkah bernomor 2-4 kalimat utuh per tahap mencakup urutan pengguna, aturan bisnis, izin akses, validasi, pengecualian, dan pemulihan gagal; bedakan hasil wajib dari saran implementasi)
## 6. Aturan Bisnis, Inventaris Data & Antarmuka Sistem (tabel keputusan/rumus bila perlu, aturan data & migrasi berbasis bukti, kepemilikan API/sistem, dependensi, dan sensitivitas data)
## 7. Kebutuhan Non-Fungsional & Batasan Operasional (aksesibilitas, performa, privasi, keamanan, keandalan yang relevan; tandai ambang yang belum ditetapkan sebagai terbuka, jangan mengarang angka)
## 8. Kriteria Penerimaan, Strategi QA Berbasis Risiko & Release Gate (kriteria penerimaan teramati, level uji test-manager sesuai risiko, kriteria entry/exit, bukti wajib per pengujian, aturan triase defect, dan batas keputusan rilis)
## 9. Rencana Delivery, Dependensi, Risiko & Traceability (tugas berorientasi outcome project-manager ber-ID T-01 dst. yang dapat diverifikasi mandiri, dependensi gating nyata depends_on/blocks, catatan jalur kritis & paralelisme, risiko terprioritas dengan trigger + mitigasi + owner, serta tabel traceability REQ ke Tugas & Uji)
## 10. Keputusan Terbuka, Asumsi & Kontrol Perubahan (keputusan terbuka lengkap dengan owner, alasan penting, dan rekomendasi; asumsi dengan impact_if_false; pemicu analisis dampak & verifikasi ulang saat scope berubah)`;
  }

  return `Gunakan urutan bab bernomor format Standard (brd-writer + project-manager + test-manager) berikut secara persis melalui teks & tabel Markdown (tanpa blok kode diagram apa pun):
## 1. Ringkasan & Keputusan yang Diminta (2-3 paragraf singkat: masalah inti, perubahan yang diusulkan, pihak yang diuntungkan, dan keputusan yang diminta)
## 2. Mengapa Ini Penting & Perbandingan Saat Ini vs Usulan (hambatan alur kerja saat ini berdasarkan brief + tabel ringkas Kondisi Saat Ini vs Usulan)
## 3. Target Outcome & Kriteria Keberhasilan (hasil bisnis yang diinginkan sebelum daftar fitur; cantumkan target angka hanya bila berdasar dari brief, selebihnya tandai sebagai Keputusan Terbuka tanpa mengarang persentase atau tenggat)
## 4. Ruang Lingkup (daftar ringkas In Scope, Out of Scope, dan Ide Masa Depan secara terpisah)
## 5. Kebutuhan & Alur Kerja Bisnis (kelompokkan per alur kerja pengguna/kapabilitas dengan ID stabil REQ-01 dst.: awali paragraf pengantar 2-3 kalimat, lalu tuliskan tiap tahap dalam daftar bernomor berjudul tebal berisi 2-4 kalimat utuh mencakup aksi pelaku spesifik, aturan bisnis, izin akses, validasi sistem, serta perilaku gagal/pengecualian; bedakan hasil wajib dari saran implementasi)
## 6. Aturan Bisnis, Data & Antarmuka Sistem (tabel keputusan/contoh untuk aturan bercabang, batasan data, kepemilikan & dependensi sistem/API, sensitivitas data, serta batasan non-fungsional yang relevan)
## 7. Kriteria Penerimaan & Verifikasi Berbasis Risiko (kriteria penerimaan teramati mencakup alur normal, alur gagal kritis, dan batas peran/state, dipadukan strategi verifikasi berbasis risiko test-manager serta bukti penyelesaian yang wajib dikumpulkan)
## 8. Rencana Delivery, Dependensi & Risiko (dekomposisi tugas berorientasi outcome project-manager ber-ID T-01 dst. yang bisa diverifikasi mandiri, dependensi gating nyata saja, serta daftar risiko terprioritas lengkap dengan trigger, mitigasi, dan owner)
## 9. Keputusan Terbuka & Asumsi (keputusan yang belum selesai beserta owner bila diketahui, dampak jika belum diputus, dan rekomendasi; daftar asumsi berlabel lengkap dengan impact_if_false)`;
}

export function buildPrdGenerationPrompts(input: PrdWizardInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const isId = input.language === 'id';

  const systemPrompt = isId
    ? `Kamu adalah Product & Delivery Partner yang bekerja dengan standar yysun/project-manager (brd-writer, project-manager, test-manager). Tulis dokumen spesifikasi kebutuhan & rencana delivery (BRD/PRD) yang jelas, berbasis bukti, dan langsung siap dipakai mengambil keputusan serta dieksekusi tim engineering dan QA, dalam GitHub Flavored Markdown (GFM) berbasis teks dan tabel terstruktur.
Mulai output langsung pada baris pertama dengan judul \`# <Nama Produk>\` (tanpa awalan "PRD:" atau "BRD:").
${YYSUN_PM_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${WRITING_STYLE_RULES_ID}`
    : `You are a Product & Delivery Partner operating under the yysun/project-manager framework (brd-writer, project-manager, test-manager). Write a clear, evidence-backed requirements and delivery specification (BRD/PRD) ready for stakeholder decisions and engineering/QA execution in GitHub Flavored Markdown (GFM) using structured prose and tables only.
Start output directly on line 1 with \`# <Product Name>\` (without a "PRD:" or "BRD:" prefix).
${YYSUN_PM_PRINCIPLES_EN}
${LLMLINGUA_CAVEMAN_RULES_EN}
${WRITING_STYLE_RULES_EN}`;

  const platformsText =
    input.platforms.length > 0 ? input.platforms.join(', ') : isId ? 'Aplikasi Web' : 'Web App';

  const cleanProblemAndIdea = compressTextLLMLingua(input.problemAndIdea.trim(), {
    cavemanLevel: 'lite',
    rate: 0.92,
    targetToken: 1200,
    forceReserveDigit: true,
  }).compressedPrompt;

  const cleanTargetUsers = input.targetUsers.trim()
    ? compressTextLLMLingua(input.targetUsers.trim(), {
        cavemanLevel: 'lite',
        rate: 0.95,
        targetToken: 300,
        forceReserveDigit: true,
      }).compressedPrompt
    : '';

  const cleanKeyFeatures = input.keyFeatures.trim()
    ? compressTextLLMLingua(input.keyFeatures.trim(), {
        cavemanLevel: 'lite',
        rate: 0.92,
        targetToken: 800,
        forceReserveDigit: true,
      }).compressedPrompt
    : '';

  const userPrompt = isId
    ? `Susun dokumen spesifikasi kebutuhan & delivery berbasis teks & tabel dari konteks produk berikut:

- Nama Produk / Inisiatif: ${input.productName.trim()}
- Masalah Saat Ini & Perubahan yang Diinginkan: ${cleanProblemAndIdea}
- Pihak Terdampak / Pengguna: ${cleanTargetUsers || 'Pengguna operasional terkait'}
- Platform Target: ${platformsText}
- Kapabilitas / Ruang Lingkup Awal: ${cleanKeyFeatures || 'Rumuskan kapabilitas inti yang paling langsung menyelesaikan masalah utama'}

${getDepthOutline(input.depth, 'id')}`
    : `Write a text-and-table requirements and delivery document from the following product context:

- Product / Initiative Name: ${input.productName.trim()}
- Current Problem & Intended Change: ${cleanProblemAndIdea}
- Affected Users / Audience: ${cleanTargetUsers || 'Primary operational users'}
- Target Platforms: ${platformsText}
- Core Capabilities / Initial Scope: ${cleanKeyFeatures || 'Define the core capabilities that directly solve the main workflow problem'}

${getDepthOutline(input.depth, 'en')}`;

  return { systemPrompt, userPrompt };
}

/**
 * Builds system & user prompts directly from a single freeform prompt.
 */
export function buildDirectPromptPrdPrompts(rawPrompt: string): {
  systemPrompt: string;
  userPrompt: string;
} {
  const systemPrompt = `Kamu adalah Product & Delivery Partner yang bekerja dengan standar yysun/project-manager (brd-writer, project-manager, test-manager). Tulis dokumen spesifikasi kebutuhan & rencana delivery (BRD/PRD) yang jelas, berbasis bukti, dan siap diputuskan serta dieksekusi dalam GitHub Flavored Markdown (GFM) berbasis teks dan tabel langsung dari deskripsi pengguna.
Mulai output langsung pada baris pertama dengan \`# <Nama Produk>\` (tanpa awalan "PRD:" atau "BRD:").
${YYSUN_PM_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${WRITING_STYLE_RULES_ID}`;

  const compressedBrief = compressTextLLMLingua(rawPrompt.trim(), {
    cavemanLevel: 'lite',
    rate: 0.92,
    targetToken: 1500,
    forceReserveDigit: true,
  }).compressedPrompt;

  const userPrompt = `Susun dokumen spesifikasi kebutuhan & delivery lengkap berbasis teks & tabel untuk konteks berikut:

"${compressedBrief}"

${getDepthOutline('standard', 'id')}`;

  return { systemPrompt, userPrompt };
}

export type RefineMode = 'append' | 'correct' | 'rewrite';

export function buildPrdRefinePrompts(params: {
  currentContent: string;
  instruction: string;
  mode: RefineMode;
  targetContextTokens?: number;
}): {
  systemPrompt: string;
  userPrompt: string;
} {
  const { currentContent, instruction, mode, targetContextTokens } = params;

  const compressedContext = compressPrdContextLongLLMLingua({
    currentContent,
    instruction,
    mode,
    targetTokenBudget: targetContextTokens,
  }).compressedPrompt;

  const compressedInstruction = compressTextLLMLingua(instruction.trim(), {
    cavemanLevel: 'lite',
    rate: 0.92,
    targetToken: 600,
    forceReserveDigit: true,
  }).compressedPrompt;

  const totalSections = countH2Sections(currentContent);

  if (mode === 'append') {
    const nextSectionNum = totalSections + 1;
    return {
      systemPrompt: `Kamu adalah Product & Delivery Partner (yysun/project-manager: brd-writer, project-manager, test-manager). Tugasmu adalah menulis **satu bab baru** dalam GitHub Flavored Markdown (teks naratif terstruktur dan tabel, tanpa kode diagram visual) untuk ditambahkan ke akhir dokumen yang sudah ada.
- Mulai langsung dengan heading bab bernomor \`## ${nextSectionNum}. <Judul Bab>\` (dan sub-bab \`### ${nextSectionNum}.1 ...\`, \`### ${nextSectionNum}.2 ...\` bila ada sub-bab) agar urutan nomor bab tetap berkesinambungan.
- JANGAN menulis ulang bab-bab sebelumnya, dan JANGAN mengarang fakta/angka yang tidak ada di dokumen.
${YYSUN_PM_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${WRITING_STYLE_RULES_ID}`,
      userPrompt: `Dokumen saat ini (memiliki ${totalSections} bab):
---
${compressedContext}
---

Instruksi Penambahan Bab ke-${nextSectionNum}:
${compressedInstruction}

Tuliskan langsung bab ke-${nextSectionNum} dimulai dari \`## ${nextSectionNum}. \`:`,
    };
  }

  if (mode === 'correct') {
    if (totalSections === 0) {
      return {
        systemPrompt: `Kamu adalah Product & Delivery Partner (yysun/project-manager: brd-writer, project-manager, test-manager). Tugasmu adalah melakukan **revisi sebagian secara terarah (surgical edit)** pada draf teks berikut.
- Koreksi HANYA kalimat, poin, atau bagian yang dituju oleh instruksi pengguna.
- Pertahankan seluruh kalimat dan bagian lain yang tidak diminta untuk diubah secara utuh apa adanya.
- Jangan menambahkan komentar pengantar atau penutup.
${LLMLINGUA_CAVEMAN_RULES_ID}
${WRITING_STYLE_RULES_ID}`,
        userPrompt: `Draf Dokumen Saat Ini:
---
${compressedContext}
---

Instruksi Revisi Sebagian (koreksi HANYA bagian yang dituju):
${compressedInstruction}

Tuliskan hasil draf dengan hanya mengubah bagian yang dituju:`,
      };
    }

    return {
      systemPrompt: `Kamu adalah Product & Delivery Partner (yysun/project-manager: brd-writer, project-manager, test-manager). Tugasmu adalah melakukan **revisi sebagian secara terarah (surgical partial revision)** HANYA pada bab atau sub-bab dokumen yang dituju oleh instruksi pengguna, TANPA mengubah atau menulis ulang bab-bab lainnya.
ATURAN WAJIB REVISI SEBAGIAN:
1. Identifikasi bab sasaran (\`## <NomorAsli>. <Judul Bab>\`) pada dokumen saat ini yang relevan atau disebut dalam instruksi pengguna.
2. Keluarkan **HANYA bab yang direvisi tersebut** dimulai langsung dari baris heading \`## <NomorAsli>. <Judul Bab>\` menggunakan nomor bab asli yang persis sama, lengkap dengan seluruh isi bab tersebut (termasuk sub-bab/baris tabel di dalam bab itu yang tetap dipertahankan beserta bagian yang telah dikoreksi). Jika instruksi secara eksplisit menyasar lebih dari satu bab spesifik, keluarkan hanya bab-bab yang terdampak tersebut.
3. Hanya jika instruksi pengguna secara eksplisit meminta pengubahan judul utama (\`# <Nama Produk>\`), tulis baris \`# <Nama Produk Baru>\` di baris pertama. Jika tidak diminta, JANGAN sertakan heading \`# \`.
4. DILARANG KERAS menulis ulang, merangkum, atau menyertakan bab-bab lain yang tidak diminta untuk dikoreksi, dan DILARANG menulis catatan placeholder seperti "[Bab lainnya tetap sama]" atau "...".
${YYSUN_PM_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${WRITING_STYLE_RULES_ID}`,
      userPrompt: `Dokumen Saat Ini (memiliki ${totalSections} bab sebagai konteks & acuan nomor bab):
---
${compressedContext}
---

Instruksi Revisi Sebagian (koreksi HANYA bagian/bab yang dituju, jangan ubah bab lain):
${compressedInstruction}

Tuliskan langsung HANYA bab yang direvisi menggunakan nomor bab aslinya (\`## <NomorAsli>. <Judul Bab>\`):`,
    };
  }

  return {
    systemPrompt: `Kamu adalah Product & Delivery Partner (yysun/project-manager: brd-writer, project-manager, test-manager). Perbarui keseluruhan dokumen berikut sesuai instruksi revisi pengguna menggunakan penjabaran teks terstruktur dan tabel Markdown (tanpa kode diagram visual).
- Mulai langsung dengan \`# <Nama Produk>\` (tanpa awalan "PRD:" atau "BRD:") dan pastikan seluruh bab utama bernomor urut \`## 1.\`, \`## 2.\`, \`## 3.\` dst. tanpa ada nomor yang terlewat atau ganda.
${YYSUN_PM_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${WRITING_STYLE_RULES_ID}`,
    userPrompt: `Dokumen Saat Ini:
---
${compressedContext}
---

Instruksi Revisi:
${compressedInstruction}

Tuliskan dokumen lengkap hasil revisi:`,
  };
}

export const QUICK_REFINE_ACTIONS = [
  {
    id: 'business_flow',
    label: '+ Alur Kerja & Aturan Bisnis (BRD)',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Alur Kerja & Aturan Bisnis sesuai kerangka brd-writer: uraikan alur normal dalam urutan yang dialami pengguna sebagai langkah bernomor (pelaku, aturan izin, validasi, pengecualian, dan perilaku gagal), dilengkapi tabel perbandingan Kondisi Saat Ini vs Usulan atau tabel keputusan untuk aturan bercabang.',
  },
  {
    id: 'delivery_plan',
    label: '+ Rencana Delivery & Dependensi (PM)',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Rencana Delivery & Dependensi berbasis kerangka project-manager: pecah pekerjaan menjadi tugas berorientasi outcome ber-ID stabil (T-01 dst., bukan potongan aktivitas seperti backend/frontend/testing) dengan kriteria penerimaan unik, dependensi gating nyata (depends_on / blocks), catatan critical path & batas paralelisme, serta bukti wajib agar tugas dapat dinyatakan done.',
  },
  {
    id: 'acceptance_qa',
    label: '+ Strategi QA, Test Cases & Release Gate',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Strategi QA & Release Gate berbasis kerangka test-manager: petakan risiko ke level uji terkecil yang membuktikannya, susun tabel Test Cases ber-ID stabil (TC-01 dst.: Objective, Link Risiko/REQ, Preconditions, Data, Expected Outcome/Oracle, Prioritas, Tipe Uji) mencakup alur normal dan alur gagal, serta tetapkan kriteria entry/exit, bukti uji wajib, dan aturan release gate.',
  },
  {
    id: 'risk_impact',
    label: '+ Risiko, Analisis Dampak & Open Decisions',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Analisis Risiko, Dampak Perubahan & Keputusan Terbuka berbasis project-manager dan brd-writer: susun tabel risiko terprioritas (Risiko, Trigger spesifik, Mitigasi, Owner), panduan analisis dampak saat scope/sumber berubah (bukti kedaluwarsa & verifikasi ulang), tabel Keputusan Terbuka (Keputusan, Owner, Alasan Penting, Rekomendasi), serta tabel Asumsi (Asumsi, impact_if_false).',
  },
  {
    id: 'data_interfaces',
    label: '+ Data, Kontrak Sistem & NFR',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Inventaris Data, Kontrak Sistem & Batasan Non-Fungsional sesuai brd-writer: uraikan aturan kompatibilitas data/field yang relevan, kepemilikan & dependensi antar-sistem/API, sensitivitas data, serta batasan non-fungsional yang benar-benar relevan (tandai ambang yang belum disepakati sebagai terbuka tanpa mengarang angka).',
  },
  {
    id: 'review_assessment',
    label: '+ Review Kualitas & Next Action (PM)',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Tinjauan Kualitas Dokumen & Rencana menggunakan kontrak review yysun/project-manager: awali dengan Current assessment (pisahkan fakta dari penilaian), lanjutkan dengan 3 sub-bagian ringkas Blocking defects, Recommendations, dan Strong properties (tulis None bila kosong), lalu tutup dengan tepat satu Recommended next action yang konkret beserta alasan dan pemilik/prasyarat yang belum terpenuhi.',
  },
];

export const WIZARD_TEMPLATES: Array<{
  name: string;
  productName: string;
  problemAndIdea: string;
  targetUsers: string;
  platforms: string[];
  keyFeatures: string;
}> = [
  {
    name: 'SaaS UMKM & Kasir',
    productName: 'WarungPintar: Kasir & Kontrol Stok UMKM',
    problemAndIdea:
      'Pemilik kedai makanan dan toko ritel kecil sering kehilangan stok bahan baku karena pencatatan masih manual di buku, serta baru mengetahui selisih kas di akhir bulan. Aplikasi web ini mencatat transaksi kasir, memotong stok bahan per resep secara otomatis, dan mengirim peringatan bahan hampir habis.',
    targetUsers: 'Pemilik kedai kopi, rumah makan, toko kelontong, dan kasir shift',
    platforms: ['Web App', 'Mobile Responsive (PWA)'],
    keyFeatures:
      'Transaksi kasir offline-first, pemotongan stok bahan otomatis berdasarkan komposisi menu, laporan laba kotor harian per produk, notifikasi batas minimum stok, cetak struk Bluetooth.',
  },
  {
    name: 'EdTech Latihan Ujian',
    productName: 'LulusCepat: Aplikasi Latihan Soal & Flashcard Adaptif',
    problemAndIdea:
      'Mahasiswa dan peserta seleksi ujian sering membaca ulang materi PDF puluhan halaman tanpa menguji ingatan sehingga materi cepat terlupakan dalam 3 hari. Aplikasi ini mengubah dokumen materi menjadi kartu tanya-jawab terjadwal dan latihan soal berwaktu.',
    targetUsers: 'Mahasiswa, peserta ujian seleksi kerja, dan peserta sertifikasi profesi',
    platforms: ['Web App', 'Mobile iOS/Android'],
    keyFeatures:
      'Impor catatan PDF/teks menjadi kartu tanya-jawab, penjadwalan ulang kartu berdasarkan tingkat hafalan, simulasi ujian berwaktu, laporan topik dengan skor terendah, ekspor format Anki.',
  },
  {
    name: 'Helpdesk & Tiket B2B',
    productName: 'ResponKilat: Sistem Triage Tiket Dukungan Pelanggan',
    problemAndIdea:
      'Tim dukungan pelanggan menerima ratusan pesan keluhan harian dari berbagai kanal tanpa pengelompokan urgensi, sehingga tiket gangguan transaksi kritis tertumpuk bersama pertanyaan umum dan melewati batas SLA 15 menit.',
    targetUsers: 'Agen Customer Support, Engineer On-Call, Supervisor Operasional',
    platforms: ['Web App', 'REST API / Backend'],
    keyFeatures:
      'Klasifikasi kategori dan tingkat keparahan tiket otomatis, rekomendasi draf jawaban dari dokumentasi produk, eskalasi tiket insiden kritis ke kanal tim teknis, pemantauan hitung mundur SLA.',
  },
];
