import { cp, rm, readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url), output = new URL('dist/', root);
await rm(output, { recursive: true, force: true });
await cp(new URL('public/', root), output, { recursive: true });
if (process.argv.includes('--pages')) {
  const html = new URL('index.html',output);
  await writeFile(html,(await readFile(html,'utf8')).replace('<html ', '<html data-browser-only ').replace('My account','My space').replace('synced games','local saves'));
}
async function collect(url) {
  const entries = await readdir(url, { withFileTypes: true });
  const result = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const next = new URL(entry.name + (entry.isDirectory() ? '/' : ''), url);
    if (entry.isDirectory()) result.push(...await collect(next)); else result.push(await readFile(next));
  }
  return result;
}
const hash = createHash('sha256');
for (const content of await collect(output)) hash.update(content);
const sw = new URL('sw.js', output);
await writeFile(sw, (await readFile(sw, 'utf8')).replace('nueve-dev-v2', `nueve-${hash.digest('hex').slice(0, 12)}`));
console.log('Static PWA ready in dist/ (content-versioned cache).');
