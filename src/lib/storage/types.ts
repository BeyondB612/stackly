import type { VaultParams } from '@/lib/crypto/vault';
import type { EnvironmentId, ProjectColorId } from '@/lib/utils';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  kdfSalt: string;
  kdfIterations: number;
  encryptedVaultKey: string;
  vaultKeyIv: string;
  recoveryAuthHash: string | null;
  recoverySalt: string | null;
  recoveryEncryptedVaultKey: string | null;
  recoveryVaultKeyIv: string | null;
  recoveryCreatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  hasRecoveryCode: boolean;
  recoveryCreatedAt: string | null;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  color: ProjectColorId;
}

export interface ProjectRecord {
  id: string;
  userId: string;
  name: string;
  description: string;
  color: ProjectColorId;
  accountCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ResourceAccountRecord {
  id: string;
  userId: string;
  name: string;
  email: string;
  hasPassword: boolean;
  description: string;
  serviceUrl: string;
  environment: EnvironmentId | null;
  tags: string[];
  projects: ProjectSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface AccountSecretRecord {
  passwordCiphertext: string;
  passwordIv: string;
  cryptoVersion: number;
}

export interface CreateUserInput {
  id: string;
  email: string;
  passwordHash: string;
  kdfSalt: string;
  kdfIterations: number;
  encryptedVaultKey: string;
  vaultKeyIv: string;
  recoveryAuthHash?: string | null;
  recoverySalt?: string | null;
  recoveryEncryptedVaultKey?: string | null;
  recoveryVaultKeyIv?: string | null;
}

export interface UpdateUserVaultInput {
  passwordHash: string;
  kdfSalt: string;
  kdfIterations: number;
  encryptedVaultKey: string;
  vaultKeyIv: string;
}

export interface UpdateUserRecoveryInput {
  recoveryAuthHash: string;
  recoverySalt: string;
  recoveryEncryptedVaultKey: string;
  recoveryVaultKeyIv: string;
}

export interface CreateProjectInput {
  id: string;
  userId: string;
  name: string;
  description: string;
  color: ProjectColorId;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  color?: ProjectColorId;
}

export interface ListAccountsFilter {
  projectId?: string;
  unassigned?: boolean;
  q?: string;
  env?: EnvironmentId;
  tag?: string;
}

export interface CreateAccountInput {
  id: string;
  userId: string;
  name: string;
  email: string;
  passwordCiphertext: string;
  passwordIv: string;
  cryptoVersion: number;
  description: string;
  serviceUrl: string;
  environment: EnvironmentId | null;
  tags: string[];
  projectIds: string[];
}

export interface UpdateAccountInput {
  name?: string;
  email?: string;
  passwordCiphertext?: string;
  passwordIv?: string;
  cryptoVersion?: number;
  description?: string;
  serviceUrl?: string;
  environment?: EnvironmentId | null;
  tags?: string[];
  projectIds?: string[];
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    hasRecoveryCode: Boolean(
      user.recoveryAuthHash &&
        user.recoverySalt &&
        user.recoveryEncryptedVaultKey &&
        user.recoveryVaultKeyIv,
    ),
    recoveryCreatedAt: user.recoveryCreatedAt,
    createdAt: user.createdAt,
  };
}

export function toVaultParams(user: UserRecord): VaultParams {
  return {
    kdfSalt: user.kdfSalt,
    kdfIterations: user.kdfIterations,
    encryptedVaultKey: user.encryptedVaultKey,
    vaultKeyIv: user.vaultKeyIv,
  };
}

export interface StorageAdapter {
  init(): Promise<void>;
  close(): Promise<void>;

  // Users
  createUser(input: CreateUserInput): Promise<UserRecord>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  updateUserVault(userId: string, input: UpdateUserVaultInput): Promise<UserRecord | null>;
  updateUserRecovery(userId: string, input: UpdateUserRecoveryInput): Promise<UserRecord | null>;

  // Sessions
  createSession(input: Omit<SessionRecord, 'createdAt'>): Promise<SessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  deleteSessionByTokenHash(tokenHash: string): Promise<void>;
  deleteSessionsByUserId(userId: string): Promise<void>;
  deleteExpiredSessions(nowIso: string): Promise<void>;

  // Projects
  listProjects(userId: string): Promise<ProjectRecord[]>;
  getProject(userId: string, projectId: string): Promise<(ProjectRecord & { accountIds: string[] }) | null>;
  createProject(input: CreateProjectInput): Promise<ProjectRecord>;
  updateProject(userId: string, projectId: string, input: UpdateProjectInput): Promise<ProjectRecord | null>;
  deleteProject(userId: string, projectId: string): Promise<boolean>;
  syncProjectAccounts(userId: string, projectId: string, accountIds: string[]): Promise<boolean>;

  // Resource Accounts
  listAccounts(userId: string, filter?: ListAccountsFilter): Promise<ResourceAccountRecord[]>;
  getAccount(userId: string, accountId: string): Promise<ResourceAccountRecord | null>;
  getAccountSecret(userId: string, accountId: string): Promise<AccountSecretRecord | null>;
  createAccount(input: CreateAccountInput): Promise<ResourceAccountRecord>;
  updateAccount(
    userId: string,
    accountId: string,
    input: UpdateAccountInput,
  ): Promise<ResourceAccountRecord | null>;
  deleteAccount(userId: string, accountId: string): Promise<boolean>;
}
