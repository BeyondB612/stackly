import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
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

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS users (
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
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'blue',
  encrypted_project_key TEXT,
  project_key_iv TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_user_name ON projects(user_id, name);

CREATE TABLE IF NOT EXISTS resource_accounts (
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
);

CREATE INDEX IF NOT EXISTS idx_accounts_user_updated ON resource_accounts(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_accounts_user_env ON resource_accounts(user_id, environment);

CREATE TABLE IF NOT EXISTS project_accounts (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES resource_accounts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, account_id)
);

CREATE INDEX IF NOT EXISTS idx_project_accounts_account ON project_accounts(account_id);

CREATE TABLE IF NOT EXISTS keyvault_secrets (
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
);

CREATE INDEX IF NOT EXISTS idx_kv_secrets_user_updated ON keyvault_secrets(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_kv_secrets_account ON keyvault_secrets(account_id);

CREATE TABLE IF NOT EXISTS keyvault_secret_versions (
  id TEXT PRIMARY KEY,
  secret_id TEXT NOT NULL REFERENCES keyvault_secrets(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  value_ciphertext TEXT NOT NULL,
  value_iv TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(secret_id, version)
);

CREATE INDEX IF NOT EXISTS idx_kv_versions_secret ON keyvault_secret_versions(secret_id, version DESC);

CREATE TABLE IF NOT EXISTS project_secrets (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  secret_id TEXT NOT NULL REFERENCES keyvault_secrets(id) ON DELETE CASCADE,
  secret_name TEXT NOT NULL,
  wrapped_secret_key TEXT NOT NULL,
  wrapped_secret_key_iv TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, secret_id),
  UNIQUE(project_id, secret_name)
);

CREATE INDEX IF NOT EXISTS idx_project_secrets_secret ON project_secrets(secret_id);

CREATE TABLE IF NOT EXISTS keyvault_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  last_used_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kv_tokens_project ON keyvault_tokens(project_id);
`;

interface RawUserRow {
  id: string;
  email: string;
  password_hash: string;
  kdf_salt: string;
  kdf_iterations: number;
  encrypted_vault_key: string;
  vault_key_iv: string;
  recovery_auth_hash: string | null;
  recovery_salt: string | null;
  recovery_encrypted_vault_key: string | null;
  recovery_vault_key_iv: string | null;
  recovery_created_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawProjectRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  color: string;
  encrypted_project_key: string | null;
  project_key_iv: string | null;
  account_count: number;
  secret_count: number;
  created_at: string;
  updated_at: string;
}

interface RawKeyVaultSecretRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  environment: string | null;
  tags_json: string;
  account_id: string | null;
  account_name: string | null;
  account_email: string | null;
  current_version: number;
  encrypted_secret_key: string;
  secret_key_iv: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawAccountRow {
  id: string;
  user_id: string;
  name: string;
  email: string;
  description: string;
  service_url: string;
  environment: string | null;
  tags_json: string;
  created_at: string;
  updated_at: string;
}

function mapUser(row: RawUserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    kdfSalt: row.kdf_salt,
    kdfIterations: row.kdf_iterations,
    encryptedVaultKey: row.encrypted_vault_key,
    vaultKeyIv: row.vault_key_iv,
    recoveryAuthHash: row.recovery_auth_hash ?? null,
    recoverySalt: row.recovery_salt ?? null,
    recoveryEncryptedVaultKey: row.recovery_encrypted_vault_key ?? null,
    recoveryVaultKeyIv: row.recovery_vault_key_iv ?? null,
    recoveryCreatedAt: row.recovery_created_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapProject(row: RawProjectRow): ProjectRecord {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    description: row.description,
    color: row.color as ProjectColorId,
    encryptedProjectKey: row.encrypted_project_key ?? null,
    projectKeyIv: row.project_key_iv ?? null,
    accountCount: Number(row.account_count ?? 0),
    secretCount: Number(row.secret_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

export class SqliteStorageAdapter implements StorageAdapter {
  private db: Database.Database;

  constructor(private readonly dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
  }

  private getTableColumns(table: string): Set<string> {
    const rows = this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    return new Set(rows.map((r) => r.name));
  }

  async init(): Promise<void> {
    this.db.exec(MIGRATION_SQL);

    const userCols = this.getTableColumns('users');
    for (const col of [
      'recovery_auth_hash',
      'recovery_salt',
      'recovery_encrypted_vault_key',
      'recovery_vault_key_iv',
      'recovery_created_at',
    ]) {
      if (!userCols.has(col)) {
        this.db.exec(`ALTER TABLE users ADD COLUMN ${col} TEXT`);
      }
    }
    if (userCols.has('name')) {
      this.db.exec('ALTER TABLE users DROP COLUMN name');
    }

    const projectCols = this.getTableColumns('projects');
    for (const col of ['encrypted_project_key', 'project_key_iv']) {
      if (!projectCols.has(col)) {
        this.db.exec(`ALTER TABLE projects ADD COLUMN ${col} TEXT`);
      }
    }
  }

  async close(): Promise<void> {
    this.db.close();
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
    this.db
      .prepare(
        `INSERT INTO users (
           id, email, password_hash, kdf_salt, kdf_iterations, encrypted_vault_key, vault_key_iv,
           recovery_auth_hash, recovery_salt, recovery_encrypted_vault_key, recovery_vault_key_iv, recovery_created_at,
           created_at, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
      );
    const created = await this.findUserById(input.id);
    if (!created) throw new Error('Failed to create user');
    return created;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare(`SELECT * FROM users WHERE email = ?`)
      .get(email.trim().toLowerCase()) as RawUserRow | undefined;
    return row ? mapUser(row) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare(`SELECT * FROM users WHERE id = ?`)
      .get(id) as RawUserRow | undefined;
    return row ? mapUser(row) : null;
  }

  async updateUserVault(userId: string, input: UpdateUserVaultInput): Promise<UserRecord | null> {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        `UPDATE users
         SET password_hash = ?, kdf_salt = ?, kdf_iterations = ?, encrypted_vault_key = ?, vault_key_iv = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.passwordHash,
        input.kdfSalt,
        input.kdfIterations,
        input.encryptedVaultKey,
        input.vaultKeyIv,
        now,
        userId,
      );
    if (info.changes === 0) return null;
    return this.findUserById(userId);
  }

  async updateUserRecovery(
    userId: string,
    input: UpdateUserRecoveryInput,
  ): Promise<UserRecord | null> {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        `UPDATE users
         SET recovery_auth_hash = ?, recovery_salt = ?, recovery_encrypted_vault_key = ?,
             recovery_vault_key_iv = ?, recovery_created_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.recoveryAuthHash,
        input.recoverySalt,
        input.recoveryEncryptedVaultKey,
        input.recoveryVaultKeyIv,
        now,
        now,
        userId,
      );
    if (info.changes === 0) return null;
    return this.findUserById(userId);
  }

  async createSession(input: Omit<SessionRecord, 'createdAt'>): Promise<SessionRecord> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.id, input.userId, input.tokenHash, input.expiresAt, now);
    return { ...input, createdAt: now };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const row = this.db
      .prepare(`SELECT id, user_id, token_hash, expires_at, created_at FROM sessions WHERE token_hash = ?`)
      .get(tokenHash) as
      | { id: string; user_id: string; token_hash: string; expires_at: string; created_at: string }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      tokenHash: row.token_hash,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    };
  }

  async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
    this.db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
  }

  async deleteSessionsByUserId(userId: string): Promise<void> {
    this.db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(userId);
  }

  async deleteExpiredSessions(nowIso: string): Promise<void> {
    this.db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).run(nowIso);
  }

  async listProjects(userId: string): Promise<ProjectRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT p.id, p.user_id, p.name, p.description, p.color,
                p.encrypted_project_key, p.project_key_iv,
                p.created_at, p.updated_at,
                (SELECT COUNT(*) FROM project_accounts pa WHERE pa.project_id = p.id) AS account_count,
                (SELECT COUNT(*) FROM project_secrets ps WHERE ps.project_id = p.id) AS secret_count
         FROM projects p
         WHERE p.user_id = ?
         ORDER BY p.name COLLATE NOCASE ASC`,
      )
      .all(userId) as RawProjectRow[];
    return rows.map(mapProject);
  }

  async getProject(
    userId: string,
    projectId: string,
  ): Promise<(ProjectRecord & { accountIds: string[] }) | null> {
    const row = this.db
      .prepare(
        `SELECT p.id, p.user_id, p.name, p.description, p.color,
                p.encrypted_project_key, p.project_key_iv,
                p.created_at, p.updated_at,
                (SELECT COUNT(*) FROM project_accounts pa WHERE pa.project_id = p.id) AS account_count,
                (SELECT COUNT(*) FROM project_secrets ps WHERE ps.project_id = p.id) AS secret_count
         FROM projects p
         WHERE p.user_id = ? AND p.id = ?`,
      )
      .get(userId, projectId) as RawProjectRow | undefined;
    if (!row) return null;

    const links = this.db
      .prepare(`SELECT account_id FROM project_accounts WHERE project_id = ?`)
      .all(projectId) as { account_id: string }[];

    return {
      ...mapProject(row),
      accountIds: links.map((l) => l.account_id),
    };
  }

  async createProject(input: CreateProjectInput): Promise<ProjectRecord> {
    const now = new Date().toISOString();
    const encKey = input.encryptedProjectKey ?? null;
    const keyIv = input.projectKeyIv ?? null;
    this.db
      .prepare(
        `INSERT INTO projects (
           id, user_id, name, description, color, encrypted_project_key, project_key_iv, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.id, input.userId, input.name, input.description, input.color, encKey, keyIv, now, now);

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
    this.db
      .prepare(
        `UPDATE projects
         SET encrypted_project_key = ?, project_key_iv = ?, updated_at = ?
         WHERE id = ? AND user_id = ? AND encrypted_project_key IS NULL`,
      )
      .run(encryptedProjectKey, projectKeyIv, now, projectId, userId);

    const updated = await this.getProject(userId, projectId);
    return updated;
  }

  async updateProject(
    userId: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectRecord | null> {
    const existing = await this.getProject(userId, projectId);
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE projects SET name = ?, description = ?, color = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        input.name ?? existing.name,
        input.description ?? existing.description,
        input.color ?? existing.color,
        now,
        projectId,
        userId,
      );

    const updated = await this.getProject(userId, projectId);
    return updated ? { ...updated } : null;
  }

  async deleteProject(userId: string, projectId: string): Promise<boolean> {
    const info = this.db
      .prepare(`DELETE FROM projects WHERE id = ? AND user_id = ?`)
      .run(projectId, userId);
    return info.changes > 0;
  }

  async syncProjectAccounts(
    userId: string,
    projectId: string,
    accountIds: string[],
  ): Promise<boolean> {
    const project = this.db
      .prepare(`SELECT id FROM projects WHERE id = ? AND user_id = ?`)
      .get(projectId, userId);
    if (!project) return false;

    const uniqueIds = Array.from(new Set(accountIds));
    const now = new Date().toISOString();

    const tx = this.db.transaction(() => {
      this.db.prepare(`DELETE FROM project_accounts WHERE project_id = ?`).run(projectId);
      if (uniqueIds.length === 0) return;

      const checkAccount = this.db.prepare(
        `SELECT id FROM resource_accounts WHERE id = ? AND user_id = ?`,
      );
      const insertLink = this.db.prepare(
        `INSERT OR IGNORE INTO project_accounts (project_id, account_id, created_at) VALUES (?, ?, ?)`,
      );

      for (const accountId of uniqueIds) {
        if (checkAccount.get(accountId, userId)) {
          insertLink.run(projectId, accountId, now);
        }
      }
    });

    tx();
    return true;
  }

  private loadProjectsForAccounts(accountIds: string[]): Map<string, ProjectSummary[]> {
    const map = new Map<string, ProjectSummary[]>();
    if (accountIds.length === 0) return map;

    const placeholders = accountIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT pa.account_id, p.id, p.name, p.color
         FROM project_accounts pa
         INNER JOIN projects p ON p.id = pa.project_id
         WHERE pa.account_id IN (${placeholders})
         ORDER BY p.name COLLATE NOCASE ASC`,
      )
      .all(...accountIds) as { account_id: string; id: string; name: string; color: string }[];

    for (const row of rows) {
      const list = map.get(row.account_id) ?? [];
      list.push({ id: row.id, name: row.name, color: row.color as ProjectColorId });
      map.set(row.account_id, list);
    }
    return map;
  }

  private hydrateAccounts(rows: RawAccountRow[]): ResourceAccountRecord[] {
    const projectsByAccount = this.loadProjectsForAccounts(rows.map((r) => r.id));
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: row.name,
      email: row.email,
      hasPassword: true,
      description: row.description,
      serviceUrl: row.service_url,
      environment: (row.environment as EnvironmentId | null) ?? null,
      tags: parseTags(row.tags_json),
      projects: projectsByAccount.get(row.id) ?? [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async listAccounts(userId: string, filter?: ListAccountsFilter): Promise<ResourceAccountRecord[]> {
    const conditions: string[] = ['a.user_id = ?'];
    const params: unknown[] = [userId];

    if (filter?.projectId) {
      conditions.push(
        `EXISTS (SELECT 1 FROM project_accounts pa WHERE pa.account_id = a.id AND pa.project_id = ?)`,
      );
      params.push(filter.projectId);
    } else if (filter?.unassigned) {
      conditions.push(`NOT EXISTS (SELECT 1 FROM project_accounts pa WHERE pa.account_id = a.id)`);
    }

    if (filter?.env) {
      conditions.push(`a.environment = ?`);
      params.push(filter.env);
    }

    const sql = `
      SELECT a.id, a.user_id, a.name, a.email, a.description, a.service_url,
             a.environment, a.tags_json, a.created_at, a.updated_at
      FROM resource_accounts a
      WHERE ${conditions.join(' AND ')}
      ORDER BY a.updated_at DESC
    `;

    const rows = this.db.prepare(sql).all(...params) as RawAccountRow[];
    let accounts = this.hydrateAccounts(rows);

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
    const row = this.db
      .prepare(
        `SELECT id, user_id, name, email, description, service_url, environment, tags_json, created_at, updated_at
         FROM resource_accounts WHERE id = ? AND user_id = ?`,
      )
      .get(accountId, userId) as RawAccountRow | undefined;
    if (!row) return null;
    return this.hydrateAccounts([row])[0];
  }

  async getAccountSecret(userId: string, accountId: string): Promise<AccountSecretRecord | null> {
    const row = this.db
      .prepare(
        `SELECT password_ciphertext, password_iv, crypto_version
         FROM resource_accounts WHERE id = ? AND user_id = ?`,
      )
      .get(accountId, userId) as
      | { password_ciphertext: string; password_iv: string; crypto_version: number }
      | undefined;
    if (!row) return null;
    return {
      passwordCiphertext: row.password_ciphertext,
      passwordIv: row.password_iv,
      cryptoVersion: row.crypto_version,
    };
  }

  async createAccount(input: CreateAccountInput): Promise<ResourceAccountRecord> {
    const now = new Date().toISOString();
    const uniqueProjectIds = Array.from(new Set(input.projectIds));

    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO resource_accounts
           (id, user_id, name, email, password_ciphertext, password_iv, crypto_version, description, service_url, environment, tags_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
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
        );

      if (uniqueProjectIds.length > 0) {
        const checkProject = this.db.prepare(`SELECT id FROM projects WHERE id = ? AND user_id = ?`);
        const insertLink = this.db.prepare(
          `INSERT OR IGNORE INTO project_accounts (project_id, account_id, created_at) VALUES (?, ?, ?)`,
        );
        for (const projectId of uniqueProjectIds) {
          if (checkProject.get(projectId, input.userId)) {
            insertLink.run(projectId, input.id, now);
          }
        }
      }
    });

    tx();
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

    const now = new Date().toISOString();

    const tx = this.db.transaction(() => {
      if (input.passwordCiphertext !== undefined && input.passwordIv !== undefined) {
        this.db
          .prepare(
            `UPDATE resource_accounts
             SET name = ?, email = ?, password_ciphertext = ?, password_iv = ?, crypto_version = ?,
                 description = ?, service_url = ?, environment = ?, tags_json = ?, updated_at = ?
             WHERE id = ? AND user_id = ?`,
          )
          .run(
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
          );
      } else {
        this.db
          .prepare(
            `UPDATE resource_accounts
             SET name = ?, email = ?, description = ?, service_url = ?, environment = ?, tags_json = ?, updated_at = ?
             WHERE id = ? AND user_id = ?`,
          )
          .run(
            input.name ?? existing.name,
            input.email ?? existing.email,
            input.description ?? existing.description,
            input.serviceUrl ?? existing.serviceUrl,
            input.environment !== undefined ? input.environment : existing.environment,
            JSON.stringify(input.tags ?? existing.tags),
            now,
            accountId,
            userId,
          );
      }

      if (input.projectIds !== undefined) {
        this.db.prepare(`DELETE FROM project_accounts WHERE account_id = ?`).run(accountId);
        const uniqueProjectIds = Array.from(new Set(input.projectIds));
        const checkProject = this.db.prepare(`SELECT id FROM projects WHERE id = ? AND user_id = ?`);
        const insertLink = this.db.prepare(
          `INSERT OR IGNORE INTO project_accounts (project_id, account_id, created_at) VALUES (?, ?, ?)`,
        );
        for (const projectId of uniqueProjectIds) {
          if (checkProject.get(projectId, userId)) {
            insertLink.run(projectId, accountId, now);
          }
        }
      }
    });

    tx();
    return this.getAccount(userId, accountId);
  }

  async deleteAccount(userId: string, accountId: string): Promise<boolean> {
    const info = this.db
      .prepare(`DELETE FROM resource_accounts WHERE id = ? AND user_id = ?`)
      .run(accountId, userId);
    return info.changes > 0;
  }

  private hydrateKeyVaultSecrets(rows: RawKeyVaultSecretRow[]): KeyVaultSecretRecord[] {
    if (rows.length === 0) return [];
    const secretIds = rows.map((r) => r.id);
    const placeholders = secretIds.map(() => '?').join(', ');
    const linkRows = this.db
      .prepare(
        `SELECT ps.secret_id, p.id AS project_id, p.name AS project_name, p.color AS project_color
         FROM project_secrets ps
         JOIN projects p ON p.id = ps.project_id
         WHERE ps.secret_id IN (${placeholders})
         ORDER BY p.name COLLATE NOCASE ASC`,
      )
      .all(...secretIds) as {
      secret_id: string;
      project_id: string;
      project_name: string;
      project_color: string;
    }[];

    const projectsBySecret = new Map<string, ProjectSummary[]>();
    for (const link of linkRows) {
      const list = projectsBySecret.get(link.secret_id) ?? [];
      list.push({
        id: link.project_id,
        name: link.project_name,
        color: link.project_color as ProjectColorId,
      });
      projectsBySecret.set(link.secret_id, list);
    }

    return rows.map((row) => {
      const account: AccountSummary | null =
        row.account_id && row.account_name
          ? { id: row.account_id, name: row.account_name, email: row.account_email ?? '' }
          : null;
      return {
        id: row.id,
        userId: row.user_id,
        name: row.name,
        description: row.description,
        environment: (row.environment as EnvironmentId | null) ?? null,
        tags: parseTags(row.tags_json),
        accountId: row.account_id ?? null,
        account,
        projects: projectsBySecret.get(row.id) ?? [],
        currentVersion: Number(row.current_version),
        encryptedSecretKey: row.encrypted_secret_key,
        secretKeyIv: row.secret_key_iv,
        expiresAt: row.expires_at ?? null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  async listKeyVaultSecrets(
    userId: string,
    filter?: ListKeyVaultSecretsFilter,
  ): Promise<KeyVaultSecretRecord[]> {
    const conditions: string[] = ['s.user_id = ?'];
    const params: unknown[] = [userId];

    if (filter?.projectId) {
      conditions.push(
        `EXISTS (SELECT 1 FROM project_secrets ps WHERE ps.secret_id = s.id AND ps.project_id = ?)`,
      );
      params.push(filter.projectId);
    } else if (filter?.unassigned) {
      conditions.push(`NOT EXISTS (SELECT 1 FROM project_secrets ps WHERE ps.secret_id = s.id)`);
    }

    if (filter?.accountId) {
      conditions.push(`s.account_id = ?`);
      params.push(filter.accountId);
    }

    if (filter?.env) {
      conditions.push(`s.environment = ?`);
      params.push(filter.env);
    }

    const rows = this.db
      .prepare(
        `SELECT s.id, s.user_id, s.name, s.description, s.environment, s.tags_json,
                s.account_id, a.name AS account_name, a.email AS account_email,
                s.current_version, s.encrypted_secret_key, s.secret_key_iv,
                s.expires_at, s.created_at, s.updated_at
         FROM keyvault_secrets s
         LEFT JOIN resource_accounts a ON a.id = s.account_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY s.updated_at DESC`,
      )
      .all(...params) as RawKeyVaultSecretRow[];

    let secrets = this.hydrateKeyVaultSecrets(rows);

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
    const row = this.db
      .prepare(
        `SELECT s.id, s.user_id, s.name, s.description, s.environment, s.tags_json,
                s.account_id, a.name AS account_name, a.email AS account_email,
                s.current_version, s.encrypted_secret_key, s.secret_key_iv,
                s.expires_at, s.created_at, s.updated_at
         FROM keyvault_secrets s
         LEFT JOIN resource_accounts a ON a.id = s.account_id
         WHERE s.id = ? AND s.user_id = ?`,
      )
      .get(secretId, userId) as RawKeyVaultSecretRow | undefined;
    if (!row) return null;

    const versions = this.db
      .prepare(
        `SELECT id, version, created_at
         FROM keyvault_secret_versions
         WHERE secret_id = ?
         ORDER BY version DESC`,
      )
      .all(secretId) as { id: string; version: number; created_at: string }[];

    const hydrated = this.hydrateKeyVaultSecrets([row])[0];
    return {
      ...hydrated,
      versions: versions.map(
        (v): KeyVaultSecretVersionSummary => ({
          id: v.id,
          version: Number(v.version),
          createdAt: v.created_at,
        }),
      ),
    };
  }

  async getKeyVaultSecretPayload(
    userId: string,
    secretId: string,
    version?: number,
  ): Promise<KeyVaultSecretEncryptedPayload | null> {
    const secret = this.db
      .prepare(
        `SELECT id, current_version, encrypted_secret_key, secret_key_iv
         FROM keyvault_secrets
         WHERE id = ? AND user_id = ?`,
      )
      .get(secretId, userId) as
      | {
          id: string;
          current_version: number;
          encrypted_secret_key: string;
          secret_key_iv: string;
        }
      | undefined;
    if (!secret) return null;

    const targetVersion = version ?? Number(secret.current_version);
    const verRow = this.db
      .prepare(
        `SELECT version, value_ciphertext, value_iv, created_at
         FROM keyvault_secret_versions
         WHERE secret_id = ? AND version = ?`,
      )
      .get(secretId, targetVersion) as
      | { version: number; value_ciphertext: string; value_iv: string; created_at: string }
      | undefined;
    if (!verRow) return null;

    return {
      secretId: secret.id,
      version: Number(verRow.version),
      encryptedSecretKey: secret.encrypted_secret_key,
      secretKeyIv: secret.secret_key_iv,
      valueCiphertext: verRow.value_ciphertext,
      valueIv: verRow.value_iv,
      createdAt: verRow.created_at,
    };
  }

  private assertValidAccountId(userId: string, accountId: string | null): string | null {
    if (!accountId) return null;
    const found = this.db
      .prepare(`SELECT id FROM resource_accounts WHERE id = ? AND user_id = ?`)
      .get(accountId, userId);
    return found ? accountId : null;
  }

  private handleSqliteConstraintError(err: unknown): never {
    const sqliteErr = err as { code?: string; message?: string };
    if (
      sqliteErr?.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      sqliteErr?.message?.includes('UNIQUE constraint failed: project_secrets.project_id, project_secrets.secret_name')
    ) {
      throw new StorageConflictError(
        'A secret with this name already exists in one of the selected projects',
        'SECRET_NAME_CONFLICT',
      );
    }
    throw err;
  }

  async createKeyVaultSecret(input: CreateKeyVaultSecretInput): Promise<KeyVaultSecretDetail> {
    const now = new Date().toISOString();
    const versionId = crypto.randomUUID();

    try {
      const tx = this.db.transaction(() => {
        const validAccountId = this.assertValidAccountId(input.userId, input.accountId);
        this.db
          .prepare(
            `INSERT INTO keyvault_secrets (
               id, user_id, name, description, environment, tags_json, account_id,
               current_version, encrypted_secret_key, secret_key_iv, expires_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
          )
          .run(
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
          );

        this.db
          .prepare(
            `INSERT INTO keyvault_secret_versions (
               id, secret_id, version, value_ciphertext, value_iv, created_at
             ) VALUES (?, ?, 1, ?, ?, ?)`,
          )
          .run(versionId, input.id, input.valueCiphertext, input.valueIv, now);

        if (input.projectLinks.length > 0) {
          const seen = new Set<string>();
          const checkProject = this.db.prepare(
            `SELECT id FROM projects WHERE id = ? AND user_id = ?`,
          );
          const insertLink = this.db.prepare(
            `INSERT INTO project_secrets (
               project_id, secret_id, secret_name, wrapped_secret_key, wrapped_secret_key_iv, created_at
             ) VALUES (?, ?, ?, ?, ?, ?)`,
          );
          for (const link of input.projectLinks) {
            if (seen.has(link.projectId)) continue;
            seen.add(link.projectId);
            if (checkProject.get(link.projectId, input.userId)) {
              insertLink.run(
                link.projectId,
                input.id,
                input.name,
                link.wrappedSecretKey,
                link.wrappedSecretKeyIv,
                now,
              );
            }
          }
        }
      });

      tx();
    } catch (err) {
      this.handleSqliteConstraintError(err);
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

    const now = new Date().toISOString();
    const nextName = input.name ?? existing.name;

    try {
      const tx = this.db.transaction(() => {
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
          this.db
            .prepare(
              `INSERT INTO keyvault_secret_versions (
                 id, secret_id, version, value_ciphertext, value_iv, created_at
               ) VALUES (?, ?, ?, ?, ?, ?)`,
            )
            .run(crypto.randomUUID(), secretId, nextVersion, input.valueCiphertext, input.valueIv, now);
        }

        const nextAccountId =
          input.accountId !== undefined
            ? this.assertValidAccountId(userId, input.accountId)
            : existing.accountId;

        this.db
          .prepare(
            `UPDATE keyvault_secrets
             SET name = ?, description = ?, environment = ?, tags_json = ?,
                 account_id = ?, current_version = ?, expires_at = ?, updated_at = ?
             WHERE id = ? AND user_id = ?`,
          )
          .run(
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
          );

        if (input.projectLinks !== undefined) {
          this.db.prepare(`DELETE FROM project_secrets WHERE secret_id = ?`).run(secretId);
          const seen = new Set<string>();
          const checkProject = this.db.prepare(
            `SELECT id FROM projects WHERE id = ? AND user_id = ?`,
          );
          const insertLink = this.db.prepare(
            `INSERT INTO project_secrets (
               project_id, secret_id, secret_name, wrapped_secret_key, wrapped_secret_key_iv, created_at
             ) VALUES (?, ?, ?, ?, ?, ?)`,
          );
          for (const link of input.projectLinks) {
            if (seen.has(link.projectId)) continue;
            seen.add(link.projectId);
            if (checkProject.get(link.projectId, userId)) {
              insertLink.run(
                link.projectId,
                secretId,
                nextName,
                link.wrappedSecretKey,
                link.wrappedSecretKeyIv,
                now,
              );
            }
          }
        } else if (input.name !== undefined && input.name !== existing.name) {
          this.db
            .prepare(`UPDATE project_secrets SET secret_name = ? WHERE secret_id = ?`)
            .run(nextName, secretId);
        }
      });

      tx();
    } catch (err) {
      if (err instanceof StorageConflictError) throw err;
      this.handleSqliteConstraintError(err);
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
    const info = this.db
      .prepare(`DELETE FROM keyvault_secrets WHERE id = ? AND user_id = ?`)
      .run(secretId, userId);
    return info.changes > 0;
  }

  async listProjectTokens(userId: string, projectId: string): Promise<KeyVaultTokenRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT id, user_id, project_id, name, token_prefix, last_used_at, expires_at, created_at
         FROM keyvault_tokens
         WHERE user_id = ? AND project_id = ?
         ORDER BY created_at DESC`,
      )
      .all(userId, projectId) as {
      id: string;
      user_id: string;
      project_id: string;
      name: string;
      token_prefix: string;
      last_used_at: string | null;
      expires_at: string | null;
      created_at: string;
    }[];

    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      projectId: r.project_id,
      name: r.name,
      tokenPrefix: r.token_prefix,
      lastUsedAt: r.last_used_at ?? null,
      expiresAt: r.expires_at ?? null,
      createdAt: r.created_at,
    }));
  }

  async createProjectToken(input: CreateKeyVaultTokenInput): Promise<KeyVaultTokenRecord> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO keyvault_tokens (
           id, user_id, project_id, name, token_prefix, token_hash, last_used_at, expires_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        input.id,
        input.userId,
        input.projectId,
        input.name,
        input.tokenPrefix,
        input.tokenHash,
        input.expiresAt,
        now,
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
    const info = this.db
      .prepare(`DELETE FROM keyvault_tokens WHERE id = ? AND project_id = ? AND user_id = ?`)
      .run(tokenId, projectId, userId);
    return info.changes > 0;
  }

  async findProjectTokenByHash(
    projectId: string,
    tokenHash: string,
  ): Promise<KeyVaultTokenRecord | null> {
    const row = this.db
      .prepare(
        `SELECT id, user_id, project_id, name, token_prefix, last_used_at, expires_at, created_at
         FROM keyvault_tokens
         WHERE project_id = ? AND token_hash = ?`,
      )
      .get(projectId, tokenHash) as
      | {
          id: string;
          user_id: string;
          project_id: string;
          name: string;
          token_prefix: string;
          last_used_at: string | null;
          expires_at: string | null;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      projectId: row.project_id,
      name: row.name,
      tokenPrefix: row.token_prefix,
      lastUsedAt: row.last_used_at ?? null,
      expiresAt: row.expires_at ?? null,
      createdAt: row.created_at,
    };
  }

  async touchProjectTokenLastUsed(tokenId: string): Promise<void> {
    const now = new Date().toISOString();
    this.db.prepare(`UPDATE keyvault_tokens SET last_used_at = ? WHERE id = ?`).run(now, tokenId);
  }

  async getRuntimeSecretByName(
    projectId: string,
    name: string,
    version?: number,
  ): Promise<RuntimeSecretRecord | null> {
    const row =
      version !== undefined
        ? (this.db
            .prepare(
              `SELECT s.id AS secret_id, s.user_id, ps.secret_name AS name, v.version,
                      ps.wrapped_secret_key, ps.wrapped_secret_key_iv,
                      v.value_ciphertext, v.value_iv, s.expires_at
               FROM project_secrets ps
               JOIN keyvault_secrets s ON s.id = ps.secret_id
               JOIN keyvault_secret_versions v ON v.secret_id = s.id AND v.version = ?
               WHERE ps.project_id = ? AND ps.secret_name = ?`,
            )
            .get(version, projectId, name) as
            | {
                secret_id: string;
                user_id: string;
                name: string;
                version: number;
                wrapped_secret_key: string;
                wrapped_secret_key_iv: string;
                value_ciphertext: string;
                value_iv: string;
                expires_at: string | null;
              }
            | undefined)
        : (this.db
            .prepare(
              `SELECT s.id AS secret_id, s.user_id, ps.secret_name AS name, v.version,
                      ps.wrapped_secret_key, ps.wrapped_secret_key_iv,
                      v.value_ciphertext, v.value_iv, s.expires_at
               FROM project_secrets ps
               JOIN keyvault_secrets s ON s.id = ps.secret_id
               JOIN keyvault_secret_versions v ON v.secret_id = s.id AND v.version = s.current_version
               WHERE ps.project_id = ? AND ps.secret_name = ?`,
            )
            .get(projectId, name) as
            | {
                secret_id: string;
                user_id: string;
                name: string;
                version: number;
                wrapped_secret_key: string;
                wrapped_secret_key_iv: string;
                value_ciphertext: string;
                value_iv: string;
                expires_at: string | null;
              }
            | undefined);

    if (!row) return null;
    return {
      secretId: row.secret_id,
      userId: row.user_id,
      name: row.name,
      version: Number(row.version),
      wrappedSecretKey: row.wrapped_secret_key,
      wrappedSecretKeyIv: row.wrapped_secret_key_iv,
      valueCiphertext: row.value_ciphertext,
      valueIv: row.value_iv,
      expiresAt: row.expires_at ?? null,
    };
  }

  async listRuntimeSecretsByProject(projectId: string): Promise<RuntimeSecretRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT s.id AS secret_id, s.user_id, ps.secret_name AS name, v.version,
                ps.wrapped_secret_key, ps.wrapped_secret_key_iv,
                v.value_ciphertext, v.value_iv, s.expires_at
         FROM project_secrets ps
         JOIN keyvault_secrets s ON s.id = ps.secret_id
         JOIN keyvault_secret_versions v ON v.secret_id = s.id AND v.version = s.current_version
         WHERE ps.project_id = ?
         ORDER BY ps.secret_name ASC`,
      )
      .all(projectId) as {
      secret_id: string;
      user_id: string;
      name: string;
      version: number;
      wrapped_secret_key: string;
      wrapped_secret_key_iv: string;
      value_ciphertext: string;
      value_iv: string;
      expires_at: string | null;
    }[];

    return rows.map((row) => ({
      secretId: row.secret_id,
      userId: row.user_id,
      name: row.name,
      version: Number(row.version),
      wrappedSecretKey: row.wrapped_secret_key,
      wrappedSecretKeyIv: row.wrapped_secret_key_iv,
      valueCiphertext: row.value_ciphertext,
      valueIv: row.value_iv,
      expiresAt: row.expires_at ?? null,
    }));
  }
}
