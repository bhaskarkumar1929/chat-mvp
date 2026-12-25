import type { ApiError } from '@chat-mvp/shared';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export function isApiErrorBody(value: unknown): value is ApiError {
  if (!value || typeof value !== 'object' || !('error' in value)) {
    return false;
  }
  const error = (value as ApiError).error;
  return Boolean(error && typeof error.code === 'string' && typeof error.message === 'string');
}
