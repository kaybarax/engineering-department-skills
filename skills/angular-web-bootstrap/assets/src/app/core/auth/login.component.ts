import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { SessionService } from './session.service';

const MESSAGES: Readonly<Record<string, string>> = {
  access_denied: 'Sign-in was cancelled.',
  state_mismatch: 'This sign-in took too long or was started in another browser. Please try again.',
  provider_unavailable: 'Sign-in is not available right now. Please try again later.',
};

/** Route: { path: 'login', title: 'Sign in', loadComponent: () => import('./core/auth/login.component').then((m) => m.LoginComponent) } */
@Component({
  selector: 'app-login',
  template: `
    <h1>Sign in</h1>
    @if (message(); as text) {
      <p role="alert">{{ text }}</p>
    }
    <a [href]="url()">Sign in</a>
  `,
})
export class LoginComponent {
  private readonly session = inject(SessionService);
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });
  readonly url = computed(() => this.session.loginUrl(this.params().get('next') ?? '/'));
  readonly message = computed(() => {
    const error = this.params().get('error');
    return error && (MESSAGES[error] ?? 'Sign-in failed. Please try again.');
  });
}
