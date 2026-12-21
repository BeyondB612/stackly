# Stackly — System & Architecture Design

Stackly is a web + backend workbench for managing developer resource accounts (e.g., Resend, Cloudflare, Vercel, Stripe, Neon) and grouping them into **Projects**. Passwords are encrypted **client-side (zero-knowledge)** before leaving the browser and decrypted locally on demand when the user clicks to reveal or copy them.

The visual language, theme contract, and web/backend layering follow the transferable patterns from LibreDB Studio (`theme_arch.md`): a dark-first, high-density developer workbench with a real light theme, thin Next.js App Router handlers, explicit server security boundaries, and a pluggable storage facade.

---

## 1. Confirmed Requirements & Scope

| Area | Decision |
| --- | --- |
| **Auth & ownership** | Multi-user email/password signup & login with strict per-user data isolation (plus `ALLOW_SIGNUP` / optional `INVITE_CODE` for VPS deployments) |
| **Password encryption** | **Zero-knowledge client-side AES-256-GCM** (WebCrypto): browser derives KEK + separate auth secret from master passphrase, unwraps per-user Vault Key (DEK) in memory only; server never sees keys or plaintext passwords |
| **Persistence** | Storage facade: **SQLite** by default (`STORAGE_PROVIDER=sqlite`), **PostgreSQL** supported (`STORAGE_PROVIDER=postgres`) |
| **Project ↔ Account** | **Many-to-many** (one account can be linked to multiple projects; accounts may also be unassigned) |
| **Account fields & UX** | Core fields (`name`, `email`, `password`, `description`, `serviceUrl`) + lightweight extras (`environment`, `tags`, search/filter, copy-to-clipboard, auto-mask timer, vault lock/unlock) |

---

## 2. Tech Stack & Repository Layout

### Stack
- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript (single web + API server payload)
- **Styling & UI:** Tailwind CSS v4, Radix UI / shadcn primitives (New York style), Lucide icons (`12–16px`, `1.5px` stroke), `next-themes`, `react-resizable-panels`
- **Fonts:** Self-hosted `Geist` (UI) and `Geist Mono` (emails, masked/revealed secrets, URLs, metadata) via `next/font/google`
- **Validation:** `zod` for all API request payloads and environment configuration
- **Persistence:** `better-sqlite3` (SQLite default) and `pg` (PostgreSQL) behind a shared `StorageAdapter` interface
- **Testing:** `vitest` for crypto, storage facade, validation, and API route tests

### Directory Structure

```text
src/
├── app/
│   ├── layout.tsx                      # Geist fonts, ThemeProvider, metadata
│   ├── globals.css                     # Tailwind v4 + shadcn tokens + theme.css import
│   ├── page.tsx                        # Auth gate -> Workbench client root
│   ├── login/
│   │   ├── page.tsx
│   │   └── login-form.tsx              # Split editorial panel + centered card
│   ├── signup/
│   │   ├── page.tsx
│   │   └── signup-form.tsx
│   └── api/
│       ├── health/route.ts
│       ├── auth/
│       │   ├── prelogin/route.ts       # POST { email } -> { kdfSalt, kdfIterations }
│       │   ├── signup/route.ts         # POST { name, email, authSecret, vaultParams }
│       │   ├── login/route.ts          # POST { email, authSecret } -> session + vaultParams
│       │   ├── logout/route.ts
│       │   ├── me/route.ts             # GET current user + vaultParams
│       │   └── vault-key/route.ts      # PATCH re-wrapped DEK on passphrase change
│       ├── projects/
│       │   ├── route.ts                # GET list, POST create
│       │   └── [id]/
│       │       ├── route.ts            # GET, PATCH, DELETE
│       │       └── accounts/route.ts   # PUT sync linked accounts
│       └── accounts/
│           ├── route.ts                # GET list/search/filter, POST create (ciphertext only)
│           └── [id]/
│               ├── route.ts            # GET, PATCH, DELETE (never returns ciphertext)
│               └── secret/route.ts     # POST fetch encrypted payload for click-to-decrypt
├── components/
│   ├── Workbench.tsx                   # Main client composition root
│   ├── theme-provider.tsx              # next-themes (default dark, key: stackly-theme)
│   ├── theme-toggle.tsx
│   ├── vault/
│   │   ├── VaultUnlockOverlay.tsx      # Local passphrase prompt when session is active & DEK cleared
│   │   └── VaultStatusBadge.tsx        # Locked / Unlocked indicator + manual Lock button
│   ├── sidebar/
│   │   ├── ProjectSidebar.tsx          # All Accounts, Unassigned, Projects list
│   │   └── ProjectDialog.tsx           # Create / edit project modal
│   ├── accounts/
│   │   ├── AccountToolbar.tsx          # Search, env filter, tag filter, view toggle, + New
│   │   ├── AccountList.tsx             # Dense table / compact card list
│   │   ├── AccountInspector.tsx        # Right detail pane with click-to-decrypt
│   │   ├── PasswordRevealField.tsx     # Masked state, Reveal/Hide, Copy, 30s countdown
│   │   └── AccountDialog.tsx           # Create / edit dev resource account modal (encrypts client-side)
│   ├── mobile/
│   │   └── MobileHeader.tsx            # Dedicated mobile navigation + drawer triggers
│   └── ui/                             # Radix + shadcn primitives (button, input, dialog, badge, tooltip, etc.)
├── hooks/
│   ├── use-auth.ts
│   ├── use-vault.ts                    # In-memory non-extractable DEK, unlock/lock, idle auto-lock
│   ├── use-projects.ts
│   ├── use-accounts.ts
│   ├── use-secret-reveal.ts            # Fetch ciphertext, local decrypt, 30s auto-mask, clipboard copy
│   └── use-viewport.ts
├── lib/
│   ├── api/
│   │   ├── guard.ts                    # guardRoute(): session, origin, rate-limit checks
│   │   ├── errors.ts                   # Normalized JSON error responses
│   │   └── rate-limit.ts               # In-memory sliding-window limiter
│   ├── auth/
│   │   ├── password.ts                 # scrypt hashing of client-derived authSecret + timingSafeEqual
│   │   └── session.ts                  # Opaque token generation, SHA-256 hash, cookie helpers
│   ├── crypto/
│   │   └── vault.ts                    # WebCrypto PBKDF2 + HKDF + DEK wrap/unwrap + AES-256-GCM
│   ├── domain/
│   │   ├── schemas.ts                  # Zod schemas (URL http/https check, base64 ciphertext, tags, env)
│   │   ├── projects-service.ts         # Business rules & ownership enforcement
│   │   └── accounts-service.ts         # Account CRUD + encrypted secret lookup
│   ├── storage/
│   │   ├── types.ts                    # StorageAdapter interface & entity types
│   │   ├── index.ts                    # Singleton factory (STORAGE_PROVIDER=sqlite|postgres)
│   │   ├── sqlite-adapter.ts           # better-sqlite3 implementation + migrations
│   │   └── postgres-adapter.ts         # pg Pool implementation + migrations
│   └── utils.ts                        # cn() class merge + URL/domain helpers
├── styles/
│   └── theme.css                       # Semantic light (:root) + dark (.dark) tokens + @theme inline
├── proxy.ts                            # Request-level defense-in-depth checks
└── instrumentation.ts                  # Startup config validation & storage bootstrap
```

