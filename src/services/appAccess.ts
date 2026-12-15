import type { AiProviderId, ServerAiKeys } from '../types/prd';

const APP_ACCESS_STORAGE_KEY = 'prd_studio_app_access_code_v1';
export const APP_ACCESS_HEADER = 'x-app-access-code';
const APP_ACCESS_REJECTED_HEADER = 'x-app-access';

export interface ServerAiStatus {
  /** False when the /api endpoints are unreachable (e.g. static hosting without functions). */
  reachable: boolean;
  accessRequired: boolean;
  accessGranted: boolean;
  providers: ServerAiKeys;
  customBaseUrl: string;
}

const UNREACHABLE_STATUS: ServerAiStatus = {
  reachable: false,
  accessRequired: false,
  accessGranted: false,
  providers: {},
  customBaseUrl: '',
};

export function getAppAccessCode(): string {
  try {
    return (localStorage.getItem(APP_ACCESS_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveAppAccessCode(code: string): void {
  try {
    const clean = code.trim();
    if (clean) localStorage.setItem(APP_ACCESS_STORAGE_KEY, clean);
    else localStorage.removeItem(APP_ACCESS_STORAGE_KEY);
  } catch {
    // Storage unavailable (private mode); the code then lasts for this session only.
  }
}

export function withAppAccessHeaders(
  headers: Record<string, string> = {},
): Record<string, string> {
  const code = getAppAccessCode();
  return code ? { ...headers, [APP_ACCESS_HEADER]: code } : { ...headers };
}

/** True when the server rejected the request because the app access code is missing/wrong. */
export function isAppAccessRejected(res: Response): boolean {
  return res.status === 401 && res.headers.get(APP_ACCESS_REJECTED_HEADER) === 'required';
}

export async function checkServerAiStatus(signal?: AbortSignal): Promise<ServerAiStatus> {
  try {
    const res = await fetch('/api/ai-status', {
      method: 'GET',
      headers: withAppAccessHeaders(),
      signal,
    });
    if (!res.ok) return UNREACHABLE_STATUS;
    const data = (await res.json()) as Partial<{
      accessRequired: boolean;
      accessGranted: boolean;
      providers: Partial<Record<AiProviderId, boolean>>;
      customBaseUrl: string;
    }>;
    return {
      reachable: true,
      accessRequired: Boolean(data.accessRequired),
      accessGranted: Boolean(data.accessGranted),
      providers: data.providers ?? {},
      customBaseUrl: typeof data.customBaseUrl === 'string' ? data.customBaseUrl : '',
    };
  } catch {
    return UNREACHABLE_STATUS;
  }
}
