import type { HealthResponse } from '@chat-mvp/shared';

import { resolveApiBaseUrl } from '@/api/base-url';

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch(`${resolveApiBaseUrl()}/health`);
  if (!response.ok) {
    throw new Error(`Health check failed with HTTP ${response.status}`);
  }

  const body = (await response.json()) as HealthResponse;
  if (body.ok !== true) {
    throw new Error('Health check returned an unexpected payload');
  }

  return body;
}

export function getApiUrl(): string {
  return resolveApiBaseUrl();
}
