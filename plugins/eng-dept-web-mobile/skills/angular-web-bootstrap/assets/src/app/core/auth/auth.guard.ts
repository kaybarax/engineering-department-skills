import { inject } from '@angular/core';
import { type CanActivateFn, RedirectCommand, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { SessionService } from './session.service';

/** Navigation convenience. The gateway decides what a user may read or change. */
export const authGuard: CanActivateFn = (_route, state) => {
  const session = inject(SessionService);
  const router = inject(Router);
  const login = router.createUrlTree(['/login'], { queryParams: { next: state.url } });
  // The address stays, so a reload tries again.
  const unavailable = new RedirectCommand(router.parseUrl('/unavailable'), { skipLocationChange: true });
  const known = session.user() ? of(true) : session.load();
  return known.pipe(
    map((ok) => ok || login),
    catchError(() => of(unavailable)),
  );
};
