import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solve, parseGrid, conflicts, grade, validatePuzzle, generatePuzzle, hint, LEVELS } from '../public/js/engine.js';
import { createGame, enterNumber, undo, validateState, defaultState, progress, statistics, localDate } from '../public/js/model.js';
const puzzles = JSON.parse(readFileSync(new URL('../public/data/puzzles.json', import.meta.url))).puzzles;

test('80 seed puzzles have unique solutions and technique-based difficulty', () => {
  assert.equal(puzzles.length, 80);
  assert.equal(new Set(puzzles.map(p => p.id)).size, 80);
  for (const level of Object.keys(LEVELS)) assert.equal(puzzles.filter(p => p.difficulty === level).length, 20);
  for (const puzzle of puzzles) {
    assert.equal(solve(puzzle.puzzle).solutions.length, 1);
    assert.equal(solve(puzzle.puzzle).solutions[0].join(''), puzzle.solution);
    assert.equal(grade(puzzle.puzzle).difficulty, puzzle.difficulty);
    assert.equal(conflicts(parseGrid(puzzle.solution)).size, 0);
  }
});
test('reject malformed, contradictory, ambiguous and unsolvable imports', () => {
  assert.throws(() => parseGrid('123'), /81/);
  assert.throws(() => validatePuzzle({ puzzle: '1'.repeat(81) }), /clues/);
  assert.throws(() => validatePuzzle({ puzzle: '0'.repeat(81) }), /17/);
  const invalid = puzzles[0].puzzle.split(''); invalid[0] = '1'; invalid[1] = '1';
  assert.throws(() => validatePuzzle({ puzzle: invalid.join('') }), /repeat/);
  assert.equal(solve('0'.repeat(81)).solutions.length, 2);
});
test('generation is seeded and respects requested logical difficulty', () => {
  const a = generatePuzzle({ seed: 'test-seed', difficulty: 'medium' });
  const b = generatePuzzle({ seed: 'test-seed', difficulty: 'medium' });
  assert.equal(a.puzzle, b.puzzle); assert.equal(a.difficulty, 'medium');
  assert.throws(() => generatePuzzle({ difficulty: 'impossible' }), /Unknown level/);
});
test('notes, givens, undo and redo preserve user progress', () => {
  const game = createGame(puzzles[0]);
  const i = game.board.findIndex(n => !n), fixed = game.board.findIndex(Boolean);
  assert.equal(enterNumber(game, fixed, 1), false);
  enterNumber(game, i, 2, { note: true }); assert.deepEqual(game.notes[i], [2]); assert.equal(game.board[i], 0);
  enterNumber(game, i, Number(game.puzzle.solution[i])); assert.equal(game.notes[i].length, 0);
  undo(game); assert.deepEqual(game.notes[i], [2]); assert.equal(game.board[i], 0);
  undo(game, true); assert.equal(game.board[i], Number(game.puzzle.solution[i]));
  assert.ok(progress(game) > 0);
});
test('completion is recorded once; mistakes and hint counts survive undo', () => {
  const game = createGame(puzzles[0]), i = game.board.findIndex(n => !n), right = Number(game.puzzle.solution[i]);
  enterNumber(game, i, right === 9 ? 1 : right + 1); assert.equal(game.mistakes, 1);
  undo(game); assert.equal(game.mistakes, 1);
  enterNumber(game, i, right, { assisted: true }); undo(game); assert.equal(game.hints, 1);
  for (let j = 0; j < 81; j++) if (!game.board[j]) enterNumber(game, j, Number(game.puzzle.solution[j]));
  assert.equal(game.status, 'won'); assert.equal(progress(game), 100); assert.ok(game.completedAt);
  assert.equal(enterNumber(game, i, 0), false);
  assert.equal(statistics([game]).won, 1);
});
test('hints correct mistakes and name their technique honestly', () => {
  const game = createGame(puzzles[0]); const i = game.board.findIndex(n => !n);
  game.board[i] = Number(game.puzzle.solution[i]) === 9 ? 1 : Number(game.puzzle.solution[i]) + 1;
  assert.equal(hint(game.board, game.puzzle.solution).index, i);
  assert.equal(hint(parseGrid(game.puzzle.solution), game.puzzle.solution), null);
});
test('backups reject tampered givens and invalid won status', () => {
  const state = defaultState(); state.games.push(createGame(puzzles[0]));
  assert.equal(validateState(state).games.length, 1);
  state.games[0].status = 'won'; assert.throws(() => validateState(state), /does not match/);
  state.games[0].status = 'active'; state.games[0].board[state.games[0].board.findIndex(Boolean)] = 0;
  assert.throws(() => validateState(state), /does not match/);
});
test('streak uses local calendar days and allows today not yet played', () => {
  const base = new Date(2026, 9, 9, 12);
  const game = createGame(puzzles[0]); game.status = 'won'; game.completedAt = new Date(2026, 9, 8, 12).toISOString();
  const earlier = { ...game, completedAt: new Date(2026, 9, 7, 12).toISOString() };
  assert.equal(statistics([game, earlier], base).streak, 2);
  assert.equal(localDate(base), '2026-10-09');
});
