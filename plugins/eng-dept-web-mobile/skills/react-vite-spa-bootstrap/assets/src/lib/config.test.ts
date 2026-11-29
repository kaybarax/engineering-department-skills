import { describe, expect, it } from 'vitest';

import { loadAppConfig, parseAppConfig } from './config';

describe('parseAppConfig', () => {
  it('accepts an environment and an origin', () => {
    expect(parseAppConfig({ appEnv: 'test', apiBaseUrl: 'https://api.example.test' })).toEqual({ appEnv: 'test', apiBaseUrl: 'https://api.example.test' });
  });

  it.each([
    ['null', null],
    ['no values', {}],
    ['unknown environment', { appEnv: 'prod', apiBaseUrl: 'https://api.example.test' }],
    ['no API URL', { appEnv: 'test' }],
    ['a path', { appEnv: 'test', apiBaseUrl: 'https://api.example.test/api' }],
    ['a trailing slash', { appEnv: 'test', apiBaseUrl: 'https://api.example.test/' }],
    ['credentials', { appEnv: 'test', apiBaseUrl: 'https://user:pass@api.example.test' }],
    ['another scheme', { appEnv: 'test', apiBaseUrl: 'ftp://api.example.test' }],
    ['not a URL', { appEnv: 'test', apiBaseUrl: 'api.example.test' }],
  ])('rejects %s', (_name, value) => {
    expect(() => parseAppConfig(value)).toThrow('app-config.json');
  });
});

describe('loadAppConfig', () => {
  it('never uses a cached copy and fails on an HTTP error', async () => {
    const seen: (RequestInit | undefined)[] = [];
    const answer = (status: number) => (_url: RequestInfo | URL, init?: RequestInit) => {
      seen.push(init);
      return Promise.resolve(new Response('{"appEnv":"test","apiBaseUrl":"http://localhost:4000"}', { status }));
    };
    await expect(loadAppConfig(answer(200))).resolves.toMatchObject({ appEnv: 'test' });
    await expect(loadAppConfig(answer(503))).rejects.toThrow('503');
    expect(seen[0]?.cache).toBe('no-store');
  });
});
