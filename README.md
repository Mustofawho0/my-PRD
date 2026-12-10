# PRD Studio AI

Aplikasi Web Pembuat, Editor, dan Pengelola **Product Requirements Document (PRD)** yang terintegrasi dengan **Multi-Provider Cloud AI Gratis** dan penyimpanan lokal browser (`localStorage`).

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
5. **Penyimpanan `localStorage` & Multi-Format Export:**
   - Seluruh dokumen, riwayat versi, dan preferensi tersimpan otomatis di `localStorage`.
   - Mendukung ekspor ke **Markdown (`.md`)**, **HTML Mandiri (`.html`)**, **Cetak / Simpan PDF**, serta **Backup & Impor JSON**.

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
