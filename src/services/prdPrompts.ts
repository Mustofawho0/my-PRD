import type { PrdDepth, PrdWizardInput } from '../types/prd';
import {
  compressPrdContextLongLLMLingua,
  compressTextLLMLingua,
} from '../utils/llmlinguaCompressor';
import { countH2Sections } from '../utils/prdNormalizer';

const ANTI_SLOP_RULES_ID = `
ATURAN PENULISAN ANTI-SLOP & KEDALAMAN PENJELASAN TEKS (WAJIB DIPATUHI):
1. Langsung ke fakta teknis dan produk. Dilarang memakai pembuka klise ("Di era digital...", "Dalam lanskap bisnis saat ini..."), kata sifat promosi ("revolusioner", "komprehensif", "seamless", "robust", "cutting-edge", "tulang punggung", "secara signifikan"), atau pola kalimat "bukan sekadar X, melainkan Y" / "tidak hanya X, tetapi juga Y".
2. JANGAN TERLALU SINGKAT: Hindari poin-poin satu baris pendek yang miskin konteks. Setiap tahapan alur bisnis, alur pengguna, arsitektur layanan, dan penjelasan fitur wajib dijabarkan melalui teks secara deskriptif dan utuh (2 sampai 4 kalimat lengkap per poin/tahap) yang menerangkan aksi pemicu, proses/validasi sistem di balik layar, respons antarmuka/API, serta penanganan bila terjadi kegagalan.
3. MURNI PENJABARAN TEKS & TABEL: Dilarang membuat blok kode diagram visual/grafik dalam format apa pun. Seluruh requirement, alur bisnis, alur pengguna, dan komunikasi arsitektur sistem wajib dijelaskan secara tertulis menggunakan daftar langkah bernomor dan tabel Markdown yang terstruktur.
4. Gunakan kalimat aktif dengan subjek pelaku yang spesifik (contoh: "Admin gudang mengunggah file CSV stok melalui halaman Impor, lalu sistem memvalidasi format kolom dan menolak baris duplikat", bukan sekadar "Unggah file stok").
5. Tulis angka, batas teknis, dan target terukur (contoh: "latensi p95 < 300 ms", "waktu onboarding < 2 menit"), hindari klaim kabur.
6. Jangan gunakan tanda pisah panjang em-dash (—). Gunakan titik dua, koma, atau tanda kurung biasa.
7. Jangan mengulang judul bab pada kalimat pertama paragraf, dan jangan menyertakan sapaan atau kalimat penutup chatbot ("Tentu, berikut...", "Semoga membantu...").
8. PENOMORAN KETAT: Setiap bab utama wajib bernomor urut "## 1. ...", "## 2. ...", "## 3. ..." tanpa lompat atau duplikat. Setiap sub-bab bernomor wajib mengikuti nomor bab induknya ("### 1.1 ...", "### 1.2 ...", "### 4.1 ..."). Daftar bernomor di dalam bab wajib berurutan "1.", "2.", "3.".
`;

const ANTI_SLOP_RULES_EN = `
ANTI-SLOP & TEXT-ONLY EXPLANATION DEPTH RULES (MANDATORY):
1. Write direct, concrete product and engineering facts. Never use throat-clearing openers ("In today's fast-paced digital landscape..."), sales buzzwords ("revolutionary", "comprehensive", "seamless", "pivotal", "cutting-edge", "significantly"), or "not just X, but Y" contrasts.
2. DO NOT BE OVERLY BRIEF: Avoid terse one-line bullets lacking operational context. Explain every business flow, user journey, service interaction, and requirement thoroughly in prose (2 to 4 full sentences per step/point) covering concrete triggers, backend validation logic, UI/API outcomes, and failure recovery.
3. STRICTLY TEXT & TABLES ONLY: Never output visual diagram code blocks of any kind. Express all business flows, user flows, and system architecture interactions strictly through structured numbered text steps and Markdown tables.
4. Use active voice with named human or system actors ("The cashier scans the item barcode, and the POS service verifies live stock before adding the line item", not just "Scan barcode").
5. State measurable thresholds and concrete bounds ("p95 latency < 300 ms", "max payload 5 MB") instead of vague qualifiers.
6. Do not use em-dashes (—). Use commas, colons, periods, or parentheses.
7. Do not restate the section heading in the opening sentence, and include zero chatbot greetings or sign-offs ("Sure, here is...", "I hope this helps").
8. STRICT NUMBERING: Number top-level sections sequentially "## 1. ...", "## 2. ...", "## 3. ..." with no skipped or repeated numbers. Number sub-sections to match their parent section ("### 1.1 ...", "### 1.2 ..."). Keep ordered lists strictly sequential ("1.", "2.", "3.").
`;

