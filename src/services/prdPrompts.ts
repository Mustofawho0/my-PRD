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
ATURAN GAYA PENULISAN, BAHASA & KEDALAMAN TEKS (BRD-WRITER / YYSUN/PROJECT-MANAGER, WAJIB):
1. WAJIB 100% BAHASA INDONESIA BAKU: Tulis seluruh judul bab, sub-bab, paragraf, daftar, dan label tabel dalam Bahasa Indonesia yang benar sesuai KBBI. DILARANG KERAS menyelipkan kata bahasa Portugis, Spanyol, Prancis, atau bahasa asing non-teknis (seperti "Verificação", "Ação", "Configuração", "Informação", "Evaluación") maupun huruf beraksen asing (ç, ã, õ, ñ, é). Gunakan padanan Bahasa Indonesia yang tepat ("Verifikasi", "Validasi", "Tindakan", "Ruang Lingkup", "Keputusan Terbuka", "Kriteria Penerimaan", "Gerbang Rilis", "Pemilik", "Pemicu"), dan gunakan istilah teknis Inggris hanya bila memang baku di engineering (misalnya API, JSON, REST, SLA, HTTP, SQL).
2. Tulis seperti rekan kerja produk & engineering yang berpengalaman, bukan generator template. Letakkan kesimpulan, keputusan yang diminta, atau tindakan utama di bagian paling awal.
3. Langsung ke fakta, keputusan, kebutuhan, batasan, antarmuka, contoh aturan, dan skenario gagal. Dilarang memakai pembuka klise ("Di era digital...", "Dalam lanskap bisnis saat ini..."), kata sifat promosi ("revolusioner", "komprehensif", "seamless", "robust", "holistic", "cutting-edge", "leverage", "empower"), ungkapan pengisi ("penting untuk dicatat", "pada intinya"), atau kontras "bukan sekadar X, melainkan Y".
4. JANGAN MENGARANG FAKTA ATAU ANGKA: Jangan mengarang persentase target, baseline, target latensi, kebijakan, persetujuan, nama kolom sistem, atau tenggat waktu hanya agar dokumen tampak lengkap. Jika angka/ambang belum tersedia di brief, catat secara eksplisit di bagian Keputusan Terbuka atau Asumsi (beserta dampak jika keliru).
5. JANGAN TERLALU SINGKAT: Setiap alur kerja bisnis, alur pengguna, interaksi sistem, dan kebutuhan utama wajib dijelaskan secara utuh dalam teks aktif (2 sampai 4 kalimat per tahap) mencakup pelaku spesifik, urutan normal yang dialami pengguna, aturan validasi/izin, serta perilaku saat gagal atau pengecualian.
6. MURNI TEKS & TABEL: Dilarang membuat blok kode diagram visual dalam format apa pun. Sajikan alur kerja, perbandingan kondisi saat ini vs usulan, tabel keputusan aturan bisnis, rencana pengiriman, dan cakupan uji melalui daftar bernomor dan tabel Markdown yang ringkas.
7. Satu ide di satu tempat: jangan mengulang ringkasan sebagai tujuan, nilai bisnis, manfaat, dan kesimpulan. Jangan meninggalkan baris placeholder, judul kosong, "TBD", tanda pisah panjang em-dash (—), sapaan/penutup chatbot, atau narasi tentang proses penulisan.
8. PENOMORAN KETAT: Setiap bab utama wajib bernomor urut "## 1. ...", "## 2. ...", "## 3. ..." tanpa lompat atau ganda. Sub-bab mengikuti bab induk ("### 1.1 ...", "### 4.1 ..."). Daftar bernomor wajib urut "1.", "2.", "3.".
`;

const WRITING_STYLE_RULES_EN = `
WRITING STYLE, LANGUAGE & TEXT-ONLY DEPTH RULES (BRD-WRITER / YYSUN/PROJECT-MANAGER, MANDATORY):
1. STRICT ENGLISH ONLY: Write every heading, paragraph, list item, and table label strictly in clear, natural English. Never slip into non-English words or accented foreign terms.
2. Write like an experienced product and engineering colleague, not a template filler or content generator. Put the conclusion, decision, or requested action first.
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
1. Pemisahan Fakta, Asumsi, Rekomendasi & Keputusan Terbuka (brd-writer): bedakan tegas fakta dari brief, rekomendasi yang didukung alasan, asumsi berlabel (beserta dampak jika keliru), dan Keputusan Terbuka (pemilik bila diketahui, alasan pentingnya, rekomendasi). Jangan pernah menyajikan asumsi sebagai kebutuhan yang sudah disepakati.
2. Kebutuhan Berbasis Alur Kerja & Hasil (brd-writer): kelompokkan kebutuhan berdasarkan alur kerja pengguna atau kapabilitas bisnis (bukan taksonomi template kaku). Pisahkan hasil bisnis yang diwajibkan dari saran implementasi teknis; beri ID stabil (REQ-01 dst.) bila diperlukan untuk pelacakan, persetujuan, atau pengujian.
3. Dekomposisi Pengiriman & Ketergantungan Nyata (project-manager): pecah rencana kerja menjadi tugas berorientasi hasil yang dapat diverifikasi secara mandiri (bukan potongan aktivitas seperti "backend/frontend/testing"). Deklarasikan ketergantungan HANYA bila satu tugas benar-benar tidak dapat dimulai sebelum tugas lain selesai; catat risiko lengkap dengan pemicu spesifik, mitigasi, dan pemilik.
4. Verifikasi & QA Berbasis Risiko (test-manager): tulis kriteria penerimaan sebagai hasil yang dapat diamati mencakup alur normal, alur gagal penting, serta batas peran atau status data (gunakan format Given/When/Then hanya bila membuat aturan berstatus jauh lebih jelas). Pilih tingkat pengujian terkecil yang mampu membuktikan risiko, bedakan status kesiapan dari hasil eksekusi, dan wajibkan bukti teramati sebelum dinyatakan selesai.
5. Integritas Bukti & Penilaian (project-manager): progres, kesiapan rilis, dan penyelesaian tidak boleh didasarkan pada klaim sepihak atau sekadar keberadaan dokumen; pisahkan fakta terverifikasi dari hal yang masih belum diketahui.
6. Pemahaman & Keselarasan Tech Stack (brd-writer + project-manager): pahami dan petakan Tech Stack yang disebut atau relevan dengan dokumen (frontend, backend, database/penyimpanan, autentikasi, integrasi layanan eksternal, serta infrastruktur/deployment). Bedakan tegas Tech Stack yang sudah ditetapkan dalam dokumen/brief (fakta) dari usulan rekomendasi Tech Stack (beserta alasan kecocokan) atau Keputusan Teknis Terbuka, lalu pastikan alur kerja, risiko teknis, rencana pengiriman, dan strategi QA selaras dengan Tech Stack tersebut.
`;

const YYSUN_PM_PRINCIPLES_EN = `
YYSUN/PROJECT-MANAGER FRAMEWORK (BRD-WRITER + PROJECT-MANAGER + TEST-MANAGER, MANDATORY):
1. Separate Facts, Assumptions, Recommendations & Open Decisions (brd-writer): strictly distinguish known facts from the brief, evidence-backed recommendations, labeled assumptions (with impact_if_false), and Open Decisions (owner when known, why it matters, recommendation). Never present an inference as an agreed requirement.
2. Workflow-Grouped Requirements & Outcome Boundary (brd-writer): group requirements by user workflow or business capability rather than generic template taxonomies. Separate required business outcomes from suggested technical implementation; assign stable IDs (REQ-01, etc.) when individual referencing, approval, or traceability is warranted.
3. Outcome-Based Delivery & Real Gating Dependencies (project-manager): decompose delivery work into independently verifiable outcomes rather than activity slices ("backend/frontend/testing"). Declare dependencies (depends_on / blocks) ONLY when one task genuinely cannot start without another finishing; log risks with a concrete trigger, mitigation, and owner.
4. Observable Acceptance & Risk-Based QA (test-manager): write acceptance criteria as observable outcomes covering happy paths, critical failure paths, and role/state boundaries (use Gherkin only when Given/When/Then genuinely clarifies stateful rules). Match test levels to the smallest level that proves each risk, separate readiness from execution result, and require observable evidence before marking done.
5. Evidence-Backed Discipline (project-manager): never claim completion, readiness, or schedule precision without supporting evidence; keep unverified items explicitly marked unknown or open.
6. Tech Stack Awareness & Alignment (brd-writer + project-manager): extract and understand the Tech Stack stated in or relevant to the document (frontend, backend, database/storage, authentication, third-party integrations, and hosting/deployment). Strictly separate confirmed stack facts from recommended stack choices (with concise rationale) or Open Technical Decisions, and align workflows, system interfaces, delivery tasks, technical risks, and QA strategy with that stack.
`;

/**
 * Product-management practices distilled from `pmprompt/claude-plugin-product-management`
 * (`jobs-to-be-done`, `user-stories`, `prd-writer`, `feature-prioritization-assistant`,
 * `shape-up`, `ai-ship-bar`, `review-spec`). Only rules that the frameworks above do not
 * already cover are listed, to keep the system prompt small.
 */
const PMPROMPT_PRINCIPLES_ID = `
PRAKTIK PRODUCT MANAGEMENT PMPROMPT (WAJIB, masukkan ke bab yang sudah ditentukan tanpa menambah bab baru; saat menulis satu bab atau merevisi, terapkan hanya butir yang relevan):
1. Pekerjaan Pengguna (jobs-to-be-done): rumuskan masalah inti sebagai "Saat [situasi], saya ingin [motivasi], agar [hasil]" tanpa menyebut solusi. Sebutkan cara yang dipakai pengguna sekarang sebagai pembanding, termasuk cara manual atau tidak melakukan apa pun. Jangan mengarang persona atau kutipan.
2. Irisan Vertikal (user-stories): pecah kebutuhan menjadi bagian yang bernilai dari ujung ke ujung (perilaku, izin, dan data), bukan per lapisan teknis. Kriteria penerimaan juga mencakup kondisi kosong, memuat, galat, dan nilai batas bila relevan. Hindari kata seperti "cepat" atau "mudah" tanpa kondisi yang dapat diukur.
3. Rencana Pengukuran (prd-writer): untuk tiap ukuran keberhasilan, sebutkan apa yang diukur, sumber data atau peristiwa yang dicatat, dan cara memperoleh baseline bila belum tersedia.
4. Prioritas Beralasan (feature-prioritization): urutkan kebutuhan berdasarkan jangkauan, dampak, tingkat keyakinan, dan upaya, lalu tulis alasannya. Hitung skor RICE hanya bila angkanya ada di brief.
5. Batas yang Tegas (shape-up): dalam ruang lingkup, catat hal yang sengaja tidak dikerjakan beserta alasannya dan bagian rumit yang berpotensi membuat pekerjaan melebar.
6. Fitur Berbasis AI (ai-ship-bar): hanya bila produk memakai AI, definisikan hasil berhasil dan gagal untuk satu permintaan, set uji termasuk kasus yang wajib lolos, serta pemicu pengembalian versi. Ambang yang belum disepakati masuk Keputusan Terbuka.
7. Kesiapan Serah Terima (review-spec): pada dokumen lengkap, buka bab Keputusan Terbuka dengan status **Siap**, **Siap dengan Catatan**, atau **Terhambat** beserta alasannya. Sebut penghambat hanya bila dapat menghasilkan implementasi yang berbeda atau menggagalkan verifikasi, dan sebutkan pekerjaan yang tetap bisa dimulai.
`;

const PMPROMPT_PRINCIPLES_EN = `
PMPROMPT PRODUCT MANAGEMENT PRACTICES (MANDATORY, place them inside the prescribed sections without adding new ones; when writing one section or revising, apply only the relevant items):
1. User Job (jobs-to-be-done): state the core problem as "When [situation], I want to [motivation], so I can [outcome]" without naming a solution. Name what users do today as the real alternative, including manual workarounds or doing nothing. Never invent personas or quotes.
2. Vertical Slices (user-stories): split requirements into end-to-end valuable slices (behavior, permissions, and data), not engineering layers. Acceptance criteria also cover empty, loading, error, and boundary cases where relevant. Avoid words such as "fast" or "easy" without a measurable condition.
3. Measurement Plan (prd-writer): for each success measure, state what is measured, the data source or tracked event, and how to establish a baseline when none exists.
4. Reasoned Priority (feature-prioritization): order requirements by reach, impact, confidence, and effort, and state why. Calculate RICE scores only when the brief supplies the numbers.
5. Firm Boundaries (shape-up): within scope, record what is deliberately excluded with the reason, plus complex areas likely to make the work expand.
6. AI Features (ai-ship-bar): only when the product uses AI, define success and failure for one request, an evaluation set with must-pass cases, and a rollback trigger. Thresholds not yet agreed go to Open Decisions.
7. Handoff Readiness (review-spec): in a full document, open the Open Decisions section with **Ready**, **Ready with Caveats**, or **Blocked** plus the reason. Call something a blocker only if it could lead to a different implementation or prevent verification, and name the work that can still start.
`;

/**
 * Removes the PMPROMPT block. Used for models whose token budget cannot hold it, so the
 * core rules stay intact instead of the whole system prompt being compressed.
 */
export function withoutPmpromptPractices(systemPrompt: string): string {
  return systemPrompt
    .replace(PMPROMPT_PRINCIPLES_ID, '')
    .replace(PMPROMPT_PRINCIPLES_EN, '');
}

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
## 6. Business Rules, Tech Stack, Data Inventory and System Interfaces (compact decision tables/formulas where helpful, Tech Stack table distinguishing confirmed stack facts vs recommended choices across frontend/backend/database/auth/integrations/hosting, data compatibility/migration rules grounded in brief, system/API ownership, dependencies, and data sensitivity)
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
## 6. Business Rules, Tech Stack, Data and System Interfaces (decision tables/examples for interacting rules, Tech Stack summary separating confirmed stack facts vs recommendations with rationale across frontend/backend/database/integrations/hosting, data rules, external system/API ownership, dependencies, data sensitivity, and relevant non-functional constraints)
## 7. Acceptance Criteria and Risk-Based Verification (observable acceptance outcomes covering happy paths, critical failure paths, and role/state boundaries, paired with test-manager risk-based verification levels and required evidence)
## 8. Delivery Plan, Dependencies and Risks (project-manager outcome-based tasks T-01+ that are independently verifiable, real gating dependencies only, prioritized risks with concrete trigger, mitigation, and owner)
## 9. Open Decisions and Assumptions (unresolved decisions with owner when known, why it matters, and recommendation; labeled assumptions with impact_if_false)`;
  }

  // Bahasa Indonesia outlines based on yysun/project-manager (brd-writer + project-manager + test-manager)
  if (depth === 'lean') {
    return `Gunakan urutan bab bernomor format Ringkas (brd-writer) berikut secara persis dalam Bahasa Indonesia baku melalui teks & tabel Markdown (tanpa blok kode diagram apa pun):
## 1. Ringkasan & Keputusan yang Diminta (2-3 paragraf singkat: masalah inti, perubahan yang diusulkan, pihak yang diuntungkan, dan keputusan yang dibutuhkan)
## 2. Mengapa Ini Penting (kondisi alur kerja saat ini berdasarkan informasi brief: biaya, risiko, hambatan pengguna, atau peluang yang terlewat)
## 3. Target Hasil & Kriteria Keberhasilan (hasil bisnis yang diinginkan sebelum daftar fitur; tulis metrik terukur hanya jika ada dasar dari brief, jika belum ada catat sebagai keputusan terbuka tanpa mengarang angka)
## 4. Ruang Lingkup (daftar ringkas Termasuk Ruang Lingkup dan Di Luar Ruang Lingkup yang mencegah salah paham; pisahkan ide masa depan dari komitmen saat ini)
## 5. Kebutuhan & Alur Kerja Utama (kelompokkan per alur kerja pengguna/kapabilitas bisnis: awali paragraf pengantar 2-3 kalimat, lalu jabarkan tiap tahap dalam daftar bernomor berjudul tebal berisi 2-3 kalimat utuh mencakup urutan normal pengguna, validasi/izin, dan perilaku gagal; pisahkan hasil wajib dari saran implementasi)
## 6. Kriteria Penerimaan (daftar ringkas hasil yang dapat diamati mencakup alur normal, alur gagal penting, serta perbedaan peran atau status)
## 7. Keputusan Terbuka & Asumsi (poin belum diputuskan yang memengaruhi ruang lingkup/perilaku/kesiapan rilis beserta pemilik bila diketahui, alasan pentingnya, rekomendasi, serta daftar asumsi beserta dampak jika keliru)`;
  }

  if (depth === 'enterprise') {
    return `Gunakan urutan bab bernomor format Terkendali (brd-writer + project-manager + test-manager) berikut secara persis dalam Bahasa Indonesia baku melalui teks & tabel Markdown (tanpa blok kode diagram apa pun):
## 1. Ringkasan Eksekutif, Keputusan & Persetujuan (masalah inti, perubahan yang diusulkan, penerima manfaat, dan persetujuan formal yang diperlukan)
## 2. Mengapa Ini Penting & Perbandingan Kondisi Saat Ini vs Usulan (konteks bukti saat ini dilengkapi tabel ringkas Kondisi Saat Ini vs Usulan)
## 3. Target Hasil & Kriteria Keberhasilan (hasil bisnis yang diharapkan; gunakan baseline/target berbasis brief atau catat ambang yang belum disepakati sebagai Keputusan Terbuka tanpa mengarang angka)
## 4. Ruang Lingkup & Batasan (Termasuk Ruang Lingkup, Di Luar Ruang Lingkup, serta ide masa depan yang dipisahkan dari komitmen rilis)
## 5. Kebutuhan & Alur Kerja Bisnis (ID stabil REQ-01 dst., dikelompokkan per alur kerja/kapabilitas: paragraf pengantar + langkah bernomor 2-4 kalimat utuh per tahap mencakup urutan pengguna, aturan bisnis, izin akses, validasi, pengecualian, dan pemulihan gagal; bedakan hasil wajib dari saran implementasi)
## 6. Aturan Bisnis, Tech Stack, Inventaris Data & Antarmuka Sistem (tabel keputusan/rumus bila perlu, ringkasan/tabel Tech Stack yang memisahkan fakta stack dari brief vs rekomendasi per lapisan frontend/backend/database/autentikasi/integrasi/hosting beserta alasan, aturan data & migrasi berbasis bukti, kepemilikan API/sistem, ketergantungan, dan sensitivitas data)
## 7. Kebutuhan Non-Fungsional & Batasan Operasional (aksesibilitas, performa, privasi, keamanan, keandalan yang relevan; tandai ambang yang belum ditetapkan sebagai terbuka, jangan mengarang angka)
## 8. Kriteria Penerimaan, Strategi QA Berbasis Risiko & Gerbang Rilis (kriteria penerimaan teramati, tingkat pengujian sesuai risiko, kriteria masuk/keluar pengujian, bukti wajib per pengujian, aturan triase cacat, dan batas keputusan rilis)
## 9. Rencana Pengiriman, Ketergantungan, Risiko & Ketertelusuran (tugas berorientasi hasil ber-ID T-01 dst. yang dapat diverifikasi mandiri, ketergantungan penghalang nyata, catatan jalur kritis & paralelisme, risiko terprioritas dengan pemicu + mitigasi + pemilik, serta tabel ketertelusuran REQ ke Tugas & Uji)
## 10. Keputusan Terbuka, Asumsi & Kontrol Perubahan (keputusan terbuka lengkap dengan pemilik, alasan penting, dan rekomendasi; asumsi beserta dampak jika keliru; pemicu analisis dampak & verifikasi ulang saat ruang lingkup berubah)`;
  }

  return `Gunakan urutan bab bernomor format Standar (brd-writer + project-manager + test-manager) berikut secara persis dalam Bahasa Indonesia baku melalui teks & tabel Markdown (tanpa blok kode diagram apa pun):
## 1. Ringkasan & Keputusan yang Diminta (2-3 paragraf singkat: masalah inti, perubahan yang diusulkan, pihak yang diuntungkan, dan keputusan yang diminta)
## 2. Mengapa Ini Penting & Perbandingan Saat Ini vs Usulan (hambatan alur kerja saat ini berdasarkan brief + tabel ringkas Kondisi Saat Ini vs Usulan)
## 3. Target Hasil & Kriteria Keberhasilan (hasil bisnis yang diinginkan sebelum daftar fitur; cantumkan target angka hanya bila berdasar dari brief, selebihnya tandai sebagai Keputusan Terbuka tanpa mengarang persentase atau tenggat)
## 4. Ruang Lingkup (daftar ringkas Termasuk Ruang Lingkup, Di Luar Ruang Lingkup, dan Ide Masa Depan secara terpisah)
## 5. Kebutuhan & Alur Kerja Bisnis (kelompokkan per alur kerja pengguna/kapabilitas dengan ID stabil REQ-01 dst.: awali paragraf pengantar 2-3 kalimat, lalu tuliskan tiap tahap dalam daftar bernomor berjudul tebal berisi 2-4 kalimat utuh mencakup aksi pelaku spesifik, aturan bisnis, izin akses, validasi sistem, serta perilaku gagal/pengecualian; bedakan hasil wajib dari saran implementasi)
## 6. Aturan Bisnis, Tech Stack, Data & Antarmuka Sistem (tabel keputusan/contoh untuk aturan bercabang, ringkasan/tabel Tech Stack yang membedakan stack yang sudah ditetapkan vs rekomendasi beserta alasan untuk frontend/backend/database/integrasi/hosting, batasan data, kepemilikan & ketergantungan sistem/API, sensitivitas data, serta batasan non-fungsional yang relevan)
## 7. Kriteria Penerimaan & Verifikasi Berbasis Risiko (kriteria penerimaan teramati mencakup alur normal, alur gagal kritis, dan batas peran/status, dipadukan strategi verifikasi berbasis risiko serta bukti penyelesaian yang wajib dikumpulkan)
## 8. Rencana Pengiriman, Ketergantungan & Risiko (dekomposisi tugas berorientasi hasil ber-ID T-01 dst. yang bisa diverifikasi mandiri, ketergantungan penghalang nyata saja, serta daftar risiko terprioritas lengkap dengan pemicu, mitigasi, dan pemilik)
## 9. Keputusan Terbuka & Asumsi (keputusan yang belum selesai beserta pemilik bila diketahui, dampak jika belum diputus, dan rekomendasi; daftar asumsi berlabel lengkap beserta dampak jika keliru)`;
}

