import { appEnv } from '@/lib/env';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const SENSITIVE_KEY_RE = /(password|token|secret|authorization|service_role|key)/i;

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    clean[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : v;
  }
  return clean;
}

export interface LogEntry {
  level: LogLevel;
  env: string;
  scope: string;
  message: string;
  meta?: Record<string, unknown>;
  timestamp: string;
}

function emit(level: LogLevel, scope: string, message: string, meta?: Record<string, unknown>): LogEntry {
  const entry: LogEntry = {
    level,
    env: appEnv.APP_ENV,
    scope,
    message,
    meta: sanitizeMeta(meta),
    timestamp: new Date().toISOString(),
  };

  if (appEnv.APP_ENV === 'production' && level === 'debug') {
    return entry;
  }

  const writer =
    level === 'error'
      ? console.error
      : level === 'warn'
        ? console.warn
        : level === 'info'
          ? console.info
          : console.debug;

  if (entry.meta) {
    writer(`[MESSFLOW:${entry.env}] [${scope}] ${message}`, entry.meta);
  } else {
    writer(`[MESSFLOW:${entry.env}] [${scope}] ${message}`);
  }
  return entry;
}

export const logger = {
  debug: (scope: string, message: string, meta?: Record<string, unknown>) =>
    emit('debug', scope, message, meta),
  info: (scope: string, message: string, meta?: Record<string, unknown>) =>
    emit('info', scope, message, meta),
  warn: (scope: string, message: string, meta?: Record<string, unknown>) =>
    emit('warn', scope, message, meta),
  error: (scope: string, message: string, meta?: Record<string, unknown>) =>
    emit('error', scope, message, meta),
};
