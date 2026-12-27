import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Settings2,
  ShieldCheck,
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
      className='fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/50'
    >
      <div className='w-full max-w-3xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] flex flex-col rounded-lg bg-paper border border-rule overflow-hidden'>
        {/* Header */}
        <div className='hue-2 flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-hue-rule bg-hue-tint'>
          <div className='min-w-0'>
            <h2
              id='ai-settings-title'
              className='text-xl font-bold tracking-tight text-ink flex items-center gap-2'
            >
              <span className='icon-tile'>
                <Settings2 className='w-4 h-4' aria-hidden='true' />
              </span>
              <span>Pengaturan AI</span>
            </h2>
          </div>
          <button
            type='button'
            onClick={onClose}
            aria-label='Tutup pengaturan AI'
            className='cursor-pointer shrink-0 min-w-10 min-h-10 p-2 inline-flex items-center justify-center rounded-md text-soft hover:text-ink hover:bg-hover transition-colors'
          >
            <X className='w-5 h-5' aria-hidden='true' />
          </button>
        </div>

        {/* Body */}
        <div className='p-4 sm:p-6 overflow-y-auto space-y-5'>
          {/* Auto-Route Toggle Card */}
          <label className='cursor-pointer flex items-start justify-between gap-4 p-4 rounded-md border border-note-rule bg-note'>
            <div className='space-y-1'>
              <span className='text-sm font-bold text-note-ink flex items-center gap-2'>
                <span>
                  Pilih model AI secara otomatis
                </span>
              </span>
              {/* <p className='text-sm text-note-ink'>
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
              className='mt-1 w-4 h-4 rounded shrink-0'
            />
          </label>

          {/* Manual provider configuration (hidden in auto mode) */}
          {!settings.autoRoute && (
            <>
              {/* Provider Tabs */}
              <div>
                <span className='block text-sm font-semibold text-soft mb-2'>
                  1. Provider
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
                        className={`cursor-pointer relative flex flex-col items-start p-3 rounded-md border text-left transition-colors ${
                          isSelected
                            ? 'border-ink bg-note text-note-ink'
                            : 'border-rule bg-well text-ink hover:border-edge'
                        }`}
                      >
                        <div className='w-full flex items-center justify-between gap-1'>
                          <span className='text-sm font-bold truncate'>
                            {prov.shortName}
                          </span>
                          {hasKey && (
                            <CheckCircle2
                              className='w-3.5 h-3.5 shrink-0 text-soft'
                              aria-label='API Key tersimpan'
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Provider Info Card */}
              <div className='p-4 rounded-md bg-well border border-rule space-y-2'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <div>
                    <h3 className='text-sm font-bold text-ink'>
                      {providerConfig.name}
                    </h3>
                    <p className='text-sm text-soft'>
                      {providerConfig.subtitle}
                    </p>
                  </div>
                  <a
                    href={providerConfig.keyUrl}
                    target='_blank'
                    rel='noopener noreferrer'
                    className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-semibold bg-action hover:bg-action-hover text-on-action transition-colors'
                  >
                    <span>Ambil API Key</span>
                    <ExternalLink className='w-3.5 h-3.5' aria-hidden='true' />
                  </a>
                </div>
                <p className='text-sm text-ink bg-note px-3 py-1.5 rounded-md'>
                  {providerConfig.freeTierNote}
                </p>
              </div>

              {/* Custom Base URL if provider === 'custom' */}
              {activeProvider === 'custom' && (
                <div className='space-y-2'>
                  <label
                    htmlFor='custom-base-url'
                    className='block text-sm font-semibold text-ink'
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
                        className='cursor-pointer px-2.5 py-1 rounded-md text-sm font-medium bg-well text-ink hover:bg-hover transition-colors'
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
                    className='w-full px-3.5 py-2.5 rounded-md text-sm bg-paper border border-edge text-ink'
                  />
                </div>
              )}

              {/* API Key Input */}
              <div>
                <div className='flex flex-wrap items-center justify-between gap-2 mb-1.5'>
                  <label
                    htmlFor='provider-api-key'
                    className='block text-sm font-semibold text-ink'
                  >
                    2. API Key {providerConfig.shortName}
                  </label>
                  {hasServerKey(activeProvider, serverAiKeys) &&
                    !currentApiKey.trim() && (
                      <span className='inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold bg-note text-note-ink'>
                        <CheckCircle2
                          className='w-3.5 h-3.5'
                          aria-hidden='true'
                        />
                        <span>Sudah diatur di server</span>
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
                        ? 'Kosongkan untuk memakai API Key dari server'
                        : providerConfig.keyPlaceholder
                    }
                    autoComplete='off'
                    className='w-full pl-3.5 pr-11 py-2.5 rounded-md text-sm font-mono bg-paper border border-edge text-ink'
                  />
                  <button
                    type='button'
                    onClick={() => setShowApiKey((prev) => !prev)}
                    aria-label={
                      showApiKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'
                    }
                    className='cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-soft hover:text-ink'
                  >
                    {showApiKey ? (
                      <EyeOff className='w-4 h-4' aria-hidden='true' />
                    ) : (
                      <Eye className='w-4 h-4' aria-hidden='true' />
                    )}
                  </button>
                </div>
                <p className='text-xs text-soft mt-1'>
                  {providerConfig.keyGuide}
                </p>
              </div>

              {/* Model Selection */}
              <div className='space-y-2'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <div className='flex flex-wrap items-center gap-2'>
                    <label
                      htmlFor='provider-model-select'
                      className='block text-sm font-semibold text-ink'
                    >
                      3. Model
                    </label>
                    {availableModels.length > 0 && (
                      <span className='inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-note text-note-ink'>
                        {availableModels.length} model tersedia
                      </span>
                    )}
                  </div>
                  {providerConfig.supportsLiveModelSync && (
                    <button
                      type='button'
                      onClick={handleSyncFreeModels}
                      disabled={isSyncingModels}
                      className='cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-sm font-semibold text-ink bg-note border border-note-rule hover:bg-hover disabled:opacity-60 transition-colors'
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
                          : 'Muat ulang model'}
                      </span>
                    </button>
                  )}
                </div>

                {availableModels.length === 0 ? (
                  <div className='px-3.5 py-3 rounded-md text-sm bg-well border border-rule text-soft flex items-center gap-2'>
                    {isSyncingModels ? (
                      <>
                        <Loader2
                          className='w-4 h-4 shrink-0 animate-spin text-soft'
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
                          ? `Menggunakan ID model manual "${currentModel}". Klik "Muat ulang model" atau masukkan API Key untuk memuat katalog model live.`
                          : `Masukkan API Key ${providerConfig.shortName} (atau klik "Muat ulang model") agar daftar model yang aktif terisi otomatis dari server.`}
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
                    className='w-full px-3.5 py-2.5 rounded-md text-sm bg-paper border border-edge text-ink'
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
                    className='flex-1 min-h-9 px-3 py-1.5 rounded-md text-sm font-mono bg-well border border-rule text-ink'
                  />
                  <button
                    type='button'
                    onClick={handleApplyManualModel}
                    disabled={!customModelManual.trim()}
                    className='cursor-pointer min-h-9 px-3 py-1.5 rounded-md text-sm font-semibold bg-rule text-ink hover:bg-hover disabled:opacity-50 transition-colors'
                  >
                    Pakai ID
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Proxy & Temperature */}
          <div className='grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1'>
            <label className='cursor-pointer flex items-start gap-2.5 p-3 rounded-md border border-rule bg-well'>
              <input
                type='checkbox'
                checked={settings.useLocalProxy}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    useLocalProxy: e.target.checked,
                  })
                }
                className='mt-0.5 rounded'
              />
              <div className='text-sm'>
                <span className='font-semibold text-ink block'>
                  Gunakan proxy CORS lokal
                </span>
                <span className='text-soft'>
                  Mencegah error CORS saat mengakses endpoint AI yang tidak
                  mengizinkan permintaan langsung dari browser. Gunakan hanya
                  jika Anda mengalami masalah CORS.
                </span>
              </div>
            </label>

            <div className='p-3 rounded-md border border-rule bg-well'>
              <div className='flex items-center justify-between text-sm mb-1'>
                <label
                  htmlFor='ai-temp-range'
                  className='font-semibold text-ink'
                >
                  Temperatur
                </label>
                <span className='font-mono font-semibold text-soft'>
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
                className='w-full accent-pen'
              />
              <p className='text-xs text-soft'>
                0.3–0.5 ideal untuk PRD teknis yang presisi & konsisten.
              </p>
            </div>
          </div>

          {/* Feedback Banner */}
          {feedback && (
            <div
              role='status'
              className={`p-3.5 rounded-md text-sm font-medium border ${
                feedback.type === 'success'
                  ? 'bg-note border-note-rule text-note-ink'
                  : 'bg-danger-bg border-danger-rule text-danger-ink'
              }`}
            >
              {feedback.message}
            </div>
          )}

          {/* LocalStorage Security Note */}
          <div className='flex items-center gap-2 text-xs text-soft'>
            <ShieldCheck
              className='w-4 h-4 shrink-0 text-soft'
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
        <div className='flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 px-4 sm:px-6 py-3.5 sm:py-4 bg-well border-t border-rule'>
          <button
            type='button'
            onClick={() =>
              settings.autoRoute
                ? void runAutoRouteTest(settings)
                : void handleTestConnection()
            }
            disabled={isTesting || !canRunTest}
            className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2 rounded-md text-sm font-semibold border border-edge bg-paper text-ink hover:bg-hover disabled:opacity-50 transition-colors'
          >
            {isTesting ? (
              <Loader2 className='w-4 h-4 shrink-0 animate-spin' aria-hidden='true' />
            ) : (
              <Wifi
                className='w-4 h-4 shrink-0 text-soft'
                aria-hidden='true'
              />
            )}
            <span>
              {isTesting && settings.autoRoute
                ? 'Menguji & Memilih Model Terbaik...'
                : 'Tes koneksi'}
            </span>
          </button>

          <button
            type='button'
            onClick={onClose}
            className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-5 py-2 rounded-md text-sm font-semibold bg-action hover:bg-action-hover text-on-action transition-colors'
          >
            <Check className='w-4 h-4 shrink-0' aria-hidden='true' />
            <span>Selesai</span>
          </button>
        </div>
      </div>
    </div>
  );
}
