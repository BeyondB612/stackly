# Stackly

A zero-knowledge web + backend workbench for managing developer resource accounts (e.g., Resend, Cloudflare, Stripe, Neon) and grouping them into Projects.

## Screenshots

### Sign-In & Vault Unlock
![Stackly First Screen](docs/screenshots/first-screen.png)

### Recovery Code & Emergency Kit PDF
![Stackly Recovery Kit Download](docs/screenshots/recovery-kit.png)

### Main Workbench
![Stackly Main Workbench](docs/screenshots/main-screen.png)

### Add Dev Resource Account
![Stackly Add Account Modal](docs/screenshots/add-account.png)

## Features
- **Zero-knowledge client-side encryption:** Browser derives separate `authSecret` and `KEK` from your master passphrase (PBKDF2-SHA256 600k + HKDF), wraps a random 256-bit Vault Key (DEK), and encrypts/decrypts resource passwords locally with WebCrypto AES-256-GCM. The server never sees your master passphrase or plaintext passwords.
- **1Password-style Recovery Code & Emergency Kit PDF:** Generates a 24-character Recovery Code (`XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`, 120-bit entropy) and printable client-side PDF Emergency Kit so you can recover your vault if you forget your master passphrase.
- **Click-to-decrypt UX:** Passwords stay masked in list and inspector views, decrypt locally on click, support one-click copy, and auto-mask after 30 seconds.
- **Project views (many-to-many):** Group dev resource accounts into color-coded Projects, share one account across multiple projects, or view Unassigned accounts.
- **Dark-first workbench:** High-density resizable 3-pane desktop layout + mobile layout with real dark and light themes (`Geist` & `Geist Mono`).
- **Pluggable storage:** SQLite by default (`STORAGE_PROVIDER=sqlite`), PostgreSQL supported (`STORAGE_PROVIDER=postgres`).

## Quick Start

```bash
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:3000` (use HTTPS when deploying to a VPS/Azure VM — WebCrypto requires a secure context).

## Deployment & Reverse Proxy Configuration

When deploying to a VPS or VM, configure `.env`:

- **`PRELOGIN_SALT_SECRET`**: Set a persistent random 32-byte hex string (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) so anti-enumeration fake salts stay consistent across restarts.
- **`TRUSTED_PROXY_HOPS`**: Number of trusted reverse proxies in front of Stackly that append to `X-Forwarded-For` (used for rate limiting without allowing IP spoofing):

| Deployment Topology | `TRUSTED_PROXY_HOPS` | Notes |
| --- | --- | --- |
| Local dev / direct exposure | `0` *(default)* | Ignores `X-Forwarded-For` completely |
| VPS + domain with Nginx / Caddy / Traefik | `1` | `Browser → Reverse Proxy → Stackly` (bind Stackly to `127.0.0.1`) |
| VM + Cloudflare Tunnel directly to Stackly | `1` | `Browser → Cloudflare → cloudflared → Stackly` |
| VPS + Cloudflare proxy + Nginx / Caddy | `2` | `Browser → Cloudflare → Reverse Proxy → Stackly` |

### Docker

```bash
# Build the production image
docker build -t stackly .

# Run with persistent SQLite storage
docker run -d --name stackly -p 127.0.0.1:3000:3000 \
  -v stackly_data:/app/data \
  -e PRELOGIN_SALT_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" \
  -e TRUSTED_PROXY_HOPS=1 \
  stackly

# Or run with PostgreSQL (creates the target DB & tables automatically if role has CREATEDB)
docker run -d --name stackly -p 127.0.0.1:3000:3000 \
  -e STORAGE_PROVIDER=postgres \
  -e DATABASE_URL="postgresql://user:pass@host:5432/stackly" \
  -e PRELOGIN_SALT_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" \
  -e TRUSTED_PROXY_HOPS=1 \
  stackly
```

## Scripts

```bash
npm run dev        # Start development server
npm run build      # Production build
npm run start      # Start production server
npm run test       # Run Vitest unit & integration tests
npm run test:e2e   # Run browser E2E UI tests (see UI_test.md)
npm run typecheck  # TypeScript check
```

See `design.md` for full architecture, security model, and VPS deployment guidance.

