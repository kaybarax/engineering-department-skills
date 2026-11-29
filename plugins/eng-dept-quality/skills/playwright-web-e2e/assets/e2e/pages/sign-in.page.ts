import type { Page } from '@playwright/test';

/**
 * The app's /login page, then the identity provider's own form. The labels fit Keycloak and most English provider pages,
 * with user name and password on one page or on two. Change them here if yours differ.
 */
export class SignInPage {
  constructor(private readonly page: Page) {}

  async open(returnTo = '/'): Promise<void> {
    await this.page.goto(`/login?next=${encodeURIComponent(returnTo)}`);
  }

  async submit(email: string, password: string): Promise<void> {
    const page = this.page;
    const app = new URL(page.url()).origin;
    // A link or button on /login that leads to GET /api/v1/auth/login, which redirects to the provider.
    // Inside <main>, because a page header often has a second one.
    const main = page.getByRole('main');
    await main.getByRole('link', { name: 'Sign in' }).or(main.getByRole('button', { name: 'Sign in' })).click();
    await page.waitForURL((url) => url.origin !== app);

    await page.getByLabel(/^\s*(user ?name|e-?mail)/i).fill(email);
    // Anchored: "Show password" buttons have a label too. Label text may start with white space.
    const secret = page.getByLabel(/^\s*password\b/i);
    const next = page.getByRole('button', { name: /^(next|continue)$/i });
    await secret.or(next).first().waitFor();
    if (!(await secret.isVisible())) await next.click();
    await secret.fill(password);
    await page.getByRole('button', { name: /^(sign ?in|log ?in|continue)$/i }).click();
    await page.waitForURL((url) => url.origin === app);
  }
}
