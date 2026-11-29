import Constants from 'expo-constants';

/**
 * EXPO_PUBLIC_* values are compiled into the bundle: one build per environment, never a secret.
 * In development, "localhost" means the phone or emulator itself, so it is replaced with the
 * machine that serves Metro. A production build must not contain localhost or plain http.
 */
export function resolveApiBaseUrl(raw: string | undefined, dev: boolean, hostUri: string | undefined): string {
  if (!raw) throw new Error('EXPO_PUBLIC_API_BASE_URL is required');
  const url = new URL(raw);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (!dev && (local || url.protocol !== 'https:'))
    throw new Error('EXPO_PUBLIC_API_BASE_URL must be a public https origin in a release build');
  if (!dev || !local || !hostUri) return url.origin;
  const host = new URL(`http://${hostUri}`).hostname;
  return `${url.protocol}//${host}${url.port ? `:${url.port}` : ''}`;
}

// Written out in full because Metro only inlines `process.env.EXPO_PUBLIC_NAME`.
export const apiBaseUrl = () =>
  resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_BASE_URL, __DEV__, Constants.expoConfig?.hostUri);
