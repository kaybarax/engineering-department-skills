import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APP_CONFIG } from '../config/app-config';
import { SessionService } from './session.service';

const api = 'https://api.example.test';
const me = { sub: 'u1', tenant_id: null, roles: ['reader'], scope: 'read' };
const expired = { status: 401, statusText: 'Unauthorized' };

describe('SessionService', () => {
  let session: SessionService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: APP_CONFIG, useValue: { appEnv: 'test', apiBaseUrl: api } }],
    });
    session = TestBed.inject(SessionService);
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => backend.verify());
  const load = () => {
    const result: boolean[] = [];
    session.load().subscribe((ok) => result.push(ok));
    return result;
  };

  it('reads the contract shape with the cookie', () => {
    const result = load();
    const call = backend.expectOne(`${api}/api/v1/auth/me`);
    expect(call.request.withCredentials).toBe(true);
    call.flush(me);
    expect(result).toEqual([true]);
    expect(session.user()).toEqual(me);
  });

  it('continues the session when only the access cookie expired', () => {
    const result = load();
    backend.expectOne(`${api}/api/v1/auth/me`).flush(null, expired);
    backend.expectOne(`${api}/api/v1/auth/refresh`).flush(null);
    backend.expectOne(`${api}/api/v1/auth/me`).flush(me);
    expect(result).toEqual([true]);
  });

  it('is signed out when the refresh is refused, and does not refresh on other errors', () => {
    const first = load();
    backend.expectOne(`${api}/api/v1/auth/me`).flush(null, expired);
    backend.expectOne(`${api}/api/v1/auth/refresh`).flush(null, expired);
    expect(first).toEqual([false]);
    const second = load();
    backend.expectOne(`${api}/api/v1/auth/me`).flush(null, { status: 503, statusText: 'x' });
    expect(second).toEqual([false]);
    expect(session.user()).toBeNull();
  });

  it('never sends the user to another site after login', () => {
    expect(session.loginUrl('/a?b=c')).toBe(`${api}/api/v1/auth/login?return_to=%2Fa%3Fb%3Dc`);
    for (const evil of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)']) {
      expect(session.loginUrl(evil)).toBe(`${api}/api/v1/auth/login?return_to=%2F`);
    }
  });
});
