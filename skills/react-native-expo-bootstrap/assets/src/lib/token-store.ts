import * as SecureStore from 'expo-secure-store';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export interface TokenStore {
  read(): Promise<Tokens | null>;
  write(tokens: Tokens): Promise<void>;
  clear(): Promise<void>;
}

const KEY = 'auth.tokens';
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Keychain / Android Keystore. There is no web fallback on purpose: web uses HttpOnly cookies. */
export const secureTokenStore: TokenStore = {
  async read() {
    const raw = await SecureStore.getItemAsync(KEY, OPTIONS);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  },
  write: (tokens) => SecureStore.setItemAsync(KEY, JSON.stringify(tokens), OPTIONS),
  clear: () => SecureStore.deleteItemAsync(KEY, OPTIONS),
};
