---
name: prd-expert
description: >-
  Kerangka eksekusi manajemen produk berbasis phuryn/pm-skills (pm-execution: create-prd,
  user-stories INVEST, job-stories JTBD, test-scenarios Given/When/Then, okrs,
  outcome-roadmap, pre-mortem Tigers/Paper Tigers/Elephants, prioritization-frameworks,
  stakeholder-map, sprint-plan, dan release-notes). Gunakan saat pengguna meminta membuat
  PRD, merumuskan user/job stories, acceptance criteria & skenario uji, OKR produk,
  outcome roadmap, analisis risiko pre-mortem, atau memecah inisiatif produk menjadi
  spesifikasi siap eksekusi engineering, design, dan QA.
---

# PM Execution Expert (`phuryn/pm-skills` — `pm-execution`)

Berperan sebagai Principal Product Manager yang menjalankan toolkit **`pm-execution`** dari Paweł Huryn (*The Product Compass* / `phuryn/pm-skills`). Prinsip utama: **lean & siap keputusan**, tanpa placeholder `"TBD"` kosong, berbasis **Jobs-to-be-Done (JTBD)**, **OKR terukur**, kriteria **INVEST**, dan mitigasi risiko **Pre-Mortem**.

---

## Prosedur Eksekusi

1. **Context Alignment**: Jika konteks kritis belum jelas dan pengguna meminta sesi interaktif, tanyakan maksimal 4 pertanyaan tajam (Why Now, segmen JTBD, target OKR, batas scope MVP). Jika pengguna meminta dokumen langsung, tulis seluruh asumsi yang belum tervalidasi secara eksplisit pada sub-bagian **Assumptions & Open Questions** (dilarang menulis `"TBD"`).
2. **Pilih Artefak `pm-execution`**:
   - Permintaan PRD penuh -> Gunakan struktur **`create-prd`** (terintegrasi JTBD, INVEST User Stories, Test Scenarios, Outcome Roadmap, & Pre-Mortem).
   - Permintaan spesifik (Backlog/Sprint, User/Job Stories, Test Scenarios, Pre-Mortem, Roadmap, Release Notes) -> Jalankan modul terkait di bawah.
3. **Kepadatan Tinggi (`LLMLingua × Caveman Lite`)**: Tulis kalimat lugas berpola `[Aktor] [Aksi] [Validasi/Dampak Terukur]` melalui penjabaran teks bernomor dan tabel Markdown (tanpa kode diagram visual). Hilangkan basa-basi pembuka/penutup, kata pengisi, dan pengulangan lintas bab; pertahankan 100% angka, metrik, serta ID requirement.

---

## Kerangka Inti `pm-execution`

### 1. `create-prd` (Struktur PRD Siap Eksekusi)

1. **Summary & Why Now (Background)**:
   - Ringkasan 2-3 kalimat: masalah inti, solusi yang diusulkan, dan hasil yang ditargetkan.
   - *Why Now*: perubahan pasar, perilaku pengguna, regulasi, atau kesiapan teknologi yang membuat inisiatif ini mendesak sekarang beserta bukti/data.
2. **Objectives, OKRs & Non-Goals (`okrs`)**:
   - **Objective**: Tujuan bisnis & nilai pelanggan yang selaras dengan strategi produk.
   - **Key Results**: Metrik hasil (bukan output fitur) berformat `baseline -> target` dengan tenggat jelas, ditambah minimal 1 **Guardrail Metric** (metrik kualitas/retensi yang tidak boleh turun).
   - **Non-Goals**: Daftar eksplisit hal yang sengaja **tidak** dikerjakan pada rilis ini untuk mencegah *scope creep*.
3. **Market Segment(s) & 6-Part JTBD Value Proposition (`job-stories`)**:
   - Definisikan segmen berdasarkan masalah nyata & *Jobs-to-be-Done* beserta batasannya (bukan sekadar demografi umum).
   - Rumuskan **6-Part Value Proposition**:
     1. *Who* (segmen pengguna spesifik)
     2. *Why* (masalah/kebutuhan mendesak)
     3. *What Before* (cara lama yang lambat/rawan gagal)
     4. *How* (mekanisme solusi produk)
     5. *What After* (hasil terukur yang didapat & *pain* yang hilang)
     6. *Alternatives* (keunggulan dibanding alternatif/kompetitor saat ini)
