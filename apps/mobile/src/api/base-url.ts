import { Platform } from 'react-native';

const NATIVE_API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';
const NATIVE_WS_URL =
  process.env.EXPO_PUBLIC_WS_URL ?? process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

function webBaseUrl(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.location) {
    return null;
  }

  const { protocol, hostname, origin } = window.location;
  if (protocol === 'https:') {
    return origin;
  }
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'http://localhost:4011';
  }
  if (hostname) {
    return `http://${hostname}:4011`;
  }
  return null;
}

export function resolveApiBaseUrl(): string {
  return webBaseUrl() ?? NATIVE_API_URL;
}

export function resolveWsBaseUrl(): string {
  return webBaseUrl() ?? NATIVE_WS_URL;
}
