import { configureApiClient } from '../src/api/http';
import { resetSessionForTests } from '../src/auth/session';
import { createMemoryTokenStore, setTokenStore } from '../src/auth/token-store';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

export async function prepareClientTests() {
  setTokenStore(createMemoryTokenStore());
  configureApiClient({ baseUrl: API_URL, fetchImpl: globalThis.fetch.bind(globalThis) });
  await resetSessionForTests();
}

export async function assertApiHealthy() {
  const response = await fetch(`${API_URL}/health`);
  if (!response.ok) {
    throw new Error(`API health check failed with HTTP ${response.status}`);
  }
}
