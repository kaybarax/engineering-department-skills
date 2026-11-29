import type { Page } from '@playwright/test';

/** The app's /login page, then the identity provider's own form. Adapt the labels to both pages. */
export class SignInPage {
  constructor(private readonly page: Page) {}

  async open(returnTo = '/'): Promise<void> {
    await this.page.goto(`/login?next=${encodeURIComponent(returnTo)}`);
  }

  async submit(email: string, password: string): Promise<void> {
    // A link or button on /login that leads to GET /api/v1/auth/login, which redirects to the provider.
    const start = this.page.getByRole('link', { name: 'Sign in' }).or(this.page.getByRole('button', { name: 'Sign in' }));
    await start.click();
    await this.page.getByLabel('Email').fill(email);
    await this.page.getByLabel('Password').fill(password);
    await this.page.getByRole('button', { name: 'Sign in' }).click();
  }
}
