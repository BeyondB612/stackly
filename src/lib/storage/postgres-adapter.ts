import crypto from 'node:crypto';
import { Client, Pool } from 'pg';
import {
  StorageConflictError,
  type AccountSecretRecord,
  type AccountSummary,
  type CreateAccountInput,
  type CreateKeyVaultSecretInput,
  type CreateKeyVaultTokenInput,
  type CreateProjectInput,
  type CreateUserInput,
  type KeyVaultSecretDetail,
  type KeyVaultSecretEncryptedPayload,
  type KeyVaultSecretRecord,
  type KeyVaultSecretVersionSummary,
  type KeyVaultTokenRecord,
  type ListAccountsFilter,
  type ListKeyVaultSecretsFilter,
  type ProjectRecord,
  type ProjectSummary,
  type ResourceAccountRecord,
  type RuntimeSecretRecord,
  type SessionRecord,
  type StorageAdapter,
  type UpdateAccountInput,
  type UpdateKeyVaultSecretInput,
  type UpdateProjectInput,
  type UpdateUserRecoveryInput,
  type UpdateUserVaultInput,
  type UserRecord,
} from './types';
import type { EnvironmentId, ProjectColorId } from '@/lib/utils';

const MIGRATION_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    kdf_salt TEXT NOT NULL,
    kdf_iterations INTEGER NOT NULL DEFAULT 600000,
    encrypted_vault_key TEXT NOT NULL,
    vault_key_iv TEXT NOT NULL,
    recovery_auth_hash TEXT,
    recovery_salt TEXT,
    recovery_encrypted_vault_key TEXT,
    recovery_vault_key_iv TEXT,
    recovery_created_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)`,
  `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT 'blue',
    encrypted_project_key TEXT,
    project_key_iv TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_projects_user_name ON projects(user_id, name)`,
  `CREATE TABLE IF NOT EXISTS resource_accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    password_ciphertext TEXT NOT NULL,
    password_iv TEXT NOT NULL,
    crypto_version INTEGER NOT NULL DEFAULT 1,
    description TEXT NOT NULL DEFAULT '',
    service_url TEXT NOT NULL DEFAULT '',
    environment TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_accounts_user_updated ON resource_accounts(user_id, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_accounts_user_env ON resource_accounts(user_id, environment)`,
  `CREATE TABLE IF NOT EXISTS project_accounts (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES resource_accounts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, account_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_project_accounts_account ON project_accounts(account_id)`,
  `CREATE TABLE IF NOT EXISTS keyvault_secrets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    environment TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    account_id TEXT REFERENCES resource_accounts(id) ON DELETE SET NULL,
    current_version INTEGER NOT NULL DEFAULT 1,
    encrypted_secret_key TEXT NOT NULL,
    secret_key_iv TEXT NOT NULL,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_kv_secrets_user_updated ON keyvault_secrets(user_id, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_kv_secrets_account ON keyvault_secrets(account_id)`,
  `CREATE TABLE IF NOT EXISTS keyvault_secret_versions (
    id TEXT PRIMARY KEY,
    secret_id TEXT NOT NULL REFERENCES keyvault_secrets(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    value_ciphertext TEXT NOT NULL,
    value_iv TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(secret_id, version)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_kv_versions_secret ON keyvault_secret_versions(secret_id, version DESC)`,
  `CREATE TABLE IF NOT EXISTS project_secrets (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    secret_id TEXT NOT NULL REFERENCES keyvault_secrets(id) ON DELETE CASCADE,
    secret_name TEXT NOT NULL,
    wrapped_secret_key TEXT NOT NULL,
    wrapped_secret_key_iv TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, secret_id),
    UNIQUE(project_id, secret_name)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_project_secrets_secret ON project_secrets(secret_id)`,
  `CREATE TABLE IF NOT EXISTS keyvault_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_prefix TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    last_used_at TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_kv_tokens_project ON keyvault_tokens(project_id)`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_auth_hash TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_salt TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_encrypted_vault_key TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_vault_key_iv TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_created_at TEXT`,
  `ALTER TABLE users DROP COLUMN IF EXISTS name`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS encrypted_project_key TEXT`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS project_key_iv TEXT`,
];

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

export function quotePgIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

export function parsePostgresDatabaseTarget(
  connectionString: string,
): { dbName: string; adminConnectionString: string } | null {
  try {
    const url = new URL(connectionString);
    const dbName = decodeURIComponent(url.pathname.replace(/^\/+/, '')).trim();
    if (!dbName || dbName === 'postgres' || dbName.includes('\0')) {
      return null;
    }
    const adminUrl = new URL(connectionString);
    adminUrl.pathname = '/postgres';
    return {
      dbName,
      adminConnectionString: adminUrl.toString(),
    };
  } catch {
    return null;
  }
}

export class PostgresStorageAdapter implements StorageAdapter {
  private pool: Pool;
  private readonly connectionString: string;

  constructor(connectionString: string) {
    this.connectionString = connectionString;
    this.pool = new Pool({ connectionString });
  }

  private async runMigrations(): Promise<void> {
    const client = await this.pool.connect();
    try {
      for (const stmt of MIGRATION_STATEMENTS) {
        await client.query(stmt);
      }
    } finally {
      client.release();
    }
  }

  private async ensureDatabaseExists(): Promise<void> {
    const target = parsePostgresDatabaseTarget(this.connectionString);
    if (!target) {
      throw new Error('Cannot auto-create PostgreSQL database: unable to parse target database name from DATABASE_URL.');
    }

    const adminClient = new Client({ connectionString: target.adminConnectionString });
    await adminClient.connect();
    try {
      await adminClient.query(`CREATE DATABASE ${quotePgIdentifier(target.dbName)}`);
    } catch (err) {
      const pgErr = err as { code?: string };
      // 42P04 = duplicate_database (created concurrently by another instance)
      if (pgErr?.code !== '42P04') throw err;
    } finally {
      await adminClient.end();
    }
  }

  async init(): Promise<void> {
    try {
      await this.runMigrations();
    } catch (err) {
      const pgErr = err as { code?: string };
      // 3D000 = invalid_catalog_name (target database does not exist yet)
      if (pgErr?.code !== '3D000') throw err;
      await this.ensureDatabaseExists();
      await this.runMigrations();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private mapUser(row: Record<string, unknown>): UserRecord {
    return {
      id: String(row.id),
      email: String(row.email),
      passwordHash: String(row.password_hash),
      kdfSalt: String(row.kdf_salt),
      kdfIterations: Number(row.kdf_iterations),
      encryptedVaultKey: String(row.encrypted_vault_key),
      vaultKeyIv: String(row.vault_key_iv),
      recoveryAuthHash: row.recovery_auth_hash ? String(row.recovery_auth_hash) : null,
      recoverySalt: row.recovery_salt ? String(row.recovery_salt) : null,
      recoveryEncryptedVaultKey: row.recovery_encrypted_vault_key
        ? String(row.recovery_encrypted_vault_key)
        : null,
      recoveryVaultKeyIv: row.recovery_vault_key_iv ? String(row.recovery_vault_key_iv) : null,
      recoveryCreatedAt: row.recovery_created_at ? String(row.recovery_created_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapProject(row: Record<string, unknown>): ProjectRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      name: String(row.name),
      description: String(row.description),
      color: String(row.color) as ProjectColorId,
      encryptedProjectKey: row.encrypted_project_key ? String(row.encrypted_project_key) : null,
      projectKeyIv: row.project_key_iv ? String(row.project_key_iv) : null,
      accountCount: Number(row.account_count ?? 0),
      secretCount: Number(row.secret_count ?? 0),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    const now = new Date().toISOString();
    const email = input.email.trim().toLowerCase();
    const hasRecovery = Boolean(
      input.recoveryAuthHash &&
        input.recoverySalt &&
        input.recoveryEncryptedVaultKey &&
        input.recoveryVaultKeyIv,
    );
    const { rows } = await this.pool.query(
      `INSERT INTO users (
         id, email, password_hash, kdf_salt, kdf_iterations, encrypted_vault_key, vault_key_iv,
         recovery_auth_hash, recovery_salt, recovery_encrypted_vault_key, recovery_vault_key_iv, recovery_created_at,
         created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING *`,
      [
        input.id,
        email,
        input.passwordHash,
        input.kdfSalt,
        input.kdfIterations,
        input.encryptedVaultKey,
        input.vaultKeyIv,
        hasRecovery ? input.recoveryAuthHash : null,
        hasRecovery ? input.recoverySalt : null,
        hasRecovery ? input.recoveryEncryptedVaultKey : null,
        hasRecovery ? input.recoveryVaultKeyIv : null,
        hasRecovery ? now : null,
        now,
        now,
      ],
    );
    return this.mapUser(rows[0]);
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query(`SELECT * FROM users WHERE email = $1`, [
      email.trim().toLowerCase(),
    ]);
    return rows[0] ? this.mapUser(rows[0]) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query(`SELECT * FROM users WHERE id = $1`, [id]);
    return rows[0] ? this.mapUser(rows[0]) : null;
  }

  async updateUserVault(userId: string, input: UpdateUserVaultInput): Promise<UserRecord | null> {
    const now = new Date().toISOString();
    const { rows } = await this.pool.query(
      `UPDATE users
       SET password_hash = $1, kdf_salt = $2, kdf_iterations = $3, encrypted_vault_key = $4, vault_key_iv = $5, updated_at = $6
       WHERE id = $7
       RETURNING *`,
      [
        input.passwordHash,
        input.kdfSalt,
        input.kdfIterations,
        input.encryptedVaultKey,
        input.vaultKeyIv,
        now,
        userId,
      ],
    );
    return rows[0] ? this.mapUser(rows[0]) : null;
  }

  async updateUserRecovery(
    userId: string,
    input: UpdateUserRecoveryInput,
  ): Promise<UserRecord | null> {
    const now = new Date().toISOString();
    const { rows } = await this.pool.query(
      `UPDATE users
       SET recovery_auth_hash = $1, recovery_salt = $2, recovery_encrypted_vault_key = $3,
           recovery_vault_key_iv = $4, recovery_created_at = $5, updated_at = $6
       WHERE id = $7
       RETURNING *`,
      [
        input.recoveryAuthHash,
        input.recoverySalt,
        input.recoveryEncryptedVaultKey,
        input.recoveryVaultKeyIv,
        now,
        now,
        userId,
      ],
    );
    return rows[0] ? this.mapUser(rows[0]) : null;
  }

  async createSession(input: Omit<SessionRecord, 'createdAt'>): Promise<SessionRecord> {
    const now = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [input.id, input.userId, input.tokenHash, input.expiresAt, now],
    );
    return { ...input, createdAt: now };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT id, user_id, token_hash, expires_at, created_at FROM sessions WHERE token_hash = $1`,
      [tokenHash],
    );
    if (!rows[0]) return null;
    return {
      id: String(rows[0].id),
      userId: String(rows[0].user_id),
      tokenHash: String(rows[0].token_hash),
      expiresAt: String(rows[0].expires_at),
      createdAt: String(rows[0].created_at),
    };
  }

  async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
    await this.pool.query(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash]);
  }

  async deleteSessionsByUserId(userId: string): Promise<void> {
    await this.pool.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
  }

  async deleteExpiredSessions(nowIso: string): Promise<void> {
    await this.pool.query(`DELETE FROM sessions WHERE expires_at <= $1`, [nowIso]);
  }

  async listProjects(userId: string): Promise<ProjectRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT p.id, p.user_id, p.name, p.description, p.color,
              p.encrypted_project_key, p.project_key_iv,
              p.created_at, p.updated_at,
              (SELECT COUNT(*) FROM project_accounts pa WHERE pa.project_id = p.id) AS account_count,
              (SELECT COUNT(*) FROM project_secrets ps WHERE ps.project_id = p.id) AS secret_count
       FROM projects p
       WHERE p.user_id = $1
       ORDER BY LOWER(p.name) ASC`,
      [userId],
    );
    return rows.map((r) => this.mapProject(r));
  }

  async getProject(
    userId: string,
    projectId: string,
  ): Promise<(ProjectRecord & { accountIds: string[] }) | null> {
    const { rows } = await this.pool.query(
      `SELECT p.id, p.user_id, p.name, p.description, p.color,
              p.encrypted_project_key, p.project_key_iv,
              p.created_at, p.updated_at,
              (SELECT COUNT(*) FROM project_accounts pa WHERE pa.project_id = p.id) AS account_count,
              (SELECT COUNT(*) FROM project_secrets ps WHERE ps.project_id = p.id) AS secret_count
       FROM projects p
       WHERE p.user_id = $1 AND p.id = $2`,
      [userId, projectId],
    );
    if (!rows[0]) return null;

    const links = await this.pool.query(
      `SELECT account_id FROM project_accounts WHERE project_id = $1`,
      [projectId],
    );

    return {
      ...this.mapProject(rows[0]),
      accountIds: links.rows.map((l) => String(l.account_id)),
    };
  }

  async createProject(input: CreateProjectInput): Promise<ProjectRecord> {
    const now = new Date().toISOString();
    const encKey = input.encryptedProjectKey ?? null;
    const keyIv = input.projectKeyIv ?? null;
    await this.pool.query(
      `INSERT INTO projects (
         id, user_id, name, description, color, encrypted_project_key, project_key_iv, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [input.id, input.userId, input.name, input.description, input.color, encKey, keyIv, now, now],
    );
    return {
      id: input.id,
      userId: input.userId,
      name: input.name,
      description: input.description,
      color: input.color,
      encryptedProjectKey: encKey,
      projectKeyIv: keyIv,
      accountCount: 0,
      secretCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  }

  async setProjectKey(
    userId: string,
    projectId: string,
    encryptedProjectKey: string,
    projectKeyIv: string,
  ): Promise<ProjectRecord | null> {
    const existing = await this.getProject(userId, projectId);
    if (!existing) return null;
    if (existing.encryptedProjectKey && existing.projectKeyIv) {
      return existing;
    }
    const now = new Date().toISOString();
    await this.pool.query(
      `UPDATE projects
       SET encrypted_project_key = $1, project_key_iv = $2, updated_at = $3
       WHERE id = $4 AND user_id = $5 AND encrypted_project_key IS NULL`,
      [encryptedProjectKey, projectKeyIv, now, projectId, userId],
    );
    return this.getProject(userId, projectId);
  }

  async updateProject(
    userId: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectRecord | null> {
    const existing = await this.getProject(userId, projectId);
    if (!existing) return null;
    const now = new Date().toISOString();
    await this.pool.query(
      `UPDATE projects SET name = $1, description = $2, color = $3, updated_at = $4
       WHERE id = $5 AND user_id = $6`,
      [
        input.name ?? existing.name,
        input.description ?? existing.description,
        input.color ?? existing.color,
        now,
        projectId,
        userId,
      ],
    );
    const updated = await this.getProject(userId, projectId);
    return updated ? { ...updated } : null;
  }

  async deleteProject(userId: string, projectId: string): Promise<boolean> {
    const res = await this.pool.query(`DELETE FROM projects WHERE id = $1 AND user_id = $2`, [
      projectId,
      userId,
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async syncProjectAccounts(
    userId: string,
    projectId: string,
    accountIds: string[],
  ): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const proj = await client.query(`SELECT id FROM projects WHERE id = $1 AND user_id = $2`, [
        projectId,
        userId,
      ]);
      if (proj.rows.length === 0) {
        await client.query('ROLLBACK');
        return false;
      }

      await client.query(`DELETE FROM project_accounts WHERE project_id = $1`, [projectId]);
      const uniqueIds = Array.from(new Set(accountIds));
      const now = new Date().toISOString();

      for (const accountId of uniqueIds) {
        const acc = await client.query(
          `SELECT id FROM resource_accounts WHERE id = $1 AND user_id = $2`,
          [accountId, userId],
        );
        if (acc.rows.length > 0) {
          await client.query(
            `INSERT INTO project_accounts (project_id, account_id, created_at)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [projectId, accountId, now],
          );
        }
      }

      await client.query('COMMIT');
      return true;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private async hydrateAccounts(
    rows: Record<string, unknown>[],
  ): Promise<ResourceAccountRecord[]> {
    const ids = rows.map((r) => String(r.id));
    const map = new Map<string, ProjectSummary[]>();

    if (ids.length > 0) {
      const linkRes = await this.pool.query(
        `SELECT pa.account_id, p.id, p.name, p.color
         FROM project_accounts pa
         INNER JOIN projects p ON p.id = pa.project_id
         WHERE pa.account_id = ANY($1::text[])
         ORDER BY LOWER(p.name) ASC`,
        [ids],
      );
      for (const row of linkRes.rows) {
        const accId = String(row.account_id);
        const list = map.get(accId) ?? [];
        list.push({
          id: String(row.id),
          name: String(row.name),
          color: String(row.color) as ProjectColorId,
        });
        map.set(accId, list);
      }
    }

    return rows.map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      name: String(row.name),
      email: String(row.email),
      hasPassword: true,
      description: String(row.description),
      serviceUrl: String(row.service_url),
      environment: (row.environment ? String(row.environment) : null) as EnvironmentId | null,
      tags: parseTags(String(row.tags_json)),
      projects: map.get(String(row.id)) ?? [],
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
  }

  async listAccounts(userId: string, filter?: ListAccountsFilter): Promise<ResourceAccountRecord[]> {
    const conditions: string[] = ['a.user_id = $1'];
    const params: unknown[] = [userId];

    if (filter?.projectId) {
      params.push(filter.projectId);
      conditions.push(
        `EXISTS (SELECT 1 FROM project_accounts pa WHERE pa.account_id = a.id AND pa.project_id = $${params.length})`,
      );
    } else if (filter?.unassigned) {
      conditions.push(`NOT EXISTS (SELECT 1 FROM project_accounts pa WHERE pa.account_id = a.id)`);
    }

    if (filter?.env) {
      params.push(filter.env);
      conditions.push(`a.environment = $${params.length}`);
    }

    const { rows } = await this.pool.query(
      `SELECT a.id, a.user_id, a.name, a.email, a.description, a.service_url,
              a.environment, a.tags_json, a.created_at, a.updated_at
       FROM resource_accounts a
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.updated_at DESC`,
      params,
    );

    let accounts = await this.hydrateAccounts(rows);

    if (filter?.tag) {
      const targetTag = filter.tag.trim().toLowerCase();
      accounts = accounts.filter((acc) => acc.tags.includes(targetTag));
    }

    if (filter?.q) {
      const needle = filter.q.trim().toLowerCase();
      accounts = accounts.filter(
        (acc) =>
          acc.name.toLowerCase().includes(needle) ||
          acc.email.toLowerCase().includes(needle) ||
          acc.description.toLowerCase().includes(needle) ||
          acc.serviceUrl.toLowerCase().includes(needle) ||
          acc.tags.some((t) => t.includes(needle)),
      );
    }

    return accounts;
  }

  async getAccount(userId: string, accountId: string): Promise<ResourceAccountRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT id, user_id, name, email, description, service_url, environment, tags_json, created_at, updated_at
       FROM resource_accounts WHERE id = $1 AND user_id = $2`,
      [accountId, userId],
    );
    if (!rows[0]) return null;
    return (await this.hydrateAccounts([rows[0]]))[0];
  }

  async getAccountSecret(userId: string, accountId: string): Promise<AccountSecretRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT password_ciphertext, password_iv, crypto_version
       FROM resource_accounts WHERE id = $1 AND user_id = $2`,
      [accountId, userId],
    );
    if (!rows[0]) return null;
    return {
      passwordCiphertext: String(rows[0].password_ciphertext),
      passwordIv: String(rows[0].password_iv),
      cryptoVersion: Number(rows[0].crypto_version),
    };
  }

  async createAccount(input: CreateAccountInput): Promise<ResourceAccountRecord> {
    const client = await this.pool.connect();
    const now = new Date().toISOString();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO resource_accounts
         (id, user_id, name, email, password_ciphertext, password_iv, crypto_version, description, service_url, environment, tags_json, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          input.id,
          input.userId,
          input.name,
          input.email,
          input.passwordCiphertext,
          input.passwordIv,
          input.cryptoVersion,
          input.description,
          input.serviceUrl,
          input.environment,
          JSON.stringify(input.tags),
          now,
          now,
        ],
      );

      const uniqueProjectIds = Array.from(new Set(input.projectIds));
      for (const projectId of uniqueProjectIds) {
        const proj = await client.query(`SELECT id FROM projects WHERE id = $1 AND user_id = $2`, [
          projectId,
          input.userId,
        ]);
        if (proj.rows.length > 0) {
          await client.query(
            `INSERT INTO project_accounts (project_id, account_id, created_at)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [projectId, input.id, now],
          );
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const created = await this.getAccount(input.userId, input.id);
    if (!created) throw new Error('Failed to create account');
    return created;
  }

  async updateAccount(
    userId: string,
    accountId: string,
    input: UpdateAccountInput,
  ): Promise<ResourceAccountRecord | null> {
    const existing = await this.getAccount(userId, accountId);
    if (!existing) return null;

    const client = await this.pool.connect();
    const now = new Date().toISOString();
    try {
      await client.query('BEGIN');

      if (input.passwordCiphertext !== undefined && input.passwordIv !== undefined) {
        await client.query(
          `UPDATE resource_accounts
           SET name = $1, email = $2, password_ciphertext = $3, password_iv = $4, crypto_version = $5,
               description = $6, service_url = $7, environment = $8, tags_json = $9, updated_at = $10
           WHERE id = $11 AND user_id = $12`,
          [
            input.name ?? existing.name,
            input.email ?? existing.email,
            input.passwordCiphertext,
            input.passwordIv,
            input.cryptoVersion ?? 1,
            input.description ?? existing.description,
            input.serviceUrl ?? existing.serviceUrl,
            input.environment !== undefined ? input.environment : existing.environment,
            JSON.stringify(input.tags ?? existing.tags),
            now,
            accountId,
            userId,
          ],
        );
      } else {
        await client.query(
          `UPDATE resource_accounts
           SET name = $1, email = $2, description = $3, service_url = $4, environment = $5, tags_json = $6, updated_at = $7
           WHERE id = $8 AND user_id = $9`,
          [
            input.name ?? existing.name,
            input.email ?? existing.email,
            input.description ?? existing.description,
            input.serviceUrl ?? existing.serviceUrl,
            input.environment !== undefined ? input.environment : existing.environment,
            JSON.stringify(input.tags ?? existing.tags),
            now,
            accountId,
            userId,
          ],
        );
      }

      if (input.projectIds !== undefined) {
        await client.query(`DELETE FROM project_accounts WHERE account_id = $1`, [accountId]);
        const uniqueProjectIds = Array.from(new Set(input.projectIds));
        for (const projectId of uniqueProjectIds) {
          const proj = await client.query(`SELECT id FROM projects WHERE id = $1 AND user_id = $2`, [
            projectId,
            userId,
          ]);
          if (proj.rows.length > 0) {
            await client.query(
              `INSERT INTO project_accounts (project_id, account_id, created_at)
               VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
              [projectId, accountId, now],
            );
          }
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    return this.getAccount(userId, accountId);
  }

  async deleteAccount(userId: string, accountId: string): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM resource_accounts WHERE id = $1 AND user_id = $2`,
      [accountId, userId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  private async hydrateKeyVaultSecrets(
    rows: Record<string, unknown>[],
  ): Promise<KeyVaultSecretRecord[]> {
    if (rows.length === 0) return [];
    const secretIds = rows.map((r) => String(r.id));
    const { rows: linkRows } = await this.pool.query(
      `SELECT ps.secret_id, p.id AS project_id, p.name AS project_name, p.color AS project_color
       FROM project_secrets ps
       JOIN projects p ON p.id = ps.project_id
       WHERE ps.secret_id = ANY($1::text[])
       ORDER BY LOWER(p.name) ASC`,
      [secretIds],
    );

    const projectsBySecret = new Map<string, ProjectSummary[]>();
    for (const link of linkRows) {
      const sid = String(link.secret_id);
      const list = projectsBySecret.get(sid) ?? [];
      list.push({
        id: String(link.project_id),
        name: String(link.project_name),
        color: String(link.project_color) as ProjectColorId,
      });
      projectsBySecret.set(sid, list);
    }

    return rows.map((row) => {
      const accountId = row.account_id ? String(row.account_id) : null;
      const account: AccountSummary | null =
        accountId && row.account_name
          ? {
              id: accountId,
              name: String(row.account_name),
              email: row.account_email ? String(row.account_email) : '',
            }
          : null;
      const id = String(row.id);
      return {
        id,
        userId: String(row.user_id),
        name: String(row.name),
        description: String(row.description),
        environment: (row.environment ? String(row.environment) : null) as EnvironmentId | null,
        tags: parseTags(String(row.tags_json ?? '[]')),
        accountId,
        account,
        projects: projectsBySecret.get(id) ?? [],
        currentVersion: Number(row.current_version),
        encryptedSecretKey: String(row.encrypted_secret_key),
        secretKeyIv: String(row.secret_key_iv),
        expiresAt: row.expires_at ? String(row.expires_at) : null,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      };
    });
  }

  async listKeyVaultSecrets(
    userId: string,
    filter?: ListKeyVaultSecretsFilter,
  ): Promise<KeyVaultSecretRecord[]> {
    const conditions: string[] = ['s.user_id = $1'];
    const params: unknown[] = [userId];

    if (filter?.projectId) {
      params.push(filter.projectId);
      conditions.push(
        `EXISTS (SELECT 1 FROM project_secrets ps WHERE ps.secret_id = s.id AND ps.project_id = $${params.length})`,
      );
    } else if (filter?.unassigned) {
      conditions.push(`NOT EXISTS (SELECT 1 FROM project_secrets ps WHERE ps.secret_id = s.id)`);
    }

    if (filter?.accountId) {
      params.push(filter.accountId);
      conditions.push(`s.account_id = $${params.length}`);
    }

    if (filter?.env) {
      params.push(filter.env);
      conditions.push(`s.environment = $${params.length}`);
    }

    const { rows } = await this.pool.query(
      `SELECT s.id, s.user_id, s.name, s.description, s.environment, s.tags_json,
              s.account_id, a.name AS account_name, a.email AS account_email,
              s.current_version, s.encrypted_secret_key, s.secret_key_iv,
              s.expires_at, s.created_at, s.updated_at
       FROM keyvault_secrets s
       LEFT JOIN resource_accounts a ON a.id = s.account_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY s.updated_at DESC`,
      params,
    );

    let secrets = await this.hydrateKeyVaultSecrets(rows);

    if (filter?.tag) {
      const targetTag = filter.tag.trim().toLowerCase();
      secrets = secrets.filter((sec) => sec.tags.includes(targetTag));
    }

    if (filter?.q) {
      const needle = filter.q.trim().toLowerCase();
      secrets = secrets.filter(
        (sec) =>
          sec.name.toLowerCase().includes(needle) ||
          sec.description.toLowerCase().includes(needle) ||
          (sec.account?.name.toLowerCase().includes(needle) ?? false) ||
          sec.tags.some((t) => t.includes(needle)),
      );
    }

    return secrets;
  }

  async getKeyVaultSecret(userId: string, secretId: string): Promise<KeyVaultSecretDetail | null> {
    const { rows } = await this.pool.query(
      `SELECT s.id, s.user_id, s.name, s.description, s.environment, s.tags_json,
              s.account_id, a.name AS account_name, a.email AS account_email,
              s.current_version, s.encrypted_secret_key, s.secret_key_iv,
              s.expires_at, s.created_at, s.updated_at
       FROM keyvault_secrets s
       LEFT JOIN resource_accounts a ON a.id = s.account_id
       WHERE s.id = $1 AND s.user_id = $2`,
      [secretId, userId],
    );
    if (!rows[0]) return null;

    const { rows: verRows } = await this.pool.query(
      `SELECT id, version, created_at
       FROM keyvault_secret_versions
       WHERE secret_id = $1
       ORDER BY version DESC`,
      [secretId],
    );

    const hydrated = (await this.hydrateKeyVaultSecrets([rows[0]]))[0];
    return {
      ...hydrated,
      versions: verRows.map(
        (v): KeyVaultSecretVersionSummary => ({
          id: String(v.id),
          version: Number(v.version),
          createdAt: String(v.created_at),
        }),
      ),
    };
  }

  async getKeyVaultSecretPayload(
    userId: string,
    secretId: string,
    version?: number,
  ): Promise<KeyVaultSecretEncryptedPayload | null> {
    const { rows } = await this.pool.query(
      `SELECT id, current_version, encrypted_secret_key, secret_key_iv
       FROM keyvault_secrets
       WHERE id = $1 AND user_id = $2`,
      [secretId, userId],
    );
    if (!rows[0]) return null;

    const targetVersion = version ?? Number(rows[0].current_version);
    const { rows: verRows } = await this.pool.query(
      `SELECT version, value_ciphertext, value_iv, created_at
       FROM keyvault_secret_versions
       WHERE secret_id = $1 AND version = $2`,
      [secretId, targetVersion],
    );
    if (!verRows[0]) return null;

    return {
      secretId: String(rows[0].id),
      version: Number(verRows[0].version),
      encryptedSecretKey: String(rows[0].encrypted_secret_key),
      secretKeyIv: String(rows[0].secret_key_iv),
      valueCiphertext: String(verRows[0].value_ciphertext),
      valueIv: String(verRows[0].value_iv),
      createdAt: String(verRows[0].created_at),
    };
  }

  private handlePgConstraintError(err: unknown): never {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      throw new StorageConflictError(
        'A secret with this name already exists in one of the selected projects',
        'SECRET_NAME_CONFLICT',
      );
    }
    throw err;
  }

  async createKeyVaultSecret(input: CreateKeyVaultSecretInput): Promise<KeyVaultSecretDetail> {
    const client = await this.pool.connect();
    const now = new Date().toISOString();
    try {
      await client.query('BEGIN');

      let validAccountId: string | null = null;
      if (input.accountId) {
        const acc = await client.query(
          `SELECT id FROM resource_accounts WHERE id = $1 AND user_id = $2`,
          [input.accountId, input.userId],
        );
        if (acc.rows.length > 0) validAccountId = input.accountId;
      }

      await client.query(
        `INSERT INTO keyvault_secrets (
           id, user_id, name, description, environment, tags_json, account_id,
           current_version, encrypted_secret_key, secret_key_iv, expires_at, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10, $11, $12)`,
        [
          input.id,
          input.userId,
          input.name,
          input.description,
          input.environment,
          JSON.stringify(input.tags),
          validAccountId,
          input.encryptedSecretKey,
          input.secretKeyIv,
          input.expiresAt,
          now,
          now,
        ],
      );

      await client.query(
        `INSERT INTO keyvault_secret_versions (
           id, secret_id, version, value_ciphertext, value_iv, created_at
         ) VALUES ($1, $2, 1, $3, $4, $5)`,
        [crypto.randomUUID(), input.id, input.valueCiphertext, input.valueIv, now],
      );

      const seen = new Set<string>();
      for (const link of input.projectLinks) {
        if (seen.has(link.projectId)) continue;
        seen.add(link.projectId);
        const proj = await client.query(`SELECT id FROM projects WHERE id = $1 AND user_id = $2`, [
          link.projectId,
          input.userId,
        ]);
        if (proj.rows.length > 0) {
          await client.query(
            `INSERT INTO project_secrets (
               project_id, secret_id, secret_name, wrapped_secret_key, wrapped_secret_key_iv, created_at
             ) VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              link.projectId,
              input.id,
              input.name,
              link.wrappedSecretKey,
              link.wrappedSecretKeyIv,
              now,
            ],
          );
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      this.handlePgConstraintError(err);
    } finally {
      client.release();
    }

    const created = await this.getKeyVaultSecret(input.userId, input.id);
    if (!created) throw new Error('Failed to create KeyVault secret');
    return created;
  }

  async updateKeyVaultSecret(
    userId: string,
    secretId: string,
    input: UpdateKeyVaultSecretInput,
  ): Promise<KeyVaultSecretDetail | null> {
    const existing = await this.getKeyVaultSecret(userId, secretId);
    if (!existing) return null;

    const client = await this.pool.connect();
    const now = new Date().toISOString();
    const nextName = input.name ?? existing.name;

    try {
      await client.query('BEGIN');

      let nextVersion = existing.currentVersion;
      if (input.valueCiphertext !== undefined && input.valueIv !== undefined) {
        nextVersion = existing.currentVersion + 1;
        if (
          input.expectedNextVersion !== undefined &&
          input.expectedNextVersion !== nextVersion
        ) {
          throw new StorageConflictError(
            `Secret was updated concurrently; expected version v${nextVersion}`,
            'VERSION_CONFLICT',
          );
        }
        await client.query(
          `INSERT INTO keyvault_secret_versions (
             id, secret_id, version, value_ciphertext, value_iv, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6)`,
          [crypto.randomUUID(), secretId, nextVersion, input.valueCiphertext, input.valueIv, now],
        );
      }

      let nextAccountId = existing.accountId;
      if (input.accountId !== undefined) {
        if (input.accountId === null) {
          nextAccountId = null;
        } else {
          const acc = await client.query(
            `SELECT id FROM resource_accounts WHERE id = $1 AND user_id = $2`,
            [input.accountId, userId],
          );
          nextAccountId = acc.rows.length > 0 ? input.accountId : null;
        }
      }

      await client.query(
        `UPDATE keyvault_secrets
         SET name = $1, description = $2, environment = $3, tags_json = $4,
             account_id = $5, current_version = $6, expires_at = $7, updated_at = $8
         WHERE id = $9 AND user_id = $10`,
        [
          nextName,
          input.description ?? existing.description,
          input.environment !== undefined ? input.environment : existing.environment,
          JSON.stringify(input.tags ?? existing.tags),
          nextAccountId,
          nextVersion,
          input.expiresAt !== undefined ? input.expiresAt : existing.expiresAt,
          now,
          secretId,
          userId,
        ],
      );

      if (input.projectLinks !== undefined) {
        await client.query(`DELETE FROM project_secrets WHERE secret_id = $1`, [secretId]);
        const seen = new Set<string>();
        for (const link of input.projectLinks) {
          if (seen.has(link.projectId)) continue;
          seen.add(link.projectId);
          const proj = await client.query(`SELECT id FROM projects WHERE id = $1 AND user_id = $2`, [
            link.projectId,
            userId,
          ]);
          if (proj.rows.length > 0) {
            await client.query(
              `INSERT INTO project_secrets (
                 project_id, secret_id, secret_name, wrapped_secret_key, wrapped_secret_key_iv, created_at
               ) VALUES ($1, $2, $3, $4, $5, $6)`,
              [
                link.projectId,
                secretId,
                nextName,
                link.wrappedSecretKey,
                link.wrappedSecretKeyIv,
                now,
              ],
            );
          }
        }
      } else if (input.name !== undefined && input.name !== existing.name) {
        await client.query(`UPDATE project_secrets SET secret_name = $1 WHERE secret_id = $2`, [
          nextName,
          secretId,
        ]);
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      if (err instanceof StorageConflictError) throw err;
      this.handlePgConstraintError(err);
    } finally {
      client.release();
    }

    return this.getKeyVaultSecret(userId, secretId);
  }

  async appendKeyVaultSecretVersion(
    userId: string,
    secretId: string,
    valueCiphertext: string,
    valueIv: string,
    expectedNextVersion?: number,
  ): Promise<KeyVaultSecretDetail | null> {
    return this.updateKeyVaultSecret(userId, secretId, {
      valueCiphertext,
      valueIv,
      expectedNextVersion,
    });
  }

  async deleteKeyVaultSecret(userId: string, secretId: string): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM keyvault_secrets WHERE id = $1 AND user_id = $2`,
      [secretId, userId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async listProjectTokens(userId: string, projectId: string): Promise<KeyVaultTokenRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT id, user_id, project_id, name, token_prefix, last_used_at, expires_at, created_at
       FROM keyvault_tokens
       WHERE user_id = $1 AND project_id = $2
       ORDER BY created_at DESC`,
      [userId, projectId],
    );
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      projectId: String(r.project_id),
      name: String(r.name),
      tokenPrefix: String(r.token_prefix),
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      createdAt: String(r.created_at),
    }));
  }

  async createProjectToken(input: CreateKeyVaultTokenInput): Promise<KeyVaultTokenRecord> {
    const now = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO keyvault_tokens (
         id, user_id, project_id, name, token_prefix, token_hash, last_used_at, expires_at, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8)`,
      [
        input.id,
        input.userId,
        input.projectId,
        input.name,
        input.tokenPrefix,
        input.tokenHash,
        input.expiresAt,
        now,
      ],
    );
    return {
      id: input.id,
      userId: input.userId,
      projectId: input.projectId,
      name: input.name,
      tokenPrefix: input.tokenPrefix,
      lastUsedAt: null,
      expiresAt: input.expiresAt,
      createdAt: now,
    };
  }

  async deleteProjectToken(
    userId: string,
    projectId: string,
    tokenId: string,
  ): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM keyvault_tokens WHERE id = $1 AND project_id = $2 AND user_id = $3`,
      [tokenId, projectId, userId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async findProjectTokenByHash(
    projectId: string,
    tokenHash: string,
  ): Promise<KeyVaultTokenRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT id, user_id, project_id, name, token_prefix, last_used_at, expires_at, created_at
       FROM keyvault_tokens
       WHERE project_id = $1 AND token_hash = $2`,
      [projectId, tokenHash],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: String(r.id),
      userId: String(r.user_id),
      projectId: String(r.project_id),
      name: String(r.name),
      tokenPrefix: String(r.token_prefix),
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      createdAt: String(r.created_at),
    };
  }

  async touchProjectTokenLastUsed(tokenId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.pool.query(`UPDATE keyvault_tokens SET last_used_at = $1 WHERE id = $2`, [
      now,
      tokenId,
    ]);
  }

  async getRuntimeSecretByName(
    projectId: string,
    name: string,
    version?: number,
  ): Promise<RuntimeSecretRecord | null> {
    const { rows } =
      version !== undefined
        ? await this.pool.query(
            `SELECT s.id AS secret_id, s.user_id, ps.secret_name AS name, v.version,
                    ps.wrapped_secret_key, ps.wrapped_secret_key_iv,
                    v.value_ciphertext, v.value_iv, s.expires_at
             FROM project_secrets ps
             JOIN keyvault_secrets s ON s.id = ps.secret_id
             JOIN keyvault_secret_versions v ON v.secret_id = s.id AND v.version = $1
             WHERE ps.project_id = $2 AND ps.secret_name = $3`,
            [version, projectId, name],
          )
        : await this.pool.query(
            `SELECT s.id AS secret_id, s.user_id, ps.secret_name AS name, v.version,
                    ps.wrapped_secret_key, ps.wrapped_secret_key_iv,
                    v.value_ciphertext, v.value_iv, s.expires_at
             FROM project_secrets ps
             JOIN keyvault_secrets s ON s.id = ps.secret_id
             JOIN keyvault_secret_versions v ON v.secret_id = s.id AND v.version = s.current_version
             WHERE ps.project_id = $1 AND ps.secret_name = $2`,
            [projectId, name],
          );

    if (!rows[0]) return null;
    const row = rows[0];
    return {
      secretId: String(row.secret_id),
      userId: String(row.user_id),
      name: String(row.name),
      version: Number(row.version),
      wrappedSecretKey: String(row.wrapped_secret_key),
      wrappedSecretKeyIv: String(row.wrapped_secret_key_iv),
      valueCiphertext: String(row.value_ciphertext),
      valueIv: String(row.value_iv),
      expiresAt: row.expires_at ? String(row.expires_at) : null,
    };
  }

  async listRuntimeSecretsByProject(projectId: string): Promise<RuntimeSecretRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT s.id AS secret_id, s.user_id, ps.secret_name AS name, v.version,
              ps.wrapped_secret_key, ps.wrapped_secret_key_iv,
              v.value_ciphertext, v.value_iv, s.expires_at
       FROM project_secrets ps
       JOIN keyvault_secrets s ON s.id = ps.secret_id
       JOIN keyvault_secret_versions v ON v.secret_id = s.id AND v.version = s.current_version
       WHERE ps.project_id = $1
       ORDER BY ps.secret_name ASC`,
      [projectId],
    );

    return rows.map((row) => ({
      secretId: String(row.secret_id),
      userId: String(row.user_id),
      name: String(row.name),
      version: Number(row.version),
      wrappedSecretKey: String(row.wrapped_secret_key),
      wrappedSecretKeyIv: String(row.wrapped_secret_key_iv),
      valueCiphertext: String(row.value_ciphertext),
      valueIv: String(row.value_iv),
      expiresAt: row.expires_at ? String(row.expires_at) : null,
    }));
  }
}
