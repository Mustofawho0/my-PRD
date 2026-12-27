import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AppWindow,
  Check,
  Cpu,
  FilePlus2,
  Globe,
  KeyRound,
  Loader2,
  Monitor,
  RefreshCw,
  Server,
  Smartphone,
  TabletSmartphone,
  X,
  type LucideIcon,
} from 'lucide-react';
import { AI_PROVIDERS } from '../config/aiProviders';
import {
  buildAvailableAiCandidates,
  generateAiCompletionStream,
  hasAnyConfiguredProvider,
  isProviderConfigured,
  type ServerKeyAvailability,
} from '../services/aiClient';
import {
  buildProductIdeaSuggestionPrompts,
  drawUnusedIdeaDomains,
  parseProductIdeaSuggestions,
  WIZARD_PLATFORM_OPTIONS,
  type AiProductIdeaSuggestion,
} from '../services/prdPrompts';
import {
  capitalizeFirstChar,
  formatPrdTitle,
} from '../utils/prdNormalizer';
import type {
  AiModelOption,
  AiProviderId,
  AiSettings,
  PrdDepth,
  PrdLanguage,
  PrdWizardInput,
} from '../types/prd';

const PLATFORM_ICONS: Record<string, LucideIcon> = {
  'Web App': Globe,
  'Mobile iOS/Android': Smartphone,
  'Mobile Responsive (PWA)': TabletSmartphone,
  'Desktop App': Monitor,
  'REST API / Backend': Server,
};

interface AiGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AiSettings;
  onOpenAiSettings: () => void;
  onGenerate: (input: PrdWizardInput) => void;
  serverAiKeys: ServerKeyAvailability;
  cachedModels: Partial<Record<AiProviderId, AiModelOption[]>>;
  onUpdateCachedModels?: (
    providerId: AiProviderId,
    models: AiModelOption[],
  ) => void;
}

