import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APP_CONFIG, parseAppConfig } from '../config/app-config';
import { ApiError, apiInterceptor } from './api.interceptor';

const api = 'https://api.example.test';

describe('apiInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiInterceptor])),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { appEnv: 'test', apiBaseUrl: api } },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => backend.verify());

  it('sends credentials only to the gateway', () => {
    http.get(`${api}/api/v1/items`).subscribe();
    http.get('https://other.example.test/api/v1/items').subscribe();
    const ours = backend.expectOne(`${api}/api/v1/items`);
    expect(ours.request.withCredentials).toBe(true);
    expect(ours.request.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(backend.expectOne('https://other.example.test/api/v1/items').request.withCredentials).toBe(false);
  });

  it('shares one refresh between parallel 401 responses and retries both', () => {
    const results: unknown[] = [];
    http.get(`${api}/api/v1/a`).subscribe((v) => results.push(v));
    http.get(`${api}/api/v1/b`).subscribe((v) => results.push(v));
    const unauthorized = { status: 401, statusText: 'Unauthorized' };
    backend.expectOne(`${api}/api/v1/a`).flush(null, unauthorized);
    backend.expectOne(`${api}/api/v1/b`).flush(null, unauthorized);
    backend.expectOne(`${api}/api/v1/auth/refresh`).flush(null);
    backend.expectOne(`${api}/api/v1/a`).flush('a');
    backend.expectOne(`${api}/api/v1/b`).flush('b');
    expect(results).toEqual(['a', 'b']);
  });

  it('does not retry when the refresh fails, and maps the error envelope', () => {
    let error: unknown;
    http.get(`${api}/api/v1/a`).subscribe({ error: (e: unknown) => (error = e) });
    backend
      .expectOne(`${api}/api/v1/a`)
      .flush({ error: { code: 'TOKEN_EXPIRED', message: 'expired', requestId: 'r1' } }, { status: 401, statusText: 'x' });
    backend.expectOne(`${api}/api/v1/auth/refresh`).flush(null, { status: 401, statusText: 'x' });
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED', requestId: 'r1' });
  });

  it('reports the provider, not a signed-out user, when the refresh answers 503', () => {
    let error: unknown;
    http.get(`${api}/api/v1/a`).subscribe({ error: (e: unknown) => (error = e) });
    backend.expectOne(`${api}/api/v1/a`).flush(null, { status: 401, statusText: 'x' });
    backend.expectOne(`${api}/api/v1/auth/refresh`).flush(null, { status: 503, statusText: 'x' });
    expect(error).toMatchObject({ status: 503 });
  });

  it('rejects a configuration whose API URL is not an origin', () => {
    expect(() => parseAppConfig({ appEnv: 'test', apiBaseUrl: `${api}/path` })).toThrow();
  });
});
