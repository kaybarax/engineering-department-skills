import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// List every distinct page or state. An unlisted page is an untested page.
const PAGES: { name: string; path: string; open?: (page: Page) => Promise<void> }[] = [
  { name: 'home', path: '/' },
  // { name: 'menu open', path: '/', open: (page) => page.getByRole('button', { name: 'Menu' }).click() },
];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function visit(page: Page, entry: (typeof PAGES)[number]) {
  const response = await page.goto(entry.path);
  expect(response?.ok(), `${entry.path} must load`).toBe(true);
  await entry.open?.(page);
}

for (const entry of PAGES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${entry.name} (${theme}) has no axe violations`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await visit(page, entry);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      expect(summary).toEqual([]);
    });
  }

  test(`${entry.name} has a title, language, one main and one h1`, async ({ page }) => {
    await visit(page, entry);
    expect(await page.title()).not.toBe('');
    await expect(page.locator('html')).toHaveAttribute('lang', /.+/);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  });

  test(`${entry.name} can be walked with the keyboard and shows focus`, async ({ page }) => {
    await visit(page, entry);
    const seen = new Set<string>();
    const problems: string[] = [];
    let finished = false;
    for (let i = 0; i < 300 && !finished; i++) {
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement) || el === document.body) return null;
        const tagged = (el.dataset.a11yId ??= crypto.randomUUID());
        // Compare with the unfocused style, so a permanent border does not count as a focus indicator.
        const look = () => {
          const s = getComputedStyle(el);
          return [s.outlineStyle === 'none' ? '' : `${s.outlineWidth} ${s.outlineColor}`, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationLine].join('|');
        };
        el.style.transition = 'none';
        const focused = look();
        const box = el.getBoundingClientRect();
        el.blur();
        const blurred = look();
        el.focus({ focusVisible: true } as FocusOptions);
        return { id: tagged, html: el.outerHTML.slice(0, 120), visible: focused !== blurred, offscreen: box.width === 0 || box.height === 0 };
      });
      if (!focus) {
        finished = seen.size > 0 || i > 0;
        continue;
      }
      if (seen.has(focus.id)) {
        // Seeing the first element again is a full cycle; any other repeat is a trap.
        finished = true;
        if ([...seen][0] !== focus.id) problems.push(`keyboard trap at ${focus.html}`);
        continue;
      }
      seen.add(focus.id);
      if (!focus.visible) problems.push(`no visible focus: ${focus.html}`);
      if (focus.offscreen) problems.push(`focus on an invisible element: ${focus.html}`);
    }
    expect(problems).toEqual([]);
    const focusable = await page
      .locator('a[href], button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled)')
      .filter({ visible: true })
      .count();
    expect(seen.size > 0 || focusable === 0, 'controls exist but none took focus').toBe(true);
  });

  test(`${entry.name} reflows at 320 CSS pixels`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await visit(page, entry);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'horizontal scrolling at 320px (WCAG 1.4.10)').toBeLessThanOrEqual(0);
  });
}
