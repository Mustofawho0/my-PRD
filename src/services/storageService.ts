import { DEFAULT_AI_SETTINGS } from '../config/aiProviders';
import type {
  AiModelOption,
  AiProviderId,
  AiSettings,
  CloudSyncSettings,
  PrdDocument,
} from '../types/prd';
import {
  formatPrdTitle,
  isPlaceholderOrEmptyContent,
  normalizePrdMarkdown,
  stripPrdPrefix,
} from '../utils/prdNormalizer';

const STORAGE_KEYS = {
  DOCUMENTS: 'prd_studio_documents_v1',
  ACTIVE_DOC_ID: 'prd_studio_active_doc_id_v1',
  AI_SETTINGS: 'prd_studio_ai_settings_v1',
  CACHED_MODELS: 'prd_studio_cached_models_v1',
  THEME: 'prd_studio_theme_v1',
  CLOUD_SYNC_SETTINGS: 'prd_studio_cloud_sync_settings_v1',
  CLOUD_SYNC_LEDGER: 'prd_studio_cloud_sync_ledger_v1',
} as const;

export const DEFAULT_CLOUD_SYNC_SETTINGS: CloudSyncSettings = {
  enabled: true,
  mode: 'server-auto',
  workspaceId: 'default',
  passcode: '',
  customSupabaseUrl: '',
  customSupabaseAnonKey: '',
};

export interface CloudSyncLedger {
  boundWorkspaceSignature: string | null;
  syncedMapByWorkspace: Record<string, Record<string, string>>;
  pendingDeletesByWorkspace: Record<string, string[]>;
}

const EMPTY_CLOUD_LEDGER: CloudSyncLedger = {
  boundWorkspaceSignature: null,
  syncedMapByWorkspace: {},
  pendingDeletesByWorkspace: {},
};

const MAX_HISTORY_SNAPSHOTS = 10;