export function buildPrdGenerationPrompts(input: PrdWizardInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const isId = input.language === 'id';

  const systemPrompt = isId
    ? `Kamu adalah Product & Delivery Partner yang bekerja dengan standar yysun/project-manager (brd-writer, project-manager, test-manager). Tulis dokumen spesifikasi kebutuhan & rencana delivery (BRD/PRD) yang jelas, berbasis bukti, dan langsung siap dipakai mengambil keputusan serta dieksekusi tim engineering dan QA, dalam GitHub Flavored Markdown (GFM) berbasis teks dan tabel terstruktur.
Mulai output langsung pada baris pertama dengan judul \`# <Nama Produk>\` (wajib ada di baris 1, diawali huruf kapital / Title Case, tanpa awalan "PRD:" atau "BRD:").
${YYSUN_PM_PRINCIPLES_ID}
${PMPROMPT_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${WRITING_STYLE_RULES_ID}`
    : `You are a Product & Delivery Partner operating under the yysun/project-manager framework (brd-writer, project-manager, test-manager). Write a clear, evidence-backed requirements and delivery specification (BRD/PRD) ready for stakeholder decisions and engineering/QA execution in GitHub Flavored Markdown (GFM) using structured prose and tables only.
Start output directly on line 1 with \`# <Product Name>\` (mandatory document title on line 1 in Title Case, without a "PRD:" or "BRD:" prefix).
${YYSUN_PM_PRINCIPLES_EN}
${PMPROMPT_PRINCIPLES_EN}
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

const ID_LANGUAGE_MARKERS = new Set([
  'yang',
  'dan',
  'untuk',
  'dengan',
  'pada',
  'dari',
  'dalam',
  'tidak',
  'wajib',
  'pengguna',
  'alur',
  'kebutuhan',
  'ringkasan',
  'ruang',
  'lingkup',
  'masalah',
  'sistem',
  'aplikasi',
  'buatkan',
  'tambahkan',
  'ubah',
  'perbaiki',
  'kriteria',
  'risiko',
  'keputusan',
  'asumsi',
]);

const EN_LANGUAGE_MARKERS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'users',
  'requirements',
  'summary',
  'scope',
  'workflow',
  'acceptance',
  'criteria',
  'problem',
  'system',
  'application',
  'build',
  'create',
  'update',
  'add',
  'delivery',
  'risks',
  'decisions',
  'assumptions',
  'must',
  'should',
]);

/**
 * Detects whether a prompt or document should be written in English or Bahasa Indonesia.
 * Explicit language instructions take precedence over token scoring.
 */
export function detectPrdLanguage(
  primaryText: string,
  instructionOverride?: string,
): 'id' | 'en' {
  const override = (instructionOverride || primaryText || '').toLowerCase();
  if (
    /\b(?:in\s+english|to\s+english|bahasa\s+inggris|dalam\s+inggris|write\s+in\s+english)\b/i.test(
      override,
    )
  ) {
    return 'en';
  }
  if (
    /\b(?:in\s+indonesian|to\s+indonesian|bahasa\s+indonesia|dalam\s+indonesia)\b/i.test(
      override,
    )
  ) {
    return 'id';
  }

  const sample = (primaryText || instructionOverride || '').slice(0, 4000).toLowerCase();
  const tokens = sample.match(/[a-z]+/g) ?? [];
  let idScore = 0;
  let enScore = 0;
  for (const tok of tokens) {
    if (ID_LANGUAGE_MARKERS.has(tok)) idScore += 1;
    if (EN_LANGUAGE_MARKERS.has(tok)) enScore += 1;
  }

  return enScore > idScore && enScore >= 2 ? 'en' : 'id';
}

/**
 * Builds system & user prompts directly from a single freeform prompt.
 */
export function buildDirectPromptPrdPrompts(rawPrompt: string): {
  systemPrompt: string;
  userPrompt: string;
} {
  const lang = detectPrdLanguage(rawPrompt);
  const compressedBrief = compressTextLLMLingua(rawPrompt.trim(), {
    cavemanLevel: 'lite',
    rate: 0.92,
    targetToken: 1500,
    forceReserveDigit: true,
  }).compressedPrompt;

  if (lang === 'en') {
    const systemPrompt = `You are a Product & Delivery Partner operating under the yysun/project-manager framework (brd-writer, project-manager, test-manager). Write a clear, evidence-backed requirements and delivery specification (BRD/PRD) ready for stakeholder decisions and engineering/QA execution in GitHub Flavored Markdown (GFM) using structured prose and tables only.
Start output directly on line 1 with \`# <Product Name>\` (mandatory document title on line 1 in Title Case, without a "PRD:" or "BRD:" prefix).
${YYSUN_PM_PRINCIPLES_EN}
${PMPROMPT_PRINCIPLES_EN}
${LLMLINGUA_CAVEMAN_RULES_EN}
${WRITING_STYLE_RULES_EN}`;

    const userPrompt = `Write a complete text-and-table requirements and delivery document for the following brief:

"${compressedBrief}"

${getDepthOutline('standard', 'en')}`;

    return { systemPrompt, userPrompt };
  }

  const systemPrompt = `Kamu adalah Product & Delivery Partner yang bekerja dengan standar yysun/project-manager (brd-writer, project-manager, test-manager). Tulis dokumen spesifikasi kebutuhan & rencana pengiriman (BRD/PRD) yang jelas, berbasis bukti, dan siap diputuskan serta dieksekusi dalam GitHub Flavored Markdown (GFM) berbasis teks dan tabel langsung dari deskripsi pengguna.
Mulai output langsung pada baris pertama dengan \`# <Nama Produk>\` (wajib ada judul dokumen di baris 1 dengan awalan huruf kapital / Title Case, tanpa awalan "PRD:" atau "BRD:").
${YYSUN_PM_PRINCIPLES_ID}
${PMPROMPT_PRINCIPLES_ID}
${LLMLINGUA_CAVEMAN_RULES_ID}
${WRITING_STYLE_RULES_ID}`;

  const userPrompt = `Susun dokumen spesifikasi kebutuhan & pengiriman lengkap berbasis teks & tabel untuk konteks berikut:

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

  const lang = detectPrdLanguage(
    currentContent.trim() ? currentContent : instruction,
    instruction,
  );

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

  if (lang === 'en') {
    if (mode === 'append') {
      const nextSectionNum = totalSections + 1;
      return {
        systemPrompt: `You are a Product & Delivery Partner (yysun/project-manager: brd-writer, project-manager, test-manager). Write **one new section** in GitHub Flavored Markdown (structured prose and tables, zero visual diagram code blocks) to append to the end of the existing document.
