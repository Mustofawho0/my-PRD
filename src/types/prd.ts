export type AiProviderId = 'openrouter' | 'gemini' | 'groq' | 'huggingface' | 'custom';

export type ModelFamily = 'deepseek' | 'qwen' | 'gemini' | 'llama' | 'other';

export interface AiModelOption {
  id: string;
  label: string;
  family: ModelFamily;
  badge?: string;
  isReasoning?: boolean;
  description?: string;
}

export interface ProviderConfig {
  id: AiProviderId;
  name: string;
  shortName: string;
  subtitle: string;
  freeTierNote: string;
  keyPlaceholder: string;
  keyUrl: string;
  keyGuide: string;
  defaultBaseUrl: string;
  supportsLiveModelSync: boolean;
  requiresKeyForSync: boolean;
  defaultModels: AiModelOption[];
}

export interface AiSettings {
  autoRoute: boolean;
  activeProvider: AiProviderId;
  selectedModels: Record<AiProviderId, string>;
  apiKeys: Record<AiProviderId, string>;
  customBaseUrl: string;
  useLocalProxy: boolean;
  temperature: number;
  /** Highest-capacity candidate that passed the auto-route connection test. */
  autoVerified?: AiCandidate | null;
}

export type PrdStatus = 'draft' | 'review' | 'approved';

export interface PrdVersionSnapshot {
  id: string;
  timestamp: string;
  label: string;
  content: string;
}

export interface PrdDocument {
  id: string;
  title: string;
  summary: string;
  status: PrdStatus;
  content: string;
  createdAt: string;
  updatedAt: string;
  providerUsed?: string;
  modelUsed?: string;
  reasoningLog?: string;
  history: PrdVersionSnapshot[];
}

export type PrdDepth = 'lean' | 'standard' | 'enterprise';
export type PrdLanguage = 'id' | 'en';

export interface PrdWizardInput {
  productName: string;
  problemAndIdea: string;
  targetUsers: string;
  platforms: string[];
  keyFeatures: string;
  depth: PrdDepth;
  language: PrdLanguage;
}

export interface StreamCallbacks {
  onUpdate: (state: {
    cleanContent: string;
    reasoningContent: string;
    isThinking: boolean;
  }) => void;
  onStatus?: (statusMessage: string) => void;
  signal?: AbortSignal;
}

export interface AiCandidate {
  providerId: AiProviderId;
  modelId: string;
}

/** Providers whose API key is stored on the server (Vercel env), keyed by provider ID. */
export type ServerAiKeys = Partial<Record<AiProviderId, boolean>>;

export type CloudDbProviderType = 'supabase' | 'upstash-kv' | 'neon-postgres';

export type CloudConnectionMode = 'server-auto' | 'custom-supabase';

export interface CloudSyncSettings {
  enabled: boolean;
  mode: CloudConnectionMode;
  workspaceId: string;
  passcode: string;
  customSupabaseUrl: string;
  customSupabaseAnonKey: string;
}

export type CloudSyncRuntimeState =
  | 'local-only'
  | 'checking'
  | 'syncing'
  | 'synced'
  | 'offline-fallback'
  | 'error';

export interface ServerCloudDbStatus {
  configuredOnServer: boolean;
  provider: CloudDbProviderType | null;
  requiresAccessCode: boolean;
  /** Server requires APP_ACCESS_CODE before its own credentials can be used. */
  requiresAppAccess?: boolean;
}

