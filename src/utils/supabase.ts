import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const metaEnv = (
  import.meta as ImportMeta & {
    env?: Record<string, string | undefined>;
  }
).env;

export const supabaseUrl = (metaEnv?.VITE_SUPABASE_URL || '').trim();
export const supabaseKey = (
  metaEnv?.VITE_SUPABASE_PUBLISHABLE_KEY ||
  metaEnv?.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  metaEnv?.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

/**
 * Default Supabase client instance configured from VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.
 */
export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      })
    : null;

/**
 * Creates a workspace-scoped Supabase client carrying the SHA-256 workspace capability token
 * in X-Client-Info so Row Level Security (RLS) isolates each workspace safely.
 */
export function createWorkspaceSupabaseClient(params: {
  workspaceKey: string;
  url?: string;
  apiKey?: string;
}): SupabaseClient | null {
  const targetUrl = (params.url || supabaseUrl).trim().replace(/\/+$/, '');
  const targetKey = (params.apiKey || supabaseKey).trim();
  if (!targetUrl || !targetKey) return null;

  const isOpaqueKey =
    targetKey.startsWith('sb_publishable_') || targetKey.startsWith('sb_secret_');

  return createClient(targetUrl, targetKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        'X-Client-Info': `prd-studio-ws/${params.workspaceKey}`,
      },
      fetch: (input, init) => {
        const mergedHeaders = new Headers(init?.headers);
        mergedHeaders.set('apikey', targetKey);
        mergedHeaders.set('x-client-info', `prd-studio-ws/${params.workspaceKey}`);
        // Prevent PGRST301 JWSError if any SDK version sets Authorization: Bearer sb_publishable_...
        if (isOpaqueKey) {
          const authVal = mergedHeaders.get('authorization') || '';
          if (authVal.includes('sb_publishable_') || authVal.includes('sb_secret_')) {
            mergedHeaders.delete('authorization');
          }
        }
        return globalThis.fetch(input, {
          ...init,
          headers: mergedHeaders,
        });
      },
    },
  });
}
