# nueve. — offline Sudoku PWA

nueve. ("nine" in Spanish) is a calm Sudoku game for the phone. It installs as a PWA, works offline after the first load, and syncs your games across devices when you sign in. An admin panel lets you generate, import and publish new puzzles for everyone.

The browser and self-hosted editions open in Spanish for Spanish language browsers and English otherwise. Use **Español** or **English** to save a preference on this device. A link with `?lang=es` or `?lang=en` temporarily overrides it.

The whole thing runs on Node.js 24 with zero runtime dependencies: the built-in HTTP server, `node:sqlite` for storage and plain ES modules in the browser. No framework, no bundler.

![nueve. home screen](docs/screenshot.png)

## Quick start

You need **Node.js 24+**.

```sh
git clone https://github.com/tatotux/sudoku.git
cd sudoku
npm run admin:create
npm run dev
```

`admin:create` asks for an email and a password of at least 12 characters (hidden while you type) and creates an admin account in the local database. The server opens at http://127.0.0.1:4173. Sign in with that account and go to **My space → Open admin panel**, or open `/#admin`.

Other people can create their own accounts from **My account**. Public sign-up never grants admin rights. There are no default credentials in the repo.

To change the port, origin or database, or to close sign-up, copy `.env.example` to `.env`. If you set `APP_ORIGIN`, open exactly that URL: `localhost` and `127.0.0.1` are different origins.

## What's in it

- 80 starter puzzles, 20 per level: easy, medium, hard and expert. Every one has a unique solution.
- A daily challenge picked by local date, so everyone on the same catalog gets the same puzzle that day.
- Notes per cell, auto-removal of notes that conflict with a correct entry, clear, undo and redo.
- Hints that explain the technique, row/column/box highlighting, same-number highlighting and optional mistake checking.
- A timer that stops when you pause, switch screens, hide the app or open a dialog.
- Several games in progress, history, percent complete, streak, best time and wins without help.
- Instant local save plus per-account sync. You can also play as a guest.
- JSON backup export and import. Restoring keeps existing games and keeps both copies if two branches share an id.
- Keyboard support: arrows to move, 1–9 to type, `N` for notes, Delete/Backspace to clear, Ctrl/Cmd+Z to undo.
- Manifest, iPhone icons, safe areas and a service worker.

## The admin panel

1. Sign in with an account made by `npm run admin:create`.
2. Generate 1, 5 or 10 puzzles per level, paste a single board, or import a JSON file with up to 200 puzzles (4 MB max).
3. The browser checks each puzzle and computes its level. The server checks it again. Levels declared in the file are not trusted.
4. Save as **draft** or **publish for everyone**. Published puzzles show up in the catalog the next time the app loads or reconnects.
5. **Withdraw** hides a puzzle from the public catalog but keeps existing games that use it.

Puzzle ids come from the board itself, so importing the same board twice does not create a duplicate. Imports are all-or-nothing: one bad puzzle rejects the batch. A board is 81 digits in row order, with `0` or `.` for empty cells. You can download a template from the panel:

```json
{
  "puzzles": [
    {
      "title": "A new horizon",
      "puzzle": "530070000600195000098000060800060003400803001700020006060000280000419005000080079"
    }
  ]
}
```

To regenerate the seed catalog from code:

```sh
npm run generate -- 20
```

This rewrites `public/data/puzzles.json` with 20 puzzles per level. On the next start the server adds the new ids without deleting puzzles or changing the draft/published state of existing ones. For day-to-day use, the admin panel is easier.

### How difficulty is graded

Difficulty does not come from the number of clues. The grader tries human techniques in order:

| Level | Techniques this engine needs |
| --- | --- |
| Easy | Naked singles |
| Medium | Hidden singles in a row, column or box |
| Hard | Locked candidates and/or naked pairs |
| Expert | Something beyond the above |

"Expert" does not mean guessing is the only way. The engine does not implement every advanced human technique. Uniqueness is checked with backtracking and MRV (minimum remaining values). Batch generation and validation run in workers with time and search limits.

## Accounts and sync

The server stores users, the catalog and games in SQLite (`./var/nueve.sqlite` by default) with WAL and foreign keys. Node 24 may still print an experimental warning for `node:sqlite`.

- Passwords are hashed with `scrypt` and a random salt.
- Sessions use random 256-bit tokens stored as hashes, in HttpOnly/SameSite cookies that last 30 days. In production the cookies are Secure.
- Writes require the expected origin and a JSON body. Admin endpoints check the role on the server.
- Sign-in attempts are limited per connection/IP: 15 per 15 minutes. Keep that in mind if many users sit behind one proxy.

Each game has a server version. If two devices edit the same version, the app keeps both games in history instead of silently overwriting one. Cells are never merged automatically.

Local state is kept per user. When a guest signs in, they can choose to import their local games. Signing out keeps a local copy for that account, which helps with offline work; on a shared device, clear the site data when you finish. Passwords are never stored in localStorage, and private game data is not cached by the service worker.

