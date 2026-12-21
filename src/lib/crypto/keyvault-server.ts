import { createDecipheriv, createHash } from 'crypto';

const TOKEN_PREFIX = 'stk_kv_';
const GCM_TAG_LENGTH = 16;

export interface ParsedProjectBearerToken {
  tokenSecret: string;
  tokenHash: string;
  projectKeyBytes: Buffer;
}

export function sha256HexServer(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

function decodeBase64Url(input: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

/**
 * Parses `Authorization: Bearer stk_kv_<tokenSecret>.<projectKey>`
 * Validates structure, decodes the 32-byte raw projectKey, and computes SHA-256(tokenSecret).
 */
export function parseProjectBearerToken(authHeader: string | null): ParsedProjectBearerToken | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const raw = match[1].trim();
  if (!raw.startsWith(TOKEN_PREFIX)) return null;

  const rest = raw.slice(TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== rest.lastIndexOf('.')) return null;

  const tokenSecret = rest.slice(0, dotIdx);
  const projectKeyB64Url = rest.slice(dotIdx + 1);
  if (tokenSecret.length < 32 || projectKeyB64Url.length < 32) return null;

  const secretBytes = decodeBase64Url(tokenSecret);
  const projectKeyBytes = decodeBase64Url(projectKeyB64Url);
  if (!secretBytes || secretBytes.length !== 32) return null;
  if (!projectKeyBytes || projectKeyBytes.length !== 32) return null;

  return {
    tokenSecret,
    tokenHash: sha256HexServer(tokenSecret),
    projectKeyBytes,
  };
}

function decryptAes256GcmRaw(
  keyBytes: Buffer,
  ciphertextBase64: string,
  ivBase64: string,
  aad?: string,
): Buffer {
  const iv = Buffer.from(ivBase64, 'base64');
  const combined = Buffer.from(ciphertextBase64, 'base64');
  if (iv.length !== 12) {
    throw new Error('Invalid AES-GCM IV length');
  }
  if (combined.length < GCM_TAG_LENGTH) {
    throw new Error('Invalid AES-GCM ciphertext length');
  }

  const ciphertext = combined.subarray(0, combined.length - GCM_TAG_LENGTH);
  const authTag = combined.subarray(combined.length - GCM_TAG_LENGTH);

  const decipher = createDecipheriv('aes-256-gcm', keyBytes, iv);
  if (aad !== undefined) {
    decipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/**
 * Unwraps a 256-bit secretKey in RAM using the ephemeral projectKey extracted from the request's Bearer token.
 */
export function unwrapSecretKeyServer(
  projectKeyBytes: Buffer,
  wrappedSecretKeyBase64: string,
  wrappedSecretKeyIvBase64: string,
): Buffer {
  const secretKeyBytes = decryptAes256GcmRaw(
    projectKeyBytes,
    wrappedSecretKeyBase64,
    wrappedSecretKeyIvBase64,
  );
  if (secretKeyBytes.length !== 32) {
    throw new Error('Unwrapped secretKey has unexpected length');
  }
  return secretKeyBytes;
}

/**
 * Decrypts a KeyVault secret version in RAM using the unwrapped secretKey and AAD `${userId}:${secretId}:v${version}`.
 */
export function decryptKeyVaultValueServer(
  secretKeyBytes: Buffer,
  valueCiphertextBase64: string,
  valueIvBase64: string,
  userId: string,
  secretId: string,
  version: number,
): string {
  const aad = `${userId}:${secretId}:v${version}`;
  const plainBuf = decryptAes256GcmRaw(secretKeyBytes, valueCiphertextBase64, valueIvBase64, aad);
  return plainBuf.toString('utf8');
}
