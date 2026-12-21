import { base64ToBytes, bytesToBase64, randomBytes } from './vault';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const KEYVAULT_TOKEN_PREFIX = 'stk_kv_';

function getSubtle(): SubtleCrypto {
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) {
    throw new Error('WebCrypto API is unavailable in this environment');
  }
  return globalThis.crypto.subtle;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToBytes(padded + '='.repeat(padLen));
}

export function buildKeyVaultAad(
  userId: string,
  secretId: string,
  version: number,
): Uint8Array<ArrayBuffer> {
  return textEncoder.encode(`${userId}:${secretId}:v${version}`) as Uint8Array<ArrayBuffer>;
}

export async function generateProjectKeyBundle(vaultKey: CryptoKey): Promise<{
  projectKey: CryptoKey;
  encryptedProjectKey: string;
  projectKeyIv: string;
}> {
  const subtle = getSubtle();
  const projectKey = await subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt'],
  );
  const iv = randomBytes(12);
  const wrapped = await subtle.wrapKey('raw', projectKey, vaultKey, {
    name: 'AES-GCM',
    iv,
  });

  return {
    projectKey,
    encryptedProjectKey: bytesToBase64(new Uint8Array(wrapped)),
    projectKeyIv: bytesToBase64(iv),
  };
}

export async function unwrapProjectKey(
  vaultKey: CryptoKey,
  encryptedProjectKey: string,
  projectKeyIv: string,
  extractable = false,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  return subtle.unwrapKey(
    'raw',
    base64ToBytes(encryptedProjectKey),
    vaultKey,
    { name: 'AES-GCM', iv: base64ToBytes(projectKeyIv) },
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt'],
  );
}

export async function generateSecretKeyBundle(vaultKey: CryptoKey): Promise<{
  secretKey: CryptoKey;
  encryptedSecretKey: string;
  secretKeyIv: string;
}> {
  const subtle = getSubtle();
  const secretKey = await subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
  const iv = randomBytes(12);
  const wrapped = await subtle.wrapKey('raw', secretKey, vaultKey, {
    name: 'AES-GCM',
    iv,
  });

  return {
    secretKey,
    encryptedSecretKey: bytesToBase64(new Uint8Array(wrapped)),
    secretKeyIv: bytesToBase64(iv),
  };
}

export async function unwrapSecretKey(
  vaultKey: CryptoKey,
  encryptedSecretKey: string,
  secretKeyIv: string,
  extractable = false,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  return subtle.unwrapKey(
    'raw',
    base64ToBytes(encryptedSecretKey),
    vaultKey,
    { name: 'AES-GCM', iv: base64ToBytes(secretKeyIv) },
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt'],
  );
}

export async function wrapSecretKeyForProject(
  secretKey: CryptoKey,
  projectKey: CryptoKey,
): Promise<{
  wrappedSecretKey: string;
  wrappedSecretKeyIv: string;
}> {
  const subtle = getSubtle();
  const iv = randomBytes(12);
  const wrapped = await subtle.wrapKey('raw', secretKey, projectKey, {
    name: 'AES-GCM',
    iv,
  });

  return {
    wrappedSecretKey: bytesToBase64(new Uint8Array(wrapped)),
    wrappedSecretKeyIv: bytesToBase64(iv),
  };
}

export async function encryptKeyVaultValue(
  secretKey: CryptoKey,
  plaintext: string,
  userId: string,
  secretId: string,
  version: number,
): Promise<{
  valueCiphertext: string;
  valueIv: string;
}> {
  const subtle = getSubtle();
  const iv = randomBytes(12);
  const ciphertext = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: buildKeyVaultAad(userId, secretId, version),
    },
    secretKey,
    textEncoder.encode(plaintext),
  );

  return {
    valueCiphertext: bytesToBase64(new Uint8Array(ciphertext)),
    valueIv: bytesToBase64(iv),
  };
}

export async function decryptKeyVaultValue(
  secretKey: CryptoKey,
  valueCiphertext: string,
  valueIv: string,
  userId: string,
  secretId: string,
  version: number,
): Promise<string> {
  const subtle = getSubtle();
  const plainBuf = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: base64ToBytes(valueIv),
      additionalData: buildKeyVaultAad(userId, secretId, version),
    },
    secretKey,
    base64ToBytes(valueCiphertext),
  );
  return textDecoder.decode(plainBuf);
}

export async function sha256HexClient(input: string): Promise<string> {
  const subtle = getSubtle();
  const digest = await subtle.digest('SHA-256', textEncoder.encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Mints a zero-knowledge Project API Bearer Token entirely in the browser:
 *   stk_kv_<base64url(32-byte tokenSecret)>.<base64url(32-byte raw projectKey)>
 * Only `tokenHash = SHA-256(tokenSecret)` and `tokenPrefix` are sent to the server.
 */
export async function mintProjectTokenClient(projectKey: CryptoKey): Promise<{
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
}> {
  const subtle = getSubtle();
  const rawProjectKey = new Uint8Array(await subtle.exportKey('raw', projectKey));
  if (rawProjectKey.length !== 32) {
    throw new Error('Expected 256-bit projectKey');
  }

  const tokenSecret = bytesToBase64Url(randomBytes(32));
  const projectKeyPart = bytesToBase64Url(rawProjectKey);
  const rawToken = `${KEYVAULT_TOKEN_PREFIX}${tokenSecret}.${projectKeyPart}`;
  const tokenPrefix = `${KEYVAULT_TOKEN_PREFIX}${tokenSecret.slice(0, 8)}`;
  const tokenHash = await sha256HexClient(tokenSecret);

  return { rawToken, tokenPrefix, tokenHash };
}
