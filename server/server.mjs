import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { openStore, createUser, verifyPassword, hashPassword, normalizeEmail, tokenHash } from './store.mjs';
import { validateState } from '../public/js/model.js';
const publicUser = row => row ? { id: row.id, email: row.email, name: row.name, role: row.role } : null;
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, extra });
export function createApp({ database, origin, production = false, registrations = true, authLimit = 15 } = {}) {
  const db = database || openStore();
  const root = path.resolve(fileURLToPath(new URL(production && existsSync(new URL('../dist/', import.meta.url)) ? '../dist/' : '../public/', import.meta.url)));
  if (production && (!origin || !origin.startsWith('https://'))) throw new Error('Production needs an HTTPS APP_ORIGIN.');
  const limits = new Map();
  function rate(key, max = 15) {
    const now = Date.now();
    if (limits.size > 10000) for (const [k, v] of limits) if (v.expires < now) limits.delete(k);
    let entry = limits.get(key);
    if (!entry || entry.expires < now) { entry = { count: 0, expires: now + 15 * 60 * 1000 }; limits.set(key, entry); }
    if (++entry.count > max) throw fail(429, 'Too many attempts. Try again in 15 minutes.');
  }
  function session(req) {
    const token = (req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith('nueve_session='))?.slice(14);
    if (!token) return null;
    return db.prepare('SELECT u.*, s.token FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?').get(tokenHash(token), Date.now());
  }
  function authenticate(req, admin = false) {
    const user = session(req);
    if (!user) throw fail(401, 'Sign in to continue.');
    if (req.headers['x-nueve-user'] && req.headers['x-nueve-user'] !== user.id) throw fail(401, 'The account changed in another tab. Sign in again.');
    if (admin && user.role !== 'admin') throw fail(403, 'This action needs an admin account.');
    return user;
  }
  function cookie(res, value, expires = 30 * 86400) {
    res.setHeader('Set-Cookie', `nueve_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${expires}${production ? '; Secure' : ''}`);
  }
  function signIn(res, user) {
    db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(tokenHash(token), user.id, Date.now() + 30 * 86400000);
    cookie(res, token);
  }
  async function body(req) {
    if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415, 'Use application/json.');
    let size = 0, chunks = [];
    for await (const chunk of req) { size += chunk.length; if (size > 4 * 1024 * 1024) throw fail(413, 'File too large (4 MB max).'); chunks.push(chunk); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw fail(400, 'Invalid JSON.'); }
  }
  function validateBatch(rows) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./validate-worker.mjs', import.meta.url), { workerData: rows, resourceLimits: { maxOldGenerationSizeMb: 64 } });
      const timer = setTimeout(() => { worker.terminate(); reject(fail(422, 'Validation took too long. Use a smaller batch.')); }, 30000);
      worker.once('message', result => { clearTimeout(timer); worker.terminate(); result.error ? reject(fail(422, result.error)) : resolve(result.puzzles); });
      worker.once('error', error => { clearTimeout(timer); reject(error); });
    });
  }
  const server = http.createServer(async (req, res) => {
    const json = (data, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    if (production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://localhost'), route = url.pathname, method = req.method;
      if (route.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(method)) {
          const expected = origin || `http://${req.headers.host}`;
          if (req.headers.origin !== expected || req.headers['sec-fetch-site'] === 'cross-site') throw fail(403, 'Origin not allowed.');
        }
        if (route === '/api/health' && method === 'GET') return json({ ok: true });
        if (route === '/api/auth/me' && method === 'GET') return json({ user: publicUser(session(req)), registrations });
        if (['/api/auth/register', '/api/auth/login'].includes(route) && method === 'POST') {
          rate(`auth:${req.socket.remoteAddress}`, authLimit);
          const input = await body(req);
          const email = normalizeEmail(input.email);
          if (route.endsWith('register')) {
            if (!registrations) throw fail(403, 'Sign-up is turned off.');
            let user;
            try { user = await createUser(db, { email, name: input.name, password: input.password }); }
            catch (error) { if (error.message.includes('UNIQUE')) throw fail(409, 'Could not create that account. Try signing in.'); throw error; }
            signIn(res, user); return json({ user }, 201);
          }
          const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
          // Equal-cost password derivation even for a missing user.
          const stored = user?.password || `${'0'.repeat(32)}:${'0'.repeat(128)}`;
          if (!await verifyPassword(input.password, stored) || !user) throw fail(401, 'Wrong email or password.');
          signIn(res, user); return json({ user: publicUser(user) });
        }
        if (route === '/api/auth/logout' && method === 'POST') {
          const user = session(req);
          if (user && req.headers['x-nueve-user'] && req.headers['x-nueve-user'] !== user.id) throw fail(401, 'The account changed in another tab. Reload the app.');
          if (user) db.prepare('DELETE FROM sessions WHERE token=?').run(user.token);
          cookie(res, '', 0); return json({ ok: true });
        }
        if (route === '/api/auth/password' && method === 'POST') {
          const user = authenticate(req); rate(`password:${user.id}`, 8);
          const input = await body(req);
          if (!await verifyPassword(input.currentPassword, user.password)) throw fail(401, 'Current password does not match.');
          const encoded = await hashPassword(input.newPassword);
          db.prepare('UPDATE users SET password=? WHERE id=?').run(encoded, user.id);
          db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
          signIn(res, user); return json({ ok: true });
        }
        if (route === '/api/puzzles' && method === 'GET') return json({ puzzles: db.prepare('SELECT data FROM puzzles WHERE published=1 ORDER BY created,id').all().map(r => JSON.parse(r.data)) });
        if (route === '/api/games' && method === 'GET') {
          const user = authenticate(req);
          return json({ games: db.prepare('SELECT data,version FROM games WHERE user_id=?').all(user.id).map(r => ({ game: JSON.parse(r.data), version: r.version })) });
        }
        if (route.startsWith('/api/games/') && method === 'PUT') {
          const user = authenticate(req), id = route.slice('/api/games/'.length), input = await body(req);
          if (input.game?.id !== id) throw fail(400, 'Invalid game id.');
          const current = db.prepare('SELECT data,version FROM games WHERE user_id=? AND id=?').get(user.id, id);
          if ((current?.version || 0) !== input.baseVersion) throw fail(409, 'There is another version of this game.', { current: current ? { game: JSON.parse(current.data), version: current.version } : null });
          const canonical = db.prepare('SELECT data FROM puzzles WHERE id=?').get(input.game?.puzzle?.id);
          if (!canonical) throw fail(422, 'The puzzle is not in the central catalog.');
          const checked = validateState({ version: 1, games: [{ ...input.game, puzzle: JSON.parse(canonical.data) }], customPuzzles: [] }, { full: false }).games[0];
          if (!current && db.prepare('SELECT count(*) AS n FROM games WHERE user_id=?').get(user.id).n >= 1000) throw fail(422, 'Limit of 1000 games reached. Export your history.');
          const version = (current?.version || 0) + 1;
          db.prepare('INSERT INTO games(id,user_id,data,version) VALUES(?,?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET data=excluded.data,version=excluded.version').run(id, user.id, JSON.stringify(checked), version);
          return json({ version });
        }
        if (route === '/api/admin/puzzles' && method === 'GET') {
          authenticate(req, true);
          return json({ puzzles: db.prepare('SELECT data,published FROM puzzles ORDER BY created DESC,id').all().map(r => ({ ...JSON.parse(r.data), published: !!r.published })) });
        }
        if (route === '/api/admin/puzzles' && method === 'POST') {
          const user = authenticate(req, true); rate(`import:${user.id}`, 30);
          const input = await body(req), rows = input.puzzles;
          if (!Array.isArray(rows) || !rows.length || rows.length > 200) throw fail(400, 'Import 1 to 200 puzzles.');
          const puzzles = await validateBatch(rows);
          let added = 0;
          db.exec('BEGIN');
          try {
            for (const puzzle of puzzles) added += Number(db.prepare('INSERT OR IGNORE INTO puzzles(id,data,published,created) VALUES(?,?,?,?)').run(puzzle.id, JSON.stringify(puzzle), input.published === true ? 1 : 0, new Date().toISOString()).changes);
            db.exec('COMMIT');
          } catch (error) { db.exec('ROLLBACK'); throw error; }
          return json({ added, duplicates: puzzles.length - added }, 201);
        }
        if (route.startsWith('/api/admin/puzzles/') && method === 'PATCH') {
          authenticate(req, true); const input = await body(req), id = route.slice('/api/admin/puzzles/'.length);
          const row = db.prepare('SELECT data FROM puzzles WHERE id=?').get(id);
          if (!row) throw fail(404, 'Puzzle not found.');
          if (typeof input.published !== 'boolean') throw fail(400, 'Say whether to publish the puzzle.');
          db.prepare('UPDATE puzzles SET published=? WHERE id=?').run(input.published ? 1 : 0, id);
          return json({ ok: true });
        }
        throw fail(404, 'Route not found.');
      }
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'Method not allowed.');
      let file = path.resolve(root, '.' + decodeURIComponent(route));
      if (file !== root && !file.startsWith(root + path.sep)) throw fail(404, 'Not found.');
      if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
      const data = await readFile(file);
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(method === 'HEAD' ? undefined : data);
    } catch (error) {
      const status = error.status || (error.code === 'ENOENT' ? 404 : error.code?.startsWith('ERR_SQLITE') ? 500 : 400);
      if (status >= 500) console.error('Request failed:', error.message);
      json({ error: status >= 500 ? 'Could not complete the request.' : error.message, ...error.extra }, status);
    }
  });
  return { server, db };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server } = createApp({ origin: process.env.APP_ORIGIN, production: process.env.NODE_ENV === 'production', registrations: process.env.ALLOW_REGISTRATION !== 'false' });
  server.listen(Number(process.env.PORT || 4173), process.env.HOST || '127.0.0.1', () => console.log(`nueve. → http://${process.env.HOST || '127.0.0.1'}:${process.env.PORT || 4173}`));
}
