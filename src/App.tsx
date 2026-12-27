import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  CircleCheck,
  CircleHelp,
  ClipboardList,
  Clock,
  Cloud,
  CloudOff,
  Columns2,
  Copy,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  HardDrive,
  History,
  Layers,
  Lightbulb,
  ListChecks,
  ListOrdered,
  ListTree,
  Loader2,
  Lock,
  Menu,
  Moon,
  PenLine,
  PencilRuler,
  Plus,
  Printer,
  RefreshCw,
  ScanSearch,
  Search,
  Settings2,
  Share,
  ShieldCheck,
  Square,
  Sun,
  Trash2,
  Type,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react';
import { AI_PROVIDERS } from './config/aiProviders';
import { AiGeneratorModal } from './components/AiGeneratorModal';
import { AiRefineBar } from './components/AiRefineBar';
import { AiSettingsModal } from './components/AiSettingsModal';
import { AppAccessModal } from './components/AppAccessModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import { LogoMark } from './components/LogoMark';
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
  registerDirectWorkspacePinLock,
  shouldUseServerProxy,
  verifyDirectWorkspacePinLock,
  WorkspacePinValidationError,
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

const VIEW_MODES: Array<{ mode: ViewMode; label: string; Icon: LucideIcon }> = [
  { mode: 'preview', label: 'Baca', Icon: BookOpen },
  { mode: 'split', label: 'Berdampingan', Icon: Columns2 },
  { mode: 'editor', label: 'Tulis', Icon: PenLine },
];

const INITIAL_LOADING_DURATION_MS = 5000;

const LOADING_STEPS: Array<{
  step: 1 | 2 | 3;
  label: string;
  Icon: LucideIcon;
}> = [
  { step: 1, label: 'Memahami kebutuhan', Icon: ScanSearch },
  { step: 2, label: 'Menyusun spesifikasi', Icon: PencilRuler },
  { step: 3, label: 'Merapikan dokumen', Icon: ListChecks },
];

const QUICK_EDITOR_SNIPPETS = [
  {
    label: 'Kebutuhan',
    Icon: ClipboardList,
    snippet: `\n### Alur Kerja & Kebutuhan Baru\n- **Kebutuhan (REQ-XX):** [hasil yang diwajibkan untuk pelaku tertentu]\n- **Aturan & Validasi:** [batas izin, pengecualian, dan perilaku saat gagal]\n\n**Kriteria Penerimaan Teramati:**\n- Alur normal: [hasil yang dapat diamati pengguna/sistem]\n- Alur gagal: [respons kesalahan & status data yang aman]\n`,
  },
  {
    label: 'Keputusan terbuka',
    Icon: CircleHelp,
    snippet: `\n| Keputusan Terbuka | Pemilik | Alasan Penting | Rekomendasi |\n| :--- | :--- | :--- | :--- |\n| [Poin belum diputus] | [Nama/Peran] | [Dampak ke scope/rilis] | [Usulan berbasis bukti] |\n`,
  },
  {
    label: 'Tugas',
    Icon: ListChecks,
    snippet: `\n| ID Tugas | Outcome Terverifikasi | Dependensi (` + '`depends_on`' + `) | Bukti Selesai |\n| :--- | :--- | :--- | :--- |\n| **T-01** | [Perilaku/hasil yang dapat dibuktikan mandiri] | - | [Hasil uji / verifikasi teramati] |\n`,
  },
];

