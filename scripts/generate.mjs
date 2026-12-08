import { mkdir, writeFile } from 'node:fs/promises';
import { generatePuzzle, LEVELS } from '../public/js/engine.js';
const count = Number(process.argv[2] || 20);
if (!Number.isInteger(count) || count < 1 || count > 200) throw new Error('Give a number between 1 and 200 puzzles per level.');
const names = ['Dawn', 'Breeze', 'Orbit', 'Tide', 'Horizon', 'Prism', 'Aurora', 'Zenith', 'Reef', 'Eclipse', 'Garden', 'Nebula', 'Oasis', 'Summit', 'Wake', 'Lumen', 'Crossing', 'Trail', 'Balance', 'Solstice'];
const puzzles = [];
for (const difficulty of Object.keys(LEVELS)) for (let i = 0; i < count; i++) {
  const puzzle = generatePuzzle({ difficulty, seed: `nueve-v1-${difficulty}-${i}`, maxAttempts: 1000 });
  puzzle.title = `${names[i % names.length]} ${String(i + 1).padStart(2, '0')}`;
  puzzles.push(puzzle);
  console.log(`${LEVELS[difficulty]} ${i + 1}/${count}: ${puzzle.techniques.join(', ')}`);
}
await mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
await writeFile(new URL('../public/data/puzzles.json', import.meta.url), JSON.stringify({ version: 1, puzzles }, null, 2) + '\n');
console.log(`${puzzles.length} puzzles generated with a unique solution and computed level.`);
