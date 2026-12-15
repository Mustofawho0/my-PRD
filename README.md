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
4. **Asisten Co-Pilot Revisi Berbasis `yysun/project-manager` (`brd-writer`, `project-manager`, `test-manager`) & Riwayat Versi (`Undo`):**
   - Tombol cepat untuk menambahkan *Alur Kerja & Aturan Bisnis (BRD)*, *Rencana Pengiriman & Ketergantungan (PM)*, *Strategi QA, Kasus Uji & Gerbang Rilis*, *Risiko, Analisis Dampak & Keputusan Terbuka*, *Data, Kontrak Sistem & NFR*, serta *Tinjauan Kualitas & Tindakan Berikutnya (PM)* lengkap dengan snapshot pemulihan versi.
5. **Database Cloud Online Lintas Perangkat & Multi-Format Export:**
   - **Sinkronisasi Lintas Perangkat (`api/cloud-db.ts`):** Buka dan edit dokumen PRD yang sama dari Laptop, Tablet, maupun Smartphone melalui integrasi gratis **Upstash Redis (Vercel KV)**, **Neon / Vercel Postgres**, atau **Supabase PostgreSQL**.
   - **Auto-Save & Migrasi Otomatis:** Perubahan tersimpan otomatis ke cloud (*debounced auto-save*), dan dokumen lama di `localStorage` otomatis dimigrasikan ke cloud saat pertama kali terhubung.
   - **Fallback Offline Aman & Proteksi API Key:** Tetap responsif saat koneksi terputus menggunakan cache lokal serta menjaga API Key AI tidak pernah diunggah ke database.
   - Mendukung ekspor ke **Markdown (`.md`)**, **HTML Mandiri (`.html`)**, **Cetak / Simpan PDF**, serta **Backup & Impor JSON**.

## Cara Mengaktifkan AI & Database Cloud Otomatis di Semua Perangkat (Vercel)

Agar Anda tidak perlu memasukkan API Key AI maupun kredensial Cloud DB secara manual di setiap perangkat, simpan seluruh kredensial pada **Vercel Dashboard -> Settings -> Environment Variables**, lalu **Redeploy**:

1. **Pasang Kode Akses Aplikasi (Disarankan untuk Link Publik):**
   - Tambahkan `APP_ACCESS_CODE` (contoh: password/PIN pribadi atau tim Anda).
   - Saat aplikasi dibuka di perangkat baru (laptop/HP/tablet), cukup masukkan **1 kode akses** tersebut sekali saja (diingat browser) untuk membuka akses semua API Key AI dan Cloud DB dari server.
2. **Simpan API Key AI di Server (isi minimal 1):**
   - `GEMINI_API_KEY` (Google AI Studio)
   - `OPENROUTER_API_KEY` (OpenRouter `:free`)
   - `GROQ_API_KEY` (Groq Cloud)
   - `HUGGINGFACE_API_KEY` atau `HF_TOKEN` (Hugging Face Router)
   - `CUSTOM_AI_BASE_URL` & `CUSTOM_AI_API_KEY` (GitHub Models / DashScope / SiliconFlow)
   - Seluruh key AI tetap berada di serverless function Vercel (`api/ai-proxy.ts`, `api/gemini-genai.ts`) dan **tidak pernah dikirim ke browser**.
3. **Hubungkan Database Online Gratis (pilih salah satu):**
   - **Upstash Serverless Redis (Vercel KV, Tanpa Setup SQL):** Tab **Storage** -> **Create Database** -> **Upstash (Serverless Redis)** -> **Connect to Project** (`KV_REST_API_URL` & `KV_REST_API_TOKEN` terisi otomatis).
   - **Neon / Vercel Postgres (Tabel Dibuat Otomatis):** Tab **Storage** -> **Neon (Serverless Postgres)** -> **Connect to Project** (`DATABASE_URL` otomatis terbaca).
   - **Supabase PostgreSQL:** Jalankan `supabase-schema.sql` di **SQL Editor** Supabase, lalu tambahkan `SUPABASE_URL` & `SUPABASE_ANON_KEY` (atau `SUPABASE_SERVICE_ROLE_KEY`) di Environment Variables Vercel. *(Gunakan variabel tanpa prefix `VITE_` di Vercel agar tetap terlindungi oleh `APP_ACCESS_CODE`.)*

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
