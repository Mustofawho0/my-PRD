import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import {
  generateAiCompletionStream,
  isProviderConfigured,
  type ServerKeyAvailability,
} from '../services/aiClient';
import {
  buildCopilotSuggestionPrompts,
  buildLocalContextualRefineActions,
  parseCopilotRefineSuggestions,
  type RefineMode,
  type RefineQuickAction,
} from '../services/prdPrompts';
import type {
  AiModelOption,
  AiProviderId,
  AiSettings,
  PrdVersionSnapshot,
} from '../types/prd';

interface AiRefineBarProps {
  documentId: string;
  documentTitle: string;
  documentSummary?: string;
  documentContent: string;
  isGenerating: boolean;
  hasActiveApiKey: boolean;
  aiSettings: AiSettings;
  serverAiKeys: ServerKeyAvailability;
  cachedModels: Partial<Record<AiProviderId, AiModelOption[]>>;
  onUpdateCachedModels?: (
    providerId: AiProviderId,
    models: AiModelOption[],
  ) => void;
  autoSuggestNonce?: number;
  resetEpoch?: number;
  onStopGeneration: () => void;
  onRunRefine: (
    instruction: string,
    mode: RefineMode,
    actionLabel: string,
  ) => void;
  history: PrdVersionSnapshot[];
  onRestoreVersion: (snapshot: PrdVersionSnapshot) => void;
}