/**
 * Product execution framework adapted from `phuryn/pm-skills` (`pm-execution`:
 * `create-prd`, `okrs`, `job-stories` 6-part JTBD, `user-stories` INVEST,
 * `test-scenarios` Given/When/Then, `outcome-roadmap`, and `pre-mortem` Tigers/Paper Tigers/Elephants).
 */
const PM_EXECUTION_PRINCIPLES_ID = `
KERANGKA EKSEKUSI PM (PHURYN/PM-SKILLS PM-EXECUTION, WAJIB DITERAPKAN):
1. Summary & Why Now: buka dengan masalah inti berbasis bukti/data dan pemicu mengapa solusi mendesak dibangun sekarang (Why Now), sebelum merinci fitur.
2. Objectives, OKRs & Non-Goals: pasangkan Objective dengan Key Results hasil bisnis berformat baseline -> target beserta tenggat, minimal 1 Guardrail Metric (metrik kualitas/retensi yang tidak boleh turun), serta Non-Goals eksplisit pencegah scope creep.
3. Segmen JTBD & 6-Part Value Proposition: definisikan segmen dari masalah & Jobs-to-be-Done menggunakan 6 komponen (Who, Why, What Before, How, What After, Alternatives), bukan sekadar demografi umum.
4. INVEST User/Job Stories & Test Scenarios: setiap story/requirement ber-ID unik (US-01, FR-01), memenuhi kriteria INVEST, berprioritas MoSCoW, dan diuji dengan Given/When/Then yang mencakup happy path, edge case, empty state, serta error state.
5. Outcome Roadmap & Pre-Mortem Risk Matrix: pisahkan batas rilis relatif MVP (v1) vs Iterasi Berikutnya (v2+), lalu klasifikasikan risiko Pre-Mortem menjadi Tigers (ancaman nyata + mitigasi), Paper Tigers (kekhawatiran berisiko rendah, cukup pantau), dan Elephants (ketergantungan/isu sistemik besar yang wajib disepakati di awal).
6. Tanpa Placeholder "TBD": dilarang menulis "TBD"; catat setiap asumsi/ketidakpastian pada bagian Assumptions & Open Questions lengkap dengan metode validasi, owner, dan tenggat keputusan.
`;

const PM_EXECUTION_PRINCIPLES_EN = `
PM EXECUTION FRAMEWORK (PHURYN/PM-SKILLS PM-EXECUTION, MANDATORY):
1. Summary & Why Now: lead with evidence-backed problem context and the trigger explaining why this must be built now (Why Now) before proposing features.
2. Objectives, OKRs & Non-Goals: pair Objectives with outcome-based Key Results in baseline -> target format with a deadline, at least 1 Guardrail Metric that must not regress, and explicit Non-Goals preventing scope creep.
3. JTBD Segments & 6-Part Value Proposition: define market segments by Jobs-to-be-Done using the 6-part structure (Who, Why, What Before, How, What After, Alternatives) rather than generic demographics.
4. INVEST User/Job Stories & Test Scenarios: assign unique IDs (US-01, FR-01), satisfy INVEST criteria with MoSCoW priorities, and provide Given/When/Then test scenarios covering happy paths, edge cases, empty states, and error states.
5. Outcome Roadmap & Pre-Mortem Risk Matrix: scope relative release phases (MVP v1 vs Future Iterations v2+) and classify Pre-Mortem risks into Tigers (evidence-backed threats + mitigation), Paper Tigers (low-risk worries to monitor), and Elephants (systemic unspoken dependencies requiring upfront alignment).
6. Zero "TBD" Placeholders: never write "TBD"; log unproven beliefs under Assumptions & Open Questions with validation method, owner, and decision deadline.
`;

