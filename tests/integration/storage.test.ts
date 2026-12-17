import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  parsePostgresDatabaseTarget,
  quotePgIdentifier,
} from '@/lib/storage/postgres-adapter';
import { SqliteStorageAdapter } from '@/lib/storage/sqlite-adapter';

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
});
