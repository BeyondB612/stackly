# Stackly — UI & Browser E2E Test Plan

This document defines realistic fake test data (projects and dev resource accounts) and step-by-step browser test cases to verify Stackly end-to-end in a real browser.

---

## 1. Test Environment

- **App URL:** `http://127.0.0.1:3457` (production build via `next start`)
- **Database:** Isolated SQLite file `./data/ui-e2e-test.db` (reset before each run)
- **Browser:** Chromium (headless/headed via Playwright / browser automation)

---

## 2. Fake Test Data

### Test User
| Field | Value |
| --- | --- |
| Email | `alex@stackly.test` |
| Master Passphrase | `amber-rocket-cloud-94` |

### Fake Projects
| # | Name | Color | Description |
| --- | --- | --- | --- |
| P1 | `SaaS Billing` | `blue` | Production billing API, webhooks, and transactional email |
| P2 | `Marketing Site` | `emerald` | Public landing pages, docs, and CDN |
| P3 | `Internal Tools` | `amber` | Staging utilities and internal dashboards |

### Fake Dev Resource Accounts
| # | Name | Email / Login | Password (plaintext before encryption) | Service Link | Env | Tags | Linked Projects |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | `Cloudflare Primary` | `ops@acme-dev.test` | `CF_Pr0d_#9921!xZ` | `https://dash.cloudflare.com` | `prod` | `dns, cdn` | `SaaS Billing`, `Marketing Site` |
| A2 | `Resend Production` | `mailer@acme-dev.test` | `Re_S3nd_Live$7741` | `https://resend.com/overview` | `prod` | `email, transactional` | `SaaS Billing` |
| A3 | `Stripe Billing` | `finance@acme-dev.test` | `St_Live_9012_!Vault` | `https://dashboard.stripe.com` | `prod` | `billing, payments` | `SaaS Billing` |
| A4 | `Neon Postgres Dev` | `dev-db@acme-dev.test` | `Neon_Dev_Pass#4401` | `https://console.neon.tech` | `dev` | `database, postgres` | `Internal Tools` |
| A5 | `Vercel Sandbox` | `sandbox@acme-dev.test` | `Vrc_SbX_8820@test` | `https://vercel.com/dashboard` | `personal` | `hosting` | *(Unassigned)* |

---

## 3. UI Test Scenarios & Cases

### TC-01: Unauthenticated Redirect, Zero-Knowledge Signup & Emergency Kit PDF
- **Steps:**
  1. Navigate to `/`.
  2. Verify browser redirects to `/login`.
  3. Click **Create a vault** to go to `/signup`.
  4. Fill `Email` and `Master Passphrase` (`amber-rocket-cloud-94`).
  5. Click **Create Zero-Knowledge Vault**.
  6. Verify the **Save Your Emergency Kit** step displays a 24-character Recovery Code (`XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`).
  7. Click **Download Emergency Kit PDF** and verify a `.pdf` download is triggered locally.
  8. Check the confirmation checkbox and click **Continue to Workbench**.
- **Expected:**
  - Redirects to `/` Workbench.
  - Header shows `Unlocked` badge and `alex@stackly.test`.

### TC-02: Create Projects
- **Steps:**
  1. Create projects `SaaS Billing` (`blue`), `Marketing Site` (`emerald`), and `Internal Tools` (`amber`) using the sidebar `+` button.
- **Expected:**
  - All 3 projects appear in the sidebar with `0` account counts.

### TC-03: Create Dev Resource Accounts (Client-Side Encryption)
- **Steps:**
  1. Click **New Account** and create A1 (`Cloudflare Primary`, linked to `SaaS Billing` & `Marketing Site`), A2 (`Resend Production`, linked to `SaaS Billing`), A3 (`Stripe Billing`, linked to `SaaS Billing`), A4 (`Neon Postgres Dev`, linked to `Internal Tools`), and A5 (`Vercel Sandbox`, unassigned).
- **Expected:**
  - Sidebar shows `All Accounts: 5`, `Unassigned: 1`, `SaaS Billing: 3`, `Marketing Site: 1`, `Internal Tools: 1`.
  - No plaintext password is visible in the account list.

