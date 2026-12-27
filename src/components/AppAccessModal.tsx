import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  X,
} from 'lucide-react';
import { getAppAccessCode } from '../services/appAccess';

interface AppAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** False when the server has no APP_ACCESS_CODE, so there is nothing to unlock. */
  accessRequired: boolean;
  accessGranted: boolean;
  activeProviderCount: number;
  cloudConfigured: boolean;
  onVerifyAccessCode: (code: string) => Promise<boolean>;
  onRevokeAccessCode: () => Promise<void>;
}

export function AppAccessModal({
  isOpen,
  onClose,
  accessRequired,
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
      className='fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/50'
    >
      <div className='w-full max-w-md flex flex-col rounded-lg bg-paper border border-rule overflow-hidden shadow-xl'>
        {/* Header */}
        <div className='hue-3 flex items-start justify-between gap-3 px-5 py-4 border-b border-hue-rule bg-hue-tint'>
          <div className='flex items-start gap-3 min-w-0'>
            <span className='icon-tile'>
              <KeyRound className='w-4 h-4' aria-hidden='true' />
            </span>
            <div className='min-w-0'>
              <h2
                id='app-access-modal-title'
                className='text-lg font-bold text-ink'
              >
                {!accessRequired
                  ? 'Kode akses belum dikonfigurasi'
                  : accessGranted
                    ? 'Akses server aktif'
                    : 'Masukkan kode akses'}
              </h2>
              <p className='text-sm text-soft mt-0.5'>
                {!accessRequired
                  ? 'Server ini dapat diakses tanpa kode.'
                  : accessGranted
                    ? 'Perangkat ini terhubung ke AI & Cloud DB server.'
                    : 'Cukup sekali di perangkat ini.'}
              </p>
            </div>
          </div>
          <button
            type='button'
            onClick={onClose}
            disabled={isSubmitting}
            aria-label='Tutup jendela kode akses'
            className='cursor-pointer p-1.5 rounded-md text-soft hover:text-ink hover:bg-hover transition-colors'
          >
            <X className='w-4 h-4' aria-hidden='true' />
          </button>
        </div>

        {/* Body */}
        {!accessRequired ? (
          <div className='p-5 space-y-4'>
            <p className='text-sm text-soft leading-relaxed'>
              Kode akses membatasi penggunaan API Key dan Cloud Database yang
              tersimpan di server. Untuk mengaktifkannya, tetapkan variabel{' '}
              <code className='font-mono text-ink'>APP_ACCESS_CODE</code> sesuai
              lingkungan berikut.
            </p>
            <dl className='text-sm rounded-md border border-rule divide-y divide-rule'>
              <div className='px-3.5 py-3'>
                <dt className='font-semibold'>Lokal</dt>
                <dd className='text-soft leading-relaxed'>
                  Tambahkan variabel ke file{' '}
                  <code className='font-mono text-ink'>.env</code>, kemudian
                  mulai ulang server.
                </dd>
              </div>
              <div className='px-3.5 py-3'>
                <dt className='font-semibold'>Vercel</dt>
                <dd className='text-soft leading-relaxed'>
                  Tambahkan melalui Settings, Environment Variables, kemudian
                  lakukan deploy ulang.
                </dd>
              </div>
            </dl>
            <div className='flex justify-end'>
              <button type='button' onClick={onClose} className='btn-primary'>
                Tutup
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className='p-5 space-y-4'>
            {accessGranted ? (
              <div className='rounded-md border border-note-rule bg-note p-3.5 text-sm text-note-ink space-y-1.5'>
                <div className='flex items-center gap-1.5 font-semibold'>
                  <CheckCircle2 className='w-4 h-4 shrink-0' aria-hidden='true' />
                  <span>Server siap dipakai</span>
                </div>
                <p className='text-note-ink leading-relaxed'>
                  AI Server:{' '}
                  <strong>
                    {activeProviderCount > 0
                      ? `${activeProviderCount} provider aktif`
                      : 'belum diatur'}
                  </strong>{' '}
                  dan Cloud DB:{' '}
                  <strong>{cloudConfigured ? 'terhubung' : 'belum diatur'}</strong>.
                  Kode akses diingat oleh browser ini agar Anda tidak perlu
                  memasukkan API Key manual. Mengunci perangkat akan mereset
                  riwayat dokumen, DB, dan API Key lokal ke default.
                </p>
              </div>
            ) : (
              <p className='text-sm text-soft leading-relaxed'>
                Server ini menyimpan API Key AI dan koneksi Cloud Database secara
                terpusat. Masukkan <strong>Kode Akses Aplikasi</strong>{' '}
                (<code className='font-mono text-xs'>APP_ACCESS_CODE</code>)
                untuk langsung mengaktifkan semuanya tanpa input API Key manual.
              </p>
            )}

            <div className='space-y-1.5'>
              <label
                htmlFor='app-access-code-input'
                className='block text-sm font-semibold text-ink'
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
                  className='w-full pl-3.5 pr-11 py-2.5 rounded-md text-sm font-mono bg-paper border border-edge text-ink'
                />
                <button
                  type='button'
                  onClick={() => setShowCode((prev) => !prev)}
                  aria-label={
                    showCode ? 'Sembunyikan kode akses' : 'Tampilkan kode akses'
                  }
                  className='cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-soft hover:text-ink'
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
                className='flex items-start gap-2 rounded-md border border-danger-rule bg-danger-bg px-3 py-2.5 text-sm text-danger-ink'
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
                  className='cursor-pointer inline-flex items-center gap-1.5 min-h-10 px-3 py-2 rounded-md text-sm font-semibold border border-danger-rule text-danger-ink hover:bg-danger-bg disabled:opacity-50 transition-colors'
                >
                  <LogOut className='w-3.5 h-3.5' aria-hidden='true' />
                  <span>Kunci Perangkat Ini</span>
                </button>
              ) : (
                <button
                  type='button'
                  onClick={onClose}
                  disabled={isSubmitting}
                  className='cursor-pointer inline-flex items-center justify-center min-h-10 px-3.5 py-2 rounded-md text-sm font-semibold text-soft hover:bg-hover disabled:opacity-50 transition-colors'
                >
                  Lanjut tanpa server
                </button>
              )}

              <button
                type='submit'
                disabled={isSubmitting || !code.trim()}
                className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-5 py-2 rounded-md text-sm font-semibold bg-action hover:bg-action-hover text-on-action disabled:opacity-50 transition-colors'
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
                    {accessGranted ? 'Perbarui Kode' : 'Buka akses'}
                  </span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
