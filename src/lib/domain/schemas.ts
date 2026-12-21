import { z } from 'zod';

const BASE64_REGEX = /^[A-Za-z0-9+/]+=*$/;

const base64String = (minLen: number, maxLen: number) =>
  z
    .string()
    .trim()
    .min(minLen)
    .max(maxLen)
    .refine((val) => BASE64_REGEX.test(val), 'Must be valid base64');

export const serviceUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((val) => {
    if (val === '') return true;
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Service link must be a valid http:// or https:// URL');

export const projectColorSchema = z.enum([
  'blue',
  'emerald',
  'amber',
  'violet',
  'rose',
  'cyan',
  'zinc',
]);

export const environmentSchema = z.enum(['prod', 'staging', 'dev', 'personal']);

export const tagsSchema = z
  .array(z.string().trim().min(1).max(32))
  .max(12)
  .transform((tags) => {
    const seen = new Set<string>();
    const normalized: string[] = [];
    for (const raw of tags) {
      const tag = raw.toLowerCase();
      if (tag && !seen.has(tag)) {
        seen.add(tag);
        normalized.push(tag);
      }
    }
    return normalized;
  });

export const preloginSchema = z.object({
  email: z.string().trim().email().max(255),
});

export const signupSchema = z
  .object({
    email: z.string().trim().email('Valid email is required').max(255),
    authSecret: base64String(32, 128),
    kdfSalt: base64String(16, 64),
    kdfIterations: z.number().int().min(100_000).max(5_000_000),
    encryptedVaultKey: base64String(32, 256),
    vaultKeyIv: base64String(12, 32),
    recoveryAuthSecret: base64String(32, 128).optional(),
    recoverySalt: base64String(16, 64).optional(),
    recoveryEncryptedVaultKey: base64String(32, 256).optional(),
    recoveryVaultKeyIv: base64String(12, 32).optional(),
    inviteCode: z.string().trim().max(128).optional(),
  })
  .refine(
    (d) => {
      const count = [
        d.recoveryAuthSecret,
        d.recoverySalt,
        d.recoveryEncryptedVaultKey,
        d.recoveryVaultKeyIv,
      ].filter((v) => v !== undefined).length;
      return count === 0 || count === 4;
    },
    'All four recovery fields must be provided together',
  );

export const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  authSecret: base64String(32, 128),
});

export const rotateVaultKeySchema = z.object({
  currentAuthSecret: base64String(32, 128),
  newAuthSecret: base64String(32, 128),
  newKdfSalt: base64String(16, 64),
  newKdfIterations: z.number().int().min(100_000).max(5_000_000),
  newEncryptedVaultKey: base64String(32, 256),
  newVaultKeyIv: base64String(12, 32),
});

export const recoverySetupSchema = z.object({
  currentAuthSecret: base64String(32, 128),
  recoveryAuthSecret: base64String(32, 128),
  recoverySalt: base64String(16, 64),
  recoveryEncryptedVaultKey: base64String(32, 256),
  recoveryVaultKeyIv: base64String(12, 32),
});

export const recoveryPreloginSchema = z.object({
  email: z.string().trim().email().max(255),
});

export const recoveryVerifySchema = z.object({
  email: z.string().trim().email().max(255),
  recoveryAuthSecret: base64String(32, 128),
});

export const recoveryCompleteSchema = z.object({
  email: z.string().trim().email().max(255),
  recoveryAuthSecret: base64String(32, 128),
  newAuthSecret: base64String(32, 128),
  newKdfSalt: base64String(16, 64),
  newKdfIterations: z.number().int().min(100_000).max(5_000_000),
  newEncryptedVaultKey: base64String(32, 256),
  newVaultKeyIv: base64String(12, 32),
  newRecoveryAuthSecret: base64String(32, 128),
  newRecoverySalt: base64String(16, 64),
  newRecoveryEncryptedVaultKey: base64String(32, 256),
  newRecoveryVaultKeyIv: base64String(12, 32),
});

export const createProjectSchema = z
  .object({
    name: z.string().trim().min(1, 'Project name is required').max(120),
    description: z.string().trim().max(1000).optional().default(''),
    color: projectColorSchema.optional().default('blue'),
    encryptedProjectKey: base64String(16, 512).optional(),
    projectKeyIv: base64String(12, 32).optional(),
  })
  .refine(
    (data) =>
      (data.encryptedProjectKey === undefined && data.projectKeyIv === undefined) ||
      (data.encryptedProjectKey !== undefined && data.projectKeyIv !== undefined),
    'encryptedProjectKey and projectKeyIv must be provided together',
  );

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  color: projectColorSchema.optional(),
});

