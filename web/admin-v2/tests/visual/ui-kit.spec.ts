import { test, expect } from '@playwright/test';

const VIEWPORTS = [
  { width: 1440, height: 900, label: '1440x900' },
  { width: 1280, height: 720, label: '1280x720' },
] as const;

test('Login screen renders cleanly on /', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('login-light-1440x900.png'), fullPage: true });
});

for (const vp of VIEWPORTS) {
  for (const theme of ['light', 'dark'] as const) {
    test(`UI Kit renders cleanly in ${theme} mode at ${vp.label}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/dev/ui-kit');
      if (theme === 'dark') {
        await page
          .getByRole('button', { name: 'Toggle Light and Dark theme' })
          .evaluate((el) => (el as HTMLElement).click());
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByText('Sales Register (Sandbox Preview)')).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(`ui-kit-${theme}-${vp.label}.png`),
        fullPage: true,
      });
    });
  }
}

test('Sidebar navigation switches cleanly across all 6 templates', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/dev/ui-kit');

  const navTargets = [
    { sidebar: 'Document Entry', heading: 'Create Tax Invoice (Live Integer-Paise Engine)' },
    { sidebar: 'Buttons & Badges', heading: '13 Semantic Button Roles & Status Badges' },
    { sidebar: 'Workspace Split', heading: 'Workspace Split Template (Settings / Recon / Master Data)' },
    { sidebar: 'Analytics 360', heading: 'Analytics 360 Template (Dashboard / Customer 360 / Financials)' },
    { sidebar: 'Auth Full-Screen', heading: 'Enterprise Web Admin Portal' },
    { sidebar: 'Register Template', heading: 'Sales Register (Sandbox Preview)' },
  ] as const;

  for (const target of navTargets) {
    await page
      .locator('.erp-sidebar')
      .getByRole('button', { name: target.sidebar })
      .evaluate((el) => (el as HTMLElement).click());
    await expect(page.getByText(target.heading)).toBeVisible();
  }
});
