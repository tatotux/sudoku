# nueve. test coverage

Tests follow the user flows and the API contract. Plan: `specs/sudoku.plan.md`.

| Area | What is checked |
| --- | --- |
| Catalog | 80 puzzles, 20 per level; uniqueness, solution and grading |
| Engine | parsing, conflicts, ambiguity, seeded generation and hints |
| Games | fixed givens, notes, undo/redo, win, progress, cumulative counters |
| Persistence | backup validation, dates, streaks and saving across reloads |
| Auth | sign-up never grants admin, cookies, wrong passwords rejected, sign-out, password change |
| API security | cross-origin rejection, Content-Type, bounded static paths, sessions and permissions |
| Sync | private games per user, stale tabs from another account, version conflicts |
| Admin | server-side validation, drafts, publish/withdraw and dedup |
| Browser | library, filters, 9×9 board, controls, pause, hints, history and completion |
| Offline | service worker, offline reload and kept progress |
| Multi-device | account created and played in one context, progress loaded in another; concurrent branches kept |
| Responsive | desktop and iPhone screenshots, overflow check at 320 px |

Run `npm test` and `npm run test:e2e`. The E2E tests use a temporary database and two engines: Chromium and WebKit (emulated iPhone 13). Installing to a physical home screen and a production deploy still need checking in the real environment. There has been no load test or external security audit.
