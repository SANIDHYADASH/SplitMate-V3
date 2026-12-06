import { expect, test } from '@playwright/test';

test.describe('public pages', () => {
  test('landing page renders the brand and auth links', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'SplitMate home' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
    // No horizontal scrolling at any viewport.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('protected pages redirect to sign-in with a safe next param', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/);
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('login form validates before calling the server', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();
    await expect(page.getByText('Enter your password')).toBeVisible();
  });

  test('register form enforces the password policy', async ({ page }) => {
    await page.goto('/register');
    await page.getByLabel('Full name').fill('Test User');
    await page.getByLabel('Email').fill('someone@example.com');
    await page.getByLabel('Password', { exact: true }).fill('short');
    await page.getByLabel('Confirm password').fill('different');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Use at least 8 characters')).toBeVisible();
  });

  test('offline page is available without a session', async ({ page }) => {
    await page.goto('/offline');
    await expect(page.getByRole('heading', { name: /offline/i })).toBeVisible();
  });
});

test.describe('link previews', () => {
  test('home page has Open Graph and Twitter card tags', async ({ page, request }) => {
    await page.goto('/');
    const image = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(image).toMatch(/^https?:\/\/.+\/opengraph-image/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /SplitMate/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');

    const res = await request.get(new URL(image!).pathname + new URL(image!).search);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
  });

  test('shared join links preview as an invitation', async ({ page }) => {
    await page.goto('/join/ABCD');
    await expect(page).toHaveURL(/\/login\?next=%2Fjoin%2FABCD$/);
    await expect(page).toHaveTitle('Join a workspace on SplitMate');
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      'content',
      'Join a workspace on SplitMate',
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/opengraph-image/);
  });
});

test.describe('PWA', () => {
  test('manifest, icons and service worker are served publicly', async ({ request }) => {
    const manifest = await request.get('/manifest.webmanifest');
    expect(manifest.status()).toBe(200);
    const body = (await manifest.json()) as { start_url: string; display: string; icons: { src: string }[] };
    expect(body.start_url).toBe('/dashboard');
    expect(body.display).toBe('standalone');
    for (const icon of body.icons) {
      const res = await request.get(icon.src);
      expect(res.status(), icon.src).toBe(200);
    }

    const sw = await request.get('/sw.js');
    expect(sw.status()).toBe(200);
    expect(sw.headers()['cache-control']).toContain('no-store');
  });

  test('security headers are present', async ({ request }) => {
    const res = await request.get('/login');
    const headers = res.headers();
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['strict-transport-security']).toContain('max-age=');
    expect(headers['x-powered-by']).toBeUndefined();
  });
});
