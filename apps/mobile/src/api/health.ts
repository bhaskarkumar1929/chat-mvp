import type { HealthResponse } from '@chat-mvp/shared';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch(`${API_URL}/health`);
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
  return API_URL;
}
