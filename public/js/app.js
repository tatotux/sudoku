const localOnly = document.documentElement.hasAttribute("data-browser-only");
import { LEVELS, DIGITS, PEERS, hint, seededRandom } from './engine.js';
import { STORAGE_KEY, defaultState, createGame, enterNumber, undo, progress, statistics, localDate, validateState } from './model.js';
import { icon } from './icons.js';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = seconds => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
const dateText = value => new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' }).format(new Date(value));
const descriptions = { easy: 'Find your rhythm', medium: 'One step further', hard: 'Connect the pieces', expert: 'Take the challenge' };
const levelIcons = { easy: 'leaf', medium: 'sun', hard: 'mountain', expert: 'spark' };
let state = defaultState(), user = null, authenticated = false, stateKey = STORAGE_KEY + ':guest', cloud = { versions: {}, dirty: [] };
let catalog = [], bundled = [], adminPuzzles = [], view = 'home', filter = 'all', historyFilter = 'all';
let selected = -1, notesMode = false, paused = false, syncRunning = false, syncTimer, toastTimer, worker = null, pendingBatch = [], lastTick = performance.now(), tickRemainder = 0;
let storageBlocked = false, syncMessage = 'Saved on this device', offline = !navigator.onLine, deferredInstall = null;
const current = () => state.games.find(g => g.id === state.currentId);
function readJSON(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function useAccount(account) {
  user = account; stateKey = `${STORAGE_KEY}:${user?.id || 'guest'}`;
  storageBlocked = false;
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(stateKey)); } catch { storageBlocked = true; }
  try { state = raw ? validateState(raw, { full: false }) : defaultState(); }
  catch { state = defaultState(); storageBlocked = true; toast('Some local data could not be opened. Export a copy from Settings before you continue.'); }
  cloud = readJSON(`${stateKey}:sync`, { versions: {}, dirty: [] });
  if (!cloud || !Array.isArray(cloud.dirty) || !cloud.versions) cloud = { versions: {}, dirty: [] };
  try { localStorage.setItem('nueve.identity', JSON.stringify(user)); } catch {}
  $('.avatar').textContent = user?.name?.slice(0, 1).toUpperCase() || 'N';
}
function persist(game = null) {
  if (game && !cloud.dirty.includes(game.id)) cloud.dirty.push(game.id);
  try {
    if (storageBlocked) throw new Error('blocked');
    state.revision++;
    localStorage.setItem(stateKey, JSON.stringify(state));
    localStorage.setItem(`${stateKey}:sync`, JSON.stringify(cloud));
    syncMessage = user ? cloud.dirty.length ? 'Saved locally · sync pending' : 'Saved to your account' : 'Saved on this device';
  } catch { syncMessage = 'Could not save · export your backup'; toast('No storage available. Export a backup before you close the app.'); }
  updateSaveLabel();
  if (user && authenticated && game) scheduleSync();
}
function updateSaveLabel() { const el = $('#save-label'); if (el) el.textContent = syncMessage; }
async function api(path, options = {}) {
  if (localOnly) throw new Error("Unavailable in local mode");
  const response = await fetch(`./api${path}`, { credentials: 'same-origin', ...options, headers: { ...(user ? { 'X-Nueve-User': user.id } : {}), ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'Could not complete the request.'), { status: response.status, data });
  return data;
}
function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync().catch(() => {}), 1500); }
async function sync() {
  if (!user || !authenticated || syncRunning || !navigator.onLine) return;
  syncRunning = true;
  const owner = user.id;
  try {
    const remote = await api('/games');
    if (user?.id !== owner) return;
    for (const entry of remote.games) {
      const local = state.games.find(g => g.id === entry.game.id);
      if (!cloud.dirty.includes(entry.game.id)) {
        if (!local) state.games.push(entry.game);
        else if (cloud.versions[entry.game.id] !== entry.version) Object.assign(local, entry.game);
        cloud.versions[entry.game.id] = entry.version;
      }
    }
    for (const id of [...cloud.dirty]) {
      const game = state.games.find(g => g.id === id);
      if (!game) { cloud.dirty = cloud.dirty.filter(x => x !== id); continue; }
      const snapshot = structuredClone(game), encoded = JSON.stringify(snapshot);
      try {
        const result = await api(`/games/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ game: snapshot, baseVersion: cloud.versions[id] || 0 }) });
        if (user?.id !== owner) return;
        cloud.versions[id] = result.version;
        if (JSON.stringify(game) === encoded) cloud.dirty = cloud.dirty.filter(x => x !== id);
      } catch (error) {
        if (user?.id !== owner) return;
        if (error.status === 409 && error.data.current) {
          // Preserve both complete game branches; never overwrite the remote user's progress.
          const copy = structuredClone(game); copy.id = crypto.randomUUID(); copy.dailyKey = null;
          copy.updatedAt = new Date().toISOString(); state.games.push(copy);
          Object.assign(game, error.data.current.game);
          cloud.versions[id] = error.data.current.version;
          cloud.dirty = cloud.dirty.filter(x => x !== id); cloud.dirty.push(copy.id);
          if (state.currentId === id) state.currentId = copy.id;
          toast('There was progress from another device. We kept both games in your history.');
        } else throw error;
      }
    }
    persist();
    if (['home', 'history'].includes(view)) render();
    if (view === 'game') drawBoard();
  } catch (error) {
    if (error.status === 401) { authenticated = false; syncMessage = 'Session expired · your progress is still saved locally'; }
    else syncMessage = 'Saved locally · waiting for connection';
    updateSaveLabel();
  } finally { syncRunning = false; if (cloud.dirty.length && authenticated && navigator.onLine) { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(), 15000); } }
}
function toast(message) { clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').classList.add('visible'); toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 5500); }
function download(data, filename) {
  const url = URL.createObjectURL(new Blob([typeof data === 'string' ? data : JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function badge(level) { return `<span class="badge level-${level}">${LEVELS[level]}</span>`; }
function mini(puzzle) { return `<div class="mini-grid" aria-hidden="true">${[...puzzle.puzzle].map(n => `<span>${n === '0' ? '' : n}</span>`).join('')}</div>`; }
function modal(title, content) {
  tick(); paused = true;
  $('#modal-content').innerHTML = `<div class="modal-top"><h2 id="modal-title">${title}</h2><button class="close-btn" data-action="close-modal" aria-label="Close">${icon('close')}</button></div>${content}`;
  $('#modal').setAttribute('aria-label', title || 'Your finished Sudoku');
  if (!$('#modal').open) $('#modal').showModal();
}
function closeModal() { $('#modal').close(); if (view === 'game' && current()?.status === 'active') { paused = false; lastTick = performance.now(); drawBoard(); } }
function getDaily() {
  const pool = bundled.filter(p => p.difficulty === 'medium' && catalog.some(c => c.id === p.id));
  const options = pool.length ? pool : catalog;
  return options[Math.floor(seededRandom(localDate())() * options.length)];
}
function dailySession() { return state.games.find(g => g.dailyKey === localDate()); }
function setView(next) { location.hash = next; if (view === next) render(); }
function home() {
  const stats = statistics(state.games), active = [...state.games].filter(g => g.status === 'active').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const daily = getDaily(), dailyGame = dailySession();
  const prettyDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long' }).format(new Date());
  return `<section class="hero"><div><div class="eyebrow">YOUR MIND. YOUR MOMENT.</div><h1>A small challenge.<br>A deep <em>breath.</em></h1><p>Tune out the noise. Connect the numbers.</p></div><div class="hero-note">${icon('spark')}<p>You don't need to go faster.<br>Just find your next number.</p></div></section>
  <section class="home-top" aria-label="Your next game"><article class="daily-card"><div class="eyebrow">${prettyDate.toUpperCase()} · DAILY CHALLENGE</div><h2>A new day.<br>A new horizon.</h2><p>A small habit to keep<br>your mind moving.</p><button class="btn" data-action="daily" ${!daily && !dailyGame ? 'disabled' : ''}>${dailyGame?.status === 'won' ? 'Challenge done' : dailyGame ? 'Continue the challenge' : 'Play the challenge'} ${icon(dailyGame?.status === 'won' ? 'check' : 'arrow')}</button>
  <svg class="daily-art" viewBox="0 0 250 250" aria-hidden="true"><circle class="orbit" cx="133" cy="124" r="99"/><circle class="orbit" cx="133" cy="124" r="71"/><circle class="orbit" cx="133" cy="124" r="43"/><path class="orbit" d="M25 124h216M133 15v218M55 46l155 155M56 201 209 48"/><rect x="91" y="82" width="84" height="84" rx="15" fill="#c4d5a5"/><text x="133" y="144" text-anchor="middle" font-size="60" fill="#2d4937">9</text><circle cx="205" cy="58" r="22" fill="#e4a174"/><text x="205" y="65" text-anchor="middle" font-size="22">3</text><circle cx="65" cy="183" r="24" fill="#829b6f"/><text x="65" y="191" text-anchor="middle" font-size="25">7</text></svg></article>
  <article class="continue-card"><div class="continue-main"><div><div class="eyebrow">${active ? 'AT YOUR PACE' : 'THE FIRST STEP'}</div><h2>${active ? 'Your break is waiting.' : 'It all starts with one.'}</h2><p>${active ? `${esc(active.puzzle.title)} · ${LEVELS[active.puzzle.difficulty]}` : 'One board. Nine numbers.<br>A moment just for you.'}</p><div class="card-meta"><span>${icon('clock')}${active ? time(active.elapsed) : 'No rush'}</span>${active ? `<span>${progress(active)}% complete</span>` : ''}</div></div>${mini(active?.puzzle || catalog[0] || bundled[0])}</div><button class="btn outline wide" data-action="${active ? 'resume' : 'new-level'}" data-id="${active?.id || 'easy'}">${active ? 'Resume game' : 'Start with easy'}${icon('arrow')}</button></article></section>
  <div class="section-title"><h2>Find your level</h2><a href="#library" class="text-link">See collection ${icon('arrow')}</a></div><section class="levels" aria-label="Difficulty levels">${Object.entries(LEVELS).map(([id, name]) => `<button class="level-card level-${id}" data-action="new-level" data-id="${id}">${icon(levelIcons[id])}<h3>${name}</h3><p>${descriptions[id]}</p>${icon('arrow', 'arrow-small')}</button>`).join('')}</section>
  <section class="stats-strip" aria-label="Your progress"><div class="stat">${icon('flame')}<div><strong>${stats.streak} ${stats.streak === 1 ? 'day' : 'days'}</strong><span>Your current streak</span></div></div><div class="stat">${icon('check')}<div><strong>${stats.won}</strong><span>Sudokus completed</span></div></div><div class="stat">${icon('clock')}<div><strong>${stats.best === null ? '—' : time(stats.best)}</strong><span>Your best time</span></div></div></section>
  <div class="footer-note"><span>${icon('leaf')}Made to enjoy the process.</span><button class="text-link" data-action="install">Put it on your iPhone ${icon('arrow')}</button></div>`;
}
function library() {
  const puzzles = catalog.filter(p => filter === 'all' || p.difficulty === filter);
  return `<div class="page-heading"><div><div class="eyebrow">A WORLD TO SOLVE</div><h1>Your collection.</h1><p>${catalog.length} small challenges. The next one is waiting.</p></div>${user?.role === 'admin' ? '<a class="btn outline" href="#admin">Manage</a>' : ''}</div>
  <div class="tabs" aria-label="Filter by difficulty">${[['all', 'All'], ...Object.entries(LEVELS)].map(([id, name]) => `<button data-action="filter" data-id="${id}" class="${filter === id ? 'active' : ''}" aria-pressed="${filter === id}">${name}</button>`).join('')}</div>
  <div class="puzzle-list">${puzzles.map(p => { const done = state.games.some(g => g.puzzle.id === p.id && g.status === 'won'); const active = state.games.find(g => g.puzzle.id === p.id && g.status === 'active'); return `<button class="puzzle-card" data-action="puzzle" data-id="${p.id}"><div class="row between">${badge(p.difficulty)}${mini(p)}</div><h3>${esc(p.title)}</h3><div class="card-meta"><span>${icon(done ? 'check' : active ? 'play' : 'grid')}${done ? 'Completed' : active ? `${progress(active)}% · In progress` : `${[...p.puzzle].filter(n => n !== '0').length} starting clues`}</span></div></button>`; }).join('')}</div>${!puzzles.length ? '<div class="empty"><h2>More horizons soon.</h2><p>No puzzles published at this level yet.</p></div>' : ''}`;
}
function history() {
  const stats = statistics(state.games), games = [...state.games].filter(g => historyFilter === 'all' || g.status === historyFilter).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return `<div class="page-heading"><div><div class="eyebrow">EVERY NUMBER COUNTS</div><h1>You are finding your rhythm.</h1><p>Your small wins, kept in one place.</p></div></div><div class="stats-grid">${[['check', stats.won, 'Sudokus solved'], ['flame', `${stats.streak} days`, 'Current streak'], ['clock', stats.best === null ? '—' : time(stats.best), 'Best time · all levels'], ['medal', stats.clean, 'No mistakes, no hints']].map(([i, n, text]) => `<div class="stat-card">${icon(i)}<strong>${n}</strong><p>${text}</p></div>`).join('')}</div>
  <div class="section-title"><h2>Your games</h2><button class="text-link" data-action="export">Export backup ${icon('download')}</button></div><div class="tabs">${[['all', 'All'], ['active', 'In progress'], ['won', 'Completed']].map(([id, label]) => `<button class="${historyFilter === id ? 'active' : ''}" data-action="history-filter" data-id="${id}">${label}</button>`).join('')}</div>
  <div class="stack">${games.map(g => `<article class="history-row"><div><div class="row"><h3>${esc(g.puzzle.title)}</h3>${g.dailyKey ? '<span class="badge neutral">Daily</span>' : ''}</div><p>${LEVELS[g.puzzle.difficulty]} · ${dateText(g.updatedAt)} · ${time(g.elapsed)} · ${g.status === 'won' ? 'Completed' : `${progress(g)}%`}</p></div><button class="btn ${g.status === 'won' ? 'outline' : 'secondary'}" data-action="resume" data-id="${g.id}">${g.status === 'won' ? 'View game' : 'Continue'}${icon(g.status === 'won' ? 'check' : 'arrow')}</button></article>`).join('') || `<div class="empty">${icon('leaf')}<h2>Your story starts here.</h2><p>Play your first Sudoku. We save every step, even if you take a break.</p><a class="btn" href="#library">Browse the collection ${icon('arrow')}</a></div>`}</div>`;
}
function gamePage() {
  const game = current(); if (!game) return home();
  return `<div class="game-layout"><section><div class="game-top"><div class="game-title"><button class="back-button" data-action="home" aria-label="Back to home">${icon('back')}</button><h1>${esc(game.puzzle.title)}</h1></div>${badge(game.puzzle.difficulty)}</div><div class="game-meta"><span id="game-mistakes">${game.status === 'won' ? 'Completed' : `Mistakes: ${game.mistakes}`} · Hints: ${game.hints}</span><div class="timer">${icon('clock')}<span id="timer">${time(game.elapsed)}</span><button data-action="pause" aria-label="Pause game" ${game.status === 'won' ? 'disabled' : ''}>${icon('pause')}</button></div></div><div class="board-wrap"><div id="board" class="board" role="group" aria-label="9 by 9 Sudoku board"></div><div id="pause-layer"></div></div><div class="game-save">${icon('cloud')}<span id="save-label">${esc(syncMessage)}</span></div></section>
  <aside class="game-side"><h2>One number at a time.</h2><div class="game-tools"><button class="tool" data-action="undo" aria-label="Undo">${icon('undo')}Undo</button><button class="tool" data-action="redo" aria-label="Redo">${icon('redo')}Redo</button><button class="tool" data-action="erase" aria-label="Clear cell">${icon('erase')}Clear</button><button class="tool ${notesMode ? 'active' : ''}" data-action="notes" aria-pressed="${notesMode}" aria-label="Notes mode">${icon('pencil')}Notes</button><button class="tool" data-action="hint" aria-label="Ask for a hint">${icon('spark')}Hint</button></div><div class="numpad" aria-label="Number pad">${DIGITS.map(n => `<button class="number-key" data-action="number" data-id="${n}" aria-label="Number ${n}">${n}<small id="remaining-${n}"></small></button>`).join('')}</div><button class="btn outline wide" data-action="save-exit">Save and take a break ${icon('leaf')}</button><div class="tip-card"><div class="eyebrow">A LITTLE PERSPECTIVE</div><p id="game-tip">Every row, column and 3 × 3 box holds the numbers 1 to 9, with no repeats. Use notes to try options.</p><div class="progress-track"><progress id="game-progress" value="${progress(game)}" max="100" aria-label="Percent complete"></progress></div></div></aside></div>`;
}
function drawBoard() {
  const game = current(), board = $('#board'); if (!game || !board) return;
  const focused = document.activeElement?.dataset.action === 'cell';
  const chosen = game.board[selected];
  board.innerHTML = game.board.map((value, i) => {
    const given = Number(game.puzzle.puzzle[i]) !== 0;
    const wrong = value && !given && value !== Number(game.puzzle.solution[i]) && state.settings.checkMistakes;
    const classes = ['cell', given ? 'given' : '', i === selected ? 'selected' : '', chosen && value === chosen ? 'same' : '', state.settings.highlightPeers && selected >= 0 && PEERS[selected].includes(i) ? 'peer' : '', wrong ? 'wrong' : ''].join(' ');
    return `<button class="${classes}" data-action="cell" data-id="${i}" tabindex="${i === selected ? '0' : '-1'}" aria-label="Row ${Math.floor(i / 9) + 1}, column ${i % 9 + 1}, ${value || 'empty'}${given ? ', given' : ''}${wrong ? ', wrong value' : ''}${!value && game.notes[i].length ? ', notes ' + game.notes[i].join(', ') : ''}" aria-pressed="${i === selected}">${value || (game.notes[i].length ? `<span class="notes-grid" aria-hidden="true">${DIGITS.map(n => `<span>${game.notes[i].includes(n) ? n : ''}</span>`).join('')}</span>` : '')}</button>`;
  }).join('');
  if (focused) board.querySelector(`[data-id="${selected}"]`)?.focus({ preventScroll: true });
  $('#pause-layer').innerHTML = paused && game.status === 'active' ? `<div class="paused-overlay">${icon('leaf')}<h2>Take a breath.</h2><p>Your game is safe.</p><button class="btn" data-action="unpause">Back to the game ${icon('play')}</button></div>` : '';
  board.inert = paused && game.status === 'active';
  for (const n of DIGITS) {
    const remaining = Math.max(0, 9 - game.board.filter(v => v === n).length);
    $(`#remaining-${n}`).textContent = remaining;
    $(`[data-action="number"][data-id="${n}"]`).classList.toggle('complete', !remaining);
  }
  $('[data-action="undo"]').disabled = !game.undo.length || paused || game.status !== 'active';
  $('[data-action="redo"]').disabled = !game.redo.length || paused || game.status !== 'active';
  for (const action of ['erase', 'notes', 'hint']) $(`[data-action="${action}"]`).disabled = paused || game.status !== 'active';
  for (const el of document.querySelectorAll('.number-key')) el.disabled = paused || game.status !== 'active';
  $('#game-mistakes').textContent = `${game.status === 'won' ? 'Completed' : `Mistakes: ${game.mistakes}`} · Hints: ${game.hints}`;
  $('#game-progress').value = progress(game);
}
function settings() {
  return `<div class="page-heading"><div><div class="eyebrow">YOUR WAY</div><h1>Your space.</h1><p>A game that fits your pace.</p></div></div><div class="settings-layout"><section class="panel">${localOnly ? '<h2>On this device</h2><p>Games stay in this browser. Export a backup to move them to another device.</p>' : `<h2>Your account</h2>${user ? `<div class="account-card"><div class="avatar">${esc(user.name[0]?.toUpperCase())}</div><div><h3>${esc(user.name)}</h3><p>${esc(user.email)}</p></div></div><p>${authenticated ? 'Your games sync across your devices.' : 'Your progress is saved locally. Sign in to sync.'}</p><div class="row"><button class="btn secondary" data-action="${authenticated ? 'sync' : 'account'}">${authenticated ? 'Sync now' : 'Sign in'} ${icon('cloud')}</button><button class="btn outline" data-action="logout">Sign out</button></div>${authenticated ? '<button class="text-link" data-action="password">Change password</button>' : ''}` : `<p>Save your games to your account and continue on your iPhone, tablet or computer.</p><button class="btn dark" data-action="account">Sign in or create an account ${icon('arrow')}</button><p class="helper">You can also play without an account. Then your games are saved only on this device.</p>`}${user?.role === 'admin' ? '<div class="notice">Admin account · <a href="#admin"><strong>Open admin panel →</strong></a></div>' : ''}`}</section>
  <section class="panel"><h2>While you play</h2>${[['checkMistakes', 'Show mistakes', 'Highlights numbers that do not match the solution.'], ['highlightPeers', 'Follow the cell', 'Highlights its row, column and box.'], ['vibration', 'Haptic feedback', 'A soft vibration when you type, if your device supports it.']].map(([key, title, desc]) => `<label class="setting-row"><span><strong>${title}</strong><p>${desc}</p></span><input type="checkbox" class="switch" data-setting="${key}" ${state.settings[key] ? 'checked' : ''} aria-label="${title}"></label>`).join('')}</section>
  <section class="panel"><h2>A copy, for peace of mind.</h2><p>Export your full history or restore a backup. Importing keeps your current games.</p><div class="row"><button class="btn secondary" data-action="export">Export ${icon('download')}</button><label class="btn outline" for="backup-file">Import ${icon('upload')}</label><input id="backup-file" type="file" accept="application/json,.json" hidden></div><p class="helper">The backup holds your games, not your password. Keep it somewhere you can find it.</p>${storageBlocked ? '<button class="btn outline" data-action="raw-export">Download raw data</button>' : ''}</section>
  <section class="panel"><h2>Always one tap away.</h2><p>Add nueve. to your home screen and play full screen, even offline.</p><button class="btn secondary" data-action="install">Install on my device ${icon('plus')}</button><p class="helper">The app keeps downloaded puzzles. Keep a backup before clearing site data.</p></section></div>`;
}
function admin() {
  if (user?.role !== 'admin' || !authenticated) return `<div class="empty">${icon('lock')}<h2>The nueve. workshop</h2><p>Sign in with an admin account to upload and publish puzzles for everyone.</p><button class="btn" data-action="account">Sign in</button></div>`;
  return `<div class="page-heading"><div><div class="eyebrow">THE WORKSHOP · ADMIN</div><h1>More puzzles. More horizons.</h1><p>Generate or import puzzles, and publish the ones you want to share.</p></div><a href="#library" class="btn outline">See collection</a></div><div class="admin-grid"><section class="panel"><h2>Create new puzzles</h2><p>Every puzzle is checked and graded by the techniques it needs.</p><form id="generate-form"><label class="form-field">Difficulty<select name="difficulty">${Object.entries(LEVELS).map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></label><label class="form-field">Amount<select name="count"><option>1</option><option>5</option><option>10</option></select></label><button class="btn dark wide" id="generate-button">Generate batch ${icon('spark')}</button></form><p id="worker-status" class="helper" role="status"></p><div id="batch-preview"></div></section>
  <section class="panel"><h2>Bring your own collection</h2><p>Upload a JSON file with puzzles, or paste an 81-digit board. Use 0 for empty cells.</p><input id="puzzle-file" class="file-input" type="file" accept="application/json,.json" aria-label="Upload puzzle file"><form id="puzzle-form"><label class="form-field">Name<input name="title" maxlength="60" placeholder="A new horizon"></label><label class="form-field">Board<textarea name="puzzle" placeholder="530070000600195000…" required></textarea></label><button class="btn outline wide">Check board ${icon('check')}</button></form><button class="text-link" data-action="template">Download sample JSON ${icon('download')}</button></section></div>
  <section class="panel admin-catalog"><div class="row between"><div><h2>Central catalog</h2><p class="helper">${adminPuzzles.filter(p => p.published).length} publicados · ${adminPuzzles.filter(p => !p.published).length} drafts</p></div><button class="btn outline small" data-action="refresh-admin">Refresh</button></div><div class="admin-list">${adminPuzzles.map(p => `<div class="admin-row"><div><strong>${esc(p.title)}</strong><p>${LEVELS[p.difficulty]} · ${p.published ? 'Visible to everyone' : 'Draft'}</p></div><button class="btn ${p.published ? 'outline' : 'dark'} small" data-action="publish" data-id="${p.id}" data-published="${!p.published}">${p.published ? 'Withdraw' : 'Publish'}</button></div>`).join('') || '<p class="helper">Loading catalog…</p>'}</div></section>`;
}
function render() {
  const routes = { home, library, history, settings, game: gamePage, admin };
  if (localOnly && view === 'admin') view = 'settings';
  if (view === 'game' && !current()) view = 'home';
  $('#main').classList.toggle('game-page', view === 'game');
  document.body.classList.toggle('playing', view === 'game');
  $('#main').innerHTML = (routes[view] || home)();
  const nav = [['home', 'grid', 'Play'], ['library', 'book', 'Collection'], ['history', 'chart', 'Progress'], ['settings', 'settings', 'My space']];
  $('.mobile-nav').innerHTML = nav.map(([id, i, label]) => `<a href="#${id}" class="${view === id || id === 'home' && view === 'game' ? 'active' : ''}" ${view === id ? 'aria-current="page"' : ''}>${icon(i)}${label}</a>`).join('');
  document.querySelectorAll('.desktop-nav a').forEach(a => a.classList.toggle('active', a.hash === '#' + view));
  if (view === 'game') drawBoard();
  if (view === 'admin' && pendingBatch.length) previewBatch();
}
function startPuzzle(puzzle, dailyKey = null) {
  if (!puzzle) { toast('No puzzles available at this level.'); return; }
  tick(); if (current()?.status === 'active') persist(current());
  let game = state.games.find(g => dailyKey ? g.dailyKey === dailyKey : g.puzzle.id === puzzle.id && g.status === 'active' && !g.dailyKey);
  if (!game) { game = createGame(puzzle, dailyKey); state.games.push(game); }
  openGame(game); persist(game);
}
function openGame(game) {
  tick(); if (current()?.status === 'active') persist(current());
  state.currentId = game.id; selected = game.board.findIndex(n => !n); if (selected < 0) selected = 0;
  paused = false; notesMode = false; lastTick = performance.now(); tickRemainder = 0;
  persist(); setView('game');
}
function newLevel(level) {
  const options = catalog.filter(p => p.difficulty === level);
  const fresh = options.filter(p => !state.games.some(g => g.puzzle.id === p.id));
  const pool = fresh.length ? fresh : options;
  startPuzzle(pool[Math.floor(Math.random() * pool.length)]);
}
function playNumber(value) {
  const game = current(); if (!game || paused || view !== 'game') return;
  if (selected < 0 || Number(game.puzzle.puzzle[selected])) { toast('Pick an empty cell to type.'); return; }
  tick();
  if (enterNumber(game, selected, value, { note: notesMode && value !== 0 })) {
    if (state.settings.vibration) navigator.vibrate?.(12);
    persist(game); drawBoard(); if (game.status === 'won') celebrate(game);
  }
}
function celebrate(game) {
  persist(game);
  modal('', `<div class="celebration">${icon('medal')}<div class="eyebrow">YOU DID IT</div><h2>Everything found<br>its place.</h2><p>A small win for your day.<br>${esc(game.puzzle.title)} · ${LEVELS[game.puzzle.difficulty]}</p><div class="stats-strip"><div class="stat"><strong>${time(game.elapsed)}</strong><span>Your time</span></div><div class="stat"><strong>${game.mistakes}</strong><span>Mistakes</span></div><div class="stat"><strong>${game.hints}</strong><span>Hints</span></div></div><button class="btn wide" data-action="next-game">Another small challenge ${icon('arrow')}</button><button class="text-link" data-action="history-modal">See my progress ${icon('chart')}</button></div>`);
}
function tick() {
  const now = performance.now(), game = current();
  if (game && view === 'game' && !paused && !document.hidden && !$('#modal').open && game.status === 'active') {
    tickRemainder += (now - lastTick) / 1000;
    const seconds = Math.floor(tickRemainder);
    if (seconds) { game.elapsed += seconds; tickRemainder -= seconds; }
    if ($('#timer')) $('#timer').textContent = time(game.elapsed);
  }
  lastTick = now;
}
function showAccount(register = false) {
  if (localOnly) { setView("settings"); return; }
  if (user && authenticated) { setView('settings'); return; }
  modal(register ? 'Your next start.' : 'Good to see you.', `<p>${register ? 'Create your account and take your games with you.' : 'Sign in to pick up where you left off.'}</p><form id="auth-form" data-register="${register}">${register ? '<label class="form-field">Your name<input name="name" autocomplete="given-name" maxlength="40" required></label>' : ''}<label class="form-field">Email<input name="email" type="email" autocomplete="email" required value="${esc(user?.email || '')}"></label><label class="form-field">Password<input name="password" type="password" autocomplete="${register ? 'new-password' : 'current-password'}" minlength="12" maxlength="256" required></label>${register ? '<p class="helper">At least 12 characters. A phrase you can remember works well.</p>' : ''}${!user && state.games.length ? '<label class="inline-check"><input name="importGuest" type="checkbox" checked>Also save my guest games to this account.</label>' : ''}<p class="form-error" id="auth-error" role="alert"></p><button class="btn dark wide">${register ? 'Create my account' : 'Sign in'} ${icon('arrow')}</button></form><button class="text-link" data-action="${register ? 'login' : 'register'}">${register ? 'I already have an account' : 'First time? Create your account'}</button>${!register ? '<p class="helper">Forgot your password? Ask the admin to reset it.</p>' : ''}`);
}
async function refreshCatalog() {
  if (localOnly) { catalog = bundled; return; }
  try { const result = await api('/puzzles'); catalog = result.puzzles; try { localStorage.setItem('nueve.catalog', JSON.stringify(catalog)); } catch {} }
  catch { catalog = readJSON('nueve.catalog', bundled); }
}
async function loadAdmin() {
  if (user?.role !== 'admin' || !authenticated) return;
  try { adminPuzzles = (await api('/admin/puzzles')).puzzles; if (view === 'admin') render(); }
  catch (error) { toast(error.message); }
}
function runWorker(payload, onProgress) {
  if (worker) return Promise.reject(new Error('Wait for the current task to finish.'));
  return new Promise((resolve, reject) => {
    worker = new Worker('./js/worker.js', { type: 'module' });
    const timer = setTimeout(() => finish(new Error('That took too long. Try a smaller batch.')), 120000);
    const finish = (error, value) => { clearTimeout(timer); worker?.terminate(); worker = null; error ? reject(error) : resolve(value); };
    worker.onmessage = ({ data }) => { if (data.error) finish(new Error(data.error)); else if ('result' in data) finish(null, data.result); else onProgress?.(data); };
    worker.onerror = () => finish(new Error('Could not start the generator. Reload the app.'));
    worker.postMessage(payload);
  });
}
function previewBatch() {
  const target = $('#batch-preview'); if (!target) return;
  target.innerHTML = `<div class="notice"><strong>${pendingBatch.length} puzzles checked</strong><p class="helper">${Object.entries(LEVELS).map(([id, name]) => `${name}: ${pendingBatch.filter(p => p.difficulty === id).length}`).join(' · ')}</p></div><div class="row"><button class="btn dark" data-action="save-batch" data-published="true">Publish for everyone</button><button class="btn outline" data-action="save-batch" data-published="false">Save as drafts</button></div>`;
}
async function validateBatch(rows) {
  toast('Checking clues, unique solution and difficulty…');
  pendingBatch = await runWorker({ type: 'validate', puzzles: rows });
  previewBatch(); toast(`${pendingBatch.length} puzzles ready to review and publish.`);
}
async function readUpload(file) {
  if (!file || file.size > 4 * 1024 * 1024) throw new Error('Upload a JSON file up to 4 MB.');
  try { return JSON.parse(await file.text()); } catch { throw new Error('The file is not valid JSON.'); }
}
function installHelp() {
  if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; return; }
  modal('Your break, one tap away.', `<p>Install nueve. to open it like an app and play offline.</p><ol class="install-list"><li>Open this page in <strong>Safari</strong> on your iPhone.</li><li>Tap <strong>Share</strong> (the square with the up arrow).</li><li>Choose <strong>Add to Home Screen</strong> and confirm.</li></ol><p class="helper">On Android or a computer, look for “Install app” in the browser menu. The published version must be opened over HTTPS.</p>`);
}
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]'); if (!button || button.disabled) return;
  const action = button.dataset.action, id = button.dataset.id;
  try {
    if (action === 'home') setView('home');
    else if (action === 'daily') { const existing = dailySession(); existing ? openGame(existing) : startPuzzle(getDaily(), localDate()); }
    else if (action === 'new-level') newLevel(id);
    else if (action === 'puzzle') startPuzzle(catalog.find(p => p.id === id));
    else if (action === 'resume') { const game = state.games.find(g => g.id === id); if (game) openGame(game); }
    else if (action === 'filter') { filter = id; render(); }
    else if (action === 'history-filter') { historyFilter = id; render(); }
    else if (action === 'cell') { selected = Number(id); drawBoard(); }
    else if (action === 'number') playNumber(Number(id));
    else if (action === 'erase') playNumber(0);
    else if (action === 'notes') { notesMode = !notesMode; button.classList.toggle('active', notesMode); button.setAttribute('aria-pressed', notesMode); }
    else if (action === 'undo' || action === 'redo') { if (undo(current(), action === 'redo')) { persist(current()); drawBoard(); } }
    else if (action === 'pause') { tick(); paused = true; persist(current()); drawBoard(); }
    else if (action === 'unpause') { paused = false; lastTick = performance.now(); drawBoard(); }
    else if (action === 'save-exit') { tick(); persist(current()); setView('home'); toast('Your game is waiting. Come back any time.'); }
    else if (action === 'hint') {
      const game = current(), help = hint(game.board, game.puzzle.solution);
      if (help) modal('A small nudge.', `<p>${esc(help.explanation)}</p><p>Reveal the cell in row ${Math.floor(help.index / 9) + 1}, column ${help.index % 9 + 1} adds one hint to this game.</p><button class="btn dark wide" data-action="apply-hint" data-index="${help.index}" data-value="${help.value}">Reveal cell ${icon('spark')}</button>`);
    } else if (action === 'apply-hint') {
      closeModal(); const game = current(); selected = Number(button.dataset.index);
      enterNumber(game, selected, Number(button.dataset.value), { assisted: true }); persist(game); drawBoard(); if (game.status === 'won') celebrate(game);
    } else if (action === 'close-modal') closeModal();
    else if (action === 'next-game') { const level = current().puzzle.difficulty; closeModal(); newLevel(level); }
    else if (action === 'history-modal') { closeModal(); setView('history'); }
    else if (action === 'account' || action === 'login') showAccount(false);
    else if (action === 'register') showAccount(true);
    else if (action === 'logout') {
      tick(); if (current()?.status === 'active') persist(current()); await sync();
      if (cloud.dirty.length) { toast('Some games are not synced yet. They stay on this device for your account.'); }
      await api('/auth/logout', { method: 'POST', body: '{}' }); authenticated = false; useAccount(null); setView('home'); render();
    } else if (action === 'sync') { await sync(); toast(syncMessage); }
    else if (action === 'password') modal('Change your password.', '<form id="password-form"><label class="form-field">Current password<input name="currentPassword" type="password" autocomplete="current-password" required></label><label class="form-field">New password<input name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label><p id="password-error" class="form-error" role="alert"></p><button class="btn dark wide">Save password</button></form>');
    else if (action === 'export') { tick(); download(state, `nueve-respaldo-${localDate()}.json`); }
    else if (action === 'raw-export') download(localStorage.getItem(stateKey) || '{}', 'nueve-datos-originales.json');
    else if (action === 'install') installHelp();
    else if (action === 'template') download({ puzzles: [{ title: 'My first horizon', puzzle: bundled[0].puzzle }] }, 'nueve-ejemplo.json');
    else if (action === 'refresh-admin') await loadAdmin();
    else if (action === 'publish') {
      button.disabled = true; await api(`/admin/puzzles/${id}`, { method: 'PATCH', body: JSON.stringify({ published: button.dataset.published === 'true' }) }); await refreshCatalog(); await loadAdmin(); toast(button.dataset.published === 'true' ? 'Published. It is now available to everyone.' : 'Removed from the library. Existing games are kept.');
    } else if (action === 'save-batch') {
      button.disabled = true;
      const result = await api('/admin/puzzles', { method: 'POST', body: JSON.stringify({ puzzles: pendingBatch, published: button.dataset.published === 'true' }) });
      pendingBatch = []; await refreshCatalog(); await loadAdmin(); toast(`${result.added} puzzles saved. ${result.duplicates ? `${result.duplicates} already existed.` : ''}`);
    }
  } catch (error) { toast(error.message); button.disabled = false; }
});
document.addEventListener('submit', async event => {
  event.preventDefault(); const form = event.target, data = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('button'); if (submit) submit.disabled = true;
  try {
    if (form.id === 'auth-form') {
      const guestGames = !user && data.importGuest ? structuredClone(state.games) : [];
      const result = await api(form.dataset.register === 'true' ? '/auth/register' : '/auth/login', { method: 'POST', body: JSON.stringify(data) });
      useAccount(result.user); authenticated = true;
      for (const g of guestGames) if (!state.games.some(existing => existing.id === g.id)) { state.games.push(g); cloud.dirty.push(g.id); }
      persist(); await sync(); closeModal(); setView('home'); render(); toast(`Hola, ${user.name}. Your games van contigo.`);
    } else if (form.id === 'password-form') { await api('/auth/password', { method: 'POST', body: JSON.stringify(data) }); closeModal(); toast('Password updated. We signed out your other sessions.'); }
    else if (form.id === 'generate-form') {
      $('#worker-status').textContent = 'Creating puzzles with a unique solution…';
      pendingBatch = await runWorker({ type: 'generate', difficulty: data.difficulty, count: Number(data.count), seed: crypto.randomUUID() }, p => { if ($('#worker-status')) $('#worker-status').textContent = `${p.progress} of ${p.total} puzzles ready…`; });
      if ($('#worker-status')) $('#worker-status').textContent = 'Batch ready. Check the level and choose how to save it.'; previewBatch();
    } else if (form.id === 'puzzle-form') await validateBatch([{ title: data.title, puzzle: data.puzzle }]);
  } catch (error) {
    const target = form.querySelector('.form-error'); if (target) target.textContent = error.message; else toast(error.message);
  } finally { if (submit) submit.disabled = false; }
});
document.addEventListener('change', async event => {
  const input = event.target;
  try {
    if (input.dataset.setting) { state.settings[input.dataset.setting] = input.checked; persist(); }
    else if (input.id === 'puzzle-file') await validateBatch(await readUpload(input.files[0]));
    else if (input.id === 'backup-file') {
      const restored = await runWorker({ type: 'restore', state: await readUpload(input.files[0]) });
      let count = 0;
      for (const game of restored.games) {
        const previous = state.games.find(g => g.id === game.id);
        if (previous && JSON.stringify(previous.board) === JSON.stringify(game.board) && previous.elapsed === game.elapsed) continue;
        if (previous) { game.id = crypto.randomUUID(); game.dailyKey = null; }
        state.games.push(game); cloud.dirty.push(game.id); count++;
      }
      persist(); scheduleSync(); render(); toast(`${count} games restored. We kept the ones you already had.`);
    }
  } catch (error) { toast(error.message); }
  finally { if (input.type === 'file') input.value = ''; }
});
document.addEventListener('keydown', event => {
  if (view !== 'game' || paused || $('#modal').open || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
  if (/^[1-9]$/.test(event.key)) { event.preventDefault(); playNumber(Number(event.key)); }
  else if (['Backspace', 'Delete', '0'].includes(event.key)) { event.preventDefault(); playNumber(0); }
  else if (event.key.toLowerCase() === 'n') $('[data-action="notes"]').click();
  else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); $(`[data-action="${event.shiftKey ? 'redo' : 'undo'}"]`).click(); }
  else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault(); const delta = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[event.key]; selected = Math.max(0, Math.min(80, selected + delta)); drawBoard(); $(`[data-action="cell"][data-id="${selected}"]`).focus({ preventScroll: true });
  }
});
$('#modal').addEventListener('cancel', event => { event.preventDefault(); closeModal(); });
window.addEventListener('hashchange', () => {
  if (location.hash === '#main') { $('#main').focus(); return; }
  tick(); if (current()?.status === 'active') persist(current());
  view = location.hash.slice(1) || 'home'; lastTick = performance.now();
  if (view === 'game') { paused = false; if (selected < 0) selected = current()?.board.findIndex(n => !n) ?? 0; }
  render(); window.scrollTo(0, 0); if (view === 'admin') loadAdmin();
});
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferredInstall = event; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { tick(); paused = true; if (current()?.status === 'active') persist(current()); }
  else { lastTick = performance.now(); if (view === 'game') drawBoard(); reconnect(); }
});
window.addEventListener('pagehide', () => { tick(); if (current()?.status === 'active') persist(current()); });
async function reconnect() {
  offline = false;
  await refreshCatalog();
  if (user && !authenticated) {
    try { const session = await api('/auth/me'); authenticated = session.user?.id === user.id; } catch {}
  }
  await sync();
  if (view !== 'game') render();
}
window.addEventListener('online', () => { toast('Back online.'); reconnect(); });
window.addEventListener('offline', () => { offline = true; toast('Offline. Keep playing: we will save your progress here.'); });
window.addEventListener('storage', event => {
  if (event.key === stateKey && event.newValue) {
    try { state = validateState(JSON.parse(event.newValue), { full: false }); cloud = readJSON(`${stateKey}:sync`, cloud); paused = true; render(); } catch {}
  }
});
let ticks = 0;
setInterval(() => { tick(); if (++ticks % 5 === 0 && view === 'game' && !paused && current()?.status === 'active') persist(current()); }, 1000);
setInterval(() => sync(), 30000);
async function boot() {
  try {
    bundled = (await (await fetch('./data/puzzles.json')).json()).puzzles;
    useAccount(localOnly ? null : readJSON('nueve.identity', null));
    await refreshCatalog();
    if (!localOnly) try {
      const session = await api('/auth/me');
      if (session.user) { if (user?.id !== session.user.id) useAccount(session.user); else user = session.user; authenticated = true; }
    } catch {}
    view = location.hash.slice(1) || 'home';
    if (view === 'game' && current()) { selected = current().board.findIndex(n => !n); paused = true; }
    render(); sync(); if (view === 'admin') loadAdmin();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  } catch (error) { console.error('Could not start nueve:', error); $('#main').innerHTML = `<div class="empty"><h2>We could not open your collection.</h2><p>Connect to the internet for the first visit and reload the page.</p><button class="btn" id="reload">Try again</button></div>`; $('#reload').onclick = () => location.reload(); }
}
boot();