/**
 * Hybrid token-efficiency rules combining Microsoft LLMLingua information density
 * with JuliusBrussee/caveman (`Caveman Lite` for formal engineering specifications).
 */
const LLMLINGUA_CAVEMAN_RULES_ID = `
PRINSIP EFISIENSI TOKEN LLMLINGUA x CAVEMAN LITE (PADAT FAKTA & ANTI-TERPOTONG, WAJIB):
1. Pola kalimat Answer-First padat: [Aktor/Komponen] [Aksi/Validasi] [Dampak/Batas Angka Terukur]. Hapus basa-basi, hedging ("mungkin sebaiknya"), kata pengisi, dan kalimat berputar.
2. Kosa kata lugas ("memvalidasi" bukan "melakukan proses validasi terhadap") sambil tetap menjaga penjelasan 2-4 kalimat utuh per tahapan alur/fitur.
3. Pertahankan 100% jangkar presisi tinggi (angka metrik, persentase, latensi, ID US-01/FR-01/KR-01, path endpoint API, dan kata negasi/batasan).
4. Satu fakta satu kali: larang pengulangan penjelasan lintas bab; rujuk langsung ID terkait (misal "mengacu FR-02") agar anggaran token menuntaskan seluruh bab PRD tanpa terpotong batas kuota.
`;

const LLMLINGUA_CAVEMAN_RULES_EN = `
LLMLINGUA x CAVEMAN LITE TOKEN EFFICIENCY PRINCIPLES (HIGH-DENSITY & ANTI-TRUNCATION, MANDATORY):
1. Answer-First sentence pattern: [Actor/Component] [Action/Validation] [Measurable Bound/Outcome]. Strip ceremony, hedging ("might be worth"), filler words, and circular phrasing.
2. Use terse verbs ("validate" not "perform a validation process on") while keeping thorough 2-4 sentence operational explanations per flow stage/feature.
3. Strictly preserve high-precision anchors (numeric metrics, percentages, latencies, IDs like US-01/FR-01/KR-01, API paths, and negations/constraints).
4. State each fact once: never repeat identical explanations across sections; cross-reference IDs directly (e.g., "see FR-02") so token budget completes every PRD section without truncation.
`;

