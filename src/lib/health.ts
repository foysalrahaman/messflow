import { appEnv } from '@/lib/env';
import { getSupabaseClient } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { normalizeAppError } from '@/lib/errors';

export interface ConnectivityReport {
  environment: string;
  supabaseConfigured: boolean;
  authReachable: boolean;
  databaseReachable: boolean;
  authenticatedUserEmail: string | null;
  details: string;
}

/**
 * Non-destructive connectivity verification for Supabase Auth and PostgreSQL.
 * Executes strictly read-only queries and never inserts fabricated transactions.
 */
export async function checkSupabaseConnectivity(): Promise<ConnectivityReport> {
  if (!appEnv.isSupabaseConfigured) {
    return {
      environment: appEnv.APP_ENV,
      supabaseConfigured: false,
      authReachable: false,
      databaseReachable: false,
      authenticatedUserEmail: null,
      details:
        'Supabase URL/Anon key not configured in environment. Copy .env.development.example to .env.local to connect.',
    };
  }

  try {
    const supabase = getSupabaseClient();
    const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
    if (sessionErr) throw sessionErr;

    const { error: dbErr } = await supabase
      .from('mess_settings')
      .select('id, mess_name')
      .eq('id', 1)
      .maybeSingle();

    const authOk = true;
    const dbOk = !dbErr || dbErr.code === '42501'; // RLS block on anon proves PostgreSQL is reachable & RLS active

    logger.info('HealthCheck', 'Supabase connectivity verified', {
      authOk,
      dbOk,
      rlsCode: dbErr?.code ?? 'ok',
    });

    return {
      environment: appEnv.APP_ENV,
      supabaseConfigured: true,
      authReachable: authOk,
      databaseReachable: dbOk,
      authenticatedUserEmail: sessionData.session?.user?.email ?? null,
      details: dbErr
        ? `PostgreSQL reachable (RLS enforced: ${dbErr.message})`
        : 'Supabase Auth and PostgreSQL connected and verified.',
    };
  } catch (err) {
    const normalized = normalizeAppError(err);
    logger.error('HealthCheck', normalized.message, { code: normalized.code });
    return {
      environment: appEnv.APP_ENV,
      supabaseConfigured: true,
      authReachable: false,
      databaseReachable: false,
      authenticatedUserEmail: null,
      details: normalized.message,
    };
  }
}
