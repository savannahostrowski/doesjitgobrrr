import { expect, test } from '@playwright/test';
import runsFixture from './fixtures/runs.json' with { type: 'json' };
import { mockApi } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('homepage shows the archive and links to the full benchmark history', async ({
  page,
}) => {
  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: 'So long, nightly runs.' }),
  ).toBeVisible();
  await expect(page.getByRole('banner')).toHaveCount(0);
  await expect(page.getByRole('contentinfo')).toHaveCount(0);

  await page.getByRole('link', { name: 'Explore past benchmarks' }).click();
  await expect(page).toHaveURL(/\/benchmarks(?:\?|$)/);
  await expect(page.getByRole('button', { name: 'All time' })).toHaveClass(
    /active/,
  );
  await expect(page.getByRole('banner')).toBeVisible();
});

test('old homepage links open the chart with their filters', async ({ page }) => {
  await page.goto('/?range=7&goals=10&changes=1');

  await expect(page).toHaveURL('/benchmarks?range=7&goals=10&changes=1');
  await expect(
    page.getByText('Nightly benchmark runs have ended.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Last 7 days' })).toHaveClass(
    /active/,
  );
  await expect(page.getByRole('button', { name: /^Changes/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('link', { name: 'About the archive' }).click();
  await expect(
    page.getByRole('heading', { name: 'So long, nightly runs.' }),
  ).toBeVisible();
});

test('benchmarks page loads with header and chart controls', async ({ page }) => {
  await page.goto('/benchmarks');

  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.locator('.header-logo')).toBeVisible();

  // Chart date range controls appear once data resolves
  await expect(page.getByRole('button', { name: 'Last 7 days' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Last 30 days' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'All time' })).toBeVisible();
});

test('date range filter updates active state', async ({ page }) => {
  await page.goto('/benchmarks');

  const sevenDays = page.getByRole('button', { name: 'Last 7 days' });
  const allTime = page.getByRole('button', { name: 'All time' });

  await expect(allTime).toHaveClass(/active/);

  await sevenDays.click();
  await expect(sevenDays).toHaveClass(/active/);
  await expect(allTime).not.toHaveClass(/active/);
});

test('date range syncs to URL ?range= and stays out of URL on default', async ({
  page,
}) => {
  await page.goto('/benchmarks');

  // All time is the default.
  await expect(page).not.toHaveURL(/[?&]range=/);

  await page.getByRole('button', { name: 'Last 7 days' }).click();
  await expect(page).toHaveURL(/[?&]range=7\b/);

  await page.getByRole('button', { name: 'Last 30 days' }).click();
  await expect(page).toHaveURL(/[?&]range=30\b/);

  await page.getByRole('button', { name: 'All time' }).click();
  await expect(page).not.toHaveURL(/[?&]range=/);
});

test('?range= in URL applies on initial load', async ({ page }) => {
  await page.goto('/benchmarks?range=7');
  await expect(
    page.getByRole('button', { name: 'Last 7 days' }),
  ).toHaveClass(/active/);

  await page.goto('/benchmarks?range=30');
  await expect(
    page.getByRole('button', { name: 'Last 30 days' }),
  ).toHaveClass(/active/);

  await page.goto('/benchmarks?range=all');
  await expect(
    page.getByRole('button', { name: 'All time' }),
  ).toHaveClass(/active/);
});

test('invalid ?range= falls back to all time', async ({ page }) => {
  await page.goto('/benchmarks?range=garbage');
  await expect(
    page.getByRole('button', { name: 'All time' }),
  ).toHaveClass(/active/);
});

test('theme toggle switches between light and dark', async ({ page }) => {
  await page.goto('/benchmarks');

  const desktopNav = page.locator('.header-nav-desktop');
  const themeToggle = desktopNav.getByRole('button', { name: 'Toggle theme' });
  await expect(themeToggle).toBeVisible();

  const htmlEl = page.locator('html');
  const initialTheme = await htmlEl.getAttribute('data-theme');

  await themeToggle.click();

  const newTheme = await htmlEl.getAttribute('data-theme');
  expect(newTheme).not.toBe(initialTheme);
  expect(['dark', 'light']).toContain(newTheme);
});

test('page has accessible skip-to-content link', async ({ page }) => {
  await page.goto('/benchmarks');

  // Skip link exists (visually hidden until focused); screen readers can still reach it.
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skipLink).toBeAttached();
});

test('navigates to about page and renders its content', async ({ page }) => {
  await page.goto('/benchmarks');

  const desktopNav = page.locator('.header-nav-desktop');
  await desktopNav.getByRole('link', { name: 'About' }).click();

  await expect(page).toHaveURL('/about');
  await expect(page.getByRole('heading', { name: 'What is this?' })).toBeVisible();
});

test('error state retry button refetches data successfully', async ({ page }) => {
  // Clear the mockApi handler so our fail-then-succeed mock is the only one.
  await page.unroute('**/data/summary-*.json');

  let callCount = 0;
  await page.route('**/data/summary-*.json', async (route) => {
    callCount++;
    if (callCount === 1) {
      // Abort forces fetch() itself to reject, which unambiguously triggers
      // the error state. Status 500 was flaky here — the response landed
      // but the app stayed in loading.
      await route.abort('failed');
    } else {
      await route.fulfill({ json: runsFixture });
    }
  });

  await page.goto('/benchmarks');

  // ErrorState renders on failure
  await expect(page.getByText('Failed to load benchmark data')).toBeVisible();

  const retryButton = page.getByRole('button', { name: /try again/i });
  await expect(retryButton).toBeVisible();
  await retryButton.click();

  // After retry, normal chart controls reappear
  await expect(page.getByRole('button', { name: 'Last 30 days' })).toBeVisible();
  expect(callCount).toBe(2);
});