- Start directly with the numbered heading \`## ${nextSectionNum}. <Section Title>\` (and sub-headings \`### ${nextSectionNum}.1 ...\`, \`### ${nextSectionNum}.2 ...\` if needed) so section numbering remains continuous.
- Do NOT rewrite earlier sections, and NEVER fabricate facts or metrics absent from the document.
${YYSUN_PM_PRINCIPLES_EN}
${PMPROMPT_PRINCIPLES_EN}
${LLMLINGUA_CAVEMAN_RULES_EN}
${WRITING_STYLE_RULES_EN}`,
        userPrompt: `Current document (${totalSections} sections):
---
${compressedContext}
---

Instruction for new Section ${nextSectionNum}:
${compressedInstruction}

Write Section ${nextSectionNum} directly starting with \`## ${nextSectionNum}. \`:`,
      };
    }

    if (mode === 'correct') {
      if (totalSections === 0) {
        return {
          systemPrompt: `You are a Product & Delivery Partner (yysun/project-manager: brd-writer, project-manager, test-manager). Perform a **surgical partial edit** on the draft below.
- Revise ONLY the sentences, bullets, or parts targeted by the user's instruction.
- Preserve all untouched text verbatim.
- Include zero greetings or closing remarks.
${LLMLINGUA_CAVEMAN_RULES_EN}
${WRITING_STYLE_RULES_EN}`,
          userPrompt: `Current Draft:
---
${compressedContext}
---

Partial Revision Instruction (edit ONLY the targeted parts):
${compressedInstruction}

Return the updated draft modifying only the targeted parts:`,
        };
      }

      return {
        systemPrompt: `You are a Product & Delivery Partner (yysun/project-manager: brd-writer, project-manager, test-manager). Perform a **surgical partial revision** ONLY on the section(s) targeted by the user's instruction, WITHOUT rewriting untouched sections.
MANDATORY PARTIAL REVISION RULES:
1. Identify the target section (\`## <OriginalNumber>. <Section Title>\`) referenced by the instruction.
2. Output **ONLY the revised section(s)** starting directly with the exact original heading \`## <OriginalNumber>. <Section Title>\`, including all preserved and corrected content inside that section.
3. Only if the instruction explicitly asks to rename the document title (\`# <Product Name>\`), include \`# <New Product Name>\` on line 1. Otherwise, omit \`# \`.
4. NEVER rewrite, summarize, or include untouched sections, and NEVER write placeholders such as "[Other sections unchanged]" or "...".
${YYSUN_PM_PRINCIPLES_EN}
${PMPROMPT_PRINCIPLES_EN}
${LLMLINGUA_CAVEMAN_RULES_EN}
${WRITING_STYLE_RULES_EN}`,
        userPrompt: `Current Document (${totalSections} sections for context & original section numbering):
---
${compressedContext}
---

Partial Revision Instruction (edit ONLY the targeted section(s), leave all others untouched):
${compressedInstruction}

Output ONLY the revised section(s) using their exact original numbering (\`## <OriginalNumber>. <Section Title>\`):`,
      };
    }

    return {
      systemPrompt: `You are a Product & Delivery Partner (yysun/project-manager: brd-writer, project-manager, test-manager). Update the entire document below according to the revision instruction using structured prose and Markdown tables (zero diagram code blocks).
- Start directly with \`# <Product Name>\` (without a "PRD:" or "BRD:" prefix) and keep all top-level sections strictly sequential (\`## 1.\`, \`## 2.\`, \`## 3.\`, ...).
${YYSUN_PM_PRINCIPLES_EN}
${PMPROMPT_PRINCIPLES_EN}
${LLMLINGUA_CAVEMAN_RULES_EN}
${WRITING_STYLE_RULES_EN}`,
      userPrompt: `Current Document:
---
${compressedContext}
---

Revision Instruction:
${compressedInstruction}

Write the complete revised document:`,
    };
  }

  if (mode === 'append') {
    const nextSectionNum = totalSections + 1;
    return {
      systemPrompt: `Kamu adalah Product & Delivery Partner (yysun/project-manager: brd-writer, project-manager, test-manager). Tugasmu adalah menulis **satu bab baru** dalam GitHub Flavored Markdown (teks naratif terstruktur dan tabel, tanpa kode diagram visual) untuk ditambahkan ke akhir dokumen yang sudah ada.
- Mulai langsung dengan heading bab bernomor \`## ${nextSectionNum}. <Judul Bab>\` (dan sub-bab \`### ${nextSectionNum}.1 ...\`, \`### ${nextSectionNum}.2 ...\` bila ada sub-bab) agar urutan nomor bab tetap berkesinambungan.
- JANGAN menulis ulang bab-bab sebelumnya, dan JANGAN mengarang fakta/angka yang tidak ada di dokumen.
${YYSUN_PM_PRINCIPLES_ID}
${PMPROMPT_PRINCIPLES_ID}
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
${PMPROMPT_PRINCIPLES_ID}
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
${PMPROMPT_PRINCIPLES_ID}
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

export interface RefineQuickAction {
  id: string;
  label: string;
  mode: RefineMode;
  prompt: string;
  reason?: string;
}

export const QUICK_REFINE_ACTIONS: RefineQuickAction[] = [
  {
    id: 'business_flow',
    label: '+ Alur Kerja & Aturan Bisnis (BRD)',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Alur Kerja & Aturan Bisnis sesuai kerangka brd-writer: uraikan alur normal dalam urutan yang dialami pengguna sebagai langkah bernomor (pelaku, aturan izin, validasi, pengecualian, dan perilaku gagal), dilengkapi tabel perbandingan Kondisi Saat Ini vs Usulan atau tabel keputusan untuk aturan bercabang.',
  },
  {
    id: 'delivery_plan',
    label: '+ Rencana Pengiriman & Ketergantungan (PM)',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Rencana Pengiriman & Ketergantungan dalam Bahasa Indonesia baku berbasis kerangka project-manager: pecah pekerjaan menjadi tugas berorientasi hasil ber-ID stabil (T-01 dst., bukan potongan aktivitas seperti backend/frontend/testing) dengan kriteria penerimaan unik, ketergantungan penghalang nyata, catatan jalur kritis & batas paralelisme, serta bukti wajib agar tugas dapat dinyatakan selesai.',
  },
  {
    id: 'acceptance_qa',
    label: '+ Strategi QA, Kasus Uji & Gerbang Rilis',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Strategi QA & Gerbang Rilis dalam Bahasa Indonesia baku berbasis kerangka test-manager: petakan risiko ke tingkat pengujian terkecil yang membuktikannya, susun tabel Kasus Uji ber-ID stabil (TC-01 dst.: Tujuan, Kaitan Risiko/REQ, Prasyarat, Data Uji, Hasil yang Diharapkan, Prioritas, Tipe Uji) mencakup alur normal dan alur gagal, serta tetapkan kriteria masuk/keluar pengujian, bukti uji wajib, dan aturan gerbang rilis.',
  },
  {
    id: 'risk_impact',
    label: '+ Risiko, Analisis Dampak & Keputusan Terbuka',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Analisis Risiko, Dampak Perubahan & Keputusan Terbuka dalam Bahasa Indonesia baku berbasis project-manager dan brd-writer: susun tabel risiko terprioritas (Risiko, Pemicu Spesifik, Mitigasi, Pemilik), panduan analisis dampak saat ruang lingkup/sumber berubah (bukti kedaluwarsa & verifikasi ulang), tabel Keputusan Terbuka (Keputusan, Pemilik, Alasan Penting, Rekomendasi), serta tabel Asumsi (Asumsi, Dampak Jika Keliru).',
  },
  {
    id: 'data_interfaces',
    label: '+ Tech Stack, Data, Kontrak Sistem & NFR',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Pemetaan Tech Stack, Inventaris Data, Kontrak Sistem & Batasan Non-Fungsional dalam Bahasa Indonesia baku sesuai brd-writer dan project-manager: susun tabel Tech Stack (Lapisan: Frontend/Backend/Database/Autentikasi/Integrasi/Hosting, Teknologi, Status: Fakta Dokumen vs Rekomendasi vs Terbuka, Alasan & Batasan Teknis), uraikan aturan kompatibilitas data yang relevan, kepemilikan & ketergantungan antar-sistem/API, sensitivitas data, serta batasan non-fungsional yang benar-benar relevan (tandai ambang yang belum disepakati sebagai terbuka tanpa mengarang angka).',
  },
  {
    id: 'review_assessment',
    label: '+ Tinjauan Kualitas & Tindakan Berikutnya (PM)',
    mode: 'append' as RefineMode,
    prompt:
      'Tambahkan bab baru Tinjauan Kualitas Dokumen & Rencana dalam Bahasa Indonesia baku menggunakan kontrak tinjauan yysun/project-manager: awali dengan Penilaian Saat Ini (pisahkan fakta dari penilaian), lanjutkan dengan 3 sub-bagian ringkas Cacat Penghambat, Rekomendasi, dan Kelebihan Utama (tulis Tidak Ada bila kosong), lalu tutup dengan tepat satu Tindakan Berikutnya yang Disarankan secara konkret beserta alasan dan pemilik/prasyarat yang belum terpenuhi.',
  },
];

interface ParsedPrdSection {
  number: number;
  title: string;
  lower: string;
  body: string;
  charCount: number;
  hasFailureHandling: boolean;
}

const FAILURE_HANDLING_RE =
  /\b(gagal|error|ditolak|pengecualian|exception|fallback|timeout|konflik|conflict|retry|rollback|invalid|tidak\s+valid|failure|edge\s*case|boundary)\b/i;

function extractDocumentH2Sections(content: string): ParsedPrdSection[] {
  if (!content.trim()) return [];
  const withoutCode = content.replace(/```[\s\S]*?(```|$)/g, '');
  const sections: ParsedPrdSection[] = [];
  let current: { number: number; title: string; lower: string; lines: string[] } | null =
    null;
  let autoIndex = 0;

  const flushCurrent = () => {
    if (!current) return;
    const body = current.lines.join('\n').trim();
    sections.push({
      number: current.number,
      title: current.title,
      lower: current.lower,
      body,
      charCount: body.length,
      hasFailureHandling: FAILURE_HANDLING_RE.test(body),
    });
  };

  for (const line of withoutCode.split(/\r?\n/)) {
    const match = line.match(/^##\s+(?:(\d+)[.)]?\s+)?(.+)$/);
    if (match) {
      flushCurrent();
      autoIndex += 1;
      const explicitNum = match[1] ? parseInt(match[1], 10) : autoIndex;
      const cleanTitle = match[2].replace(/[*_`]/g, '').trim();
      if (!cleanTitle) {
        current = null;
        continue;
      }
      current = {
        number: Number.isFinite(explicitNum) ? explicitNum : autoIndex,
        title: cleanTitle,
        lower: cleanTitle.toLowerCase(),
        lines: [],
      };
      continue;
    }
    if (current) {
      current.lines.push(line);
    }
  }
  flushCurrent();
  return sections;
}

