import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FilePenLine,
  History,
  Loader2,
  PencilLine,
  Plus,
  RefreshCw,
  Send,
  Square,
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
      className='hue-2 no-print card bg-hue-tint border-hue-rule p-4 space-y-3'
    >
      <div className='relative flex flex-wrap items-center justify-between gap-x-3 gap-y-1'>
        <h2 className='font-bold flex items-center gap-2.5'>
          <span className='icon-tile'>
            <FilePenLine className='w-4 h-4' aria-hidden='true' />
          </span>
          Revisi AI
        </h2>

        <div className='flex items-center gap-3 text-sm'>
          {/* On-Demand AI Contextual Suggestions Button */}
          {hasDocContent && (
            <button
              type='button'
              onClick={() => void fetchAiSuggestions(isUsingAiSuggestions)}
              disabled={isGenerating || isLoadingSuggestions || !canSuggestWithAi}
              title={
                canSuggestWithAi
                  ? 'Baca isi dokumen lalu susun saran revisi baru'
                  : 'Atur API Key AI terlebih dahulu untuk meminta saran'
              }
              className='link-button'
            >
              {isLoadingSuggestions ? (
                <Loader2
                  className='w-3.5 h-3.5 shrink-0 animate-spin motion-reduce:animate-none'
                  aria-hidden='true'
                />
              ) : (
                <RefreshCw className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              )}
              <span>
                {isLoadingSuggestions
                  ? 'Membaca...'
                  : isUsingAiSuggestions
                    ? 'Ganti saran'
                    : 'Minta saran'}
              </span>
            </button>
          )}

          {/* Version History Undo Dropdown */}
          {history.length > 0 && (
            <button
              type='button'
              onClick={() => setShowHistoryMenu((prev) => !prev)}
              aria-expanded={showHistoryMenu}
              className='link-button'
            >
              <History className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              Riwayat ({history.length})
            </button>
          )}
        </div>

        {showHistoryMenu && history.length > 0 && (
          <div className='absolute right-0 top-full mt-1.5 w-72 max-w-full z-20 rounded-md bg-paper border border-edge py-1.5 shadow-lg'>
            <p className='px-4 py-1 text-sm text-soft'>Pulihkan ke versi</p>
            <div className='max-h-60 overflow-y-auto'>
              {history.map((snap) => (
                <button
                  key={snap.id}
                  type='button'
                  onClick={() => {
                    onRestoreVersion(snap);
                    setShowHistoryMenu(false);
                  }}
                  className='menu-item block'
                >
                  <span className='font-semibold block truncate'>
                    {snap.label}
                  </span>
                  <span className='text-soft'>
                    {new Date(snap.timestamp).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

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
          className='min-h-10 px-3 rounded-md text-sm font-semibold bg-paper border border-edge'
        >
          <option value='append'>Tambah bagian baru</option>
          <option value='correct'>Ubah sebagian</option>
          <option value='rewrite'>Tulis ulang semuanya</option>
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
              ? 'Misalnya: alur pembayaran QRIS'
              : mode === 'correct'
                ? 'Misalnya: perbaiki user stories bab 4'
                : 'Misalnya: ubah fokus ke pengguna B2B'
          }
          className='flex-1 min-w-0 min-h-10 px-3 rounded-md text-base sm:text-sm bg-paper border border-edge placeholder:text-soft'
        />

        {isGenerating ? (
          <button
            type='button'
            onClick={onStopGeneration}
            className='btn bg-danger hover:bg-danger-hover text-white'
          >
            <Square className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
            Hentikan
          </button>
        ) : (
          <button
            type='submit'
            disabled={!customInstruction.trim()}
            className='btn-primary'
          >
            <Send className='w-4 h-4 shrink-0' aria-hidden='true' />
            Revisi
          </button>
        )}
      </form>

      {/* Dynamic Contextual Quick Actions */}
      {displayedActions.length > 0 && (
        <ul
          className='flex gap-2 overflow-x-auto sm:overflow-visible sm:flex-wrap pb-1 sm:pb-0 text-sm'
        >
          {displayedActions.map((act) => {
            const ActionIcon = act.mode === 'append' ? Plus : PencilLine;
            return (
              <li
                key={act.id}
                className={`${act.mode === 'append' ? 'hue-1' : 'hue-3'} shrink-0 w-60 sm:w-auto`}
              >
                <button
                  type='button'
                  disabled={isGenerating || isLoadingSuggestions}
                  title={act.reason || act.prompt}
                  onClick={() => onRunRefine(act.prompt, act.mode, act.label)}
                  className='cursor-pointer w-full h-full flex items-start gap-2 rounded-md border border-hue-rule border-l-[3px] border-l-hue bg-paper px-3 py-2 text-left leading-snug transition-colors hover:border-hue disabled:opacity-60 disabled:cursor-not-allowed'
                >
                  <ActionIcon
                    className='w-4 h-4 shrink-0 mt-0.5 text-hue'
                    aria-hidden='true'
                  />
                  {act.label.replace(/^\+\s*/, '')}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {suggestionsError && (
        <p className='text-sm text-warn-ink'>{suggestionsError}</p>
      )}
    </section>
  );
}
