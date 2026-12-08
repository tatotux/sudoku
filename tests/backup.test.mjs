import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../server/store.mjs';
test('server backup includes committed WAL data and refuses overwrite', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nueve-backup-'));
  const source = join(directory, 'live.sqlite'), target = join(directory, 'copy.sqlite');
  const db = openStore(source);
  try {
    db.prepare('UPDATE puzzles SET published=0 WHERE id=(SELECT id FROM puzzles LIMIT 1)').run();
    const run = () => spawnSync(process.execPath, ['scripts/backup.mjs', target], { cwd: new URL('../', import.meta.url), env: { ...process.env, DATABASE_PATH: source }, encoding: 'utf8' });
    const result = run(); assert.equal(result.status, 0, result.stderr);
    const copy = new DatabaseSync(target, { readOnly: true });
    try { assert.equal(copy.prepare('SELECT count(*) AS n FROM puzzles').get().n, 80); assert.equal(copy.prepare('SELECT count(*) AS n FROM puzzles WHERE published=0').get().n, 1); }
    finally { copy.close(); }
    assert.notEqual(run().status, 0);
  } finally { db.close(); await rm(directory, { recursive: true, force: true }); }
});
