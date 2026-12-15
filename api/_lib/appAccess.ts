import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';

export type EnvSource = Record<string, string | undefined>;

export const APP_ACCESS_HEADER = 'x-app-access-code';
/** Response header that tells the browser the request was rejected by the app access gate. */
export const APP_ACCESS_REJECTED_HEADER = 'x-app-access';

export function getHeaderValue(req: IncomingMessage, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0]?.trim() ?? '';
  return typeof val === 'string' ? val.trim() : '';
}

export function getRequiredAppAccessCode(env: EnvSource): string {
  return (env.APP_ACCESS_CODE || '').trim();
}

/** Constant-time comparison; hashing first keeps the comparison length-independent. */
export function verifyAppAccessCode(expected: string, provided: string): boolean {
  if (!expected) return true;
  const a = createHash('sha256').update(expected, 'utf-8').digest();
  const b = createHash('sha256').update(provided.trim(), 'utf-8').digest();
  return timingSafeEqual(a, b);
}

export function isAppAccessGranted(req: IncomingMessage, env: EnvSource): boolean {
  return verifyAppAccessCode(
    getRequiredAppAccessCode(env),
    getHeaderValue(req, APP_ACCESS_HEADER),
  );
}

/**
 * Rejects the request with 401 when APP_ACCESS_CODE is set and the browser did not
 * send a matching x-app-access-code header. Returns true when the request may proceed.
 */
export function enforceAppAccess(
  req: IncomingMessage,
  res: ServerResponse,
  env: EnvSource,
): boolean {
  if (isAppAccessGranted(req, env)) return true;
  if (!res.writableEnded) {
    res.statusCode = 401;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(APP_ACCESS_REJECTED_HEADER, 'required');
    res.end(
      JSON.stringify({
        error: {
          code: 'APP_ACCESS_REQUIRED',
          message: 'Kode akses aplikasi belum dimasukkan atau tidak sesuai.',
        },
      }),
    );
  }
  return false;
}