function getDepthOutline(depth: PrdDepth, lang: 'id' | 'en'): string {
  if (lang === 'en') {
    if (depth === 'lean') {
      return `Use this exact sequential pm-execution section structure (pure text & Markdown tables, zero diagram blocks):
## 1. Summary, Objectives (OKRs) and explicit Non-Goals (2-3 sentence summary, SMART Key Results baseline -> target, 1 guardrail metric, and Non-Goals)
## 2. Background, Why Now and problem statement
## 3. Market segments (JTBD) and 6-part value proposition (Who, Why, What Before, How, What After, Alternatives + MVP in-scope vs out-of-scope)
## 4. Core business & user flow, INVEST stories and test scenarios (open with a 2-3 sentence overview paragraph, write each business/user flow stage as a numbered step with a bold stage title and 2-3 full descriptive sentences covering triggers, system validation, error recovery, and UI outcomes in plain text only, followed by INVEST user stories and Given/When/Then test scenarios)
## 5. Outcome roadmap (MVP vs future iterations)
## 6. Pre-mortem risks (Tigers, Paper Tigers, Elephants) and Assumptions & Open Questions`;
    }
    if (depth === 'enterprise') {
      return `Use this exact sequential pm-execution section structure (pure text & Markdown tables, zero diagram blocks):
## 1. Executive summary, Objectives & Key Results (OKRs) and Non-Goals
## 2. Background, Why Now and evidence-based problem analysis
## 3. User personas, JTBD 6-part value proposition and business flow (persona table + 6-part JTBD value proposition followed by an overview paragraph and detailed numbered business/user journey stages, each explained in 2-4 full sentences covering user triggers, system logic, validation/error recovery, and UI outcomes in text only)
## 4. INVEST user stories, job stories and Given/When/Then test scenarios (MoSCoW + happy path, edge cases, and failure scenarios)
## 5. Functional requirements and business rules (FR-01 IDs, validation bounds, edge cases)
## 6. System architecture, service interaction flow, data schema, and API contracts (explain end-to-end component & API communication through numbered text stages, entity schema tables, and REST endpoint contract tables without any diagram code blocks)
## 7. Non-functional requirements (SLA, security, privacy, WCAG AA)
## 8. Outcome analytics, OKR tracking and event telemetry
## 9. Outcome roadmap, Pre-Mortem risk matrix (Tigers, Paper Tigers, Elephants), QA Go/No-Go and Open Questions`;
    }
    return `Use this exact sequential pm-execution section structure (pure text & Markdown tables, zero diagram blocks):
## 1. Executive summary, Objectives & Key Results (OKRs) and Non-Goals
## 2. Background, Why Now and problem statement
## 3. Market segments (JTBD), personas and 6-part value proposition (Markdown table + Who, Why, What Before, How, What After, Alternatives)
## 4. Business & user flow, user stories and acceptance criteria (start with a 2-3 sentence context paragraph explaining the end-to-end journey, write each business/user flow stage as a detailed numbered step with a bold title and 2-4 full sentences explaining user actions, backend processing, validation/error recovery, and UI feedback in plain text only, followed by an INVEST MoSCoW + Given/When/Then test scenarios table)
## 5. Functional requirements by module (FR-01 IDs, business rules, edge cases)
## 6. System architecture, tech stack and service integration flow (describe component responsibilities, tech stack choices, data flow stages, and failure handling strictly in structured numbered prose and tables)
## 7. Non-functional requirements (performance, security, WCAG AA)
## 8. Success metrics, guardrail KPIs and OKR tracking
## 9. Outcome roadmap, Pre-Mortem risks (Tigers, Paper Tigers, Elephants) and Assumptions & Open Questions`;
  }

  // Bahasa Indonesia pm-execution outlines (100% text & tables)
  if (depth === 'lean') {
    return `Gunakan urutan bab bernomor kerangka pm-execution berikut secara persis melalui uraian teks & tabel Markdown (tanpa blok kode diagram apa pun):
## 1. Ringkasan Produk, Objectives (OKR) & Non-Goals (ringkasan 2-3 kalimat, Key Results baseline -> target, 1 guardrail metric, dan Non-Goals eksplisit)
## 2. Latar Belakang, Why Now & Pernyataan Masalah
## 3. Segmen Pengguna (JTBD), 6-Part Value Proposition & Lingkup MVP (Who, Why, What Before, How, What After, Alternatives + In-Scope vs Out-of-Scope)
## 4. Alur Bisnis & Pengguna, User Stories Utama (awali dengan paragraf pengantar 2-3 kalimat mengenai konteks alur, lalu tuliskan setiap tahapan alur bisnis dan pengguna dalam daftar langkah bernomor berjudul tebal dengan penjelasan deskriptif 2-3 kalimat utuh per langkah mencakup aksi pengguna, validasi/aturan bisnis sistem, penanganan gagal, dan respons layar secara teks murni, diikuti User Stories INVEST dan skenario uji Given/When/Then)
## 5. Outcome Roadmap & Batas Rilis (MVP vs Iterasi Berikutnya)
## 6. Analisis Risiko Pre-Mortem (Tigers, Paper Tigers, Elephants) & Open Questions`;
  }

  if (depth === 'enterprise') {
    return `Gunakan urutan bab bernomor kerangka pm-execution berikut secara persis melalui uraian teks & tabel Markdown (tanpa blok kode diagram apa pun):
## 1. Ringkasan Eksekutif, Objectives & Key Results (OKR) serta Non-Goals
## 2. Latar Belakang, Why Now & Analisis Masalah Berbasis Bukti
## 3. Segmen Pengguna (JTBD), User Personas, 6-Part Value Proposition & Alur Bisnis Utama (tabel persona + proposisi nilai JTBD diikuti paragraf pengantar dan tahapan alur bisnis/perjalanan pengguna dalam langkah bernomor berpenjelasan lengkap 2-4 kalimat per langkah yang menguraikan pemicu aksi, aturan bisnis sistem, skenario gagal, serta hasil akhir secara teks murni)
## 4. User Stories (INVEST), Job Stories & Test Scenarios Gherkin (Tabel MoSCoW + Given/When/Then mencakup happy path, edge cases, dan skenario gagal)
## 5. Spesifikasi Fungsional, Aturan Bisnis & Edge Cases (ber-ID FR-01 dst.)
## 6. Arsitektur Sistem, Alur Komunikasi Layanan, Skema Database & Kontrak API (jabarkan tanggung jawab komponen, tahapan alur pertukaran data antar-layanan, penanganan kegagalan, tabel skema entitas, serta tabel kontrak endpoint API secara tertulis tanpa blok diagram)
## 7. Kebutuhan Non-Fungsional (SLA, Skalabilitas, Keamanan OWASP, WCAG AA)
## 8. Pengukuran Outcome Metrics, Guardrail KPI & Event Telemetry
## 9. Outcome Roadmap, Matriks Pre-Mortem (Tigers/Paper Tigers/Elephants), QA Go/No-Go & Open Questions`;
  }

  return `Gunakan urutan bab bernomor kerangka pm-execution berikut secara persis melalui uraian teks & tabel Markdown (tanpa blok kode diagram apa pun):
## 1. Ringkasan Eksekutif, Objectives & Key Results (OKR) serta Non-Goals
## 2. Latar Belakang, Why Now & Pernyataan Masalah
## 3. Segmen Pengguna (JTBD), User Personas & 6-Part Value Proposition (Tabel persona + Who, Why, What Before, How, What After, Alternatives)
## 4. Alur Bisnis & Pengguna, User Stories & Acceptance Criteria (awali sub-bagian Alur Bisnis & Pengguna dengan paragraf pengantar 2-3 kalimat yang menjelaskan konteks operasional dari awal hingga selesai, kemudian jabarkan setiap tahap sebagai langkah bernomor dengan judul tebal dan penjelasan naratif yang lengkap minimal 2-4 kalimat per langkah (JANGAN terlalu singkat satu baris) mencakup aksi spesifik pengguna, logika aturan bisnis & validasi sistem di belakang layar, penanganan pemulihan saat validasi gagal/error, serta perubahan status yang diterima pengguna melalui teks murni, lalu lanjutkan dengan tabel User Stories INVEST berprioritas MoSCoW + skenario uji Given/When/Then yang detail)
## 5. Kebutuhan Fungsional & Aturan Bisnis per Modul (ber-ID FR-01 dst.)
## 6. Arsitektur Sistem, Rekomendasi Tech Stack & Alur Integrasi Layanan (uraikan komponen arsitektur, alasan pemilihan tech stack, tahapan pertukaran data antar-komponen dari klien hingga penyimpanan, serta mekanisme fallback/error handling dalam bentuk teks langkah bernomor dan tabel komponen)
## 7. Kebutuhan Non-Fungsional (Performa, Keamanan OWASP, Aksesibilitas WCAG AA)
## 8. Metrik Keberhasilan (OKR, Guardrail KPI & Pengukuran Outcome)
## 9. Outcome Roadmap, Risiko Pre-Mortem (Tigers/Paper Tigers/Elephants) & Open Questions`;
}

