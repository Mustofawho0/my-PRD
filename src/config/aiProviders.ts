import type {
  AiModelOption,
  AiProviderId,
  AiSettings,
  ModelFamily,
  ProviderConfig,
} from '../types/prd';

export function detectModelFamily(modelId: string): ModelFamily {
  const lower = modelId.toLowerCase();
  if (lower.includes('deepseek')) return 'deepseek';
  if (lower.includes('qwen') || lower.includes('qwq')) return 'qwen';
  if (lower.includes('gemini') || lower.includes('gemma')) return 'gemini';
  if (lower.includes('llama')) return 'llama';
  return 'other';
}

export const AI_PROVIDERS: Record<AiProviderId, ProviderConfig> = {
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter (Free Cloud Hub)',
    shortName: 'OpenRouter',
    subtitle:
      'Satu API Key gratis untuk akses model cloud bertanda :free yang aktif saat ini',
    freeTierNote:
      '100% Gratis untuk semua model berakhiran :free (tanpa kartu kredit). Daftar model diambil langsung secara live dari katalog OpenRouter.',
    keyPlaceholder: 'sk-or-v1-...',
    keyUrl: 'https://openrouter.ai/settings/keys',
    keyGuide:
      'Buat akun gratis di OpenRouter -> Settings -> Keys -> Create Key.',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    supportsLiveModelSync: true,
    requiresKeyForSync: false,
    defaultModels: [],
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini (AI Studio)',
    shortName: 'Gemini',
    subtitle:
      'Free Tier resmi Google AI Studio dengan daftar model live dari akun/API Key Anda',
    freeTierNote:
      'Gratis langsung dari Google AI Studio tanpa kartu kredit. Daftar model dimuat otomatis dari endpoint resmi Google.',
    keyPlaceholder: 'AIzaSy...',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyGuide:
      'Buka Google AI Studio -> Get API Key -> Create API key in free tier.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    supportsLiveModelSync: true,
    requiresKeyForSync: true,
    defaultModels: [],
  },
  groq: {
    id: 'groq',
    name: 'Groq Cloud (LPU Fast)',
    shortName: 'Groq',
    subtitle:
      'Inferensi cloud gratis berkecepatan tinggi dengan deteksi model aktif otomatis',
    freeTierNote:
      'Free tier Developer Groq. Daftar model aktif dimuat langsung dari endpoint /models Groq.',
    keyPlaceholder: 'gsk_...',
    keyUrl: 'https://console.groq.com/keys',
    keyGuide: 'Login gratis ke Groq Console -> API Keys -> Create API Key.',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    supportsLiveModelSync: true,
    requiresKeyForSync: true,
    defaultModels: [],
  },
  huggingface: {
    id: 'huggingface',
    name: 'Hugging Face Cloud Router',
    shortName: 'HuggingFace',
    subtitle:
      'Akses kredit bulanan gratis HF Inference Providers dengan katalog model live',
    freeTierNote:
      'Akun gratis Hugging Face mendapat kuota kredit bulanan Inference Providers. Katalog model diambil langsung dari HF Router.',
    keyPlaceholder: 'hf_...',
    keyUrl: 'https://huggingface.co/settings/tokens',
    keyGuide:
      'Buat Fine-grained Token di Hugging Face dengan izin "Make calls to Inference Providers".',
    defaultBaseUrl: 'https://router.huggingface.co/v1',
    supportsLiveModelSync: true,
    requiresKeyForSync: false,
    defaultModels: [],
  },
  custom: {
    id: 'custom',
    name: 'Custom Cloud (DashScope / GitHub Models)',
    shortName: 'Custom Cloud',
    subtitle:
      'Endpoint OpenAI-compatible dengan pengambilan katalog /models otomatis',
    freeTierNote:
      'Mendukung GitHub Models, Alibaba Model Studio (DashScope), SiliconFlow, dan endpoint OpenAI-compatible lainnya.',
    keyPlaceholder: 'Masukkan API Key / GitHub PAT...',
    keyUrl: 'https://github.com/marketplace/models',
    keyGuide:
      'Pilih preset Base URL atau masukkan URL endpoint OpenAI-compatible, lalu daftar model yang tersedia akan dimuat otomatis.',
    defaultBaseUrl: 'https://models.inference.ai.azure.com',
    supportsLiveModelSync: true,
    requiresKeyForSync: false,
    defaultModels: [],
  },
};

export const CUSTOM_CLOUD_PRESETS = [
  {
    name: 'GitHub Models (Gratis via GitHub PAT)',
    baseUrl: 'https://models.inference.ai.azure.com',
  },
  {
    name: 'Alibaba Model Studio / DashScope Intl (Qwen Cloud)',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  },
  {
    name: 'SiliconFlow Cloud (OpenAI-Compatible)',
    baseUrl: 'https://api.siliconflow.com/v1',
  },
];

export const DEFAULT_AI_SETTINGS: AiSettings = {
  autoRoute: true,
  activeProvider: 'gemini',
  selectedModels: {
    openrouter: '',
    gemini: '',
    groq: '',
    huggingface: '',
    custom: '',
  },
  apiKeys: {
    openrouter: '',
    gemini: '',
    groq: '',
    huggingface: '',
    custom: '',
  },
  customBaseUrl: 'https://models.inference.ai.azure.com',
  useLocalProxy: true,
  temperature: 0.4,
};

export const PROVIDER_LIST: ProviderConfig[] = [
  AI_PROVIDERS.openrouter,
  AI_PROVIDERS.gemini,
  AI_PROVIDERS.groq,
  AI_PROVIDERS.huggingface,
  AI_PROVIDERS.custom,
];

/**
 * Resolves the active model list for a provider.
 * When live fetched models exist, returns ONLY those verified live models (deduplicated)
 * so deprecated/unavailable fallback IDs never pollute the selectable list.
 */
export function mergeModelLists(
  defaults: AiModelOption[],
  fetched: AiModelOption[],
): AiModelOption[] {
  const source = fetched.length > 0 ? fetched : defaults;
  const seen = new Set<string>();
  const unique: AiModelOption[] = [];

  for (const item of source) {
    if (item.id && !seen.has(item.id)) {
      seen.add(item.id);
      unique.push(item);
    }
  }
  return unique;
}
