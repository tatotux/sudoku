import {readFileSync} from 'node:fs';
const pinned = readFileSync('.node-version', 'utf8').trim();
if (process.versions.node !== pinned) throw Error('Unexpected Node build version');
const major = pinned.split('.')[0];
async function get(path) {
  const response = await fetch('https://nodejs.org/' + path, {signal: AbortSignal.timeout(25000)});
  if (!response.ok) throw Error('Node release lookup failed: ' + response.status);
  return response.json();
}
const releases = (await get('dist/index.json')).filter(r => r.version.startsWith('v' + major + '.'));
const index = releases.findIndex(r => r.version === 'v' + pinned);
if (index < 0) throw Error('Node version absent from the official release index');
console.log('Running', process.version, 'latest in line', releases[0].version);
const schedule = await fetch('https://raw.githubusercontent.com/nodejs/Release/main/schedule.json', {signal: AbortSignal.timeout(25000)});
if (!schedule.ok) throw Error('Node support calendar unavailable');
const end = Date.parse((await schedule.json())['v' + major].end);
if (!Number.isFinite(end) || end - Date.now() < 90 * 86400000) throw Error('Review Node LTS support window');
if (releases.slice(0, index).some(r => r.security)) throw Error('New Node security release available: ' + releases[0].version);
if (index) console.log('::warning::Newer Node maintenance release available');
