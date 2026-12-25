import type { AuthResponse, MeResponse, RefreshResponse, UserDto } from '@chat-mvp/shared';

import { getApiBaseUrl, rawRequest } from '@/api/http';
import { getTokenStore } from '@/auth/token-store';

export type SessionStatus = 'loading' | 'signedOut' | 'signedIn';

export type SessionSnapshot = {
  status: SessionStatus;
  user: UserDto | null;
};

type Listener = () => void;

let accessToken: string | null = null;
let refreshToken: string | null = null;
let user: UserDto | null = null;
let status: SessionStatus = 'loading';
let refreshInFlight: Promise<string> | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function setSignedOut() {
  accessToken = null;
  refreshToken = null;
  user = null;
  status = 'signedOut';
  emit();
}

async function persistRefreshToken(token: string | null) {
  const store = getTokenStore();
  if (token) {
    await store.setRefreshToken(token);
  } else {
    await store.clearRefreshToken();
  }
}

async function applyAuth(nextUser: UserDto, tokens: { accessToken: string; refreshToken: string }) {
  accessToken = tokens.accessToken;
  refreshToken = tokens.refreshToken;
  user = nextUser;
  status = 'signedIn';
  await persistRefreshToken(tokens.refreshToken);
  emit();
}

export function updateSessionUser(nextUser: UserDto): void {
  user = nextUser;
  if (status === 'signedIn') {
    emit();
  }
}

export function getSessionSnapshot(): SessionSnapshot {
  return { status, user };
}

export function subscribeSession(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getRefreshToken(): string | null {
  return refreshToken;
}

export function setAccessTokenForTests(token: string | null) {
  accessToken = token;
}

export async function resetSessionForTests() {
  refreshInFlight = null;
  accessToken = null;
  refreshToken = null;
  user = null;
  status = 'signedOut';
  await persistRefreshToken(null);
  emit();
}

export async function restoreSession(): Promise<void> {
  status = 'loading';
  emit();

  const stored = await getTokenStore().getRefreshToken();
  if (!stored) {
    setSignedOut();
    return;
  }

  refreshToken = stored;
  try {
    await refreshSessionSingleFlight();
    const me = await rawRequest<MeResponse>('/api/v1/auth/me', { accessToken });
    user = me.user;
    status = 'signedIn';
    emit();
  } catch {
    await persistRefreshToken(null);
    setSignedOut();
  }
}

export async function login(email: string, password: string): Promise<UserDto> {
  const result = await rawRequest<AuthResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  await applyAuth(result.user, result);
  return result.user;
}

export async function register(email: string, password: string, displayName: string): Promise<UserDto> {
  const result = await rawRequest<AuthResponse>('/api/v1/auth/register', {
    method: 'POST',
    body: { email, password, displayName },
  });
  await applyAuth(result.user, result);
  return result.user;
}

export async function logout(): Promise<void> {
  const token = refreshToken ?? (await getTokenStore().getRefreshToken());
  try {
    if (token) {
      await rawRequest<void>('/api/v1/auth/logout', {
        method: 'POST',
        body: { refreshToken: token },
      });
    }
  } catch {
    // Local session is cleared even if revoke fails.
  }
  await persistRefreshToken(null);
  setSignedOut();
}

async function rotateRefreshToken(): Promise<string> {
  const current = refreshToken ?? (await getTokenStore().getRefreshToken());
  if (!current) {
    await persistRefreshToken(null);
    setSignedOut();
    throw new Error('Missing refresh token');
  }

  const result = await rawRequest<RefreshResponse>('/api/v1/auth/refresh', {
    method: 'POST',
    body: { refreshToken: current },
  });

  accessToken = result.accessToken;
  refreshToken = result.refreshToken;
  await persistRefreshToken(result.refreshToken);
  if (status !== 'signedIn') {
    status = user ? 'signedIn' : status;
  }
  emit();
  return result.accessToken;
}

export function refreshSessionSingleFlight(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = rotateRefreshToken().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export function getSessionApiUrl(): string {
  return getApiBaseUrl();
}
