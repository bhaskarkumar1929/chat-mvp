import { resolveApiBaseUrl } from '@/api/base-url';
import { ApiRequestError, isApiErrorBody } from '@/api/errors';

export type RequestOptions = {
  method?: string;
  body?: unknown;
  accessToken?: string | null;
};

let apiBaseUrlOverride: string | null = null;
let fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis);

export function getApiBaseUrl(): string {
  return apiBaseUrlOverride ?? resolveApiBaseUrl();
}

export function configureApiClient(options: { baseUrl?: string; fetchImpl?: typeof fetch }) {
  if (options.baseUrl) {
    apiBaseUrlOverride = options.baseUrl;
  }
  if (options.fetchImpl) {
    fetchImpl = options.fetchImpl;
  }
}

async function parseBody(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return undefined;
  }
  const text = await response.text();
  if (!text) {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export async function rawRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  const response = await fetchImpl(`${getApiBaseUrl()}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const payload = await parseBody(response);
  if (!response.ok) {
    if (isApiErrorBody(payload)) {
      throw new ApiRequestError(response.status, payload.error.code, payload.error.message, payload.error.details);
    }
    throw new ApiRequestError(response.status, 'INTERNAL_ERROR', `Request failed with HTTP ${response.status}`);
  }

  return payload as T;
}
