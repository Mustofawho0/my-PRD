import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  formatCloudProviderLabel,
  getViteEnvSupabaseDefaults,
  isCloudSyncConfigured,
  SUPABASE_SCHEMA_SQL,
  WorkspacePinValidationError,
} from '../services/cloudSyncService';
import type {
  CloudSyncRuntimeState,
  CloudSyncSettings,
  ServerCloudDbStatus,
} from '../types/prd';

interface CloudSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: CloudSyncSettings;
  serverStatus: ServerCloudDbStatus;
  runtimeState: CloudSyncRuntimeState;
  errorMessage: string | null;
  lastSyncedAt: string | null;
  documentCount: number;
  onApplySettingsAndSync: (nextSettings: CloudSyncSettings) => Promise<void>;
  onManualSyncNow: () => Promise<void>;
  onForceUploadLocalToCloud: (targetSettings: CloudSyncSettings) => Promise<void>;
}

export function CloudSyncModal({
  isOpen,
  onClose,
  settings,
  serverStatus,
  runtimeState,
  errorMessage,
  lastSyncedAt,
  documentCount,
  onApplySettingsAndSync,
  onManualSyncNow,
  onForceUploadLocalToCloud,
}: CloudSyncModalProps) {
  const [draft, setDraft] = useState<CloudSyncSettings>(settings);
  const [showPasscode, setShowPasscode] = useState<boolean>(false);
  const [showAnonKey, setShowAnonKey] = useState<boolean>(false);
  const [showSqlBox, setShowSqlBox] = useState<boolean>(false);
  const [copiedSql, setCopiedSql] = useState<boolean>(false);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [localFeedback, setLocalFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [pinValidationError, setPinValidationError] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (isOpen) {
      setDraft(settings);
      setLocalFeedback(null);
      setPinValidationError(
        runtimeState === 'error' &&
          errorMessage &&
          /\bpin\b|kode\s*(?:rahasia|akses\s*workspace)/i.test(errorMessage)
          ? errorMessage
          : null,
      );
    }
  }, [isOpen, settings, runtimeState, errorMessage]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const viteSupabaseDefaults = getViteEnvSupabaseDefaults();
  const hasServerOrViteDb =
    serverStatus.configuredOnServer ||
    (!serverStatus.requiresAppAccess &&
      Boolean(viteSupabaseDefaults.url && viteSupabaseDefaults.anonKey));
  const draftConfigured = isCloudSyncConfigured(draft, serverStatus);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2200);
    } catch {
      setLocalFeedback({
        type: 'error',
        text: 'Gagal menyalin SQL ke clipboard browser.',
      });
    }
  };

  const validateDraftIdentityBeforeSync = (
    normalized: CloudSyncSettings,
  ): string | null => {
    if (!normalized.enabled) return null;
    if (
      normalized.mode === 'server-auto' &&
      serverStatus.requiresAccessCode &&
      !normalized.passcode.trim()
    ) {
      return 'Server mewajibkan PIN / Kode Rahasia untuk mengakses Workspace Cloud Database. Masukkan PIN terlebih dahulu.';
    }
    return null;
  };

  const handleSaveAndSync = async () => {
    setIsBusy(true);
    setLocalFeedback(null);
    setPinValidationError(null);
    try {
      const normalized: CloudSyncSettings = {
        ...draft,
        workspaceId: draft.workspaceId.trim() || 'default',
        passcode: draft.passcode.trim(),
        customSupabaseUrl: draft.customSupabaseUrl.trim(),
        customSupabaseAnonKey: draft.customSupabaseAnonKey.trim(),
      };
      const preCheckErr = validateDraftIdentityBeforeSync(normalized);
      if (preCheckErr) {
        setPinValidationError(preCheckErr);
        setLocalFeedback({ type: 'error', text: preCheckErr });
        return;
      }
      await onApplySettingsAndSync(normalized);
      if (isCloudSyncConfigured(normalized, serverStatus)) {
        setLocalFeedback({
          type: 'success',
          text: 'Pengaturan tersimpan & dokumen berhasil disinkronkan dengan Database Cloud!',
        });
      } else {
        setLocalFeedback({
          type: 'success',
          text: 'Pengaturan disimpan. Saat ini aplikasi berjalan dalam mode penyimpanan lokal.',
        });
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Gagal menghubungkan ke Database Cloud.';
      if (
        err instanceof WorkspacePinValidationError ||
        /\bpin\b|kode\s*(?:rahasia|akses\s*workspace)/i.test(message)
      ) {
        setPinValidationError(message);
      }
      setLocalFeedback({
        type: 'error',
        text: message,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleForceUpload = async () => {
    setIsBusy(true);
    setLocalFeedback(null);
    setPinValidationError(null);
    try {
      const normalized: CloudSyncSettings = {
        ...draft,
        workspaceId: draft.workspaceId.trim() || 'default',
        passcode: draft.passcode.trim(),
        customSupabaseUrl: draft.customSupabaseUrl.trim(),
        customSupabaseAnonKey: draft.customSupabaseAnonKey.trim(),
      };
      const preCheckErr = validateDraftIdentityBeforeSync(normalized);
      if (preCheckErr) {
        setPinValidationError(preCheckErr);
        setLocalFeedback({ type: 'error', text: preCheckErr });
        return;
      }
      await onForceUploadLocalToCloud(normalized);
      setLocalFeedback({
        type: 'success',
        text: `Berhasil mengunggah ${documentCount} dokumen dari perangkat ini ke Workspace "${normalized.workspaceId}" di Cloud!`,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah dokumen lokal ke Cloud.';
      if (
        err instanceof WorkspacePinValidationError ||
        /\bpin\b|kode\s*(?:rahasia|akses\s*workspace)/i.test(message)
      ) {
        setPinValidationError(message);
      }
      setLocalFeedback({
        type: 'error',
        text: message,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const formattedLastSync = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-labelledby='cloud-sync-modal-title'
      className='fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/60 backdrop-blur-xs'
    >
      <div className='w-full max-w-2xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xl'>
        {/* Header */}
        <div className='flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800'>
          <h2
            id='cloud-sync-modal-title'
            className='text-sm sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 min-w-0'
          >
            <Cloud
              className='w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0'
              aria-hidden='true'
            />
            <span>Database Cloud Online &amp; Sinkronisasi Perangkat</span>
          </h2>
          <button
            type='button'
            onClick={onClose}
            aria-label='Tutup pengaturan Database Cloud'
            className='cursor-pointer shrink-0 min-w-10 min-h-10 p-2 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
          >
            <X className='w-5 h-5' aria-hidden='true' />
          </button>
        </div>

        {/* Body */}
        <div className='p-4 sm:p-6 overflow-y-auto space-y-5'>
          {/* Live Status Banner */}
          <div
            className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              runtimeState === 'synced'
                ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40'
                : runtimeState === 'offline-fallback'
                  ? 'border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40'
                  : runtimeState === 'error'
                    ? 'border-red-300 dark:border-red-800 bg-red-50/80 dark:bg-red-950/40'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50'
            }`}
          >
            <div className='space-y-1'>
              <div className='flex items-center gap-2 text-xs font-bold'>
                {runtimeState === 'synced' ? (
                  <>
                    <CheckCircle2
                      className='w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-teal-950 dark:text-teal-100'>
                      Terhubung ke{' '}
                      {formatCloudProviderLabel(
                        serverStatus.provider,
                        settings.mode,
                      )}
                    </span>
                  </>
                ) : runtimeState === 'syncing' || runtimeState === 'checking' ? (
                  <>
                    <Loader2
                      className='w-4 h-4 text-teal-700 dark:text-teal-400 animate-spin motion-reduce:animate-none shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-slate-900 dark:text-slate-100'>
                      Sedang menyinkronkan dokumen dengan Cloud...
                    </span>
                  </>
                ) : runtimeState === 'offline-fallback' ? (
                  <>
                    <CloudOff
                      className='w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-amber-950 dark:text-amber-200'>
                      Mode Fallback Offline Aktif (Tersimpan Aman di Perangkat)
                    </span>
                  </>
                ) : runtimeState === 'error' ? (
                  <>
                    <AlertCircle
                      className='w-4 h-4 text-red-700 dark:text-red-400 shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-red-950 dark:text-red-200'>
                      Koneksi Cloud Perlu Diperiksa (Data Tetap Aman di Lokal)
                    </span>
                  </>
                ) : (
                  <>
                    <Database
                      className='w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-slate-900 dark:text-slate-100'>
                      Saat Ini Menggunakan Penyimpanan Lokal (LocalStorage)
                    </span>
                  </>
                )}
              </div>
              <p className='text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed'>
                {runtimeState === 'synced'
                  ? `Auto-save cloud aktif untuk Workspace "${settings.workspaceId}".${formattedLastSync ? ` Sinkron terakhir pukul ${formattedLastSync}.` : ''}`
                  : runtimeState === 'offline-fallback'
                    ? 'Perubahan Anda tetap tersimpan di cache lokal dan akan otomatis dikirim ke Cloud begitu koneksi internet pulih.'
                    : runtimeState === 'error' && errorMessage
                      ? errorMessage
                      : 'Hubungkan database gratis (Upstash KV / Neon Postgres / Supabase) agar dokumen PRD tersinkron otomatis di HP, tablet, dan laptop.'}
              </p>
            </div>

            {isCloudSyncConfigured(settings, serverStatus) && (
              <button
                type='button'
                disabled={isBusy || runtimeState === 'syncing'}
                onClick={() => void onManualSyncNow()}
                className='cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-900 text-teal-900 dark:text-teal-200 hover:bg-teal-50 dark:hover:bg-teal-950/60 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${runtimeState === 'syncing' ? 'animate-spin motion-reduce:animate-none' : ''}`}
                  aria-hidden='true'
                />
                <span>Sinkronkan</span>
              </button>
            )}
          </div>

          {/* Master Enable Toggle */}
          <label className='cursor-pointer flex items-start justify-between gap-4 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'>
            <div className='space-y-0.5'>
              <span className='text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 block'>
                Aktifkan Auto-Save &amp; Sinkronisasi Database Online
              </span>
              <span className='text-[11px] text-slate-600 dark:text-slate-400 block'>
                Menyimpan perubahan PRD otomatis ke cloud sekaligus mempertahankan{' '}
                <code>localStorage</code> sebagai cache cepat &amp; cadangan saat offline.
              </span>
            </div>
            <input
              type='checkbox'
              checked={draft.enabled}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, enabled: e.target.checked }))
              }
              className='mt-1 w-4 h-4 rounded text-teal-700 focus:ring-teal-600 shrink-0'
            />
          </label>

          {draft.enabled && (
            <>
              {/* Connection Source Selector */}
              <div className='space-y-2'>
                <span className='block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400'>
                  1. Sumber Koneksi Database Cloud
                </span>
                <div className='grid grid-cols-1 sm:grid-cols-2 gap-2.5'>
                  <button
                    type='button'
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, mode: 'server-auto' }))
                    }
                    className={`cursor-pointer p-3.5 rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                      draft.mode === 'server-auto'
                        ? 'border-teal-700 dark:border-teal-400 bg-teal-50/80 dark:bg-teal-950/40'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className='flex items-center justify-between gap-2'>
                      <span className='text-xs font-bold text-slate-900 dark:text-slate-100'>
                        Vercel Storage / Server Env
                      </span>
                      {hasServerOrViteDb ? (
                        <span className='px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-900 dark:bg-teal-900/70 dark:text-teal-200'>
                          Terdeteksi
                        </span>
                      ) : (
                        <span className='px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400'>
                          Belum Diatur
                        </span>
                      )}
                    </div>
                    <p className='text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug'>
                      Otomatis memakai Upstash Redis (Vercel KV), Neon Postgres, atau Supabase dari Environment Variables Vercel.
                    </p>
                  </button>

                  <button
                    type='button'
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, mode: 'custom-supabase' }))
                    }
                    className={`cursor-pointer p-3.5 rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                      draft.mode === 'custom-supabase'
                        ? 'border-teal-700 dark:border-teal-400 bg-teal-50/80 dark:bg-teal-950/40'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className='flex items-center justify-between gap-2'>
                      <span className='text-xs font-bold text-slate-900 dark:text-slate-100'>
                        Koneksi Supabase Langsung
                      </span>
                      <span className='px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100/80 text-teal-900 dark:bg-teal-950 dark:text-teal-300'>
                        Tanpa Redeploy
                      </span>
                    </div>
                    <p className='text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug'>
                      Tempelkan Project URL &amp; Anon Key Supabase gratis langsung di aplikasi tanpa perlu mengatur ulang Vercel.
                    </p>
                  </button>
                </div>
              </div>

              {/* Mode-Specific Details */}
              {draft.mode === 'server-auto' ? (
                <div className='p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 space-y-2 text-xs'>
                  {hasServerOrViteDb ? (
                    <div className='flex items-start gap-2 text-teal-900 dark:text-teal-200'>
                      <CheckCircle2
                        className='w-4 h-4 shrink-0 mt-0.5 text-teal-700 dark:text-teal-400'
                        aria-hidden='true'
                      />
                      <div>
                        <p className='font-bold'>
                          Server Vercel sudah terhubung ke{' '}
                          {formatCloudProviderLabel(serverStatus.provider)}!
                        </p>
                        <p className='text-[11px] text-slate-600 dark:text-slate-400 mt-0.5'>
                          Semua perangkat yang membuka link Vercel Anda otomatis memakai database online ini tanpa perlu memasukkan URL/API key database lagi.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className='space-y-2 text-slate-700 dark:text-slate-300'>
                      <p className='font-bold text-slate-900 dark:text-slate-100'>
                        Cara Menghubungkan Database Gratis di Dashboard Vercel (1 Menit):
                      </p>
                      <ol className='list-decimal pl-4 space-y-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed'>
                        <li>
                          Buka proyek Anda di <strong>Vercel Dashboard</strong> &rarr; klik tab{' '}
                          <strong>Storage</strong> &rarr; <strong>Create Database</strong>.
                        </li>
                        <li>
                          Pilih salah satu layanan gratis: <strong>Upstash (Serverless Redis)</strong>{' '}
                          <em>(paling praktis, tanpa setup tabel SQL)</em>,{' '}
                          <strong>Neon (Serverless Postgres)</strong>{' '}
                          <em>(tabel dibuat otomatis)</em>, atau <strong>Supabase</strong>.
                        </li>
                        <li>
                          Klik <strong>Connect to Project</strong> lalu lakukan{' '}
                          <strong>Redeploy</strong> di Vercel. Atau gunakan tab{' '}
                          <strong>Koneksi Supabase Langsung</strong> di atas bila ingin langsung aktif sekarang!
                        </li>
                      </ol>
                    </div>
                  )}
                </div>
              ) : (
                <div className='p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3.5'>
                  <div className='flex flex-wrap items-center justify-between gap-2'>
                    <span className='text-xs font-bold text-slate-900 dark:text-slate-100'>
                      Kredensial Proyek Supabase (Gratis 500MB)
                    </span>
                    <div className='flex flex-wrap items-center gap-2'>
                      <button
                        type='button'
                        onClick={() => setShowSqlBox((prev) => !prev)}
                        className='cursor-pointer px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-semibold border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors'
                      >
                        {showSqlBox ? 'Sembunyikan SQL' : 'Lihat Skrip SQL Tabel'}
                      </button>
                      <a
                        href='https://supabase.com/dashboard'
                        target='_blank'
                        rel='noopener noreferrer'
                        className='inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 transition-colors'
                      >
                        <span>Buka Supabase</span>
                        <ExternalLink className='w-3 h-3' aria-hidden='true' />
                      </a>
                    </div>
                  </div>

                  {showSqlBox && (
                    <div className='rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2'>
                      <div className='flex items-center justify-between gap-2'>
                        <span className='text-[11px] font-semibold text-slate-700 dark:text-slate-300'>
                          Jalankan 1x di menu &ldquo;SQL Editor&rdquo; Supabase:
                        </span>
                        <button
                          type='button'
                          onClick={() => void handleCopySql()}
                          className='cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950 hover:opacity-90 transition-opacity'
                        >
                          {copiedSql ? (
                            <Check className='w-3.5 h-3.5' aria-hidden='true' />
                          ) : (
                            <Copy className='w-3.5 h-3.5' aria-hidden='true' />
                          )}
                          <span>{copiedSql ? 'SQL Tersalin!' : 'Salin Skrip SQL'}</span>
                        </button>
                      </div>
                      <pre className='max-h-36 overflow-auto p-2.5 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono leading-relaxed'>
                        {SUPABASE_SCHEMA_SQL}
                      </pre>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor='cloud-supabase-url'
                      className='block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1'
                    >
                      Supabase Project URL
                    </label>
                    <input
                      id='cloud-supabase-url'
                      type='url'
                      value={draft.customSupabaseUrl}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          customSupabaseUrl: e.target.value,
                        }))
                      }
                      placeholder='https://xxxxxxxxxxxx.supabase.co'
                      className='w-full px-3.5 py-2 rounded-xl text-xs sm:text-sm font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
                    />
                  </div>

                  <div>
                    <label
                      htmlFor='cloud-supabase-key'
                      className='block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1'
                    >
                      Supabase Publishable Key (<code>sb_publishable_...</code>) atau Anon Key
                    </label>
                    <div className='relative'>
                      <input
                        id='cloud-supabase-key'
                        type={showAnonKey ? 'text' : 'password'}
                        value={draft.customSupabaseAnonKey}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            customSupabaseAnonKey: e.target.value,
                          }))
                        }
                        placeholder='sb_publishable_... atau eyJhbGciOiJIUzI1NiIs...'
                        autoComplete='off'
                        className='w-full pl-3.5 pr-10 py-2 rounded-xl text-xs sm:text-sm font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
                      />
                      <button
                        type='button'
                        onClick={() => setShowAnonKey((prev) => !prev)}
                        aria-label={
                          showAnonKey
                            ? 'Sembunyikan Supabase Key'
                            : 'Tampilkan Supabase Key'
                        }
                        className='cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      >
                        {showAnonKey ? (
                          <EyeOff className='w-4 h-4' aria-hidden='true' />
                        ) : (
                          <Eye className='w-4 h-4' aria-hidden='true' />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Cross-Device Workspace Identity & Passcode */}
              <div className='space-y-3'>
                <span className='block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400'>
                  2. Identitas Workspace Lintas Perangkat (HP &amp; Laptop)
                </span>

                <div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
                  <div>
                    <label
                      htmlFor='cloud-workspace-id'
                      className='block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1'
                    >
                      ID Workspace
                    </label>
                    <input
                      id='cloud-workspace-id'
                      type='text'
                      value={draft.workspaceId}
                      onChange={(e) => {
                        setDraft((prev) => ({
                          ...prev,
                          workspaceId: e.target.value,
                        }));
                        if (pinValidationError) setPinValidationError(null);
                      }}
                      placeholder='default'
                      className='w-full px-3.5 py-2 rounded-xl text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
                    />
                  </div>

                  <div>
                    <label
                      htmlFor='cloud-workspace-pin'
                      className='block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1'
                    >
                      <Lock
                        className='w-3.5 h-3.5 text-teal-700 dark:text-teal-400'
                        aria-hidden='true'
                      />
                      <span>
                        PIN / Kode Rahasia{' '}
                        {serverStatus.requiresAccessCode ? '(Wajib)' : '(Opsional)'}
                      </span>
                    </label>
                    <div className='relative'>
                      <input
                        id='cloud-workspace-pin'
                        type={showPasscode ? 'text' : 'password'}
                        value={draft.passcode}
                        aria-invalid={Boolean(pinValidationError)}
                        aria-describedby={
                          pinValidationError
                            ? 'cloud-workspace-pin-error'
                            : undefined
                        }
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            passcode: e.target.value,
                          }));
                          if (pinValidationError) setPinValidationError(null);
                        }}
                        placeholder='Kosongkan atau isi PIN rahasia...'
                        autoComplete='off'
                        className={`w-full pl-3.5 pr-10 py-2 rounded-xl text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 ${
                          pinValidationError
                            ? 'border-red-400 dark:border-red-700 focus:ring-red-500'
                            : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                        }`}
                      />
                      <button
                        type='button'
                        onClick={() => setShowPasscode((prev) => !prev)}
                        aria-label={
                          showPasscode ? 'Sembunyikan PIN' : 'Tampilkan PIN'
                        }
                        className='cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      >
                        {showPasscode ? (
                          <EyeOff className='w-4 h-4' aria-hidden='true' />
                        ) : (
                          <Eye className='w-4 h-4' aria-hidden='true' />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {pinValidationError && (
                  <div
                    id='cloud-workspace-pin-error'
                    role='alert'
                    className='flex items-start gap-2 p-3 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs font-medium text-red-900 dark:text-red-200'
                  >
                    <AlertCircle
                      className='w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400'
                      aria-hidden='true'
                    />
                    <span>{pinValidationError}</span>
                  </div>
                )}

                <p className='text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed'>
                  Masukkan <strong>ID Workspace</strong> dan <strong>PIN</strong> yang sama di HP maupun Laptop untuk menyinkronkan daftar PRD yang sama. Kombinasi ID + PIN di-hash secara kriptografis (SHA-256) sehingga ruang kerja Anda terlindungi dari pengunjung lain di URL publik Vercel.
                </p>
              </div>

              {/* Explicit Local-to-Cloud Push Action */}
              {draftConfigured && (
                <div className='p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
                  <div className='text-xs'>
                    <span className='font-bold text-slate-900 dark:text-slate-100 block'>
                      Migrasi Dokumen Browser Saat Ini ({documentCount} dokumen)
                    </span>
                    <span className='text-[11px] text-slate-500 dark:text-slate-400'>
                      Dokumen lokal otomatis dimigrasikan saat pertama terhubung. Klik tombol ini bila Anda ingin mengunggah ulang seluruh dokumen yang tampil sekarang ke Workspace di atas.
                    </span>
                  </div>
                  <button
                    type='button'
                    disabled={isBusy}
                    onClick={() => void handleForceUpload()}
                    className='cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
                  >
                    <Upload className='w-3.5 h-3.5 text-teal-700 dark:text-teal-400' aria-hidden='true' />
                    <span>Unggah ke Cloud</span>
                  </button>
                </div>
              )}
            </>
          )}

          {/* Feedback Banner */}
          {localFeedback && (
            <div
              role='status'
              className={`p-3.5 rounded-xl text-xs font-medium border ${
                localFeedback.type === 'success'
                  ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-300 dark:border-teal-800 text-teal-900 dark:text-teal-200'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
              }`}
            >
              {localFeedback.text}
            </div>
          )}

          {/* API Key Isolation Guarantee */}
          <div className='flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400'>
            <ShieldCheck
              className='w-4 h-4 shrink-0 mt-0.5 text-teal-700 dark:text-teal-400'
              aria-hidden='true'
            />
            <span>
              <strong>Proteksi API Key AI:</strong> Hanya dokumen PRD &amp; riwayat revisi yang disinkronkan ke Database Cloud. API Key AI Anda (Gemini, OpenRouter, Groq, dll.) tidak pernah diunggah ke database dan tetap aman di perangkat masing-masing atau Environment Variables Vercel.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className='flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5 px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800'>
          <button
            type='button'
            onClick={onClose}
            className='cursor-pointer min-h-10 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
          >
            Tutup
          </button>
          <button
            type='button'
            disabled={isBusy}
            onClick={() => void handleSaveAndSync()}
            className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-5 py-2 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
          >
            {isBusy ? (
              <Loader2 className='w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none' aria-hidden='true' />
            ) : (
              <Cloud className='w-4 h-4 shrink-0' aria-hidden='true' />
            )}
            <span>
              {draftConfigured
                ? 'Simpan & Sinkronkan Cloud'
                : 'Simpan Pengaturan'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