export function createStarterPrdDocument(): PrdDocument {
  const now = new Date().toISOString();
  return {
    id: 'starter-prd-demo',
    title: 'TaskFlow: Workspace Manajemen Sprint Tim Produk',
    summary: 'Contoh dokumen spesifikasi kebutuhan & rencana delivery terstruktur dengan alur kerja, kriteria penerimaan, dan risiko.',
    status: 'review',
    providerUsed: 'Template Contoh',
    modelUsed: 'PRD Studio Starter',
    createdAt: now,
    updatedAt: now,
    history: [],
    content: `# TaskFlow: Workspace Manajemen Sprint Tim Produk

## 1. Ringkasan Eksekutif
**TaskFlow** adalah aplikasi web manajemen sprint dan spesifikasi produk untuk tim perangkat lunak beranggotakan 5 hingga 50 orang. Aplikasi ini memecah spesifikasi fitur menjadi tiket kerja teknis, menghitung estimasi kapasitas sprint, dan menandai ketergantungan antar-tiket lebih awal.

> **Target MVP:** Memangkas durasi rapat *Sprint Planning* dari rata-rata 4 jam menjadi di bawah **90 menit** dan menaikkan rasio penyelesaian tiket per sprint dari 62% ke **>= 85%**.

## 2. Latar Belakang & Pernyataan Masalah
Tim produk dan engineering rata-rata menghabiskan 4 sampai 6 jam di awal sprint untuk menyalin dokumen kebutuhan menjadi tiket kerja. Tiga kendala utama yang berulang:
1. Tiket masuk ke sprint aktif tanpa kriteria pengujian (*Acceptance Criteria*) yang jelas.
2. Ketergantungan API antar-tim baru terlihat menjelang tenggat rilis.
3. Revisi spesifikasi di tengah sprint tidak tercatat pada tiket terkait.

## 3. Target Pengguna & User Personas

| Persona | Peran Utama | Kendala Saat Ini | Target Kebutuhan |
| :--- | :--- | :--- | :--- |
| **Rina (Product Manager)** | Menyusun PRD & mengatur prioritas backlog | Perubahan di dokumen PRD sering tertinggal dari papan tiket | Mengubah daftar fitur menjadi draf User Stories dalam < 5 menit |
| **Dimas (Tech Lead)** | Meninjau arsitektur & kapasitas tim | Tiket kurang merinci skenario gagal dan batas teknis | Melihat kontrak API, dependensi, dan estimasi beban sejak awal |
| **Sari (QA Engineer)** | Menyiapkan skenario pengujian | Harus menebak perilaku validasi error yang tidak tertulis | Menerima kriteria Given/When/Then yang langsung siap diuji |

## 4. Alur Pengguna, User Stories & Acceptance Criteria

### 4.1 Alur Pengguna Utama
Alur pengguna utama pada TaskFlow dirancang untuk menjembatani penulisan spesifikasi produk hingga eksekusi sprint harian tanpa penyalinan tiket manual. Setiap tahapan memastikan tiket yang masuk ke sprint aktif telah memiliki kriteria pengujian serta petunjuk dependensi teknis yang jelas:

1. **Penyusunan Spesifikasi Fitur di Workspace**: Product Manager membuka halaman dokumen proyek aktif dan menuliskan rincian kebutuhan fitur, target rilis, serta kapasitas poin tim sprint. Sistem menyimpan draf secara berkala di latar belakang sehingga perubahan tidak hilang apabila koneksi terputus sementara.
2. **Pemecahan Otomatis Menjadi Draf Tiket Sprint**: Saat Product Manager menekan tombol *Generate Backlog*, layanan analisis memecah setiap sub-fitur menjadi daftar draf tiket kerja lengkap dengan usulan prioritas MoSCoW, estimasi beban poin, dan draf skenario uji *Given/When/Then*. Seluruh draf tiket ditampilkan pada panel tinjauan sebelum benar-benar dimasukkan ke backlog resmi.
3. **Pemeriksaan & Validasi Kelengkapan Kriteria Pengujian**: Sistem memverifikasi apakah setiap draf tiket sudah memuat kriteria pengujian (*Acceptance Criteria*) yang terukur serta tidak memiliki referensi endpoint yang kosong:
   - **Apabila Kriteria Belum Lengkap**: Sistem memberi penanda peringatan berwarna kuning pada kartu tiket terkait beserta rincian bagian yang masih kurang, dan menahan tiket tersebut agar tidak dapat dikunci ke sprint aktif sampai Product Manager melengkapinya.
   - **Apabila Kriteria Lengkap**: Sistem menyetujui validasi tiket dan mencatat seluruh daftar tiket beserta keterkaitan teknisnya ke dalam database backlog sprint.
4. **Peninjauan Ketergantungan Teknis & Penjadwalan Kanban**: Tech Lead meninjau daftar tiket yang telah tersimpan di backlog, memeriksa label ketergantungan antar-layanan (misalnya tiket antarmuka yang membutuhkan kesiapan endpoint backend terlebih dahulu), lalu menjadwalkan urutan pengerjaan tiket ke kolom papan Kanban sprint aktif.
5. **Eksekusi Sprint, Pemantauan Burndown, & Penanganan Blocker**: Selama sprint berjalan, anggota tim memperbarui status pengerjaan tiket secara langsung pada papan Kanban. Sistem menghitung ulang grafik *burndown* secara otomatis setiap terjadi perubahan status dan menyoroti tiket yang tertahan lebih dari 24 jam agar tim dapat segera melakukan mitigasi pada *daily standup*.

### 4.2 User Stories & Acceptance Criteria (MoSCoW)

| ID | Prioritas | User Story | Acceptance Criteria (Given / When / Then) |
| :--- | :--- | :--- | :--- |
| **US-01** | **Must Have** | Sebagai PM, saya ingin membuat draf tiket sprint langsung dari dokumen PRD agar persiapan backlog lebih singkat. | **Given** dokumen PRD memuat minimal 1 fitur, **When** PM menekan *Generate Backlog*, **Then** sistem menampilkan daftar tiket beserta estimasi poin dalam < 10 detik. |
| **US-02** | **Must Have** | Sebagai Tech Lead, saya ingin melihat penanda ketergantungan antar-tiket sebelum sprint dikunci. | **Given** tiket B membutuhkan endpoint dari tiket A, **When** tiket B dijadwalkan lebih awal, **Then** sistem menampilkan label peringatan dependensi pada kartu tiket B. |
| **US-03** | **Should Have** | Sebagai QA, saya ingin mengekspor kriteria pengujian ke file Markdown atau PDF untuk lampiran rencana uji. | **Given** dokumen PRD siap dibagikan ke tim penguji, **When** QA menekan tombol *Ekspor*, **Then** file terunduh dengan tabel dan diagram tetap utuh. |

## 5. Arsitektur & Alur Integrasi Sistem

Alur komunikasi antarkomponen sistem pada TaskFlow bekerja secara sinkron melalui tahapan pertukaran data terstruktur berikut:

1. **Pengiriman Spesifikasi Fitur (Product Manager ke Web Client React)**: Product Manager menuliskan kebutuhan fitur serta kapasitas poin tim pada aplikasi web React. Klien web memvalidasi kelengkapan parameter wajib di sisi browser sebelum membuka koneksi permintaan streaming.
2. **Permintaan Streaming Terstruktur (Web Client ke Cloud AI Gateway)**: Klien web mengirimkan payload prompt terstruktur melalui koneksi Server-Sent Events (SSE) ke Cloud AI Gateway disertai batas temperatur dan kontrol pembatalan (*AbortController*).
3. **Pengiriman Stream Spesifikasi & Fallback Otomatis (Cloud AI Gateway ke Web Client)**: Gateway meneruskan potongan token Markdown PRD dan rincian User Stories secara bertahap. Apabila penyedia utama mengembalikan status sibuk atau batas kuota (HTTP 429/503), klien secara otomatis mengalihkan permintaan ke kandidat layanan berikutnya.
4. **Normalisasi Struktur & Pencatatan Snapshot Versi (Web Client ke Penyimpanan Dokumen)**: Begitu stream selesai diterima, klien menormalisasi penomoran bab, menyusun riwayat snapshot versi sebelumnya, lalu menyimpan dokumen utuh ke penyimpanan lokal browser.
5. **Penyajian Dokumen Akhir**: Antarmuka merender dokumen Markdown yang telah disanitasi beserta daftar isi interaktif agar spesifikasi langsung siap ditinjau atau diekspor oleh tim engineering dan QA.

## 6. Kebutuhan Non-Fungsional (NFR)
1. Waktu muat halaman awal (*First Contentful Paint*) di bawah 1,2 detik pada koneksi 4G, dan waktu respons token pertama AI di bawah 2,5 detik.
2. Seluruh konten HTML hasil konversi Markdown wajib disanitasi menggunakan DOMPurify untuk mencegah XSS, dan API Key server hanya dibaca dari environment server (\`.env\`).
3. Antarmuka memenuhi standar kontras teks **WCAG 2.1 AA** (>= 4.5:1), mendukung navigasi keyboard penuh, serta memiliki mode terang dan gelap.

## 7. Metrik Keberhasilan (KPI)
1. **Activation Rate:** Minimal 70% pengguna baru menyelesaikan pembuatan 1 dokumen PRD utuh pada sesi pertama.
2. **Time-to-First-PRD:** Median durasi dari pengetikan ide hingga dokumen siap ditinjau berada di bawah 3 menit.
3. **Retensi Mingguan (W1):** Minimal 45% pembuat dokumen kembali melakukan revisi atau ekspor dokumen pada minggu berikutnya.
`,
  };
}

