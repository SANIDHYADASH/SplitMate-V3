import { expect, test } from '@playwright/test';

// Signed-in flows hit the live Supabase project, so they only run with a dedicated test account.
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test.describe('signed-in app', () => {
  test.skip(!email || !password, 'Set E2E_EMAIL and E2E_PASSWORD to run signed-in tests');

  test.beforeEach(async ({ page }) => {
    await page.goto('/login?next=/dashboard');
    await page.getByLabel('Email').fill(email!);
    await page.getByLabel('Password', { exact: true }).fill(password!);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('dashboard fits the viewport', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('global search opens with the keyboard and navigates to a page', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+k');
    const input = page.getByRole('combobox', { name: 'Search' });
    await expect(input).toBeFocused();
    await input.fill('notif');
    await expect(page.getByRole('option', { name: /^Notifications/ })).toBeVisible();
    await page.getByRole('option', { name: /^Notifications/ }).click();
    await expect(page).toHaveURL(/\/notifications$/);
  });

  test('notification bell opens the latest notifications', async ({ page }) => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(page.getByRole('link', { name: 'Notification settings' })).toBeVisible();
  });

  test('profile settings show the preferences form', async ({ page }) => {
    await page.goto('/settings/profile');
    await expect(page.getByText('Time zone', { exact: true })).toBeVisible();
    await expect(page.getByText('Date format', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });
});
