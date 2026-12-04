import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { appEnv } from '@/lib/env';

export const isSupabaseConfigured = appEnv.isSupabaseConfigured;
export const isLocalDemoEnabled = appEnv.ENABLE_LOCAL_DEMO || !isSupabaseConfigured;

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!appEnv.isSupabaseConfigured || !appEnv.SUPABASE_URL || !appEnv.SUPABASE_ANON_KEY) {
    throw new Error(
      'Supabase environment variables (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured.',
    );
  }
  if (!client) {
    client = createClient(appEnv.SUPABASE_URL, appEnv.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

export function resetSupabaseClientForTests(): void {
  client = null;
}
