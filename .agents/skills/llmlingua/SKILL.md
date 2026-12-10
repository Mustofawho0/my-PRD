---
name: llmlingua
description: >-
  Kompresi prompt, konteks, dan output LLM hibrida yang menggabungkan Microsoft LLMLingua
  (LLMLingua, LongLLMLingua, LLMLingua-2: https://github.com/microsoft/LLMLingua) dengan
  teknik efisiensi token Caveman & caveman-compress (https://github.com/JuliusBrussee/caveman)
  untuk memangkas konsumsi token input/output 30%-80%, mencegah error kuota TPM / rate-limit
  429, dan mengatasi "lost in the middle" sambil menjaga 100% akurasi teknis, angka, ID,
  kode, path, serta struktur Markdown. Gunakan saat pengguna meminta kompresi prompt,
  mode hemat token / caveman (lite/full/ultra), caveman-compress, integrasi LLMLingua,
  atau optimasi konteks dokumen panjang dan RAG.
---

# LLMLingua × Caveman: Hybrid Prompt & Token Compression

Skill ini menggabungkan dua lapisan efisiensi token yang saling melengkapi:

1. **Lapisan Makro & Struktural — Microsoft LLMLingua (`microsoft/LLMLingua`)**:
   - **LLMLingua**: *Coarse-to-Fine Budget Controller* yang memprioritaskan anggaran token untuk instruksi & pertanyaan aktif dibanding konteks latar belakang.
   - **LongLLMLingua**: *Question-Aware Context Ranking* dengan rasio kompresi dinamis per bab/chunk untuk mencegah fenomena *"lost in the middle"*.
   - **LLMLingua-2**: Pemangkasan token cepat berbasis pelestarian token paksa (`force_tokens`), pelestarian penuh angka/metrik (`force_reserve_digit=True`), dan penghapusan pengulangan berurutan (`drop_consecutive=True`).
2. **Lapisan Mikro & Linguistik — Caveman & `caveman-compress` (`JuliusBrussee/caveman`)**:
   - *"Why use many token when few token do trick"*: memangkas beban linguistik berentropi rendah (basa-basi, *hedging*, kata sandang, kata pengisi, kalimat bertele-tele) menjadi struktur padat berpola **`[Aktor/Subjek] [Aksi] [Alasan/Hasil Terukur]`** tanpa mengorbankan 1% pun substansi teknis.

---

## Tiga Tingkat Intensitas Kompresi (`Caveman × LLMLingua Tiers`)

Pilih tingkat kompresi sesuai kebutuhan dokumen atau batas TPM model:

| Level | Target Hemat Token | Aturan Utama | Kapan Digunakan |
| :--- | :--- | :--- | :--- |
| **`lite`** | **~25% – 35%** | Hapus basa-basi, sapaan, *hedging* (`"sebaiknya mungkin"`, `"might be worth"`), & frasa pengisi (`"perlu diketahui bahwa"`, `"in order to"` -> `"to"`). Struktur kalimat tetap utuh & profesional. | Dokumen PRD resmi, spesifikasi menghadap klien/stakeholder, dan pemadatan `systemPrompt`. |
| **`full`** | **~50% – 65%** | Semua aturan `lite` + hapus kata sandang (`a`, `an`, `the`, `sebuah`, `suatu`, `para`) dan kata pengisi (`just`, `really`, `basically`, `sangat`, `tersebut`). Pola *Answer-First*, 1 fakta per kalimat. | Mode `/caveman` saat sesi koding/diskusi teknis panjang dan kompresi konteks dokumen (`caveman-compress`). |
| **`ultra`** | **~70% – 80%** | Fragmen telegrafis padat (`Auth -> JWT 15m TTL; refresh Redis 7d`), hapus kopula/kata bantu mubazir, setiap fakta hanya disebut satu kali. | Mode `/caveman ultra`, ringkasan bab berprioritas rendah pada LongLLMLingua, atau penyelamatan darurat batas TPM ketat (mis. 6k TPM). |

Kontrol sesi interaktif: aktifkan sesuai permintaan pengguna (`/caveman lite`, `/caveman`, `/caveman ultra`) dan kembalikan ke prosa standar saat diminta (`stop caveman` / `normal mode`).

---

## Aturan Pelindung Wajib (`Payload Verbatim & Safety Guardrails`)

Baik pada mode Python SDK maupun kompresi deterministik TypeScript/Prompt, komponen berikut **HARUS 100% UTUH (DILARANG DIUBAH/DIHAPUS)**:

1. **YAML Frontmatter**: Pisahkan blok `---\n...\n---` di awal file sebelum kompresi dan tempelkan kembali secara utuh.
2. **Kode, Path & URL**: Blok kode berpagar (```` ```json ... ``` ````, ```` ```ts ... ``` ````), inline code (`` `...` ``), path file, perintah CLI, dan URL.
3. **Angka & ID Spesifikasi (`force_reserve_digit`)**: Seluruh digit (`0-9`), metrik KPI, SLA/latensi (`p95 < 250 ms`), persentase (`>= 85%`), versi, tanggal, serta ID (`FR-01`, `US-01`, `NFR-01`, `KR-01`).
4. **Kata Negasi & Batasan Keras (`force_tokens`)**: `tidak`, `jangan`, `bukan`, `tanpa`, `belum`, `dilarang`, `wajib`, `harus`, `not`, `no`, `never`, `without`, `must`, `shall`, serta kata kunci `Given`, `When`, `Then`, `Must Have`, `Tigers`, `Paper Tigers`, `Elephants`.
5. **Penolakan File Rahasia (`caveman-compress` Safety Refusal)**: Jangan pernah mengompresi atau memodifikasi file kredensial/rahasia (`.env`, API key, token, atau blok `PRIVATE KEY`).

---

## Mode A: Python SDK (`llmlingua` + Aturan `force_tokens` Caveman)

```python
from llmlingua import PromptCompressor

compressor = PromptCompressor(
    model_name="microsoft/llmlingua-2-xlm-roberta-large-meetingbank",
    use_llmlingua2=True,
    device_map="cpu",  # ganti "cuda" bila GPU tersedia
)

# Padukan klasifikasi token LLMLingua-2 dengan pelindung struktur Markdown & angka
result = compressor.compress_prompt(
    context=[raw_context],
    rate=0.45,  # ~55% penghematan setara Caveman Full
    force_tokens=["\n", ".", "?", "!", ":", "|", "#", "```", "tidak", "jangan", "tanpa", "not", "never", "must"],
    force_reserve_digit=True,
    drop_consecutive=True,
)
compressed_context = result["compressed_prompt"]
```

Untuk konteks multi-bab / RAG, gunakan `rank_method="longllmlingua"` dengan `dynamic_context_compression_ratio=0.3` dan `reorder_context="sort"` agar bab paling relevan tidak hilang di tengah (*lost in the middle*).

---

## Mode B: Pipeline Hibrida TypeScript/JS & Prompt Design (Tanpa Runtime PyTorch)

1. **Deteksi & Lindungi Span Atomik**: Pisahkan YAML frontmatter, tolak teks berisi secret/private key, lalu mask blok kode berpagar, inline code, path file, dan URL.
2. **Caveman Ceremony & Hedging Strip (`lite`)**: Hapus kalimat pembuka/penutup basa-basi, ungkapan keraguan (*hedging*), dan sederhanakan frasa panjang menjadi kata kerja/kata hubung tunggal.
3. **LongLLMLingua Section Budget Controller**: Pada dokumen panjang (misal revisi/penambahan bab PRD), beri skor relevansi tiap bab `## N.` terhadap instruksi aktif:
   - Bab relevansi tinggi -> kompresi `lite` (detail teknis & tabel utuh).
   - Bab relevansi sedang -> kompresi `full` (hapus artikel & modifier).
   - Bab relevansi rendah -> distilasi `ultra` (simpan heading `## N.`, sub-bab `###`, ID `FR-/US-`, angka metrik, dan kerangka tabel).
4. **Adaptive TPM Gate**: Sesuaikan target token input secara otomatis terhadap plafon TPM model aktif (mis. cadangkan ~48% kuota TPM untuk token output agar dokumen panjang tidak terpotong HTTP 429).

---

## Checklist Verifikasi (`LLMLingua × Caveman` Gate)

- [ ] Nol basa-basi pembuka/penutup, nol *hedging*, dan nol pengulangan fakta lintas bab.
- [ ] Seluruh angka, metrik `baseline -> target`, SLA, dan ID (`FR-*`, `US-*`, `KR-*`) utuh 100%.
- [ ] Kata negasi (`tidak`, `jangan`, `tanpa`, `not`, `never`) tidak ada yang terhapus.
- [ ] Blok kode teknis, YAML frontmatter, path file, dan tabel Markdown tetap valid.
- [ ] Total token input turun terukur dan menyisakan ruang kuota TPM yang cukup bagi output penuh.
