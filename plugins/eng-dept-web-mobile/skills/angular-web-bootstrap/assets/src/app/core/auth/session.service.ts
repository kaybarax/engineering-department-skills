import { DOCUMENT } from '@angular/common';
import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { catchError, defer, finalize, map, type Observable, of, shareReplay, switchMap, tap, throwError } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { AUTH_PATHS, type LogoutResult, type Me, safeReturnPath } from './auth-contract';

const isUnauthorized = (error: unknown) => error instanceof HttpErrorResponse && error.status === 401;

/** The provider's logout page or a path of this site. `javascript:` and the like would run in this page. */
function logoutTarget(url: unknown): string {
  const allowed = typeof url === 'string' && url !== '' && /^https?:$/.test(URL.parse(url, 'http://site.invalid')?.protocol ?? '');
  return allowed ? url : '/';
}

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly api = inject(APP_CONFIG).apiBaseUrl;
  private readonly document = inject(DOCUMENT);
  // HttpBackend skips interceptors, so refreshing can never trigger another refresh.
  private readonly http = new HttpClient(inject(HttpBackend));
  private refreshing?: Observable<boolean>;
  private readonly state = signal<Me | null>(null);
  readonly user = this.state.asReadonly();
  /** Counts changes of `state`, so a late answer cannot bring back a user who has gone. */
  private changes = 0;
  /** The last user of this page. What the page shows and caches belongs to them. */
  private owner: Me | null = null;
  private asking = false;
  private leaving = false;

  constructor() {
    const view = this.document.defaultView;
    const check = () => {
      if (this.document.visibilityState === 'visible') this.revalidate();
    };
    const events = ['focus', 'visibilitychange', 'pageshow'];
    for (const event of events) view?.addEventListener(event, check);
    inject(DestroyRef).onDestroy(() => {
      for (const event of events) view?.removeEventListener(event, check);
    });
  }

  /**
   * True: signed in. False: signed out. Error: not known now (provider down, origin refused, no network); the session is
   * kept. The access cookie lives for minutes, the session for days: one refresh before giving up.
   */
  load(): Observable<boolean> {
    let before = 0;
    return defer(() => {
      before = this.changes;
      return this.me();
    }).pipe(
      catchError((error: unknown) => {
        if (!isUnauthorized(error)) return throwError(() => error);
        return this.refresh().pipe(switchMap((ok) => (ok ? this.me() : of(null))));
      }),
      tap((user) => {
        if (before === this.changes) this.set(user);
      }),
      map(() => this.state() !== null),
    );
  }

  /**
   * All tabs share the cookies: another one may have signed out, or in as someone else. Then the page starts again, so
   * nothing of the old user stays and the guard decides. Not known now: the user is kept.
   */
  private revalidate(): void {
    if (!this.owner || this.asking) return;
    this.asking = true;
    const signedIn = this.state() !== null;
    this.load()
      .pipe(finalize(() => (this.asking = false)))
      .subscribe({
        next: (ok) => {
          if (signedIn && !ok && !this.leaving) this.document.location.reload();
        },
        error: () => undefined,
      });
  }

  private set(user: Me | null): void {
    if (JSON.stringify(user) !== JSON.stringify(this.state())) this.changes += 1;
    this.state.set(user);
    const other = user && this.owner && (user.sub !== this.owner.sub || user.tenant_id !== this.owner.tenant_id);
    this.owner = user ?? this.owner;
    if (other) this.document.location.reload();
  }

  /** Parallel 401s share one refresh. Only 401 says that the session is over. */
  refresh(): Observable<boolean> {
    this.refreshing ??= this.http.post(this.api + AUTH_PATHS.refresh, null, { withCredentials: true }).pipe(
      map(() => true),
      catchError((error: unknown) => {
        if (!isUnauthorized(error)) return throwError(() => error);
        this.set(null);
        return of(false);
      }),
      finalize(() => (this.refreshing = undefined)),
      shareReplay(1),
    );
    return this.refreshing;
  }

  /** Where the browser must navigate to sign in; it comes back to `returnTo`. */
  loginUrl(returnTo: string): string {
    return `${this.api}${AUTH_PATHS.login}?return_to=${encodeURIComponent(safeReturnPath(returnTo))}`;
  }

  logout(): Observable<void> {
    return this.http.post<LogoutResult | null>(this.api + AUTH_PATHS.logout, null, { withCredentials: true }).pipe(
      map((answer) => {
        this.leaving = true;
        this.set(null);
        this.document.location.assign(logoutTarget(answer?.logout_url));
      }),
    );
  }

  private me(): Observable<Me> {
    return this.http.get<Me>(this.api + AUTH_PATHS.me, { withCredentials: true });
  }
}
