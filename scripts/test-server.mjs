import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openStore, createUser } from '../server/store.mjs';
import { createApp } from '../server/server.mjs';
const directory = await mkdtemp(path.join(os.tmpdir(), 'nueve-e2e-'));
const db = openStore(path.join(directory, 'test.sqlite'));
await createUser(db, { email: 'admin@example.test', name: 'Test Admin', password: 'test-admin-password-123', role: 'admin' });
const { server } = createApp({ database: db, authLimit: 1000 });
server.listen(4175, '127.0.0.1', () => console.log('E2E fixture ready on http://127.0.0.1:4175'));
async function stop() { server.close(); db.close(); await rm(directory, { recursive: true, force: true }); process.exit(0); }
process.on('SIGTERM', stop); process.on('SIGINT', stop);