Users can change their password in **My space**. If someone forgets it, the operator can reset it:

```sh
npm run account:reset
```

This asks for the email and a new password and revokes existing sessions. There is no email sending, email verification or self-service recovery; the email is only a login name. There are no payments and no competitive leaderboard: solutions ship to the client so hints and offline play work.

## Deploy

All users must share one server and one persistent database for accounts, admin and sync to work. Uploading only `dist/` to a static host is not enough.

You need a server with Node 24 or Docker, a persistent disk and a domain with HTTPS. One Node instance with SQLite is plenty to start. Do not run several replicas with separate databases.

### Docker Compose + Caddy

The repo includes a Compose file with the app and Caddy, plus volumes for the database and certificates.

1. Point your domain's DNS at the server and open ports 80 and 443.
2. Create `.env` from `.env.example` and set `DOMAIN` to your domain.
3. On the server, run:

```sh
docker compose up -d --build
docker compose exec app npm run admin:create
```

Caddy gets the certificate and proxies to the app. Compose sets `APP_ORIGIN=https://<DOMAIN>`. The `sudoku-data` volume holds the database, so do not run `docker compose down -v` if you want to keep accounts and games.

### Node behind your own HTTPS proxy

```sh
npm run build
NODE_ENV=production HOST=127.0.0.1 APP_ORIGIN=https://sudoku.example.com DATABASE_PATH=/srv/nueve/nueve.sqlite npm start
```

Point your proxy at port 4173. In production the server serves `dist/`. `npm run build` creates a content-hashed cache version, and the new service worker waits for old tabs to close before it takes over, so it never swaps code in the middle of a game.

### systemd, Node serving HTTPS itself

See [deploy/SERVER.md](deploy/SERVER.md) and the unit in `deploy/sudoku.service`. Set `APP_ORIGIN`, `TLS_KEY` and `TLS_CERT` to your own values.

### Add it to the home screen

Open the published HTTPS URL in Safari → Share → Add to Home Screen, then open nueve. from the icon. The first load needs a connection to download the app shell and the puzzles. `127.0.0.1` on your computer is not reachable from your phone, so test on a real phone with the published HTTPS URL or a dev setup the phone can reach.

References: [install a web app on iPhone](https://support.apple.com/en-in/guide/iphone/iph42ab2f3a7/ios), [PWA manifest](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest), [service workers and secure contexts](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers).

## Server backups

The in-app export backs up one user's games. To back up everything (users, password hashes, catalog and all games), use the consistent SQLite backup:

```sh
npm run db:backup -- ./var/backups/nueve.sqlite
# With Docker, write to the persistent volume:
docker compose exec app npm run db:backup -- /data/backups/nueve.sqlite
```

The destination file must not exist. The script uses the SQLite backup API, so it includes committed data even with WAL on. Keep another copy off the server. To restore, stop the app, copy the backup to a new path with no old `-wal`/`-shm` files, point `DATABASE_PATH` at it and start the app. The backup holds private data, so treat it that way.

## Tests

```sh
npm ci
npm test
npx playwright install chromium webkit
npm run test:e2e
npm run build
```

`npm test` uses only Node. The browser tests start their own server with a temporary SQLite database on port 4175, so they never touch your dev data. They run on Chromium and on WebKit with iPhone emulation. GitHub Actions runs the same steps on every push (`.github/workflows/tests.yml`). See [TEST_COVERAGE.md](TEST_COVERAGE.md) and [specs/sudoku.plan.md](specs/sudoku.plan.md).

## Project layout

- `public/js/engine.js`: solver, generator, validator and difficulty grader.
- `public/js/model.js`: games, notes, history, stats and backup validation.
- `public/js/app.js`: UI, accounts, local save, sync and admin.
- `public/data/puzzles.json`: the 80 starter puzzles.
- `server/`: API, sessions, SQLite and puzzle validation in a worker.
- `scripts/`: test server, build, accounts, generation and backup.
- `tests/`: engine, API and browser tests.

## Related projects

- [arduino-lab](https://github.com/tatotux/arduino-lab): a PLC-style block editor and simulator for Arduino Uno, built the same zero-dependency way.
- [plc-basics](https://github.com/tatotux/plc-basics): learn PLC programming for free, with a tiny Structured Text simulator in Node.js.

## Credits

Created by Eduardo Uribe ([@tatotux](https://github.com/tatotux)). Released under the [MIT License](LICENSE).

If you fork it or ship something based on it, please keep the copyright notice and add a link back to https://github.com/tatotux/sudoku.

## Cloudflare Pages

Use Node 24, build command `npm run pages` and output directory `dist`.
This build runs entirely in the browser. Saves are local to this device.
Use export to keep backups. Server-only operations require a separate
self-hosted installation. Never publish the repository root or a data folder.
