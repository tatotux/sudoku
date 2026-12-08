import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { openStore, createUser, hashPassword, normalizeEmail } from '../server/store.mjs';
let muted = false;
const output = new Writable({ write(chunk, _encoding, callback) { if (!muted) process.stdout.write(chunk); callback(); } });
const rl = createInterface({ input: process.stdin, output, terminal: true });
let db;
try {
  const email = normalizeEmail(await rl.question('Email: '));
  process.stdout.write('Password (12+ caracteres; oculta): '); muted = true;
  const password = await rl.question(''); muted = false; process.stdout.write('\n');
  db = openStore();
  if (process.argv.includes('--reset')) {
    const user = db.prepare('SELECT id FROM users WHERE email=?').get(email);
    if (!user) throw new Error('That account does not exist.');
    db.prepare('UPDATE users SET password=? WHERE id=?').run(await hashPassword(password), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
    console.log('Password actualizada; sesiones anteriores revocadas.');
  } else {
    await createUser(db, { email, name: 'Admin', password, role: 'admin' });
    console.log('Admin created. You can sign in to the app now.');
  }
} catch (error) { muted = false; console.error(error.message); process.exitCode = 1; }
finally { rl.close(); db?.close(); }