### TC-04: Project View & Unassigned View
- **Steps:**
  1. Click `SaaS Billing` in sidebar → verify exactly 3 accounts (`Cloudflare Primary`, `Resend Production`, `Stripe Billing`).
  2. Click `Marketing Site` → verify `Cloudflare Primary` appears (confirming many-to-many sharing).
  3. Click `Unassigned` → verify only `Vercel Sandbox` appears.
  4. Click `All Accounts` → verify all 5 accounts appear.

### TC-05: Search, Environment Filter, and Tag Filter
- **Steps:**
  1. In `All Accounts`, type `resend` in the search input → verify only `Resend Production` is listed; clear search.
  2. Click `prod` environment pill → verify 3 accounts (`Cloudflare Primary`, `Resend Production`, `Stripe Billing`); click `all`.
  3. Select `#dns` in the tag dropdown → verify only `Cloudflare Primary` is listed; reset to `All tags`.

### TC-06: Click-to-Decrypt, Hide, and Account-Switch Masking
- **Steps:**
  1. Select `Cloudflare Primary` in the list.
  2. Verify Inspector shows masked password `••••••••••••••••`.
  3. Click **Reveal** → verify plaintext `CF_Pr0d_#9921!xZ` appears along with `Auto-hides in ...s`.
  4. Switch selection to `Resend Production` → verify password is masked again (`••••••••••••••••`).
  5. Click **Reveal** on `Resend Production` → verify `Re_S3nd_Live$7741`, then click **Hide** → verify masked again.

### TC-07: Many-to-Many Project Linking via Inspector & Link Resources Modal
- **Steps:**
  1. In `Vercel Sandbox` inspector, click `Internal Tools` project chip → verify `Unassigned` count drops from `1` to `0` and `Internal Tools` rises from `1` to `2`.
  2. Open `Marketing Site` project view → click **Link Resources** → check `Resend Production` → click **Save Links** → verify `Marketing Site` now shows 2 accounts.

### TC-08: Page Reload → Vault Locked → Local Unlock & Decrypt
- **Steps:**
  1. Reload the page (`page.reload()`).
  2. Verify user stays signed in, accounts load, and header badge shows `Unlock Vault` (in-memory DEK cleared on reload).
  3. Select `Stripe Billing` and click **Reveal** → verify `Unlock Vault` modal opens.
  4. Enter wrong passphrase `wrong-passphrase-123` → submit → verify error message `Incorrect master passphrase`.
  5. Enter correct passphrase `amber-rocket-cloud-94` → submit → verify modal closes, header shows `Unlocked`, and `Stripe Billing` immediately reveals `St_Live_9012_!Vault`.

### TC-09: Edit Account (Preserving Password) & Delete Project (Preserving Accounts)
- **Steps:**
  1. Edit `Neon Postgres Dev` description without entering a new password → save → verify updated description AND clicking **Reveal** still decrypts `Neon_Dev_Pass#4401`.
  2. Open `Internal Tools` project view → click Delete project (accept confirmation) → verify `Internal Tools` is removed from sidebar while `Neon Postgres Dev` and `Vercel Sandbox` still exist under `All Accounts`.

### TC-10: Theme Toggle (Dark ↔ Light) & Sign Out
- **Steps:**
  1. Verify `<html>` has class `dark` by default.
  2. Click theme toggle → verify `<html>` switches to `light` (no `dark` class).
  3. Click theme toggle again → verify `dark` class restored.
  4. Click Sign Out → verify redirect to `/login`.

### TC-11: Forgot Passphrase → Wrong Code Rejected → 24-Char Recovery Code Reset & Decrypt
- **Steps:**
  1. On `/login`, click **Forgot master passphrase? Recover with Recovery Code** → verify navigation to `/recover`.
  2. Submit `alex@stackly.test` with an invalid 24-char Recovery Code (`2222-2222-2222-2222-2222-2222`) and a new passphrase → verify an invalid recovery code error is shown.
  3. Enter the real 24-char Recovery Code saved in `TC-01` and new master passphrase `recovered-vault-passphrase-2026!` → click **Recover Vault & Reset Passphrase**.
- **Expected:**
  - Redirects to `/` Workbench with header showing `Unlocked`.
  - Selecting `Resend Production` and clicking **Reveal** still decrypts `Re_S3nd_Live$7741` under the reset vault.

