# Running nueve. on your own server with systemd

Use this when you want Node to serve HTTPS itself, for example on a home server or a private network. For a public domain, the Docker Compose + Caddy setup in the README is simpler.

1. Install Node.js 24 and clone the repo, for example to `~/sudoku`.
2. Get a certificate and key the devices you use will trust (your own CA, or a real domain with Let's Encrypt).
3. Edit `deploy/sudoku.service`: set `APP_ORIGIN` to the exact URL you will open, and `TLS_KEY` / `TLS_CERT` to your files.
4. Build and install the unit:

```sh
npm ci && npm test && npm run build
mkdir -p ~/.config/systemd/user
cp deploy/sudoku.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now sudoku
```

5. Create the admin account: `npm run admin:create`.
6. To keep the service running after you log out: `loginctl enable-linger $USER`.

Useful commands:

```sh
systemctl --user status sudoku
journalctl --user -u sudoku -n 50
npm test && npm run build && systemctl --user restart sudoku   # update
```

Certificates and the database never go into Git.
