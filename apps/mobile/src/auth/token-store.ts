export type TokenStore = {
  getRefreshToken(): Promise<string | null>;
  setRefreshToken(token: string): Promise<void>;
  clearRefreshToken(): Promise<void>;
};

export function createMemoryTokenStore(initial: string | null = null): TokenStore {
  let refreshToken = initial;
  return {
    async getRefreshToken() {
      return refreshToken;
    },
    async setRefreshToken(token: string) {
      refreshToken = token;
    },
    async clearRefreshToken() {
      refreshToken = null;
    },
  };
}

let activeStore: TokenStore = createMemoryTokenStore();

export function setTokenStore(store: TokenStore) {
  activeStore = store;
}

export function getTokenStore(): TokenStore {
  return activeStore;
}
