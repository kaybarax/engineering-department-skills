import { DOCUMENT } from '@angular/common';
import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { catchError, finalize, map, type Observable, of, shareReplay, switchMap, tap, throwError } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { AUTH_PATHS, type LogoutResult, type Me, safeReturnPath } from './auth-contract';

const isUnauthorized = (error: unknown) => error instanceof HttpErrorResponse && error.status === 401;

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly api = inject(APP_CONFIG).apiBaseUrl;
  private readonly document = inject(DOCUMENT);
  // HttpBackend skips interceptors, so refreshing can never trigger another refresh.
  private readonly http = new HttpClient(inject(HttpBackend));
  private refreshing?: Observable<boolean>;
  private readonly state = signal<Me | null>(null);
  readonly user = this.state.asReadonly();

  /**
   * True: signed in. False: signed out. Error: not known now (provider down, origin refused, no network); the session is
   * kept. The access cookie lives for minutes, the session for days: one refresh before giving up.
   */
  load(): Observable<boolean> {
    return this.me().pipe(
      catchError((error: unknown) => {
        if (!isUnauthorized(error)) return throwError(() => error);
        return this.refresh().pipe(switchMap((ok) => (ok ? this.me() : of(null))));
      }),
      tap((user) => this.state.set(user)),
      map((user) => user !== null),
    );
  }

  /** Parallel 401s share one refresh. Only 401 says that the session is over. */
  refresh(): Observable<boolean> {
    this.refreshing ??= this.http.post(this.api + AUTH_PATHS.refresh, null, { withCredentials: true }).pipe(
      map(() => true),
      catchError((error: unknown) => (isUnauthorized(error) ? of(false) : throwError(() => error))),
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
    return this.http.post<LogoutResult>(this.api + AUTH_PATHS.logout, null, { withCredentials: true }).pipe(
      tap(() => this.state.set(null)),
      map(({ logout_url }) => this.document.location.assign(logout_url ?? '/')),
    );
  }

  private me(): Observable<Me> {
    return this.http.get<Me>(this.api + AUTH_PATHS.me, { withCredentials: true });
  }
}
