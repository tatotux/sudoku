// spec: specs/sudoku.plan.md
import { test, expect } from '@playwright/test';
import { SudokuPage } from './sudoku.page.mjs';
import { generatePuzzle } from '../../public/js/engine.js';
const levelNames = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };
async function easy(request) { return (await (await request.get('/api/puzzles')).json()).puzzles.find(p => p.difficulty === 'easy'); }

test('library has four difficulty levels and adapts to iPhone', async ({ page, request }, testInfo) => {
  const puzzles = (await (await request.get('/api/puzzles')).json()).puzzles;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'A small challenge. A deep breath.' })).toBeVisible();
  await page.screenshot({ path: `artifacts/${testInfo.project.name}-home.png`, fullPage: true });
  await page.goto('/#library');
  for (const [key, label] of Object.entries(levelNames)) {
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(page.locator('.puzzle-card')).toHaveCount(puzzles.filter(p => p.difficulty === key).length);
  }
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone'); expect(manifest.icons).toHaveLength(2);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('notes, undo, redo and saved game survive reload', async ({ page, request }, testInfo) => {
  const p = await easy(request), ui = new SudokuPage(page), index = [...p.puzzle].findIndex(n => n === '0'), correct = Number(p.solution[index]);
  await ui.start(p);
  await expect(ui.board.getByRole('button')).toHaveCount(81);
  expect(await ui.board.evaluate(el => el.childNodes.length)).toBe(81);
  const first = await ui.cell(0).boundingBox(), ninth = await ui.cell(8).boundingBox(), nextRow = await ui.cell(9).boundingBox();
  expect(ninth.y).toBe(first.y); expect(nextRow.y).toBeGreaterThan(first.y);
  await ui.cell(index).click(); await ui.notes.click(); await ui.number(correct).click();
  await expect(ui.cell(index)).toHaveAccessibleName(new RegExp(`notes ${correct}`));
  await ui.notes.click(); await ui.number(correct).click(); await expect(ui.cell(index)).toHaveText(String(correct));
  await ui.undo.click(); await expect(ui.cell(index)).toHaveAccessibleName(/empty/);
  await ui.redo.click(); await expect(ui.cell(index)).toHaveText(String(correct));
  const fixed = [...p.puzzle].findIndex(n => n !== '0');
  await ui.cell(fixed).click(); await ui.number(1).click(); await expect(ui.cell(fixed)).toHaveText(p.puzzle[fixed]);
  await page.screenshot({ path: `artifacts/${testInfo.project.name}-game.png`, fullPage: true });
  await ui.saveExit.click(); await page.reload(); await ui.resume.click();
  await expect(ui.cell(index)).toHaveText(String(correct));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('pause hides the board and hint counts as assistance', async ({ page, request }) => {
  const ui = new SudokuPage(page); await ui.start(await easy(request));
  await page.getByRole('button', { name: 'Pause game', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Take a breath.' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to the game' }).click();
  await page.getByRole('button', { name: 'Ask for a hint', exact: true }).click();
  await page.getByRole('button', { name: 'Reveal cell', exact: true }).click();
  await expect(page.getByText('Mistakes: 0 · Hints: 1', { exact: true })).toBeVisible();
});

test('completing a Sudoku records one victory in history', async ({ page, request }) => {
  const p = await easy(request), ui = new SudokuPage(page); await ui.start(p);
  for (let i = 0; i < 81; i++) if (p.puzzle[i] === '0') { await ui.cell(i).click(); await ui.number(Number(p.solution[i])).click(); }
  await expect(page.getByRole('heading', { name: 'Everything found its place.' })).toBeVisible();
  await page.getByRole('button', { name: 'See my progress' }).click();
  await expect(page.getByRole('button', { name: 'View game' })).toHaveCount(1);
  await expect(page.getByText(/Completed/, { exact: false }).last()).toBeVisible();
});

test('offline reload keeps the installed shell and game progress', async ({ page, context, request }) => {
  const p = await easy(request), ui = new SudokuPage(page), index = [...p.puzzle].findIndex(n => n === '0');
  await ui.start(p);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await ui.cell(index).click(); await ui.number(Number(p.solution[index])).click(); await ui.saveExit.click();
  await context.setOffline(true); await page.reload(); await ui.resume.click();
  await expect(ui.cell(index)).toHaveText(p.solution[index]);
  await context.setOffline(false);
});

test('account progress is available in a second isolated device', async ({ page, browser, request }) => {
  const ui = new SudokuPage(page), p = await easy(request), email = `player-${crypto.randomUUID()}@example.test`;
  await page.goto('/'); await ui.register(email);
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await ui.start(p); const index = [...p.puzzle].findIndex(n => n === '0');
  await ui.cell(index).click(); await ui.number(Number(p.solution[index])).click(); await ui.saveExit.click();
  await expect.poll(async () => (await (await page.request.get('/api/games')).json()).games.length).toBe(1);
  const other = await browser.newContext();
  try {
    const second = await other.newPage(); await second.goto('/');
    await second.getByRole('button', { name: 'My account', exact: true }).click();
    await second.getByLabel('Email', { exact: true }).fill(email); await second.getByLabel('Password', { exact: true }).fill('long-test-password-123');
    await second.getByRole('button', { name: 'Sign in', exact: true }).click();
    const ui2 = new SudokuPage(second); await ui2.resume.click(); await expect(ui2.cell(index)).toHaveText(p.solution[index]);
  } finally { await other.close(); }
});