function migrateLegacyStoredDocument(doc: PrdDocument): PrdDocument {
  if (
    doc.id === 'starter-prd-demo' &&
    (doc.content.includes('1. Product Manager menulis spesifikasi fitur pada workspace proyek aktif.') ||
      doc.content.includes('sequenceDiagram'))
  ) {
    return {
      ...createStarterPrdDocument(),
      createdAt: doc.createdAt,
    };
  }

  const strippedDocTitle = stripPrdPrefix(doc.title);
  const migratedHistory = Array.isArray(doc.history)
    ? doc.history.map((snap) => ({
        ...snap,
        content: normalizePrdMarkdown(snap.content),
      }))
    : [];

  if (isPlaceholderOrEmptyContent(doc.content)) {
    const cleanTitle =
      !strippedDocTitle ||
      strippedDocTitle === 'Dokumen Baru' ||
      strippedDocTitle === 'Produk Baru Tanpa Judul'
        ? 'Dokumen Tanpa Judul'
        : strippedDocTitle;
    return {
      ...doc,
      title: cleanTitle,
      content: '',
      history: migratedHistory,
    };
  }

  const normalizedContent = normalizePrdMarkdown(doc.content);
  const fallbackTitle =
    !strippedDocTitle || strippedDocTitle === 'Dokumen Baru'
      ? 'Dokumen Tanpa Judul'
      : strippedDocTitle;
  const resolvedTitle = extractTitleFromMarkdown(normalizedContent, fallbackTitle);

  return {
    ...doc,
    title: resolvedTitle,
    content: normalizedContent,
    history: migratedHistory,
  };
}

export function loadDocuments(): PrdDocument[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DOCUMENTS);
    if (!raw) {
      const starter = [createStarterPrdDocument()];
      saveDocuments(starter);
      return starter;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const starter = [createStarterPrdDocument()];
      saveDocuments(starter);
      return starter;
    }
    const migrated = (parsed as PrdDocument[]).map(migrateLegacyStoredDocument);
    saveDocuments(migrated);
    return migrated;
  } catch {
    return [createStarterPrdDocument()];
  }
}