/** Warna penanda dokumen di panel kiri: tetap sama selama id-nya sama. */
function hueOf(id: string): number {
  let sum = 0;
  for (const char of id) sum += char.charCodeAt(0);
  return sum % 4;
}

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
  const [showOutline, setShowOutline] = useState(
    () => window.innerWidth >= 1024,
  );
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
      root.style.backgroundColor = '#0e1822';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
      root.style.backgroundColor = '#e6ebf0';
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
      // Memudar dulu, lalu dilepas dari halaman.
      const splash = document.getElementById('prd-boot-splash');
      splash?.classList.add('is-leaving');
      window.setTimeout(() => splash?.remove(), 600);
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
    preserveStateOnPinError?: boolean;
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
    const prevRuntimeState = cloudRuntimeState;
    const prevErrorMsg = cloudErrorMsg;
    syncInFlightRef.current = true;
    setCloudRuntimeState('syncing');
    setCloudErrorMsg(null);

    try {
      const wsSig = buildWorkspaceSignature(effSettings);
      const preferServerProxy = shouldUseServerProxy(
        effSettings,
        effServerStatus,
      );
      const directMetaCheck = await verifyDirectWorkspacePinLock(effSettings, {
        preferServerProxy,
      });
      if (resetEpoch !== workspaceResetEpochRef.current) return;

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

      if (
        !preferServerProxy &&
        !directMetaCheck.hasExistingMeta &&
        (remote.documents.length > 0 || reconciled.documentsToUpload.length > 0)
      ) {
        await registerDirectWorkspacePinLock(effSettings, {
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
      if (
        err instanceof WorkspacePinValidationError &&
        params?.preserveStateOnPinError
      ) {
        setCloudRuntimeState(prevRuntimeState);
        setCloudErrorMsg(prevErrorMsg);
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

  // Warna tiap bab, sama dengan urutan warna judul di dalam dokumen.
  const tocHues = useMemo(() => {
    let chapter = -1;
    return tocHeadings.map((h) => {
      if (h.level === 2) chapter += 1;
      return Math.max(chapter, 0) % 4;
    });
  }, [tocHeadings]);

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
      setShowExportMenu(false);
      setBannerMessage({ type: 'info', text: 'Teks Markdown tersalin.' });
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
    if (!isCloudSyncConfigured(nextSettings, serverCloudStatusRef.current)) {
      cloudSettingsRef.current = nextSettings;
      setCloudSettings(nextSettings);
      saveCloudSyncSettings(nextSettings);
      setCloudRuntimeState('local-only');
      setCloudErrorMsg(null);
      return;
    }

    // Validate Workspace ID + PIN & reconcile BEFORE overwriting saved cloud settings,
    // so a wrong/missing/unexpected PIN never corrupts the active working configuration.
    await runCloudReconcile({
      overrideSettings: nextSettings,
      silent: false,
      throwOnError: true,
      preserveStateOnPinError: true,
    });
    cloudSettingsRef.current = nextSettings;
    setCloudSettings(nextSettings);
    saveCloudSyncSettings(nextSettings);
  };

  const handleForceUploadLocalToCloud = async (
    targetSettings: CloudSyncSettings,
  ) => {
    if (!isCloudSyncConfigured(targetSettings, serverCloudStatusRef.current)) {
      throw new Error(
        'Konfigurasi Database Cloud belum lengkap. Hubungkan Vercel Storage atau isi URL & Anon Key Supabase terlebih dahulu.',
      );
    }

    const resetEpoch = workspaceResetEpochRef.current;
    const prevRuntimeState = cloudRuntimeState;
    const prevErrorMsg = cloudErrorMsg;
    setCloudRuntimeState('syncing');
    try {
      const preferServerProxy = shouldUseServerProxy(
        targetSettings,
        serverCloudStatusRef.current,
      );
      const directMetaCheck = await verifyDirectWorkspacePinLock(
        targetSettings,
        { preferServerProxy },
      );
      if (resetEpoch !== workspaceResetEpochRef.current) return;

      const currentDocs = documentsRef.current;
      const { syncedAt } = await pushCloudDocuments(
        targetSettings,
        currentDocs,
        { preferServerProxy },
      );
      if (resetEpoch !== workspaceResetEpochRef.current) return;

      if (!preferServerProxy && !directMetaCheck.hasExistingMeta && currentDocs.length > 0) {
        await registerDirectWorkspacePinLock(targetSettings, {
          preferServerProxy,
        });
      }

      cloudSettingsRef.current = targetSettings;
      setCloudSettings(targetSettings);
      saveCloudSyncSettings(targetSettings);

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
      if (err instanceof WorkspacePinValidationError) {
        setCloudRuntimeState(prevRuntimeState);
        setCloudErrorMsg(prevErrorMsg);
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

  const isCloudBusy =
    cloudRuntimeState === 'syncing' || cloudRuntimeState === 'checking';
  const isCloudOff = cloudRuntimeState === 'offline-fallback';
  const CloudStatusIcon = isCloudBusy
    ? Loader2
    : cloudRuntimeState === 'synced'
      ? Cloud
      : isCloudOff
        ? CloudOff
        : cloudRuntimeState === 'error'
          ? AlertCircle
          : HardDrive;
  const cloudStatusLabel = {
    checking: 'Memeriksa cloud...',
    syncing: 'Menyimpan...',
    synced: 'Tersimpan di cloud',
    'offline-fallback': 'Offline, tersimpan lokal',
    error: 'Cloud bermasalah',
    'local-only': 'Tersimpan di browser',
  }[cloudRuntimeState];
  const aiStatusLabel = !hasActiveApiKey
    ? 'Atur AI'
    : aiSettings.autoRoute
      ? isSyncingModelsBg && availableCandidates.length === 0
        ? 'Memuat model AI...'
        : 'AI otomatis'
      : `${activeProviderConfig.shortName}: ${(activeModelId || availableCandidates[0]?.modelId || 'pilih model').split('/').pop()}`;
  if (isInitialBooting) {
    const bootStatus = !serverCheckDone
      ? 'Memeriksa layanan AI'
      : isCloudBusy
        ? 'Menyinkronkan dokumen'
        : 'Menyiapkan ruang kerja';
    return (
      <div
        key='boot'
        role='status'
        aria-live='polite'
        aria-busy='true'
        aria-label='Memuat PRD Studio AI...'
        className='prd-boot-shell'
      >
        <p className='prd-boot-status'>{bootStatus}</p>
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
        <p className='prd-boot-pct' aria-hidden='true'>
          {bootProgress}%
        </p>
      </div>
    );
  }

  const isReading = viewMode === 'preview';
  const docStats: Array<{ label: string; value: string; Icon: LucideIcon }> = [
    {
      label: 'kata',
      value: wordStats.words.toLocaleString('id-ID'),
      Icon: Type,
    },
    {
      label: 'menit baca',
      value: wordStats.words > 0 ? String(wordStats.readMinutes) : '0',
      Icon: Clock,
    },
    {
      label: 'bab',
      value: String(tocHeadings.filter((h) => h.level === 2).length),
      Icon: Layers,
    },
    {
      label: 'versi lama',
      value: String(activeDoc?.history?.length ?? 0),
      Icon: History,
    },
  ];
  const isOutlineVisible =
    isReading && showOutline && tocHeadings.length > 0;
  const isAccessLocked = appAccessRequired && !appAccessGranted;
  const accessStatusLabel = isAccessLocked
    ? 'Buka akses'
    : appAccessRequired
      ? 'Akses server aktif'
      : 'Kode akses';

  return (
    <div className='desk-glow min-h-screen bg-desk text-ink'>
      {/* Mobile Backdrop */}
      {sidebarOpenMobile && (
        <div
          onClick={() => setSidebarOpenMobile(false)}
          className='no-print fixed inset-0 z-40 bg-black/50 lg:hidden'
        />
      )}

      <header className='no-print sticky top-0 z-30 h-16 px-3 sm:px-5 flex items-center gap-1 sm:gap-2 bg-side flow text-side-ink'>
        <button
          type='button'
          onClick={() => setSidebarOpenMobile((prev) => !prev)}
          aria-expanded={sidebarOpenMobile}
          aria-label='Buka daftar dokumen PRD'
          className='btn-side lg:hidden w-10 px-0'
        >
          <Menu className='w-5 h-5' aria-hidden='true' />
        </button>
        <span className='flex items-center gap-2.5 min-w-0 sm:text-lg font-bold tracking-tight whitespace-nowrap'>
          <LogoMark className='hidden min-[400px]:block w-6 h-7 shrink-0' />
          PRD Studio AI
        </span>

        <div className='flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto'>
          <button
            type='button'
            onClick={() => setIsAppAccessModalOpen(true)}
            aria-label={`Kode akses server. Status: ${accessStatusLabel}`}
            title={accessStatusLabel}
            className={`btn-status ${isAccessLocked ? 'is-warn' : ''}`}
          >
            {isAccessLocked ? (
              <Lock className='w-4 h-4 shrink-0' aria-hidden='true' />
            ) : (
              <ShieldCheck className='w-4 h-4 shrink-0' aria-hidden='true' />
            )}
            <span className='hidden lg:inline'>
              {accessStatusLabel}
            </span>
          </button>

          <button
            type='button'
            onClick={() => setIsCloudModalOpen(true)}
            aria-label={`Pengaturan penyimpanan. Status: ${cloudStatusLabel}`}
            title={cloudStatusLabel}
            className={`btn-status ${
              cloudRuntimeState === 'error'
                ? 'is-danger'
                : isCloudOff
                  ? 'is-warn'
                  : ''
            }`}
          >
            <CloudStatusIcon
              className={`w-4 h-4 shrink-0 ${isCloudBusy ? 'animate-spin motion-reduce:animate-none' : ''}`}
              aria-hidden='true'
            />
            <span className='hidden lg:inline'>
              {cloudStatusLabel}
            </span>
          </button>

          <button
            type='button'
            onClick={() => setIsSettingsOpen(true)}
            aria-label={`Pengaturan AI. Status: ${aiStatusLabel}`}
            title={aiStatusLabel}
            className={`btn-status ${hasActiveApiKey ? '' : 'is-warn'}`}
          >
            <Settings2 className='w-4 h-4 shrink-0' aria-hidden='true' />
            <span className='hidden lg:inline truncate max-w-48'>
              {aiStatusLabel}
            </span>
          </button>

          <button
            type='button'
            disabled={isGenerating}
            onClick={() => setIsWizardOpen(true)}
            className='btn hidden lg:inline-flex bg-side-ink text-side hover:opacity-85'
          >
            <FilePlus2 className='w-4 h-4 shrink-0' aria-hidden='true' />
            PRD baru
          </button>

          <button
            type='button'
            onClick={() =>
              setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
            }
            aria-label={
              theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'
            }
            className='btn-side w-10 px-0'
          >
            {theme === 'dark' ? (
              <Sun className='w-4 h-4' aria-hidden='true' />
            ) : (
              <Moon className='w-4 h-4' aria-hidden='true' />
            )}
          </button>
        </div>
      </header>

      <div className='flex'>
        {/* Daftar dokumen */}
        <aside
          aria-label='Daftar Dokumen PRD Tersimpan'
          className={`no-print fixed inset-y-0 left-0 z-50 h-[100dvh] w-[min(19rem,86vw)] lg:sticky lg:top-16 lg:z-10 lg:h-[calc(100vh-4rem)] lg:w-72 shrink-0 bg-panel border-r border-rule flex flex-col transition-[translate,visibility] duration-200 ${
            sidebarOpenMobile
              ? 'translate-x-0'
              : 'invisible -translate-x-full lg:visible lg:translate-x-0'
          }`}
        >
          <div className='p-4 space-y-3 border-b border-rule'>
            <div className='flex items-center gap-1'>
              <h2 className='mr-auto font-bold'>
                Dokumen{' '}
                <span className='font-normal text-soft tabular-nums'>
                  {documents.length}
                </span>
              </h2>
              <button
                type='button'
                disabled={isGenerating}
                onClick={handleCreateBlankPrd}
                className='btn-quiet px-2.5 text-pen'
              >
                <Plus className='w-4 h-4 shrink-0' aria-hidden='true' />
                Kosong
              </button>
              <button
                type='button'
                onClick={() => setSidebarOpenMobile(false)}
                aria-label='Tutup daftar dokumen PRD'
                className='btn-quiet lg:hidden w-10 px-0'
              >
                <X className='w-5 h-5' aria-hidden='true' />
              </button>
            </div>

            <button
              type='button'
              disabled={isGenerating}
              onClick={() => {
                setSidebarOpenMobile(false);
                setIsWizardOpen(true);
              }}
              className='btn-primary w-full lg:hidden'
            >
              <FilePlus2 className='w-4 h-4 shrink-0' aria-hidden='true' />
              PRD baru
            </button>

            <div className='relative'>
              <Search
                className='w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-soft'
                aria-hidden='true'
              />
              <input
                type='search'
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder='Cari dokumen'
                aria-label='Cari dokumen PRD'
                className='w-full min-h-10 pl-9 pr-3 rounded-md text-sm bg-paper border border-rule placeholder:text-soft'
              />
            </div>
          </div>

          {/* Document List */}
          <ul className='flex-1 overflow-y-auto p-3 space-y-1.5'>
            {filteredDocs.length === 0 && (
              <li className='px-3 py-2 text-sm text-soft'>
                Tidak ada dokumen yang memuat “{searchQuery.trim()}”.
              </li>
            )}
            {filteredDocs.map((doc) => {
              const isSelected = activeDoc?.id === doc.id;
              const actionClass =
                'cursor-pointer w-9 h-9 inline-flex items-center justify-center rounded text-soft hover:text-ink hover:bg-hover disabled:cursor-not-allowed';
              return (
                <li
                  key={doc.id}
                  className={`hue-${hueOf(doc.id)} group flex items-start rounded-md border border-l-4 border-l-hue transition-colors ${
                    isSelected
                      ? 'border-hue bg-hue-tint'
                      : 'border-rule bg-paper hover:border-hue'
                  } ${isGenerating ? 'opacity-60' : ''}`}
                >
                  <button
                    type='button'
                    disabled={isGenerating}
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => {
                      setActiveDocId(doc.id);
                      setSidebarOpenMobile(false);
                    }}
                    className='cursor-pointer disabled:cursor-not-allowed flex-1 min-w-0 flex items-start gap-3 p-3 text-left rounded-lg'
                  >
                    <FileText
                      className='w-4 h-4 mt-0.5 shrink-0 text-hue'
                      aria-hidden='true'
                    />
                    <span className='min-w-0'>
                      <span
                        className={`block text-[0.9375rem] leading-snug line-clamp-2 ${isSelected ? 'font-semibold' : ''}`}
                      >
                        {doc.title}
                      </span>
                      <span className='block mt-0.5 text-sm text-soft'>
                        {new Date(doc.updatedAt).toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'long',
                        })}
                      </span>
                    </span>
                  </button>
                  <div
                    className={`flex flex-col shrink-0 pt-1.5 pr-1.5 transition-opacity ${
                      isSelected
                        ? ''
                        : 'lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100'
                    }`}
                  >
                    <button
                      type='button'
                      disabled={isGenerating}
                      onClick={() => handleDuplicateDoc(doc)}
                      aria-label={`Duplikasi ${doc.title}`}
                      title='Duplikasi'
                      className={actionClass}
                    >
                      <Copy className='w-4 h-4' aria-hidden='true' />
                    </button>
                    <button
                      type='button'
                      disabled={isGenerating}
                      onClick={() => handleDeleteDoc(doc)}
                      aria-label={`Hapus ${doc.title}`}
                      title='Hapus'
                      className={actionClass}
                    >
                      <Trash2 className='w-4 h-4' aria-hidden='true' />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Backup */}
          <div className='p-3 border-t border-rule flex items-center'>
            <button
              type='button'
              onClick={() => exportWorkspaceBackupJson(documents)}
              className='btn-quiet px-2.5'
            >
              <Download className='w-4 h-4 shrink-0' aria-hidden='true' />
              Cadangkan
            </button>
            <button
              type='button'
              onClick={() => fileInputRef.current?.click()}
              className='btn-quiet px-2.5'
            >
              <Upload className='w-4 h-4 shrink-0' aria-hidden='true' />
              Pulihkan
            </button>
            <input
              ref={fileInputRef}
              type='file'
              accept='application/json,.json'
              onChange={handleImportBackupFile}
              className='hidden'
            />
            {isCloudSyncConfigured(cloudSettings, serverCloudStatus) && (
              <button
                type='button'
                onClick={() => void runCloudReconcile({ silent: false })}
                disabled={cloudRuntimeState === 'syncing'}
                aria-label='Sinkronkan dokumen dengan Cloud sekarang'
                title='Sinkronkan sekarang'
                className='btn-quiet ml-auto w-10 px-0'
              >
                <RefreshCw
                  className={`w-4 h-4 ${cloudRuntimeState === 'syncing' ? 'animate-spin motion-reduce:animate-none' : ''}`}
                  aria-hidden='true'
                />
              </button>
            )}
          </div>
        </aside>

        <div className='flex-1 min-w-0'>
          <main className='px-3 sm:px-6 lg:px-8 pt-4 lg:pt-6 pb-12 max-w-[92rem]'>
            {!isGenerating && (
              <form
                onSubmit={handleQuickPromptSubmit}
                aria-label='Buat PRD Instan dari Prompt'
                className='hue-1 no-print card bg-hue-tint border-hue-rule mb-5 p-2.5 flex items-center gap-2.5'
              >
                <label htmlFor='quick-prd-prompt' className='sr-only'>
                  Ide aplikasi untuk dibuatkan PRD
                </label>
                <span className='icon-tile hidden sm:inline-flex w-11 h-11'>
                  <Lightbulb className='w-5 h-5' aria-hidden='true' />
                </span>
                <input
                  id='quick-prd-prompt'
                  type='text'
                  value={quickPrompt}
                  onChange={(e) =>
                    setQuickPrompt(capitalizeFirstChar(e.target.value))
                  }
                  disabled={isGenerating}
                  placeholder='Tulis ide aplikasi, misalnya kasir untuk warung kopi'
                  className='flex-1 min-w-0 min-h-11 px-3.5 rounded-md text-base sm:text-[0.9375rem] bg-paper border border-hue-rule placeholder:text-soft'
                />
                <button
                  type='submit'
                  disabled={isGenerating || !quickPrompt.trim()}
                  className='btn min-h-11 bg-hue text-on-hue hover:bg-hue-ink'
                >
                  <FilePlus2 className='w-4 h-4 shrink-0' aria-hidden='true' />
                  Buat PRD
                </button>
              </form>
            )}

            {/* Status / Alert Banner */}
            {bannerMessage && (
              <div
                role={bannerMessage.type === 'error' ? 'alert' : 'status'}
                className={`no-print mb-5 flex items-start justify-between gap-3 pl-4 pr-2 py-2 rounded-lg border text-[0.9375rem] ${
                  bannerMessage.type === 'error'
                    ? 'bg-danger-bg border-danger-rule text-danger-ink'
                    : 'bg-note border-note-rule text-note-ink'
                }`}
              >
                <span className='py-1 flex items-start gap-2.5'>
                  {bannerMessage.type === 'error' ? (
                    <AlertCircle
                      className='w-5 h-5 shrink-0 mt-0.5'
                      aria-hidden='true'
                    />
                  ) : (
                    <CircleCheck
                      className='w-5 h-5 shrink-0 mt-0.5'
                      aria-hidden='true'
                    />
                  )}
                  {bannerMessage.text}
                </span>
                <button
                  type='button'
                  onClick={() => setBannerMessage(null)}
                  aria-label='Tutup pesan notifikasi'
                  className='cursor-pointer shrink-0 w-8 h-8 inline-flex items-center justify-center rounded hover:bg-black/10'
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
                className='no-print bg-side flow text-side-ink rounded-lg px-5 py-8 sm:px-12 sm:py-14 min-h-[70vh] shadow-xl shadow-black/20'
              >
                <h2 className='text-3xl font-bold tracking-tight'>
                  {loadingMode === 'refine'
                    ? 'Memperbarui dokumen'
                    : 'Menyusun PRD'}
                </h2>
                <p className='mt-2 max-w-xl text-side-soft'>
                  {streamStatusLabel ||
                    'Sedang mempelajari kebutuhan produk dan menyiapkan kerangka dokumen...'}
                </p>

                {/* Alur kerja: tiap tahap tersambung garis ke tahap berikutnya */}
                <ol className='dark mt-10 grid md:grid-cols-3 gap-8 max-w-4xl'>
                  {LOADING_STEPS.map(({ step, label, Icon }) => {
                    const isCompleted = loadingPhase > step;
                    const isCurrent = loadingPhase === step;
                    return (
                      <li
                        key={step}
                        aria-current={isCurrent ? 'step' : undefined}
                        className={`hue-${step} relative rounded-lg border-2 p-5 ${
                          isCurrent || isCompleted
                            ? 'border-hue bg-hue-tint shadow-lg shadow-black/30'
                            : 'border-side-edge bg-side text-side-soft'
                        }`}
                      >
                        {step > 1 && (
                          <span
                            aria-hidden='true'
                            className={`absolute left-8 -top-8 h-8 border-l-2 md:left-auto md:right-full md:top-1/2 md:h-0 md:w-8 md:border-l-0 md:border-t-2 ${
                              loadingPhase >= step
                                ? 'border-hue'
                                : 'border-side-edge border-dashed'
                            }`}
                          />
                        )}
                        <div className='flex items-center justify-between'>
                          <Icon className='w-7 h-7 text-hue' aria-hidden='true' />
                          {isCompleted ? (
                            <CircleCheck className='w-5 h-5' aria-hidden='true' />
                          ) : (
                            isCurrent && (
                              <Loader2
                                className='w-5 h-5 animate-spin motion-reduce:animate-none'
                                aria-hidden='true'
                              />
                            )
                          )}
                        </div>
                        <p className='mt-5 font-bold'>{label}</p>
                        <p className='text-sm text-side-soft'>
                          {isCompleted
                            ? 'Selesai'
                            : isCurrent
                              ? 'Sedang berjalan'
                              : 'Menunggu'}
                        </p>
                      </li>
                    );
                  })}
                </ol>

                <button
                  type='button'
                  onClick={handleStopGeneration}
                  className='btn-side mt-10 border-white/30 bg-white/10'
                >
                  <Square className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
                  Batalkan
                </button>
              </section>
            ) : (
              activeDoc && (
                <>
                  {/* Judul dan mode tampilan */}
                  <div className='no-print card relative z-10 mb-5 p-4 sm:p-5'>
                    <div className='flex flex-col min-[1360px]:flex-row min-[1360px]:items-center justify-between gap-x-6 gap-y-3'>
                      <div className='flex-1 min-w-0'>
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
                          className='w-full text-lg font-bold bg-transparent text-ellipsis rounded-sm focus:outline-2 focus:outline-offset-4 focus:outline-pen'
                        />
                        <p className='text-sm text-soft break-words'>
                          {activeDoc.modelUsed
                            ? `Disusun dengan ${activeDoc.modelUsed.split('/').pop()} (${activeDoc.providerUsed})`
                            : 'Ditulis manual'}
                        </p>
                      </div>

                      <div className='flex flex-wrap items-center gap-2 shrink-0'>
                        <div
                          role='group'
                          aria-label='Mode tampilan dokumen'
                          className='flex rounded-md border border-edge overflow-hidden divide-x divide-edge'
                        >
                          {VIEW_MODES.map(({ mode, label, Icon }) => (
                            <button
                              key={mode}
                              type='button'
                              onClick={() => setViewMode(mode)}
                              aria-pressed={viewMode === mode}
                              className={`cursor-pointer items-center gap-1.5 min-h-10 px-2.5 sm:px-3.5 text-sm font-semibold -outline-offset-2 ${
                                mode === 'split' ? 'hidden md:flex' : 'flex'
                              } ${
                                viewMode === mode
                                  ? 'bg-action text-on-action'
                                  : 'bg-paper hover:bg-hover'
                              }`}
                            >
                              <Icon className='w-4 h-4 shrink-0' aria-hidden='true' />
                              {label}
                            </button>
                          ))}
                        </div>

                        {isReading && tocHeadings.length > 0 && (
                          <button
                            type='button'
                            onClick={() => setShowOutline((prev) => !prev)}
                            aria-expanded={showOutline}
                            aria-label='Daftar isi'
                            className='btn-secondary px-2.5 sm:px-3.5'
                          >
                            <ListTree className='w-4 h-4 shrink-0' aria-hidden='true' />
                            <span className='hidden sm:inline'>Daftar isi</span>
                          </button>
                        )}

                        {/* Export Dropdown */}
                        <div className='relative'>
                          <button
                            type='button'
                            onClick={() => setShowExportMenu((prev) => !prev)}
                            aria-expanded={showExportMenu}
                            className='btn-secondary'
                          >
                            <Share className='w-4 h-4 shrink-0' aria-hidden='true' />
                            <span>Ekspor</span>
                            <ChevronDown
                              className='hidden sm:block w-4 h-4 shrink-0'
                              aria-hidden='true'
                            />
                          </button>

                          {showExportMenu && (
                            <div className='absolute right-0 mt-1.5 w-60 z-20 rounded-lg bg-paper border border-edge py-1.5 shadow-lg'>
                              <button
                                type='button'
                                onClick={() => {
                                  exportPrdAsMarkdown(activeDoc);
                                  setShowExportMenu(false);
                                }}
                                className='menu-item'
                              >
                                <FileText
                                  className='w-4 h-4 shrink-0 text-pen'
                                  aria-hidden='true'
                                />
                                Unduh Markdown (.md)
                              </button>
                              <button
                                type='button'
                                onClick={() => {
                                  exportPrdAsStandaloneHtml(activeDoc);
                                  setShowExportMenu(false);
                                }}
                                className='menu-item'
                              >
                                <FileCode2
                                  className='w-4 h-4 shrink-0 text-pen'
                                  aria-hidden='true'
                                />
                                Unduh HTML (.html)
                              </button>
                              <button
                                type='button'
                                onClick={handlePrintPdf}
                                className='menu-item'
                              >
                                <Printer
                                  className='w-4 h-4 shrink-0 text-pen'
                                  aria-hidden='true'
                                />
                                Cetak atau simpan PDF
                              </button>
                              <button
                                type='button'
                                onClick={handleCopyMarkdown}
                                className='menu-item'
                              >
                                <Copy
                                  className='w-4 h-4 shrink-0 text-pen'
                                  aria-hidden='true'
                                />
                                Salin teks Markdown
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <dl className='mt-4 grid grid-cols-4 gap-2 sm:gap-3'>
                      {docStats.map(({ label, value, Icon }, index) => (
                        <div
                          key={label}
                          className={`hue-${index} flex items-center gap-3 rounded-md border border-hue-rule bg-hue-tint px-2.5 sm:px-3 py-2`}
                        >
                          <span className='icon-tile hidden sm:inline-flex'>
                            <Icon className='w-4 h-4' aria-hidden='true' />
                          </span>
                          <div className='flex flex-col-reverse min-w-0'>
                            <dt className='text-xs sm:text-sm leading-tight text-soft'>
                              {label}
                            </dt>
                            <dd className='text-lg font-bold leading-tight tabular-nums text-hue-ink'>
                              {value}
                            </dd>
                          </div>
                        </div>
                      ))}
                    </dl>
                  </div>

                  <div className='mb-5'>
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
                    </div>

                  <div className='lg:flex lg:items-start lg:gap-5'>
                    {/* Lembar dokumen */}
                    <div
                      className={`relative flex-1 min-w-0 grid gap-5 ${
                        viewMode === 'split' ? 'md:grid-cols-2' : ''
                      }`}
                    >
                      {/* Markdown Editor Pane */}
                      {(viewMode === 'editor' || viewMode === 'split') && (
                        <div className='no-print min-w-0 card flex flex-col min-h-[420px] sm:min-h-[600px] focus-within:border-ink'>
                          <div className='flex flex-wrap items-center gap-x-1 gap-y-1 px-2 sm:px-4 py-2 border-b border-rule'>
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
                              className='btn-quiet min-h-9 px-2'
                            >
                              <ListOrdered className='w-4 h-4 shrink-0' aria-hidden='true' />
                              Rapikan penomoran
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
                                title={`Sisipkan templat ${item.label.toLowerCase()} di akhir dokumen`}
                                className='btn-quiet min-h-9 px-2 text-soft'
                              >
                                <item.Icon className='w-4 h-4 shrink-0' aria-hidden='true' />
                                {item.label}
                              </button>
                            ))}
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
                            placeholder='# Judul PRD'
                            className='flex-1 w-full p-4 sm:p-6 text-sm sm:text-[0.9375rem] font-mono leading-relaxed bg-transparent resize-y min-h-[380px] sm:min-h-[560px] focus:outline-none'
                          />
                        </div>
                      )}

                      {/* Rendered PRD Preview Pane */}
                      {(viewMode === 'preview' || viewMode === 'split') && (
                        <div
                          className={`print-sheet min-w-0 card px-4 py-6 min-h-[360px] sm:min-h-[70vh] overflow-x-auto ${
                            viewMode === 'split'
                              ? 'sm:p-8'
                              : 'sm:px-10 sm:py-10 2xl:px-16'
                          }`}
                        >
                          <div className='mx-auto max-w-[50rem]'>
                            <PrdMarkdownPreview
                              markdown={activeDoc.content}
                              documentTitle={activeDoc.title}
                              reasoningContent={activeDoc.reasoningLog}
                              isThinking={isThinkingStream}
                              isGenerating={isGenerating}
                              streamStatusLabel={streamStatusLabel}
                            />
                          </div>
                        </div>
                      )}

                      {/* Ikut turun saat dokumen digulir, supaya daftar isi tetap terjangkau */}
                      {isReading && tocHeadings.length > 0 && !showOutline && (
                        <div className='no-print hidden xl:block absolute inset-y-0 right-2 pt-80 pointer-events-none'>
                          <button
                            type='button'
                            onClick={() => setShowOutline(true)}
                            aria-label='Buka daftar isi'
                            title='Daftar isi'
                            className='btn-secondary sticky top-20 w-10 px-0 pointer-events-auto'
                          >
                            <ListTree className='w-4 h-4' aria-hidden='true' />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Daftar isi: laci di layar kecil, kartu di samping dokumen pada layar lebar */}
                    {isOutlineVisible && (
                      <>
                        <div
                          onClick={() => setShowOutline(false)}
                          className='no-print fixed inset-0 z-40 bg-black/50 lg:hidden'
                        />
                        <nav
                          aria-label='Daftar Isi Dokumen PRD'
                          className='no-print fixed inset-y-0 right-0 z-50 h-[100dvh] w-[min(20rem,85vw)] bg-paper p-5 overflow-y-auto lg:sticky lg:inset-auto lg:top-20 lg:z-10 lg:shrink-0 lg:h-auto lg:max-h-[calc(100vh-6rem)] lg:w-60 xl:w-64 lg:p-4 lg:border lg:border-rule lg:rounded-lg lg:shadow-[0_8px_20px_-10px_rgb(var(--shadow-tint)/0.28)]'
                        >
                          <div className='flex items-center justify-between gap-2 mb-2'>
                            <h2 className='font-bold flex items-center gap-2.5'>
                              <span className='icon-tile'>
                                <ListTree className='w-4 h-4' aria-hidden='true' />
                              </span>
                              Daftar isi
                            </h2>
                            <button
                              type='button'
                              onClick={() => setShowOutline(false)}
                              aria-label='Tutup Daftar Isi PRD'
                              className='btn-quiet w-10 px-0'
                            >
                              <X className='w-5 h-5' aria-hidden='true' />
                            </button>
                          </div>
                          <ul className='text-sm'>
                            {tocHeadings.map((h, index) => (
                              <li
                                key={`${h.id}-${index}`}
                                className={`hue-${tocHues[index]} border-l-[3px] border-hue ${
                                  h.level === 3 ? 'pl-7 text-soft' : 'pl-3 font-semibold'
                                } ${h.level === 2 && index > 0 ? 'mt-2' : ''}`}
                              >
                                <a
                                  href={`#${h.id}`}
                                  onClick={() => {
                                    if (window.innerWidth < 1024) {
                                      setShowOutline(false);
                                    }
                                  }}
                                  className='block py-2 lg:py-1 leading-snug hover:underline underline-offset-2'
                                >
                                  {h.text}
                                </a>
                              </li>
                            ))}
                          </ul>
                        </nav>
                      </>
                    )}
                  </div>
                </>
              )
            )}
          </main>
        </div>
      </div>

      {/* Modals */}
      <AppAccessModal
        isOpen={isAppAccessModalOpen}
        onClose={() => setIsAppAccessModalOpen(false)}
        accessRequired={appAccessRequired}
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
