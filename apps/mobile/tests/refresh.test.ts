import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchMe } from '../src/api/auth';
import { configureApiClient } from '../src/api/http';
import { login, resetSessionForTests, setAccessTokenForTests } from '../src/auth/session';
import { createMemoryTokenStore, setTokenStore } from '../src/auth/token-store';

describe('refresh coalescing', () => {
  beforeEach(async () => {
    setTokenStore(createMemoryTokenStore());
    await resetSessionForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shares one refresh across concurrent 401 responses and rotates the token', async () => {
    let refreshCalls = 0;
    let currentRefresh = 'refresh-1';
    let currentAccess = 'access-1';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as { refreshToken?: string; email?: string }) : {};
      const auth = new Headers(init?.headers).get('Authorization');

      if (url.endsWith('/api/v1/auth/login')) {
        return Response.json({
          user: { id: 'user-1', email: 'alice@example.com', displayName: 'Alice', lastSeenAt: null },
          accessToken: currentAccess,
          refreshToken: currentRefresh,
        });
      }

      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCalls += 1;
        expect(body.refreshToken).toBe(currentRefresh);
        await new Promise((resolve) => setTimeout(resolve, 40));
        currentRefresh = 'refresh-2';
        currentAccess = 'access-2';
        return Response.json({ accessToken: currentAccess, refreshToken: currentRefresh });
      }

      if (url.endsWith('/api/v1/auth/me')) {
        if (auth === 'Bearer access-2') {
          return Response.json({
            user: { id: 'user-1', email: 'alice@example.com', displayName: 'Alice', lastSeenAt: null },
          });
        }
        return Response.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or expired access token' } }, { status: 401 });
      }

      return Response.json({ error: { code: 'NOT_FOUND', message: url } }, { status: 404 });
    });

    configureApiClient({ baseUrl: 'http://chat.test', fetchImpl: fetchMock as unknown as typeof fetch });
    await login('alice@example.com', 'Password123!');
    setAccessTokenForTests('expired-access');

    const results = await Promise.all([fetchMe(), fetchMe(), fetchMe()]);

    expect(refreshCalls).toBe(1);
    expect(results.every((result) => result.user.email === 'alice@example.com')).toBe(true);
  });
});
