# Sudoku verification plan

New project conventions: native Node tests for engine/API; @playwright/test with a page object and semantic locators for browser flows. Each browser test receives a fresh context. A dedicated temporary SQLite database and admin fixture serve port 4175; production data is never used.

## Browser scenarios (e2e)
1. Landing page, 80-puzzle library, four exact 20-puzzle difficulty filters, manifest and narrow viewport layout.
2. Notes, input, immutable givens, undo, redo, save, reload and resume.
3. Hints increment their counter; pause hides the board and preserves play state.
4. Complete a puzzle and verify the completed history and statistics.
5. Reload while offline, resume and keep changes locally.
6. Register an account, sync a move, and retrieve it through a second isolated browser context.
7. Administrator imports a new puzzle draft, publishes it and makes it visible to an independent visitor; ordinary visitors cannot administer.
8. Invalid puzzle import shows a concrete validation error without publication.
9. Offline account reload reconnects and uploads pending progress without a second login.
10. Conflicting edits from two devices keep both branches locally and on the server.
11. Desktop and iPhone screenshots are inspected for readable board and usable controls.

## API/engine scenarios
All seed puzzles uniquely solvable and correctly graded; malformed puzzles; seeded generation; immutable givens; notes and undo; cumulative hints/errors; completion and streaks; backup integrity; registration role confinement; CSRF rejection; session cookies; private per-user saves; optimistic conflicts; admin draft/publish/withdraw and deduplication; password rotation revokes sessions.
