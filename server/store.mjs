import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
export const tokenHash = value => createHash('sha256').update(value).digest('hex');
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) throw new Error('Use a password of 12 to 256 characters.');
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}
export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length > 256) return false;
  const [salt, hex] = stored.split(':');
  const key = await derive(password, salt, 64);
  return timingSafeEqual(key, Buffer.from(hex, 'hex'));
}
export function normalizeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email.');
  return email;
}
export function openStore(file = process.env.DATABASE_PATH || './var/nueve.sqlite') {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS puzzles (id TEXT PRIMARY KEY, data TEXT NOT NULL, published INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS games (id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(user_id,id));
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);`);
  const seed = JSON.parse(readFileSync(new URL('../public/data/puzzles.json', import.meta.url))).puzzles;
  const insert = db.prepare('INSERT OR IGNORE INTO puzzles(id,data,published,created) VALUES(?,?,1,?)');
  db.exec('BEGIN');
  try { for (const p of seed) insert.run(p.id, JSON.stringify(p), new Date().toISOString()); db.exec('COMMIT'); }
  catch (error) { db.exec('ROLLBACK'); throw error; }
  return db;
}
export async function createUser(db, { email, name, password, role = 'user' }) {
  email = normalizeEmail(email);
  name = String(name || email.split('@')[0]).trim().slice(0, 40);
  const encoded = await hashPassword(password), id = randomUUID();
  db.prepare('INSERT INTO users(id,email,name,password,role,created) VALUES(?,?,?,?,?,?)').run(id, email, name, encoded, role, new Date().toISOString());
  return { id, email, name, role };
}
