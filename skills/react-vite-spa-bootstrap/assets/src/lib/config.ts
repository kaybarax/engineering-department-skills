export interface AppConfig {
  readonly appEnv: 'local' | 'test' | 'staging' | 'production';
  /** The gateway's origin. May be this app's own origin when an edge puts both on one host. */
  readonly apiBaseUrl: string;
}

export function parseAppConfig(value: unknown): AppConfig {
  const { appEnv, apiBaseUrl } = (value ?? {}) as Record<string, unknown>;
  if (appEnv !== 'local' && appEnv !== 'test' && appEnv !== 'staging' && appEnv !== 'production')
    throw new Error('app-config.json: appEnv is invalid');
  const url = typeof apiBaseUrl === 'string' ? URL.parse(apiBaseUrl) : null;
  if (!url || typeof apiBaseUrl !== 'string' || url.origin !== apiBaseUrl || !/^https?:$/.test(url.protocol))
    throw new Error('app-config.json: apiBaseUrl must be an http(s) origin');
  return { appEnv, apiBaseUrl };
}

/** Fetched before the first render, so one image runs in every environment. */
export async function loadAppConfig(fetcher: typeof fetch = fetch): Promise<AppConfig> {
  const response = await fetcher('/app-config.json', { cache: 'no-store' });
  if (!response.ok) throw new Error(`app-config.json: HTTP ${response.status}`);
  return parseAppConfig(await response.json());
}
