# PRD Studio AI

Aplikasi Web Pembuat, Editor, dan Pengelola **Product Requirements Document (PRD)** yang terintegrasi dengan **Multi-Provider Cloud AI Gratis** dan **Database Cloud Online Lintas Perangkat** (mendukung **Vercel KV / Upstash Redis**, **Neon / Vercel Postgres**, dan **Supabase**, lengkap dengan *offline fallback* di `localStorage`).

## Fitur Utama

1. **Integrasi Multi-Provider Cloud AI Gratis:**
   - **OpenRouter (`:free` Hub):** Akses gratis ke **DeepSeek V3**, **DeepSeek R1**, **Qwen 3 (235B / 32B)**, **Qwen 2.5 72B**, **Llama 3.3 70B**, dan **Gemma 3** menggunakan satu API Key gratis. Dilengkapi tombol **Sinkronisasi Model Gratis Aktif** untuk menarik seluruh model `:free` terbaru secara otomatis.
   - **Google Gemini API (Google AI Studio):** *Free tier* resmi Google (`gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.0-flash`).
   - **Groq Cloud (LPU Fast Free Tier):** Streaming sangat cepat untuk `qwen/qwen3-32b`, `deepseek-r1-distill-llama-70b`, dan `llama-3.3-70b-versatile`.
   - **Hugging Face Cloud Router:** Dukungan repositori resmi `deepseek-ai/DeepSeek-V3-0324`, `deepseek-ai/DeepSeek-R1`, dan `Qwen/Qwen3-32B` menggunakan kredit gratis bulanan HF Inference Providers.
   - **Custom Cloud (OpenAI-Compatible):** Preset cepat untuk **GitHub Models (Gratis)**, **Alibaba Model Studio / DashScope (Qwen Cloud)**, dan **SiliconFlow**.
2. **Pemisah Penalaran AI (`<think>` Reasoning Parser):**
   - Otomatis memisahkan proses berpikir internal model penalaran (*DeepSeek-R1*, *Qwen 3*, *Gemini Thinking*) ke panel kolaps tersendiri agar dokumen Markdown PRD tetap bersih.
3. **Penjabaran Alur Bisnis & Arsitektur Berbasis Teks Terstruktur:**
   - Menjabarkan seluruh alur bisnis, perjalanan pengguna, aturan validasi, dan integrasi antar-layanan secara naratif melalui langkah bernomor serta tabel spesifikasi yang presisi.
4. **Asisten Co-Pilot Revisi & Riwayat Versi (`Undo`):**
   - Tombol cepat untuk menambahkan *INVEST Stories & Test Scenarios (Gherkin)*, *Alur Bisnis & Integrasi Layanan*, *Pre-Mortem Risiko (Tigers & Elephants)*, *JTBD Value Prop & OKR*, *Skema Database & Kontrak API*, serta *Outcome Metrics* lengkap dengan snapshot pemulihan versi.
5. **Database Cloud Online Lintas Perangkat & Multi-Format Export:**
   - **Sinkronisasi Lintas Perangkat (`api/cloud-db.ts`):** Buka dan edit dokumen PRD yang sama dari Laptop, Tablet, maupun Smartphone melalui integrasi gratis **Upstash Redis (Vercel KV)**, **Neon / Vercel Postgres**, atau **Supabase PostgreSQL**.
   - **Auto-Save & Migrasi Otomatis:** Perubahan tersimpan otomatis ke cloud (*debounced auto-save*), dan dokumen lama di `localStorage` otomatis dimigrasikan ke cloud saat pertama kali terhubung.
   - **Fallback Offline Aman & Proteksi API Key:** Tetap responsif saat koneksi terputus menggunakan cache lokal serta menjaga API Key AI tidak pernah diunggah ke database.
   - Mendukung ekspor ke **Markdown (`.md`)**, **HTML Mandiri (`.html`)**, **Cetak / Simpan PDF**, serta **Backup & Impor JSON**.

## Cara Mengaktifkan Database Online Gratis di Vercel

Pilih **salah satu** dari 3 opsi gratis berikut:

1. **Opsi Paling Praktis — Upstash Serverless Redis (Vercel KV, Tanpa Setup SQL):**
   - Buka proyek Anda di **Vercel Dashboard** -> tab **Storage** -> **Create Database** -> pilih **Upstash (Serverless Redis)** -> klik **Connect to Project** -> **Redeploy**.
   - Vercel otomatis mengisi `KV_REST_API_URL` & `KV_REST_API_TOKEN`, dan database langsung aktif di semua perangkat!
2. **Opsi Serverless SQL — Neon / Vercel Postgres (Tabel Dibuat Otomatis):**
   - Di tab **Storage** Vercel -> pilih **Neon (Serverless Postgres)** -> **Connect to Project** -> **Redeploy** (`DATABASE_URL` otomatis terbaca dan tabel `prd_studio_documents` dibuat otomatis).
3. **Opsi Supabase PostgreSQL (Via Vercel atau Langsung dari Tombol `Cloud DB` di Aplikasi):**
   - Buat proyek gratis di [Supabase](https://supabase.com/dashboard), buka **SQL Editor**, lalu jalankan isi file `supabase-schema.sql` (atau salin langsung dari tombol **Cloud DB** di navbar aplikasi).
   - Masukkan `SUPABASE_URL` & `SUPABASE_ANON_KEY` (atau `SUPABASE_SERVICE_ROLE_KEY`) di Environment Variables Vercel, **atau** tempelkan langsung di modal **Cloud DB -> Koneksi Supabase Langsung** tanpa perlu redeploy.

## Cara Menjalankan di Lokal

```bash
# Jalankan server development (http://localhost:5173) — otomatis memuat GEMINI_API_KEY dari .env
npm run dev

# Jalankan script quickstart resmi @google/genai (model gemini-flash-latest)
npm run gemini:quickstart

# Jalankan unit test
npm test

# Build produksi
npm run build
```