export function saveDocuments(docs: PrdDocument[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.DOCUMENTS, JSON.stringify(docs));
  } catch (err) {
    console.error('Gagal menyimpan dokumen PRD ke localStorage:', err);
  }
}

export function loadActiveDocId(fallbackId: string): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_DOC_ID) || fallbackId;
  } catch {
    return fallbackId;
  }
}

export function saveActiveDocId(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.ACTIVE_DOC_ID, id);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.AI_SETTINGS);
    if (!raw) return DEFAULT_AI_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AiSettings>;

    return {
      autoRoute:
        typeof parsed.autoRoute === 'boolean'
          ? parsed.autoRoute
          : DEFAULT_AI_SETTINGS.autoRoute,
      activeProvider: parsed.activeProvider ?? DEFAULT_AI_SETTINGS.activeProvider,
      selectedModels: {
        ...DEFAULT_AI_SETTINGS.selectedModels,
        ...(parsed.selectedModels ?? {}),
      },
      apiKeys: {
        ...DEFAULT_AI_SETTINGS.apiKeys,
        ...(parsed.apiKeys ?? {}),
      },
      customBaseUrl: parsed.customBaseUrl ?? DEFAULT_AI_SETTINGS.customBaseUrl,
      useLocalProxy: parsed.useLocalProxy ?? DEFAULT_AI_SETTINGS.useLocalProxy,
      temperature:
        typeof parsed.temperature === 'number'
          ? parsed.temperature
          : DEFAULT_AI_SETTINGS.temperature,
      autoVerified:
        parsed.autoVerified &&
        typeof parsed.autoVerified.providerId === 'string' &&
        typeof parsed.autoVerified.modelId === 'string'
          ? parsed.autoVerified
          : null,
    };
  } catch {
    return DEFAULT_AI_SETTINGS;
  }
}

export function saveAiSettings(settings: AiSettings): void {
  try {
    localStorage.setItem(STORAGE_KEYS.AI_SETTINGS, JSON.stringify(settings));
  } catch (err) {
    console.error('Gagal menyimpan pengaturan AI ke localStorage:', err);
  }
}

export function loadCachedModels(): Partial<Record<AiProviderId, AiModelOption[]>> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CACHED_MODELS);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<Record<AiProviderId, AiModelOption[]>>;
  } catch {
    return {};
  }
}

export function saveCachedModels(
  cache: Partial<Record<AiProviderId, AiModelOption[]>>
): void {
  try {
    localStorage.setItem(STORAGE_KEYS.CACHED_MODELS, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadThemePreference(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME);
    if (saved === 'dark' || saved === 'light') return saved;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
    return 'light';
  } catch {
    return 'light';
  }
}

export function saveThemePreference(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
  } catch {
    // Ignore
  }
}

export function loadCloudSyncSettings(): CloudSyncSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CLOUD_SYNC_SETTINGS);
    if (!raw) return DEFAULT_CLOUD_SYNC_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<CloudSyncSettings>;
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_CLOUD_SYNC_SETTINGS.enabled,
      mode:
        parsed.mode === 'custom-supabase' ? 'custom-supabase' : 'server-auto',
      workspaceId:
        typeof parsed.workspaceId === 'string' && parsed.workspaceId.trim()
          ? parsed.workspaceId.trim()
          : DEFAULT_CLOUD_SYNC_SETTINGS.workspaceId,
      passcode: typeof parsed.passcode === 'string' ? parsed.passcode : '',
      customSupabaseUrl:
        typeof parsed.customSupabaseUrl === 'string'
          ? parsed.customSupabaseUrl.trim()
          : '',
      customSupabaseAnonKey:
        typeof parsed.customSupabaseAnonKey === 'string'
          ? parsed.customSupabaseAnonKey.trim()
          : '',
    };
  } catch {
    return DEFAULT_CLOUD_SYNC_SETTINGS;
  }
}

export function saveCloudSyncSettings(settings: CloudSyncSettings): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.CLOUD_SYNC_SETTINGS,
      JSON.stringify(settings),
    );
  } catch (err) {
    console.error('Gagal menyimpan pengaturan Cloud Sync:', err);
  }
}

export function loadCloudSyncLedger(): CloudSyncLedger {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CLOUD_SYNC_LEDGER);
    if (!raw) return EMPTY_CLOUD_LEDGER;
    const parsed = JSON.parse(raw) as Partial<CloudSyncLedger>;
    return {
      boundWorkspaceSignature:
        typeof parsed.boundWorkspaceSignature === 'string'
          ? parsed.boundWorkspaceSignature
          : null,
      syncedMapByWorkspace:
        parsed.syncedMapByWorkspace &&
        typeof parsed.syncedMapByWorkspace === 'object'
          ? parsed.syncedMapByWorkspace
          : {},
      pendingDeletesByWorkspace:
        parsed.pendingDeletesByWorkspace &&
        typeof parsed.pendingDeletesByWorkspace === 'object'
          ? parsed.pendingDeletesByWorkspace
          : {},
    };
  } catch {
    return EMPTY_CLOUD_LEDGER;
  }
}

