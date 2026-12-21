import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  parsePostgresDatabaseTarget,
  quotePgIdentifier,
} from '@/lib/storage/postgres-adapter';
import { SqliteStorageAdapter } from '@/lib/storage/sqlite-adapter';
import { StorageConflictError } from '@/lib/storage/types';

describe('SqliteStorageAdapter integration', () => {
  let storage: SqliteStorageAdapter;
  let userAId: string;
  let userBId: string;

  beforeEach(async () => {
    storage = new SqliteStorageAdapter(':memory:');
    await storage.init();

    userAId = crypto.randomUUID();
    userBId = crypto.randomUUID();

    await storage.createUser({
      id: userAId,
      email: 'alice@example.com',
      passwordHash: 'scrypt$16384$8$1$salt$hash',
      kdfSalt: 'AAAAAAAAAAAAAAAAAAAAAA==',
      kdfIterations: 600_000,
      encryptedVaultKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      vaultKeyIv: 'AAAAAAAAAAAAAAAA',
    });

    await storage.createUser({
      id: userBId,
      email: 'bob@example.com',
      passwordHash: 'scrypt$16384$8$1$salt$hash',
      kdfSalt: 'BBBBBBBBBBBBBBBBBBBBBB==',
      kdfIterations: 600_000,
      encryptedVaultKey: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=',
      vaultKeyIv: 'BBBBBBBBBBBBBBBB',
    });
  });

  afterEach(async () => {
    await storage.close();
  });

  it('supports many-to-many project linking and preserves accounts when deleting a project', async () => {
    const proj1 = await storage.createProject({
      id: crypto.randomUUID(),
      userId: userAId,
      name: 'SaaS App',
      description: 'Main web app',
      color: 'blue',
    });

    const proj2 = await storage.createProject({
      id: crypto.randomUUID(),
      userId: userAId,
      name: 'Docs Site',
      description: 'Public docs',
      color: 'emerald',
    });

    const cfAccount = await storage.createAccount({
      id: crypto.randomUUID(),
      userId: userAId,
      name: 'Cloudflare Primary',
      email: 'ops@acme.io',
      passwordCiphertext: 'Y2lwaGVydGV4dF9kYXRhXzEyMzQ1Njc4OTA=',
      passwordIv: 'aXZfMTJfYnl0ZXNf',
      cryptoVersion: 1,
      description: 'Main DNS & Workers',
      serviceUrl: 'https://dash.cloudflare.com',
      environment: 'prod',
      tags: ['dns', 'cdn'],
      projectIds: [proj1.id, proj2.id],
    });

    const unassignedAcc = await storage.createAccount({
      id: crypto.randomUUID(),
      userId: userAId,
      name: 'Personal Resend',
      email: 'me@acme.io',
      passwordCiphertext: 'Y2lwaGVydGV4dF9kYXRhXzAwMDAwMDAwMDA=',
      passwordIv: 'aXZfMTJfYnl0ZXNf',
      cryptoVersion: 1,
      description: 'Transactional mail',
      serviceUrl: 'https://resend.com',
      environment: 'dev',
      tags: ['email'],
      projectIds: [],
    });

    // List endpoints must never include ciphertext
    expect('passwordCiphertext' in cfAccount).toBe(false);
    expect(cfAccount.hasPassword).toBe(true);
    expect(cfAccount.projects.map((p) => p.id).sort()).toEqual([proj1.id, proj2.id].sort());

    // Filter by projectId, unassigned, env, tag, search
    expect((await storage.listAccounts(userAId, { projectId: proj1.id })).map((a) => a.id)).toEqual([
      cfAccount.id,
    ]);
    expect((await storage.listAccounts(userAId, { unassigned: true })).map((a) => a.id)).toEqual([
      unassignedAcc.id,
    ]);
    expect((await storage.listAccounts(userAId, { env: 'prod', tag: 'dns' })).length).toBe(1);
    expect((await storage.listAccounts(userAId, { q: 'resend' })).map((a) => a.id)).toEqual([
      unassignedAcc.id,
    ]);

    // Deleting proj1 must preserve cfAccount and its link to proj2
    expect(await storage.deleteProject(userAId, proj1.id)).toBe(true);
    const reloaded = await storage.getAccount(userAId, cfAccount.id);
    expect(reloaded).not.toBeNull();
    expect(reloaded?.projects.map((p) => p.id)).toEqual([proj2.id]);
  });

  it('enforces strict per-user isolation on accounts, secrets, and projects', async () => {
    const accA = await storage.createAccount({
      id: crypto.randomUUID(),
      userId: userAId,
      name: 'Alice Stripe',
      email: 'billing@alice.dev',
      passwordCiphertext: 'c2VjcmV0X2Jsb2JfYWxpY2VfMTIzNDU2',
      passwordIv: 'aXZfYWxpY2VfMTIz',
      cryptoVersion: 1,
      description: '',
      serviceUrl: 'https://dashboard.stripe.com',
      environment: 'prod',
      tags: [],
      projectIds: [],
    });

    // User B cannot see, read, fetch secret, update, or delete User A's account
    expect(await storage.listAccounts(userBId)).toEqual([]);
    expect(await storage.getAccount(userBId, accA.id)).toBeNull();
    expect(await storage.getAccountSecret(userBId, accA.id)).toBeNull();
    expect(await storage.updateAccount(userBId, accA.id, { name: 'Hacked' })).toBeNull();
    expect(await storage.deleteAccount(userBId, accA.id)).toBe(false);

    // User A can retrieve their own encrypted secret payload
    const secret = await storage.getAccountSecret(userAId, accA.id);
    expect(secret).toEqual({
      passwordCiphertext: 'c2VjcmV0X2Jsb2JfYWxpY2VfMTIzNDU2',
      passwordIv: 'aXZfYWxpY2VfMTIz',
      cryptoVersion: 1,
    });
  });

  it('parses PostgreSQL target database and quotes identifiers safely for auto-creation', () => {
    const target = parsePostgresDatabaseTarget(
      'postgresql://user:pass@localhost:5432/stackly_prod?sslmode=require',
    );
    expect(target).toEqual({
      dbName: 'stackly_prod',
      adminConnectionString: 'postgresql://user:pass@localhost:5432/postgres?sslmode=require',
    });
    expect(parsePostgresDatabaseTarget('postgresql://user:pass@localhost:5432/postgres')).toBeNull();
    expect(parsePostgresDatabaseTarget('postgresql://user:pass@localhost:5432/')).toBeNull();
    expect(quotePgIdentifier('stackly"prod')).toBe('"stackly""prod"');
  });

  it('supports KeyVault secrets, many-to-many project links, name uniqueness, versioning, and tokens', async () => {
    const userId = crypto.randomUUID();
    await storage.createUser({
      id: userId,
      email: 'kv@example.com',
      passwordHash: 'hash',
      kdfSalt: 'c2FsdDEyMzQ1Njc4OTA=',
      kdfIterations: 600_000,
      encryptedVaultKey: 'ZW5jX3ZhdWx0X2tleV8xMjM0NTY3ODkwMTIzNDU2Nzg5MA==',
      vaultKeyIv: 'aXZfMTIzNDU2Nzg5MDEy',
    });

    const p1 = await storage.createProject({
      id: crypto.randomUUID(),
      userId,
      name: 'API Service',
      description: '',
      color: 'blue',
      encryptedProjectKey: 'ZW5jX3Byb2pfa2V5XzE=',
      projectKeyIv: 'aXZfcHJval8xMjM0',
    });
    const p2 = await storage.createProject({
      id: crypto.randomUUID(),
      userId,
      name: 'Worker',
      description: '',
      color: 'emerald',
    });
    const p2WithKey = await storage.setProjectKey(
      userId,
      p2.id,
      'ZW5jX3Byb2pfa2V5XzI=',
      'aXZfcHJval8yMzQ1',
    );
    expect(p2WithKey?.encryptedProjectKey).toBe('ZW5jX3Byb2pfa2V5XzI=');

    const acc = await storage.createAccount({
      id: crypto.randomUUID(),
      userId,
      name: 'Resend',
      email: 'ops@example.com',
      passwordCiphertext: 'Y2lwaGVydGV4dF8xMjM0NTY3ODkw',
      passwordIv: 'aXZfMTIzNDU2Nzg5MDEy',
      cryptoVersion: 1,
      description: '',
      serviceUrl: 'https://resend.com',
      environment: 'prod',
      tags: [],
      projectIds: [p1.id],
    });

    // 1. Create unassigned secret first
    const sec1Id = crypto.randomUUID();
    const sec1 = await storage.createKeyVaultSecret({
      id: sec1Id,
      userId,
      name: 'RESEND_API_KEY',
      description: 'Email key',
      environment: 'prod',
      tags: ['email'],
      accountId: acc.id,
      expiresAt: null,
      encryptedSecretKey: 'ZW5jX3NlY3JldF9rZXlfMQ==',
      secretKeyIv: 'aXZfc2VjXzEyMzQ1',
      valueCiphertext: 'Y2lwaGVyX3Yx',
      valueIv: 'aXZfdjFfMTIzNDU2',
      projectLinks: [],
    });
    expect(sec1.projects).toHaveLength(0);
    expect(sec1.account?.id).toBe(acc.id);
    expect(sec1.currentVersion).toBe(1);
    expect(sec1.versions).toHaveLength(1);
    expect((await storage.listKeyVaultSecrets(userId, { unassigned: true })).map((s) => s.id)).toEqual([
      sec1Id,
    ]);

    // 2. Link secret to p1 & p2 and rotate to v2
    const updated = await storage.updateKeyVaultSecret(userId, sec1Id, {
      valueCiphertext: 'Y2lwaGVyX3Yy',
      valueIv: 'aXZfdjJfMTIzNDU2',
      expectedNextVersion: 2,
      projectLinks: [
        {
          projectId: p1.id,
          wrappedSecretKey: 'd3JhcF9wMV9zMQ==',
          wrappedSecretKeyIv: 'aXZfd3JhcF8x',
        },
        {
          projectId: p2.id,
          wrappedSecretKey: 'd3JhcF9wMl9zMQ==',
          wrappedSecretKeyIv: 'aXZfd3JhcF8y',
        },
      ],
    });
    expect(updated?.currentVersion).toBe(2);
    expect(updated?.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(updated?.projects.map((p) => p.id).sort()).toEqual([p1.id, p2.id].sort());

    // 3. Duplicate name in the same project throws StorageConflictError
    await expect(
      storage.createKeyVaultSecret({
        id: crypto.randomUUID(),
        userId,
        name: 'RESEND_API_KEY',
        description: 'Duplicate',
        environment: 'prod',
        tags: [],
        accountId: null,
        expiresAt: null,
        encryptedSecretKey: 'ZW5jX3NlY3JldF9rZXlfMg==',
        secretKeyIv: 'aXZfc2VjXzIzNDU2',
        valueCiphertext: 'Y2lwaGVyX2R1cA==',
        valueIv: 'aXZfZHVwXzEyMzQ1',
        projectLinks: [
          {
            projectId: p1.id,
            wrappedSecretKey: 'd3JhcF9kdXA=',
            wrappedSecretKeyIv: 'aXZfZHVwXzE=',
          },
        ],
      }),
    ).rejects.toBeInstanceOf(StorageConflictError);

    // 4. Runtime lookups return v2 by default and v1 when version=1
    const runtimeLatest = await storage.getRuntimeSecretByName(p1.id, 'RESEND_API_KEY');
    expect(runtimeLatest?.version).toBe(2);
    expect(runtimeLatest?.valueCiphertext).toBe('Y2lwaGVyX3Yy');

    const runtimeV1 = await storage.getRuntimeSecretByName(p1.id, 'RESEND_API_KEY', 1);
    expect(runtimeV1?.version).toBe(1);
    expect(runtimeV1?.valueCiphertext).toBe('Y2lwaGVyX3Yx');

    const batch = await storage.listRuntimeSecretsByProject(p1.id);
    expect(batch).toHaveLength(1);
    expect(batch[0].name).toBe('RESEND_API_KEY');

    // 5. Project API token lifecycle
    const tokHash = 'a'.repeat(64);
    const tok = await storage.createProjectToken({
      id: crypto.randomUUID(),
      userId,
      projectId: p1.id,
      name: 'ci-runner',
      tokenPrefix: 'stk_kv_abcdefgh',
      tokenHash: tokHash,
      expiresAt: null,
    });
    expect((await storage.findProjectTokenByHash(p1.id, tokHash))?.id).toBe(tok.id);
    expect(await storage.findProjectTokenByHash(p2.id, tokHash)).toBeNull();
    await storage.touchProjectTokenLastUsed(tok.id);
    expect((await storage.findProjectTokenByHash(p1.id, tokHash))?.lastUsedAt).not.toBeNull();
    expect(await storage.deleteProjectToken(userId, p1.id, tok.id)).toBe(true);
    expect(await storage.findProjectTokenByHash(p1.id, tokHash)).toBeNull();

    // 6. Deleting linked account sets account_id to null without deleting secret
    await storage.deleteAccount(userId, acc.id);
    const afterAccDelete = await storage.getKeyVaultSecret(userId, sec1Id);
    expect(afterAccDelete).not.toBeNull();
    expect(afterAccDelete?.accountId).toBeNull();
  });

  it('migrates legacy SQLite schemas (users.name NOT NULL, missing recovery and project key columns)', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const Database = (await import('better-sqlite3')).default;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stackly-migrate-'));
    const dbPath = path.join(tmpDir, 'legacy.db');

    try {
      const legacyDb = new Database(dbPath);
      legacyDb.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          kdf_salt TEXT NOT NULL,
          kdf_iterations INTEGER NOT NULL DEFAULT 600000,
          encrypted_vault_key TEXT NOT NULL,
          vault_key_iv TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE projects (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          color TEXT NOT NULL DEFAULT 'blue',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      legacyDb.close();

      const migrated = new SqliteStorageAdapter(dbPath);
      await migrated.init();
      // Second init call must remain idempotent
      await migrated.init();

      const userId = crypto.randomUUID();
      const createdUser = await migrated.createUser({
        id: userId,
        email: 'migrated@example.com',
        passwordHash: 'scrypt$16384$8$1$salt$hash',
        kdfSalt: 'AAAAAAAAAAAAAAAAAAAAAA==',
        kdfIterations: 600_000,
        encryptedVaultKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        vaultKeyIv: 'AAAAAAAAAAAAAAAA',
      });
      expect(createdUser.email).toBe('migrated@example.com');

      await migrated.createProject({
        id: crypto.randomUUID(),
        userId,
        name: 'Legacy Migrated Project',
        description: '',
        color: 'blue',
      });
      const projects = await migrated.listProjects(userId);
      expect(projects).toHaveLength(1);
      expect(projects[0].encryptedProjectKey).toBeNull();
      expect(projects[0].projectKeyIv).toBeNull();

      await migrated.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
