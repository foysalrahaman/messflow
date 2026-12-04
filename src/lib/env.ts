import { z } from 'zod';

export type AppEnvironment = 'development' | 'staging' | 'production';

const envSchema = z.object({
  APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_ANON_KEY: z.string().min(20).optional(),
  ENABLE_LOCAL_DEMO: z.boolean().default(false),
});

export interface ValidatedEnv {
  APP_ENV: AppEnvironment;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  ENABLE_LOCAL_DEMO: boolean;
  isSupabaseConfigured: boolean;
}

const FORBIDDEN_PUBLIC_KEY_PATTERNS = [
  'SERVICE_ROLE',
  'PRIVATE_KEY',
  'GOOGLE_SERVICE_ACCOUNT',
  'DB_PASSWORD',
  'SECRET_KEY',
];

/**
 * Ensures secret backend credentials are never exposed to the browser bundle via VITE_* env vars.
 */
export function assertNoSecretEnvExposed(envRecord: Record<string, unknown>): void {
  for (const key of Object.keys(envRecord)) {
    if (!key.startsWith('VITE_')) continue;
    const upper = key.toUpperCase();
    for (const pattern of FORBIDDEN_PUBLIC_KEY_PATTERNS) {
      if (upper.includes(pattern)) {
        throw new Error(
          `Security violation: "${key}" must NEVER be exposed with a VITE_ frontend prefix.`,
        );
      }
    }
  }
}

export function parseAppEnv(rawEnv: Record<string, unknown>): ValidatedEnv {
  assertNoSecretEnvExposed(rawEnv);

  const rawAppEnv = (rawEnv.VITE_APP_ENV as string | undefined)?.trim();
  const mode = (rawEnv.MODE as string | undefined)?.trim();
  const appEnvCandidate =
    rawAppEnv ||
    (mode === 'staging' || mode === 'production' || mode === 'development'
      ? mode
      : 'development');

  const rawUrl = (rawEnv.VITE_SUPABASE_URL as string | undefined)?.trim();
  const rawAnon = (rawEnv.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

  const cleanUrl =
    rawUrl && !rawUrl.includes('your-project-ref') && !rawUrl.includes('example.supabase.co')
      ? rawUrl
          .replace(/\/rest\/v1\/?$/i, '')
          .replace(/\.supabase\.com(\/|$)/i, '.supabase.co$1')
          .replace(/\/+$/, '')
      : undefined;
  const cleanAnon =
    rawAnon && !rawAnon.includes('your-supabase-anon-key') ? rawAnon : undefined;

  const parsed = envSchema.parse({
    APP_ENV: appEnvCandidate,
    SUPABASE_URL: cleanUrl,
    SUPABASE_ANON_KEY: cleanAnon,
    ENABLE_LOCAL_DEMO: rawEnv.VITE_ENABLE_LOCAL_DEMO === 'true',
  });

  const isSupabaseConfigured = Boolean(parsed.SUPABASE_URL && parsed.SUPABASE_ANON_KEY);

  return {
    ...parsed,
    isSupabaseConfigured,
  };
}

export const appEnv: ValidatedEnv = parseAppEnv(
  import.meta.env as unknown as Record<string, unknown>,
);
