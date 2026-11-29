import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { type ActivatedRouteSnapshot, provideRouter, RedirectCommand, type RouterStateSnapshot } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { authGuard } from './auth.guard';
import { SessionService } from './session.service';

const api = 'https://api.example.test';
const me = { sub: 'u1', tenant_id: null, roles: ['reader'], scope: 'read' };
const expired = { status: 401, statusText: 'Unauthorized' };

describe('SessionService', () => {
  let session: SessionService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: APP_CONFIG, useValue: { appEnv: 'test', apiBaseUrl: api } }],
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

  it('is signed out when the refresh is refused', () => {
    const result = load();
    backend.expectOne(`${api}/api/v1/auth/me`).flush(null, expired);
    backend.expectOne(`${api}/api/v1/auth/refresh`).flush(null, expired);
    expect(result).toEqual([false]);
    expect(session.user()).toBeNull();
  });

  for (const status of [0, 403, 500, 503]) {
    it(`does not know whether somebody is signed in when /me or the refresh answers ${status}`, () => {
      const errors: unknown[] = [];
      const answer = (path: string) =>
        status === 0
          ? backend.expectOne(api + path).error(new ProgressEvent('error'))
          : backend.expectOne(api + path).flush(null, { status, statusText: 'x' });
      session.load().subscribe({ next: (ok) => errors.push(ok), error: (e: unknown) => errors.push(e) });
      answer('/api/v1/auth/me');
      session.load().subscribe({ next: (ok) => errors.push(ok), error: (e: unknown) => errors.push(e) });
      backend.expectOne(`${api}/api/v1/auth/me`).flush(null, expired);
      answer('/api/v1/auth/refresh');
      expect(errors).toMatchObject([{ status }, { status }]);
    });
  }

  it('guards a route: sign-in page when signed out, error page at the same address when unknown', async () => {
    const run = (status: number) => {
      const result = TestBed.runInInjectionContext(() =>
        authGuard({} as ActivatedRouteSnapshot, { url: '/private' } as RouterStateSnapshot),
      ) as Observable<unknown>;
      const answer = firstValueFrom(result);
      backend.expectOne(`${api}/api/v1/auth/me`).flush(null, { status, statusText: 'x' });
      if (status === 401) backend.expectOne(`${api}/api/v1/auth/refresh`).flush(null, expired);
      return answer;
    };
    expect(String(await run(401))).toBe('/login?next=%2Fprivate');
    const unknown = await run(503);
    expect(unknown).toBeInstanceOf(RedirectCommand);
    expect(String((unknown as RedirectCommand).redirectTo)).toBe('/unavailable');
    expect((unknown as RedirectCommand).navigationBehaviorOptions?.skipLocationChange).toBe(true);
  });

  it('never sends the user to another site after login', () => {
    expect(session.loginUrl('/a?b=c')).toBe(`${api}/api/v1/auth/login?return_to=%2Fa%3Fb%3Dc`);
    for (const evil of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)']) {
      expect(session.loginUrl(evil)).toBe(`${api}/api/v1/auth/login?return_to=%2F`);
    }
  });
});