export function AiGeneratorModal({
  isOpen,
  onClose,
  settings,
  onOpenAiSettings,
  onGenerate,
  serverAiKeys,
  cachedModels,
  onUpdateCachedModels,
}: AiGeneratorModalProps) {
  const [productName, setProductName] = useState<string>('');
  const [problemAndIdea, setProblemAndIdea] = useState<string>('');
  const [targetUsers, setTargetUsers] = useState<string>('');
  const [platforms, setPlatforms] = useState<string[]>(['Web App']);
  const [keyFeatures, setKeyFeatures] = useState<string>('');
  const [depth, setDepth] = useState<PrdDepth>('standard');
  const [language, setLanguage] = useState<PrdLanguage>('id');
  const [validationError, setValidationError] = useState<string | null>(null);

  const [suggestions, setSuggestions] = useState<AiProductIdeaSuggestion[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] =
    useState<boolean>(false);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);

  // Persists across modal opens & clicks so every refresh draws unused sectors and distinct AI ideas
  const seenIdeaNamesRef = useRef<string[]>([]);
  const domainDeckRef = useRef<string[]>([]);
  const suggestionAbortRef = useRef<AbortController | null>(null);
  const fetchSeqRef = useRef<number>(0);

  // Keep latest AI configuration in refs so opening the modal always uses fresh settings
  const latestAiConfigRef = useRef({
    settings,
    serverAiKeys,
    cachedModels,
    language,
    onUpdateCachedModels,
  });
  latestAiConfigRef.current = {
    settings,
    serverAiKeys,
    cachedModels,
    language,
    onUpdateCachedModels,
  };

  const hasApiKey = hasAnyConfiguredProvider(settings, serverAiKeys);
  const canSuggestWithAi =
    hasApiKey || isProviderConfigured('groq', settings, serverAiKeys);

  const fetchFreshSuggestions = useCallback(async () => {
    const {
      settings: currSettings,
      serverAiKeys: currServerKeys,
      cachedModels: currCachedModels,
      language: currLang,
      onUpdateCachedModels: currOnModelsDiscovered,
    } = latestAiConfigRef.current;

    const canSuggest =
      hasAnyConfiguredProvider(currSettings, currServerKeys) ||
      isProviderConfigured('groq', currSettings, currServerKeys);

    if (!canSuggest) {
      setSuggestions([]);
      setSuggestionsError(null);
      setIsLoadingSuggestions(false);
      return;
    }

    suggestionAbortRef.current?.abort();
    const controller = new AbortController();
    suggestionAbortRef.current = controller;
    const seq = ++fetchSeqRef.current;

    setIsLoadingSuggestions(true);
    setSuggestionsError(null);
    setSuggestions([]);

    try {
      const excludeNames = seenIdeaNamesRef.current;
      const forcedDomains = drawUnusedIdeaDomains(domainDeckRef.current, 5);
      const { systemPrompt, userPrompt } = buildProductIdeaSuggestionPrompts({
        language: currLang,
        excludeNames,
        forcedDomains,
        count: 5,
      });

      const result = await generateAiCompletionStream({
        settings: {
          ...currSettings,
          temperature: Math.max(currSettings.temperature, 0.95),
        },
        serverGeminiReady: currServerKeys,
        cachedModels: currCachedModels,
        onModelsDiscovered: currOnModelsDiscovered,
        taskProfile: 'suggestion',
        systemPrompt,
        userPrompt,
        callbacks: {
          signal: controller.signal,
          onUpdate: () => {
            // Suggestions are parsed once the complete JSON array arrives
          },
        },
      });

      if (controller.signal.aborted || seq !== fetchSeqRef.current) return;

      const parsed = parseProductIdeaSuggestions(
        result.cleanContent,
        excludeNames,
      );

      if (parsed.length === 0) {
        setSuggestionsError(
          'Respons saran ide dari AI belum lengkap. Klik "Ganti saran" untuk mencoba ulang.',
        );
        return;
      }

      const newlySeen = parsed.flatMap((item) => [item.name, item.productName]);
      seenIdeaNamesRef.current = [
        ...seenIdeaNamesRef.current,
        ...newlySeen,
      ].slice(-48);
      setSuggestions(parsed);
    } catch (err) {
      if (controller.signal.aborted || seq !== fetchSeqRef.current) return;
      const message =
        err instanceof Error
          ? err.message
          : 'Gagal mengambil saran ide produk dari AI.';
      setSuggestionsError(message);
    } finally {
      if (!controller.signal.aborted && seq === fetchSeqRef.current) {
        setIsLoadingSuggestions(false);
      }
    }
  }, []);

  // Automatically fetch a fresh, different batch of AI suggestions every time the modal opens
  useEffect(() => {
    if (!isOpen) {
      suggestionAbortRef.current?.abort();
      suggestionAbortRef.current = null;
      return;
    }

    if (canSuggestWithAi) {
      void fetchFreshSuggestions();
    } else {
      setSuggestions([]);
      setSuggestionsError(null);
      setIsLoadingSuggestions(false);
    }

    return () => {
      suggestionAbortRef.current?.abort();
    };
  }, [isOpen, canSuggestWithAi, fetchFreshSuggestions]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeProvider = AI_PROVIDERS[settings.activeProvider];
  const activeModel =
    settings.selectedModels[settings.activeProvider] ||
    cachedModels[settings.activeProvider]?.[0]?.id ||
    'Deteksi otomatis';
  const availableCandidates = buildAvailableAiCandidates(settings, {
    serverGeminiReady: serverAiKeys,
    cachedModels,
  });

  const togglePlatform = (platform: string) => {
    setPlatforms((prev) =>
      prev.includes(platform)
        ? prev.filter((item) => item !== platform)
        : [...prev, platform],
    );
  };

  const applySuggestion = (idea: AiProductIdeaSuggestion) => {
    setProductName(idea.productName);
    setProblemAndIdea(idea.problemAndIdea);
    setTargetUsers(idea.targetUsers);
    setPlatforms(idea.platforms);
    setKeyFeatures(idea.keyFeatures);
    setValidationError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!productName.trim()) {
      setValidationError('Nama Produk wajib diisi.');
      return;
    }
    if (problemAndIdea.trim().length < 15) {
      setValidationError(
        'Jelaskan ide produk dan masalah utama minimal 1 kalimat singkat (15+ karakter).',
      );
      return;
    }
    if (!hasApiKey) {
      setValidationError(
        `API Key untuk ${activeProvider.shortName} belum diatur. Klik "Atur API Key" terlebih dahulu.`,
      );
      return;
    }

    setValidationError(null);
    onGenerate({
      productName: formatPrdTitle(productName),
      problemAndIdea,
      targetUsers,
      platforms,
      keyFeatures,
      depth,
      language,
    });
  };

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-labelledby='ai-wizard-title'
      className='fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/50'
    >
      <div className='w-full max-w-2xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[92dvh] flex flex-col rounded-lg bg-paper border border-rule overflow-hidden'>
        {/* Header */}
        <div className='hue-1 flex items-start sm:items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-hue-rule bg-hue-tint'>
          <div className='min-w-0'>
            <h2
              id='ai-wizard-title'
              className='text-xl font-bold tracking-tight text-ink flex items-center gap-2'
            >
              <span className='icon-tile'>
                <FilePlus2 className='w-4 h-4' aria-hidden='true' />
              </span>
              <span>Buat PRD baru</span>
            </h2>
            <p className='text-sm text-soft mt-0.5'>
              Isi seperlunya. Yang wajib hanya nama dan masalah yang ingin diselesaikan.
            </p>
          </div>
          <button
            type='button'
            onClick={onClose}
            aria-label='Tutup wizard PRD'
            className='cursor-pointer shrink-0 min-w-10 min-h-10 p-2 inline-flex items-center justify-center rounded-md text-soft hover:text-ink hover:bg-hover transition-colors'
          >
            <X className='w-5 h-5' aria-hidden='true' />
          </button>
        </div>

        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className='p-4 sm:p-6 overflow-y-auto space-y-4'
        >
          {/* Active AI Provider Banner */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-md border text-sm ${
              hasApiKey
                ? 'bg-note border-note-rule text-note-ink'
                : 'bg-warn-bg border-warn-rule text-warn-ink'
            }`}
          >
            <div className='flex items-center gap-2'>
              <Cpu className='w-4 h-4 shrink-0' aria-hidden='true' />
              {settings.autoRoute && hasApiKey ? (
                <span>
                  Model AI dipilih otomatis
                  {availableCandidates.length > 0
                    ? ``
                    : ' saat PRD mulai disusun'}
                </span>
              ) : !hasApiKey ? (
                <span>Belum ada AI yang aktif. Atur API Key dulu.</span>
              ) : (
                <span>
                  Memakai {activeProvider.shortName},{' '}
                  <code className='font-mono'>{activeModel}</code>
                </span>
              )}
            </div>
            <button
              type='button'
              onClick={onOpenAiSettings}
              className='cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold bg-paper border border-edge text-ink hover:bg-hover transition-colors'
            >
              <KeyRound className='w-4 h-4 shrink-0' aria-hidden='true' />
              <span>{hasApiKey ? 'Ubah' : 'Atur API Key'}</span>
            </button>
          </div>

          {/* Dynamic AI Product Idea Suggestions */}
          <div>
            <div className='flex items-center justify-between gap-2 mb-1.5'>
              <span className='inline-flex items-center gap-1.5 text-sm font-semibold text-soft'>
                <span>Belum ada ide? Pilih salah satu</span>
              </span>
              {canSuggestWithAi && (
                <button
                  type='button'
                  onClick={() => void fetchFreshSuggestions()}
                  disabled={isLoadingSuggestions}
                  className='cursor-pointer inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold text-ink hover:bg-hover disabled:opacity-50 transition-colors'
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isLoadingSuggestions ? 'animate-spin motion-reduce:animate-none' : ''}`}
                    aria-hidden='true'
                  />
                  <span>Ganti saran</span>
                </button>
              )}
            </div>

            {!canSuggestWithAi ? (
              <p className='text-xs text-soft'>
                Saran ide muncul di sini setelah AI aktif.
              </p>
            ) : isLoadingSuggestions ? (
              <div
                aria-live='polite'
                className='flex flex-wrap items-center gap-1.5'
              >
                <span className='inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-sm text-soft bg-well'>
                  <Loader2
                    className='w-3 h-3 animate-spin motion-reduce:animate-none text-soft'
                    aria-hidden='true'
                  />
                  <span>Menyiapkan 5 saran ide dari AI...</span>
                </span>
                <span className='h-6 w-28 rounded-md bg-well animate-pulse' />
                <span className='h-6 w-24 rounded-md bg-well animate-pulse' />
                <span className='h-6 w-32 rounded-md bg-well animate-pulse' />
                <span className='h-6 w-24 rounded-md bg-well animate-pulse' />
              </div>
            ) : suggestionsError ? (
              <div className='flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-warn-bg border border-warn-rule text-xs text-warn-ink'>
                <span className='line-clamp-2'>{suggestionsError}</span>
                <button
                  type='button'
                  onClick={() => void fetchFreshSuggestions()}
                  className='cursor-pointer shrink-0 font-semibold underline hover:no-underline'
                >
                  Coba Lagi
                </button>
              </div>
            ) : (
              <div className='flex flex-wrap gap-1.5'>
                {suggestions.map((idea) => (
                  <button
                    key={`${idea.name}-${idea.productName}`}
                    type='button'
                    onClick={() => applySuggestion(idea)}
                    title={idea.productName}
                    className='cursor-pointer px-3 py-1 rounded-md text-sm font-medium bg-well text-ink hover:bg-hover hover:text-note-ink transition-colors'
                  >
                    {idea.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Product Name */}
          <div>
            <label
              htmlFor='wizard-product-name'
              className='block text-sm font-semibold text-ink mb-1'
            >
              Nama produk <span className='text-danger-ink'>*</span>
            </label>
            <input
              id='wizard-product-name'
              type='text'
              required
              value={productName}
              onChange={(e) => setProductName(capitalizeFirstChar(e.target.value))}
              placeholder='Contoh: KlinikKu, antrean klinik rawat jalan'
              className='w-full px-3.5 py-2.5 rounded-md text-sm bg-paper border border-edge text-ink'
            />
          </div>

          {/* Problem & Idea */}
          <div>
            <label
              htmlFor='wizard-problem-idea'
              className='block text-sm font-semibold text-ink mb-1'
            >
              Masalah dan ide solusinya{' '}
              <span className='text-danger-ink'>*</span>
            </label>
            <textarea
              id='wizard-problem-idea'
              rows={3}
              required
              value={problemAndIdea}
              onChange={(e) => setProblemAndIdea(e.target.value)}
              placeholder='Siapa yang kesulitan, apa masalahnya, dan bagaimana produk ini membantu'
              className='w-full px-3.5 py-2.5 rounded-md text-sm bg-paper border border-edge text-ink'
            />
          </div>

          {/* Target Users & Key Features */}
          <div className='grid grid-cols-1 sm:grid-cols-2 gap-3.5'>
            <div>
              <label
                htmlFor='wizard-target-users'
                className='block text-sm font-semibold text-ink mb-1'
              >
                Pengguna
              </label>
              <input
                id='wizard-target-users'
                type='text'
                value={targetUsers}
                onChange={(e) => setTargetUsers(e.target.value)}
                placeholder='Contoh: pemilik UMKM'
                className='w-full px-3.5 py-2 rounded-md text-sm bg-paper border border-edge text-ink'
              />
            </div>

            <div>
              <label
                htmlFor='wizard-language'
                className='block text-sm font-semibold text-ink mb-1'
              >
                Bahasa dokumen
              </label>
              <select
                id='wizard-language'
                value={language}
                onChange={(e) => setLanguage(e.target.value as PrdLanguage)}
                className='w-full px-3.5 py-2 rounded-md text-sm bg-paper border border-edge text-ink'
              >
                <option value='id'>Bahasa Indonesia</option>
                <option value='en'>English</option>
              </select>
            </div>
          </div>

          {/* Platforms */}
          <div>
            <span className='block text-sm font-semibold text-ink mb-1.5'>
              Platform
            </span>
            <div className='flex flex-wrap gap-2'>
              {WIZARD_PLATFORM_OPTIONS.map((plat) => {
                const active = platforms.includes(plat);
                const PlatformIcon = PLATFORM_ICONS[plat] ?? AppWindow;
                return (
                  <button
                    key={plat}
                    type='button'
                    onClick={() => togglePlatform(plat)}
                    aria-pressed={active}
                    className={`cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm font-medium border transition-colors ${
                      active
                        ? 'bg-action text-on-action border-ink'
                        : 'bg-paper text-ink border-edge hover:bg-hover'
                    }`}
                  >
                    <PlatformIcon className='w-4 h-4 shrink-0' aria-hidden='true' />
                    {plat}
                    {active && (
                      <Check className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Key Features */}
          <div>
            <label
              htmlFor='wizard-key-features'
              className='block text-sm font-semibold text-ink mb-1'
            >
              Fitur yang diinginkan (opsional)
            </label>
            <textarea
              id='wizard-key-features'
              rows={2}
              value={keyFeatures}
              onChange={(e) => setKeyFeatures(e.target.value)}
              placeholder='Kosongkan kalau ingin AI yang mengusulkan'
              className='w-full px-3.5 py-2 rounded-md text-sm bg-paper border border-edge text-ink'
            />
          </div>

          {/* Specification Depth */}
          <div>
            <label
              htmlFor='wizard-depth'
              className='block text-sm font-semibold text-ink mb-1'
            >
              Kedalaman dokumen
            </label>
            <select
              id='wizard-depth'
              value={depth}
              onChange={(e) => setDepth(e.target.value as PrdDepth)}
              className='w-full px-3.5 py-2 rounded-md text-sm bg-paper border border-edge text-ink'
            >
              <option value='lean'>Ringkas, untuk MVP</option>
              <option value='standard'>
                Standar lengkap (disarankan)
              </option>
              <option value='enterprise'>
                Enterprise, dengan traceability dan release gate
              </option>
            </select>
          </div>

          {validationError && (
            <div
              role='alert'
              className='flex items-start gap-2 p-3 rounded-md text-sm font-medium bg-danger-bg border border-danger-rule text-danger-ink'
            >
              <AlertCircle
                className='w-4 h-4 shrink-0 mt-0.5'
                aria-hidden='true'
              />
              <span>{validationError}</span>
            </div>
          )}

          {/* Footer Submit */}
          <div className='flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5 pt-3 border-t border-rule'>
            <button
              type='button'
              onClick={onClose}
              className='cursor-pointer min-h-10 px-4 py-2 rounded-md text-sm font-semibold text-ink border border-rule sm:border-transparent hover:bg-hover transition-colors'
            >
              Batal
            </button>
            <button
              type='submit'
              className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-5 py-2.5 rounded-md text-sm font-semibold bg-action hover:bg-action-hover text-on-action transition-colors'
            >
              <FilePlus2 className='w-4 h-4 shrink-0' aria-hidden='true' />
              <span>Buat PRD</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
