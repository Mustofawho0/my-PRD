import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  Cloud,
  CloudOff,
  Columns2,
  Copy,
  Database,
  Download,
  FileCode2,
  FileJson,
  FilePlus2,
  FileText,
  Files,
  FolderOpen,
  HardDriveDownload,
  KeyRound,
  ListTree,
  Loader2,
  Lock,
  Menu,
  Moon,
  PenSquare,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { AI_PROVIDERS } from './config/aiProviders';
import { AiGeneratorModal } from './components/AiGeneratorModal';
import { AiRefineBar } from './components/AiRefineBar';
import { AiSettingsModal } from './components/AiSettingsModal';
import { AppAccessModal } from './components/AppAccessModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import { PrdMarkdownPreview } from './components/PrdMarkdownPreview';
import {
  buildAvailableAiCandidates,
  generateAiCompletionStream,
  hasAnyConfiguredProvider,
  syncConfiguredProvidersModels,
} from './services/aiClient';
import {
  APP_ACCESS_STORAGE_KEY,
  checkServerAiStatus,
  getAppAccessCode,
  isMissingOrInvalidAppAccessCode,
  saveAppAccessCode,
  shouldResetWorkspaceForAccessState,
} from './services/appAccess';
import {
  AppAccessRejectedError,
  buildWorkspaceSignature,
  checkServerCloudDbStatus,
  deleteCloudDocument,
  fetchCloudDocuments,
  isCloudSyncConfigured,
  pushCloudDocuments,
  reconcileCloudDocuments,
  shouldUseServerProxy,
} from './services/cloudSyncService';
import {
  buildDirectPromptPrdPrompts,
  buildPrdGenerationPrompts,
  buildPrdRefinePrompts,
  type RefineMode,
} from './services/prdPrompts';
import {
  appendVersionSnapshot,
  extractTitleFromMarkdown,
  loadActiveDocId,
  loadAiSettings,
  loadCachedModels,
  loadCloudSyncLedger,
  loadCloudSyncSettings,
  loadDocuments,
  loadThemePreference,
  resetDeviceStorageToDefaults,
  saveActiveDocId,
  saveAiSettings,
  saveCachedModels,
  saveCloudSyncLedger,
  saveCloudSyncSettings,
  saveDocuments,
  saveThemePreference,
} from './services/storageService';
import type {
  AiModelOption,
  AiProviderId,
  AiSettings,
  CloudSyncRuntimeState,
  CloudSyncSettings,
  PrdDocument,
  PrdVersionSnapshot,
  PrdWizardInput,
  ServerAiKeys,
  ServerCloudDbStatus,
} from './types/prd';
import {
  exportPrdAsMarkdown,
  exportPrdAsStandaloneHtml,
  exportWorkspaceBackupJson,
  extractTocHeadings,
  parseWorkspaceBackupJson,
} from './utils/markdownAndExport';
import {
  applyPartialPrdCorrection,
  capitalizeFirstChar,
  ensureDocumentTitleHeading,
  formatPrdTitle,
  isPlaceholderOrEmptyContent,
  normalizePrdMarkdown,
  syncDocumentTitleInMarkdown,
} from './utils/prdNormalizer';

type ViewMode = 'preview' | 'split' | 'editor';
type LoadingMode = 'create' | 'refine';

const INITIAL_LOADING_DURATION_MS = 5000;

const LOADING_STEPS: Array<{ step: 1 | 2 | 3; label: string }> = [
  { step: 1, label: 'Memahami Kebutuhan' },
  { step: 2, label: 'Menyusun Spesifikasi' },
  { step: 3, label: 'Merapikan Dokumen' },
];