function extractDocumentRoles(content: string): string[] {
  const roles = new Set<string>();
  // Match User Stories: "Sebagai <Role>," / "As a <Role>,"
  const storyMatches = content.matchAll(
    /\b(?:sebagai|as\s+an?)\s+([A-Za-zÀ-ÿ0-9\s/&-]{2,36}?)(?:,|\s+(?:saya|i\s+want))/gi,
  );
  for (const m of storyMatches) {
    const role = m[1]?.trim();
    if (role && role.length >= 2) roles.add(role);
  }
  // Match persona table rows: "| **Rina (Product Manager)** |"
  const personaMatches = content.matchAll(
    /^\|\s*\*\*[^|()]{1,28}\(([^|()]{2,32})\)\*\*\s*\|/gm,
  );
  for (const m of personaMatches) {
    const role = m[1]?.trim();
    if (role) roles.add(role);
  }
  return Array.from(roles).slice(0, 4);
}

function extractShortProductSubject(title: string, content: string): string {
  const h1Match = content.match(/^#\s+(.+)$/m);
  const raw = (h1Match?.[1] || title || '').replace(/[*_`]/g, '').trim();
  if (!raw || /^dokumen\s+(?:baru|tanpa judul)$/i.test(raw)) return '';
  const beforeColon = raw.split(':')[0]?.trim() || raw;
  return beforeColon.length <= 28 ? beforeColon : `${beforeColon.slice(0, 25).trim()}...`;
}

function shortenHeadingTitle(title: string, maxLen = 24): string {
  const clean = title.replace(/^\d+[.)]?\s*/, '').trim();
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 3).trim()}...`;
}

interface DomainRuleSpec {
  id: string;
  signal: RegExp;
  alreadyCovered: RegExp;
  buildId: (subject: string, subjectTag: string, rolesHint: string) => Omit<RefineQuickAction, 'id'>;
  buildEn: (subject: string, subjectTag: string, rolesHint: string) => Omit<RefineQuickAction, 'id'>;
}

const CONTEXTUAL_DOMAIN_RULES: readonly DomainRuleSpec[] = [
  {
    id: 'ctx_payment_edge',
    signal:
      /\b(bayar|pembayaran|qris|invoice|faktur|tagihan|checkout|billing|payment|refund|saldo|transaksi|dompet|ewallet|stripe|midtrans|langganan|subscription|komisi|royalti|cicilan|pinjaman)\b/i,
    alreadyCovered: /refund|rekonsiliasi|reconcil|idempoten|chargeback|webhook\s*(?:gagal|fail)/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Alur Pembayaran Gagal, Refund & Rekonsiliasi',
      mode: 'append',
      reason: `Dokumen menyebut alur transaksi/pembayaran${subjectTag}, namun aturan gagal, refund, dan rekonsiliasi belum rinci.`,
      prompt: `Tambahkan bab baru Penanganan Transaksi Gagal, Idempotensi, Refund & Rekonsiliasi khusus untuk${subjectTag || ' produk ini'}: jelaskan penanganan callback/webhook terlambat atau ganda, status rekonsiliasi keuangan, alur pengembalian dana, serta tabel transisi status transaksi yang dapat diaudit.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ Payment Failures, Refund & Reconciliation',
      mode: 'append',
      reason: `Document mentions transactions/billing for${subjectTag || ' this product'} without failure or reconciliation rules.`,
      prompt: `Add a new section covering Payment Failure Handling, Idempotency, Refunds, and Reconciliation specifically for${subjectTag || ' this product'}: specify timeout/duplicate callback handling, settlement reconciliation states, user recovery paths, and an auditable state-transition table.`,
    }),
  },
  {
    id: 'ctx_booking_schedule',
    signal:
      /\b(booking|reservasi|jadwal|penjadwalan|antrean|queue|shift|slot|kalender|calendar|appointment|janji\s*temu|sewa|rental|syuting|kamar|kursi)\b/i,
    alreadyCovered:
      /bentrok\s*(?:jadwal|slot)|double\s*book|reschedule|pembatalan\s*(?:otomatis|sepihak)|no[-\s]?show|overbook/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Aturan Bentrok Jadwal, Pembatalan & Reschedule',
      mode: 'append',
      reason: `Dokumen memiliki alur penjadwalan/reservasi${subjectTag}, namun kebijakan bentrok slot, reschedule, dan no-show belum rinci.`,
      prompt: `Tambahkan bab baru Aturan Bentrok Jadwal, Pembatalan, Reschedule & Batas Kapasitas khusus untuk${subjectTag || ' sistem ini'}: jelaskan mekanisme penguncian slot agar tidak terjadi pemesanan ganda, batas waktu pembatalan/reschedule, penanganan keterlambatan atau no-show, dan daftar tunggu otomatis.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ Scheduling Conflicts, Cancellation & Reschedule',
      mode: 'append',
      reason: `Document involves booking/scheduling for${subjectTag || ' this product'} without conflict or cancellation policies.`,
      prompt: `Add a new section detailing Slot Locking, Double-Booking Prevention, Cancellation/Reschedule Windows, and No-Show Handling for${subjectTag || ' this system'}, including clear state transitions and exception paths.`,
    }),
  },
  {
    id: 'ctx_inventory_logistics',
    signal:
      /\b(stok|stock|inventori|inventory|gudang|warehouse|logistik|logistics|armada|fleet|kurir|pengiriman|shipment|palet|cold[-\s]?chain|sensor|suhu|barang|sku|aset|asset)\b/i,
    alreadyCovered:
      /stock\s*opname|selisih\s*stok|stok\s*(?:minus|habis)|backorder|chain\s*of\s*custody|proof\s*of\s*delivery|retur\s*barang/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Kontrol Stok, Selisih Lapangan & Retur',
      mode: 'append',
      reason: `Dokumen berkaitan dengan stok/aset/logistik${subjectTag}, namun aturan selisih, kehabisan stok, dan retur belum dirinci.`,
      prompt: `Tambahkan bab baru Kontrol Pergerakan Stok, Penanganan Selisih Lapangan & Alur Retur khusus untuk${subjectTag || ' operasional ini'}: uraikan validasi stok minus atau reservasi stok paralel, pencatatan bukti serah terima, penyesuaian selisih audit/opname, serta penanganan barang rusak atau retur.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ Stock Controls, Discrepancies & Returns',
      mode: 'append',
      reason: `Document covers inventory/assets/logistics for${subjectTag || ' this product'} without discrepancy or return rules.`,
      prompt: `Add a new section covering Concurrent Stock Locking, Field Discrepancy Reconciliation, Proof-of-Delivery/Handover, and Return/Damage Handling tailored to${subjectTag || ' this operation'}.`,
    }),
  },
  {
    id: 'ctx_ai_guardrails',
    signal:
      /\b(ai|llm|chatbot|prompt|rekomendasi|recommendation|machine\s*learning|prediksi|ocr|klasifikasi|otomatis\s*menghasilkan|generative|agent)\b/i,
    alreadyCovered:
      /hallucin|halusinasi|guardrail|human[-\s]in[-\s]the[-\s]loop|fallback\s*manual|evaluasi\s*(?:akurasi|model)|confidence\s*score/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Guardrail AI, Evaluasi Akurasi & Fallback Manual',
      mode: 'append',
      reason: `Dokumen memanfaatkan AI/otomasi${subjectTag}, namun batasan kualitas output dan fallback saat AI keliru belum diatur.`,
      prompt: `Tambahkan bab baru Guardrail AI, Evaluasi Kualitas Output & Jalur Fallback Manual khusus untuk${subjectTag || ' fitur AI ini'}: jelaskan batasan konten/privasi prompt, cara pengguna meninjau atau mengoreksi hasil AI, penanganan saat layanan AI timeout/limit, dan kriteria evaluasi akurasi yang dapat diukur.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ AI Guardrails, Evaluation & Manual Fallback',
      mode: 'append',
      reason: `Document relies on AI/automation for${subjectTag || ' this product'} without guardrails or fallback behavior.`,
      prompt: `Add a new section covering AI Output Guardrails, Prompt/Data Privacy Boundaries, Human-in-the-Loop Override, Provider Timeout Fallback, and Quality Evaluation criteria tailored to${subjectTag || ' this product'}.`,
    }),
  },
  {
    id: 'ctx_notifications_escalation',
    signal:
      /\b(notifikasi|notification|whatsapp|email|sms|pengingat|reminder|alert|peringatan|eskalasi|escalation|push|broadcast)\b/i,
    alreadyCovered:
      /throttl|opt[-\s]?out|preferensi\s*notifikasi|quiet\s*hours|gagal\s*kirim\s*(?:notifikasi|whatsapp|email)|delivery\s*status/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Strategi Notifikasi, Pengingat & Eskalasi',
      mode: 'append',
      reason: `Dokumen menyebut notifikasi/pengingat${subjectTag}, namun pemicu, kanal cadangan, dan aturan anti-spam belum rinci.`,
      prompt: `Tambahkan bab baru Strategi Notifikasi, Pengingat & Eskalasi khusus untuk${subjectTag || ' produk ini'}: susun matriks kejadian pemicu, kanal utama & cadangan (in-app/WhatsApp/email), penanganan gagal kirim, batas frekuensi (anti-spam), serta eskalasi bila tidak ditindaklanjuti.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ Notifications, Reminders & Escalation Rules',
      mode: 'append',
      reason: `Document mentions notifications/alerts for${subjectTag || ' this product'} without channel fallback or throttling rules.`,
      prompt: `Add a new section covering Notification Triggers, Channel Fallbacks, Delivery Failure Retries, Throttling/Opt-Out Controls, and Unacknowledged Escalation Rules tailored to${subjectTag || ' this product'}.`,
    }),
  },
  {
    id: 'ctx_rbac_matrix',
    signal:
      /\b(role|peran|persona|admin|hak\s*akses|izin|permission|rbac|login|autentikasi|auth|sso|oauth|approv|persetujuan|supervisor|manager)\b/i,
    alreadyCovered:
      /matriks\s*(?:hak\s*akses|izin|peran)|rbac|permission\s*matrix|access\s*matrix|authorization\s*matrix/i,
    buildId: (subject, _st, rolesHint) => ({
      label: `+ Matriks Hak Akses & Persetujuan${subject ? ` (${subject})` : ''}`,
      mode: 'append',
      reason: 'Dokumen memuat beberapa peran pengguna, tetapi matriks izin akses & alur persetujuan belum dipetakan.',
      prompt: `Tambahkan bab baru Matriks Hak Akses, Izin Peran (RBAC) & Alur Persetujuan${rolesHint ? ` untuk peran ${rolesHint}` : ' yang merujuk langsung pada peran pengguna di dokumen ini'}: petakan izin Lihat/Buat/Ubah/Hapus/Setujui per kapabilitas utama, perilaku saat akses ditolak, serta kebutuhan jejak audit.`,
    }),
    buildEn: (subject, _st, rolesHint) => ({
      label: `+ Role, Permission & Approval Matrix${subject ? ` (${subject})` : ''}`,
      mode: 'append',
      reason: 'Multiple user roles appear in the document without an explicit permission and approval matrix.',
      prompt: `Add a new Role, Permission (RBAC) & Approval Matrix section${rolesHint ? ` covering ${rolesHint}` : ' tailored to the exact user roles in this document'}: map Create/Read/Update/Delete/Approve boundaries, unauthorized responses, and audit constraints.`,
    }),
  },
  {
    id: 'ctx_api_resilience',
    signal:
      /\b(api|webhook|endpoint|sinkron|sync|offline|realtime|real-time|integrasi|integration|cache|antrean|third[-\s]?party|eksternal)\b/i,
    alreadyCovered:
      /retry|backoff|idempoten|konflik\s*(?:data|sinkron)|conflict\s*resolution|rate\s*limit|circuit\s*breaker/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Kontrak API, Retry & Resolusi Konflik Data',
      mode: 'append',
      reason: 'Dokumen menyebut integrasi/API/sinkronisasi tanpa aturan kegagalan jaringan & konflik data.',
      prompt: `Tambahkan bab baru Kontrak Integrasi API, Kebijakan Retry & Resolusi Konflik Data khusus untuk${subjectTag || ' sistem ini'}: uraikan batas payload/kepemilikan endpoint, penanganan timeout/rate-limit, mekanisme pemulihan saat koneksi terputus, dan pesan kesalahan yang teramati pengguna.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ API Contracts, Retries & Offline Conflicts',
      mode: 'append',
      reason: 'Integrations/sync are mentioned without explicit API failure, retry, or conflict rules.',
      prompt: `Add a new section detailing System/API Contracts, Failure Retries, Rate Limits, and Offline/Sync Conflict Resolution tailored to${subjectTag || ' this document'}: list request/response boundaries, timeout & retry policies, conflict rules, and observable error states.`,
    }),
  },
  {
    id: 'ctx_data_privacy',
    signal:
      /\b(rekam\s*medis|pasien|nik|ktp|pii|privasi|privacy|gdpr|uu\s*pdp|audit\s*log|enkripsi|sensitif|keuangan|pajak|dokumen\s*hukum|kontrak|bpjs)\b/i,
    alreadyCovered:
      /retensi|retention|penghapusan\s*data|data\s*deletion|masking|audit\s*trail|klasifikasi\s*data/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Privasi Data Sensitif, Retensi & Jejak Audit',
      mode: 'append',
      reason: 'Dokumen menangani data sensitif namun kebijakan retensi, masking, dan audit log belum lengkap.',
      prompt: `Tambahkan bab baru Perlindungan Data Sensitif, Retensi & Jejak Audit khusus untuk${subjectTag || ' produk ini'}: klasifikasikan kolom data sensitif, aturan masking/enkripsi akses, periode retensi & penghapusan (tandai yang belum ditetapkan sebagai Keputusan Terbuka), serta aktivitas kritis yang wajib dicatat di log audit.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ Data Privacy, Retention & Audit Trail',
      mode: 'append',
      reason: 'Document handles sensitive data without explicit retention, masking, or audit log rules.',
      prompt: `Add a new section covering Sensitive Data Classification, Masking/Encryption Access Rules, Retention & Deletion Policies (marking unestablished periods as Open Decisions), and Mandatory Audit Trail events for${subjectTag || ' this product'}.`,
    }),
  },
  {
    id: 'ctx_multitenant_isolation',
    signal:
      /\b(multi[-\s]?tenant|workspace|organisasi|cabang|outlet|toko|tenant|klien\s*b2b|perusahaan\s*klien|branch)\b/i,
    alreadyCovered:
      /isolasi\s*(?:tenant|data\s*cabang)|tenant\s*isolation|kuota\s*(?:workspace|tenant)|cross[-\s]?tenant/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Isolasi Multi-Tenant/Cabang & Batas Kuota',
      mode: 'append',
      reason: `Dokumen mendukung banyak workspace/cabang${subjectTag}, namun isolasi data dan batas kuota per tenant belum rinci.`,
      prompt: `Tambahkan bab baru Isolasi Data Multi-Tenant/Cabang & Kebijakan Kuota khusus untuk${subjectTag || ' platform ini'}: jelaskan pemisahan data antar-cabang/organisasi, aturan akses lintas-cabang untuk peran pusat, pembatasan kuota penggunaan, serta pencegahan kebocoran data lintas-tenant.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ Multi-Tenant Isolation & Workspace Quotas',
      mode: 'append',
      reason: `Document spans multiple workspaces/branches for${subjectTag || ' this platform'} without isolation or quota rules.`,
      prompt: `Add a new section defining Multi-Tenant/Branch Data Isolation, Cross-Branch HQ Permissions, Per-Tenant Usage Quotas, and Cross-Tenant Leakage Safeguards tailored to${subjectTag || ' this platform'}.`,
    }),
  },
  {
    id: 'ctx_mobile_field',
    signal:
      /\b(mobile|android|ios|pwa|lapangan|field|kamera|camera|gps|lokasi|geotag|qr\s*code|barcode|scan|memindai)\b/i,
    alreadyCovered:
      /izin\s*(?:kamera|gps|lokasi)|camera\s*permission|sinyal\s*lemah|low[-\s]?bandwidth|offline[-\s]?first/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Pengalaman Mobile, Izin Perangkat & Sinyal Lemah',
      mode: 'append',
      reason: `Dokumen melibatkan penggunaan mobile/perangkat lapangan${subjectTag} tanpa aturan izin perangkat & kondisi jaringan lemah.`,
      prompt: `Tambahkan bab baru Kebutuhan Mobile, Izin Perangkat (Kamera/GPS) & Kondisi Sinyal Lemah khusus untuk${subjectTag || ' aplikasi ini'}: uraikan perilaku saat izin kamera/lokasi ditolak, kompresi unggahan di jaringan lambat, penyimpanan sementara saat offline, dan tata letak responsif perangkat kecil.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ Mobile UX, Device Permissions & Low-Network Mode',
      mode: 'append',
      reason: `Document involves mobile/field usage for${subjectTag || ' this app'} without device permission or weak-network specs.`,
      prompt: `Add a new section covering Mobile/Field Constraints, Camera/GPS Permission Denial Handling, Low-Bandwidth Upload Behavior, and Local Offline Queueing tailored to${subjectTag || ' this application'}.`,
    }),
  },
  {
    id: 'ctx_analytics_reporting',
    signal:
      /\b(dashboard|laporan|report|analitik|analytics|grafik|chart|ekspor|export|csv|excel|pdf|kpi|metrik|burndown|monitoring)\b/i,
    alreadyCovered:
      /definisi\s*rumus|formula\s*perhitungan|freshness|keterlambatan\s*data|batas\s*baris\s*ekspor|export\s*limit/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Spesifikasi Metrik, Sumber Data & Ekspor Laporan',
      mode: 'append',
      reason: `Dokumen memuat dashboard/laporan${subjectTag}, namun definisi perhitungan metrik, filter, dan batas ekspor belum rinci.`,
      prompt: `Tambahkan bab baru Spesifikasi Laporan, Definisi Perhitungan Metrik & Aturan Ekspor khusus untuk${subjectTag || ' produk ini'}: jelaskan sumber data dan rumus tiap indikator utama, filter waktu/peran yang diizinkan, kesegaran data (real-time vs periodik), serta batas ukuran dan hak akses ekspor file.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ Metric Definitions, Data Freshness & Exports',
      mode: 'append',
      reason: `Document mentions dashboards/reports for${subjectTag || ' this product'} without formula, freshness, or export rules.`,
      prompt: `Add a new section defining Dashboard Metric Formulas, Source-of-Truth Data Freshness, Role-Scoped Filters, and Export Format/Size Limits tailored to${subjectTag || ' this product'}.`,
    }),
  },
  {
    id: 'ctx_onboarding_migration',
    signal:
      /\b(migrasi|migration|legacy|impor|import|onboarding|excel|spreadsheet|manual|kertas|perpindahan|rollout)\b/i,
    alreadyCovered:
      /rencana\s*migrasi|migration\s*plan|rollback\s*plan|cutover|uji\s*coba\s*migrasi|dry[-\s]?run/i,
    buildId: (_s, subjectTag) => ({
      label: '+ Rencana Migrasi Data, Onboarding & Rollout',
      mode: 'append',
      reason: `Dokumen menyebut transisi dari sistem/cara lama${subjectTag}, namun strategi migrasi data dan rollout bertahap belum rinci.`,
      prompt: `Tambahkan bab baru Strategi Migrasi Data, Onboarding Pengguna & Rencana Rollout Bertahap khusus untuk${subjectTag || ' inisiatif ini'}: uraikan validasi dan pembersihan data lama, alur onboarding hari pertama, tahapan pilot ke produksi, serta kriteria dan prosedur rollback bila terjadi kendala.`,
    }),
    buildEn: (_s, subjectTag) => ({
      label: '+ Data Migration, Onboarding & Staged Rollout',
      mode: 'append',
      reason: `Document mentions transitioning from legacy/manual processes for${subjectTag || ' this product'} without migration or rollout plans.`,
      prompt: `Add a new section covering Legacy Data Migration & Validation, First-Time User Onboarding, Phased Rollout Criteria, and Rollback Triggers tailored to${subjectTag || ' this initiative'}.`,
    }),
  },
];