export function AiRefineBar({
  documentId,
  documentTitle,
  documentSummary,
  documentContent,
  isGenerating,
  hasActiveApiKey,
  aiSettings,
  serverAiKeys,
  cachedModels,
  onUpdateCachedModels,
  autoSuggestNonce = 0,
  resetEpoch = 0,
  onStopGeneration,
  onRunRefine,
  history,
  onRestoreVersion,
}: AiRefineBarProps) {
  const [customInstruction, setCustomInstruction] = useState<string>('');
  const [mode, setMode] = useState<RefineMode>('append');
  const [showHistoryMenu, setShowHistoryMenu] = useState<boolean>(false);

  const [aiSuggestionsByDoc, setAiSuggestionsByDoc] = useState<
    Record<string, RefineQuickAction[]>
  >({});
  const [isLoadingSuggestions, setIsLoadingSuggestions] =
    useState<boolean>(false);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const fetchSeqRef = useRef<number>(0);
  const seenLabelsByDocRef = useRef<Record<string, string[]>>({});
  const lastHandledAutoNonceRef = useRef<number>(autoSuggestNonce);

  const latestRef = useRef({
    documentId,
    documentTitle,
    documentSummary,
    documentContent,
    hasActiveApiKey,
    aiSettings,
    serverAiKeys,
    cachedModels,
    onUpdateCachedModels,
  });
  latestRef.current = {
    documentId,
    documentTitle,
    documentSummary,
    documentContent,
    hasActiveApiKey,
    aiSettings,
    serverAiKeys,
    cachedModels,
    onUpdateCachedModels,
  };

  const localActions = useMemo(
    () =>
      buildLocalContextualRefineActions({
        title: documentTitle,
        content: documentContent,
        summary: documentSummary,
      }),
    [documentTitle, documentContent, documentSummary],
  );

  const aiActionsForCurrentDoc = aiSuggestionsByDoc[documentId] ?? [];
  const isUsingAiSuggestions = aiActionsForCurrentDoc.length > 0;
  const displayedActions = isUsingAiSuggestions
    ? aiActionsForCurrentDoc
    : localActions;
  const hasDocContent = documentContent.trim().length >= 40;
  const canSuggestWithAi =
    hasActiveApiKey || isProviderConfigured('groq', aiSettings, serverAiKeys);

  // Clear cached AI suggestions when workspace resets (e.g., APP_ACCESS_CODE revoked)
  useEffect(() => {
    if (resetEpoch === 0) return;
    abortRef.current?.abort();
    abortRef.current = null;
    fetchSeqRef.current += 1;
    seenLabelsByDocRef.current = {};
    setAiSuggestionsByDoc({});
    setIsLoadingSuggestions(false);
    setSuggestionsError(null);
  }, [resetEpoch]);

  // Cancel any in-flight suggestion request when switching documents or starting PRD generation
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    fetchSeqRef.current += 1;
    setIsLoadingSuggestions(false);
    setSuggestionsError(null);
  }, [documentId]);

  useEffect(() => {
    if (!isGenerating) return;
    abortRef.current?.abort();
    abortRef.current = null;
    fetchSeqRef.current += 1;
    setIsLoadingSuggestions(false);
  }, [isGenerating]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const fetchAiSuggestions = useCallback(async (isRefreshClick: boolean) => {
    const {
      documentId: targetDocId,
      documentTitle: title,
      documentSummary: summary,
      documentContent: content,
      hasActiveApiKey: canUseAi,
      aiSettings: currSettings,
      serverAiKeys: currServerKeys,
      cachedModels: currCachedModels,
      onUpdateCachedModels: currOnModelsDiscovered,
    } = latestRef.current;

    const canSuggest =
      canUseAi || isProviderConfigured('groq', currSettings, currServerKeys);

    if (!canSuggest || content.trim().length < 40) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++fetchSeqRef.current;

    setIsLoadingSuggestions(true);
    setSuggestionsError(null);

    try {
      const excludeLabels = isRefreshClick
        ? (seenLabelsByDocRef.current[targetDocId] ?? [])
        : [];
      const { systemPrompt, userPrompt } = buildCopilotSuggestionPrompts({
        title,
        content,
        summary,
        excludeLabels,
        count: 5,
      });

      const result = await generateAiCompletionStream({
        settings: {
          ...currSettings,
          temperature: isRefreshClick
            ? Math.max(currSettings.temperature, 0.7)
            : Math.min(Math.max(currSettings.temperature, 0.4), 0.7),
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
            // Parsed once the full JSON array finishes streaming
          },
        },
      });

      if (controller.signal.aborted || seq !== fetchSeqRef.current) return;

      const parsed = parseCopilotRefineSuggestions(
        result.cleanContent,
        excludeLabels,
      );
      if (parsed.length === 0) {
        setSuggestionsError(
          'Saran AI belum dapat dibaca; menampilkan rekomendasi kontekstual dari isi dokumen.',
        );
        return;
      }

      const prevSeen = seenLabelsByDocRef.current[targetDocId] ?? [];
      seenLabelsByDocRef.current[targetDocId] = [
        ...prevSeen,
        ...parsed.map((item) => item.label),
      ].slice(-20);

      setAiSuggestionsByDoc((prev) => ({
        ...prev,
        [targetDocId]: parsed,
      }));
    } catch (err) {
      if (controller.signal.aborted || seq !== fetchSeqRef.current) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal menyusun saran AI untuk dokumen ini.';
      setSuggestionsError(msg);
    } finally {
      if (!controller.signal.aborted && seq === fetchSeqRef.current) {
        setIsLoadingSuggestions(false);
      }
    }
  }, []);

  // Automatically fetch AI suggestions ONCE right after a brand-new PRD finishes generating
  useEffect(() => {
    if (
      autoSuggestNonce === 0 ||
      autoSuggestNonce === lastHandledAutoNonceRef.current
    ) {
      return;
    }
    if (isGenerating || !canSuggestWithAi || !hasDocContent) return;
    lastHandledAutoNonceRef.current = autoSuggestNonce;
    void fetchAiSuggestions(false);
  }, [
    autoSuggestNonce,
    isGenerating,
    canSuggestWithAi,
    hasDocContent,
    fetchAiSuggestions,
  ]);

  const handleSubmitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customInstruction.trim();
    if (!trimmed || isGenerating) return;
    onRunRefine(
      trimmed,
      mode,
      mode === 'append'
        ? 'Tambah Bagian AI'
        : mode === 'correct'
          ? 'Revisi Sebagian AI'
          : 'Revisi Penuh AI',
    );
    setCustomInstruction('');
  };

  return (
    <section
      aria-label='Asisten Revisi PRD AI'
      className='no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 space-y-3'
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex flex-wrap items-center gap-2 min-w-0'>
          <Sparkles
            className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400'
            aria-hidden='true'
          />
          <h3 className='text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 leading-snug'>
            Asisten Co-Pilot PRD (Tambah Bagian / Pertajam Spesifikasi)
          </h3>
          {hasDocContent && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                isUsingAiSuggestions
                  ? 'bg-teal-100 text-teal-900 dark:bg-teal-950/80 dark:text-teal-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {isUsingAiSuggestions ? 'Saran AI Dinamis' : 'Kontekstual Dokumen'}
            </span>
          )}
        </div>

        <div className='flex items-center gap-1.5'>
          {/* On-Demand AI Contextual Suggestions Button */}
          {hasDocContent && (
            <button
              type='button'
              onClick={() => void fetchAiSuggestions(isUsingAiSuggestions)}
              disabled={isGenerating || isLoadingSuggestions || !canSuggestWithAi}
              title={
                !canSuggestWithAi
                  ? 'Aktifkan API Key AI terlebih dahulu untuk membuat saran AI khusus dokumen ini'
                  : isUsingAiSuggestions
                    ? 'Buat ulang saran Co-Pilot baru berdasarkan isi dokumen terkini'
                    : 'Analisis isi dokumen dengan AI untuk menyusun saran penambahan & penajaman spesifik'
              }
              className='cursor-pointer inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1.5 sm:py-1 rounded-lg text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 border border-teal-200/80 dark:border-teal-800/80 hover:bg-teal-100 dark:hover:bg-teal-900/50 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
            >
              {isLoadingSuggestions ? (
                <Loader2
                  className='w-3.5 h-3.5 shrink-0 animate-spin motion-reduce:animate-none'
                  aria-hidden='true'
                />
              ) : isUsingAiSuggestions ? (
                <RefreshCw className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              ) : (
                <Wand2 className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              )}
              <span>
                {isLoadingSuggestions
                  ? 'Menganalisis...'
                  : isUsingAiSuggestions
                    ? 'Segarkan Saran AI'
                    : 'Saran AI'}
              </span>
            </button>
          )}

          {/* Version History Undo Dropdown */}
          {history.length > 0 && (
            <div className='relative'>
              <button
                type='button'
                onClick={() => setShowHistoryMenu((prev) => !prev)}
                aria-expanded={showHistoryMenu}
                className='cursor-pointer inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1.5 sm:py-1 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
              >
                <History className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                <span>Riwayat Versi ({history.length})</span>
              </button>

              {showHistoryMenu && (
                <div className='absolute right-0 mt-1.5 w-72 max-w-[calc(100vw-2rem)] z-30 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2 shadow-lg space-y-1'>
                  <p className='px-2 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400'>
                    Pulihkan Versi Sebelumnya:
                  </p>
                  <div className='max-h-52 overflow-y-auto space-y-1'>
                    {history.map((snap) => (
                      <button
                        key={snap.id}
                        type='button'
                        onClick={() => {
                          onRestoreVersion(snap);
                          setShowHistoryMenu(false);
                        }}
                        className='cursor-pointer w-full flex items-center justify-between gap-2 px-2.5 py-2 sm:py-1.5 rounded-lg text-left text-xs hover:bg-teal-50 dark:hover:bg-teal-950/50 text-slate-800 dark:text-slate-200 transition-colors'
                      >
                        <div className='truncate'>
                          <span className='font-medium block truncate'>
                            {snap.label}
                          </span>
                          <span className='text-[10px] text-slate-500 dark:text-slate-400'>
                            {new Date(snap.timestamp).toLocaleTimeString(
                              'id-ID',
                              {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              },
                            )}
                          </span>
                        </div>
                        <RotateCcw
                          className='w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-400'
                          aria-hidden='true'
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dynamic Contextual Quick Action Chips */}
      {displayedActions.length > 0 && (
        <div className='flex flex-wrap gap-1.5'>
          {displayedActions.map((act) => (
            <button
              key={act.id}
              type='button'
              disabled={isGenerating || isLoadingSuggestions}
              title={act.reason || act.prompt}
              onClick={() => onRunRefine(act.prompt, act.mode, act.label)}
              className={`cursor-pointer px-3 py-2 sm:py-1.5 rounded-lg text-xs font-medium text-left border disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                act.mode === 'correct'
                  ? 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200 border-amber-200/80 dark:border-amber-800/70 hover:bg-amber-100/70 dark:hover:bg-amber-900/40'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200 border-slate-200/80 dark:border-slate-700/80 hover:bg-teal-50 dark:hover:bg-teal-950/50 hover:border-teal-300 dark:hover:border-teal-700'
              }`}
            >
              {act.label}
            </button>
          ))}
        </div>
      )}

      {suggestionsError && (
        <p className='text-[11px] text-amber-700 dark:text-amber-300'>
          {suggestionsError}
        </p>
      )}

      {/* Custom Instruction Form */}
      <form
        onSubmit={handleSubmitCustom}
        className='flex flex-col sm:flex-row gap-2'
      >
        <label htmlFor='ai-refine-mode' className='sr-only'>
          Mode Revisi AI
        </label>
        <select
          id='ai-refine-mode'
          value={mode}
          onChange={(e) => setMode(e.target.value as RefineMode)}
          disabled={isGenerating}
          className='min-h-10 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600'
        >
          <option value='append'>Tambah Bagian Baru</option>
          <option value='correct'>Revisi Sebagian PRD</option>
          <option value='rewrite'>Revisi Seluruh PRD</option>
        </select>

        <label htmlFor='ai-custom-instruction' className='sr-only'>
          Instruksi revisi AI untuk PRD
        </label>
        <input
          id='ai-custom-instruction'
          type='text'
          value={customInstruction}
          onChange={(e) => setCustomInstruction(e.target.value)}
          disabled={isGenerating}
          placeholder={
            mode === 'append'
              ? "Ketik bagian baru yang ingin ditambahkan (mis. 'Tambahkan alur pembayaran QRIS & webhook notifikasi')..."
              : mode === 'correct'
                ? "Ketik bagian spesifik yang ingin dikoreksi (mis. 'Perbaiki Bab 4 User Stories' atau 'Ubah target latensi Bab 7 ke < 150 ms')..."
                : 'Ketik instruksi perombakan menyeluruh untuk seluruh dokumen PRD...'
          }
          className='flex-1 min-h-10 px-3.5 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
        />

        {isGenerating ? (
          <button
            type='button'
            onClick={onStopGeneration}
            className='cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-10 px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600'
          >
            <Square className='w-3.5 h-3.5 fill-current' aria-hidden='true' />
            <span>Hentikan</span>
          </button>
        ) : (
          <button
            type='submit'
            disabled={!customInstruction.trim()}
            className='cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-10 px-4 py-2 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
          >
            <Send className='w-3.5 h-3.5' aria-hidden='true' />
            <span>Jalankan AI</span>
          </button>
        )}
      </form>
    </section>
  );
}