---

## 3. Visual Design & Theme Contract

### Visual Character
- **Compact workbench:** high information density, quiet chrome, hairline borders (`1px`), subtle tonal elevation instead of heavy drop shadows.
- **Dark first, real light mode:** `next-themes` applies `.dark` to `<html>` by default and persists `stackly-theme`. Light mode uses dedicated measured contrast tokens, not inverted dark values.
- **Typography:** Geist Sans for UI chrome (`text-xs` / `12px` labels, `28–36px` control heights) and Geist Mono for emails, masked/decrypted passwords, service URLs, and tags.

### Semantic Token Ramp (`src/styles/theme.css`)
Components reference semantic utilities (`bg-canvas`, `bg-surface`, `bg-raised`, `text-fg`, `text-fg-muted`, `border-hairline`, `text-brand`, `bg-brand-solid`) rather than hard-coded palette colors.

| Role | Light (`:root`) | Dark (`.dark`) | Usage |
| --- | --- | --- | --- |
| `--stackly-canvas` | `#f4f4f5` | `#050505` | Workspace background |
| `--stackly-sunken` | `#f0f0f1` | `#080808` | Inset inputs, search bars |
| `--stackly-surface` | `#fafafa` | `#0a0a0a` | Sidebar, list pane, sticky header |
| `--stackly-raised` | `#ffffff` | `#0d0d0d` | Active tabs, inspector cards, menus |
| `--stackly-overlay` | `#ffffff` | `#141416` | Modals, popovers, tooltips |
| `--stackly-hairline` | `rgb(9 9 11 / 0.08)` | `rgb(255 255 255 / 0.06)` | Pane & row dividers |
| `--stackly-edge` | `rgb(9 9 11 / 0.22)` | `rgb(255 255 255 / 0.14)` | Interactive control borders |
| `--stackly-fg-bright` | `#09090b` | `#fafafa` | Primary titles, revealed secrets |
| `--stackly-fg` | `#18181b` | `#e4e4e7` | Body text, account names |
| `--stackly-fg-muted` | `#71717a` | `#71717a` | Secondary labels, timestamps |
| `--stackly-brand` | `#1447e6` | `#51a2ff` | Active selection & links |
| `--stackly-brand-solid` | `#155dfc` | `#155dfc` | Primary CTA buttons |

**State & Identity Hues:**
- **State:** `brand` (selection/primary), `success` (copied/saved), `warning` (staging/auto-hide countdown), `danger` (prod badge/delete confirmation).
- **Project Identity Colors:** A small curated palette (`blue`, `emerald`, `amber`, `violet`, `rose`, `cyan`, `zinc`) with light/dark-safe text + tint pairs so each Project has a clear visual dot/chip in the sidebar and account rows.

### Screen Composition

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ Stackly   [ Search accounts, emails, tags... (⌘K) ]  [Env ▾]  [☀/☾]  [User]│
├──────────────────┬─────────────────────────────────┬───────────────────────┤
│ VIEWS            │ Project: SaaS Billing  [+ Add]  │ Cloudflare Primary    │
│ • All Accounts 9 │ 3 linked dev resources          │ prod · cloudflare.com │
│ • Unassigned   2 │ ─────────────────────────────── │ ───────────────────── │
│                  │ Name           Email      Env   │ EMAIL                 │
│ PROJECTS    [+]  │ ▸ Cloudflare   ops@a.io   prod  │ ops@acme.io    [Copy] │
│ ● SaaS Billing 3 │   Resend Mail  mail@a.io  prod  │                       │
│ ● Mobile App   4 │   Neon DB      dev@a.io   dev   │ PASSWORD              │
│ ● Internal     2 │                                 │ ••••••••••••          │
│                  │                                 │ [Reveal]  [Copy]      │
│                  │                                 │                       │
│                  │                                 │ SERVICE LINK          │
│                  │                                 │ dash.cloudflare.com ↗ │
│                  │                                 │                       │
│                  │                                 │ DESCRIPTION           │
│                  │                                 │ Main DNS + Workers... │
│                  │                                 │                       │
│                  │                                 │ PROJECTS              │
│                  │                                 │ [● SaaS Billing ×]    │
│                  │                                 │ [● Mobile App   ×]    │
│                  │                                 │ [+ Link Project]      │
└──────────────────┴─────────────────────────────────┴───────────────────────┘
  Sidebar (~22%)         Main Account List (~44%)        Inspector (~34%)