/**
 * Generates instant, zero-API-cost Co-Pilot action chips tailored to the active document's
 * actual headings, section depth, detected roles, broad domain signals, gaps, and language (ID/EN).
 */
export function buildLocalContextualRefineActions(params: {
  title: string;
  content: string;
  summary?: string;
}): RefineQuickAction[] {
  const content = (params.content || '').trim();
  if (!content || content.length < 40) return [];

  const lang = detectPrdLanguage(content || params.title);
  const sections = extractDocumentH2Sections(content);
  const roles = extractDocumentRoles(content);
  const rolesHint = roles.length > 0 ? roles.join(', ') : '';
  const subject = extractShortProductSubject(params.title, content);
  const subjectTag = subject ? ` ${subject}` : '';
  const corpus = `${params.title}\n${params.summary || ''}\n${content}`.toLowerCase();

  const findSection = (pattern: RegExp) =>
    sections.find((s) => pattern.test(s.lower));

  const workflowSec = findSection(
    /alur|workflow|user\s*stor|kebutuhan|requirement|fitur|feature/,
  );
  const techOrArchSec = findSection(
    /arsitektur|tech\s*stack|antarmuka|interface|integrasi|api|data/,
  );
  const qaSec = findSection(
    /qa|uji|test|kriteria\s*penerimaan|acceptance|verifikasi/,
  );
  const deliverySec = findSection(
    /pengiriman|delivery|rencana\s*kerja|roadmap|dependensi|ketergantungan|milestone/,
  );
  const riskOrDecisionSec = findSection(
    /risiko|risk|keputusan\s*terbuka|open\s*decision|asumsi|assumption/,
  );
  const nfrSec = findSection(
    /non[-\s]?fungsional|nfr|keamanan|security|performa|performance|operasional/,
  );

  // Detect the thinnest non-intro section lacking failure/edge-case coverage so ANY document topic gets targeted sharpening
  const shallowSection = sections
    .filter(
      (s) =>
        !/ringkasan|summary|latar\s*belakang|background|mengapa|why\s*this|ruang\s*lingkup|scope|keputusan|decision|asumsi|assumption/i.test(
          s.lower,
        ) &&
        s.number !== workflowSec?.number,
    )
    .sort((a, b) => {
      const aScore = a.charCount + (a.hasFailureHandling ? 450 : 0);
      const bScore = b.charCount + (b.hasFailureHandling ? 450 : 0);
      return aScore - bScore;
    })[0];

  const actions: RefineQuickAction[] = [];
  const pushUnique = (action: RefineQuickAction) => {
    if (actions.length >= 6) return;
    if (actions.some((a) => a.id === action.id)) return;
    actions.push(action);
  };

  // 1. Add up to 2 highest-signal domain-specific missing sections from the 12-domain detector catalog
  let domainCount = 0;
  for (const rule of CONTEXTUAL_DOMAIN_RULES) {
    if (domainCount >= 2) break;
    if (rule.signal.test(corpus) && !rule.alreadyCovered.test(corpus)) {
      const built =
        lang === 'en'
          ? rule.buildEn(subject, subjectTag, rolesHint)
          : rule.buildId(subject, subjectTag, rolesHint);
      pushUnique({ id: rule.id, ...built });
      domainCount += 1;
    }
  }

  if (lang === 'en') {
    // 2. Targeted sharpening of real existing sections in THIS document
    if (workflowSec) {
      pushUnique({
        id: 'ctx_sharpen_workflow',
        label: `Sharpen Sec ${workflowSec.number}: Edge Cases & Failures`,
        mode: 'correct',
        reason: `Deepen Section ${workflowSec.number} (${workflowSec.title}) with validation & failure paths.`,
        prompt: `Revise ONLY Section ${workflowSec.number} (${workflowSec.title}) to sharpen exception handling, input validation boundaries, role/state restrictions, and concrete failure recovery paths for every core workflow step without rewriting other sections.`,
      });
    }

    if (shallowSection && (!shallowSection.hasFailureHandling || shallowSection.charCount < 450)) {
      pushUnique({
        id: `ctx_sharpen_shallow_${shallowSection.number}`,
        label: `Sharpen Sec ${shallowSection.number}: ${shortenHeadingTitle(shallowSection.title, 22)}`,
        mode: 'correct',
        reason: `Section ${shallowSection.number} (${shallowSection.title}) is still brief or lacks concrete rules/edge cases.`,
        prompt: `Revise ONLY Section ${shallowSection.number} (${shallowSection.title}) to deepen concrete operational details, boundary rules, exceptions, and observable criteria directly tied to${subjectTag || ' this product'} without changing any other sections.`,
      });
    }

    // 3. Fill genuine structural gaps (skipping sections that already exist)
    if (!qaSec) {
      pushUnique({
        id: 'ctx_missing_qa',
        label: '+ Risk-Based QA Test Cases & Release Gate',
        mode: 'append',
        reason: 'Document does not yet have a dedicated QA test case & release gate section.',
        prompt: `Add a new Risk-Based QA Strategy, Test Cases (TC-01+), and Release Gate section grounded directly in the requirements of${subjectTag || ' this document'}, covering happy paths, critical failure scenarios, required evidence, and release criteria.`,
      });
    } else if (actions.length < 5) {
      pushUnique({
        id: 'ctx_sharpen_qa',
        label: `Sharpen Sec ${qaSec.number}: Negative Test Cases`,
        mode: 'correct',
        reason: `Expand Section ${qaSec.number} (${qaSec.title}) with concrete negative & boundary test cases.`,
        prompt: `Revise ONLY Section ${qaSec.number} (${qaSec.title}) by adding concrete negative, boundary, and role-restriction test cases (TC-01+) with explicit test data and observable expected results grounded in this document.`,
      });
    }

    if (!deliverySec) {
      pushUnique({
        id: 'ctx_missing_delivery',
        label: '+ Delivery Tasks & Blocking Dependencies',
        mode: 'append',
        reason: 'Document does not yet break work into verifiable delivery tasks.',
        prompt: `Add a new Delivery Plan & Dependencies section decomposing${subjectTag || ' this product'} into independently verifiable outcome tasks (T-01+), real blocking dependencies only, parallel tracks, and verifiable completion evidence.`,
      });
    }

    if (!riskOrDecisionSec) {
      pushUnique({
        id: 'ctx_missing_risks',
        label: '+ Risks, Assumptions & Open Decisions',
        mode: 'append',
        reason: 'Explicit risks, labeled assumptions, and open decisions are still missing.',
        prompt: `Add a new Risks, Assumptions & Open Decisions section tailored to${subjectTag || ' this document'}: include prioritized risks (trigger, mitigation, owner), unresolved decisions (owner, impact, recommendation), and labeled assumptions with impact_if_false.`,
      });
    }

    if (!techOrArchSec && !nfrSec) {
      pushUnique({
        id: 'ctx_missing_tech',
        label: '+ Tech Stack, Data Model & NFRs',
        mode: 'append',
        reason: 'Technical stack, data entities, and non-functional constraints are not yet specified.',
        prompt: `Add a new Tech Stack, Core Data Entities & Non-Functional Constraints section for${subjectTag || ' this product'}, separating confirmed stack facts from recommendations and flagging unagreed thresholds as open decisions.`,
      });
    } else if (techOrArchSec && actions.length < 5) {
      pushUnique({
        id: 'ctx_sharpen_tech',
        label: `Sharpen Sec ${techOrArchSec.number}: Data & API Boundaries`,
        mode: 'correct',
        reason: `Tighten Section ${techOrArchSec.number} (${techOrArchSec.title}) with ownership and constraints.`,
        prompt: `Revise ONLY Section ${techOrArchSec.number} (${techOrArchSec.title}) to clarify system/API ownership, data sensitivity boundaries, and confirmed vs recommended Tech Stack choices without altering other sections.`,
      });
    }

    if (actions.length < 5) {
      pushUnique({
        id: 'ctx_ops_observability',
        label: '+ Operations, Monitoring & Incident Recovery',
        mode: 'append',
        reason: 'Operational readiness, logging, alerting, and support runbooks are not yet covered.',
        prompt: `Add a new Operational Readiness, Monitoring & Incident Recovery section for${subjectTag || ' this product'}: define key health indicators, critical failure alerts, user-facing fallback states, and support escalation steps.`,
      });
    }

    return actions.slice(0, 5);
  }

  // Bahasa Indonesia: 2. Targeted sharpening of real existing sections
  if (workflowSec) {
    pushUnique({
      id: 'ctx_sharpen_workflow',
      label: `Pertajam Bab ${workflowSec.number}: Skenario Gagal & Validasi`,
      mode: 'correct',
      reason: `Perdalam Bab ${workflowSec.number} (${workflowSec.title}) dengan aturan pengecualian dan validasi.`,
      prompt: `Perbaiki HANYA Bab ${workflowSec.number} (${workflowSec.title}) dengan menambahkan aturan validasi input, batasan izin antar-peran, kasus tepi (edge cases), dan perilaku pemulihan saat proses gagal pada tiap tahapan utamanya tanpa mengubah bab lain.`,
    });
  }

  if (shallowSection && (!shallowSection.hasFailureHandling || shallowSection.charCount < 450)) {
    pushUnique({
      id: `ctx_sharpen_shallow_${shallowSection.number}`,
      label: `Pertajam Bab ${shallowSection.number}: ${shortenHeadingTitle(shallowSection.title, 22)}`,
      mode: 'correct',
      reason: `Bab ${shallowSection.number} (${shallowSection.title}) masih ringkas atau belum memuat aturan batas & skenario gagal.`,
      prompt: `Perbaiki HANYA Bab ${shallowSection.number} (${shallowSection.title}) dengan memperdalam detail operasional, aturan batas, skenario gagal/pengecualian, serta kriteria teramati yang spesifik untuk${subjectTag || ' produk ini'} tanpa mengubah bab lain.`,
    });
  }

  // 3. Fill genuine structural gaps (skipping sections already covered)
  if (!qaSec) {
    pushUnique({
      id: 'ctx_missing_qa',
      label: '+ Kasus Uji QA Berbasis Risiko & Gerbang Rilis',
      mode: 'append',
      reason: 'Dokumen belum memiliki bab khusus Kasus Uji QA & Gerbang Rilis.',
      prompt: `Tambahkan bab baru Strategi QA, Kasus Uji (TC-01 dst.) & Gerbang Rilis yang langsung merujuk kebutuhan di dokumen${subjectTag}: sertakan tabel kasus uji alur normal dan alur gagal, data uji, hasil teramati, bukti wajib, serta kriteria lolos rilis.`,
    });
  } else if (actions.length < 5) {
    pushUnique({
      id: 'ctx_sharpen_qa',
      label: `Pertajam Bab ${qaSec.number}: Kasus Uji Negatif & Bukti`,
      mode: 'correct',
      reason: `Lengkapi Bab ${qaSec.number} (${qaSec.title}) dengan skenario uji negatif dan kriteria bukti.`,
      prompt: `Perbaiki HANYA Bab ${qaSec.number} (${qaSec.title}) dengan menambahkan skenario uji negatif, batas peran/status, data uji konkret, dan bukti verifikasi teramati yang wajib dikumpulkan sebelum rilis tanpa mengubah bab lain.`,
    });
  }

  if (!deliverySec) {
    pushUnique({
      id: 'ctx_missing_delivery',
      label: '+ Rencana Pengiriman & Ketergantungan Tugas',
      mode: 'append',
      reason: 'Dokumen belum memiliki rincian tugas delivery berorientasi hasil dan dependensinya.',
      prompt: `Tambahkan bab baru Rencana Pengiriman & Ketergantungan khusus untuk${subjectTag || ' produk ini'}: pecah implementasi menjadi tugas berorientasi hasil ber-ID T-01 dst. yang dapat diverifikasi mandiri, ketergantungan penghalang nyata saja, urutan jalur kritis, dan bukti selesai tiap tugas.`,
    });
  }

  if (!riskOrDecisionSec) {
    pushUnique({
      id: 'ctx_missing_risks',
      label: '+ Risiko Teknis, Asumsi & Keputusan Terbuka',
      mode: 'append',
      reason: 'Daftar risiko terprioritas, asumsi berlabel, dan keputusan terbuka belum tercatat.',
      prompt: `Tambahkan bab baru Risiko, Asumsi & Keputusan Terbuka yang spesifik untuk${subjectTag || ' dokumen ini'}: susun tabel risiko (Risiko, Pemicu, Mitigasi, Pemilik), tabel Keputusan Terbuka (Keputusan, Pemilik, Alasan Penting, Rekomendasi), serta tabel Asumsi beserta dampak jika keliru.`,
    });
  }

  if (!techOrArchSec && !nfrSec) {
    pushUnique({
      id: 'ctx_missing_tech',
      label: '+ Pemetaan Tech Stack, Model Data & NFR',
      mode: 'append',
      reason: 'Tech Stack, entitas data, dan kebutuhan non-fungsional belum dirinci.',
      prompt: `Tambahkan bab baru Pemetaan Tech Stack, Entitas Data Utama & Kebutuhan Non-Fungsional untuk${subjectTag || ' produk ini'}, membedakan tegas stack fakta vs rekomendasi dan menandai ambang performa/keamanan yang belum disepakati sebagai Keputusan Terbuka.`,
    });
  } else if (techOrArchSec && actions.length < 5) {
    pushUnique({
      id: 'ctx_sharpen_tech',
      label: `Pertajam Bab ${techOrArchSec.number}: Tech Stack & Batas Data`,
      mode: 'correct',
      reason: `Perjelas Bab ${techOrArchSec.number} (${techOrArchSec.title}) dengan batas data & kepemilikan komponen.`,
      prompt: `Perbaiki HANYA Bab ${techOrArchSec.number} (${techOrArchSec.title}) untuk memperjelas pemisahan Tech Stack yang sudah ditetapkan vs rekomendasi, kepemilikan antarmuka/API, serta aturan sensitivitas data tanpa mengubah bab lain.`,
    });
  }

  if (actions.length < 5) {
    pushUnique({
      id: 'ctx_ops_observability',
      label: '+ Kesiapan Operasional, Monitoring & Pemulihan',
      mode: 'append',
      reason: 'Pemantauan operasional, logging, alerting, dan dukungan insiden belum dibahas.',
      prompt: `Tambahkan bab baru Kesiapan Operasional, Pemantauan (Monitoring) & Penanganan Insiden khusus untuk${subjectTag || ' produk ini'}: tentukan indikator kesehatan sistem, kondisi peringatan kritis, respons fallback saat layanan terganggu, dan alur eskalasi dukungan.`,
    });
  }

  if (actions.length < 5) {
    pushUnique({
      id: 'ctx_quality_review',
      label: '+ Tinjauan Celah Spesifikasi & Langkah Berikutnya',
      mode: 'append',
      reason: 'Evaluasi kelengkapan dokumen saat ini untuk menemukan celah sebelum masuk pengembangan.',
      prompt: `Tambahkan bab baru Tinjauan Kualitas & Celah Spesifikasi untuk dokumen${subjectTag}: rangkum Penilaian Saat Ini (pisahkan fakta dari penilaian), Cacat Penghambat, Rekomendasi prioritas, Kelebihan Utama, dan satu Tindakan Berikutnya yang paling mendesak.`,
    });
  }

  return actions.slice(0, 5);
}

