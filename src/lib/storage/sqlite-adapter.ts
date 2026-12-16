import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type {
  AccountSecretRecord,
  CreateAccountInput,
  CreateProjectInput,
  CreateUserInput,
  ListAccountsFilter,
  ProjectRecord,
  ProjectSummary,
  ResourceAccountRecord,
  SessionRecord,
  StorageAdapter,
  UpdateAccountInput,
  UpdateProjectInput,
  UpdateUserRecoveryInput,
  UpdateUserVaultInput,
  UserRecord,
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
  account_count: number;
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
    accountCount: Number(row.account_count ?? 0),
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

  async init(): Promise<void> {
    this.db.exec(MIGRATION_SQL);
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
        `SELECT p.id, p.user_id, p.name, p.description, p.color, p.created_at, p.updated_at,
                COUNT(pa.account_id) AS account_count
         FROM projects p
         LEFT JOIN project_accounts pa ON pa.project_id = p.id
         WHERE p.user_id = ?
         GROUP BY p.id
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
        `SELECT p.id, p.user_id, p.name, p.description, p.color, p.created_at, p.updated_at,
                COUNT(pa.account_id) AS account_count
         FROM projects p
         LEFT JOIN project_accounts pa ON pa.project_id = p.id
         WHERE p.user_id = ? AND p.id = ?
         GROUP BY p.id`,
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
    this.db
      .prepare(
        `INSERT INTO projects (id, user_id, name, description, color, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.id, input.userId, input.name, input.description, input.color, now, now);

    return {
      id: input.id,
      userId: input.userId,
      name: input.name,
      description: input.description,
      color: input.color,
      accountCount: 0,
      createdAt: now,
      updatedAt: now,
    };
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
}