```

- **Desktop:** Full-height horizontal `ResizablePanelGroup` with stable panel IDs (`stackly-sidebar`, `stackly-main`, `stackly-inspector`). Clicking a Project in the sidebar filters the main pane into **Project View** (header shows project description, color dot, edit/delete actions, and linked accounts; quick-link existing accounts or create a new account pre-linked to that project). Clicking an account selects it in the right **Inspector** pane.
- **Mobile (`< 768px`):** Structural adaptation — dedicated `MobileHeader` with a Project switcher sheet, single-column account list, and slide-over/modal detail sheet for inspecting and decrypting passwords.
- **Auth Pages (`/login`, `/signup`):** Split layout at `lg` (left editorial brand/security summary panel with subtle gradient; right centered form card).

---

## 4. Data Model & Schema

All entities are scoped to `user_id` for strict multi-user isolation. Both SQLite and PostgreSQL run equivalent migrations.

### Tables

1. **`users`**
   - `id` `TEXT PRIMARY KEY` (UUID v4)
   - `email` `TEXT NOT NULL UNIQUE` (stored lowercased & trimmed)
   - `name` `TEXT NOT NULL`
   - `password_hash` `TEXT NOT NULL` (server-side `scrypt` hash of client-derived `authSecret`)
   - `kdf_salt` `TEXT NOT NULL` (base64 16-byte random salt for client PBKDF2)
   - `kdf_iterations` `INTEGER NOT NULL DEFAULT 600000`
   - `encrypted_vault_key` `TEXT NOT NULL` (base64 AES-256-GCM wrapped 256-bit DEK + auth tag)
   - `vault_key_iv` `TEXT NOT NULL` (base64 12-byte IV used to wrap the DEK)
   - `recovery_auth_hash` `TEXT` (nullable `scrypt` hash of recovery-derived `recoveryAuthSecret`)
   - `recovery_salt` `TEXT` (nullable base64 16-byte random salt for Recovery Code PBKDF2)
   - `recovery_encrypted_vault_key` `TEXT` (nullable base64 AES-256-GCM DEK wrapped by `recoveryKek`)
   - `recovery_vault_key_iv` `TEXT` (nullable base64 12-byte IV for recovery DEK wrapping)
   - `recovery_created_at` `TEXT` (nullable ISO-8601 UTC timestamp of latest recovery code setup)
   - `created_at` `TEXT NOT NULL` (ISO-8601 UTC)
   - `updated_at` `TEXT NOT NULL`

2. **`sessions`**
   - `id` `TEXT PRIMARY KEY` (UUID v4)
   - `user_id` `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
   - `token_hash` `TEXT NOT NULL UNIQUE` (SHA-256 hex of opaque 32-byte cookie token)
   - `expires_at` `TEXT NOT NULL`
   - `created_at` `TEXT NOT NULL`

3. **`projects`**
   - `id` `TEXT PRIMARY KEY` (UUID v4)
   - `user_id` `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
   - `name` `TEXT NOT NULL`
   - `description` `TEXT NOT NULL DEFAULT ''`
   - `color` `TEXT NOT NULL DEFAULT 'blue'`
   - `created_at` `TEXT NOT NULL`
   - `updated_at` `TEXT NOT NULL`
   - Index: `(user_id, name)`

4. **`resource_accounts`**
   - `id` `TEXT PRIMARY KEY` (UUID v4)
   - `user_id` `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
   - `name` `TEXT NOT NULL` (e.g., `"Resend Production"`, `"Cloudflare DNS"`)
   - `email` `TEXT NOT NULL`
   - `password_ciphertext` `TEXT NOT NULL` (base64 WebCrypto AES-256-GCM ciphertext with 16-byte auth tag appended)
   - `password_iv` `TEXT NOT NULL` (base64 12-byte random nonce generated in browser)
   - `crypto_version` `INTEGER NOT NULL DEFAULT 1`
   - `description` `TEXT NOT NULL DEFAULT ''`
   - `service_url` `TEXT NOT NULL DEFAULT ''` (validated `http://` or `https://` when non-empty)
   - `environment` `TEXT` (`'prod' | 'staging' | 'dev' | 'personal' | null`)
   - `tags_json` `TEXT NOT NULL DEFAULT '[]'` (JSON array of normalized lowercase tag strings)
   - `created_at` `TEXT NOT NULL`
   - `updated_at` `TEXT NOT NULL`
   - Indexes: `(user_id, updated_at DESC)`, `(user_id, environment)`

5. **`project_accounts`** (many-to-many join table)
   - `project_id` `TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE`
   - `account_id` `TEXT NOT NULL REFERENCES resource_accounts(id) ON DELETE CASCADE`
   - `created_at` `TEXT NOT NULL`
   - `PRIMARY KEY (project_id, account_id)`
   - Index: `(account_id)`

---

## 5. Zero-Knowledge Security & Encryption Architecture

Stackly uses **client-side zero-knowledge encryption** via the browser's native WebCrypto API (`crypto.subtle`). Even if the VPS, database, and backups are fully compromised, attackers only see encrypted blobs and cannot recover saved passwords without a user's master passphrase.

*(Trade-off: Because the server never possesses the master passphrase or Vault Key, a forgotten master passphrase cannot be reset or recovered. The signup form displays a clear warning.)*

### Key Hierarchy (`src/lib/crypto/vault.ts`)

```text
Master Passphrase (typed by user, NEVER sent to server)
  │
  ▼ PBKDF2-SHA256 (600,000 iterations, random 16-byte per-user kdf_salt)
Master Key (256-bit)
  ├── HKDF-SHA256(info="stackly-auth-v1") ──▶ authSecret (base64, sent to server -> hashed with scrypt)
  └── HKDF-SHA256(info="stackly-kek-v1")  ──▶ KEK (AES-256-GCM, stays in browser memory only)
                                                 │
                                                 ▼ wraps / unwraps
                                              Vault Key / DEK (random 256-bit AES-256-GCM CryptoKey)
                                                 │  (non-extractable in JS memory after unwrap)
                                                 ▼ encrypts / decrypts each account password
                                              password_ciphertext + 12-byte random password_iv
```

### Lifecycle Flows

1. **Signup (one-time):**
   - Browser generates random 16-byte `kdfSalt` and derives `masterKey` → `{ authSecret, kek }`.
   - Browser generates a random 256-bit **Vault Key (DEK)**, wraps it with `kek` (`AES-256-GCM` + random 12-byte `vaultKeyIv`) → `encryptedVaultKey`.
   - Browser sends `{ name, email, authSecret, kdfSalt, kdfIterations, encryptedVaultKey, vaultKeyIv }` to `POST /api/auth/signup`.
   - Server hashes `authSecret` with `scrypt`, creates the user & session cookie, and browser keeps the unwrapped DEK in memory (`use-vault.ts`).
2. **Login (seamless single-passphrase unlock):**
   - Browser calls `POST /api/auth/prelogin` with `{ email }` to retrieve `{ kdfSalt, kdfIterations }`. For unknown emails, the server returns a deterministic pseudo-salt (`HMAC-SHA256(PRELOGIN_SALT_SECRET, email)`) to prevent email enumeration.
   - Browser derives `{ authSecret, kek }` locally and posts `{ email, authSecret }` to `POST /api/auth/login`.
   - Server verifies `authSecret` against `password_hash`, sets the HTTP-only session cookie, and returns `{ user, vault: { kdfSalt, kdfIterations, encryptedVaultKey, vaultKeyIv } }`.
   - Browser immediately unwraps `encryptedVaultKey` with `kek` into a **non-extractable `CryptoKey`** held only in React memory.
