export type AppErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'DUPLICATE_RECORD'
  | 'DEPENDENCY_RESTRICTED'
  | 'CLOSED_MONTH_LOCKED'
  | 'VALIDATION_ERROR'
  | 'NETWORK_ERROR'
  | 'UNKNOWN';

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly originalCode?: string;

  constructor(code: AppErrorCode, message: string, originalCode?: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.originalCode = originalCode;
  }
}

interface PgErrorLike {
  code?: string;
  message?: string;
  details?: string;
}

/**
 * Translates raw PostgreSQL / Supabase / Auth errors into consistent user-safe AppError instances.
 */
export function normalizeAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;

  const pg = (typeof err === 'object' && err !== null ? err : {}) as PgErrorLike;
  const rawMessage = err instanceof Error ? err.message : pg.message ?? 'Unexpected system error.';
  const code = pg.code;

  if (code === '23505' || /duplicate key/i.test(rawMessage)) {
    return new AppError(
      'DUPLICATE_RECORD',
      'A duplicate record or transaction already exists.',
      code,
    );
  }
  if (code === '23503' || /foreign key|Cannot permanently delete/i.test(rawMessage)) {
    return new AppError(
      'DEPENDENCY_RESTRICTED',
      rawMessage || 'Record is referenced by historical data and cannot be deleted.',
      code,
    );
  }
  if (code === '42501' || /row-level security|permission denied|Only administrators/i.test(rawMessage)) {
    return new AppError(
      'FORBIDDEN',
      'You do not have permission to perform this action.',
      code,
    );
  }
  if (/closed|locked/i.test(rawMessage)) {
    return new AppError('CLOSED_MONTH_LOCKED', rawMessage, code);
  }
  if (/JWT|auth|not signed in|Authentication required/i.test(rawMessage)) {
    return new AppError('UNAUTHORIZED', 'Please sign in to continue.', code);
  }
  if (/Failed to fetch|NetworkError|network/i.test(rawMessage)) {
    return new AppError(
      'NETWORK_ERROR',
      'Network connection error. Please check your internet and retry.',
      code,
    );
  }

  return new AppError('UNKNOWN', rawMessage, code);
}