const QUICK_EDITOR_SNIPPETS = [
  {
    label: '+ Kebutuhan & Acceptance',
    snippet: `\n### Alur Kerja & Kebutuhan Baru\n- **Kebutuhan (REQ-XX):** [hasil yang diwajibkan untuk pelaku tertentu]\n- **Aturan & Validasi:** [batas izin, pengecualian, dan perilaku saat gagal]\n\n**Kriteria Penerimaan Teramati:**\n- Alur normal: [hasil yang dapat diamati pengguna/sistem]\n- Alur gagal: [respons kesalahan & status data yang aman]\n`,
  },
  {
    label: '+ Open Decisions',
    snippet: `\n| Keputusan Terbuka | Pemilik | Alasan Penting | Rekomendasi |\n| :--- | :--- | :--- | :--- |\n| [Poin belum diputus] | [Nama/Peran] | [Dampak ke scope/rilis] | [Usulan berbasis bukti] |\n`,
  },
  {
    label: '+ Tugas & Dependensi',
    snippet: `\n| ID Tugas | Outcome Terverifikasi | Dependensi (` + '`depends_on`' + `) | Bukti Selesai |\n| :--- | :--- | :--- | :--- |\n| **T-01** | [Perilaku/hasil yang dapat dibuktikan mandiri] | - | [Hasil uji / verifikasi teramati] |\n`,
  },
];

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    loadThemePreference(),
  );
  const [documents, setDocuments] = useState<PrdDocument[]>(() =>
    loadDocuments(),
  );
  const [activeDocId, setActiveDocId] = useState<string>(() => {
    const initialDocs = loadDocuments();
    return loadActiveDocId(initialDocs[0]?.id ?? '');
  });
  const [aiSettings, setAiSettings] = useState<AiSettings>(() =>
    loadAiSettings(),
  );
  const [cachedModels, setCachedModels] = useState<
    Partial<Record<AiProviderId, AiModelOption[]>>
  >(() => loadCachedModels());

  const [viewMode, setViewMode] = useState<ViewMode>('preview');
  const [showOutline, setShowOutline] = useState<boolean>(true);
  const [showMobileOutline, setShowMobileOutline] = useState<boolean>(false);
  const [sidebarOpenMobile, setSidebarOpenMobile] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isCloudModalOpen, setIsCloudModalOpen] = useState<boolean>(false);
  const [isAppAccessModalOpen, setIsAppAccessModalOpen] =
    useState<boolean>(false);
  const [isWizardOpen, setIsWizardOpen] = useState<boolean>(false);
  const [showExportMenu, setShowExportMenu] = useState<boolean>(false);

  const [cloudSettings, setCloudSettings] = useState<CloudSyncSettings>(() =>
    loadCloudSyncSettings(),
  );
  const [serverCloudStatus, setServerCloudStatus] =
    useState<ServerCloudDbStatus>({
      configuredOnServer: false,
      provider: null,
      requiresAccessCode: false,
    });
  const [cloudRuntimeState, setCloudRuntimeState] =
    useState<CloudSyncRuntimeState>('checking');
  const [cloudErrorMsg, setCloudErrorMsg] = useState<string | null>(null);
  const [lastCloudSyncedAt, setLastCloudSyncedAt] = useState<string | null>(
    null,
  );

  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isThinkingStream, setIsThinkingStream] = useState<boolean>(false);
  const [loadingMode, setLoadingMode] = useState<LoadingMode>('create');
  const [loadingPhase, setLoadingPhase] = useState<1 | 2 | 3>(1);
  const [streamStatusLabel, setStreamStatusLabel] = useState<string>('');
  const [serverAiKeys, setServerAiKeys] = useState<ServerAiKeys>({});
  const [appAccessRequired, setAppAccessRequired] = useState<boolean>(false);
  const [appAccessGranted, setAppAccessGranted] = useState<boolean>(true);
  const [serverCheckDone, setServerCheckDone] = useState<boolean>(false);
  const [isInitialBooting, setIsInitialBooting] = useState<boolean>(true);
  const [bootProgress, setBootProgress] = useState<number>(0);
  const [isSyncingModelsBg, setIsSyncingModelsBg] = useState<boolean>(false);
  const [copilotAutoSuggestNonce, setCopilotAutoSuggestNonce] =
    useState<number>(0);
  const [copilotResetEpoch, setCopilotResetEpoch] = useState<number>(0);
  const [quickPrompt, setQuickPrompt] = useState<string>('');
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);
  const [copiedMd, setCopiedMd] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const documentsRef = useRef<PrdDocument[]>(documents);
  const cloudSettingsRef = useRef<CloudSyncSettings>(cloudSettings);
  const serverCloudStatusRef = useRef<ServerCloudDbStatus>(serverCloudStatus);
  const dirtyDocIdsRef = useRef<Set<string>>(new Set());
  const autoSaveTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef<boolean>(false);
  const lastCloudPullEpochRef = useRef<number>(0);
  const workspaceResetEpochRef = useRef<number>(0);

  // Apply dark mode class, colorScheme & immediate backgroundColor on root <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
      root.style.backgroundColor = '#090d16';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
      root.style.backgroundColor = '#f8fafc';
    }
    saveThemePreference(theme);
  }, [theme]);

  // Show initial loading animation for 5 seconds using useState & useEffect
  useEffect(() => {
    const startedAt = Date.now();
    const progressTimer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const pct = Math.min(
        100,
        Math.round((elapsed / INITIAL_LOADING_DURATION_MS) * 100),
      );
      setBootProgress(pct);
    }, 50);

    const finishTimer = window.setTimeout(() => {
      setBootProgress(100);
      setIsInitialBooting(false);
    }, INITIAL_LOADING_DURATION_MS);

    return () => {
      window.clearInterval(progressTimer);
      window.clearTimeout(finishTimer);
    };
  }, []);

  // Persist documents to localStorage (acts as instant local cache & offline fallback)
  useEffect(() => {
    documentsRef.current = documents;
    saveDocuments(documents);
  }, [documents]);

  // Persist Cloud Sync settings
  useEffect(() => {
    cloudSettingsRef.current = cloudSettings;
    saveCloudSyncSettings(cloudSettings);
  }, [cloudSettings]);

  useEffect(() => {
    serverCloudStatusRef.current = serverCloudStatus;
  }, [serverCloudStatus]);

  const isNetworkOfflineError = (err: unknown): boolean => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return true;
    }
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    return (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('network request failed') ||
      msg.includes('load failed')
    );
  };

  const resetWorkspaceToDeviceDefault = () => {
    workspaceResetEpochRef.current += 1;

    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    dirtyDocIdsRef.current.clear();
    lastCloudPullEpochRef.current = 0;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
    setIsThinkingStream(false);
    setLoadingPhase(1);
    setStreamStatusLabel('');
    setIsSyncingModelsBg(false);

    const defaults = resetDeviceStorageToDefaults();

    documentsRef.current = defaults.documents;
    setDocuments(defaults.documents);
    setActiveDocId(defaults.activeDocId);

    setAiSettings(defaults.aiSettings);
    setCachedModels(defaults.cachedModels);
    setServerAiKeys({});

    cloudSettingsRef.current = defaults.cloudSettings;
    setCloudSettings(defaults.cloudSettings);
    setLastCloudSyncedAt(null);
    setCloudErrorMsg(null);
    setCloudRuntimeState('local-only');

    setSearchQuery('');
    setQuickPrompt('');
    setCopilotResetEpoch((prev) => prev + 1);
    setViewMode('preview');
    setIsSettingsOpen(false);
    setIsCloudModalOpen(false);
    setIsWizardOpen(false);
    setShowExportMenu(false);
  };

  const handleAccessRevokedOrRejected = (options?: {
    openModal?: boolean;
    bannerText?: string;
  }) => {
    saveAppAccessCode('');
    setAppAccessRequired(true);
    setAppAccessGranted(false);
    const lockedCloudStatus: ServerCloudDbStatus = {
      configuredOnServer: false,
      provider: null,
      requiresAccessCode: serverCloudStatusRef.current.requiresAccessCode,
      requiresAppAccess: true,
    };
    serverCloudStatusRef.current = lockedCloudStatus;
    setServerCloudStatus(lockedCloudStatus);
    resetWorkspaceToDeviceDefault();
    if (options?.openModal) {
      setIsAppAccessModalOpen(true);
    }
    if (options?.bannerText) {
      setBannerMessage({
        type: 'info',
        text: options.bannerText,
      });
    }
  };

  const runCloudReconcile = async (params?: {
    overrideSettings?: CloudSyncSettings;
    overrideServerStatus?: ServerCloudDbStatus;
    silent?: boolean;
    throwOnError?: boolean;
  }): Promise<void> => {
    const effSettings = params?.overrideSettings ?? cloudSettingsRef.current;
    const effServerStatus =
      params?.overrideServerStatus ?? serverCloudStatusRef.current;

    if (!isCloudSyncConfigured(effSettings, effServerStatus)) {
      setCloudRuntimeState('local-only');
      setCloudErrorMsg(null);
      return;
    }

    if (syncInFlightRef.current && params?.silent) return;
    const resetEpoch = workspaceResetEpochRef.current;
    syncInFlightRef.current = true;
    setCloudRuntimeState('syncing');
    setCloudErrorMsg(null);

    try {
      const wsSig = buildWorkspaceSignature(effSettings);
      const preferServerProxy = shouldUseServerProxy(
        effSettings,
        effServerStatus,
      );
      const remote = await fetchCloudDocuments(effSettings, {
        preferServerProxy,
      });
      if (resetEpoch !== workspaceResetEpochRef.current) return;

      const currentLedger = loadCloudSyncLedger();

      const reconciled = reconcileCloudDocuments({
        localDocuments: documentsRef.current,
        remoteDocuments: remote.documents,
        ledger: currentLedger,
        workspaceSignature: wsSig,
      });

      if (reconciled.documentIdsToDeleteRemotely.length > 0) {
        await Promise.all(
          reconciled.documentIdsToDeleteRemotely.map((delId) =>
            deleteCloudDocument(effSettings, delId, { preferServerProxy }),
          ),
        );
      }

      if (reconciled.documentsToUpload.length > 0) {
        await pushCloudDocuments(effSettings, reconciled.documentsToUpload, {
          preferServerProxy,
        });
      }

      if (resetEpoch !== workspaceResetEpochRef.current) return;

      saveCloudSyncLedger(reconciled.nextLedger);
      dirtyDocIdsRef.current.clear();

      documentsRef.current = reconciled.mergedDocuments;
      setDocuments(reconciled.mergedDocuments);
      setActiveDocId((prevId) =>
        reconciled.mergedDocuments.some((d) => d.id === prevId)
          ? prevId
          : (reconciled.mergedDocuments[0]?.id ?? ''),
      );

      const syncedIso = new Date().toISOString();
      lastCloudPullEpochRef.current = Date.now();
      setLastCloudSyncedAt(syncedIso);
      setCloudRuntimeState('synced');

      if (reconciled.migratedFromLocalCount > 0 && !params?.silent) {
        setBannerMessage({
          type: 'info',
          text: `${reconciled.migratedFromLocalCount} dokumen PRD dari penyimpanan lokal berhasil dimigrasikan secara otomatis ke Database Cloud.`,
        });
      }
    } catch (err) {
      if (resetEpoch !== workspaceResetEpochRef.current) return;
      if (err instanceof AppAccessRejectedError) {
        handleAccessRevokedOrRejected({
          openModal: true,
          bannerText:
            'Kode akses server tidak valid atau telah dicabut. Riwayat dokumen, pengaturan DB, dan API Key di perangkat ini telah dikembalikan ke default.',
        });
        if (params?.throwOnError) {
          throw err;
        }
        return;
      }
      const offline = isNetworkOfflineError(err);
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal menyinkronkan dokumen dengan Cloud Database.';
      setCloudRuntimeState(offline ? 'offline-fallback' : 'error');
      setCloudErrorMsg(msg);
      if (params?.throwOnError) {
        throw err;
      }
    } finally {
      syncInFlightRef.current = false;
    }
  };

  const scheduleCloudAutoSave = (docIds: string[], immediate = false) => {
    for (const id of docIds) {
      if (id) dirtyDocIdsRef.current.add(id);
    }

    if (
      !isCloudSyncConfigured(
        cloudSettingsRef.current,
        serverCloudStatusRef.current,
      )
    ) {
      return;
    }

    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = window.setTimeout(
      async () => {
        autoSaveTimerRef.current = null;
        const effSettings = cloudSettingsRef.current;
        const effServerStatus = serverCloudStatusRef.current;
        if (!isCloudSyncConfigured(effSettings, effServerStatus)) return;

        const targetIds = Array.from(dirtyDocIdsRef.current);
        if (targetIds.length === 0) return;

        const docsToPush = documentsRef.current.filter((d) =>
          targetIds.includes(d.id),
        );
        if (docsToPush.length === 0) {
          dirtyDocIdsRef.current.clear();
          return;
        }

        const pushedVersions = new Map(
          docsToPush.map((d) => [d.id, d.updatedAt]),
        );
        const resetEpoch = workspaceResetEpochRef.current;
        setCloudRuntimeState('syncing');

        try {
          const { syncedAt } = await pushCloudDocuments(
            effSettings,
            docsToPush,
            {
              preferServerProxy: shouldUseServerProxy(
                effSettings,
                effServerStatus,
              ),
            },
          );
          if (resetEpoch !== workspaceResetEpochRef.current) return;

          const wsSig = buildWorkspaceSignature(effSettings);
          const ledger = loadCloudSyncLedger();
          const wsSynced = { ...(ledger.syncedMapByWorkspace[wsSig] ?? {}) };

          for (const [pushedId, pushedUpdatedAt] of pushedVersions.entries()) {
            wsSynced[pushedId] = pushedUpdatedAt;
            const latestLocal = documentsRef.current.find(
              (d) => d.id === pushedId,
            );
            if (!latestLocal || latestLocal.updatedAt === pushedUpdatedAt) {
              dirtyDocIdsRef.current.delete(pushedId);
            }
          }

          saveCloudSyncLedger({
            ...ledger,
            boundWorkspaceSignature: wsSig,
            syncedMapByWorkspace: {
              ...ledger.syncedMapByWorkspace,
              [wsSig]: wsSynced,
            },
          });

          setLastCloudSyncedAt(syncedAt);
          setCloudErrorMsg(null);

          if (dirtyDocIdsRef.current.size > 0) {
            scheduleCloudAutoSave([], false);
          } else {
            setCloudRuntimeState('synced');
          }
        } catch (err) {
          if (resetEpoch !== workspaceResetEpochRef.current) return;
          if (err instanceof AppAccessRejectedError) {
            handleAccessRevokedOrRejected({
              openModal: true,
              bannerText:
                'Kode akses server tidak valid atau telah dicabut. Riwayat dokumen, pengaturan DB, dan API Key di perangkat ini telah dikembalikan ke default.',
            });
            return;
          }
          const offline = isNetworkOfflineError(err);
          setCloudRuntimeState(offline ? 'offline-fallback' : 'error');
          setCloudErrorMsg(
            err instanceof Error
              ? err.message
              : 'Gagal menyimpan otomatis ke Cloud Database.',
          );
        }
      },
      immediate ? 80 : 850,
    );
  };

  const queueOrExecuteCloudDelete = async (docId: string): Promise<void> => {
    dirtyDocIdsRef.current.delete(docId);
    const effSettings = cloudSettingsRef.current;
    const effServerStatus = serverCloudStatusRef.current;
    if (!isCloudSyncConfigured(effSettings, effServerStatus)) return;

    const wsSig = buildWorkspaceSignature(effSettings);
    const resetEpoch = workspaceResetEpochRef.current;
    setCloudRuntimeState('syncing');

    try {
      const { syncedAt } = await deleteCloudDocument(effSettings, docId, {
        preferServerProxy: shouldUseServerProxy(effSettings, effServerStatus),
      });
      if (resetEpoch !== workspaceResetEpochRef.current) return;

      const ledger = loadCloudSyncLedger();
      const wsSynced = { ...(ledger.syncedMapByWorkspace[wsSig] ?? {}) };
      delete wsSynced[docId];
      const wsDeletes = (
        ledger.pendingDeletesByWorkspace[wsSig] ?? []
      ).filter((id) => id !== docId);

      saveCloudSyncLedger({
        ...ledger,
        syncedMapByWorkspace: {
          ...ledger.syncedMapByWorkspace,
          [wsSig]: wsSynced,
        },
        pendingDeletesByWorkspace: {
          ...ledger.pendingDeletesByWorkspace,
          [wsSig]: wsDeletes,
        },
      });

      setLastCloudSyncedAt(syncedAt);
      setCloudErrorMsg(null);
      setCloudRuntimeState('synced');
    } catch (err) {
      if (resetEpoch !== workspaceResetEpochRef.current) return;
      if (err instanceof AppAccessRejectedError) {
        handleAccessRevokedOrRejected({
          openModal: true,
          bannerText:
            'Kode akses server tidak valid atau telah dicabut. Riwayat dokumen, pengaturan DB, dan API Key di perangkat ini telah dikembalikan ke default.',
        });
        return;
      }
      const ledger = loadCloudSyncLedger();
      const existingDeletes = new Set(
        ledger.pendingDeletesByWorkspace[wsSig] ?? [],
      );
      existingDeletes.add(docId);
      saveCloudSyncLedger({
        ...ledger,
        pendingDeletesByWorkspace: {
          ...ledger.pendingDeletesByWorkspace,
          [wsSig]: Array.from(existingDeletes),
        },
      });
      const offline = isNetworkOfflineError(err);
      setCloudRuntimeState(offline ? 'offline-fallback' : 'error');
      setCloudErrorMsg(
        err instanceof Error
          ? err.message
          : 'Penghapusan disimpan di antrean lokal dan akan disinkronkan saat online.',
      );
    }
  };

  const refreshServerCapabilities = async (options?: {
    openModalIfLocked?: boolean;
    runSync?: boolean;
    resetIfLocked?: boolean;
  }) => {
    const [aiStatus, cloudStatus] = await Promise.all([
      checkServerAiStatus(),
      checkServerCloudDbStatus(),
    ]);

    const accessRequired =
      aiStatus.accessRequired || Boolean(cloudStatus.requiresAppAccess);
    const accessGranted = aiStatus.reachable
      ? aiStatus.accessGranted
      : !accessRequired;

    setAppAccessRequired(accessRequired);
    setAppAccessGranted(accessGranted);
    setServerAiKeys(accessGranted ? aiStatus.providers : {});

    serverCloudStatusRef.current = cloudStatus;
    setServerCloudStatus(cloudStatus);

    const shouldReset =
      options?.resetIfLocked !== false &&
      shouldResetWorkspaceForAccessState({
        accessRequired,
        accessGranted,
        storedCode: getAppAccessCode(),
      });

    if (shouldReset) {
      saveAppAccessCode('');
      resetWorkspaceToDeviceDefault();
      if (options?.openModalIfLocked) {
        setIsAppAccessModalOpen(true);
      }
      return { aiStatus, cloudStatus, accessGranted: false };
    }

    if (accessRequired && !accessGranted && options?.openModalIfLocked) {
      setIsAppAccessModalOpen(true);
    }

    if (accessGranted) {
      const activeServerProviders = (
        ['gemini', 'groq', 'openrouter', 'huggingface', 'custom'] as AiProviderId[]
      ).filter((id) => Boolean(aiStatus.providers[id]));

      if (activeServerProviders.length > 0 || aiStatus.customBaseUrl) {
        setAiSettings((prev) => {
          const hasAnyBrowserKey = Object.values(prev.apiKeys).some((k) =>
            Boolean(k?.trim()),
          );
          let nextProvider = prev.activeProvider;
          if (
            !hasAnyBrowserKey &&
            !aiStatus.providers[prev.activeProvider] &&
            activeServerProviders[0]
          ) {
            nextProvider = activeServerProviders[0];
          }
          const nextCustomBaseUrl =
            !prev.customBaseUrl.trim() && aiStatus.customBaseUrl
              ? aiStatus.customBaseUrl
              : prev.customBaseUrl;

          if (
            nextProvider === prev.activeProvider &&
            nextCustomBaseUrl === prev.customBaseUrl
          ) {
            return prev;
          }
          return {
            ...prev,
            activeProvider: nextProvider,
            customBaseUrl: nextCustomBaseUrl,
          };
        });
      }
    }

    if (options?.runSync) {
      await runCloudReconcile({
        overrideServerStatus: cloudStatus,
        silent: false,
      });
    }

    return { aiStatus, cloudStatus, accessGranted };
  };

  // Detect Server AI keys, App Access Gate & Cloud Database on startup
  useEffect(() => {
    let active = true;
    refreshServerCapabilities({ openModalIfLocked: true, runSync: true })
      .catch(() => {
        if (active) setCloudRuntimeState('local-only');
      })
      .finally(() => {
        if (active) setServerCheckDone(true);
      });

    return () => {
      active = false;
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, []);

  // Automatic offline -> online recovery & cross-device tab-focus pull
  useEffect(() => {
    const handleOnline = () => {
      void runCloudReconcile({ silent: true });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (isGenerating || dirtyDocIdsRef.current.size > 0) return;
      if (Date.now() - lastCloudPullEpochRef.current < 4000) return;
      void runCloudReconcile({ silent: true });
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isGenerating]);

  // Persist activeDocId
  useEffect(() => {
    if (activeDocId) {
      saveActiveDocId(activeDocId);
    }
  }, [activeDocId]);

  // Persist AI settings
  useEffect(() => {
    saveAiSettings(aiSettings);
  }, [aiSettings]);

  // Sync device lock / reset across browser tabs if APP_ACCESS_CODE is removed elsewhere
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key !== APP_ACCESS_STORAGE_KEY) return;
      if (isMissingOrInvalidAppAccessCode(e.newValue) && appAccessRequired) {
        handleAccessRevokedOrRejected({
          openModal: true,
          bannerText:
            'Kode akses server dihapus dari tab lain. Riwayat dokumen, pengaturan DB, dan API Key di perangkat ini telah dikembalikan ke default.',
        });
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [appAccessRequired]);

  const handleVerifyAppAccessCode = async (code: string): Promise<boolean> => {
    const trimmed = code.trim();
    if (isMissingOrInvalidAppAccessCode(trimmed)) {
      if (appAccessRequired && !appAccessGranted) {
        handleAccessRevokedOrRejected();
      }
      return false;
    }

    const candidateStatus = await checkServerAiStatus(undefined, trimmed);
    if (!candidateStatus.reachable || !candidateStatus.accessGranted) {
      if (appAccessRequired && !appAccessGranted) {
        handleAccessRevokedOrRejected();
      }
      return false;
    }

    saveAppAccessCode(trimmed);
    const { accessGranted } = await refreshServerCapabilities({
      openModalIfLocked: false,
      runSync: true,
    });
    if (!accessGranted) {
      return false;
    }
    setBannerMessage({
      type: 'info',
      text: 'Akses server aktif. API Key AI dan Cloud Database siap digunakan di perangkat ini.',
    });
    return true;
  };

  const handleRevokeAppAccessCode = async (): Promise<void> => {
    saveAppAccessCode('');
    resetWorkspaceToDeviceDefault();
    setAppAccessGranted(false);
    await refreshServerCapabilities({
      openModalIfLocked: false,
      runSync: false,
      resetIfLocked: false,
    });
    setCloudRuntimeState('local-only');
    setCloudErrorMsg(null);
    setBannerMessage({
      type: 'info',
      text: 'Kode akses server dihapus. Riwayat dokumen, pengaturan DB, dan API Key di perangkat ini telah dikembalikan ke default.',
    });
  };

  // Automatically fetch live available models for all configured providers on startup & when keys/endpoints change
  const apiKeysSignature = JSON.stringify(aiSettings.apiKeys);
  const serverAiKeysSignature = JSON.stringify(serverAiKeys);
  useEffect(() => {
    if (!serverCheckDone) return;
    if (!hasAnyConfiguredProvider(aiSettings, serverAiKeys)) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSyncingModelsBg(true);
      try {
        const discovered = await syncConfiguredProvidersModels({
          settings: aiSettings,
          serverGeminiReady: serverAiKeys,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        const entries = Object.entries(discovered) as Array<
          [AiProviderId, AiModelOption[]]
        >;
        if (entries.length === 0) return;

        setCachedModels((prev) => {
          const next = { ...prev };
          for (const [provId, list] of entries) {
            next[provId] = list;
          }
          saveCachedModels(next);
          return next;
        });

        setAiSettings((prev) => {
          let changed = false;
          const nextSelected = { ...prev.selectedModels };
          for (const [provId, list] of entries) {
            const currModel = nextSelected[provId]?.trim();
            if (!currModel || !list.some((m) => m.id === currModel)) {
              if (list[0]?.id) {
                nextSelected[provId] = list[0].id;
                changed = true;
              }
            }
          }
          return changed ? { ...prev, selectedModels: nextSelected } : prev;
        });
      } finally {
        if (!controller.signal.aborted) {
          setIsSyncingModelsBg(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    serverCheckDone,
    serverAiKeysSignature,
    apiKeysSignature,
    aiSettings.customBaseUrl,
    aiSettings.useLocalProxy,
  ]);

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0] ?? null,
    [documents, activeDocId],
  );

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.content.toLowerCase().includes(q),
    );
  }, [documents, searchQuery]);

  const tocHeadings = useMemo(
    () => extractTocHeadings(activeDoc?.content ?? ''),
    [activeDoc?.content],
  );

  const wordStats = useMemo(() => {
    const text = activeDoc?.content ?? '';
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const readMinutes = Math.max(1, Math.ceil(words / 200));
    return { words, readMinutes };
  }, [activeDoc?.content]);

  const activeProviderConfig = AI_PROVIDERS[aiSettings.activeProvider];
  const activeModelId = aiSettings.selectedModels[aiSettings.activeProvider];
  const availableCandidates = useMemo(
    () =>
      buildAvailableAiCandidates(aiSettings, {
        serverGeminiReady: serverAiKeys,
        cachedModels,
      }),
    [aiSettings, serverAiKeys, cachedModels],
  );
  const hasActiveApiKey = useMemo(
    () => hasAnyConfiguredProvider(aiSettings, serverAiKeys),
    [aiSettings, serverAiKeys],
  );
  const activeServerAiProviderCount = useMemo(
    () => Object.values(serverAiKeys).filter(Boolean).length,
    [serverAiKeys],
  );

  const updateDocumentById = (
    docId: string,
    updater: (doc: PrdDocument) => PrdDocument,
    options?: { immediateCloudSave?: boolean },
  ) => {
    setDocuments((prev) => {
      const next = prev.map((doc) => (doc.id === docId ? updater(doc) : doc));
      documentsRef.current = next;
      return next;
    });
    scheduleCloudAutoSave([docId], Boolean(options?.immediateCloudSave));
  };

  const handleCreateBlankPrd = () => {
    const now = new Date().toISOString();
    const newDoc: PrdDocument = {
      id: `prd-${Date.now()}`,
      title: 'Dokumen Tanpa Judul',
      summary: '',
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      history: [],
      content: '',
    };
    setDocuments((prev) => {
      const next = [newDoc, ...prev];
      documentsRef.current = next;
      return next;
    });
    scheduleCloudAutoSave([newDoc.id], true);
    setActiveDocId(newDoc.id);
    setViewMode('split');
    setSidebarOpenMobile(false);
  };

  const handleDuplicateDoc = (doc: PrdDocument) => {
    const now = new Date().toISOString();
    const copy: PrdDocument = {
      ...doc,
      id: `prd-${Date.now()}`,
      title: `${doc.title} (Salinan)`,
      createdAt: now,
      updatedAt: now,
      history: [],
    };
    setDocuments((prev) => {
      const next = [copy, ...prev];
      documentsRef.current = next;
      return next;
    });
    scheduleCloudAutoSave([copy.id], true);
    setActiveDocId(copy.id);
    setBannerMessage({
      type: 'info',
      text: `Dokumen "${doc.title}" berhasil diduplikasi.`,
    });
  };

  const handleDeleteDoc = (doc: PrdDocument) => {
    const cloudActive = isCloudSyncConfigured(cloudSettings, serverCloudStatus);
    const confirmed = window.confirm(
      cloudActive
        ? `Hapus dokumen "${doc.title}" dari Cloud Database & perangkat ini?`
        : `Hapus dokumen "${doc.title}" dari penyimpanan browser?`,
    );
    if (!confirmed) return;

    void queueOrExecuteCloudDelete(doc.id);

    const remaining = documents.filter((d) => d.id !== doc.id);
    if (remaining.length === 0) {
      const now = new Date().toISOString();
      const emptyFallback: PrdDocument = {
        id: `prd-${Date.now()}`,
        title: 'Dokumen Tanpa Judul',
        summary: '',
        status: 'draft',
        createdAt: now,
        updatedAt: now,
        history: [],
        content: '',
      };
      documentsRef.current = [emptyFallback];
      setDocuments([emptyFallback]);
      scheduleCloudAutoSave([emptyFallback.id], true);
      setActiveDocId(emptyFallback.id);
    } else {
      documentsRef.current = remaining;
      setDocuments(remaining);
      if (activeDocId === doc.id) {
        setActiveDocId(remaining[0].id);
      }
    }
  };

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsGenerating(false);
    setIsThinkingStream(false);
    setLoadingPhase(1);
    setStreamStatusLabel('');
    setBannerMessage({
      type: 'info',
      text: 'Proses penyusunan dokumen telah dibatalkan.',
    });
  };

  const runNewPrdStream = async (params: {
    initialTitle: string;
    summary: string;
    systemPrompt: string;
    userPrompt: string;
    reuseDocId?: string;
  }) => {
    const { initialTitle, summary, systemPrompt, userPrompt, reuseDocId } =
      params;
    setIsWizardOpen(false);
    setShowExportMenu(false);
    setSidebarOpenMobile(false);
    setBannerMessage(null);

    const shouldReuseActive =
      reuseDocId ||
      (activeDoc && isPlaceholderOrEmptyContent(activeDoc.content)
        ? activeDoc.id
        : undefined);
    const targetDocId = shouldReuseActive ?? `prd-${Date.now()}`;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoadingMode('create');
    setLoadingPhase(1);
    setIsGenerating(true);
    setStreamStatusLabel(
      'Sedang mempelajari ide produk Anda dan menyiapkan kerangka dokumen...',
    );

    try {
      const result = await generateAiCompletionStream({
        settings: aiSettings,
        serverGeminiReady: serverAiKeys,
        cachedModels,
        onModelsDiscovered: handleUpdateCachedModels,
        systemPrompt,
        userPrompt,
        callbacks: {
          signal: controller.signal,
          onStatus: (statusMsg) => setStreamStatusLabel(statusMsg),
          onUpdate: ({ cleanContent, isThinking }) => {
            setIsThinkingStream(isThinking);
            if (cleanContent.length >= 2200) {
              setLoadingPhase(3);
              setStreamStatusLabel(
                'Sedang melengkapi kriteria pengujian, indikator keberhasilan, dan merapikan format akhir dokumen...',
              );
            } else if (cleanContent.length > 0) {
              setLoadingPhase(2);
              setStreamStatusLabel(
                'Sedang merumuskan alur pengguna, arsitektur sistem, serta rincian User Stories...',
              );
            } else if (isThinking) {
              setLoadingPhase(1);
              setStreamStatusLabel(
                'Sedang menganalisis permasalahan utama, kebutuhan pengguna, serta rancangan solusi produk...',
              );
            }
          },
        },
      });

      const finalNormalized = normalizePrdMarkdown(result.cleanContent);
      const resolvedTitle = extractTitleFromMarkdown(
        finalNormalized,
        initialTitle,
      );
      const finalWithTitle = ensureDocumentTitleHeading(
        finalNormalized,
        resolvedTitle,
      );
      const finishedAt = new Date().toISOString();

      if (shouldReuseActive) {
        updateDocumentById(
          targetDocId,
          (curr) => ({
            ...curr,
            title: resolvedTitle,
            summary,
            content: finalWithTitle,
            reasoningLog: result.reasoningContent,
            providerUsed: result.providerName,
            modelUsed: result.modelId,
            updatedAt: finishedAt,
          }),
          { immediateCloudSave: true },
        );
      } else {
        const newDoc: PrdDocument = {
          id: targetDocId,
          title: resolvedTitle,
          summary,
          status: 'draft',
          content: finalWithTitle,
          createdAt: finishedAt,
          updatedAt: finishedAt,
          providerUsed: result.providerName,
          modelUsed: result.modelId,
          reasoningLog: result.reasoningContent,
          history: [],
        };
        setDocuments((prev) => {
          const next = [newDoc, ...prev];
          documentsRef.current = next;
          return next;
        });
        scheduleCloudAutoSave([newDoc.id], true);
      }

      setActiveDocId(targetDocId);
      setViewMode('preview');
      setCopilotAutoSuggestNonce((prev) => prev + 1);

      setBannerMessage({
        type: 'info',
        text: 'Dokumen kebutuhan produk berhasil disusun dan telah tersimpan secara otomatis.',
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      const message =
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat memanggil AI Cloud.';
      setBannerMessage({
        type: 'error',
        text: message,
      });
    } finally {
      setIsGenerating(false);
      setIsThinkingStream(false);
      setLoadingPhase(1);
      setStreamStatusLabel('');
      abortControllerRef.current = null;
    }
  };

  const handleWizardGenerate = async (input: PrdWizardInput) => {
    const formattedName = formatPrdTitle(input.productName);
    const { systemPrompt, userPrompt } = buildPrdGenerationPrompts({
      ...input,
      productName: formattedName,
    });
    await runNewPrdStream({
      initialTitle: formattedName,
      summary: input.problemAndIdea.trim().slice(0, 140),
      systemPrompt,
      userPrompt,
    });
  };

  const handleQuickPromptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = capitalizeFirstChar(quickPrompt.trim());
    if (!trimmed || isGenerating) return;
    if (!hasActiveApiKey) {
      setIsSettingsOpen(true);
      setBannerMessage({
        type: 'error',
        text: 'Belum ada AI yang tersedia. Tambahkan minimal 1 API Key gratis terlebih dahulu.',
      });
      return;
    }
    setQuickPrompt('');
    const { systemPrompt, userPrompt } = buildDirectPromptPrdPrompts(trimmed);
    const promptTitleBase = trimmed.replace(
      /^(?:tolong\s+)?(?:buatkan|buat|susun|bikinkan|create|build|write)\s+(?:dokumen\s+)?(?:prd|brd)?\s*/i,
      '',
    );
    const fallbackTitleSource = (promptTitleBase || trimmed).trim();
    const formattedInitialTitle = formatPrdTitle(
      `${fallbackTitleSource.slice(0, 55)}${fallbackTitleSource.length > 55 ? '...' : ''}`,
    );
    await runNewPrdStream({
      initialTitle: formattedInitialTitle,
      summary: trimmed.slice(0, 140),
      systemPrompt,
      userPrompt,
    });
  };

  const handleRunRefine = async (
    instruction: string,
    mode: RefineMode,
    actionLabel: string,
  ) => {
    if (!activeDoc) return;
    if (!hasActiveApiKey) {
      setIsSettingsOpen(true);
      setBannerMessage({
        type: 'error',
        text: 'Belum ada AI yang tersedia. Tambahkan minimal 1 API Key gratis terlebih dahulu.',
      });
      return;
    }

    // Jika dokumen aktif masih kosong / hanya sisa placeholder, langsung buat PRD utuh (jangan di-append ke stub kosong)
    if (isPlaceholderOrEmptyContent(activeDoc.content)) {
      const { systemPrompt, userPrompt } =
        buildDirectPromptPrdPrompts(instruction);
      await runNewPrdStream({
        initialTitle: `${instruction.trim().slice(0, 55)}`,
        summary: instruction.trim().slice(0, 140),
        systemPrompt,
        userPrompt,
        reuseDocId: activeDoc.id,
      });
      return;
    }

    setShowExportMenu(false);
    setBannerMessage(null);
    const docSnapshotTarget = activeDoc;
    const targetDocId = docSnapshotTarget.id;
    const baseContent = normalizePrdMarkdown(docSnapshotTarget.content);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoadingMode('refine');
    setLoadingPhase(1);
    setIsGenerating(true);
    setStreamStatusLabel(
      mode === 'append'
        ? 'Sedang membaca konteks dokumen saat ini untuk menyiapkan bagian tambahan...'
        : mode === 'correct'
          ? 'Sedang membaca konteks dokumen untuk mengoreksi bagian yang Anda tuju...'
          : 'Sedang membaca konteks dokumen saat ini untuk menyiapkan pembaruan menyeluruh...',
    );

    const { systemPrompt, userPrompt } = buildPrdRefinePrompts({
      currentContent: baseContent,
      instruction,
      mode,
    });

    const mergeAndNormalizeRefined = (
      incomingChunk: string,
      isStreaming: boolean,
    ): string => {
      if (mode === 'append') {
        // Demote accidental duplicate H1 in appended section to H2 so numbering stays unified
        const safeAppend = incomingChunk.replace(/^#\s+/gm, '## ');
        return normalizePrdMarkdown(
          `${baseContent.trimEnd()}\n\n${safeAppend}`,
          { isStreaming },
        );
      }
      if (mode === 'correct') {
        return applyPartialPrdCorrection(baseContent, incomingChunk, {
          isStreaming,
        });
      }
      return normalizePrdMarkdown(incomingChunk, { isStreaming });
    };

    try {
      const result = await generateAiCompletionStream({
        settings: aiSettings,
        serverGeminiReady: serverAiKeys,
        cachedModels,
        onModelsDiscovered: handleUpdateCachedModels,
        systemPrompt,
        userPrompt,
        callbacks: {
          signal: controller.signal,
          onStatus: (statusMsg) => setStreamStatusLabel(statusMsg),
          onUpdate: ({ cleanContent, isThinking }) => {
            setIsThinkingStream(isThinking);
            if (cleanContent.length >= 1200) {
              setLoadingPhase(3);
              setStreamStatusLabel(
                'Sedang merapikan penomoran bab, tabel, dan struktur akhir dokumen...',
              );
            } else if (cleanContent.length > 0) {
              setLoadingPhase(2);
              setStreamStatusLabel(
                'Sedang menulis dan menyelaraskan bagian dokumen sesuai instruksi Anda...',
              );
            } else if (isThinking) {
              setLoadingPhase(1);
              setStreamStatusLabel(
                'Sedang menganalisis keterkaitan antar-bagian agar spesifikasi tambahan tetap selaras...',
              );
            }
          },
        },
      });

      const finalMerged = mergeAndNormalizeRefined(result.cleanContent, false);
      const updatedHistory = appendVersionSnapshot(
        docSnapshotTarget,
        `Sebelum: ${actionLabel}`,
      );

      updateDocumentById(
        targetDocId,
        (curr) => ({
          ...curr,
          content: finalMerged,
          title: extractTitleFromMarkdown(finalMerged, curr.title),
          history: updatedHistory,
          reasoningLog: result.reasoningContent,
          providerUsed: result.providerName,
          modelUsed: result.modelId,
          updatedAt: new Date().toISOString(),
        }),
        { immediateCloudSave: true },
      );

      setBannerMessage({
        type: 'info',
        text:
          mode === 'correct'
            ? 'Bagian dokumen yang dituju berhasil dikoreksi tanpa mengubah bagian lainnya.'
            : 'Pembaruan dokumen berhasil diterapkan dan telah tersimpan secara otomatis.',
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      setBannerMessage({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Gagal menjalankan revisi AI.',
      });
    } finally {
      setIsGenerating(false);
      setIsThinkingStream(false);
      setLoadingPhase(1);
      setStreamStatusLabel('');
      abortControllerRef.current = null;
    }
  };

  const handleRestoreVersion = (snapshot: PrdVersionSnapshot) => {
    if (!activeDoc) return;
    const historyWithCurrent = appendVersionSnapshot(
      activeDoc,
      'Sebelum pemulihan versi',
    );
    const cleanSnapshotContent = normalizePrdMarkdown(snapshot.content);
    updateDocumentById(
      activeDoc.id,
      (curr) => ({
        ...curr,
        content: cleanSnapshotContent,
        title: extractTitleFromMarkdown(cleanSnapshotContent, curr.title),
        history: historyWithCurrent.filter((h) => h.id !== snapshot.id),
        updatedAt: new Date().toISOString(),
      }),
      { immediateCloudSave: true },
    );
    setBannerMessage({
      type: 'info',
      text: `Dokumen dipulihkan ke snapshot "${snapshot.label}".`,
    });
  };

  const handleCopyMarkdown = async () => {
    if (!activeDoc) return;
    try {
      await navigator.clipboard.writeText(activeDoc.content);
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 2000);
      setShowExportMenu(false);
    } catch {
      setBannerMessage({
        type: 'error',
        text: 'Gagal menyalin ke clipboard browser.',
      });
    }
  };

  const handlePrintPdf = () => {
    setShowExportMenu(false);
    if (viewMode === 'editor') {
      setViewMode('preview');
      setTimeout(() => window.print(), 250);
    } else {
      window.print();
    }
  };

  const handleImportBackupFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const importedDocs = parseWorkspaceBackupJson(text);
      setDocuments((prev) => {
        const existingIds = new Set(prev.map((d) => d.id));
        const merged = [...prev];
        for (const doc of importedDocs) {
          if (existingIds.has(doc.id)) {
            const idx = merged.findIndex((m) => m.id === doc.id);
            if (idx !== -1) merged[idx] = doc;
          } else {
            merged.unshift(doc);
          }
        }
        documentsRef.current = merged;
        return merged;
      });
      scheduleCloudAutoSave(
        importedDocs.map((d) => d.id),
        true,
      );
      if (importedDocs[0]) {
        setActiveDocId(importedDocs[0].id);
      }
      const cloudActive = isCloudSyncConfigured(
        cloudSettings,
        serverCloudStatus,
      );
      setBannerMessage({
        type: 'info',
        text: cloudActive
          ? `Berhasil mengimpor & menyinkronkan ${importedDocs.length} dokumen PRD ke Database Cloud.`
          : `Berhasil mengimpor ${importedDocs.length} dokumen PRD ke LocalStorage.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal membaca file backup JSON.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleUpdateCachedModels = (
    providerId: AiProviderId,
    models: AiModelOption[],
  ) => {
    setCachedModels((prev) => {
      const next = { ...prev, [providerId]: models };
      saveCachedModels(next);
      return next;
    });
  };

  const handleApplyCloudSettingsAndSync = async (
    nextSettings: CloudSyncSettings,
  ) => {
    cloudSettingsRef.current = nextSettings;
    setCloudSettings(nextSettings);
    saveCloudSyncSettings(nextSettings);
    await runCloudReconcile({
      overrideSettings: nextSettings,
      silent: false,
      throwOnError: true,
    });
  };

  const handleForceUploadLocalToCloud = async (
    targetSettings: CloudSyncSettings,
  ) => {
    cloudSettingsRef.current = targetSettings;
    setCloudSettings(targetSettings);
    saveCloudSyncSettings(targetSettings);

    if (!isCloudSyncConfigured(targetSettings, serverCloudStatusRef.current)) {
      throw new Error(
        'Konfigurasi Database Cloud belum lengkap. Hubungkan Vercel Storage atau isi URL & Anon Key Supabase terlebih dahulu.',
      );
    }

    const resetEpoch = workspaceResetEpochRef.current;
    setCloudRuntimeState('syncing');
    try {
      const currentDocs = documentsRef.current;
      const { syncedAt } = await pushCloudDocuments(
        targetSettings,
        currentDocs,
        {
          preferServerProxy: shouldUseServerProxy(
            targetSettings,
            serverCloudStatusRef.current,
          ),
        },
      );
      if (resetEpoch !== workspaceResetEpochRef.current) return;

      const wsSig = buildWorkspaceSignature(targetSettings);
      const ledger = loadCloudSyncLedger();
      const wsSynced: Record<string, string> = {
        ...(ledger.syncedMapByWorkspace[wsSig] ?? {}),
      };
      for (const d of currentDocs) {
        wsSynced[d.id] = d.updatedAt;
      }
      saveCloudSyncLedger({
        ...ledger,
        boundWorkspaceSignature: wsSig,
        syncedMapByWorkspace: {
          ...ledger.syncedMapByWorkspace,
          [wsSig]: wsSynced,
        },
      });
      dirtyDocIdsRef.current.clear();
      setLastCloudSyncedAt(syncedAt);
      setCloudErrorMsg(null);
      setCloudRuntimeState('synced');
      await runCloudReconcile({
        overrideSettings: targetSettings,
        silent: true,
        throwOnError: true,
      });
    } catch (err) {
      if (resetEpoch !== workspaceResetEpochRef.current) return;
      if (err instanceof AppAccessRejectedError) {
        handleAccessRevokedOrRejected({
          openModal: true,
          bannerText:
            'Kode akses server tidak valid atau telah dicabut. Riwayat dokumen, pengaturan DB, dan API Key di perangkat ini telah dikembalikan ke default.',
        });
        throw err;
      }
      const offline = isNetworkOfflineError(err);
      setCloudRuntimeState(offline ? 'offline-fallback' : 'error');
      setCloudErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengunggah ke Cloud.',
      );
      throw err;
    }
  };

  if (isInitialBooting) {
    return (
      <div
        role='status'
        aria-live='polite'
        aria-busy='true'
        className='prd-boot-shell'
      >
        <div className='prd-boot-card'>
          <div className='prd-boot-logo-wrap' aria-hidden='true'>
            <div className='prd-boot-ring' />
            <div className='prd-boot-badge'>
              <FileText className='w-5 h-5' aria-hidden='true' />
            </div>
          </div>
          <p className='prd-boot-title'>Memuat PRD Studio AI...</p>
          <p className='prd-boot-subtitle'>
            {bootProgress < 35
              ? 'Menyiapkan ruang kerja & dokumen tersimpan...'
              : bootProgress < 75
                ? 'Menghubungkan layanan AI & sinkronisasi Cloud DB...'
                : 'Menyelesaikan pemuatan antarmuka...'}
          </p>
          <div className='prd-boot-progress-wrap'>
            <div
              role='progressbar'
              aria-valuenow={bootProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label='Progres pemuatan aplikasi'
              className='prd-boot-progress-track'
            >
              <div
                className='prd-boot-progress-fill'
                style={{ width: `${Math.max(4, bootProgress)}%` }}
              />
            </div>
            <p className='prd-boot-progress-pct'>{bootProgress}%</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className='min-h-screen flex flex-col bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100'>
      {/* Top Navbar */}
      <header className='no-print sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 lg:px-6'>
        <div className='h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3'>
          <div className='flex items-center gap-2 sm:gap-3 min-w-0'>
            <button
              type='button'
              onClick={() => setSidebarOpenMobile((prev) => !prev)}
              aria-expanded={sidebarOpenMobile}
              aria-label='Buka daftar dokumen PRD'
              className='cursor-pointer lg:hidden min-w-10 min-h-10 p-2 inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
            >
              <Menu className='w-5 h-5' aria-hidden='true' />
            </button>

            <div className='flex items-center gap-2 sm:gap-2.5 min-w-0'>
              <div className='w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-teal-700 dark:bg-teal-500 flex items-center justify-center text-white dark:text-slate-950 font-bold'>
                <FileText className='w-4 h-4 sm:w-5 sm:h-5' aria-hidden='true' />
              </div>
              <div className='min-w-0'>
                <div className='flex items-center gap-2'>
                  <span className='font-bold text-sm sm:text-base tracking-tight truncate'>
                    PRD Studio AI
                  </span>
                  <span className='hidden md:inline-block shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-300'>
                    Cloud Free AI
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Controls */}
          <div className='flex items-center gap-1.5 sm:gap-2 shrink-0'>
            {/* App Access Code Pill (shown when server sets APP_ACCESS_CODE) */}
            {appAccessRequired && (
              <button
                type='button'
                onClick={() => setIsAppAccessModalOpen(true)}
                aria-label={
                  appAccessGranted
                    ? 'Kelola Kode Akses Server (Aktif)'
                    : 'Masukkan Kode Akses Server'
                }
                title={
                  appAccessGranted
                    ? 'Akses Server Aktif — Klik untuk kelola kode akses'
                    : 'Masukkan Kode Akses Server untuk mengaktifkan AI & Cloud DB'
                }
                className={`cursor-pointer inline-flex items-center justify-center gap-1.5 min-w-10 min-h-10 px-2.5 sm:px-3 py-2 rounded-xl text-xs font-semibold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  appAccessGranted
                    ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 hover:bg-teal-100/70 dark:hover:bg-teal-900/50'
                    : 'border-amber-400 dark:border-amber-600 bg-amber-50 dark:bg-amber-950/60 text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/70'
                }`}
              >
                {appAccessGranted ? (
                  <ShieldCheck className='w-4 h-4 shrink-0' aria-hidden='true' />
                ) : (
                  <Lock className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                )}
                {!appAccessGranted && (
                  <span className='hidden md:inline'>Buka Akses</span>
                )}
              </button>
            )}

            {/* Cloud Database & Cross-Device Sync Pill (Tablet/Desktop) */}
            <button
              type='button'
              onClick={() => setIsCloudModalOpen(true)}
              aria-label='Pengaturan Database Cloud dan Sinkronisasi Perangkat'
              className={`cursor-pointer hidden sm:inline-flex items-center gap-1.5 min-h-10 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                cloudRuntimeState === 'synced' || cloudRuntimeState === 'syncing'
                  ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 hover:bg-teal-100/70 dark:hover:bg-teal-900/50'
                  : cloudRuntimeState === 'offline-fallback'
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                    : cloudRuntimeState === 'error'
                      ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/50'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              {cloudRuntimeState === 'syncing' ||
              cloudRuntimeState === 'checking' ? (
                <Loader2
                  className='w-3.5 h-3.5 shrink-0 animate-spin motion-reduce:animate-none'
                  aria-hidden='true'
                />
              ) : cloudRuntimeState === 'synced' ? (
                <Cloud className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              ) : cloudRuntimeState === 'offline-fallback' ? (
                <CloudOff className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              ) : cloudRuntimeState === 'error' ? (
                <AlertCircle
                  className='w-3.5 h-3.5 shrink-0'
                  aria-hidden='true'
                />
              ) : (
                <Database className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              )}
              <span className='hidden xl:inline'>
                {cloudRuntimeState === 'syncing'
                  ? 'Menyimpan Cloud...'
                  : cloudRuntimeState === 'checking'
                    ? 'Cek Cloud...'
                    : cloudRuntimeState === 'synced'
                      ? 'Cloud Tersinkron'
                      : cloudRuntimeState === 'offline-fallback'
                        ? 'Offline (Cache)'
                        : cloudRuntimeState === 'error'
                          ? 'Cloud Perlu Cek'
                          : 'DB Lokal (Atur Cloud)'}
              </span>
              <span className='xl:hidden'>
                {cloudRuntimeState === 'synced'
                  ? 'Cloud'
                  : cloudRuntimeState === 'syncing'
                    ? 'Sinkron...'
                    : 'Cloud DB'}
              </span>
            </button>

            {/* Active AI Provider Pill (Tablet/Desktop) */}
            <button
              type='button'
              onClick={() => setIsSettingsOpen(true)}
              className={`cursor-pointer hidden sm:inline-flex items-center gap-2 min-h-10 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                hasActiveApiKey
                  ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 hover:bg-teal-100/70 dark:hover:bg-teal-900/50'
                  : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60'
              }`}
            >
              {aiSettings.autoRoute && hasActiveApiKey ? (
                <Sparkles className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              ) : (
                <KeyRound className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              )}
              <span className='truncate max-w-[160px] lg:max-w-[215px]'>
                {aiSettings.autoRoute && hasActiveApiKey
                  ? availableCandidates.length > 0
                    ? `AI Otomatis`
                    : isSyncingModelsBg
                      ? 'AI Otomatis (Memuat...)'
                      : 'AI Otomatis (Siap)'
                  : `${activeProviderConfig.shortName}: ${(activeModelId || availableCandidates[0]?.modelId || 'Pilih Model').split('/').pop()}`}
              </span>
            </button>

            {/* Primary CTA: Generate PRD with AI */}
            <button
              type='button'
              onClick={() => setIsWizardOpen(true)}
              disabled={isGenerating}
              className='cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-10 px-3 sm:px-3.5 py-2 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
            >
              <Wand2 className='w-4 h-4 shrink-0' aria-hidden='true' />
              <span className='hidden lg:inline'>Buat PRD Baru (AI)</span>
              <span className='lg:hidden'>Buat AI</span>
            </button>

            {/* Export Dropdown */}
            <div className='relative'>
              <button
                type='button'
                disabled={isGenerating}
                onClick={() => setShowExportMenu((prev) => !prev)}
                aria-expanded={showExportMenu}
                aria-label='Menu Ekspor Dokumen PRD'
                className='cursor-pointer inline-flex items-center justify-center gap-1.5 min-w-10 min-h-10 px-2.5 md:px-3 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
              >
                <Download className='w-4 h-4 shrink-0' aria-hidden='true' />
                <span className='hidden md:inline'>Ekspor</span>
              </button>

              {showExportMenu && activeDoc && (
                <div className='absolute right-0 mt-2 w-60 max-w-[calc(100vw-1.5rem)] z-40 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-1.5 shadow-xl space-y-0.5'>
                  <button
                    type='button'
                    onClick={() => {
                      exportPrdAsMarkdown(activeDoc);
                      setShowExportMenu(false);
                    }}
                    className='cursor-pointer w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors'
                  >
                    <FileText
                      className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400'
                      aria-hidden='true'
                    />
                    <span>Unduh Markdown (.md)</span>
                  </button>

                  <button
                    type='button'
                    onClick={() => {
                      exportPrdAsStandaloneHtml(activeDoc);
                      setShowExportMenu(false);
                    }}
                    className='cursor-pointer w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors'
                  >
                    <FileCode2
                      className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400'
                      aria-hidden='true'
                    />
                    <span>Unduh HTML Mandiri (.html)</span>
                  </button>

                  <button
                    type='button'
                    onClick={handlePrintPdf}
                    className='cursor-pointer w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors'
                  >
                    <Printer
                      className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400'
                      aria-hidden='true'
                    />
                    <span>Cetak / Simpan PDF</span>
                  </button>

                  <button
                    type='button'
                    onClick={handleCopyMarkdown}
                    className='cursor-pointer w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors'
                  >
                    {copiedMd ? (
                      <Check
                        className='w-4 h-4 shrink-0 text-teal-600'
                        aria-hidden='true'
                      />
                    ) : (
                      <Copy
                        className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400'
                        aria-hidden='true'
                      />
                    )}
                    <span>{copiedMd ? 'Tersalin!' : 'Salin Teks Markdown'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Theme Toggle */}
            <button
              type='button'
              onClick={() =>
                setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
              }
              aria-label={
                theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'
              }
              className='cursor-pointer min-w-10 min-h-10 p-2 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
            >
              {theme === 'dark' ? (
                <Sun className='w-4 h-4' aria-hidden='true' />
              ) : (
                <Moon className='w-4 h-4' aria-hidden='true' />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Quick Status Row (< 640px): Cloud Sync & AI Settings with readable labels */}
        <div className='sm:hidden pb-2.5 grid grid-cols-2 gap-2'>
          <button
            type='button'
            onClick={() => setIsCloudModalOpen(true)}
            aria-label='Pengaturan Database Cloud dan Sinkronisasi Perangkat'
            className={`cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-9 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border truncate transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              cloudRuntimeState === 'synced' || cloudRuntimeState === 'syncing'
                ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200'
                : cloudRuntimeState === 'offline-fallback'
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200'
                  : cloudRuntimeState === 'error'
                    ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {cloudRuntimeState === 'syncing' ||
            cloudRuntimeState === 'checking' ? (
              <Loader2
                className='w-3.5 h-3.5 shrink-0 animate-spin motion-reduce:animate-none'
                aria-hidden='true'
              />
            ) : cloudRuntimeState === 'synced' ? (
              <Cloud className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
            ) : cloudRuntimeState === 'offline-fallback' ? (
              <CloudOff className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
            ) : cloudRuntimeState === 'error' ? (
              <AlertCircle
                className='w-3.5 h-3.5 shrink-0'
                aria-hidden='true'
              />
            ) : (
              <Database className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
            )}
            <span className='truncate'>
              {cloudRuntimeState === 'syncing'
                ? 'Menyimpan...'
                : cloudRuntimeState === 'checking'
                  ? 'Cek Cloud...'
                  : cloudRuntimeState === 'synced'
                    ? 'Cloud Tersinkron'
                    : cloudRuntimeState === 'offline-fallback'
                      ? 'Offline (Cache)'
                      : cloudRuntimeState === 'error'
                        ? 'Cloud Perlu Cek'
                        : 'Atur Cloud DB'}
            </span>
          </button>

          <button
            type='button'
            onClick={() => setIsSettingsOpen(true)}
            className={`cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-9 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border truncate transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              hasActiveApiKey
                ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200'
                : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200'
            }`}
          >
            {aiSettings.autoRoute && hasActiveApiKey ? (
              <Sparkles className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
            ) : (
              <KeyRound className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
            )}
            <span className='truncate'>
              {aiSettings.autoRoute && hasActiveApiKey
                ? 'AI Otomatis'
                : hasActiveApiKey
                  ? activeProviderConfig.shortName
                  : 'Pengaturan AI'}
            </span>
          </button>
        </div>
      </header>

      {/* Workspace Body */}
      <div className='flex-1 flex relative'>
        {/* Mobile Backdrop */}
        {sidebarOpenMobile && (
          <div
            onClick={() => setSidebarOpenMobile(false)}
            className='no-print fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] lg:hidden'
          />
        )}

        {/* Left Sidebar: Cloud & Local PRD Library */}
        <aside
          aria-label='Daftar Dokumen PRD Tersimpan'
          className={`no-print fixed inset-y-0 left-0 z-50 h-[100dvh] w-[min(19rem,86vw)] lg:sticky lg:top-16 lg:z-10 lg:h-[calc(100vh-4rem)] lg:w-72 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl lg:shadow-none transition-transform duration-200 ${
            sidebarOpenMobile
              ? 'translate-x-0'
              : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className='p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5'>
            <div className='flex items-center justify-between gap-2'>
              <span className='text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5 min-w-0'>
                <FolderOpen
                  className='w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-400'
                  aria-hidden='true'
                />
                <span className='truncate'>Dokumen PRD ({documents.length})</span>
              </span>
              <div className='flex items-center gap-1 shrink-0'>
                <button
                  type='button'
                  disabled={isGenerating}
                  onClick={() => {
                    handleCreateBlankPrd();
                    setSidebarOpenMobile(false);
                  }}
                  className='cursor-pointer inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-lg text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 disabled:opacity-50 transition-colors'
                >
                  <FilePlus2 className='w-3.5 h-3.5' aria-hidden='true' />
                  <span>Kosong</span>
                </button>
                <button
                  type='button'
                  onClick={() => setSidebarOpenMobile(false)}
                  aria-label='Tutup daftar dokumen PRD'
                  className='cursor-pointer lg:hidden min-w-8 min-h-8 p-1.5 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors'
                >
                  <X className='w-4 h-4' aria-hidden='true' />
                </button>
              </div>
            </div>

            {/* Search */}
            <div className='relative'>
              <Search
                className='w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400'
                aria-hidden='true'
              />
              <input
                type='search'
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder='Cari dokumen PRD...'
                aria-label='Cari dokumen PRD'
                className='w-full pl-8 pr-3 py-2 sm:py-1.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600'
              />
            </div>
          </div>

          {/* Document List */}
          <div className='flex-1 overflow-y-auto p-2.5 space-y-1.5'>
            {filteredDocs.map((doc) => {
              const isSelected = activeDoc?.id === doc.id;
              const handleSelectCard = () => {
                if (isGenerating) return;
                setActiveDocId(doc.id);
                setSidebarOpenMobile(false);
              };
              return (
                <div
                  key={doc.id}
                  role='button'
                  tabIndex={isGenerating ? -1 : 0}
                  aria-current={isSelected ? 'true' : undefined}
                  aria-disabled={isGenerating || undefined}
                  onClick={handleSelectCard}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectCard();
                    }
                  }}
                  className={`group rounded-xl border p-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                    isGenerating ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                  } ${
                    isSelected
                      ? 'border-teal-700/70 dark:border-teal-500/70 bg-teal-50/70 dark:bg-teal-950/40'
                      : 'border-transparent hover:border-slate-200 dark:hover:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className='w-full text-left'>
                    <p className='text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug'>
                      {doc.title}
                    </p>
                    <div className='flex items-center justify-end gap-1.5 mt-2'>
                      <span className='text-[10px] text-slate-500 dark:text-slate-400'>
                        {new Date(doc.updatedAt).toLocaleDateString('id-ID', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Quick Actions on Hover/Active */}
                  <div className='flex items-center justify-end gap-1.5 mt-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-800/60 opacity-85 group-hover:opacity-100'>
                    <button
                      type='button'
                      disabled={isGenerating}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDuplicateDoc(doc);
                      }}
                      aria-label={`Duplikasi ${doc.title}`}
                      className='cursor-pointer p-2 sm:p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-700 disabled:opacity-50'
                    >
                      <Files className='w-3.5 h-3.5' aria-hidden='true' />
                    </button>
                    <button
                      type='button'
                      disabled={isGenerating}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteDoc(doc);
                      }}
                      aria-label={`Hapus ${doc.title}`}
                      className='cursor-pointer p-2 sm:p-1.5 rounded-lg text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-50'
                    >
                      <Trash2 className='w-3.5 h-3.5' aria-hidden='true' />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Cloud Sync & Backup Footer */}
          <div className='p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2'>
            <div className='flex items-center justify-between gap-1.5 text-[11px] text-slate-600 dark:text-slate-400'>
              <button
                type='button'
                onClick={() => {
                  setSidebarOpenMobile(false);
                  setIsCloudModalOpen(true);
                }}
                className='cursor-pointer inline-flex items-center gap-1.5 py-1 font-medium text-left hover:text-teal-800 dark:hover:text-teal-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded'
              >
                {cloudRuntimeState === 'synced' ? (
                  <>
                    <Cloud
                      className='w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-400'
                      aria-hidden='true'
                    />
                    <span>Tersimpan di Cloud &amp; Cache</span>
                  </>
                ) : cloudRuntimeState === 'syncing' ? (
                  <>
                    <Loader2
                      className='w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-400 animate-spin motion-reduce:animate-none'
                      aria-hidden='true'
                    />
                    <span>Menyimpan ke Cloud...</span>
                  </>
                ) : cloudRuntimeState === 'offline-fallback' ? (
                  <>
                    <CloudOff
                      className='w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400'
                      aria-hidden='true'
                    />
                    <span>Offline (Tersimpan di Cache)</span>
                  </>
                ) : (
                  <>
                    <HardDriveDownload
                      className='w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-400'
                      aria-hidden='true'
                    />
                    <span>DB Lokal — Klik untuk Cloud</span>
                  </>
                )}
              </button>

              {isCloudSyncConfigured(cloudSettings, serverCloudStatus) && (
                <button
                  type='button'
                  onClick={() =>
                    void runCloudReconcile({ silent: false })
                  }
                  disabled={cloudRuntimeState === 'syncing'}
                  aria-label='Sinkronkan dokumen dengan Cloud sekarang'
                  className='cursor-pointer p-1.5 rounded-lg text-slate-500 hover:text-teal-800 dark:text-slate-400 dark:hover:text-teal-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors'
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${cloudRuntimeState === 'syncing' ? 'animate-spin motion-reduce:animate-none' : ''}`}
                    aria-hidden='true'
                  />
                </button>
              )}
            </div>
            <div className='grid grid-cols-2 gap-1.5'>
              <button
                type='button'
                onClick={() => exportWorkspaceBackupJson(documents)}
                className='cursor-pointer inline-flex items-center justify-center gap-1 min-h-9 px-2.5 py-2 sm:py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors'
              >
                <FileJson className='w-3.5 h-3.5' aria-hidden='true' />
                <span>Backup JSON</span>
              </button>
              <button
                type='button'
                onClick={() => fileInputRef.current?.click()}
                className='cursor-pointer inline-flex items-center justify-center gap-1 min-h-9 px-2.5 py-2 sm:py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors'
              >
                <Upload className='w-3.5 h-3.5' aria-hidden='true' />
                <span>Impor JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type='file'
                accept='application/json,.json'
                onChange={handleImportBackupFile}
                className='hidden'
              />
            </div>
          </div>
        </aside>

        {/* Main Workspace Content */}
        <main className='flex-1 min-w-0 p-3 sm:p-6 lg:p-8 max-w-[1440px] mx-auto w-full space-y-3.5 sm:space-y-4'>
          {/* Instant Prompt-to-PRD Bar (Zero AI Selection Needed) */}
          <form
            onSubmit={handleQuickPromptSubmit}
            aria-label='Buat PRD Instan dari Prompt'
            className='no-print rounded-2xl border border-teal-200 dark:border-teal-900/70 bg-white dark:bg-slate-900 p-3 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5'
          >
            <div className='flex-1 flex items-center gap-2.5'>
              <Sparkles
                className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400 hidden sm:block ml-1'
                aria-hidden='true'
              />
              <label htmlFor='quick-prd-prompt' className='sr-only'>
                Ketik prompt untuk langsung membuat PRD dengan AI yang tersedia
              </label>
              <input
                id='quick-prd-prompt'
                type='text'
                value={quickPrompt}
                onChange={(e) =>
                  setQuickPrompt(capitalizeFirstChar(e.target.value))
                }
                disabled={isGenerating}
                placeholder='Ketik ide aplikasi di sini untuk langsung membuat PRD (otomatis memakai AI yang tersedia)...'
                className='w-full min-h-10 px-3 py-2 rounded-xl text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
              />
            </div>
            <div className='flex items-center gap-2 shrink-0'>
              <button
                type='submit'
                disabled={isGenerating || !quickPrompt.trim()}
                className='cursor-pointer flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-10 px-4 py-2 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
              >
                <Send className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                <span>Buat PRD Instan</span>
              </button>
              <button
                type='button'
                onClick={() => setIsWizardOpen(true)}
                disabled={isGenerating}
                className='cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-10 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors'
              >
                <Wand2 className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                <span>Form Detail</span>
              </button>
            </div>
          </form>

          {/* Status / Alert Banner */}
          {bannerMessage && (
            <div
              role={bannerMessage.type === 'error' ? 'alert' : 'status'}
              className={`no-print flex items-start justify-between gap-3 p-3.5 rounded-xl border text-xs font-medium ${
                bannerMessage.type === 'error'
                  ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
                  : 'bg-teal-50 dark:bg-teal-950/40 border-teal-300 dark:border-teal-800 text-teal-950 dark:text-teal-200'
              }`}
            >
              <div className='flex items-start gap-2'>
                {bannerMessage.type === 'error' ? (
                  <AlertCircle
                    className='w-4 h-4 shrink-0 mt-0.5'
                    aria-hidden='true'
                  />
                ) : (
                  <Sparkles
                    className='w-4 h-4 shrink-0 mt-0.5 text-teal-700 dark:text-teal-400'
                    aria-hidden='true'
                  />
                )}
                <span>{bannerMessage.text}</span>
              </div>
              <button
                type='button'
                onClick={() => setBannerMessage(null)}
                aria-label='Tutup pesan notifikasi'
                className='cursor-pointer p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10'
              >
                <X className='w-4 h-4' aria-hidden='true' />
              </button>
            </div>
          )}

          {isGenerating ? (
            <section
              role='status'
              aria-live='polite'
              aria-busy='true'
              className='no-print rounded-2xl border border-teal-200/80 dark:border-teal-900/70 bg-white dark:bg-slate-900 p-6 sm:p-10 lg:p-12 shadow-2xs'
            >
              <div className='max-w-xl mx-auto flex flex-col items-center text-center space-y-5'>
                <div className='relative flex items-center justify-center w-14 h-14 rounded-2xl bg-teal-50 dark:bg-teal-950/70 border border-teal-200 dark:border-teal-800/80 text-teal-700 dark:text-teal-300'>
                  <Loader2
                    className='w-7 h-7 animate-spin motion-reduce:animate-none'
                    aria-hidden='true'
                  />
                </div>

                <div className='space-y-2'>
                  <h2 className='text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100'>
                    {loadingMode === 'refine'
                      ? 'Sedang Memperbarui Dokumen Anda'
                      : 'Sedang Menyusun Dokumen Kebutuhan Produk'}
                  </h2>
                  <p className='text-xs sm:text-sm font-medium text-teal-800 dark:text-teal-300 leading-relaxed'>
                    {streamStatusLabel ||
                      'Sedang mempelajari kebutuhan produk dan menyiapkan kerangka dokumen...'}
                  </p>
                  <p className='text-xs text-slate-500 dark:text-slate-400 leading-relaxed'>
                    {loadingMode === 'refine'
                      ? 'Mohon tunggu sejenak. Hasil pembaruan dokumen akan langsung ditampilkan segera setelah proses selesai.'
                      : 'Mohon tunggu sejenak. Dokumen utuh yang telah tertata rapi akan langsung ditampilkan segera setelah proses penyusunan selesai.'}
                  </p>
                </div>

                {/* Step Progress Indicators */}
                <div className='w-full pt-1 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs'>
                  {LOADING_STEPS.map(({ step, label }) => {
                    const isCompleted = loadingPhase > step;
                    const isCurrent = loadingPhase === step;
                    return (
                      <div
                        key={step}
                        className={`flex items-center justify-center gap-2 px-3 py-2 rounded-xl border font-semibold transition-colors ${
                          isCurrent
                            ? 'border-teal-400 dark:border-teal-600 bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-200'
                            : isCompleted
                              ? 'border-teal-200 dark:border-teal-900 bg-teal-50/40 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {isCompleted ? (
                          <Check
                            className='w-3.5 h-3.5 shrink-0'
                            aria-hidden='true'
                          />
                        ) : isCurrent ? (
                          <Loader2
                            className='w-3.5 h-3.5 shrink-0 animate-spin motion-reduce:animate-none'
                            aria-hidden='true'
                          />
                        ) : (
                          <span
                            className='w-4 h-4 rounded-full border border-current inline-flex items-center justify-center text-[10px]'
                            aria-hidden='true'
                          >
                            {step}
                          </span>
                        )}
                        <span>{label}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Document Skeleton Preview */}
                <div
                  aria-hidden='true'
                  className='w-full pt-3 space-y-3 rounded-xl border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-950/50 p-4 text-left animate-pulse motion-reduce:animate-none'
                >
                  <div className='h-4 w-3/5 rounded-md bg-slate-200 dark:bg-slate-800' />
                  <div className='space-y-2 pt-1'>
                    <div className='h-2.5 w-full rounded bg-slate-200/80 dark:bg-slate-800/80' />
                    <div className='h-2.5 w-11/12 rounded bg-slate-200/80 dark:bg-slate-800/80' />
                    <div className='h-2.5 w-4/5 rounded bg-slate-200/80 dark:bg-slate-800/80' />
                  </div>
                </div>

                <button
                  type='button'
                  onClick={handleStopGeneration}
                  className='cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-800 dark:hover:bg-red-950/50 dark:hover:text-red-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
                >
                  <Square className='w-3 h-3 fill-current' aria-hidden='true' />
                  <span>Batalkan Penyusunan</span>
                </button>
              </div>
            </section>
          ) : (
            activeDoc && (
              <>
                {/* Document Metadata & View Mode Toolbar */}
                <div className='no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3'>
                  <div className='flex-1 min-w-0 space-y-1'>
                    <label htmlFor='active-doc-title' className='sr-only'>
                      Judul Dokumen PRD
                    </label>
                    <input
                      id='active-doc-title'
                      type='text'
                      value={activeDoc.title}
                      onChange={(e) => {
                        const nextTitle = capitalizeFirstChar(e.target.value);
                        updateDocumentById(activeDoc.id, (curr) => ({
                          ...curr,
                          title: nextTitle,
                          content: curr.content.trim()
                            ? syncDocumentTitleInMarkdown(
                                curr.content,
                                nextTitle,
                              )
                            : curr.content,
                          updatedAt: new Date().toISOString(),
                        }));
                      }}
                      className='w-full text-base sm:text-lg font-bold bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 rounded-lg px-1.5 -ml-1.5'
                    />
                    <div className='flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400'>
                      <span>
                        {wordStats.words} kata (~{wordStats.readMinutes} mnt
                        baca)
                      </span>

                      {activeDoc.modelUsed && (
                        <>
                          <span aria-hidden='true'>•</span>
                          <span className='font-mono text-[11px] text-teal-800 dark:text-teal-300 break-all sm:break-normal'>
                            {activeDoc.providerUsed}: {activeDoc.modelUsed}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* View Mode Tabs & Outline Toggles */}
                  <div className='w-full md:w-auto flex flex-wrap items-center justify-between md:justify-end gap-2'>
                    <div
                      role='group'
                      aria-label='Mode tampilan dokumen'
                      className='flex-1 sm:flex-initial grid grid-cols-2 md:inline-flex rounded-xl p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
                    >
                      <button
                        type='button'
                        onClick={() => setViewMode('preview')}
                        aria-pressed={viewMode === 'preview'}
                        className={`cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-8 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          viewMode === 'preview'
                            ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <BookOpen className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                        <span>Preview</span>
                      </button>

                      <button
                        type='button'
                        onClick={() => setViewMode('split')}
                        aria-pressed={viewMode === 'split'}
                        className={`cursor-pointer hidden md:inline-flex items-center justify-center gap-1.5 min-h-8 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          viewMode === 'split'
                            ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <Columns2 className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                        <span>Split</span>
                      </button>

                      <button
                        type='button'
                        onClick={() => setViewMode('editor')}
                        aria-pressed={viewMode === 'editor'}
                        className={`cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-8 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          viewMode === 'editor'
                            ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <PenSquare className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                        <span>Editor</span>
                      </button>
                    </div>

                    {viewMode === 'preview' && tocHeadings.length > 0 && (
                      <>
                        {/* Mobile & Tablet Collapsible Outline Toggle */}
                        <button
                          type='button'
                          onClick={() => setShowMobileOutline((prev) => !prev)}
                          aria-expanded={showMobileOutline}
                          aria-label='Tampilkan atau sembunyikan Daftar Isi'
                          className={`cursor-pointer xl:hidden inline-flex items-center justify-center gap-1.5 min-h-10 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                            showMobileOutline
                              ? 'border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <ListTree className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                          <span>Daftar Isi ({tocHeadings.length})</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                              showMobileOutline ? 'rotate-180' : ''
                            }`}
                            aria-hidden='true'
                          />
                        </button>

                        {/* Wide Desktop Sticky Outline Toggle */}
                        <button
                          type='button'
                          onClick={() => setShowOutline((prev) => !prev)}
                          aria-pressed={showOutline}
                          aria-label='Tampilkan atau sembunyikan Daftar Isi'
                          className={`cursor-pointer hidden xl:inline-flex items-center gap-1.5 min-h-10 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            showOutline
                              ? 'border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <ListTree className='w-3.5 h-3.5' aria-hidden='true' />
                          <span>Outline</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Mobile & Tablet Collapsible Table of Contents */}
                {viewMode === 'preview' &&
                  showMobileOutline &&
                  tocHeadings.length > 0 && (
                    <nav
                      aria-label='Daftar Isi Dokumen PRD Mobile'
                      className='no-print xl:hidden rounded-2xl border border-teal-200 dark:border-teal-900/70 bg-white dark:bg-slate-900 p-3.5 max-h-64 overflow-y-auto shadow-2xs'
                    >
                      <div className='flex items-center justify-between gap-2 mb-2'>
                        <h4 className='text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300'>
                          Daftar Isi PRD
                        </h4>
                        <button
                          type='button'
                          onClick={() => setShowMobileOutline(false)}
                          className='cursor-pointer text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 px-2 py-1 rounded-md'
                        >
                          Tutup
                        </button>
                      </div>
                      <ul className='space-y-1 text-xs'>
                        {tocHeadings.map((h, index) => (
                          <li
                            key={`mobile-${h.id}-${index}`}
                            className={h.level === 3 ? 'pl-3.5' : ''}
                          >
                            <a
                              href={`#${h.id}`}
                              onClick={() => setShowMobileOutline(false)}
                              className='block py-1.5 px-2 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 hover:text-teal-800 dark:hover:text-teal-300 line-clamp-2 transition-colors'
                            >
                              {h.text}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </nav>
                  )}

                {/* AI Co-Pilot Refine Bar */}
                <AiRefineBar
                  documentId={activeDoc.id}
                  documentTitle={activeDoc.title}
                  documentSummary={activeDoc.summary}
                  documentContent={activeDoc.content}
                  isGenerating={isGenerating}
                  hasActiveApiKey={hasActiveApiKey}
                  aiSettings={aiSettings}
                  serverAiKeys={serverAiKeys}
                  cachedModels={cachedModels}
                  onUpdateCachedModels={handleUpdateCachedModels}
                  autoSuggestNonce={copilotAutoSuggestNonce}
                  resetEpoch={copilotResetEpoch}
                  onStopGeneration={handleStopGeneration}
                  onRunRefine={handleRunRefine}
                  history={activeDoc.history ?? []}
                  onRestoreVersion={handleRestoreVersion}
                />

                {/* Editor & Preview Grid */}
                <div className='flex gap-4 sm:gap-5 items-start'>
                  <div
                    className={`flex-1 min-w-0 grid gap-4 sm:gap-5 ${
                      viewMode === 'split'
                        ? 'grid-cols-1 md:grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    {/* Markdown Editor Pane */}
                    {(viewMode === 'editor' || viewMode === 'split') && (
                      <div className='no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden min-h-[420px] sm:min-h-[600px]'>
                        <div className='flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800'>
                          <span className='text-xs font-semibold text-slate-700 dark:text-slate-300'>
                            Markdown Editor
                          </span>
                          <div className='flex flex-wrap gap-1.5 sm:gap-1'>
                            <button
                              type='button'
                              onClick={() =>
                                updateDocumentById(activeDoc.id, (curr) => {
                                  const tidied = normalizePrdMarkdown(
                                    curr.content,
                                  );
                                  return {
                                    ...curr,
                                    content: tidied,
                                    title: extractTitleFromMarkdown(
                                      tidied,
                                      curr.title,
                                    ),
                                    updatedAt: new Date().toISOString(),
                                  };
                                })
                              }
                              className='cursor-pointer px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-md text-[11px] font-semibold bg-teal-50 dark:bg-teal-950/60 border border-teal-300/70 dark:border-teal-800 text-teal-900 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors'
                            >
                              Rapikan Penomoran
                            </button>
                            {QUICK_EDITOR_SNIPPETS.map((item) => (
                              <button
                                key={item.label}
                                type='button'
                                onClick={() =>
                                  updateDocumentById(activeDoc.id, (curr) => ({
                                    ...curr,
                                    content: `${curr.content.trimEnd()}\n${item.snippet}`,
                                    updatedAt: new Date().toISOString(),
                                  }))
                                }
                                className='cursor-pointer px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-md text-[11px] font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 transition-colors'
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <label
                          htmlFor='prd-markdown-textarea'
                          className='sr-only'
                        >
                          Isi Markdown Dokumen PRD
                        </label>
                        <textarea
                          id='prd-markdown-textarea'
                          value={activeDoc.content}
                          onChange={(e) =>
                            updateDocumentById(activeDoc.id, (curr) => ({
                              ...curr,
                              content: e.target.value,
                              title: extractTitleFromMarkdown(
                                e.target.value,
                                curr.title,
                              ),
                              updatedAt: new Date().toISOString(),
                            }))
                          }
                          spellCheck={false}
                          className='flex-1 w-full p-3.5 sm:p-5 text-xs sm:text-sm font-mono leading-relaxed bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 resize-y min-h-[380px] sm:min-h-[560px] focus:outline-none'
                        />
                      </div>
                    )}

                    {/* Rendered PRD Preview Pane */}
                    {(viewMode === 'preview' || viewMode === 'split') && (
                      <div className='rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8 lg:p-10 min-h-[360px] sm:min-h-[600px] overflow-x-auto'>
                        <PrdMarkdownPreview
                          markdown={activeDoc.content}
                          documentTitle={activeDoc.title}
                          reasoningContent={activeDoc.reasoningLog}
                          isThinking={isThinkingStream}
                          isGenerating={isGenerating}
                          streamStatusLabel={streamStatusLabel}
                        />
                      </div>
                    )}
                  </div>

                  {/* Sticky Outline / Table of Contents */}
                  {viewMode === 'preview' &&
                    showOutline &&
                    tocHeadings.length > 0 && (
                      <nav
                        aria-label='Daftar Isi Dokumen PRD'
                        className='no-print hidden xl:block sticky top-24 w-64 shrink-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 max-h-[calc(100vh-7.5rem)] overflow-y-auto'
                      >
                        <h4 className='text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3'>
                          Daftar Isi PRD
                        </h4>
                        <ul className='space-y-1.5 text-xs'>
                          {tocHeadings.map((h, index) => (
                            <li
                              key={`${h.id}-${index}`}
                              className={h.level === 3 ? 'pl-3.5' : ''}
                            >
                              <a
                                href={`#${h.id}`}
                                className='block py-1 text-slate-700 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 line-clamp-2 transition-colors'
                              >
                                {h.text}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </nav>
                    )}
                </div>
              </>
            )
          )}
        </main>
      </div>

      {/* Modals */}
      <AppAccessModal
        isOpen={isAppAccessModalOpen}
        onClose={() => setIsAppAccessModalOpen(false)}
        accessGranted={appAccessGranted}
        activeProviderCount={activeServerAiProviderCount}
        cloudConfigured={serverCloudStatus.configuredOnServer}
        onVerifyAccessCode={handleVerifyAppAccessCode}
        onRevokeAccessCode={handleRevokeAppAccessCode}
      />

      <AiSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={aiSettings}
        onChangeSettings={setAiSettings}
        cachedModels={cachedModels}
        onUpdateCachedModels={handleUpdateCachedModels}
        serverAiKeys={serverAiKeys}
      />

      <AiGeneratorModal
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
        settings={aiSettings}
        onOpenAiSettings={() => {
          setIsWizardOpen(false);
          setIsSettingsOpen(true);
        }}
        onGenerate={handleWizardGenerate}
        serverAiKeys={serverAiKeys}
        cachedModels={cachedModels}
        onUpdateCachedModels={handleUpdateCachedModels}
      />

      <CloudSyncModal
        isOpen={isCloudModalOpen}
        onClose={() => setIsCloudModalOpen(false)}
        settings={cloudSettings}
        serverStatus={serverCloudStatus}
        runtimeState={cloudRuntimeState}
        errorMessage={cloudErrorMsg}
        lastSyncedAt={lastCloudSyncedAt}
        documentCount={documents.length}
        onApplySettingsAndSync={handleApplyCloudSettingsAndSync}
        onManualSyncNow={() =>
          runCloudReconcile({ silent: false, throwOnError: true })
        }
        onForceUploadLocalToCloud={handleForceUploadLocalToCloud}
      />
    </div>
  );
}
