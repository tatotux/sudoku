import { parentPort, workerData } from 'node:worker_threads';
import { validatePuzzle } from '../public/js/engine.js';
try { parentPort.postMessage({ puzzles: workerData.map(validatePuzzle) }); }
catch (error) { parentPort.postMessage({ error: error.message }); }
