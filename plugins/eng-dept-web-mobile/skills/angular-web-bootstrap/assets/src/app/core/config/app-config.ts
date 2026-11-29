import { InjectionToken } from '@angular/core';

export interface AppConfig {
  readonly appEnv: 'local' | 'test' | 'staging' | 'production';
  readonly apiBaseUrl: string;
}

export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG');

export function parseAppConfig(value: unknown): AppConfig {
  const { appEnv, apiBaseUrl } = (value ?? {}) as Record<string, unknown>;
  if (appEnv !== 'local' && appEnv !== 'test' && appEnv !== 'staging' && appEnv !== 'production')
    throw new Error('app-config.json: appEnv is invalid');
  if (typeof apiBaseUrl !== 'string' || new URL(apiBaseUrl).origin !== apiBaseUrl)
    throw new Error('app-config.json: apiBaseUrl must be an origin');
  return { appEnv, apiBaseUrl };
}

/** Fetched before bootstrap, so one image runs in every environment. */
export async function loadAppConfig(): Promise<AppConfig> {
  const response = await fetch('/app-config.json', { cache: 'no-store' });
  if (!response.ok) throw new Error(`app-config.json: HTTP ${response.status}`);
  return parseAppConfig(await response.json());
}
