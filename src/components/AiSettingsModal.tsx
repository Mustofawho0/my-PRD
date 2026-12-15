import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wifi,
  X,
} from 'lucide-react';
import {
  AI_PROVIDERS,
  CUSTOM_CLOUD_PRESETS,
  mergeModelLists,
  PROVIDER_LIST,
} from '../config/aiProviders';
import {
  fetchLiveFreeModels,
  hasAnyConfiguredProvider,
  hasServerKey,
  testAutoRouteConnection,
  testProviderConnection,
  type ServerKeyAvailability,
} from '../services/aiClient';
import { formatRateLimits } from '../config/rateLimits';
import type { AiModelOption, AiProviderId, AiSettings } from '../types/prd';

interface AiSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AiSettings;
  onChangeSettings: Dispatch<SetStateAction<AiSettings>>;
  cachedModels: Partial<Record<AiProviderId, AiModelOption[]>>;
  onUpdateCachedModels: (
    providerId: AiProviderId,
    models: AiModelOption[],
  ) => void;
  serverAiKeys: ServerKeyAvailability;
}

export function AiSettingsModal({
  isOpen,
  onClose,
  settings,
  onChangeSettings,
  cachedModels,
  onUpdateCachedModels,
  serverAiKeys,
}: AiSettingsModalProps) {
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [isSyncingModels, setIsSyncingModels] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [customModelManual, setCustomModelManual] = useState<string>('');
  // Guards against stale test results (e.g. auto mode toggled off mid-test).
  const testRunIdRef = useRef(0);

  const activeProvider = settings.activeProvider;
  const providerConfig = AI_PROVIDERS[activeProvider];
  const currentApiKey = settings.apiKeys[activeProvider] || '';
  const currentModel = settings.selectedModels[activeProvider] || '';

  const availableModels = mergeModelLists(
    providerConfig.defaultModels,
    cachedModels[activeProvider] ?? [],
  );

  const canAutoFetchActiveTab =
    Boolean(currentApiKey.trim()) ||
    hasServerKey(activeProvider, serverAiKeys) ||
    !providerConfig.requiresKeyForSync;

  useEffect(() => {
    setFeedback(null);
    setCustomModelManual('');
  }, [activeProvider, isOpen]);

  // Automatically fetch live available models when opening modal, switching provider tab, or updating API key / Base URL
  useEffect(() => {
    if (
      !isOpen ||
      settings.autoRoute ||
      !providerConfig.supportsLiveModelSync ||
      !canAutoFetchActiveTab
    ) {
      return;
    }

    const controller = new AbortController();
    const delayMs =
      (cachedModels[activeProvider]?.length ?? 0) === 0 ? 50 : 450;

    const timer = window.setTimeout(async () => {
      setIsSyncingModels(true);
      try {
        const liveModels = await fetchLiveFreeModels(activeProvider, settings, {
          serverGeminiReady: serverAiKeys,
          signal: controller.signal,
        });
        if (controller.signal.aborted || liveModels.length === 0) return;

        onUpdateCachedModels(activeProvider, liveModels);
        const selected = settings.selectedModels[activeProvider]?.trim();
        if (!selected || !liveModels.some((m) => m.id === selected)) {
          onChangeSettings({
            ...settings,
            selectedModels: {
              ...settings.selectedModels,
              [activeProvider]: liveModels[0].id,
            },
          });
        }
      } catch {
        // Silent during passive auto-fetch; explicit errors are shown when clicking manual refresh
      } finally {
        if (!controller.signal.aborted) {
          setIsSyncingModels(false);
        }
      }
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    isOpen,
    activeProvider,
    currentApiKey,
    settings.autoRoute,
    settings.customBaseUrl,
    settings.useLocalProxy,
    serverAiKeys,
    canAutoFetchActiveTab,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleProviderSelect = (id: AiProviderId) => {
    onChangeSettings({
      ...settings,
      activeProvider: id,
    });
  };

  const handleApiKeyChange = (val: string) => {
    onChangeSettings({
      ...settings,
      apiKeys: {
        ...settings.apiKeys,
        [activeProvider]: val,
      },
    });
  };

  const handleModelChange = (modelId: string) => {
    onChangeSettings({
      ...settings,
      selectedModels: {
        ...settings.selectedModels,
        [activeProvider]: modelId,
      },
    });
  };

  const handleApplyManualModel = () => {
    const trimmed = customModelManual.trim();
    if (!trimmed) return;
    handleModelChange(trimmed);
    setCustomModelManual('');
    setFeedback({
      type: 'success',
      message: `ID Model kustom "${trimmed}" diterapkan untuk ${providerConfig.shortName}.`,
    });
  };

  const handleSyncFreeModels = async () => {
    setIsSyncingModels(true);
    setFeedback(null);
    try {
      const liveModels = await fetchLiveFreeModels(activeProvider, settings, {
        serverGeminiReady: serverAiKeys,
      });
      if (liveModels.length === 0) {
        setFeedback({
          type: 'error',
          message:
            'Tidak ada model teks aktif yang ditemukan dari endpoint katalog provider.',
        });
      } else {
        onUpdateCachedModels(activeProvider, liveModels);
        const currentExists = liveModels.some((m) => m.id === currentModel);
        if (!currentExists && liveModels[0]) {
          handleModelChange(liveModels[0].id);
        }
        setFeedback({
          type: 'success',
          message: `Berhasil memuat ${liveModels.length} model yang aktif dan tersedia langsung dari server ${providerConfig.shortName}.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal memuat daftar model dari server.',
      });
    } finally {
      setIsSyncingModels(false);
    }
  };

  const handleTestConnection = async () => {
    const runId = ++testRunIdRef.current;
    setIsTesting(true);
    setFeedback(null);
    try {
      const res = await testProviderConnection(
        settings,
        serverAiKeys,
        cachedModels,
        onUpdateCachedModels,
      );
      if (runId !== testRunIdRef.current) return;
      setFeedback({
        type: 'success',
        message: `Terhubung ke ${res.providerUsed} (${res.modelUsed}) dalam ${res.latencyMs} ms! Respons: "${res.previewReply}"`,
      });
    } catch (err) {
      if (runId !== testRunIdRef.current) return;
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Tes koneksi gagal.',
      });
    } finally {
      if (runId === testRunIdRef.current) setIsTesting(false);
    }
  };

  const runAutoRouteTest = async (targetSettings: AiSettings) => {
    const runId = ++testRunIdRef.current;
    setIsTesting(true);
    setFeedback(null);
    try {
      const res = await testAutoRouteConnection(
        targetSettings,
        serverAiKeys,
        cachedModels,
        onUpdateCachedModels,
      );
      if (runId !== testRunIdRef.current) return;
      onChangeSettings((prev) =>
        prev.autoRoute ? { ...prev, autoVerified: res.verified } : prev,
      );
      setFeedback({
        type: 'success',
        message: `Mode otomatis siap: ${res.providerUsed} (${res.verified.modelId}) dipilih karena kapasitas tertinggi (${formatRateLimits(res.limits)}, estimasi free tier). Terhubung dalam ${res.latencyMs} ms.`,
      });
    } catch (err) {
      if (runId !== testRunIdRef.current) return;
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Tes koneksi otomatis gagal.',
      });
    } finally {
      if (runId === testRunIdRef.current) setIsTesting(false);
    }
  };

  const handleAutoRouteToggle = (enabled: boolean) => {
    const next: AiSettings = { ...settings, autoRoute: enabled };
    onChangeSettings(next);
    if (enabled) {
      void runAutoRouteTest(next);
    } else {
      testRunIdRef.current += 1; // discard any in-flight auto test
      setIsTesting(false);
      setFeedback(null);
    }
  };

  const canRunTest = settings.autoRoute
    ? hasAnyConfiguredProvider(settings, serverAiKeys)
    : Boolean(currentApiKey.trim()) ||
      hasServerKey(activeProvider, serverAiKeys);

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-labelledby='ai-settings-title'
      className='fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/60 backdrop-blur-xs'
    >
      <div className='w-full max-w-3xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden'>
        {/* Header */}
        <div className='flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800'>
          <div className='min-w-0'>
            <h2
              id='ai-settings-title'
              className='text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2'
            >
              <KeyRound
                className='w-5 h-5 shrink-0 text-teal-700 dark:text-teal-400'
                aria-hidden='true'
              />
              <span>Pengaturan Provider & Model Cloud AI Gratis</span>
            </h2>
          </div>
          <button
            type='button'
            onClick={onClose}
            aria-label='Tutup pengaturan AI'
            className='cursor-pointer shrink-0 min-w-10 min-h-10 p-2 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
          >
            <X className='w-5 h-5' aria-hidden='true' />
          </button>
        </div>

        {/* Body */}
        <div className='p-4 sm:p-6 overflow-y-auto space-y-5'>
          {/* Auto-Route Toggle Card */}
          <label className='cursor-pointer flex items-start justify-between gap-4 p-4 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40'>
            <div className='space-y-1'>
              <span className='text-sm font-bold text-teal-950 dark:text-teal-100 flex items-center gap-2'>
                <Sparkles
                  className='w-4 h-4 text-teal-700 dark:text-teal-400'
                  aria-hidden='true'
                />
                <span>
                  Gunakan AI yang Tersedia Secara Otomatis (Tanpa Pilih Manual)
                </span>
              </span>
              {/* <p className='text-xs text-teal-900/85 dark:text-teal-200/85'>
                Saat aktif, sistem langsung menguji koneksi dan memprioritaskan
                model dengan kapasitas RPM/TPM tertinggi agar PRD panjang tidak
                terpotong di tengah jalan. Bila server sibuk/limit, otomatis
                beralih ke model cadangan. Untuk menambah atau mengubah API Key,
                matikan mode ini.
              </p> */}
            </div>
            <input
              type='checkbox'
              checked={settings.autoRoute}
              onChange={(e) => handleAutoRouteToggle(e.target.checked)}
              className='mt-1 w-4 h-4 rounded text-teal-700 focus:ring-teal-600 shrink-0'
            />
          </label>

          {/* Manual provider configuration (hidden in auto mode) */}
          {!settings.autoRoute && (
            <>
              {/* Provider Tabs */}
              <div>
                <span className='block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2'>
                  1. Pilih Provider Cloud AI Aktif (Mode Manual)
                </span>
                <div className='grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2'>
                  {PROVIDER_LIST.map((prov) => {
                    const isSelected = prov.id === activeProvider;
                    const hasKey =
                      Boolean(settings.apiKeys[prov.id]?.trim()) ||
                      hasServerKey(prov.id, serverAiKeys);
                    return (
                      <button
                        key={prov.id}
                        type='button'
                        onClick={() => handleProviderSelect(prov.id)}
                        className={`cursor-pointer relative flex flex-col items-start p-3 rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                          isSelected
                            ? 'border-teal-700 dark:border-teal-400 bg-teal-50/80 dark:bg-teal-950/50 text-teal-950 dark:text-teal-100'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className='w-full flex items-center justify-between gap-1'>
                          <span className='text-xs font-bold truncate'>
                            {prov.shortName}
                          </span>
                          {hasKey && (
                            <CheckCircle2
                              className='w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-400'
                              aria-label='API Key tersimpan'
                            />
                          )}
                        </div>
                        <span className='text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1'>
                          {prov.id === 'openrouter'
                            ? ''
                            : prov.id === 'gemini'
                              ? ''
                              : prov.id === 'groq'
                                ? ''
                                : prov.id === 'huggingface'
                                  ? ''
                                  : 'GitHub / DashScope'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Provider Info Card */}
              <div className='p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <div>
                    <h3 className='text-sm font-bold text-slate-900 dark:text-slate-100'>
                      {providerConfig.name}
                    </h3>
                    <p className='text-xs text-slate-600 dark:text-slate-400'>
                      {providerConfig.subtitle}
                    </p>
                  </div>
                  <a
                    href={providerConfig.keyUrl}
                    target='_blank'
                    rel='noopener noreferrer'
                    className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 transition-colors'
                  >
                    <span>Ambil API Key Gratis</span>
                    <ExternalLink className='w-3.5 h-3.5' aria-hidden='true' />
                  </a>
                </div>
                <p className='text-xs text-teal-800 dark:text-teal-300 bg-teal-100/60 dark:bg-teal-950/50 px-3 py-1.5 rounded-lg'>
                  {providerConfig.freeTierNote}
                </p>
              </div>

              {/* Custom Base URL if provider === 'custom' */}
              {activeProvider === 'custom' && (
                <div className='space-y-2'>
                  <label
                    htmlFor='custom-base-url'
                    className='block text-xs font-semibold text-slate-700 dark:text-slate-300'
                  >
                    Endpoint Base URL (OpenAI-Compatible HTTPS)
                  </label>
                  <div className='flex flex-wrap gap-1.5 mb-1.5'>
                    {CUSTOM_CLOUD_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        type='button'
                        onClick={() => {
                          onUpdateCachedModels('custom', []);
                          onChangeSettings({
                            ...settings,
                            customBaseUrl: preset.baseUrl,
                            selectedModels: {
                              ...settings.selectedModels,
                              custom: '',
                            },
                          });
                        }}
                        className='cursor-pointer px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors'
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                  <input
                    id='custom-base-url'
                    type='url'
                    value={settings.customBaseUrl}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        customBaseUrl: e.target.value,
                      })
                    }
                    placeholder='https://models.inference.ai.azure.com'
                    className='w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
                  />
                </div>
              )}

              {/* API Key Input */}
              <div>
                <div className='flex flex-wrap items-center justify-between gap-2 mb-1.5'>
                  <label
                    htmlFor='provider-api-key'
                    className='block text-xs font-semibold text-slate-700 dark:text-slate-300'
                  >
                    2. API Key {providerConfig.shortName}
                  </label>
                  {hasServerKey(activeProvider, serverAiKeys) &&
                    !currentApiKey.trim() && (
                      <span className='inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-300'>
                        <CheckCircle2
                          className='w-3.5 h-3.5'
                          aria-hidden='true'
                        />
                        <span>Aktif dari Server (Environment Variables)</span>
                      </span>
                    )}
                </div>
                <div className='relative'>
                  <input
                    id='provider-api-key'
                    type={showApiKey ? 'text' : 'password'}
                    value={currentApiKey}
                    onChange={(e) => handleApiKeyChange(e.target.value)}
                    placeholder={
                      hasServerKey(activeProvider, serverAiKeys)
                        ? 'Opsional — Kosongkan untuk memakai API Key yang tersimpan di server'
                        : providerConfig.keyPlaceholder
                    }
                    autoComplete='off'
                    className='w-full pl-3.5 pr-11 py-2.5 rounded-xl text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
                  />
                  <button
                    type='button'
                    onClick={() => setShowApiKey((prev) => !prev)}
                    aria-label={
                      showApiKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'
                    }
                    className='cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  >
                    {showApiKey ? (
                      <EyeOff className='w-4 h-4' aria-hidden='true' />
                    ) : (
                      <Eye className='w-4 h-4' aria-hidden='true' />
                    )}
                  </button>
                </div>
                <p className='text-[11px] text-slate-500 dark:text-slate-400 mt-1'>
                  {providerConfig.keyGuide}
                </p>
              </div>

              {/* Model Selection */}
              <div className='space-y-2'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <div className='flex flex-wrap items-center gap-2'>
                    <label
                      htmlFor='provider-model-select'
                      className='block text-xs font-semibold text-slate-700 dark:text-slate-300'
                    >
                      3. Pilih Model AI Cloud yang Tersedia
                    </label>
                    {availableModels.length > 0 && (
                      <span className='inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-100/80 text-teal-900 dark:bg-teal-950/70 dark:text-teal-300'>
                        Live: {availableModels.length} model aktif
                      </span>
                    )}
                  </div>
                  {providerConfig.supportsLiveModelSync && (
                    <button
                      type='button'
                      onClick={handleSyncFreeModels}
                      disabled={isSyncingModels}
                      className='cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 border border-teal-300/70 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900/60 disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
                    >
                      {isSyncingModels ? (
                        <Loader2
                          className='w-3.5 h-3.5 animate-spin'
                          aria-hidden='true'
                        />
                      ) : (
                        <RefreshCw className='w-3.5 h-3.5' aria-hidden='true' />
                      )}
                      <span>
                        {isSyncingModels
                          ? 'Memuat Daftar Model...'
                          : 'Muat Ulang Model Tersedia'}
                      </span>
                    </button>
                  )}
                </div>

                {availableModels.length === 0 ? (
                  <div className='px-3.5 py-3 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 flex items-center gap-2'>
                    {isSyncingModels ? (
                      <>
                        <Loader2
                          className='w-4 h-4 shrink-0 animate-spin text-teal-700 dark:text-teal-400'
                          aria-hidden='true'
                        />
                        <span>
                          Sedang mengambil daftar model yang tersedia langsung
                          dari server{' '}
                          <strong>{providerConfig.shortName}</strong>...
                        </span>
                      </>
                    ) : (
                      <span>
                        {currentModel
                          ? `Menggunakan ID model manual "${currentModel}". Klik "Muat Ulang Model Tersedia" atau masukkan API Key untuk memuat katalog model live.`
                          : `Masukkan API Key ${providerConfig.shortName} (atau klik "Muat Ulang Model Tersedia") agar daftar model yang aktif terisi otomatis dari server.`}
                      </span>
                    )}
                  </div>
                ) : (
                  <select
                    id='provider-model-select'
                    value={
                      availableModels.some((m) => m.id === currentModel)
                        ? currentModel
                        : currentModel
                          ? '__custom__'
                          : (availableModels[0]?.id ?? '')
                    }
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        handleModelChange(e.target.value);
                      }
                    }}
                    className='w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
                  >
                    {!availableModels.some((m) => m.id === currentModel) &&
                      currentModel && (
                        <option value='__custom__'>
                          {currentModel} (Model Kustom)
                        </option>
                      )}
                    {availableModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        [{model.badge || model.family.toUpperCase()}]{' '}
                        {model.label} ({model.id})
                      </option>
                    ))}
                  </select>
                )}

                {/* Custom Model ID Override */}
                <div className='flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1'>
                  <input
                    type='text'
                    value={customModelManual}
                    onChange={(e) => setCustomModelManual(e.target.value)}
                    placeholder='Atau ketik ID model cloud manual (mis. qwen/qwen3-32b:free)'
                    aria-label='ID model kustom manual'
                    className='flex-1 min-h-9 px-3 py-1.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600'
                  />
                  <button
                    type='button'
                    onClick={handleApplyManualModel}
                    disabled={!customModelManual.trim()}
                    className='cursor-pointer min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors'
                  >
                    Pakai ID
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Proxy & Temperature */}
          <div className='grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1'>
            <label className='cursor-pointer flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'>
              <input
                type='checkbox'
                checked={settings.useLocalProxy}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    useLocalProxy: e.target.checked,
                  })
                }
                className='mt-0.5 rounded text-teal-700 focus:ring-teal-600'
              />
              <div className='text-xs'>
                <span className='font-semibold text-slate-800 dark:text-slate-200 block'>
                  Gunakan Local CORS Proxy
                </span>
                <span className='text-slate-500 dark:text-slate-400'>
                  Mencegah error CORS saat mengakses endpoint AI yang tidak
                  mengizinkan permintaan langsung dari browser. Gunakan hanya
                  jika Anda mengalami masalah CORS.
                </span>
              </div>
            </label>

            <div className='p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'>
              <div className='flex items-center justify-between text-xs mb-1'>
                <label
                  htmlFor='ai-temp-range'
                  className='font-semibold text-slate-800 dark:text-slate-200'
                >
                  Temperatur Kreativitas AI
                </label>
                <span className='font-mono font-semibold text-teal-700 dark:text-teal-400'>
                  {settings.temperature.toFixed(1)}
                </span>
              </div>
              <input
                id='ai-temp-range'
                type='range'
                min='0.1'
                max='0.9'
                step='0.1'
                value={settings.temperature}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    temperature: parseFloat(e.target.value),
                  })
                }
                className='w-full accent-teal-700 dark:accent-teal-400'
              />
              <p className='text-[11px] text-slate-500 dark:text-slate-400'>
                0.3–0.5 ideal untuk PRD teknis yang presisi & konsisten.
              </p>
            </div>
          </div>

          {/* Feedback Banner */}
          {feedback && (
            <div
              role='status'
              className={`p-3.5 rounded-xl text-xs font-medium border ${
                feedback.type === 'success'
                  ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-300 dark:border-teal-800 text-teal-900 dark:text-teal-200'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
              }`}
            >
              {feedback.message}
            </div>
          )}

          {/* LocalStorage Security Note */}
          <div className='flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400'>
            <ShieldCheck
              className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400'
              aria-hidden='true'
            />
            <span>
              API Key disimpan secara lokal di browser Anda (
              <code>localStorage</code>) dan hanya diteruskan langsung ke
              endpoint penyedia AI yang dipilih.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className='flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800'>
          <button
            type='button'
            onClick={() =>
              settings.autoRoute
                ? void runAutoRouteTest(settings)
                : void handleTestConnection()
            }
            disabled={isTesting || !canRunTest}
            className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
          >
            {isTesting ? (
              <Loader2 className='w-4 h-4 shrink-0 animate-spin' aria-hidden='true' />
            ) : (
              <Wifi
                className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400'
                aria-hidden='true'
              />
            )}
            <span>
              {isTesting && settings.autoRoute
                ? 'Menguji & Memilih Model Terbaik...'
                : 'Tes Koneksi Model'}
            </span>
          </button>

          <button
            type='button'
            onClick={onClose}
            className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-5 py-2 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
          >
            <Sparkles className='w-4 h-4 shrink-0' aria-hidden='true' />
            <span>Simpan & Selesai</span>
          </button>
        </div>
      </div>
    </div>
  );
}
