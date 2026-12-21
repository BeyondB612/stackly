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

export interface AccountSummary {
  id: string;
  name: string;
  email: string;
}

export interface ProjectRecord {
  id: string;
  userId: string;
  name: string;
  description: string;
  color: ProjectColorId;
  encryptedProjectKey: string | null;
  projectKeyIv: string | null;
  accountCount: number;
  secretCount: number;
  createdAt: string;
  updatedAt: string;
}

export class StorageConflictError extends Error {
  readonly code: string;
  constructor(message: string, code = 'CONFLICT') {
    super(message);
    this.name = 'StorageConflictError';
    this.code = code;
  }
}

export interface KeyVaultSecretRecord {
  id: string;
  userId: string;
  name: string;
  description: string;
  environment: EnvironmentId | null;
  tags: string[];
  accountId: string | null;
  account: AccountSummary | null;
  projects: ProjectSummary[];
  currentVersion: number;
  encryptedSecretKey: string;
  secretKeyIv: string;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KeyVaultSecretVersionSummary {
  id: string;
  version: number;
  createdAt: string;
}

export interface KeyVaultSecretDetail extends KeyVaultSecretRecord {
  versions: KeyVaultSecretVersionSummary[];
}

export interface KeyVaultSecretEncryptedPayload {
  secretId: string;
  version: number;
  encryptedSecretKey: string;
  secretKeyIv: string;
  valueCiphertext: string;
  valueIv: string;
  createdAt: string;
}

export interface ProjectSecretLinkInput {
  projectId: string;
  wrappedSecretKey: string;
  wrappedSecretKeyIv: string;
}

export interface ListKeyVaultSecretsFilter {
  projectId?: string;
  accountId?: string;
  unassigned?: boolean;
  q?: string;
  env?: EnvironmentId;
  tag?: string;
}

export interface CreateKeyVaultSecretInput {
  id: string;
  userId: string;
  name: string;
  description: string;
  environment: EnvironmentId | null;
  tags: string[];
  accountId: string | null;
  expiresAt: string | null;
  encryptedSecretKey: string;
  secretKeyIv: string;
  valueCiphertext: string;
  valueIv: string;
  projectLinks: ProjectSecretLinkInput[];
}

export interface UpdateKeyVaultSecretInput {
  name?: string;
  description?: string;
  environment?: EnvironmentId | null;
  tags?: string[];
  accountId?: string | null;
  expiresAt?: string | null;
  valueCiphertext?: string;
  valueIv?: string;
  expectedNextVersion?: number;
  projectLinks?: ProjectSecretLinkInput[];
}

export interface KeyVaultTokenRecord {
  id: string;
  userId: string;
  projectId: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreateKeyVaultTokenInput {
  id: string;
  userId: string;
  projectId: string;
  name: string;
  tokenPrefix: string;
  tokenHash: string;
  expiresAt: string | null;
}

export interface RuntimeSecretRecord {
  secretId: string;
  userId: string;
  name: string;
  version: number;
  wrappedSecretKey: string;
  wrappedSecretKeyIv: string;
  valueCiphertext: string;
  valueIv: string;
  expiresAt: string | null;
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
  encryptedProjectKey?: string | null;
  projectKeyIv?: string | null;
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
  setProjectKey(
    userId: string,
    projectId: string,
    encryptedProjectKey: string,
    projectKeyIv: string,
  ): Promise<ProjectRecord | null>;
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

  // KeyVault Secrets
  listKeyVaultSecrets(userId: string, filter?: ListKeyVaultSecretsFilter): Promise<KeyVaultSecretRecord[]>;
  getKeyVaultSecret(userId: string, secretId: string): Promise<KeyVaultSecretDetail | null>;
  getKeyVaultSecretPayload(
    userId: string,
    secretId: string,
    version?: number,
  ): Promise<KeyVaultSecretEncryptedPayload | null>;
  createKeyVaultSecret(input: CreateKeyVaultSecretInput): Promise<KeyVaultSecretDetail>;
  updateKeyVaultSecret(
    userId: string,
    secretId: string,
    input: UpdateKeyVaultSecretInput,
  ): Promise<KeyVaultSecretDetail | null>;
  appendKeyVaultSecretVersion(
    userId: string,
    secretId: string,
    valueCiphertext: string,
    valueIv: string,
    expectedNextVersion?: number,
  ): Promise<KeyVaultSecretDetail | null>;
  deleteKeyVaultSecret(userId: string, secretId: string): Promise<boolean>;

  // KeyVault Project API Tokens & Runtime Lookup
  listProjectTokens(userId: string, projectId: string): Promise<KeyVaultTokenRecord[]>;
  createProjectToken(input: CreateKeyVaultTokenInput): Promise<KeyVaultTokenRecord>;
  deleteProjectToken(userId: string, projectId: string, tokenId: string): Promise<boolean>;
  findProjectTokenByHash(projectId: string, tokenHash: string): Promise<KeyVaultTokenRecord | null>;
  touchProjectTokenLastUsed(tokenId: string): Promise<void>;
  getRuntimeSecretByName(
    projectId: string,
    name: string,
    version?: number,
  ): Promise<RuntimeSecretRecord | null>;
  listRuntimeSecretsByProject(projectId: string): Promise<RuntimeSecretRecord[]>;
}
