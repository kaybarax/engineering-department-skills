import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { map, of } from 'rxjs';
import { SessionService } from './session.service';

/** Navigation convenience. The gateway decides what a user may read or change. */
export const authGuard: CanActivateFn = (_route, state) => {
  const session = inject(SessionService);
  const login = inject(Router).createUrlTree(['/login'], { queryParams: { next: state.url } });
  const known = session.user() ? of(true) : session.load();
  return known.pipe(map((ok) => ok || login));
};
