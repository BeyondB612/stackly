import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3457';
const CHROME_PATH =
  process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const USER = {
  name: 'Alex Rivera',
  email: 'alex@stackly.test',
  passphrase: 'amber-rocket-cloud-94',
};

const PROJECTS = [
  {
    name: 'SaaS Billing',
    color: 'Blue',
    description: 'Production billing API, webhooks, and transactional email',
  },
  {
    name: 'Marketing Site',
    color: 'Emerald',
    description: 'Public landing pages, docs, and CDN',
  },
  {
    name: 'Internal Tools',
    color: 'Amber',
    description: 'Staging utilities and internal dashboards',
  },
];

const ACCOUNTS = [
  {
    name: 'Cloudflare Primary',
    email: 'ops@acme-dev.test',
    password: 'CF_Pr0d_#9921!xZ',
    serviceUrl: 'https://dash.cloudflare.com',
    env: 'prod',
    tags: 'dns, cdn',
    description: 'Main DNS & Workers account',
    projects: ['SaaS Billing', 'Marketing Site'],
  },
  {
    name: 'Resend Production',
    email: 'mailer@acme-dev.test',
    password: 'Re_S3nd_Live$7741',
    serviceUrl: 'https://resend.com/overview',
    env: 'prod',
    tags: 'email, transactional',
    description: 'Transactional email delivery',
    projects: ['SaaS Billing'],
  },
  {
    name: 'Stripe Billing',
    email: 'finance@acme-dev.test',
    password: 'St_Live_9012_!Vault',
    serviceUrl: 'https://dashboard.stripe.com',
    env: 'prod',
    tags: 'billing, payments',
    description: 'Subscriptions and invoicing',
    projects: ['SaaS Billing'],
  },
  {
    name: 'Neon Postgres Dev',
    email: 'dev-db@acme-dev.test',
    password: 'Neon_Dev_Pass#4401',
    serviceUrl: 'https://console.neon.tech',
    env: 'dev',
    tags: 'database, postgres',
    description: 'Staging Postgres branches',
    projects: ['Internal Tools'],
  },
  {
    name: 'Vercel Sandbox',
    email: 'sandbox@acme-dev.test',
    password: 'Vrc_SbX_8820@test',
    serviceUrl: 'https://vercel.com/dashboard',
    env: 'personal',
    tags: 'hosting',
    description: 'Personal preview deployments',
    projects: [],
  },
];

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server at ${BASE} did not become ready`);
}

async function run() {
  await waitForServer();

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Expected 401 responses when negative tests submit invalid/old recovery codes
      if (text.includes('status of 401 (Unauthorized)')) return;
      consoleErrors.push(text);
    }
  });

  // Accept confirm() dialogs automatically when deleting projects/accounts
  page.on('dialog', (dialog) => dialog.accept());

  try {
    // ── TC-01: Unauthenticated Redirect & Zero-Knowledge Signup ──
    await page.goto(BASE, { waitUntil: 'networkidle' });
    assert.ok(page.url().includes('/login'), `Expected /login redirect, got ${page.url()}`);

    await page.getByRole('link', { name: 'Create a vault' }).click();
    await page.waitForURL('**/signup');

    assert.equal(await page.locator('#name').count(), 0, 'Name field should be removed');
    assert.equal(await page.locator('#confirm').count(), 0, 'Confirm passphrase field should be removed');

    await page.locator('#email').fill(USER.email);
    await page.locator('#passphrase').fill(USER.passphrase);
    await page.getByRole('button', { name: /Create Zero-Knowledge Vault/i }).click();

    // Post-signup 1Password-style Emergency Kit step
    const recoveryCodeEl = page.locator('[data-testid="signup-recovery-code"]');
    await recoveryCodeEl.waitFor({ timeout: 20_000 });
    const recoveryCode = (await recoveryCodeEl.textContent())?.trim() ?? '';
    assert.match(
      recoveryCode,
      /^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){5}$/,
      `Expected 24-char formatted recovery code, got "${recoveryCode}"`,
    );

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download Emergency Kit PDF/i }).click(),
    ]);
    assert.ok(
      download.suggestedFilename().endsWith('.pdf'),
      `Expected PDF download, got ${download.suggestedFilename()}`,
    );

    await page.locator('#confirm-saved-kit').check();
    await page.getByRole('button', { name: /Continue to Workbench/i }).click();

    await page.waitForURL(`${BASE}/`, { timeout: 20_000 });
    await page.getByText('Unlocked').waitFor({ timeout: 10_000 });
    await page.getByText(USER.email).waitFor();
    console.log('PASS TC-01: Redirect, Zero-Knowledge Signup & Emergency Kit PDF');

    // ── TC-02: Create Projects ──
    for (const proj of PROJECTS) {
      await page.getByRole('button', { name: 'New Project' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('#project-name').fill(proj.name);
      await dialog.locator('#project-desc').fill(proj.description);
      await dialog.getByRole('button', { name: proj.color, exact: true }).click();
      await dialog.getByRole('button', { name: 'Create Project' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await page.locator('aside').getByText(proj.name).waitFor();
    }
    console.log('PASS TC-02: Create Projects');

    // ── TC-03: Create Dev Resource Accounts ──
    await page.locator('aside').getByRole('button', { name: /All Accounts/ }).click();
    for (const acc of ACCOUNTS) {
      await page.getByRole('button', { name: 'New Account' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('#acc-name').fill(acc.name);
      await dialog.locator('#acc-email').fill(acc.email);
      await dialog.locator('#acc-password').fill(acc.password);
      await dialog.locator('#acc-url').fill(acc.serviceUrl);
      await dialog.getByRole('button', { name: acc.env, exact: true }).click();
      await dialog.locator('#acc-tags').fill(acc.tags);
      await dialog.locator('#acc-desc').fill(acc.description);
      for (const projName of acc.projects) {
        await dialog.getByRole('button', { name: projName, exact: true }).click();
      }
      await dialog.getByRole('button', { name: 'Encrypt & Save' }).click();
      await dialog.waitFor({ state: 'hidden' });
    }

    await page.locator('aside').getByRole('button', { name: /All Accounts\s*5/ }).waitFor();
    await page.locator('aside').getByRole('button', { name: /Unassigned\s*1/ }).waitFor();
    await page.locator('aside').getByRole('button', { name: /SaaS Billing\s*3/ }).waitFor();
    await page.locator('aside').getByRole('button', { name: /Marketing Site\s*1/ }).waitFor();
    await page.locator('aside').getByRole('button', { name: /Internal Tools\s*1/ }).waitFor();
    console.log('PASS TC-03: Create Dev Resource Accounts (Encrypted)');

    // ── TC-04: Project View & Unassigned View ──
    await page.locator('aside').getByRole('button', { name: /SaaS Billing/ }).click();
    await page.getByText('Cloudflare Primary').first().waitFor();
    await page.getByText('Resend Production').first().waitFor();
    await page.getByText('Stripe Billing').first().waitFor();
    assert.equal(await page.getByText('Vercel Sandbox').count(), 0);

    await page.locator('aside').getByRole('button', { name: /Marketing Site/ }).click();
    await page.getByText('Stripe Billing').waitFor({ state: 'hidden' });
    await page.getByText('Cloudflare Primary').first().waitFor();

    await page.locator('aside').getByRole('button', { name: /^Unassigned(\s+\d+)?$/ }).click();
    await page.getByText('Vercel Sandbox').first().waitFor();
    assert.equal(await page.getByText('Cloudflare Primary').count(), 0);

    await page.locator('aside').getByRole('button', { name: /All Accounts/ }).click();
    await page.getByText('Cloudflare Primary').first().waitFor();
    console.log('PASS TC-04: Project View & Unassigned View');

    // ── TC-05: Search, Environment Filter, and Tag Filter ──
    const searchInput = page.getByPlaceholder(/Search name, email, domain, tags/);
    await searchInput.fill('resend');
    await page.waitForTimeout(250);
    await page.getByText('Resend Production').first().waitFor();
    assert.equal(await page.getByText('Cloudflare Primary').count(), 0);
    await searchInput.fill('');
    await page.waitForTimeout(250);

    await page.getByRole('button', { name: 'prod', exact: true }).click();
    await page.waitForTimeout(250);
    await page.getByText('Stripe Billing').first().waitFor();
    assert.equal(await page.getByText('Neon Postgres Dev').count(), 0);
    await page.getByRole('button', { name: 'all', exact: true }).click();
    await page.waitForTimeout(250);

    await page.getByLabel('Filter by tag').selectOption('dns');
    await page.waitForTimeout(250);
    await page.getByText('Cloudflare Primary').first().waitFor();
    assert.equal(await page.getByText('Resend Production').count(), 0);
    await page.getByLabel('Filter by tag').selectOption('');
    await page.waitForTimeout(250);
    console.log('PASS TC-05: Search, Environment & Tag Filters');

    // ── TC-06: Click-to-Decrypt, Hide, and Account-Switch Masking ──
    await page.getByText('Cloudflare Primary').first().click();
    await page.getByText('••••••••••••••••').waitFor();
    await page.getByRole('button', { name: 'Reveal' }).click();
    await page.getByText('CF_Pr0d_#9921!xZ').waitFor();
    await page.getByText(/Auto-hides in \d+s/).waitFor();

    // Switching accounts clears revealed secret
    await page.getByText('Resend Production').first().click();
    await page.getByText('••••••••••••••••').waitFor();
    assert.equal(await page.getByText('CF_Pr0d_#9921!xZ').count(), 0);

    await page.getByRole('button', { name: 'Reveal' }).click();
    await page.getByText('Re_S3nd_Live$7741').waitFor();
    await page.getByRole('button', { name: 'Hide' }).click();
    await page.getByText('••••••••••••••••').waitFor();
    console.log('PASS TC-06: Click-to-Decrypt, Hide & Account-Switch Masking');

    // ── TC-07: Many-to-Many Project Linking via Inspector & Link Resources Modal ──
    await page.getByText('Vercel Sandbox').first().click();
    const inspector = page.locator('#stackly-inspector');
    await inspector.getByRole('button', { name: 'Internal Tools' }).click();
    await page.locator('aside').getByRole('button', { name: /Unassigned\s*0/ }).waitFor();
    await page.locator('aside').getByRole('button', { name: /Internal Tools\s*2/ }).waitFor();

    await page.locator('aside').getByRole('button', { name: /Marketing Site/ }).click();
    await page.getByRole('button', { name: /Link Resources/ }).click();
    const linkDialog = page.getByRole('dialog');
    await linkDialog.getByText('Resend Production').click();
    await linkDialog.getByRole('button', { name: /Save Links \(2\)/ }).click();
    await linkDialog.waitFor({ state: 'hidden' });
    await page.locator('aside').getByRole('button', { name: /Marketing Site\s*2/ }).waitFor();
    console.log('PASS TC-07: Many-to-Many Project Linking');

    // ── TC-08: Page Reload -> Vault Locked -> Wrong & Right Passphrase Unlock ──
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Unlock Vault' }).waitFor();
    await page.getByText('Stripe Billing').first().click();
    await page.getByRole('button', { name: 'Reveal' }).click();

    const unlockDialog = page.getByRole('dialog');
    await unlockDialog.locator('#unlock-passphrase').fill('wrong-passphrase-123');
    await unlockDialog.getByRole('button', { name: 'Unlock' }).click();
    await unlockDialog.getByText(/Incorrect master passphrase/).waitFor();

    await unlockDialog.locator('#unlock-passphrase').fill(USER.passphrase);
    await unlockDialog.getByRole('button', { name: 'Unlock' }).click();
    await unlockDialog.waitFor({ state: 'hidden', timeout: 15_000 });
    await page.getByText('Unlocked').waitFor();
    await page.getByText('St_Live_9012_!Vault').waitFor();
    console.log('PASS TC-08: Reload -> Vault Lock -> Local Unlock & Decrypt');

    // ── TC-09: Edit Account (Preserving Password) & Delete Project (Preserving Accounts) ──
    await page.getByText('Neon Postgres Dev').first().click();
    await page.getByRole('button', { name: 'Edit account' }).click();
    const editDialog = page.getByRole('dialog');
    await editDialog.locator('#acc-desc').fill('Updated staging Postgres notes');
    await editDialog.getByRole('button', { name: 'Save Changes' }).click();
    await editDialog.waitFor({ state: 'hidden' });
    await page.getByText('Updated staging Postgres notes').waitFor();
    await page.getByRole('button', { name: 'Reveal' }).click();
    await page.getByText('Neon_Dev_Pass#4401').waitFor();

    await page.locator('aside').getByRole('button', { name: /Internal Tools/ }).click();
    await page.getByRole('button', { name: 'Delete project' }).click();
    await page.waitForTimeout(400);
    assert.equal(await page.locator('aside').getByText('Internal Tools').count(), 0);
    await page.locator('aside').getByRole('button', { name: /All Accounts\s*5/ }).waitFor();
    console.log('PASS TC-09: Edit Account (Password Preserved) & Delete Project (Accounts Preserved)');

    // ── TC-10: Theme Toggle (Dark <-> Light) & Sign Out ──
    const initialDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    assert.equal(initialDark, true, 'Expected dark theme by default');

    await page.getByRole('button', { name: /Switch to light mode/i }).click();
    const afterLight = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    assert.equal(afterLight, false, 'Expected light theme after toggle');

    await page.getByRole('button', { name: /Switch to dark mode/i }).click();
    const afterDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    assert.equal(afterDark, true, 'Expected dark theme restored');

    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login', { timeout: 10_000 });
    console.log('PASS TC-10: Theme Toggle & Sign Out');

    // ── TC-11: Forgot Passphrase -> Wrong Code Rejected -> 24-Char Recovery Code Reset & Decrypt ──
    await page.getByRole('link', { name: /Forgot master passphrase/i }).click();
    await page.waitForURL('**/recover');

    const newPassphrase = 'recovered-vault-passphrase-2026!';
    await page.locator('#recover-email').fill(USER.email);
    await page.locator('#recover-code').fill('2222-2222-2222-2222-2222-2222');
    await page.locator('#recover-new-pass').fill(newPassphrase);
    await page.locator('#recover-confirm-pass').fill(newPassphrase);
    await page.getByRole('button', { name: /Recover Vault & Reset Passphrase/i }).click();
    await page.getByText(/Invalid email or recovery code/i).waitFor({ timeout: 15_000 });

    await page.locator('#recover-code').fill(recoveryCode);
    await page.getByRole('button', { name: /Recover Vault & Reset Passphrase/i }).click();

    // Wait for rotated Emergency Kit screen (consumed recovery code is invalidated automatically)
    const postRecoverCodeEl = page.locator('[data-testid="recovery-code-display"]');
    await postRecoverCodeEl.waitFor({ timeout: 20_000 });
    const postRecoverCode = (await postRecoverCodeEl.textContent())?.trim() ?? '';
    assert.match(
      postRecoverCode,
      /^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){5}$/,
      `Expected valid post-recovery rotated code, got "${postRecoverCode}"`,
    );
    assert.notEqual(
      postRecoverCode,
      recoveryCode,
      'Expected post-recovery rotated code to differ from consumed code',
    );
    await page.locator('input[type="checkbox"]').check();
    await page.getByRole('button', { name: /Continue to Workbench/i }).click();

    await page.waitForURL(`${BASE}/`, { timeout: 20_000 });
    await page.getByText('Unlocked').waitFor({ timeout: 10_000 });
    await page.getByText('Resend Production').first().click();
    await page.getByRole('button', { name: 'Reveal' }).click();
    await page.getByText('Re_S3nd_Live$7741').waitFor();
    console.log('PASS TC-11: Wrong Code Rejected & 24-Char Recovery Code Reset + Decrypt');

    // ── TC-12: Rotate Recovery Code in Emergency Kit Dialog & Verify Old Code Invalidated ──
    await page.getByRole('button', { name: 'Emergency Kit & Recovery Code' }).click();
    const kitDialog = page.getByRole('dialog');
    await kitDialog.getByText('Recovery Code Active').waitFor();
    await kitDialog.locator('#recovery-current-pass').fill(newPassphrase);
    await kitDialog.getByRole('button', { name: /Rotate Recovery Code/i }).click();

    const rotatedCodeEl = kitDialog.locator('[data-testid="recovery-code-display"]');
    await rotatedCodeEl.waitFor({ timeout: 20_000 });
    const rotatedCode = (await rotatedCodeEl.textContent())?.trim() ?? '';
    assert.match(
      rotatedCode,
      /^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){5}$/,
      `Expected valid rotated recovery code, got "${rotatedCode}"`,
    );
    assert.notEqual(rotatedCode, postRecoverCode, 'Expected rotated recovery code to differ from old code');

    const [rotatedPdf] = await Promise.all([
      page.waitForEvent('download'),
      kitDialog.getByRole('button', { name: /Download Kit PDF/i }).click(),
    ]);
    assert.ok(
      rotatedPdf.suggestedFilename().endsWith('.pdf'),
      `Expected rotated PDF download, got ${rotatedPdf.suggestedFilename()}`,
    );
    await kitDialog.getByRole('button', { name: 'Done' }).click();
    await kitDialog.waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login', { timeout: 10_000 });
    await page.getByRole('link', { name: /Forgot master passphrase/i }).click();
    await page.waitForURL('**/recover');

    const finalPassphrase = 'final-rotated-passphrase-2026!';
    await page.locator('#recover-email').fill(USER.email);
    await page.locator('#recover-code').fill(postRecoverCode);
    await page.locator('#recover-new-pass').fill(finalPassphrase);
    await page.locator('#recover-confirm-pass').fill(finalPassphrase);
    await page.getByRole('button', { name: /Recover Vault & Reset Passphrase/i }).click();
    await page.getByText(/Invalid email or recovery code/i).waitFor({ timeout: 15_000 });

    await page.locator('#recover-code').fill(rotatedCode);
    await page.getByRole('button', { name: /Recover Vault & Reset Passphrase/i }).click();
    await page.locator('[data-testid="recovery-code-display"]').waitFor({ timeout: 20_000 });
    await page.locator('input[type="checkbox"]').check();
    await page.getByRole('button', { name: /Continue to Workbench/i }).click();
    await page.waitForURL(`${BASE}/`, { timeout: 20_000 });
    await page.getByText('Unlocked').waitFor({ timeout: 10_000 });
    await page.getByText('Stripe Billing').first().click();
    await page.getByRole('button', { name: 'Reveal' }).click();
    await page.getByText('St_Live_9012_!Vault').waitFor();
    console.log('PASS TC-12: Rotate Recovery Code (Old Invalidated, New Works)');

    // ── TC-13: KeyVault — Create Unassigned Secret, Click-to-Decrypt, Link to Projects & Account ──
    await page.getByRole('button', { name: /All Secrets/i }).click();
    await page.getByRole('button', { name: /New Secret/i }).first().click();
    await page.locator('#kv-name').fill('RESEND_API_KEY');
    await page.locator('#kv-value').fill('re_live_v1_secret_9001');
    await page.locator('#kv-env').selectOption('prod');
    await page.locator('#kv-desc').fill('Primary Resend transactional email API key');
    const resendAccOpt = await page
      .locator('#kv-account option')
      .filter({ hasText: 'Resend Production' })
      .first()
      .getAttribute('value');
    if (resendAccOpt) {
      await page.locator('#kv-account').selectOption(resendAccOpt);
    }
    await page.getByRole('button', { name: 'Create Secret' }).click();

    await page.getByText('RESEND_API_KEY').first().waitFor({ timeout: 10_000 });
    await page.getByText('••••••••••••••••').first().waitFor();
    await page.getByRole('button', { name: 'Reveal' }).click();
    await page.getByText('re_live_v1_secret_9001').waitFor();
    await page.getByRole('button', { name: 'Hide' }).click();

    // Link RESEND_API_KEY to SaaS Billing and Marketing Site via Inspector chips
    const kvInspector = page.locator('[data-panel-id="stackly-inspector"]');
    await kvInspector.getByRole('button', { name: 'SaaS Billing' }).click();
    await kvInspector.getByText(/GET \/.*\/secrets\/RESEND_API_KEY/).waitFor({ timeout: 10_000 });
    await kvInspector.getByRole('button', { name: 'Marketing Site' }).click();
    console.log('PASS TC-13: KeyVault Unassigned Create, Click-to-Decrypt & Project Linking');

    // ── TC-14: KeyVault — Rotate Secret (v1->v2), View Historical Version, Rollback (v1->v3) ──
    await kvInspector.getByRole('button', { name: 'Edit secret' }).click();
    await page.locator('#kv-value').fill('re_live_v2_rotated_9002');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await kvInspector.getByText('v2').first().waitFor({ timeout: 10_000 });
    await kvInspector.getByRole('button', { name: 'Reveal' }).click();
    await kvInspector.getByText('re_live_v2_rotated_9002').waitFor();

    // View historical v1
    await kvInspector.getByRole('button', { name: 'View' }).last().click();
    await kvInspector.getByText('re_live_v1_secret_9001').waitFor();

    // Rollback to v1 -> creates v3
    await kvInspector.getByRole('button', { name: 'Rollback' }).first().click();
    await kvInspector.getByText('v3').first().waitFor({ timeout: 10_000 });
    await kvInspector.getByRole('button', { name: 'Reveal' }).click();
    await kvInspector.getByText('re_live_v1_secret_9001').waitFor();
    console.log('PASS TC-14: KeyVault Rotate (v1->v2), Historical View & Rollback (v1->v3)');

    // ── TC-15: KeyVault — Mint Project API Token, Live Runtime API Calls & Revocation ──
    await page.locator('aside').getByRole('button', { name: /SaaS Billing/i }).click();
    await page.getByRole('button', { name: /^KeyVault/i }).click();
    await page.getByText('RESEND_API_KEY').first().waitFor();

    // Create second secret in SaaS Billing for batch API verification
    await page.getByRole('button', { name: /New Secret/i }).first().click();
    await page.locator('#kv-name').fill('STRIPE_WEBHOOK_SECRET');
    await page.locator('#kv-value').fill('whsec_live_778899');
    await page.getByRole('button', { name: 'Create Secret' }).click();
    await page.getByText('STRIPE_WEBHOOK_SECRET').first().waitFor({ timeout: 10_000 });

    // Switch to API Tokens tab & mint token
    await page.getByRole('button', { name: 'API Tokens' }).click();
    await page.locator('#kv-token-name').fill('e2e-runtime-token');
    await page.getByRole('button', { name: 'Generate Token' }).click();

    const mintedTokenEl = page.locator('[data-testid="minted-project-token"]');
    await mintedTokenEl.waitFor({ timeout: 10_000 });
    const rawBearerToken = (await mintedTokenEl.textContent())?.trim() ?? '';
    assert.ok(
      rawBearerToken.startsWith('stk_kv_') && rawBearerToken.includes('.'),
      `Expected valid zero-knowledge Bearer token, got "${rawBearerToken}"`,
    );

    // Extract project ID from the tokens panel
    const projectIdMatch = (await page.locator('body').textContent())?.match(
      /Project ID:\s*([0-9a-f-]{36})/i,
    );
    assert.ok(projectIdMatch?.[1], 'Could not extract project ID from API Tokens panel');
    const saasProjectId = projectIdMatch[1];

    // 1. Single secret (latest = v3, which was rolled back to v1's value)
    const singleRes = await fetch(`${BASE}/${saasProjectId}/secrets/RESEND_API_KEY`, {
      headers: { Authorization: `Bearer ${rawBearerToken}` },
    });
    assert.equal(singleRes.status, 200);
    assert.deepEqual(await singleRes.json(), {
      name: 'RESEND_API_KEY',
      value: 're_live_v1_secret_9001',
    });

    // 2. Historical version (?version=2)
    const v2Res = await fetch(`${BASE}/${saasProjectId}/secrets/RESEND_API_KEY?version=2`, {
      headers: { Authorization: `Bearer ${rawBearerToken}` },
    });
    assert.equal(v2Res.status, 200);
    assert.deepEqual(await v2Res.json(), {
      name: 'RESEND_API_KEY',
      value: 're_live_v2_rotated_9002',
    });

    // 3. Missing secret returns 200 with empty value
    const missingRes = await fetch(`${BASE}/${saasProjectId}/secrets/DOES_NOT_EXIST`, {
      headers: { Authorization: `Bearer ${rawBearerToken}` },
    });
    assert.equal(missingRes.status, 200);
    assert.deepEqual(await missingRes.json(), {
      name: 'DOES_NOT_EXIST',
      value: '',
    });

    // 4. Batch endpoint returns all project secrets
    const batchRes = await fetch(`${BASE}/${saasProjectId}/secrets`, {
      headers: { Authorization: `Bearer ${rawBearerToken}` },
    });
    assert.equal(batchRes.status, 200);
    assert.deepEqual(await batchRes.json(), {
      secrets: [
        { name: 'RESEND_API_KEY', value: 're_live_v1_secret_9001' },
        { name: 'STRIPE_WEBHOOK_SECRET', value: 'whsec_live_778899' },
      ],
    });

    // 5. Unauthenticated request returns 401
    const unauthRes = await fetch(`${BASE}/${saasProjectId}/secrets/RESEND_API_KEY`);
    assert.equal(unauthRes.status, 401);

    // 6. Revoke token and verify immediate 401
    await page.getByRole('button', { name: 'Revoke' }).first().click();
    await page.getByText('No API tokens for this project').waitFor({ timeout: 10_000 });

    const revokedRes = await fetch(`${BASE}/${saasProjectId}/secrets/RESEND_API_KEY`, {
      headers: { Authorization: `Bearer ${rawBearerToken}` },
    });
    assert.equal(revokedRes.status, 401);
    console.log('PASS TC-15: KeyVault Project API Token, Live Runtime APIs & Revocation');

    if (consoleErrors.length > 0) {
      throw new Error(`Browser console/page errors detected:\n${consoleErrors.join('\n')}`);
    }

    console.log('\nALL 15 BROWSER UI TEST CASES PASSED WITH 0 CONSOLE ERRORS');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error('UI_E2E_FAILED:', err);
  process.exit(1);
});
