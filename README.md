# Stackly

A **self-hosted, zero-knowledge** workbench for centralizing developer resource accounts and serving application secrets to your local and deployed apps — so you never lose track of project logins or juggle scattered `.env` files.

> **Live Demo:** [https://stackly-demo.dannisoft.com](https://stackly-demo.dannisoft.com) *(try the UI before self-hosting your own instance)*

## Why Self-Host Stackly?

Stackly is built to run on your own machine, homelab, or VPS with a single SQLite file or PostgreSQL database. Your master passphrase and plaintext credentials never touch a third-party SaaS — encryption and decryption happen client-side in your browser via WebCrypto AES-256-GCM.

## Core Usage

### 1. Centralize Dev Accounts by Project
Stop forgetting which email, login method, or dashboard belongs to which side project or production app.
- Track **Cloudflare**, **Google Workspace**, **domain registrars**, **payment gateways (Stripe/Paddle)**, **analytics**, **email providers (Resend)**, and **databases** in one table view (`Name`, `Email`, `Password`, `Link`).
- Group accounts into color-coded **Projects** (many-to-many — share one Cloudflare or domain registrar account across multiple projects).
- Keep passwords masked by default with **click-to-decrypt**, one-click copy, and 30-second auto-mask.
- Bulk **Import** from CSV/TSV/JSON (`Name, Email, Password, Link`) and **Export** to JSON (`accounts.json`) anytime.

### 2. Local App Secrets Without `.env` Files
Store your application secrets in your self-hosted Stackly **KeyVault** (with versioning, environments, and expiration tracking) and load them dynamically when your local app starts — **no more `.env` files on disk**.

1. Create a **Project** in Stackly and add (or import an existing `.env` file into) its **KeyVault Secrets**.
2. Open the project's **API Tokens** tab and mint a **Project API Token** (embeds the project decryption key in the Bearer token; the server only stores its SHA-256 hash).
3. Fetch secrets at local startup from your self-hosted Stackly instance:

**Fetch all secrets (`curl`):**
```bash
curl -sS "https://your-stackly-host/<PROJECT_ID>/secrets" \
  -H "Authorization: Bearer <STACKLY_TOKEN>"
# Returns: { "secrets": [{ "name": "DATABASE_URL", "value": "..." }, ...] }
```

**Fetch a single secret (optional `?version=N`):**
```bash
curl -sS "https://your-stackly-host/<PROJECT_ID>/secrets/STRIPE_SECRET_KEY" \
  -H "Authorization: Bearer <STACKLY_TOKEN>"
# Returns: { "name": "STRIPE_SECRET_KEY", "value": "sk_live_..." }
```

**Node.js / TypeScript local startup loader (replace `dotenv`):**
```ts
// scripts/load-secrets.ts — call once at app boot
export async function loadSecrets() {
  const url = `${process.env.STACKLY_URL}/${process.env.STACKLY_PROJECT_ID}/secrets`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${process.env.STACKLY_TOKEN}` },
  });
  if (!res.ok) throw new Error(`Failed to fetch secrets: ${res.status}`);

  const { secrets } = (await res.json()) as {
    secrets: { name: string; value: string }[];
  };

  for (const { name, value } of secrets) {
    process.env[name] ??= value;
  }
}
```

**Shell wrapper before starting any local dev server (macOS/Linux):**
```bash
eval "$(
  curl -sf "https://your-stackly-host/<PROJECT_ID>/secrets" \
    -H "Authorization: Bearer <STACKLY_TOKEN>" \
  | jq -r '.secrets[] | "export \(.name)=\(.value | @sh)"'
)"
npm run dev
```

Need a snapshot for another tool? Click **Export** in KeyVault to download `secrets.env.txt` (`KEY=VALUE`) decrypted locally in your browser.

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
- **Zero-knowledge client-side encryption:** Browser derives separate `authSecret` and `KEK` from your master passphrase (PBKDF2-SHA256 600k + HKDF), wraps a random 256-bit Vault Key (DEK), and encrypts/decrypts credentials locally with WebCrypto AES-256-GCM.
- **1Password-style Recovery Code & Emergency Kit PDF:** Generates a 24-character Recovery Code (`XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`, 120-bit entropy) and printable client-side PDF Emergency Kit so you can recover your vault if you forget your master passphrase.
- **Dev Accounts & KeyVault Table Views:** Compact tables for accounts (`Name`, `Email`, `Password`, `Link`) and secrets (`Name`, `Value`, `Expiration`) with inline click-to-decrypt, copy, and auto-masking.
- **Versioned KeyVault & Runtime API:** Store versioned secrets with rollback, expiration dates, and per-project Bearer tokens for zero-`.env` local & production injection.
- **Import & Export:** Local client-side import (CSV/TSV/JSON for accounts; `.env`/JSON/CSV for secrets) and decrypted export (`accounts.json`, `secrets.env.txt`).
- **Project views (many-to-many):** Organize accounts and secrets by Project, share accounts across projects, or inspect Unassigned accounts.
- **Dark-first workbench:** High-density resizable 3-pane desktop layout + mobile layout with dark and light themes (`Geist` & `Geist Mono`).
- **Pluggable storage:** Zero-config SQLite by default (`STORAGE_PROVIDER=sqlite`), PostgreSQL supported (`STORAGE_PROVIDER=postgres`).

## Self-Hosting Quick Start

### Option 1: Docker (Recommended for VPS / Homelab)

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

### Option 2: Run Locally with Node.js

```bash
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:3000` locally (when exposing on a VPS/domain, always serve behind HTTPS — WebCrypto requires a secure context).

## Self-Hosting Configuration & Reverse Proxy

Configure `.env` (or container environment variables) for your self-hosted instance:

- **`PRELOGIN_SALT_SECRET`**: Persistent random 32-byte hex string (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) so anti-enumeration fake salts stay consistent across restarts.
- **`ALLOW_SIGNUP` / `INVITE_CODE`**: Set `ALLOW_SIGNUP=false` after creating your own account (or set `INVITE_CODE=...`) to lock down registration on a public VPS.
- **`TRUSTED_PROXY_HOPS`**: Number of trusted reverse proxies in front of Stackly that append to `X-Forwarded-For` (used for rate limiting without allowing IP spoofing):

| Deployment Topology | `TRUSTED_PROXY_HOPS` | Notes |
| --- | --- | --- |
| Local dev / direct exposure | `0` *(default)* | Ignores `X-Forwarded-For` completely |
| VPS + domain with Nginx / Caddy / Traefik | `1` | `Browser → Reverse Proxy → Stackly` (bind Stackly to `127.0.0.1`) |
| VM + Cloudflare Tunnel directly to Stackly | `1` | `Browser → Cloudflare → cloudflared → Stackly` |
| VPS + Cloudflare proxy + Nginx / Caddy | `2` | `Browser → Cloudflare → Reverse Proxy → Stackly` |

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

