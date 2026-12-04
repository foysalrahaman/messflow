import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { assertNoSecretEnvExposed, parseAppEnv } from '@/lib/env';
import { AppError, normalizeAppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { checkSupabaseConnectivity } from '@/lib/health';
import { MessflowApp } from '@/App';
import { LocalMessRepository, createInitialLocalDb } from '@/lib/data/localRepository';

describe('Phase 04 Application Foundation', () => {
  it('validates development, staging, and production environment configurations', () => {
    const dev = parseAppEnv({ MODE: 'development' });
    expect(dev.APP_ENV).toBe('development');
    expect(dev.isSupabaseConfigured).toBe(false);

    const staging = parseAppEnv({
      MODE: 'staging',
      VITE_SUPABASE_URL: 'https://staging-messflow.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.mock-key',
    });
    expect(staging.APP_ENV).toBe('staging');
    expect(staging.isSupabaseConfigured).toBe(true);

    const prod = parseAppEnv({
      VITE_APP_ENV: 'production',
      VITE_SUPABASE_URL: 'https://prod-messflow.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.mock-key',
    });
    expect(prod.APP_ENV).toBe('production');
    expect(prod.isSupabaseConfigured).toBe(true);
  });

  it('rejects secret keys exposed with VITE_ prefix', () => {
    expect(() =>
      assertNoSecretEnvExposed({ VITE_SUPABASE_SERVICE_ROLE_KEY: 'secret' }),
    ).toThrow(/Security violation/i);

    expect(() =>
      assertNoSecretEnvExposed({ VITE_GOOGLE_SERVICE_ACCOUNT_JSON: '{}' }),
    ).toThrow(/Security violation/i);
  });

  it('normalizes PostgreSQL and RLS errors into safe AppError codes', () => {
    expect(normalizeAppError({ code: '23505', message: 'duplicate key' })).toMatchObject({
      code: 'DUPLICATE_RECORD',
    });
    expect(normalizeAppError({ code: '42501', message: 'permission denied' })).toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(
      normalizeAppError(new Error('Accounting month 2026-08 is closed and locked.')),
    ).toMatchObject({
      code: 'CLOSED_MONTH_LOCKED',
    });
    expect(new AppError('UNAUTHORIZED', 'Sign in').code).toBe('UNAUTHORIZED');
  });

  it('redacts sensitive metadata fields in structured logs', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const entry = logger.info('AuthTest', 'User login attempt', {
      email: 'sabbir@example.com',
      password: 'super-secret-password',
      apiToken: 'tok_123',
    });
    expect(entry.meta?.email).toBe('sabbir@example.com');
    expect(entry.meta?.password).toBe('[REDACTED]');
    expect(entry.meta?.apiToken).toBe('[REDACTED]');
    spy.mockRestore();
  });

  it('enforces role-based route protection on /settings', async () => {
    const db = createInitialLocalDb();
    const repo = new LocalMessRepository(db, false);
    const arafat = db.members.find((m) => m.display_name === 'Arafat')!;
    expect(arafat.role).toBe('member');

    // Switch active sandbox actor to non-admin Arafat via localStorage mock
    const getItemSpy = vi.fn().mockReturnValue(arafat.id);
    Object.defineProperty(window, 'localStorage', {
      value: { getItem: getItemSpy, setItem: vi.fn() },
      configurable: true,
    });

    render(<MessflowApp injectedRepository={repo} initialEntries={['/settings']} />);
    expect(await screen.findByText(/Access Restricted/i)).toBeInTheDocument();
  });

  it('reports unconfigured Supabase connectivity cleanly without fabricating DB success', async () => {
    const report = await checkSupabaseConnectivity();
    expect(report.supabaseConfigured).toBe(false);
    expect(report.databaseReachable).toBe(false);
    expect(report.authReachable).toBe(false);
  });
});
