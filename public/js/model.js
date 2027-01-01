import { t } from "./i18n.js";
import { parseGrid, PEERS, validatePuzzle, LEVELS } from './engine.js';
export const STORAGE_KEY = 'nueve.state.v1';
export const defaultState = () => ({ version: 1, games: [], currentId: null, customPuzzles: [], settings: { checkMistakes: true, highlightPeers: true, vibration: false }, revision: 0 });
export function createGame(puzzle, dailyKey = null) {
  const now = new Date().toISOString();
  return { id: globalThis.crypto.randomUUID(), puzzle: structuredClone(puzzle), board: parseGrid(puzzle.puzzle), notes: Array.from({ length: 81 }, () => []), undo: [], redo: [], elapsed: 0, mistakes: 0, hints: 0, status: 'active', dailyKey, createdAt: now, updatedAt: now, completedAt: null };
}
function snapshot(game) { return { board: [...game.board], notes: game.notes.map(n => [...n]) }; }
function remember(game) {
  game.undo.push(snapshot(game));
  if (game.undo.length > 150) game.undo.shift();
  game.redo = [];
}
export function enterNumber(game, index, value, { note = false, assisted = false } = {}) {
  if (game.status !== 'active' || !Number.isInteger(index) || index < 0 || index > 80 || !Number.isInteger(value) || value < 0 || value > 9 || Number(game.puzzle.puzzle[index])) return false;
  if (note && value && game.board[index]) return false;
  if (!note && game.board[index] === value && (value || game.notes[index].length === 0)) return false;
  remember(game);
  if (note && value) {
    game.notes[index] = game.notes[index].includes(value) ? game.notes[index].filter(n => n !== value) : [...game.notes[index], value].sort();
  } else {
    game.board[index] = value;
    game.notes[index] = [];
    // Keep notes on a wrong move: a typo must not erase useful candidates.
    if (value && value === Number(game.puzzle.solution[index])) for (const peer of PEERS[index]) game.notes[peer] = game.notes[peer].filter(n => n !== value);
    if (value && value !== Number(game.puzzle.solution[index]) && !assisted) game.mistakes++;
  }
  if (assisted) game.hints++;
  game.updatedAt = new Date().toISOString();
  if (game.board.join('') === game.puzzle.solution) {
    game.status = 'won'; game.completedAt = game.updatedAt;
  }
  return true;
}
export function undo(game, redo = false) {
  if (game.status !== 'active') return false;
  const from = redo ? game.redo : game.undo, to = redo ? game.undo : game.redo;
  if (!from.length) return false;
  to.push(snapshot(game));
  Object.assign(game, from.pop());
  // Mistakes, hints and elapsed time are cumulative; undo cannot erase their cost.
  game.updatedAt = new Date().toISOString();
  return true;
}
export function progress(game) {
  const total = [...game.puzzle.puzzle].filter(n => n === '0').length;
  const filled = game.board.filter((n, i) => !Number(game.puzzle.puzzle[i]) && n === Number(game.puzzle.solution[i])).length;
  return total ? Math.round(filled / total * 100) : 100;
}
export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function statistics(games, now = new Date()) {
  const won = games.filter(g => g.status === 'won');
  const days = new Set(won.map(g => localDate(new Date(g.completedAt))));
  const cursor = new Date(now); let streak = 0;
  if (!days.has(localDate(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(localDate(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }
  return { won: won.length, active: games.filter(g => g.status === 'active').length, streak,
    best: won.length ? Math.min(...won.map(g => g.elapsed)) : null, clean: won.filter(g => !g.hints && !g.mistakes).length,
    byLevel: Object.fromEntries(Object.keys(LEVELS).map(level => [level, won.filter(g => g.puzzle.difficulty === level).length])) };
}
function digits(array, length = 81) { return Array.isArray(array) && array.length === length && array.every(n => Number.isInteger(n) && n >= 0 && n <= 9); }
function cleanSettings(raw = {}) { return { checkMistakes: raw.checkMistakes !== false, highlightPeers: raw.highlightPeers !== false, vibration: raw.vibration === true }; }
function checkNotes(notes) { return Array.isArray(notes) && notes.length === 81 && notes.every(ns => Array.isArray(ns) && ns.length <= 9 && new Set(ns).size === ns.length && ns.every(n => Number.isInteger(n) && n >= 1 && n <= 9)); }
export function validateState(raw, { full = true } = {}) {
  if (!raw || raw.version !== 1 || !Array.isArray(raw.games) || !Array.isArray(raw.customPuzzles) || raw.games.length > 1000 || raw.customPuzzles.length > 2000) throw new Error(t("The backup format is not supported."));
  const validated = new Map();
  function puzzle(p) {
    if (!p || typeof p.puzzle !== 'string') throw new Error(t("Invalid puzzle in the backup."));
    if (validated.has(p.puzzle)) return validated.get(p.puzzle);
    let result;
    if (full) result = validatePuzzle(p);
    else {
      parseGrid(p.puzzle); parseGrid(p.solution);
      if (!LEVELS[p.difficulty] || typeof p.id !== 'string' || typeof p.title !== 'string') throw new Error(t("Invalid saved puzzle."));
      result = { ...p };
    }
    validated.set(p.puzzle, result);
    return result;
  }
  const state = defaultState();
  state.settings = cleanSettings(raw.settings);
  state.customPuzzles = [...new Map(raw.customPuzzles.map(p => { const v = puzzle(p); return [v.id, v]; })).values()];
  const ids = new Set();
  state.games = raw.games.map(g => {
    const p = puzzle(g.puzzle);
    if (typeof g.id !== 'string' || !/^[\w-]{1,80}$/.test(g.id) || ids.has(g.id) || !digits(g.board) || !checkNotes(g.notes) || !['active', 'won'].includes(g.status)) throw new Error(t("Invalid game in the backup."));
    ids.add(g.id);
    for (const key of ['elapsed', 'mistakes', 'hints']) if (!Number.isFinite(g[key]) || g[key] < 0 || g[key] > 1e9) throw new Error(t("Invalid counters."));
    for (const key of ['createdAt', 'updatedAt']) if (!Number.isFinite(Date.parse(g[key]))) throw new Error(t("Invalid date."));
    const givens = parseGrid(p.puzzle);
    const consistent = board => digits(board) && givens.every((n, i) => !n || n === board[i]);
    if (!consistent(g.board) || (g.status === 'won' && (g.board.join('') !== p.solution || !Number.isFinite(Date.parse(g.completedAt))))) throw new Error(t("The game does not match the puzzle."));
    const history = items => Array.isArray(items) ? items.slice(-150).filter(s => s && consistent(s.board) && checkNotes(s.notes)).map(s => ({ board: [...s.board], notes: s.notes.map(n => [...n]) })) : [];
    return { id: g.id, puzzle: p, board: [...g.board], notes: g.notes.map(n => [...n]), undo: history(g.undo), redo: history(g.redo), elapsed: g.elapsed, hints: g.hints, mistakes: g.mistakes, status: g.status,
      createdAt: g.createdAt, updatedAt: g.updatedAt, completedAt: g.status === 'won' ? g.completedAt : null,
      dailyKey: typeof g.dailyKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(g.dailyKey) ? g.dailyKey : null };
  });
  state.currentId = ids.has(raw.currentId) ? raw.currentId : null;
  state.revision = Number.isSafeInteger(raw.revision) ? raw.revision : 0;
  return state;
}
export function loadState(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  return raw ? validateState(JSON.parse(raw), { full: false }) : defaultState();
}
export function saveState(storage, state) {
  const revision = state.revision + 1;
  storage.setItem(STORAGE_KEY, JSON.stringify({ ...state, revision }));
  state.revision = revision;
}
