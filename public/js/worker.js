import { t } from "./i18n.js";
import { generatePuzzle, validatePuzzle } from './engine.js';
import { validateState } from './model.js';
self.onmessage = ({ data }) => {
  try {
    if (data.type === 'generate') {
      const puzzles = [];
      for (let i = 0; i < data.count; i++) {
        puzzles.push(generatePuzzle({ difficulty: data.difficulty, seed: `${data.seed}-${i}` }));
        self.postMessage({ progress: i + 1, total: data.count });
      }
      self.postMessage({ result: puzzles });
    } else if (data.type === 'validate') {
      const rows = Array.isArray(data.puzzles) ? data.puzzles : data.puzzles?.puzzles;
      if (!Array.isArray(rows) || !rows.length || rows.length > 200) throw new Error(t("Upload between 1 and 200 puzzles per file."));
      const puzzles = rows.map((row, i) => {
        try { return validatePuzzle(row); } catch (error) { throw new Error(`Puzzle ${i + 1}: ${error.message}`); }
      });
      self.postMessage({ result: puzzles });
    } else if (data.type === 'restore') {
      self.postMessage({ result: validateState(data.state) });
    } else throw new Error(t("Unknown operation."));
  } catch (error) { self.postMessage({ error: error.message }); }
};
