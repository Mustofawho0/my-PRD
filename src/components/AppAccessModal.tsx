import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  X,
} from 'lucide-react';
import { getAppAccessCode } from '../services/appAccess';

interface AppAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  accessGranted: boolean;
  activeProviderCount: number;
  cloudConfigured: boolean;
  onVerifyAccessCode: (code: string) => Promise<boolean>;
  onRevokeAccessCode: () => Promise<void>;
}

export function AppAccessModal({
  isOpen,
  onClose,
  accessGranted,
  activeProviderCount,
  cloudConfigured,
  onVerifyAccessCode,
  onRevokeAccessCode,
}: AppAccessModalProps) {
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCode(accessGranted ? getAppAccessCode() : '');
    setShowCode(false);
    setErrorMsg(null);
    setIsSubmitting(false);
  }, [isOpen, accessGranted]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setErrorMsg('Masukkan kode akses terlebih dahulu.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const ok = await onVerifyAccessCode(trimmed);
      if (ok) {
        onClose();
      } else {
        setErrorMsg(
          'Kode akses tidak sesuai dengan APP_ACCESS_CODE pada server.',
        );
      }
    } catch {
      setErrorMsg('Gagal memverifikasi kode akses ke server. Coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevoke = async () => {
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await onRevokeAccessCode();
      setCode('');
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-labelledby='app-access-modal-title'
      className='fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/60 backdrop-blur-xs'
    >
      <div className='w-full max-w-md flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xl'>
        {/* Header */}
        <div className='flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800'>
          <div className='flex items-center gap-3 min-w-0'>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                accessGranted
                  ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              {accessGranted ? (
                <ShieldCheck className='w-5 h-5' aria-hidden='true' />
              ) : (
                <Lock className='w-5 h-5' aria-hidden='true' />
              )}
            </div>
            <div className='min-w-0'>
              <h2
                id='app-access-modal-title'
                className='text-sm font-bold text-slate-900 dark:text-slate-100'
              >
                {accessGranted
                  ? 'Akses Server Aktif'
                  : 'Buka Kunci Akses Server'}
              </h2>
              <p className='text-xs text-slate-500 dark:text-slate-400 mt-0.5'>
                {accessGranted
                  ? 'Perangkat ini terhubung ke AI & Cloud DB server.'
                  : 'Cukup masukkan 1 kali di perangkat ini.'}
              </p>
            </div>
          </div>
          <button
            type='button'
            onClick={onClose}
            disabled={isSubmitting}
            aria-label='Tutup jendela kode akses'
            className='cursor-pointer p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors'
          >
            <X className='w-4 h-4' aria-hidden='true' />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className='p-5 space-y-4'>
          {accessGranted ? (
            <div className='rounded-xl border border-teal-200 dark:border-teal-800/80 bg-teal-50/70 dark:bg-teal-950/30 p-3.5 text-xs text-teal-950 dark:text-teal-200 space-y-1.5'>
              <div className='flex items-center gap-1.5 font-semibold'>
                <CheckCircle2 className='w-4 h-4 shrink-0' aria-hidden='true' />
                <span>Kredensial Server Siap Dipakai</span>
              </div>
              <p className='text-teal-900/90 dark:text-teal-200/85 leading-relaxed'>
                AI Server:{' '}
                <strong>
                  {activeProviderCount > 0
                    ? `${activeProviderCount} provider aktif`
                    : 'belum diatur'}
                </strong>{' '}
                &middot; Cloud DB:{' '}
                <strong>{cloudConfigured ? 'terhubung' : 'belum diatur'}</strong>.
                Kode akses diingat oleh browser ini agar Anda tidak perlu
                memasukkan API Key manual. Mengunci perangkat akan mereset
                riwayat dokumen, DB, dan API Key lokal ke default.
              </p>
            </div>
          ) : (
            <p className='text-xs text-slate-600 dark:text-slate-300 leading-relaxed'>
              Server ini menyimpan API Key AI dan koneksi Cloud Database secara
              terpusat. Masukkan <strong>Kode Akses Aplikasi</strong>{' '}
              (<code className='font-mono text-[11px]'>APP_ACCESS_CODE</code>)
              untuk langsung mengaktifkan semuanya tanpa input API Key manual.
            </p>
          )}

          <div className='space-y-1.5'>
            <label
              htmlFor='app-access-code-input'
              className='block text-xs font-semibold text-slate-700 dark:text-slate-300'
            >
              {accessGranted ? 'Ganti Kode Akses' : 'Kode Akses Aplikasi'}
            </label>
            <div className='relative'>
              <input
                id='app-access-code-input'
                type={showCode ? 'text' : 'password'}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder='Masukkan kode akses server...'
                autoComplete='current-password'
                autoFocus={!accessGranted}
                disabled={isSubmitting}
                className='w-full pl-3.5 pr-11 py-2.5 rounded-xl text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
              />
              <button
                type='button'
                onClick={() => setShowCode((prev) => !prev)}
                aria-label={
                  showCode ? 'Sembunyikan kode akses' : 'Tampilkan kode akses'
                }
                className='cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              >
                {showCode ? (
                  <EyeOff className='w-4 h-4' aria-hidden='true' />
                ) : (
                  <Eye className='w-4 h-4' aria-hidden='true' />
                )}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div
              role='alert'
              className='flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3 py-2.5 text-xs text-red-800 dark:text-red-200'
            >
              <AlertCircle
                className='w-4 h-4 shrink-0 mt-0.5'
                aria-hidden='true'
              />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer actions */}
          <div className='flex flex-wrap items-center justify-between gap-2 pt-1'>
            {accessGranted ? (
              <button
                type='button'
                onClick={handleRevoke}
                disabled={isSubmitting}
                className='cursor-pointer inline-flex items-center gap-1.5 min-h-10 px-3 py-2 rounded-xl text-xs font-semibold border border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 transition-colors'
              >
                <LogOut className='w-3.5 h-3.5' aria-hidden='true' />
                <span>Kunci Perangkat Ini</span>
              </button>
            ) : (
              <button
                type='button'
                onClick={onClose}
                disabled={isSubmitting}
                className='cursor-pointer inline-flex items-center justify-center min-h-10 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors'
              >
                Lanjut Mode Lokal
              </button>
            )}

            <button
              type='submit'
              disabled={isSubmitting || !code.trim()}
              className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-5 py-2 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
            >
              {isSubmitting ? (
                <>
                  <Loader2
                    className='w-3.5 h-3.5 animate-spin motion-reduce:animate-none'
                    aria-hidden='true'
                  />
                  <span>Memverifikasi...</span>
                </>
              ) : (
                <span>
                  {accessGranted ? 'Perbarui Kode' : 'Aktifkan Akses Server'}
                </span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