### TC-12: Rotate Recovery Code in Emergency Kit Dialog & Verify Old Code Invalidated
- **Steps:**
  1. Click **Emergency Kit & Recovery Code** in the Workbench header.
  2. Verify `Recovery Code Active` is shown, enter the current master passphrase (`recovered-vault-passphrase-2026!`), and click **Rotate Recovery Code**.
  3. Verify a **new** 24-char Recovery Code (different from `TC-01`) is displayed and clicking **Download Kit PDF** triggers a `.pdf` download.
  4. Close the dialog, click **Sign out**, and go to `/recover`.
  5. Try recovering with the **old** Recovery Code from `TC-01` → verify it is rejected.
  6. Recover with the **new** rotated Recovery Code and passphrase `final-rotated-passphrase-2026!` → verify redirect to `/`, `Unlocked` status, and `Stripe Billing` still reveals `St_Live_9012_!Vault`.

### TC-13: KeyVault — Create Unassigned Secret, Click-to-Decrypt, Link to Projects & Account
- **Steps:**
  1. Click **All Secrets** under the **KeyVault** section in the sidebar.
  2. Click **New Secret** → create `RESEND_API_KEY` with value `re_live_v1_secret_9001`, linked service account `Resend Production`, environment `prod`, and **no** projects selected (unassigned).
  3. Verify `RESEND_API_KEY` appears with badge `v1` and `Unassigned`, and sidebar shows `Unassigned Secrets` count `1`.
  4. In the Secret Inspector, verify value is masked (`••••••••••••••••`), click **Reveal** → verify `re_live_v1_secret_9001` decrypts locally in the browser, then click **Hide**.
  5. Click `SaaS Billing` and `Marketing Site` project chips in the Inspector to link `RESEND_API_KEY` to both projects (many-to-many).
- **Expected:**
  - `Unassigned Secrets` drops to `0`.
  - Inspector shows the **Runtime API Endpoint** card (`GET /<project_id>/secrets/RESEND_API_KEY`).
  - Navigating to `SaaS Billing` → **KeyVault** tab displays `RESEND_API_KEY`.

### TC-14: KeyVault — Rotate Secret (`v1`→`v2`), View Historical Version, and Rollback (`v1`→`v3`)
- **Steps:**
  1. In `RESEND_API_KEY` Inspector, click **Edit secret**, enter new value `re_live_v2_rotated_9002`, and save.
  2. Verify badge updates to `v2`, **Reveal** shows `re_live_v2_rotated_9002`, and **Version History** lists `v2 (current)` and `v1`.
  3. Click **View** on `v1` in Version History → verify historical value `re_live_v1_secret_9001` decrypts locally.
  4. Click **Rollback** on `v1` (accept confirmation) → verify `v3 (current)` is created and clicking **Reveal** shows `re_live_v1_secret_9001`.

### TC-15: KeyVault — Zero-Knowledge Project API Token, Live Runtime API Calls & Revocation
- **Steps:**
  1. Open `SaaS Billing` project → switch to **KeyVault** tab → create a second secret `STRIPE_WEBHOOK_SECRET` with value `whsec_live_778899`.
  2. Switch to the **API Tokens** tab → enter token name `e2e-runtime-token` → click **Generate Token**.
  3. Copy the one-time Bearer token (`stk_kv_<tokenSecret>.<projectKey>`) shown in the callout.
  4. Issue live HTTP requests against the server using the Bearer token:
     - `GET /<project_id>/secrets/RESEND_API_KEY` → `200 {"name":"RESEND_API_KEY","value":"re_live_v1_secret_9001"}`
     - `GET /<project_id>/secrets/RESEND_API_KEY?version=2` → `200 {"name":"RESEND_API_KEY","value":"re_live_v2_rotated_9002"}`
     - `GET /<project_id>/secrets/DOES_NOT_EXIST` → `200 {"name":"DOES_NOT_EXIST","value":""}`
     - `GET /<project_id>/secrets` → `200 {"secrets":[{"name":"RESEND_API_KEY","value":"re_live_v1_secret_9001"},{"name":"STRIPE_WEBHOOK_SECRET","value":"whsec_live_778899"}]}`
     - `GET /<project_id>/secrets/RESEND_API_KEY` without Authorization header → `401`
  5. Click **Revoke** on `e2e-runtime-token` (accept confirmation) → verify `GET /<project_id>/secrets/RESEND_API_KEY` with the revoked token immediately returns `401`.