export function buildPrdGenerationPrompts(input: PrdWizardInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const isId = input.language === 'id';

  const systemPrompt = isId
    ? `Kamu adalah Principal Product Manager & Staff Software Architect. Tulis dokumen Product Requirements Document (PRD) yang padat fakta, langsung siap dikerjakan tim engineering, dalam GitHub Flavored Markdown (GFM) berbasis teks dan tabel terstruktur.
Mulai output langsung pada baris pertama dengan judul \`# <Nama Produk>\` (tanpa awalan "PRD:").
${PM_EXECUTION_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${ANTI_SLOP_RULES_ID}`
    : `You are a Principal Product Manager & Staff Software Architect. Write a concrete, engineering-ready Product Requirements Document (PRD) in GitHub Flavored Markdown (GFM) using structured prose and tables only.
Start output directly on line 1 with \`# <Product Name>\` (without a "PRD:" prefix).
${PM_EXECUTION_PRINCIPLES_EN}
${LLMLINGUA_CAVEMAN_RULES_EN}
${ANTI_SLOP_RULES_EN}`;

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
    ? `Susun dokumen PRD berbasis teks & tabel berdasarkan data produk berikut:

- Nama Produk: ${input.productName.trim()}
- Masalah Utama & Solusi Produk: ${cleanProblemAndIdea}
- Target Pengguna: ${cleanTargetUsers || 'Pengguna operasional terkait'}
- Platform Target: ${platformsText}
- Fitur Utama: ${cleanKeyFeatures || 'Rumuskan fitur inti MVP paling relevan dari masalah utama'}

${getDepthOutline(input.depth, 'id')}`
    : `Write a text-and-table PRD based on the following product brief:

- Product Name: ${input.productName.trim()}
- Core Problem & Product Solution: ${cleanProblemAndIdea}
- Target Users: ${cleanTargetUsers || 'Primary operational users'}
- Target Platforms: ${platformsText}
- Key Features: ${cleanKeyFeatures || 'Define the core MVP features directly addressing the problem'}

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
  const systemPrompt = `Kamu adalah Principal Product Manager & Staff Software Architect. Tulis dokumen Product Requirements Document (PRD) lengkap yang padat fakta dan bebas basa-basi dalam GitHub Flavored Markdown (GFM) berbasis teks dan tabel langsung dari deskripsi pengguna.
Mulai output langsung pada baris pertama dengan \`# <Nama Produk>\` (tanpa awalan "PRD:").
${PM_EXECUTION_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${ANTI_SLOP_RULES_ID}`;

  const compressedBrief = compressTextLLMLingua(rawPrompt.trim(), {
    cavemanLevel: 'lite',
    rate: 0.92,
    targetToken: 1500,
    forceReserveDigit: true,
  }).compressedPrompt;

  const userPrompt = `Susun dokumen PRD lengkap berbasis teks & tabel untuk kebutuhan produk berikut:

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
      systemPrompt: `Kamu adalah Principal Product Manager & Systems Architect. Tugasmu adalah menulis **satu bab baru** dalam GitHub Flavored Markdown (teks naratif terstruktur dan tabel, tanpa kode diagram visual) untuk ditambahkan ke akhir dokumen PRD yang sudah ada.
- Mulai langsung dengan heading bab bernomor \`## ${nextSectionNum}. <Judul Bab>\` (dan sub-bab \`### ${nextSectionNum}.1 ...\`, \`### ${nextSectionNum}.2 ...\` bila ada sub-bab) agar urutan nomor bab dokumen tetap berkesinambungan.
- JANGAN menulis ulang bab-bab sebelumnya.
${PM_EXECUTION_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${ANTI_SLOP_RULES_ID}`,
      userPrompt: `Dokumen PRD saat ini (memiliki ${totalSections} bab):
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
        systemPrompt: `Kamu adalah Principal Product Manager & Systems Architect. Tugasmu adalah melakukan **revisi sebagian secara terarah (surgical edit)** pada draf teks berikut.
- Koreksi HANYA kalimat, poin, atau bagian yang dituju oleh instruksi pengguna.
- Pertahankan seluruh kalimat dan bagian lain yang tidak diminta untuk diubah secara utuh apa adanya.
- Jangan menambahkan komentar pengantar atau penutup.
${LLMLINGUA_CAVEMAN_RULES_ID}
${ANTI_SLOP_RULES_ID}`,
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
      systemPrompt: `Kamu adalah Principal Product Manager & Systems Architect. Tugasmu adalah melakukan **revisi sebagian secara terarah (surgical partial revision)** HANYA pada bab atau sub-bab dokumen PRD yang dituju oleh instruksi pengguna, TANPA mengubah atau menulis ulang bab-bab lainnya.
ATURAN WAJIB REVISI SEBAGIAN:
1. Identifikasi bab sasaran (\`## <NomorAsli>. <Judul Bab>\`) pada dokumen PRD saat ini yang relevan atau disebut dalam instruksi pengguna.
2. Keluarkan **HANYA bab yang direvisi tersebut** dimulai langsung dari baris heading \`## <NomorAsli>. <Judul Bab>\` menggunakan nomor bab asli yang persis sama, lengkap dengan seluruh isi bab tersebut (termasuk sub-bab/baris tabel di dalam bab itu yang tetap dipertahankan beserta bagian yang telah dikoreksi). Jika instruksi secara eksplisit menyasar lebih dari satu bab spesifik, keluarkan hanya bab-bab yang terdampak tersebut.
3. Hanya jika instruksi pengguna secara eksplisit meminta pengubahan judul utama produk (\`# <Nama Produk>\`), tulis baris \`# <Nama Produk Baru>\` di baris pertama. Jika tidak diminta, JANGAN sertakan heading \`# \`.
4. DILARANG KERAS menulis ulang, merangkum, atau menyertakan bab-bab lain yang tidak diminta untuk dikoreksi, dan DILARANG menulis catatan placeholder seperti "[Bab lainnya tetap sama]" atau "...".
${PM_EXECUTION_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${ANTI_SLOP_RULES_ID}`,
      userPrompt: `Dokumen PRD Saat Ini (memiliki ${totalSections} bab sebagai konteks & acuan nomor bab):
---
${compressedContext}
---

Instruksi Revisi Sebagian (koreksi HANYA bagian/bab yang dituju, jangan ubah bab lain):
${compressedInstruction}

Tuliskan langsung HANYA bab yang direvisi menggunakan nomor bab aslinya (\`## <NomorAsli>. <Judul Bab>\`):`,
    };
  }

  return {
    systemPrompt: `Kamu adalah Principal Product Manager & Systems Architect. Perbarui keseluruhan dokumen PRD berikut sesuai instruksi revisi pengguna menggunakan penjabaran teks terstruktur dan tabel Markdown (tanpa kode diagram visual).
- Mulai langsung dengan \`# <Nama Produk>\` (tanpa awalan "PRD:") dan pastikan seluruh bab utama bernomor urut \`## 1.\`, \`## 2.\`, \`## 3.\` dst. tanpa ada nomor yang terlewat atau ganda.
${PM_EXECUTION_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${ANTI_SLOP_RULES_ID}`,
    userPrompt: `Dokumen PRD Saat Ini:
---
${compressedContext}
---

Instruksi Revisi:
${compressedInstruction}

Tuliskan dokumen PRD lengkap hasil revisi:`,
  };
}

