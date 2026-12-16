import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  KeyRound,
  Loader2,
  RefreshCw,
  Sparkles,
  Wand2,
  X,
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
          'Respons saran ide dari AI belum lengkap. Klik "Saran Lain" untuk mencoba ulang.',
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
        `API Key untuk ${activeProvider.shortName} belum diatur. Klik "Atur API Key Gratis" terlebih dahulu.`,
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
      className='fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/60 backdrop-blur-xs'
    >
      <div className='w-full max-w-2xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[92dvh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden'>
        {/* Header */}
        <div className='flex items-start sm:items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800'>
          <div className='min-w-0'>
            <h2
              id='ai-wizard-title'
              className='text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2'
            >
              <Wand2
                className='w-5 h-5 shrink-0 text-teal-700 dark:text-teal-400'
                aria-hidden='true'
              />
              <span>Buat Dokumen PRD Baru dengan Cloud AI</span>
            </h2>
            <p className='text-xs text-slate-600 dark:text-slate-400 mt-0.5'>
              Masukkan ide singkat produk, AI akan menyusun dokumen PRD lengkap
              secara real-time.
            </p>
          </div>
          <button
            type='button'
            onClick={onClose}
            aria-label='Tutup wizard PRD'
            className='cursor-pointer shrink-0 min-w-10 min-h-10 p-2 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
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
            className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border text-xs ${
              hasApiKey
                ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-900 text-teal-950 dark:text-teal-200'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200'
            }`}
          >
            <div className='flex items-center gap-2'>
              <Sparkles
                className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400'
                aria-hidden='true'
              />
              {settings.autoRoute && hasApiKey ? (
                <span>
                  <strong>Mode AI Otomatis Aktif</strong>
                  {availableCandidates.length > 0
                    ? ``
                    : ' — Model yang tersedia akan dideteksi otomatis dari server saat dijalankan'}
                </span>
              ) : (
                <span>
                  Model manual: <strong>{activeProvider.shortName}</strong> —{' '}
                  <code className='font-mono'>{activeModel}</code>
                </span>
              )}
            </div>
            <button
              type='button'
              onClick={onOpenAiSettings}
              className='cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors'
            >
              <KeyRound className='w-3.5 h-3.5' aria-hidden='true' />
              <span>{hasApiKey ? 'Pengaturan AI' : 'Atur API Key Gratis'}</span>
            </button>
          </div>

          {/* Dynamic AI Product Idea Suggestions */}
          <div>
            <div className='flex items-center justify-between gap-2 mb-1.5'>
              <span className='inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400'>
                <Sparkles
                  className='w-3.5 h-3.5 text-teal-700 dark:text-teal-400'
                  aria-hidden='true'
                />
                <span>Isi Cepat dari Saran Ide Produk (AI):</span>
              </span>
              {canSuggestWithAi && (
                <button
                  type='button'
                  onClick={() => void fetchFreshSuggestions()}
                  disabled={isLoadingSuggestions}
                  className='cursor-pointer inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 disabled:opacity-50 transition-colors'
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isLoadingSuggestions ? 'animate-spin motion-reduce:animate-none' : ''}`}
                    aria-hidden='true'
                  />
                  <span>Saran Lain</span>
                </button>
              )}
            </div>

            {!canSuggestWithAi ? (
              <p className='text-[11px] text-slate-500 dark:text-slate-400'>
                Aktifkan AI (kode akses server atau API Key) untuk memuat saran
                ide produk dinamis dari AI.
              </p>
            ) : isLoadingSuggestions ? (
              <div
                aria-live='polite'
                className='flex flex-wrap items-center gap-1.5'
              >
                <span className='inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80'>
                  <Loader2
                    className='w-3 h-3 animate-spin motion-reduce:animate-none text-teal-700 dark:text-teal-400'
                    aria-hidden='true'
                  />
                  <span>Menyiapkan 5 saran ide dari AI...</span>
                </span>
                <span className='h-6 w-28 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse' />
                <span className='h-6 w-24 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse' />
                <span className='h-6 w-32 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse' />
                <span className='h-6 w-24 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse' />
              </div>
            ) : suggestionsError ? (
              <div className='flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200'>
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
                    className='cursor-pointer px-3 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 hover:text-teal-900 dark:hover:text-teal-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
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
              className='block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1'
            >
              Nama Produk / Aplikasi <span className='text-red-600'>*</span>
            </label>
            <input
              id='wizard-product-name'
              type='text'
              required
              value={productName}
              onChange={(e) => setProductName(capitalizeFirstChar(e.target.value))}
              placeholder='Contoh: KlinikKu — Sistem Antrean & Rekam Medis Klinik Rawat Jalan'
              className='w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
            />
          </div>

          {/* Problem & Idea */}
          <div>
            <label
              htmlFor='wizard-problem-idea'
              className='block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1'
            >
              Deskripsi Ide & Masalah Utama yang Diselesaikan{' '}
              <span className='text-red-600'>*</span>
            </label>
            <textarea
              id='wizard-problem-idea'
              rows={3}
              required
              value={problemAndIdea}
              onChange={(e) => setProblemAndIdea(e.target.value)}
              placeholder='Jelaskan masalah utama pengguna saat ini, bagaimana aplikasi ini menyelesaikannya, dan nilai pembeda utamanya...'
              className='w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
            />
          </div>

          {/* Target Users & Key Features */}
          <div className='grid grid-cols-1 sm:grid-cols-2 gap-3.5'>
            <div>
              <label
                htmlFor='wizard-target-users'
                className='block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1'
              >
                Target Pengguna (Persona)
              </label>
              <input
                id='wizard-target-users'
                type='text'
                value={targetUsers}
                onChange={(e) => setTargetUsers(e.target.value)}
                placeholder='Contoh: Mahasiswa, Dokter, Pemilik UMKM, dll.'
                className='w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
              />
            </div>

            <div>
              <label
                htmlFor='wizard-language'
                className='block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1'
              >
                Bahasa Dokumen PRD
              </label>
              <select
                id='wizard-language'
                value={language}
                onChange={(e) => setLanguage(e.target.value as PrdLanguage)}
                className='w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
              >
                <option value='id'>Bahasa Indonesia</option>
                <option value='en'>English (International PRD)</option>
              </select>
            </div>
          </div>

          {/* Platforms */}
          <div>
            <span className='block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5'>
              Platform Target
            </span>
            <div className='flex flex-wrap gap-2'>
              {WIZARD_PLATFORM_OPTIONS.map((plat) => {
                const active = platforms.includes(plat);
                return (
                  <button
                    key={plat}
                    type='button'
                    onClick={() => togglePlatform(plat)}
                    aria-pressed={active}
                    className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                        : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {plat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Key Features */}
          <div>
            <label
              htmlFor='wizard-key-features'
              className='block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1'
            >
              Fitur Utama yang Diinginkan (Opsional)
            </label>
            <textarea
              id='wizard-key-features'
              rows={2}
              value={keyFeatures}
              onChange={(e) => setKeyFeatures(e.target.value)}
              placeholder='Kosongkan jika ingin AI merekomendasikan fitur MVP secara otomatis, atau tulis daftar fitur...'
              className='w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
            />
          </div>

          {/* Specification Depth */}
          <div>
            <label
              htmlFor='wizard-depth'
              className='block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1'
            >
              Kedalaman Spesifikasi PRD
            </label>
            <select
              id='wizard-depth'
              value={depth}
              onChange={(e) => setDepth(e.target.value as PrdDepth)}
              className='w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
            >
              <option value='lean'>Brief / MVP Ringkas (Cepat)</option>
              <option value='standard'>
                Standard Lengkap (Recommended)
              </option>
              <option value='enterprise'>
                Controlled / Enterprise + Traceability & Release Gate
              </option>
            </select>
          </div>

          {validationError && (
            <div
              role='alert'
              className='flex items-start gap-2 p-3 rounded-xl text-xs font-medium bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
            >
              <AlertCircle
                className='w-4 h-4 shrink-0 mt-0.5'
                aria-hidden='true'
              />
              <span>{validationError}</span>
            </div>
          )}

          {/* Footer Submit */}
          <div className='flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800'>
            <button
              type='button'
              onClick={onClose}
              className='cursor-pointer min-h-10 px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 sm:border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors'
            >
              Batal
            </button>
            <button
              type='submit'
              className='cursor-pointer inline-flex items-center justify-center gap-2 min-h-10 px-5 py-2.5 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
            >
              <Sparkles className='w-4 h-4 shrink-0' aria-hidden='true' />
              <span>Susun PRD Sekarang</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