/**
 * Builds an on-demand AI prompt that inspects the active PRD document across broad
 * product, business, UX, data, technical, security, operations, rollout, and QA dimensions,
 * returning 5 tailored Co-Pilot action chips (mix of `append` and `correct`) in strict JSON.
 */
export function buildCopilotSuggestionPrompts(params: {
  title: string;
  content: string;
  summary?: string;
  excludeLabels?: string[];
  count?: number;
}): {
  systemPrompt: string;
  userPrompt: string;
} {
  const count = Math.max(3, Math.min(6, params.count ?? 5));
  const lang = detectPrdLanguage(params.content || params.title);
  const sections = extractDocumentH2Sections(params.content);
  const headingOutline =
    sections.length > 0
      ? sections
          .map((s) => {
            const depthNote =
              lang === 'en'
                ? `${s.charCount < 350 ? 'brief, ' : ''}~${s.charCount} chars${s.hasFailureHandling ? '' : ', no failure/edge cases yet'}`
                : `${s.charCount < 350 ? 'ringkas, ' : ''}~${s.charCount} karakter${s.hasFailureHandling ? '' : ', belum ada skenario gagal'}`;
            return `## ${s.number}. ${s.title} (${depthNote})`;
          })
          .join('\n')
      : lang === 'en'
        ? '(No numbered sections yet)'
        : '(Belum ada bab bernomor)';

  const compressedDoc = compressPrdContextLongLLMLingua({
    currentContent: params.content,
    instruction:
      'Analyze product domain, user roles, business rules, UX edge cases, data/API contracts, security/compliance, rollout/operations, QA gaps, and thin existing sections to propose the highest-impact next refinements',
    mode: 'append',
    targetTokenBudget: 1200,
  }).compressedPrompt;

  const excludeList = (params.excludeLabels ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(-15);

  if (lang === 'en') {
    const excludeBlock =
      excludeList.length > 0
        ? `\nNEVER repeat or closely reword any of these previous suggestions — explore completely different product, UX, technical, operational, or business dimensions instead: ${excludeList.join(' | ')}.`
        : '';

    const systemPrompt = `You are a Principal Product, UX, Architecture & Delivery Co-Pilot analyzing a specific PRD/BRD document.
Return ONLY a valid JSON array of exactly ${count} diverse, high-impact quick-action suggestions (zero markdown prose before or after).
Think BROADLY across whatever dimensions genuinely matter most for THIS document — do NOT limit yourself to a fixed checklist:
- Domain & Business Logic (pricing/quotas, approval flows, booking/stock/payment rules, SLAs, policy exceptions)
- UX & User Journey (onboarding, empty/error/loading states, notifications/reminders, mobile/offline/accessibility edge cases)
- Data, Architecture & Integrations (core entity model, API/webhook contracts, sync conflicts, multi-tenant isolation, legacy migration)
- Security, Privacy & Operations (RBAC matrix, sensitive data retention, audit trail, monitoring/alerting, phased rollout & rollback)
- Quality & Delivery (sharpening thin/ambiguous existing sections, negative/boundary test cases, outcome tasks, open decisions)

Mix "append" (high-value missing angles tailored to this product) and "correct" (sharpening specific existing numbered sections from the outline, especially brief ones or those missing failure handling).
Every suggestion MUST reference concrete actors, features, domain realities, or exact section numbers from THIS document — NEVER generic template labels.
Each JSON object must have exact keys:
- "label": concise button text (max 50 chars). Start with "+ " when mode is "append", or "Sharpen Sec <N>: " when mode is "correct".
- "mode": strictly "append" or "correct".
- "prompt": concrete 1-2 sentence AI instruction naming specific actors, flows, rules, or exact section number ("Section N") from this document.
- "reason": 1 short sentence explaining why this angle matters for this specific document.`;

    const userPrompt = `Document Title: ${params.title || 'Untitled PRD'}
${params.summary?.trim() ? `Original Prompt / Summary: ${params.summary.trim()}\n` : ''}Existing Section Outline & Depth:
${headingOutline}

Document Context:
---
${compressedDoc}
---${excludeBlock}

Return ONLY the JSON array of ${count} diverse, document-specific Co-Pilot actions:`;

    return { systemPrompt, userPrompt };
  }

  const excludeBlock =
    excludeList.length > 0
      ? `\nDILARANG mengulang atau memparafrasekan saran yang sudah pernah muncul berikut — eksplorasi sudut pandang bisnis, UX, data, teknis, operasional, atau keamanan yang BERBEDA: ${excludeList.join(' | ')}.`
      : '';

  const systemPrompt = `Kamu adalah Co-Pilot Product, UX, Arsitektur & Delivery yang menganalisis isi dokumen PRD/BRD spesifik di bawah ini.
Keluarkan HANYA JSON array valid berisi tepat ${count} saran aksi cepat yang beragam, tajam, dan bernilai tinggi (tanpa teks pengantar atau penutup di luar JSON) dalam 100% Bahasa Indonesia baku.
Berpikirlah SECARA LUAS melintasi semua dimensi yang paling relevan untuk kebutuhan nyata dokumen ini — JANGAN terpaku pada daftar bab template tertentu saja:
- Logika Bisnis & Domain Produk (aturan pengecualian bisnis, alur persetujuan/eskalasi, kebijakan pembatalan/komisi/kuota, SLA, transaksi/stok/jadwal sesuai industri produknya)
- Pengalaman Pengguna (UX) & Alur Nyata (onboarding pengguna baru, empty/error/loading states, strategi notifikasi/pengingat, perilaku mobile/sinyal lemah/aksesibilitas)
- Data, Arsitektur & Integrasi (model entitas & relasi data, kontrak API/webhook pihak ketiga, resolusi konflik/idempotensi, isolasi multi-tenant, migrasi data lama)
- Keamanan, Privasi & Operasional (matriks izin peran RBAC, klasifikasi/retensi data sensitif, jejak audit, monitoring/alerting insiden, rencana rollout bertahap & rollback)
- Kualitas & Pengiriman (menajamkan bab yang masih ringkas/ambigu, kasus uji negatif/batas, pemecahan tugas delivery & keputusan terbuka)

Kombinasikan mode "append" (menambah sudut/bab penting yang benar-benar belum ada) dan mode "correct" (mempertajam bab bernomor spesifik dari daftar bab, terutama yang masih ringkas atau belum punya skenario gagal).
Setiap saran WAJIB menyebut nama produk, peran pengguna, fitur, aturan domain, atau nomor bab spesifik ("Bab N") dari dokumen ini — DILARANG menghasilkan label template umum.
Setiap objek JSON wajib memiliki field persis berikut:
- "label": teks tombol ringkas (maksimal 50 karakter). Awali "+ " jika mode "append", atau "Pertajam Bab <N>: " jika mode "correct".
- "mode": wajib "append" atau "correct".
- "prompt": instruksi AI 1-2 kalimat yang konkret, menyebut aktor/fitur/domain atau nomor bab spesifik ("Bab N") dari dokumen ini.
- "reason": 1 kalimat singkat alasan kenapa sudut pandang ini penting untuk melengkapi celah dokumen ini.`;

  const userPrompt = `Judul Dokumen: ${params.title || 'Dokumen PRD'}
${params.summary?.trim() ? `Ringkasan / Prompt Awal: ${params.summary.trim()}\n` : ''}Daftar Bab & Kedalaman Saat Ini:
${headingOutline}

Konteks Isi Dokumen:
---
${compressedDoc}
---${excludeBlock}

Keluarkan HANYA JSON array berisi ${count} saran aksi Co-Pilot yang luas, beragam, dan spesifik untuk dokumen ini:`;

  return { systemPrompt, userPrompt };
}

export function parseCopilotRefineSuggestions(
  rawText: string,
  excludeLabels: string[] = [],
): RefineQuickAction[] {
  if (!rawText.trim()) return [];

  let cleaned = rawText.trim();
  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    cleaned = fencedMatch[1].trim();
  }

  const tryParse = (candidate: string): unknown => {
    try {
      return JSON.parse(candidate);
    } catch {
      return null;
    }
  };

  let parsed = tryParse(cleaned);
  if (!parsed) {
    const startIdx = cleaned.indexOf('[');
    const endIdx = cleaned.lastIndexOf(']');
    if (startIdx !== -1 && endIdx > startIdx) {
      parsed = tryParse(cleaned.slice(startIdx, endIdx + 1));
    }
  }

  const rawItems: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? Array.isArray((parsed as { suggestions?: unknown[] }).suggestions)
        ? (parsed as { suggestions: unknown[] }).suggestions
        : Array.isArray((parsed as { actions?: unknown[] }).actions)
          ? (parsed as { actions: unknown[] }).actions
          : []
      : [];

  const seenLabels: string[] = [];
  const results: RefineQuickAction[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;

    const rawLabel = typeof obj.label === 'string' ? obj.label.trim() : '';
    const rawPrompt = typeof obj.prompt === 'string' ? obj.prompt.trim() : '';
    if (!rawLabel || rawPrompt.length < 15) continue;

    const rawMode =
      typeof obj.mode === 'string' ? obj.mode.trim().toLowerCase() : 'append';
    const mode: RefineMode =
      rawMode === 'correct'
        ? 'correct'
        : rawMode === 'rewrite'
          ? 'rewrite'
          : 'append';

    let label = rawLabel.replace(/\s+/g, ' ').slice(0, 64).trim();
    if (mode === 'append' && !label.startsWith('+')) {
      label = `+ ${label}`;
    }

    if (isNearDuplicateTitle(label, seenLabels)) continue;
    seenLabels.push(label);

    const reason =
      typeof obj.reason === 'string' && obj.reason.trim()
        ? obj.reason.trim()
        : undefined;

    results.push({
      id: `ai-copilot-${i + 1}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
      label,
      mode,
      prompt: rawPrompt,
      reason,
    });
  }

  const freshOnly = results.filter(
    (item) => !isNearDuplicateTitle(item.label, excludeLabels),
  );
  return (freshOnly.length > 0 ? freshOnly : results).slice(0, 6);
}

export const WIZARD_PLATFORM_OPTIONS = [
  'Web App',
  'Mobile iOS/Android',
  'Mobile Responsive (PWA)',
  'Desktop App',
  'REST API / Backend',
] as const;

export interface AiProductIdeaSuggestion {
  name: string;
  productName: string;
  problemAndIdea: string;
  targetUsers: string;
  platforms: string[];
  keyFeatures: string;
}

export const IDEA_DOMAIN_POOL: readonly string[] = [
  // Operasional Bisnis, Industri & Logistik
  'pengadaan barang & tender vendor',
  'audit kualitas produksi pabrik',
  'manajemen armada kendaraan & pemakaian BBM',
  'penyewaan alat berat & jadwal perawatan',
  'percetakan custom & pelacakan pesanan produksi',
  'logistik rantai dingin (cold-chain) & sensor suhu',
  'administrasi ekspor-impor & dokumen kepabeanan',
  'operasional gudang 3PL & pencatatan palet',
  'kalibrasi alat ukur & inspeksi keselamatan industri',
  'layanan teknisi lapangan & klaim garansi purnajual',
  // Kesehatan, Sains & Layanan Publik
  'farmasi apotek & kontrol kedaluwarsa obat',
  'laboratorium uji sampel & pelaporan hasil',
  'klinik hewan, rekam medis & jadwal grooming',
  'layanan homecare lansia & catatan perawat kunjungan',
  'koordinasi donor darah & distribusi stok labu',
  'pemantauan kualitas air, udara & kebisingan wilayah',
  'koordinasi relawan & logistik tanggap darurat bencana',
  'administrasi warga RT/RW, iuran & surat pengantar desa',
  // Kreatif, Media, Event & Komunitas
  'manajemen produksi film, kru & jadwal syuting',
  'booking studio musik, alat rekaman & ruang latihan',
  'pengelolaan lisensi aset kreatif & pembagian royalti',
  'penyelenggaraan turnamen e-sport & papan skor komunitas',
  'kurasi pameran seni, tiket & katalog galeri',
  'penerbitan buku, alur penyuntingan naskah & percetakan',
  'manajemen produksi podcast & penjadwalan narasumber',
  'manajemen event konferensi, check-in & sponsor',
  // Properti, Gaya Hidup, Otomotif & Jasa Harian
  'manajemen kos/apartemen, kontrak sewa & tagihan utilitas',
  'operasional laundry kiloan, dry-clean & pelacakan cucian',
  'bengkel motor/mobil, riwayat servis & pengingat berkala',
  'katering langganan harian & penyesuaian menu diet',
  'salon/barbershop, reservasi kursi & hitung komisi kapster',
  'penitipan anak (daycare) & laporan aktivitas harian orang tua',
  'operator wisata lokal, jadwal pemandu & paket perjalanan',
  'studio kebugaran, kelas kelompok & jadwal personal trainer',
  // Keuangan, Hukum, Koperasi & SDM
  'rekonsiliasi faktur, bukti potong & pelaporan pajak UMKM',
  'pengajuan & verifikasi klaim asuransi mikro',
  'manajemen kontrak hukum & pengingat perpanjangan otomatis',
  'operasional koperasi simpan pinjam & cicilan anggota',
  'onboarding karyawan baru & pemantauan sertifikasi K3',
  'pelacakan aset IT & peminjaman perangkat kantor',
  'seleksi beasiswa, pencairan & laporan dana hibah',
  'penjadwalan shift pekerja lepas & pencatatan lembur',
  // Pangan, Pertanian, Lingkungan & Edukasi
  'budidaya tambak ikan/udang, jadwal pakan & kualitas air',
  'kebun hidroponik, pemantauan nutrisi & distribusi panen',
  'bank sampah, penimbangan setoran & daur ulang warga',
  'pemantauan energi gedung & panel surya komersial',
  'bimbingan belajar, presensi & laporan perkembangan siswa',
  'manajemen magang kampus, logbook & evaluasi mentor',
];

function shuffleStrings(items: readonly string[], seed?: number): string[] {
  const arr = [...items];
  let rng = seed ?? Date.now() ^ Math.floor(Math.random() * 0x7fffffff);
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 0xffffffff;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Draws `count` distinct domains from a session shuffle-bag deck so consecutive clicks
 * never repeat the same industry until the entire 48-domain catalog has been cycled.
 */
export function drawUnusedIdeaDomains(
  deck: string[],
  count: number,
  seed?: number,
): string[] {
  const target = Math.max(1, Math.min(IDEA_DOMAIN_POOL.length, count));
  const picked: string[] = [];
  const pickedSet = new Set<string>();

  while (picked.length < target) {
    if (deck.length === 0) {
      const fresh = shuffleStrings(IDEA_DOMAIN_POOL, seed);
      deck.push(...fresh);
    }
    const candidate = deck.pop();
    if (candidate && !pickedSet.has(candidate)) {
      picked.push(candidate);
      pickedSet.add(candidate);
    }
  }
  return picked;
}

export function buildProductIdeaSuggestionPrompts(options?: {
  language?: 'id' | 'en';
  excludeNames?: string[];
  forcedDomains?: string[];
  count?: number;
  seed?: number;
}): {
  systemPrompt: string;
  userPrompt: string;
} {
  const lang = options?.language ?? 'id';
  const count = Math.max(1, Math.min(5, options?.count ?? 3));
  const excludeList = (options?.excludeNames ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(-30);
  const domains =
    options?.forcedDomains && options.forcedDomains.length >= count
      ? options.forcedDomains.slice(0, count)
      : shuffleStrings(IDEA_DOMAIN_POOL, options?.seed).slice(0, count);
  const nonce = (options?.seed ?? Math.floor(Math.random() * 1_000_000))
    .toString(36)
    .toUpperCase();
  const validPlatforms = WIZARD_PLATFORM_OPTIONS.join(', ');
  const domainAssignmentLines = domains
    .map((domain, idx) => `${idx + 1}. ${domain}`)
    .join('\n');

  if (lang === 'en') {
    const systemPrompt = `You generate fresh, realistic software product ideas for a requirements wizard strictly in clear, natural English (never mix in other languages).
Return ONLY a valid JSON array of exactly ${count} objects, with zero markdown prose before or after.
Each object must strictly match its assigned industry slot and have these exact keys:
- "name": short chip label (2 to 4 words, unique)
- "productName": "BrandName: Short Functional Subtitle"
- "problemAndIdea": 2 concise concrete sentences describing a real operational workflow pain and how the software solves it (no hype buzzwords)
- "targetUsers": specific comma-separated user roles
- "platforms": array of 1 to 2 items chosen strictly from [${validPlatforms}]
- "keyFeatures": 4 to 5 concise comma-separated MVP capabilities`;

    const excludeBlock =
      excludeList.length > 0
        ? `\nNEVER repeat, reword, or closely duplicate any of these previously shown ideas: ${excludeList.join(' | ')}.`
        : '';

    const userPrompt = `Generate ${count} completely different product ideas (variation key: ${nonce}). Each item MUST belong to its assigned sector below (1 idea per sector, no substitutions):
${domainAssignmentLines}${excludeBlock}
Return ONLY the JSON array.`;

    return { systemPrompt, userPrompt };
  }

  const systemPrompt = `Kamu menghasilkan saran ide produk perangkat lunak yang segar, realistis, dan konkret untuk form penyusunan spesifikasi produk dalam 100% Bahasa Indonesia baku (tanpa kata bahasa Portugis/Spanyol/asing beraksen).
Keluarkan HANYA JSON array valid berisi tepat ${count} objek, tanpa teks pengantar, tanpa penjelasan tambahan, dan tanpa basa-basi.
Setiap objek wajib mengikuti tepat 1 sektor yang ditugaskan dan memiliki field persis berikut:
- "name": label tombol singkat (2 sampai 4 kata, unik, mencerminkan sektornya)
- "productName": "NamaProduk: Deskripsi Singkat"
- "problemAndIdea": 2 kalimat konkret tentang hambatan alur kerja nyata saat ini dan cara aplikasi menyelesaikannya (tanpa kata promosi klise)
- "targetUsers": daftar peran pengguna spesifik dipisah koma
- "platforms": array berisi 1 sampai 2 item yang dipilih persis dari [${validPlatforms}]
- "keyFeatures": 4 sampai 5 kapabilitas inti MVP dipisah koma`;

  const excludeBlock =
    excludeList.length > 0
      ? `\nDILARANG KERAS mengulang, mengganti judul, atau membuat variasi mirip dari ide yang sudah pernah muncul berikut: ${excludeList.join(' | ')}.`
      : '';

  const userPrompt = `Buat tepat ${count} ide produk perangkat lunak yang benar-benar berbeda (kode variasi: ${nonce}). Setiap ide WAJIB berasal dari sektor yang ditugaskan di bawah ini (1 ide untuk 1 sektor secara berurutan, jangan diganti ke topik klise seperti kasir/klinik umum kecuali memang ditugaskan):
${domainAssignmentLines}${excludeBlock}
Keluarkan HANYA JSON array valid.`;

  return { systemPrompt, userPrompt };
}

function normalizeSuggestedPlatforms(raw: unknown): string[] {
  const allowed = new Set<string>(WIZARD_PLATFORM_OPTIONS);
  if (!Array.isArray(raw)) return ['Web App'];
  const valid = raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => allowed.has(item));
  return valid.length > 0 ? Array.from(new Set(valid)).slice(0, 3) : ['Web App'];
}

function tokenizeTitleForDedup(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['dan', 'untuk', 'sistem', 'aplikasi', 'manajemen', 'app', 'the', 'for'].includes(w));
}

function isNearDuplicateTitle(candidate: string, existingList: string[]): boolean {
  const candLower = candidate.trim().toLowerCase();
  if (!candLower) return false;
  const candTokens = tokenizeTitleForDedup(candLower);
  for (const prev of existingList) {
    const prevLower = prev.trim().toLowerCase();
    if (!prevLower) continue;
    if (candLower === prevLower || candLower.includes(prevLower) || prevLower.includes(candLower)) {
      return true;
    }
    if (candTokens.length >= 2) {
      const prevSet = new Set(tokenizeTitleForDedup(prevLower));
      let overlap = 0;
      for (const tok of candTokens) {
        if (prevSet.has(tok)) overlap += 1;
      }
      if (overlap / candTokens.length >= 0.65) {
        return true;
      }
    }
  }
  return false;
}

export function parseProductIdeaSuggestions(
  rawText: string,
  excludeNames: string[] = [],
): AiProductIdeaSuggestion[] {
  if (!rawText.trim()) return [];

  let cleaned = rawText.trim();
  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    cleaned = fencedMatch[1].trim();
  }

  const tryParse = (candidate: string): unknown => {
    try {
      return JSON.parse(candidate);
    } catch {
      return null;
    }
  };

  let parsed = tryParse(cleaned);
  if (!parsed) {
    const startIdx = cleaned.indexOf('[');
    const endIdx = cleaned.lastIndexOf(']');
    if (startIdx !== -1 && endIdx > startIdx) {
      parsed = tryParse(cleaned.slice(startIdx, endIdx + 1));
    }
  }

  const rawItems: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { ideas?: unknown[] }).ideas)
      ? ((parsed as { ideas: unknown[] }).ideas)
      : [];

  const seenInBatch: string[] = [];
  const results: AiProductIdeaSuggestion[] = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const productName =
      typeof obj.productName === 'string' ? obj.productName.trim() : '';
    const problemAndIdea =
      typeof obj.problemAndIdea === 'string' ? obj.problemAndIdea.trim() : '';
    if (!productName || problemAndIdea.length < 15) continue;

    const rawName = typeof obj.name === 'string' ? obj.name.trim() : '';
    const name = rawName || productName.split(':')[0].trim().slice(0, 32);

    if (
      isNearDuplicateTitle(name, seenInBatch) ||
      isNearDuplicateTitle(productName, seenInBatch)
    ) {
      continue;
    }
    seenInBatch.push(name, productName);

    const targetUsers =
      typeof obj.targetUsers === 'string' ? obj.targetUsers.trim() : '';
    const keyFeatures =
      typeof obj.keyFeatures === 'string' ? obj.keyFeatures.trim() : '';

    results.push({
      name,
      productName,
      problemAndIdea,
      targetUsers,
      platforms: normalizeSuggestedPlatforms(obj.platforms),
      keyFeatures,
    });
  }

  // Prefer suggestions that do not duplicate or closely match previously shown ideas.
  const freshOnly = results.filter(
    (item) =>
      !isNearDuplicateTitle(item.name, excludeNames) &&
      !isNearDuplicateTitle(item.productName, excludeNames),
  );
  return (freshOnly.length > 0 ? freshOnly : results).slice(0, 5);
}