export function saveCloudSyncLedger(ledger: CloudSyncLedger): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.CLOUD_SYNC_LEDGER,
      JSON.stringify(ledger),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function createDefaultAiSettings(): AiSettings {
  return {
    ...DEFAULT_AI_SETTINGS,
    selectedModels: { ...DEFAULT_AI_SETTINGS.selectedModels },
    apiKeys: { ...DEFAULT_AI_SETTINGS.apiKeys },
    autoVerified: null,
  };
}

export function createDefaultCloudSyncSettings(): CloudSyncSettings {
  return { ...DEFAULT_CLOUD_SYNC_SETTINGS };
}

export function createEmptyCloudSyncLedger(): CloudSyncLedger {
  return {
    boundWorkspaceSignature: null,
    syncedMapByWorkspace: {},
    pendingDeletesByWorkspace: {},
  };
}

export interface DefaultDeviceWorkspaceState {
  documents: PrdDocument[];
  activeDocId: string;
  aiSettings: AiSettings;
  cachedModels: Partial<Record<AiProviderId, AiModelOption[]>>;
  cloudSettings: CloudSyncSettings;
  cloudLedger: CloudSyncLedger;
}

/**
 * Clears all browser-persisted documents, Cloud DB settings/ledger, and AI/API key settings
 * so the device returns to the clean default state of a brand-new access (keeping only UI theme).
 */
export function resetDeviceStorageToDefaults(): DefaultDeviceWorkspaceState {
  try {
    localStorage.removeItem(STORAGE_KEYS.DOCUMENTS);
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_DOC_ID);
    localStorage.removeItem(STORAGE_KEYS.AI_SETTINGS);
    localStorage.removeItem(STORAGE_KEYS.CACHED_MODELS);
    localStorage.removeItem(STORAGE_KEYS.CLOUD_SYNC_SETTINGS);
    localStorage.removeItem(STORAGE_KEYS.CLOUD_SYNC_LEDGER);
  } catch {
    // Ignore storage errors (e.g. private browsing / restricted storage)
  }

  const starter = createStarterPrdDocument();
  return {
    documents: [starter],
    activeDocId: starter.id,
    aiSettings: createDefaultAiSettings(),
    cachedModels: {},
    cloudSettings: createDefaultCloudSyncSettings(),
    cloudLedger: createEmptyCloudSyncLedger(),
  };
}

export function isUnmodifiedStarterDocument(doc: PrdDocument): boolean {
  if (doc.id !== 'starter-prd-demo') return false;
  if (Array.isArray(doc.history) && doc.history.length > 0) return false;
  const starter = createStarterPrdDocument();
  return (
    normalizePrdMarkdown(doc.content) === normalizePrdMarkdown(starter.content) &&
    doc.title.trim() === starter.title.trim()
  );
}

export function appendVersionSnapshot(
  doc: PrdDocument,
  label: string
): PrdDocument['history'] {
  if (!doc.content.trim()) return doc.history;
  const snapshot = {
    id: `snap-${Date.now()}`,
    timestamp: new Date().toISOString(),
    label,
    content: doc.content,
  };
  return [snapshot, ...(doc.history ?? [])].slice(0, MAX_HISTORY_SNAPSHOTS);
}

export function extractTitleFromMarkdown(markdown: string, fallback: string): string {
  const cleanFallback = formatPrdTitle(fallback) || 'Dokumen Tanpa Judul';
  const h1Match = markdown.match(/^#\s+(.+)$/m);
  if (h1Match?.[1]) {
    const cleanH1 = formatPrdTitle(h1Match[1].replace(/\*\*/g, ''));
    if (cleanH1) {
      return cleanH1.slice(0, 120);
    }
  }
  const h2Match = markdown.match(/^##\s+(?:\d+[.)]?\s+)?(.+)$/m);
  if (
    h2Match?.[1] &&
    (cleanFallback === 'Dokumen PRD' || cleanFallback === 'Dokumen Tanpa Judul')
  ) {
    const cleanH2 = formatPrdTitle(h2Match[1].replace(/\*\*/g, ''));
    if (cleanH2) {
      return cleanH2.slice(0, 120);
    }
  }
  return cleanFallback;
}
