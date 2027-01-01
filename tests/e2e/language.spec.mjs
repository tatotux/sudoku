import { test, expect } from '@playwright/test';

test.use({ locale: 'es-CR' });
test('switching the language keeps the daily game and browser preference', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang','es');
  await expect(page.locator('h1')).toContainText('Un pequeño reto.');
  await expect(page.getByRole('heading', {name:'Fácil'})).toBeVisible();
  await page.locator('[data-action=daily]').click();
  await expect(page.locator('.number-key').first()).toBeVisible();
  const current = () => page.evaluate(()=>JSON.parse(localStorage.getItem('nueve.state.v1:guest')).currentId);
  const first = await current();
  expect(first).toBeTruthy();
  await page.getByRole('button',{name:'English'}).click();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.locator('[data-action=cell]').first()).toHaveAttribute('aria-label',/Row/);
  await page.reload();
  await expect(page.getByRole('button',{name:'Español'})).toBeVisible();
  expect(await current()).toBe(first);
});
