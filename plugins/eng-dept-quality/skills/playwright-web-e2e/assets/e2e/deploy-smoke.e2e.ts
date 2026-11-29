import { expect, test } from '@playwright/test';

// Read-only: safe against any environment.
test.describe('deploy smoke', { tag: '@smoke' }, () => {
  test('service reports ready', async ({ request }) => {
    const response = await request.get('/health/ready');
    expect(response.status()).toBe(200);
  });

  test('home page renders without script errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    // Replace with the page's own heading so an error page cannot pass.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('<replace: home heading>');
    expect(errors).toEqual([]);
  });
});
