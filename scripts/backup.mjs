import { DatabaseSync, backup } from 'node:sqlite';
import { mkdir, chmod, access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
const source = resolve(process.env.DATABASE_PATH || './var/nueve.sqlite');
const destination = resolve(process.argv[2] || `./var/backups/nueve-${new Date().toISOString().replaceAll(':', '-')}.sqlite`);
if (source === destination) throw new Error('The backup must use a different path.');
try { await access(destination); throw new Error('The destination file already exists.'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(source, { readOnly: true });
try { await backup(db, destination); await chmod(destination, 0o600); console.log(`Consistent backup: ${destination}`); }
finally { db.close(); }