3. **Page Refresh / Idle Lock:**
   - The session cookie keeps the user signed in so Projects and Account metadata load immediately, but the in-memory DEK is cleared on tab close, refresh, manual **Lock**, or idle timeout (default 15 minutes).
   - `VaultUnlockOverlay` prompts for the master passphrase to re-derive `kek` and unwrap `encryptedVaultKey` locally (no server call required).
4. **Saving a Dev Resource Account:**
   - Browser generates a fresh 12-byte `passwordIv`, encrypts the resource password with the in-memory DEK (`AES-256-GCM`, with AAD = `${userId}`), and sends only `{ passwordCiphertext, passwordIv, cryptoVersion: 1 }` to `POST /api/accounts` or `PATCH /api/accounts/:id`.
5. **Click-to-Decrypt Flow:**
   - List and detail endpoints (`GET /api/accounts`, `GET /api/accounts/:id`) **never** include `password_ciphertext` or `password_iv`; they return `hasPassword: true`.
   - Clicking **Reveal** or **Copy Password** calls `POST /api/accounts/:id/secret` (`Cache-Control: no-store`, rate-limited, ownership-checked) to fetch `{ passwordCiphertext, passwordIv, cryptoVersion }`.
   - Browser decrypts locally with the in-memory DEK. If the vault is currently locked, the UI prompts `VaultUnlockOverlay` first, then completes the reveal/copy.
   - Plaintext lives **only in ephemeral component state**, auto-masks after **30 seconds** (countdown badge), and clears immediately on account switch, inspector close, or **Hide**.
6. **Changing Master Passphrase (`PATCH /api/auth/vault-key`):**
   - Browser derives new `{ newAuthSecret, newKek }`, re-wraps the existing DEK with `newKek`, and sends `{ currentAuthSecret, newAuthSecret, newKdfSalt, newKdfIterations, newEncryptedVaultKey, newVaultKeyIv }` — no account records need re-encryption.
