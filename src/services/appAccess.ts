import type { AiProviderId, ServerAiKeys } from '../types/prd';

export const APP_ACCESS_STORAGE_KEY = 'prd_studio_app_access_code_v1';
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

/**
 * Returns true when an APP_ACCESS_CODE value is empty, null, undefined, false,
 * or literal string "null" / "false".
 */
export function isMissingOrInvalidAppAccessCode(
  code: string | boolean | null | undefined,
): boolean {
  if (code === null || code === undefined || code === false) return true;
  if (typeof code === 'boolean') return false;
  const normalized = code.trim().toLowerCase();
  return !normalized || normalized === 'null' || normalized === 'false';
}

/**
 * Determines whether the browser workspace (Documents, Cloud DB history/settings,
 * and AI/API Key settings) must be reset to brand-new device defaults.
 */
export function shouldResetWorkspaceForAccessState(params: {
  accessRequired: boolean;
  accessGranted: boolean;
  storedCode?: string | boolean | null;
}): boolean {
  if (!params.accessRequired) return false;
  if (!params.accessGranted) return true;
  if (params.storedCode !== undefined) {
    return isMissingOrInvalidAppAccessCode(params.storedCode);
  }
  return false;
}

export function getAppAccessCode(): string {
  try {
    const raw = (localStorage.getItem(APP_ACCESS_STORAGE_KEY) || '').trim();
    if (isMissingOrInvalidAppAccessCode(raw)) return '';
    return raw;
  } catch {
    return '';
  }
}

export function saveAppAccessCode(
  code: string | boolean | null | undefined,
): void {
  try {
    if (typeof code !== 'string' || isMissingOrInvalidAppAccessCode(code)) {
      localStorage.removeItem(APP_ACCESS_STORAGE_KEY);
      return;
    }
    localStorage.setItem(APP_ACCESS_STORAGE_KEY, code.trim());
  } catch {
    // Storage unavailable (private mode); the code then lasts for this session only.
  }
}

export function withAppAccessHeaders(
  headers: Record<string, string> = {},
  overrideCode?: string,
): Record<string, string> {
  const code =
    overrideCode !== undefined
      ? isMissingOrInvalidAppAccessCode(overrideCode)
        ? ''
        : overrideCode.trim()
      : getAppAccessCode();
  return code ? { ...headers, [APP_ACCESS_HEADER]: code } : { ...headers };
}

/** True when the server rejected the request because the app access code is missing/wrong. */
export function isAppAccessRejected(res: Response): boolean {
  return res.status === 401 && res.headers.get(APP_ACCESS_REJECTED_HEADER) === 'required';
}

export async function checkServerAiStatus(
  signal?: AbortSignal,
  overrideCode?: string,
): Promise<ServerAiStatus> {
  try {
    const res = await fetch('/api/ai-status', {
      method: 'GET',
      headers: withAppAccessHeaders({}, overrideCode),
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
