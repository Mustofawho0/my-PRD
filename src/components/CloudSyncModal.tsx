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
      className='fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/50'
    >
      <div className='w-full max-w-2xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] flex flex-col rounded-lg bg-paper border border-rule overflow-hidden shadow-xl'>
        {/* Header */}
        <div className='hue-0 flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-hue-rule bg-hue-tint'>
          <h2
            id='cloud-sync-modal-title'
            className='text-xl font-bold tracking-tight min-w-0 flex items-center gap-2'
          >
            <span className='icon-tile'>
              <Cloud className='w-4 h-4' aria-hidden='true' />
            </span>
            Penyimpanan cloud
          </h2>
          <button
            type='button'
            onClick={onClose}
            aria-label='Tutup pengaturan Database Cloud'
            className='cursor-pointer shrink-0 min-w-10 min-h-10 p-2 inline-flex items-center justify-center rounded-md text-soft hover:text-ink hover:bg-hover transition-colors'
          >
            <X className='w-5 h-5' aria-hidden='true' />
          </button>
        </div>

        {/* Body */}
        <div className='p-4 sm:p-6 overflow-y-auto space-y-5'>
          {/* Live Status Banner */}
          <div
            className={`p-4 rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              runtimeState === 'synced'
                ? 'border-note-rule bg-note'
                : runtimeState === 'offline-fallback'
                  ? 'border-warn-rule bg-warn-bg'
                  : runtimeState === 'error'
                    ? 'border-danger-rule bg-danger-bg'
                    : 'border-rule bg-well'
            }`}
          >
            <div className='space-y-1'>
              <div className='flex items-center gap-2 text-sm font-bold'>
                {runtimeState === 'synced' ? (
                  <>
                    <CheckCircle2
                      className='w-4 h-4 text-soft shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-note-ink'>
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
                      className='w-4 h-4 text-soft animate-spin motion-reduce:animate-none shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-ink'>
                      Sedang menyinkronkan dokumen dengan Cloud...
                    </span>
                  </>
                ) : runtimeState === 'offline-fallback' ? (
                  <>
                    <CloudOff
                      className='w-4 h-4 text-warn-ink shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-warn-ink'>
                      Sedang offline. Dokumen tersimpan di perangkat ini.
                    </span>
                  </>
                ) : runtimeState === 'error' ? (
                  <>
                    <AlertCircle
                      className='w-4 h-4 text-danger-ink shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-danger-ink'>
                      Koneksi cloud bermasalah. Dokumen tetap ada di perangkat ini.
                    </span>
                  </>
                ) : (
                  <>
                    <Database
                      className='w-4 h-4 text-soft shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-ink'>
                      Dokumen hanya tersimpan di browser ini
                    </span>
                  </>
                )}
              </div>
              <p className='text-xs text-soft leading-relaxed'>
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
                className='cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-semibold border border-note-rule bg-paper text-note-ink hover:bg-hover disabled:opacity-50 transition-colors'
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
          <label className='cursor-pointer flex items-start justify-between gap-4 p-3.5 rounded-md border border-rule bg-well'>
            <div className='space-y-0.5'>
              <span className='text-sm font-bold text-ink block'>
                Simpan otomatis ke cloud
              </span>
              <span className='text-xs text-soft block'>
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
              className='mt-1 w-4 h-4 rounded shrink-0'
            />
          </label>

          {draft.enabled && (
            <>
              {/* Connection Source Selector */}
              <div className='space-y-2'>
                <span className='block text-sm font-semibold text-soft'>
                  1. Sumber database
                </span>
                <div className='grid grid-cols-1 sm:grid-cols-2 gap-2.5'>
                  <button
                    type='button'
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, mode: 'server-auto' }))
                    }
                    className={`cursor-pointer p-3.5 rounded-md border text-left transition-colors ${
                      draft.mode === 'server-auto'
                        ? 'border-ink bg-note'
                        : 'border-rule bg-paper hover:border-edge'
                    }`}
                  >
                    <div className='flex items-center justify-between gap-2'>
                      <span className='text-sm font-bold text-ink'>
                        Vercel Storage / Server Env
                      </span>
                      {hasServerOrViteDb ? (
                        <span className='px-2 py-0.5 rounded text-xs font-bold bg-note text-note-ink'>
                          Terdeteksi
                        </span>
                      ) : (
                        <span className='px-2 py-0.5 rounded text-xs font-semibold bg-rule text-ink'>
                          Belum Diatur
                        </span>
                      )}
                    </div>
                    <p className='text-xs text-soft mt-1 leading-snug'>
                      Otomatis memakai Upstash Redis (Vercel KV), Neon Postgres, atau Supabase dari Environment Variables Vercel.
                    </p>
                  </button>

                  <button
                    type='button'
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, mode: 'custom-supabase' }))
                    }
                    className={`cursor-pointer p-3.5 rounded-md border text-left transition-colors ${
                      draft.mode === 'custom-supabase'
                        ? 'border-ink bg-note'
                        : 'border-rule bg-paper hover:border-edge'
                    }`}
                  >
                    <div className='flex items-center justify-between gap-2'>
                      <span className='text-sm font-bold text-ink'>
                        Koneksi Supabase Langsung
                      </span>
                      <span className='px-2 py-0.5 rounded text-xs font-bold bg-note text-note-ink'>
                        Tanpa Redeploy
                      </span>
                    </div>
                    <p className='text-xs text-soft mt-1 leading-snug'>
                      Tempelkan Project URL &amp; Anon Key Supabase gratis langsung di aplikasi tanpa perlu mengatur ulang Vercel.
                    </p>
                  </button>
                </div>
              </div>

              {/* Mode-Specific Details */}
              {draft.mode === 'server-auto' ? (
                <div className='p-4 rounded-md border border-rule bg-well space-y-2 text-sm'>
                  {hasServerOrViteDb ? (
                    <div className='flex items-start gap-2 text-note-ink'>
                      <CheckCircle2
                        className='w-4 h-4 shrink-0 mt-0.5 text-soft'
                        aria-hidden='true'
                      />
                      <div>
                        <p className='font-bold'>
                          Server Vercel sudah terhubung ke{' '}
                          {formatCloudProviderLabel(serverStatus.provider)}.
                        </p>
                        <p className='text-xs text-soft mt-0.5'>
                          Semua perangkat yang membuka link Vercel Anda otomatis memakai database online ini tanpa perlu memasukkan URL/API key database lagi.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className='space-y-2 text-ink'>
                      <p className='font-bold text-ink'>
                        Cara menghubungkan database gratis di Vercel
                      </p>
                      <ol className='list-decimal pl-4 space-y-1 text-xs text-soft leading-relaxed'>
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
                          <strong>Koneksi Supabase Langsung</strong> di atas bila ingin langsung aktif.
                        </li>
                      </ol>
                    </div>
                  )}
                </div>
              ) : (
                <div className='p-4 rounded-md border border-rule bg-well space-y-3.5'>
                  <div className='flex flex-wrap items-center justify-between gap-2'>
                    <span className='text-sm font-bold text-ink'>
                      Kredensial Supabase
                    </span>
                    <div className='flex flex-wrap items-center gap-2'>
                      <button
                        type='button'
                        onClick={() => setShowSqlBox((prev) => !prev)}
                        className='cursor-pointer px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-semibold border border-note-rule bg-note text-note-ink hover:bg-hover transition-colors'
                      >
                        {showSqlBox ? 'Sembunyikan SQL' : 'Lihat Skrip SQL Tabel'}
                      </button>
                      <a
                        href='https://supabase.com/dashboard'
                        target='_blank'
                        rel='noopener noreferrer'
                        className='inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-semibold bg-action hover:bg-action-hover text-on-action transition-colors'
                      >
                        <span>Buka Supabase</span>
                        <ExternalLink className='w-3 h-3' aria-hidden='true' />
                      </a>
                    </div>
                  </div>

                  {showSqlBox && (
                    <div className='rounded-md border border-rule bg-paper p-3 space-y-2'>
                      <div className='flex items-center justify-between gap-2'>
                        <span className='text-xs font-semibold text-ink'>
                          Jalankan 1x di menu &ldquo;SQL Editor&rdquo; Supabase:
                        </span>
                        <button
                          type='button'
                          onClick={() => void handleCopySql()}
                          className='cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-action text-on-action hover:opacity-90 transition-opacity'
                        >
                          {copiedSql ? (
                            <Check className='w-3.5 h-3.5' aria-hidden='true' />
                          ) : (
                            <Copy className='w-3.5 h-3.5' aria-hidden='true' />
                          )}
                          <span>{copiedSql ? 'SQL tersalin' : 'Salin Skrip SQL'}</span>
                        </button>
                      </div>
                      <pre className='max-h-36 overflow-auto p-2.5 rounded-md bg-well text-ink text-xs font-mono leading-relaxed'>
                        {SUPABASE_SCHEMA_SQL}
                      </pre>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor='cloud-supabase-url'
                      className='block text-sm font-semibold text-ink mb-1'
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
                      className='w-full px-3.5 py-2 rounded-md text-sm font-mono bg-paper border border-edge text-ink'
                    />
                  </div>

                  <div>
                    <label
                      htmlFor='cloud-supabase-key'
                      className='block text-sm font-semibold text-ink mb-1'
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
                        className='w-full pl-3.5 pr-10 py-2 rounded-md text-sm font-mono bg-paper border border-edge text-ink'
                      />
                      <button
                        type='button'
                        onClick={() => setShowAnonKey((prev) => !prev)}
                        aria-label={
                          showAnonKey
                            ? 'Sembunyikan Supabase Key'
                            : 'Tampilkan Supabase Key'
                        }
                        className='cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-soft hover:text-ink'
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
                <span className='block text-sm font-semibold text-soft'>
                  2. Workspace
                </span>

                <div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
                  <div>
                    <label
                      htmlFor='cloud-workspace-id'
                      className='block text-sm font-semibold text-ink mb-1'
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
                      className='w-full px-3.5 py-2 rounded-md text-sm font-mono bg-paper border border-edge text-ink'
                    />
                  </div>

                  <div>
                    <label
                      htmlFor='cloud-workspace-pin'
                      className='block text-sm font-semibold text-ink mb-1 flex items-center gap-1'
                    >
                      <Lock
                        className='w-3.5 h-3.5 text-soft'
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
                        className={`w-full pl-3.5 pr-10 py-2 rounded-md text-sm font-mono bg-paper border text-ink focus:outline-none focus:ring-2 ${
                          pinValidationError
                            ? 'border-danger-rule focus:ring-danger'
                            : 'border-edge focus:ring-pen'
                        }`}
                      />
                      <button
                        type='button'
                        onClick={() => setShowPasscode((prev) => !prev)}
                        aria-label={
                          showPasscode ? 'Sembunyikan PIN' : 'Tampilkan PIN'
                        }
                        className='cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-soft hover:text-ink'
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
                    className='flex items-start gap-2 p-3 rounded-md border border-danger-rule bg-danger-bg text-sm font-medium text-danger-ink'
                  >
                    <AlertCircle
                      className='w-4 h-4 shrink-0 mt-0.5 text-danger-ink'
                      aria-hidden='true'
                    />
                    <span>{pinValidationError}</span>
                  </div>
                )}

                <p className='text-xs text-soft leading-relaxed'>
                  Masukkan <strong>ID Workspace</strong> dan <strong>PIN</strong> yang sama di HP maupun Laptop untuk menyinkronkan daftar PRD yang sama. Kombinasi ID + PIN di-hash secara kriptografis (SHA-256) sehingga ruang kerja Anda terlindungi dari pengunjung lain di URL publik Vercel.
                </p>
              </div>

              {/* Explicit Local-to-Cloud Push Action */}
              {draftConfigured && (
                <div className='p-3.5 rounded-md border border-rule bg-well flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
                  <div className='text-sm'>
                    <span className='font-bold text-ink block'>
                      Unggah ulang {documentCount} dokumen dari browser ini
                    </span>
                    <span className='text-xs text-soft'>
                      Dokumen lokal otomatis dimigrasikan saat pertama terhubung. Klik tombol ini bila Anda ingin mengunggah ulang seluruh dokumen yang tampil sekarang ke Workspace di atas.
                    </span>
                  </div>
                  <button
                    type='button'
                    disabled={isBusy}
                    onClick={() => void handleForceUpload()}
                    className='cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-sm font-semibold border border-edge bg-paper text-ink hover:bg-hover disabled:opacity-50 transition-colors'
                  >
                    <Upload className='w-3.5 h-3.5 text-soft' aria-hidden='true' />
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
              className={`p-3.5 rounded-md text-sm font-medium border ${
                localFeedback.type === 'success'
                  ? 'bg-note border-note-rule text-note-ink'
                  : 'bg-danger-bg border-danger-rule text-danger-ink'
              }`}
            >
              {localFeedback.text}
            </div>
          )}

          {/* API Key Isolation Guarantee */}
          <div className='flex items-start gap-2 text-xs text-soft'>
            <ShieldCheck
              className='w-4 h-4 shrink-0 mt-0.5 text-soft'
              aria-hidden='true'
            />
            <span>
              <strong>Proteksi API Key AI:</strong> Hanya dokumen PRD &amp; riwayat revisi yang disinkronkan ke Database Cloud. API Key AI Anda (Gemini, OpenRouter, Groq, dll.) tidak pernah diunggah ke database dan tetap aman di perangkat masing-masing atau Environment Variables Vercel.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className='flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5 px-4 sm:px-6 py-3.5 sm:py-4 bg-well border-t border-rule'>
          <button
            type='button'
            onClick={onClose}
            className='cursor-pointer min-h-10 px-4 py-2 rounded-md text-sm font-semibold border border-edge bg-paper text-ink hover:bg-hover transition-colors'
          >
            Tutup
          </button>
          <button
            type='button'
            disabled={isBusy}
            onClick={() => void handleSaveAndSync()}
            className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-5 py-2 rounded-md text-sm font-semibold bg-action hover:bg-action-hover text-on-action disabled:opacity-50 transition-colors'
          >
            {isBusy ? (
              <Loader2 className='w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none' aria-hidden='true' />
            ) : (
              <Cloud className='w-4 h-4 shrink-0' aria-hidden='true' />
            )}
            <span>
              {draftConfigured
                ? 'Simpan dan sinkronkan'
                : 'Simpan pengaturan'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
