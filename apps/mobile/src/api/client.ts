import { ApiRequestError } from '@/api/errors';
import { configureApiClient, getApiBaseUrl, rawRequest, type RequestOptions } from '@/api/http';
import { getAccessToken, logout, refreshSessionSingleFlight } from '@/auth/session';

export { configureApiClient, getApiBaseUrl };

export async function apiRequest<T>(
  path: string,
  options: Omit<RequestOptions, 'accessToken'> & { auth?: boolean; retryOnUnauthorized?: boolean } = {},
): Promise<T> {
  const auth = options.auth ?? true;
  try {
    return await rawRequest<T>(path, {
      method: options.method,
      body: options.body,
      accessToken: auth ? getAccessToken() : null,
    });
  } catch (error) {
    const canRetry =
      auth &&
      options.retryOnUnauthorized !== false &&
      error instanceof ApiRequestError &&
      error.status === 401;

    if (!canRetry) {
      throw error;
    }

    try {
      await refreshSessionSingleFlight();
    } catch (refreshError) {
      await logout();
      throw refreshError;
    }

    return rawRequest<T>(path, {
      method: options.method,
      body: options.body,
      accessToken: getAccessToken(),
    });
  }
}