test('admin draft publication becomes available to independent users', async ({ page, browser }, testInfo) => {
  await page.goto('/#admin');
  await expect(page.getByRole('heading', { name: 'The nueve. workshop' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-admin-password-123');
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.goto('/#admin');
  const p = generatePuzzle({ difficulty: 'easy', seed: 'publish-' + testInfo.project.name }); p.title = `Published ${testInfo.project.name}`;
  await page.getByLabel('Name', { exact: true }).fill(p.title);
  await page.getByLabel('Board', { exact: true }).fill(p.puzzle);
  await page.getByRole('button', { name: 'Check board' }).click();
  await expect(page.getByText('1 puzzles checked')).toBeVisible();
  await page.getByRole('button', { name: 'Save as drafts' }).click();
  const row = page.locator('.admin-row').filter({ hasText: p.title });
  await expect(row).toContainText('Draft');
  const visitor = await browser.newContext();
  try {
    const before = await (await visitor.request.get('http://127.0.0.1:4175/api/puzzles')).json();
    expect(before.puzzles.some(x => x.id === p.id)).toBe(false);
    await row.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(row).toContainText('Visible to everyone');
    const tab = await visitor.newPage(); await tab.goto('http://127.0.0.1:4175/#library');
    await expect(tab.getByRole('heading', { name: p.title, exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await expect(row).toContainText('Draft');
  } finally { await visitor.close(); }
  await page.getByLabel('Board', { exact: true }).fill('1'.repeat(81));
  await page.getByRole('button', { name: 'Check board' }).click();
  await expect(page.getByRole('status').filter({ hasText: /between 17 and 80 clues/ })).toBeVisible();
});

test('offline account reload resynchronizes when connection returns', async ({ page, context, request }) => {
  const p = await easy(request), ui = new SudokuPage(page), email = `offline-${crypto.randomUUID()}@example.test`;
  await page.goto('/'); await ui.register(email); await expect(page.getByRole('dialog')).not.toBeVisible();
  await ui.start(p); await ui.saveExit.click();
  await expect.poll(async () => (await (await page.request.get('/api/games')).json()).games.length).toBe(1);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true); await page.reload(); await ui.resume.click();
  const index = [...p.puzzle].findIndex(n => n === '0');
  await ui.cell(index).click(); await ui.number(Number(p.solution[index])).click(); await ui.saveExit.click();
  await context.setOffline(false);
  await expect.poll(async () => (await (await page.request.get('/api/games')).json()).games[0].game.board[index]).toBe(Number(p.solution[index]));
});

test('concurrent offline edits preserve both game branches', async ({ page, context, browser, request }) => {
  const p = await easy(request), ui = new SudokuPage(page), email = `conflict-${crypto.randomUUID()}@example.test`;
  const empty = [...p.puzzle].flatMap((n, i) => n === '0' ? [i] : []);
  await page.goto('/'); await ui.register(email); await expect(page.getByRole('dialog')).not.toBeVisible();
  await ui.start(p); await ui.saveExit.click();
  await expect.poll(async () => (await (await page.request.get('/api/games')).json()).games.length).toBe(1);
  const other = await browser.newContext();
  try {
    const second = await other.newPage(); await second.goto('http://127.0.0.1:4175/');
    await second.getByRole('button', { name: 'My account', exact: true }).click();
    await second.getByLabel('Email', { exact: true }).fill(email); await second.getByLabel('Password', { exact: true }).fill('long-test-password-123');
    await second.getByRole('button', { name: 'Sign in', exact: true }).click();
    const ui2 = new SudokuPage(second); await ui2.resume.click();
    await context.setOffline(true); await ui.resume.click();
    await ui.cell(empty[0]).click(); await ui.number(Number(p.solution[empty[0]])).click(); await ui.saveExit.click();
    await ui2.cell(empty[1]).click(); await ui2.number(Number(p.solution[empty[1]])).click(); await ui2.saveExit.click();
    await expect.poll(async () => (await (await second.request.get('/api/games')).json()).games[0].game.board[empty[1]]).toBe(Number(p.solution[empty[1]]));
    await context.setOffline(false);
    await expect(page.getByRole('status')).toContainText('We kept both games');
    await page.goto('/#history'); await expect(page.getByRole('button', { name: 'Continue', exact: true })).toHaveCount(2);
    await page.goto('/#settings'); await page.getByRole('button', { name: 'Sync now' }).click();
    await expect.poll(async () => (await (await page.request.get('/api/games')).json()).games.length).toBe(2);
    const games = (await (await page.request.get('/api/games')).json()).games.map(g => g.game);
    expect(games.some(g => g.board[empty[0]] === Number(p.solution[empty[0]]) && !g.board[empty[1]])).toBe(true);
    expect(games.some(g => g.board[empty[1]] === Number(p.solution[empty[1]]) && !g.board[empty[0]])).toBe(true);
  } finally { await context.setOffline(false); await other.close(); }
});
