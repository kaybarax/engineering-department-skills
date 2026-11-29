import { DOCUMENT } from '@angular/common';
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
  let location: { assign: ReturnType<typeof vi.fn>; reload: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    location = { assign: vi.fn(), reload: vi.fn() };
    // The real document, with a location that does not leave the page.
    const page = new Proxy(document, {
      get: (target, key) => {
        if (key === 'location') return location;
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: page }, { provide: APP_CONFIG, useValue: { appEnv: 'test', apiBaseUrl: api } }],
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

  describe('another tab', () => {
    const back = (event = 'focus') => window.dispatchEvent(new Event(event));
    const answer = (user: object) => backend.expectOne(`${api}/api/v1/auth/me`).flush(user);
    beforeEach(() => {
      load();
      answer(me);
    });

    for (const event of ['focus', 'visibilitychange', 'pageshow']) {
      it(`signed in as someone else: the page starts again (${event})`, () => {
        back(event);
        answer({ ...me });
        expect(location.reload).not.toHaveBeenCalled();
        back(event);
        answer({ ...me, sub: 'u2' });
        expect(location.reload).toHaveBeenCalledTimes(1);
        expect(session.user()?.sub).toBe('u2');
      });
    }

    it('switched the tenant: the page starts again', () => {
      back();
      answer({ ...me, tenant_id: 't2' });
      expect(location.reload).toHaveBeenCalledTimes(1);
    });

    it('signed out: the page starts again, so the guard decides', () => {
      back();
      backend.expectOne(`${api}/api/v1/auth/me`).flush(null, expired);
      backend.expectOne(`${api}/api/v1/auth/refresh`).flush(null, expired);
      expect(session.user()).toBeNull();
      expect(location.reload).toHaveBeenCalledTimes(1);
    });

    it('changed roles only: no restart', () => {
      back();
      answer({ ...me, roles: [] });
      expect(session.user()?.roles).toEqual([]);
      expect(location.reload).not.toHaveBeenCalled();
    });

    it('keeps the user when the answer is unknown, and asks again next time', () => {
      back();
      backend.expectOne(`${api}/api/v1/auth/me`).flush(null, { status: 503, statusText: 'x' });
      expect(session.user()).toEqual(me);
      back();
      answer(me);
    });

    it('asks once for focus and visibilitychange together', () => {
      back('visibilitychange');
      back('focus');
      answer(me);
    });

    it('asks nothing while hidden', () => {
      const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      back('visibilitychange');
      hidden.mockRestore();
    });

    it('does not bring back a user who signed out while the answer was on its way', () => {
      back();
      session.logout().subscribe();
      backend.expectOne(`${api}/api/v1/auth/logout`).flush({ logout_url: null });
      backend.match(`${api}/api/v1/auth/me`).forEach((call) => call.flush(me));
      expect(session.user()).toBeNull();
      expect(location.reload).not.toHaveBeenCalled();
    });

    it('signed out here during a call, then somebody else signs in: the page starts again', () => {
      session.refresh().subscribe();
      backend.expectOne(`${api}/api/v1/auth/refresh`).flush(null, expired);
      expect(session.user()).toBeNull();
      back();
      answer({ ...me, sub: 'u2' });
      expect(location.reload).toHaveBeenCalledTimes(1);
    });
  });

  it('asks nothing for a visitor who never signed in here', () => {
    window.dispatchEvent(new Event('focus'));
    backend.expectNone(`${api}/api/v1/auth/me`);
  });

  for (const [logout_url, target] of [
    ['https://idp.example/end?x=1', 'https://idp.example/end?x=1'],
    ['http://127.0.0.1:3018/end', 'http://127.0.0.1:3018/end'],
    ['/signed-out', '/signed-out'],
    [null, '/'],
    ['', '/'],
    ['javascript:alert(1)', '/'],
    [' JavaScript:alert(1)', '/'],
    ['java\tscript:alert(1)', '/'],
    ['data:text/html,x', '/'],
    ['https://', '/'],
    [42, '/'],
    [['https://idp.example'], '/'],
  ]) {
    it(`goes to ${JSON.stringify(target)} for the logout URL ${JSON.stringify(logout_url)}`, () => {
      session.logout().subscribe();
      backend.expectOne(`${api}/api/v1/auth/logout`).flush({ logout_url });
      expect(location.assign.mock.calls).toEqual([[target]]);
    });
  }

  it('survives a logout answer without a body', () => {
    session.logout().subscribe();
    backend.expectOne(`${api}/api/v1/auth/logout`).flush(null);
    expect(location.assign.mock.calls).toEqual([['/']]);
  });
});