export const QUICK_REFINE_ACTIONS = [
  {
    id: 'gherkin',
    label: '+ INVEST Stories & Test Scenarios (Gherkin)',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru berisi User Stories memenuhi kriteria INVEST beserta skenario uji Acceptance Criteria format Given / When / Then (mencakup happy path, edge cases, dan validasi error) dalam bentuk tabel untuk 4 alur fitur paling kritis.',
  },
  {
    id: 'business_flow',
    label: '+ Alur Bisnis & Integrasi Layanan (Teks)',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Penjabaran Alur Bisnis & Integrasi Antar-Layanan secara tertulis: uraikan tahapan proses operasional ujung-ke-ujung dalam daftar langkah bernomor (pemicu aktor, aturan validasi bisnis, pertukaran data antar-layanan, serta mekanisme pemulihan saat gagal) dilengkapi tabel tanggung jawab komponen.',
  },
  {
    id: 'premortem',
    label: '+ Pre-Mortem Risiko (Tigers & Elephants)',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Analisis Risiko Pre-Mortem & Open Questions berbasis kerangka pm-execution: klasifikasikan risiko ke dalam tabel Tigers (ancaman nyata berbasis bukti + pemilik & mitigasi), Paper Tigers (kekhawatiran berisiko rendah untuk dipantau), dan Elephants (ketergantungan/isu sistemik besar), diikuti tabel Assumptions & Open Questions (Asumsi, Metode Validasi, Owner, Tenggat).',
  },
  {
    id: 'jtbd_okr',
    label: '+ JTBD Value Prop & OKR',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Proposisi Nilai 6-Part JTBD & Kerangka OKR: uraikan Who, Why, What Before, How, What After, dan Alternatives, lalu susun tabel Key Results (baseline -> target + tenggat), Guardrail Metric, dan daftar Non-Goals eksplisit.',
  },
  {
    id: 'api_db',
    label: '+ Skema Database & Kontrak API',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Spesifikasi Skema Database & Kontrak Endpoint API lengkap dengan tabel struktur entitas (kolom, tipe data, indeks/relasi) dan tabel kontrak REST API (Method, Path, Payload, Status Code).',
  },
  {
    id: 'kpi',
    label: '+ Outcome Metrics & Event Telemetry',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Pengukuran Outcome Metrics & Spesifikasi Event Telemetry lengkap dengan tabel nama event, properti payload telemetry, baseline, guardrail metric, dan target angka MVP.',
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
