import { t } from "./i18n.js";
export const LEVELS = { easy: t("Easy"), medium: t("Medium"), hard: t("Hard"), expert: t("Expert") };
export const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export const UNITS = [
  ...DIGITS.map((_, r) => DIGITS.map((_, c) => r * 9 + c)),
  ...DIGITS.map((_, c) => DIGITS.map((_, r) => r * 9 + c)),
  ...DIGITS.map((_, b) => DIGITS.map((_, i) => Math.floor(b / 3) * 27 + b % 3 * 3 + Math.floor(i / 3) * 9 + i % 3)),
];
export const PEERS = Array.from({ length: 81 }, (_, i) => [...new Set(UNITS.filter(u => u.includes(i)).flat())].filter(j => j !== i));
export function parseGrid(input) {
  const text = Array.isArray(input) ? input.join('') : String(input ?? '').replace(/\s/g, '').replace(/\./g, '0');
  if (!/^[0-9]{81}$/.test(text)) throw new Error(t("The board must have 81 digits; use 0 or . for empty cells."));
  return [...text].map(Number);
}
export function conflicts(board) {
  return new Set(board.flatMap((n, i) => n && PEERS[i].some(j => board[j] === n) ? [i] : []));
}
export function candidates(board, i) {
  return board[i] ? [] : DIGITS.filter(n => !PEERS[i].some(j => board[j] === n));
}
export function seededRandom(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h += 0x6D2B79F5; let t = Math.imul(h ^ h >>> 15, 1 | h); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export function shuffle(items, random = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy;
}
// MRV backtracking. Validation is bounded so malformed imports cannot lock a device.
export function solve(input, { limit = 2, random, maxNodes = 200000 } = {}) {
  const board = parseGrid(input), solutions = [];
  if (conflicts(board).size) return { solutions, nodes: 0 };
  let nodes = 0;
  function visit() {
    if (++nodes > maxNodes) throw new Error(t("This board goes over the validation limit. Try another puzzle."));
    let selected = -1, choices;
    for (let i = 0; i < 81; i++) {
      if (board[i]) continue;
      const possible = candidates(board, i);
      if (!possible.length) return;
      if (!choices || possible.length < choices.length) { choices = possible; selected = i; }
      if (choices.length === 1) break;
    }
    if (selected < 0) { solutions.push([...board]); return; }
    for (const n of random ? shuffle(choices, random) : choices) {
      board[selected] = n;
      visit();
      if (solutions.length >= limit) break;
    }
    board[selected] = 0;
  }
  visit();
  return { solutions, nodes };
}
export function grade(input) {
  const board = parseGrid(input);
  const options = board.map((_, i) => new Set(candidates(board, i)));
  let rank = 0;
  const techniques = new Set();
  function place(i, n, technique, level) {
    board[i] = n; options[i].clear();
    for (const p of PEERS[i]) options[p].delete(n);
    techniques.add(technique); rank = Math.max(rank, level);
  }
  for (let step = 0; step < 1000 && board.includes(0); step++) {
    let changed = false;
    const single = options.findIndex((v, i) => !board[i] && v.size === 1);
    if (single >= 0) { place(single, [...options[single]][0], t("Naked single"), 0); continue; }
    outer: for (const unit of UNITS) for (const n of DIGITS) {
      const cells = unit.filter(i => !board[i] && options[i].has(n));
      if (cells.length === 1) { place(cells[0], n, t("Hidden single"), 1); changed = true; break outer; }
    }
    if (changed) continue;
    outer: for (const unit of UNITS) for (const n of DIGITS) {
      const cells = unit.filter(i => !board[i] && options[i].has(n));
      if (cells.length < 2) continue;
      for (const other of UNITS) {
        if (other === unit || !cells.every(i => other.includes(i))) continue;
        const remove = other.filter(i => !unit.includes(i) && !board[i] && options[i].has(n));
        if (remove.length) { remove.forEach(i => options[i].delete(n)); rank = 2; techniques.add(t("Locked candidates")); changed = true; break outer; }
      }
    }
    if (changed) continue;
    outer: for (const unit of UNITS) {
      const pairs = unit.filter(i => !board[i] && options[i].size === 2);
      for (const i of pairs) {
        const pair = [...options[i]];
        const twins = pairs.filter(j => pair.every(n => options[j].has(n)));
        if (twins.length !== 2) continue;
        const remove = unit.filter(j => !twins.includes(j) && !board[j] && pair.some(n => options[j].has(n)));
        if (remove.length) { remove.forEach(j => pair.forEach(n => options[j].delete(n))); rank = 2; techniques.add(t("Naked pair")); changed = true; break outer; }
      }
    }
    if (!changed) { rank = 3; techniques.add(t("Advanced reasoning")); break; }
  }
  return { difficulty: ['easy', 'medium', 'hard', 'expert'][rank], techniques: [...techniques] };
}
export function validatePuzzle(raw) {
  if (!raw || typeof raw !== 'object') throw new Error(t("Each puzzle must be a JSON object."));
  const board = parseGrid(raw.puzzle ?? raw.grid);
  if (board.filter(Boolean).length < 17 || !board.includes(0)) throw new Error(t("Include between 17 and 80 clues."));
  if (conflicts(board).size) throw new Error(t("Clues repeat in a row, column or box."));
  const { solutions } = solve(board);
  if (solutions.length !== 1) throw new Error(solutions.length ? t("The puzzle has more than one solution.") : t("The puzzle has no solution."));
  const rating = grade(board);
  const puzzle = board.join('');
  // Content-derived ID keeps imports idempotent across devices and libraries.
  return { id: `p-${hash(puzzle)}`, title: String(raw.title || t("New horizon")).slice(0, 60), puzzle,
    solution: solutions[0].join(''), difficulty: rating.difficulty, techniques: rating.techniques };
}
export function hash(text) {
  let a = 2166136261, b = 5381;
  for (const char of text) { a = Math.imul(a ^ char.charCodeAt(0), 16777619); b = Math.imul(b, 33) ^ char.charCodeAt(0); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
export function generatePuzzle({ difficulty = 'easy', seed = Date.now(), maxAttempts = 200 } = {}) {
  if (!LEVELS[difficulty]) throw new Error(t("Unknown level."));
  const random = seededRandom(seed), target = { easy: 40, medium: 32, hard: 27, expert: 24 }[difficulty];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const solution = solve(Array(81).fill(0), { limit: 1, random }).solutions[0];
    const board = [...solution];
    let clues = 81;
    for (const i of shuffle(DIGITS.flatMap((_, r) => DIGITS.map((_, c) => r * 9 + c)), random)) {
      const previous = board[i]; board[i] = 0;
      if (solve(board).solutions.length !== 1) board[i] = previous; else clues--;
      if (clues <= target) break;
    }
    const rating = grade(board);
    if (rating.difficulty === difficulty) return validatePuzzle({ puzzle: board, title: `${t("Horizon ")}${String(seed).slice(-5)}` });
  }
  throw new Error(t("Could not hit that level this time. Try again with another seed."));
}
export function hint(board, solution) {
  const wrong = board.findIndex((n, i) => n && n !== Number(solution[i]));
  if (wrong >= 0) return { index: wrong, value: Number(solution[wrong]), explanation: t("One value makes the board impossible to finish. We fixed this cell so you can keep going.") };
  for (let i = 0; i < 81; i++) {
    if (!board[i] && candidates(board, i).length === 1) return { index: i, value: Number(solution[i]), explanation: t("Naked single: it is the only number left here once you check its row, column and box.") };
  }
  for (const unit of UNITS) for (const n of DIGITS) {
    const places = unit.filter(i => !board[i] && candidates(board, i).includes(n));
    if (places.length === 1) return { index: places[0], value: n, explanation: `${t("In this row, column or box, the ")}${n}${t(" can only go in this cell.")}` };
  }
  const index = board.findIndex(n => !n);
  return index < 0 ? null : { index, value: Number(solution[index]), explanation: t("This cell needs advanced reasoning. We revealed its value to help you keep going.") };
}