7. **24-Character Recovery Code & Emergency Kit PDF (1Password-style Zero-Knowledge Recovery):**
   - **Code format:** 24 random characters from an unambiguous 32-character alphabet (`23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, excluding `0/O/1/I/L`), formatted as 6 groups of 4 (`XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`) = **120 bits of entropy**.
   - **Key derivation:** `PBKDF2-SHA256(normalizedCode, recoverySalt, 600_000)` → `HKDF-SHA256` splits into:
     - `recoveryAuthSecret` (`info="stackly-recovery-auth-v1"`) → sent to server and stored as `scrypt` hash (`recovery_auth_hash`).
     - `recoveryKek` (`info="stackly-recovery-kek-v1"`) → stays in browser memory only; wraps a **second copy of the same 256-bit Vault Key (DEK)** (`recovery_encrypted_vault_key`, `recovery_vault_key_iv`).
   - **Signup & Rotation:** Generated automatically at signup (or generated/rotated later in **Emergency Kit** settings via `POST /api/auth/recovery/setup`). Shown once in the browser with **Copy** and **Download Emergency Kit PDF** (built 100% client-side in `src/lib/crypto/emergency-kit-pdf.ts` — includes account email, server origin, creation date, the 24-char Recovery Code, a blank line to hand-write the master passphrase, and recovery instructions).
   - **Recovery Flow (`/recover`):**
     1. `POST /api/auth/recovery/prelogin` `{ email }` → returns `{ recoverySalt, kdfIterations }` (anti-enumeration HMAC pseudo-salt if unknown/unconfigured).
     2. Browser derives `{ recoveryAuthSecret, recoveryKek }` locally and calls `POST /api/auth/recovery/verify` `{ email, recoveryAuthSecret }`.
     3. Server verifies `recoveryAuthSecret` via `scrypt` + `timingSafeEqual` and returns `{ recoveryEncryptedVaultKey, recoveryVaultKeyIv }` only on valid proof.
     4. Browser unwraps the existing DEK with `recoveryKek`, derives `{ newAuthSecret, newKek }` from the user's new master passphrase, re-wraps the DEK under `newKek`, and calls `POST /api/auth/recovery/complete`.
     5. Server atomically replaces the passphrase vault columns, **invalidates all existing sessions**, issues a fresh session cookie, and keeps all existing encrypted accounts decryptable.

### Auth, Request & VPS Hardening
- **Server Auth Verification:** `authSecret` is hashed on the server with `crypto.scrypt` (`N=16384, r=8, p=1`, 64-byte key, 16-byte random salt) and verified via `crypto.timingSafeEqual`.
- **Sessions:** 32-byte random opaque token in an `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookie (`stackly_session`); only its SHA-256 hash is persisted in `sessions`. Default TTL: 7 days.
- **Defense in Depth:** `src/proxy.ts` + per-handler `guardRoute(request)` enforce session auth, `Origin`/`Host` CSRF checks on mutations, and rate limiting on `/api/auth/*` and `/api/accounts/:id/secret`.
- **URL Safety:** `serviceUrl` is validated via Zod to allow only `http:` or `https:` schemes and rendered with `target="_blank" rel="noopener noreferrer"`.
- **VPS / Azure VM Deployment Controls:**
  - Always serve behind **HTTPS** (e.g., Caddy or Nginx + Let's Encrypt, or Azure Front Door) — WebCrypto `crypto.subtle` also requires a secure context (`https://` or `localhost`).
  - Bind Next.js to `127.0.0.1` behind the reverse proxy; set `ALLOW_SIGNUP=false` (or configure `INVITE_CODE`) after creating your account(s).

---

## 6. Storage Facade (`STORAGE_PROVIDER=sqlite|postgres`)

```text
Route Handler -> Domain Service -> getStorage() -> StorageAdapter
                                                     ├── SqliteStorageAdapter (default)
                                                     └── PostgresStorageAdapter
```

- **`StorageAdapter` (`src/lib/storage/types.ts`):** Exposes async methods for `users`, `sessions`, `projects`, and `accounts` (including transactional create/update with `projectIds` sync, search/filter queries, and ownership-checked lookups).
- **SQLite Adapter (default):**
  - Uses `better-sqlite3` with `PRAGMA journal_mode = WAL;` and `PRAGMA foreign_keys = ON;`.
  - Database file path from `SQLITE_PATH` (default `./data/stackly.db`; supports `:memory:` for fast automated tests).
  - Runs idempotent `CREATE TABLE IF NOT EXISTS` migrations automatically on initialization.
- **PostgreSQL Adapter:**
  - Activated when `STORAGE_PROVIDER=postgres` and `DATABASE_URL` is configured.
  - Uses `pg.Pool` with parameterized queries (`$1, $2, ...`) and equivalent idempotent migrations on initialization.

---

## 7. API Contract

All responses use JSON. Errors follow one shape:
```json
{ "error": { "code": "UNAUTHORIZED", "message": "Authentication required" } }
```

### Auth & Vault
| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/prelogin` | Return `{ kdfSalt, kdfIterations }` for `{ email }` (anti-enumeration pseudo-salt if unknown) |
| `POST` | `/api/auth/signup` | Create user (`name`, `email`, `authSecret`, `kdfSalt`, `kdfIterations`, `encryptedVaultKey`, `vaultKeyIv`, optional `inviteCode`), set session cookie |
| `POST` | `/api/auth/login` | Verify `authSecret`, set session cookie, return `{ user, vault }` (rate-limited) |
| `POST` | `/api/auth/logout` | Delete server session, clear cookie |
| `GET` | `/api/auth/me` | Return `{ user, vault }` or `401` |
| `PATCH` | `/api/auth/vault-key` | Rotate master passphrase by verifying `currentAuthSecret` and storing re-wrapped DEK |
| `POST` | `/api/auth/recovery/setup` | Authenticated: verify `currentAuthSecret` and store/rotate recovery-wrapped DEK |
| `POST` | `/api/auth/recovery/prelogin` | Public: return `{ recoverySalt, kdfIterations }` for `{ email }` (anti-enumeration pseudo-salt if unknown) |
| `POST` | `/api/auth/recovery/verify` | Public: verify `recoveryAuthSecret` and return `{ recoveryEncryptedVaultKey, recoveryVaultKeyIv }` |
| `POST` | `/api/auth/recovery/complete` | Public: verify `recoveryAuthSecret`, replace passphrase-wrapped DEK, revoke all old sessions, and sign in |

### Projects
| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/projects` | List user's projects with `accountCount` |
| `POST` | `/api/projects` | Create project (`name`, `description?`, `color?`) |
| `GET` | `/api/projects/:id` | Get project + linked account IDs |
| `PATCH` | `/api/projects/:id` | Update project metadata |
| `DELETE` | `/api/projects/:id` | Delete project (unlinks accounts; does **not** delete accounts) |
| `PUT` | `/api/projects/:id/accounts` | Replace linked account IDs for a project (`{ accountIds: string[] }`) |

### Resource Accounts
| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/accounts` | List user's accounts; supports `?projectId=`, `?unassigned=true`, `?q=`, `?env=`, `?tag=`. Returns accounts with linked `projects: [{ id, name, color }]` and `hasPassword: true` (never returns ciphertext). |
| `POST` | `/api/accounts` | Create account (`name`, `email`, `passwordCiphertext`, `passwordIv`, `cryptoVersion`, `description?`, `serviceUrl?`, `environment?`, `tags?`, `projectIds?`). Server stores ciphertext verbatim. |
| `GET` | `/api/accounts/:id` | Get single account metadata + linked projects |
| `PATCH` | `/api/accounts/:id` | Update fields; if `passwordCiphertext` + `passwordIv` are provided, replaces encrypted secret; if omitted, preserves existing ciphertext. Supports updating `projectIds`. |
| `DELETE` | `/api/accounts/:id` | Permanently delete account and its `project_accounts` links |
| `POST` | `/api/accounts/:id/secret` | Return `{ passwordCiphertext, passwordIv, cryptoVersion }` for client-side decryption (`Cache-Control: no-store`, rate-limited) |

---

## 8. Environment Variables

```bash
# Storage provider: "sqlite" (default) or "postgres"
STORAGE_PROVIDER=sqlite
SQLITE_PATH=./data/stackly.db
# DATABASE_URL=postgresql://user:pass@localhost:5432/stackly

# Security & VPS deployment controls
# Secret used for deterministic fake prelogin salts (prevents email enumeration)
PRELOGIN_SALT_SECRET=
# Number of trusted reverse proxies in front of Stackly (0 = direct / ignore X-Forwarded-For)
TRUSTED_PROXY_HOPS=0
ALLOW_SIGNUP=true
# Optional: require an invite code during signup on public VPS
# INVITE_CODE=
SESSION_TTL_DAYS=7
```

---

## 9. Testing & Verification Plan

1. **Zero-Knowledge Crypto Unit Tests (`tests/unit/vault-crypto.test.ts`):**
   - PBKDF2 + HKDF derivation produces distinct `authSecret` and `kek`; DEK wrap/unwrap roundtrip; wrong passphrase fails unwrap; AES-256-GCM encrypt/decrypt roundtrip with unique IV; tampered ciphertext/IV or wrong AAD (`userId`) throws; passphrase rotation re-wraps DEK without re-encrypting existing account ciphertexts.
2. **Auth & Validation Tests (`tests/unit/auth.test.ts`, `tests/unit/schemas.test.ts`):**
   - `scrypt` hash/verify roundtrip, deterministic anti-enumeration prelogin salt, rejection of `javascript:` URLs, tag normalization.
3. **Storage Facade Integration Tests (`tests/integration/storage.test.ts`):**
   - Runs against SQLite `:memory:`: user isolation, project CRUD, account CRUD, many-to-many linking & unlinking, deleting a project preserves accounts, `unassigned` filter, search & env/tag filtering.
4. **API Route Tests (`tests/integration/api.test.ts`):**
   - Prelogin/signup/login/me/logout flow, `ALLOW_SIGNUP=false` & `INVITE_CODE` enforcement, cross-user access returns `404`/`401`, `GET /api/accounts` never returns ciphertext, `POST /api/accounts/:id/secret` returns ciphertext with `Cache-Control: no-store`.
5. **UI & Theme Verification:**
   - Verify dark & light modes, desktop resizable 3-pane workbench, mobile responsive layout, keyboard search focus, vault lock/unlock after refresh, click-to-decrypt + 30s auto-mask countdown, and `npm run build` / typecheck / lint passing cleanly.

---

## 10. Implementation Sequence

1. **Scaffold Next.js 16 + Tailwind v4 + TypeScript + Vitest** and configure Geist fonts, `theme.css` tokens, `ThemeProvider`, and Radix/shadcn UI primitives.
2. **Implement Core Crypto & Server Primitives:** `vault.ts` (WebCrypto PBKDF2 + HKDF + DEK wrap/unwrap + AES-256-GCM), `password.ts` & `session.ts`, Zod schemas, `StorageAdapter` + `SqliteStorageAdapter` + `PostgresStorageAdapter`.
3. **Implement Auth & Domain API Routes:** `proxy.ts`, `guardRoute`, `/api/auth/*` (including `prelogin` and `vault-key`), `/api/projects/*`, `/api/accounts/*`, and `/api/accounts/:id/secret`.
4. **Build Auth Pages, Vault Lock UI & Workbench:** `/login`, `/signup`, `VaultUnlockOverlay`, 3-pane `Workbench`, `ProjectSidebar`, `AccountToolbar`, `AccountList`, `AccountInspector`, `PasswordRevealField` (click-to-decrypt locally + copy + 30s auto-mask), create/edit dialogs, and mobile layout.
5. **Verify End-to-End:** Run unit/integration tests, typecheck, production build, and smoke-test live server flows (signup, create projects/accounts, confirm DB stores only ciphertext, refresh + unlock vault, click-to-decrypt, dark/light toggle).

---

## 11. KeyVault Feature Design (Zero-Knowledge Azure Key Vault–Style Secrets)

### 11.1 Confirmed Requirements & Scope

| Area | Decision |
| --- | --- |
| **Encryption model** | **Zero-knowledge client-side AES-256-GCM** (per-secret `secretKey` wrapped by user DEK for the web portal, and wrapped by each linked project's `projectKey` for the runtime API; **no server master key** stored in DB or `.env`) |
| **Runtime API auth** | **Project-scoped Zero-Knowledge Bearer tokens** (`Authorization: Bearer stk_kv_<tokenSecret>.<projectKey>`), where only `SHA-256(tokenSecret)` is stored in DB and `<projectKey>` is used in RAM only to decrypt in-flight |
| **Project & Account linking** | **Many-to-many with Projects** (`project_secrets` join table — a secret can be linked to 0, 1, or multiple projects) and **0 or 1 Resource Account** (`account_id`, nullable) |
| **Versioning** | **Full immutable version history** (`keyvault_secret_versions`) with Workbench rollback and `?version=N` lookup support |
| **Runtime API endpoints** | Both **single lookup** (`GET /<project_id>/secrets/<name>` → `{ "name": "<name>", "value": "..." }`) and **batch project fetch** (`GET /<project_id>/secrets` → `{ "secrets": [{ "name": "...", "value": "..." }] }`) |

### 11.2 Zero-Knowledge Key Hierarchy & Encryption Architecture

Stackly KeyVault maintains the **same zero-knowledge guarantee** as Resource Account passwords: neither the database nor `.env` ever holds a decryption key or plaintext secret.

```text
User Vault Key / DEK (non-extractable CryptoKey in browser memory only)
  ├── wraps/unwraps ──▶ secretKey (random 256-bit AES-256-GCM key per secret)
  │                       │
  │                       └── encrypts/decrypts all immutable versions (v1, v2, ...)
  │                           (random 12-byte IV, AAD = "<userId>:<secretId>:v<version>")
  │
  └── wraps/unwraps ──▶ projectKey (random 256-bit AES-256-GCM key per project)
                          │
                          ├── wraps secretKey for each linked secret -> project_secrets.wrapped_secret_key
                          └── embedded client-side in Project API Token:
                              Authorization: Bearer stk_kv_<tokenSecret>.<base64url(projectKey)>
```

- **Create secret without a project:** Browser generates a random 256-bit `secretKey`, encrypts `v1` locally, wraps `secretKey` with the user's DEK, and sends only ciphertext to the server. You can reveal, edit, or rotate versions anytime in the web portal.
- **Link secret to Project A (and/or Project B) later:** Browser unwraps `secretKey` and each target project's `projectKey` using the user's DEK, wraps `secretKey` with `projectKey`, and stores `{ projectId, wrappedSecretKey, wrappedSecretKeyIv }` in `project_secrets`. **No secret versions need re-encryption.**
- **Unlink secret from a project:** Server deletes the `project_secrets` row — that project's API tokens immediately lose access.
- **Web portal click-to-decrypt:** Identical to Resource Account passwords — `POST /api/keyvault/secrets/:id/secret` returns only ciphertext (`encryptedSecretKey`, `secretKeyIv`, `valueCiphertext`, `valueIv`), and the **browser** decrypts locally with the in-memory DEK.
- **Runtime API decryption (in-memory only):**
  1. Caller sends `Authorization: Bearer stk_kv_<tokenSecret>.<projectKey>` to `GET /<project_id>/secrets/<name>` (or `GET /<project_id>/secrets`).
  2. Server hashes `<tokenSecret>` with SHA-256 and verifies it against `keyvault_tokens` for `project_id` (not expired, not revoked).
  3. Server imports `<projectKey>` from the header in RAM, unwraps `project_secrets.wrapped_secret_key` → `secretKey`, decrypts `value_ciphertext` (verifying AAD = `<userId>:<secretId>:v<version>`), returns JSON with `Cache-Control: no-store`, and immediately discards `<projectKey>` and `secretKey`.
  4. Revoking a token deletes its `token_hash` row so future calls are rejected at step 2 with `401 Unauthorized`.

### 11.3 Data Model & Schema Additions

1. **`projects` (column additions)**
   - `encrypted_project_key` `TEXT` (nullable until initialized; base64 AES-256-GCM wrapped 256-bit `projectKey` wrapped by user's DEK)
   - `project_key_iv` `TEXT` (nullable base64 12-byte IV)

2. **`keyvault_secrets`** (secret metadata, DEK-wrapped `secretKey`, and pointer to active version)
   - `id` `TEXT PRIMARY KEY` (UUID v4)
   - `user_id` `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
   - `account_id` `TEXT REFERENCES resource_accounts(id) ON DELETE SET NULL` (optional 0-or-1 link to a Resource Account; deleting the account preserves the secret)
   - `name` `TEXT NOT NULL` (URL-safe key, e.g. `RESEND_API_KEY`, validated by `^[A-Za-z0-9._-]{1,128}$`)
   - `encrypted_secret_key` `TEXT NOT NULL` (base64 AES-256-GCM `secretKey` wrapped by user's DEK)
   - `secret_key_iv` `TEXT NOT NULL` (base64 12-byte IV)
   - `description` `TEXT NOT NULL DEFAULT ''`
   - `environment` `TEXT` (`'prod' | 'staging' | 'dev' | 'personal' | null`)
   - `tags_json` `TEXT NOT NULL DEFAULT '[]'`
   - `current_version` `INTEGER NOT NULL DEFAULT 1`
   - `expires_at` `TEXT` (nullable ISO-8601 UTC; expired secrets return `{ "name": "<name>", "value": "" }` on single lookup and are omitted from batch fetch)
   - `created_at` `TEXT NOT NULL`
   - `updated_at` `TEXT NOT NULL`
   - Indexes: `(user_id, updated_at DESC)`, `(user_id, account_id)`

3. **`keyvault_secret_versions`** (immutable client-encrypted version history)
   - `id` `TEXT PRIMARY KEY` (UUID v4)
   - `secret_id` `TEXT NOT NULL REFERENCES keyvault_secrets(id) ON DELETE CASCADE`
   - `version` `INTEGER NOT NULL` (`1, 2, 3, ...`)
   - `value_ciphertext` `TEXT NOT NULL` (base64 AES-256-GCM ciphertext + 16-byte auth tag, encrypted in browser with `secretKey`)
   - `value_iv` `TEXT NOT NULL` (base64 12-byte random IV)
   - `created_at` `TEXT NOT NULL`
   - `UNIQUE (secret_id, version)`

4. **`project_secrets`** (many-to-many join table + per-project wrapped `secretKey`)
   - `project_id` `TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE`
   - `secret_id` `TEXT NOT NULL REFERENCES keyvault_secrets(id) ON DELETE CASCADE`
   - `secret_name` `TEXT NOT NULL` (kept in sync transactionally when `keyvault_secrets.name` changes)
   - `wrapped_secret_key` `TEXT NOT NULL` (base64 AES-256-GCM `secretKey` wrapped by project's `projectKey`)
   - `wrapped_secret_key_iv` `TEXT NOT NULL` (base64 12-byte IV)
   - `created_at` `TEXT NOT NULL`
   - `PRIMARY KEY (project_id, secret_id)`
   - `UNIQUE (project_id, secret_name)` — guarantees unambiguous lookup for `GET /<project_id>/secrets/<name>` while allowing different projects to each have their own secret with the same name (e.g., `DATABASE_URL`)
   - Index: `CREATE INDEX idx_project_secrets_secret ON project_secrets(secret_id)`

5. **`keyvault_tokens`** (project-scoped runtime API token hashes — never stores `projectKey`)
   - `id` `TEXT PRIMARY KEY` (UUID v4)
   - `user_id` `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
   - `project_id` `TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE`
   - `name` `TEXT NOT NULL` (human label, e.g. `"GitHub Actions CI"`, `"Production API"`)
   - `token_prefix` `TEXT NOT NULL` (first 12 chars for UI identification, e.g. `stk_kv_9f2a1c`)
   - `token_hash` `TEXT NOT NULL UNIQUE` (SHA-256 hex of `<tokenSecret>` only)
   - `expires_at` `TEXT` (nullable ISO-8601 UTC)
   - `last_used_at` `TEXT` (nullable ISO-8601 UTC)
   - `created_at` `TEXT NOT NULL`
   - Index: `CREATE INDEX idx_kv_tokens_project ON keyvault_tokens(user_id, project_id)`

### 11.4 API Contract

#### Runtime Secret Lookup API (External Callers)
| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `GET` | `/<project_id>/secrets/<name>` | `Authorization: Bearer stk_kv_<tokenSecret>.<projectKey>` | Validates `SHA-256(tokenSecret)` belongs to `project_id` and is not expired. Supports optional `?version=N` (defaults to `current_version`). If the linked secret exists, is not expired, and the requested version exists, unwraps `secretKey` in RAM with `<projectKey>`, decrypts `value_ciphertext`, and returns `200 { "name": "<name>", "value": "<plaintext>" }`. Otherwise returns `200 { "name": "<name>", "value": "" }`. Returns `401` on missing/invalid/expired/wrong-project token or invalid `<projectKey>`. |
| `GET` | `/<project_id>/secrets` | `Authorization: Bearer stk_kv_<tokenSecret>.<projectKey>` | Batch endpoint: unwraps and decrypts in RAM all non-expired active secrets linked to `project_id` and returns `200 { "secrets": [{ "name": "<NAME>", "value": "<plaintext>" }] }`. Returns `401` on invalid/missing token. |

- **Route locations:**
  - `src/app/[projectId]/secrets/[name]/route.ts`
  - `src/app/[projectId]/secrets/route.ts`
- **Proxy handling:** `src/proxy.ts` whitelists `/^\/[^/]+\/secrets(?:\/[^/]+)?$/` as bearer-authenticated API routes rather than redirecting to `/login`.
- **Response headers:** `Cache-Control: no-store`, `Pragma: no-cache`, `Content-Type: application/json`.

#### Workbench Management API (Authenticated Session Cookie — Ciphertext Only)
| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/keyvault/secrets` | List user's secrets (metadata + linked `projects` + optional `account` summary; never returns plaintext or ciphertext). Supports `?projectId=`, `?accountId=`, `?unassigned=true`, `?q=`, `?env=`, `?tag=`. |
| `POST` | `/api/keyvault/secrets` | Create secret with browser-encrypted `v1` (`id`, `name`, `encryptedSecretKey`, `secretKeyIv`, `valueCiphertext`, `valueIv`, `projectLinks?: [{ projectId, wrappedSecretKey, wrappedSecretKeyIv }]`, `accountId?`, `description?`, `environment?`, `tags?`, `expiresAt?`). Returns `409` if `name` collides in any linked project. |
| `GET` | `/api/keyvault/secrets/:id` | Get single secret metadata, linked projects, optional linked account, `encryptedSecretKey`/`secretKeyIv`, and version history list (`[{ version, createdAt }]` without values). |
| `PATCH` | `/api/keyvault/secrets/:id` | Update metadata, `accountId`, `projectLinks` (adding/removing wrapped `secretKey` entries), or append a new browser-encrypted version (`valueCiphertext`, `valueIv` → `current_version` increments to `max + 1`). Validates `(project_id, secret_name)` uniqueness transactionally. |
| `POST` | `/api/keyvault/secrets/:id/secret` | Return `{ encryptedSecretKey, secretKeyIv, version, valueCiphertext, valueIv }` for **client-side decryption** in the browser (accepts optional `{ version?: number }`, `Cache-Control: no-store`, rate-limited, ownership-checked). |
| `POST` | `/api/keyvault/secrets/:id/rollback` | Browser decrypts historical version locally, re-encrypts as `v(max + 1)` (preserving linear audit history with fresh IV & AAD), and submits `{ valueCiphertext, valueIv }` to advance `current_version`. |
| `DELETE` | `/api/keyvault/secrets/:id` | Permanently delete secret, its versions, and its `project_secrets` links. |
| `PUT` | `/api/projects/:id/key` | Store DEK-wrapped `encryptedProjectKey` + `projectKeyIv` when initializing a project's KeyVault key. |
| `GET` | `/api/projects/:id/tokens` | List API tokens for a project (metadata + `tokenPrefix` + `lastUsedAt`; never returns raw token). |
| `POST` | `/api/projects/:id/tokens` | Store a newly minted token's `{ name, tokenPrefix, tokenHash, expiresAt? }` (browser generates `<tokenSecret>`, combines it with unwrapped `<projectKey>` into `stk_kv_<tokenSecret>.<projectKey>` shown once, and sends only `tokenHash` to the server). |
| `DELETE` | `/api/projects/:id/tokens/:tokenId` | Revoke an API token immediately. |

### 11.5 Workbench UI Integration

- **Sidebar Navigation:** Adds a **KEYVAULT** section under **VIEWS** (`All Secrets`, `Unassigned Secrets`) alongside `All Accounts` and `Unassigned`.
- **Project View Tabs:** Selecting a Project in the sidebar shows a compact segmented switcher in the main header:
  - **Accounts** (existing dev resource accounts linked to the project)
  - **KeyVault** (secrets linked to the project + `+ New Secret` button)
  - **API Tokens** (mint/revoke `stk_kv_...` tokens for `GET /<project_id>/secrets` and `GET /<project_id>/secrets/<name>`)
- **Account Inspector Cross-Link:** Viewing a Resource Account shows a compact list of linked KeyVault secrets (with click-to-jump or `+ Add Secret` pre-linked to that account).
- **Secret Inspector Pane:**
  - Displays `name` (Geist Mono), active `version` badge (`v3`), linked **Projects** pills (multi-select toggle; prompts `VaultUnlockOverlay` if vault is locked), optional linked **Resource Account** selector (0 or 1), `environment`, `tags`, and optional `expiresAt`.
  - Masked secret value with **Reveal / Hide / Copy** decrypted **locally in the browser** + 30-second auto-mask countdown (matching `PasswordRevealField`).
  - **Version History Panel:** Lists all immutable versions (`v3 (current)`, `v2`, `v1`) with timestamps, per-version local **Reveal**, and one-click **Rollback to this version**.
  - **API Endpoint Card** (shown when linked to ≥1 Project): project selector showing `GET https://<origin>/<project_id>/secrets/<NAME>` (and batch URL) with one-click **Copy URL** and **Copy `curl`** snippet.

### 11.6 Directory & Module Additions

```text
src/
├── app/
│   ├── [projectId]/secrets/
│   │   ├── route.ts                          # Runtime API: GET -> { secrets: [{ name, value }] }
│   │   └── [name]/route.ts                   # Runtime API: GET -> { name, value } (?version=N)
│   └── api/
│       ├── keyvault/secrets/
│       │   ├── route.ts                      # GET list, POST create (ciphertext only)
│       │   └── [id]/
│       │       ├── route.ts                  # GET, PATCH, DELETE
│       │       ├── secret/route.ts           # POST encrypted payload for browser decrypt
│       │       └── rollback/route.ts         # POST append rolled-back encrypted version
│       └── projects/[id]/
│           ├── key/route.ts                  # PUT store DEK-wrapped projectKey
│           └── tokens/
│               ├── route.ts                  # GET list, POST store tokenHash
│               └── [tokenId]/route.ts        # DELETE revoke
├── lib/
│   └── crypto/
│       ├── keyvault-client.ts                # WebCrypto secretKey/projectKey wrap/unwrap + secret AES-GCM
│       └── keyvault-server.ts                # Node crypto in-memory unwrap/decrypt using Bearer projectKey + token parsing
└── components/keyvault/
    ├── SecretList.tsx
    ├── SecretInspector.tsx
    ├── SecretDialog.tsx
    ├── SecretVersionHistory.tsx
    └── ProjectTokensPanel.tsx
```

### 11.7 Testing & Verification Plan for KeyVault

1. **Zero-Knowledge Crypto Unit Tests (`tests/unit/keyvault-crypto.test.ts`):**
   - Client-side `secretKey` / `projectKey` wrap/unwrap with non-extractable user DEK; browser encrypt ↔ Node server in-memory decrypt interop using Bearer `<projectKey>`; tampered ciphertext/IV/AAD rejection; wrong `<projectKey>` rejection; token format parsing & SHA-256 verification.
2. **Storage Integration Tests (`tests/integration/storage.test.ts`):**
   - Secret created unassigned (no project), then linked to 2 projects later without touching `keyvault_secret_versions`; optional 0-or-1 `account_id` (`ON DELETE SET NULL`); `(project_id, secret_name)` uniqueness enforcement; deleting a linked project removes only `project_secrets`; immutable version history & rollback; token creation, hash lookup, `last_used_at` update, and cascade delete on project deletion.
3. **Runtime API & E2E Tests (`tests/e2e/ui-e2e.mjs`):**
   - Create an unassigned secret, verify browser click-to-decrypt works with zero plaintext stored in DB, then link it to 2 projects and 1 resource account, rotate (`v1` → `v2`), mint a project API token, and verify:
     - `GET /<project_id>/secrets/<NAME>` returns `200 { "name": "<NAME>", "value": "<v2>" }` with `Cache-Control: no-store`.
     - `GET /<project_id>/secrets/<NAME>?version=1` returns `200 { "name": "<NAME>", "value": "<v1>" }`.
     - `GET /<project_id>/secrets` returns `200 { "secrets": [{ "name": "<NAME>", "value": "<v2>" }] }`.
     - `GET /<project_id>/secrets/NON_EXISTENT` returns `200 { "name": "NON_EXISTENT", "value": "" }`.
     - Rollback to `v1` creates `v3` and updates the default runtime response back to `<v1>`.
     - Missing token, wrong-project token, tampered `<projectKey>`, and revoked token all return `401`.