export const setProjectKeySchema = z.object({
  encryptedProjectKey: base64String(16, 512),
  projectKeyIv: base64String(12, 32),
});

export const syncProjectAccountsSchema = z.object({
  accountIds: z.array(z.string().uuid()).max(500),
});

export const secretNameSchema = z
  .string()
  .trim()
  .min(1, 'Secret name is required')
  .max(128, 'Secret name must be 128 characters or fewer')
  .regex(
    /^[A-Za-z0-9._-]+$/,
    'Secret name may only contain letters, numbers, dots, underscores, and hyphens',
  );

export const projectSecretLinkSchema = z.object({
  projectId: z.string().uuid(),
  wrappedSecretKey: base64String(16, 512),
  wrappedSecretKeyIv: base64String(12, 32),
});

const optionalIsoDateSchema = z
  .union([z.string().datetime({ offset: true }), z.literal(''), z.null()])
  .transform((val) => (val === '' ? null : val));

export const createKeyVaultSecretSchema = z.object({
  id: z.string().uuid(),
  name: secretNameSchema,
  description: z.string().trim().max(2000).optional().default(''),
  environment: environmentSchema.nullable().optional().default(null),
  tags: tagsSchema.optional().default([]),
  accountId: z.string().uuid().nullable().optional().default(null),
  expiresAt: optionalIsoDateSchema.optional().default(null),
  encryptedSecretKey: base64String(16, 512),
  secretKeyIv: base64String(12, 32),
  valueCiphertext: base64String(16, 131072),
  valueIv: base64String(12, 32),
  projectLinks: z.array(projectSecretLinkSchema).max(100).optional().default([]),
});

export const updateKeyVaultSecretSchema = z
  .object({
    name: secretNameSchema.optional(),
    description: z.string().trim().max(2000).optional(),
    environment: environmentSchema.nullable().optional(),
    tags: tagsSchema.optional(),
    accountId: z.string().uuid().nullable().optional(),
    expiresAt: optionalIsoDateSchema.optional(),
    valueCiphertext: base64String(16, 131072).optional(),
    valueIv: base64String(12, 32).optional(),
    expectedNextVersion: z.number().int().min(2).max(100000).optional(),
    projectLinks: z.array(projectSecretLinkSchema).max(100).optional(),
  })
  .refine(
    (data) =>
      (data.valueCiphertext === undefined && data.valueIv === undefined) ||
      (data.valueCiphertext !== undefined && data.valueIv !== undefined),
    'valueCiphertext and valueIv must be provided together',
  );

export const rollbackKeyVaultSecretSchema = z.object({
  targetVersion: z.number().int().min(1).max(100000),
  valueCiphertext: base64String(16, 131072),
  valueIv: base64String(12, 32),
  expectedNextVersion: z.number().int().min(2).max(100000),
});

export const createProjectTokenSchema = z.object({
  name: z.string().trim().min(1, 'Token name is required').max(120),
  tokenPrefix: z.string().trim().min(8).max(32),
  tokenHash: z.string().regex(/^[0-9a-f]{64}$/, 'tokenHash must be a 64-char hex SHA-256 digest'),
  expiresAt: optionalIsoDateSchema.optional().default(null),
});

export const createAccountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').max(120),
  email: z.string().trim().min(1, 'Account email or username is required').max(255),
  passwordCiphertext: base64String(16, 8192),
  passwordIv: base64String(12, 32),
  cryptoVersion: z.number().int().min(1).max(10).optional().default(1),
  description: z.string().trim().max(2000).optional().default(''),
  serviceUrl: serviceUrlSchema.optional().default(''),
  environment: environmentSchema.nullable().optional().default(null),
  tags: tagsSchema.optional().default([]),
  projectIds: z.array(z.string().uuid()).max(100).optional().default([]),
});

export const updateAccountSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    email: z.string().trim().min(1).max(255).optional(),
    passwordCiphertext: base64String(16, 8192).optional(),
    passwordIv: base64String(12, 32).optional(),
    cryptoVersion: z.number().int().min(1).max(10).optional(),
    description: z.string().trim().max(2000).optional(),
    serviceUrl: serviceUrlSchema.optional(),
    environment: environmentSchema.nullable().optional(),
    tags: tagsSchema.optional(),
    projectIds: z.array(z.string().uuid()).max(100).optional(),
  })
  .refine(
    (data) =>
      (data.passwordCiphertext === undefined && data.passwordIv === undefined) ||
      (data.passwordCiphertext !== undefined && data.passwordIv !== undefined),
    'passwordCiphertext and passwordIv must be provided together',
  );
