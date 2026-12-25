import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { setTokenStore, type TokenStore } from '@/auth/token-store';

const REFRESH_TOKEN_KEY = 'chat.refreshToken';

const deviceTokenStore: TokenStore = {
  async getRefreshToken() {
    if (Platform.OS === 'web') {
      return globalThis.localStorage?.getItem(REFRESH_TOKEN_KEY) ?? null;
    }
    return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  },
  async setRefreshToken(token: string) {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(REFRESH_TOKEN_KEY, token);
      return;
    }
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
  },
  async clearRefreshToken() {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.removeItem(REFRESH_TOKEN_KEY);
      return;
    }
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  },
};

export function enableDeviceTokenStore() {
  setTokenStore(deviceTokenStore);
}
