import { DOCUMENT } from '@angular/common';
import { Component, inject } from '@angular/core';

/** Route: { path: 'unavailable', title: 'Not available', loadComponent: () => import('./core/auth/unavailable.component').then((m) => m.UnavailableComponent) } */
@Component({
  selector: 'app-unavailable',
  template: `
    <h1>Something went wrong</h1>
    <p role="alert">Your session could not be checked. Please try again later.</p>
    <button type="button" (click)="retry()">Try again</button>
  `,
})
export class UnavailableComponent {
  private readonly document = inject(DOCUMENT);
  retry(): void {
    this.document.location.reload();
  }
}
