import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../server/server.mjs';
import { openStore, createUser } from '../server/store.mjs';
import { createGame, enterNumber } from '../public/js/model.js';
import { generatePuzzle } from '../public/js/engine.js';
let server, db, origin;
const password = 'test-password-long-enough';
before(async () => {
  db = openStore(':memory:');
  await createUser(db, { email: 'admin@example.test', password, role: 'admin' });
  ({ server } = createApp({ database: db })); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
async function request(path, { method = 'GET', body, cookie, suppliedOrigin = origin } = {}) {
  const response = await fetch(origin + '/api' + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), Origin: suppliedOrigin, ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0], headers: response.headers };
}
async function register(email) { return request('/auth/register', { method: 'POST', body: { email, password, name: 'Player' } }); }

test('registration creates ordinary users and HttpOnly sessions, not self-appointed admins', async () => {
  const result = await request('/auth/register', { method: 'POST', body: { email: 'user@example.test', name: 'User', password, role: 'admin' } });
  assert.equal(result.status, 201); assert.equal(result.data.user.role, 'user'); assert.ok(result.headers.get('set-cookie').includes('HttpOnly'));
  assert.equal((await request('/auth/me', { cookie: result.cookie })).data.user.email, 'user@example.test');
  assert.equal((await request('/admin/puzzles', { cookie: result.cookie })).status, 403);
  assert.equal((await request('/admin/puzzles')).status, 401);
  assert.equal((await request('/auth/login', { method: 'POST', body: { email: 'user@example.test', password: 'wrong' } })).status, 401);
  assert.equal((await request('/auth/register', { method: 'POST', body: { email: 'short@example.test', password: 'short' } })).status, 400);
});
test('rejects cross-origin writes and invalid JSON content types', async () => {
  assert.equal((await request('/auth/register', { method: 'POST', suppliedOrigin: 'https://evil.example', body: { email: 'evil@example.test', password } })).status, 403);
  const response = await fetch(origin + '/api/auth/register', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'text/plain' }, body: '{}' });
  assert.equal(response.status, 415);
});
test('private saves, optimistic version conflicts, reload and logout', async () => {
  const a = await register('a@example.test'), b = await register('b@example.test');
  const puzzle = (await request('/puzzles')).data.puzzles[0], game = createGame(puzzle);
  const first = await request('/games/' + game.id, { method: 'PUT', cookie: a.cookie, body: { game, baseVersion: 0 } });
  assert.equal(first.data.version, 1);
  const index = game.board.findIndex(n => !n); enterNumber(game, index, Number(puzzle.solution[index]));
  const conflict = await request('/games/' + game.id, { method: 'PUT', cookie: a.cookie, body: { game, baseVersion: 0 } });
  assert.equal(conflict.status, 409); assert.equal(conflict.data.current.game.board[index], 0);
  const update = await request('/games/' + game.id, { method: 'PUT', cookie: a.cookie, body: { game, baseVersion: 1 } });
  assert.equal(update.data.version, 2);
  assert.equal((await request('/games', { cookie: b.cookie })).data.games.length, 0);
  assert.equal((await request('/games', { cookie: a.cookie })).data.games[0].game.board[index], game.board[index]);
  assert.equal((await request('/games/' + game.id, { method: 'PUT', body: { game, baseVersion: 0 } })).status, 401);
  const fixed = game.board.findIndex((_, i) => Number(puzzle.puzzle[i])); game.board[fixed] = 0;
  assert.equal((await request('/games/' + game.id, { method: 'PUT', cookie: a.cookie, body: { game, baseVersion: 2 } })).status, 400);
  await request('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie });
  assert.equal((await request('/games', { cookie: a.cookie })).status, 401);
});
test('admin validates imports, deduplicates, publishes and unpublishes centrally', async () => {
  const login = await request('/auth/login', { method: 'POST', body: { email: 'admin@example.test', password } });
  const before = (await request('/puzzles')).data.puzzles.length;
  assert.equal(before, 80);
  const puzzle = generatePuzzle({ seed: 'new-admin-puzzle', difficulty: 'easy' });
  const result = await request('/admin/puzzles', { method: 'POST', cookie: login.cookie, body: { puzzles: [puzzle], published: false } });
  assert.equal(result.status, 201); assert.equal(result.data.added, 1);
  assert.equal((await request('/puzzles')).data.puzzles.length, before);
  const duplicate = await request('/admin/puzzles', { method: 'POST', cookie: login.cookie, body: { puzzles: [puzzle] } });
  assert.equal(duplicate.data.duplicates, 1);
  await request('/admin/puzzles/' + puzzle.id, { method: 'PATCH', cookie: login.cookie, body: { published: true } });
  assert.equal((await request('/puzzles')).data.puzzles.length, before + 1);
  await request('/admin/puzzles/' + puzzle.id, { method: 'PATCH', cookie: login.cookie, body: { published: false } });
  assert.equal((await request('/puzzles')).data.puzzles.length, before);
  assert.equal((await request('/admin/puzzles', { method: 'POST', cookie: login.cookie, body: { puzzles: [{ puzzle: '1'.repeat(81) }] } })).status, 422);
});
test('password change revokes previous sessions', async () => {
  const signup = await register('reset@example.test');
  const other = await request('/auth/login', { method: 'POST', body: { email: 'reset@example.test', password } });
  const changed = await request('/auth/password', { method: 'POST', cookie: signup.cookie, body: { currentPassword: password, newPassword: 'a-new-long-password' } });
  assert.equal(changed.status, 200);
  assert.equal((await request('/games', { cookie: other.cookie })).status, 401);
  assert.equal((await request('/games', { cookie: changed.cookie })).status, 200);
});

test('serves the app shell and modules without exposing server files', async () => {
  const page = await fetch(origin + '/');
  assert.equal(page.status, 200); assert.match(await page.text(), /nueve/);
  const module = await fetch(origin + '/js/app.js'); assert.equal(module.status, 200);
  assert.match(module.headers.get('content-type'), /javascript/);
  assert.equal((await fetch(origin + '/server/store.mjs')).status, 404);
});

test('a stale browser tab cannot sync into a different signed-in account', async () => {
  const a = await register('tab-a@example.test'), b = await register('tab-b@example.test');
  const response = await fetch(origin + '/api/games', { headers: { Cookie: b.cookie, 'X-Nueve-User': a.data.user.id } });
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /another tab/);
});