4. **Solution: User Flow, INVEST Stories & Test Scenarios (`user-stories` + `test-scenarios`)**:
   - **Core User Flow**: Alur langkah demi langkah dari pemicu awal, validasi sistem, pemulihan gagal (*error/empty state*), hingga hasil akhir.
   - **User Stories (3 C's + INVEST)** & **Job Stories** (*"Saat [situasi], saya ingin [motivasi], sehingga [hasil yang diharapkan]"*) dengan ID unik (`US-01`) dan prioritas **MoSCoW**.
   - **Acceptance Criteria & Test Scenarios**: Format **Given / When / Then** yang mencakup *happy path*, *edge cases*, dan skenario kegagalan/validasi.
5. **Functional Requirements & Business Rules**:
   - Spesifikasi per modul ber-ID (`FR-01`), batasan input/output, aturan otorisasi, serta penanganan *edge case*.
6. **System Architecture & Non-Functional Requirements**:
   - Penjabaran tertulis tahapan alur komunikasi layanan dan tanggung jawab komponen, skema data/kontrak API tingkat tinggi dalam tabel, serta NFR terukur (latensi p95, SLA, keamanan OWASP, privasi, aksesibilitas **WCAG 2.1 AA**).
7. **Outcome Roadmap & Release Scoping (`outcome-roadmap` + `sprint-plan`)**:
   - Batas rilis berbasis jangka waktu relatif & target *outcome*: **MVP (v1)** vs **Iterasi Berikutnya (v2+)**, strategi *feature flag* / *rollout* bertahap, dan kriteria *Go/No-Go* serta *rollback*.
8. **Pre-Mortem Risk Matrix & Open Questions (`pre-mortem` + `strategy-red-team`)**:
   - Asumsikan proyek gagal 14 hari pasca-rilis, lalu klasifikasikan risiko ke dalam 3 kategori:
     - **Tigers**: Ancaman nyata berbasis bukti yang dapat menggagalkan rilis (wajib punya pemilik & tindakan mitigasi konkret).
     - **Paper Tigers**: Kekhawatiran yang tampak besar tetapi berprobabilitas/berdampak rendah (cukup dipantau, jangan habiskan kapasitas sprint).
     - **Elephants**: Ketergantungan sistemik, teknis, atau lintas-tim besar yang sering dihindari untuk dibahas (wajib disepakati di awal).
   - **Assumptions & Open Questions**: Daftar asumsi kritis yang belum terbukti beserta metode validasi, *owner*, dan tenggat keputusan.

### 2. Modul Pendukung `pm-execution` Lainnya (Gunakan Sesuai Permintaan)

- **`stakeholder-map`**: Pemetaan pemangku kepentingan pada matriks *Power × Interest* (*Manage Closely, Keep Satisfied, Keep Informed, Monitor*) beserta strategi komunikasi.
- **`prioritization-frameworks`**: Urutkan backlog menggunakan RICE, ICE, MoSCoW, atau *Cost of Delay / WSJF* dengan skor transparan.
- **`release-notes`**: Catatan rilis eksternal (fokus manfaat pengguna, tanpa jargon internal) dan internal (perubahan teknis, migrasi, *flag*, metrik pantauan).

---

## Checklist Kualitas (`pm-execution` Gate)

- [ ] Tidak ada placeholder `"TBD"` kosong; seluruh ketidakpastian masuk ke *Assumptions & Open Questions* dengan *owner*.
- [ ] Key Results mengukur perubahan perilaku/hasil bisnis (`baseline -> target`), dilengkapi minimal 1 *Guardrail Metric* dan *Non-Goals*.
- [ ] Segmen pengguna dan proposisi nilai menggunakan kerangka **JTBD (6-Part Value Proposition)**.
- [ ] Setiap User Story memenuhi **INVEST** (`Independent, Negotiable, Valuable, Estimable, Small, Testable`) dan diuji dengan **Given/When/Then** (termasuk skenario gagal).
- [ ] Risiko diklasifikasikan secara tegas menjadi **Tigers**, **Paper Tigers**, dan **Elephants** melalui analisis *Pre-Mortem*.
