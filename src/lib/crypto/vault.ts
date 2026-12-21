export const DEFAULT_KDF_ITERATIONS = 600_000;
export const CRYPTO_VERSION = 1;
export const RECOVERY_CODE_LENGTH = 24;
export const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 unambiguous chars (5 bits each = 120 bits)

export interface VaultParams {
  kdfSalt: string;
  kdfIterations: number;
  encryptedVaultKey: string;
  vaultKeyIv: string;
}

export interface RecoveryVaultPayload {
  recoveryAuthSecret: string;
  recoverySalt: string;
  recoveryEncryptedVaultKey: string;
  recoveryVaultKeyIv: string;
}

export interface EncryptedSecretPayload {
  passwordCiphertext: string;
  passwordIv: string;
  cryptoVersion: number;
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      'WebCrypto API is unavailable. Stackly requires HTTPS (or localhost) for zero-knowledge encryption.',
    );
  }
  return subtle;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    const out = new Uint8Array(new ArrayBuffer(buf.length));
    out.set(buf);
    return out;
  }
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function utf8ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(value);
  const out = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  out.set(encoded);
  return out;
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(length));
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function generateSaltBase64(length = 16): string {
  return bytesToBase64(randomBytes(length));
}

export async function deriveKeysFromPassphrase(
  passphrase: string,
  kdfSaltBase64: string,
  iterations = DEFAULT_KDF_ITERATIONS,
): Promise<{ authSecret: string; kek: CryptoKey }> {
  const subtle = getSubtle();
  const saltBytes = base64ToBytes(kdfSaltBase64);

  const baseKey = await subtle.importKey(
    'raw',
    utf8ToBytes(passphrase),
    'PBKDF2',
    false,
    ['deriveBits'],
  );

  const masterBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256,
  );

  const hkdfKey = await subtle.importKey('raw', masterBits, 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ]);

  const authBits = await subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltBytes,
      info: utf8ToBytes('stackly-auth-v1'),
    },
    hkdfKey,
    256,
  );

  const kek = await subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltBytes,
      info: utf8ToBytes('stackly-kek-v1'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );

  return {
    authSecret: bytesToBase64(new Uint8Array(authBits)),
    kek,
  };
}

export function generateRecoveryCode(): string {
  const bytes = randomBytes(RECOVERY_CODE_LENGTH);
  let raw = '';
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i += 1) {
    // 256 is an exact multiple of 32 (RECOVERY_ALPHABET.length), so & 31 is completely unbiased
    raw += RECOVERY_ALPHABET[bytes[i] & 31];
  }
  return formatRecoveryCode(raw);
}

export function formatRecoveryCode(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return cleaned.match(/.{1,4}/g)?.join('-') ?? cleaned;
}

export function normalizeRecoveryCode(code: string): string {
  const normalized = code.replace(/[\s-]+/g, '').toUpperCase();
  if (normalized.length !== RECOVERY_CODE_LENGTH) {
    throw new Error('Recovery code must be exactly 24 characters.');
  }
  for (const ch of normalized) {
    if (!RECOVERY_ALPHABET.includes(ch)) {
      throw new Error(`Recovery code contains invalid character "${ch}".`);
    }
  }
  return normalized;
}

export async function deriveKeysFromRecoveryCode(
  recoveryCode: string,
  recoverySaltBase64: string,
  iterations = DEFAULT_KDF_ITERATIONS,
): Promise<{ recoveryAuthSecret: string; recoveryKek: CryptoKey }> {
  const subtle = getSubtle();
  const normalized = normalizeRecoveryCode(recoveryCode);
  const saltBytes = base64ToBytes(recoverySaltBase64);

  const baseKey = await subtle.importKey(
    'raw',
    utf8ToBytes(normalized),
    'PBKDF2',
    false,
    ['deriveBits'],
  );

  const masterBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256,
  );

  const hkdfKey = await subtle.importKey('raw', masterBits, 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ]);

  const authBits = await subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltBytes,
      info: utf8ToBytes('stackly-recovery-auth-v1'),
    },
    hkdfKey,
    256,
  );

  const recoveryKek = await subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltBytes,
      info: utf8ToBytes('stackly-recovery-kek-v1'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );

  return {
    recoveryAuthSecret: bytesToBase64(new Uint8Array(authBits)),
    recoveryKek,
  };
}

export async function createNewVaultBundle(
  passphrase: string,
  iterations = DEFAULT_KDF_ITERATIONS,
): Promise<
  VaultParams &
    RecoveryVaultPayload & {
      authSecret: string;
      recoveryCode: string;
      vaultKey: CryptoKey;
    }
> {
  const subtle = getSubtle();
  const kdfSalt = generateSaltBase64(16);
  const { authSecret, kek } = await deriveKeysFromPassphrase(passphrase, kdfSalt, iterations);

  const rawDek = await subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
  );

  const vaultKeyIvBytes = randomBytes(12);
  const wrapped = await subtle.wrapKey('raw', rawDek, kek, {
    name: 'AES-GCM',
    iv: vaultKeyIvBytes,
  });

  const encryptedVaultKey = bytesToBase64(new Uint8Array(wrapped));
  const vaultKeyIv = bytesToBase64(vaultKeyIvBytes);

  // Also wrap a second copy of the same DEK under a fresh 24-char Recovery Code
  const recoveryCode = generateRecoveryCode();
  const recoverySalt = generateSaltBase64(16);
  const { recoveryAuthSecret, recoveryKek } = await deriveKeysFromRecoveryCode(
    recoveryCode,
    recoverySalt,
    iterations,
  );
  const recoveryIvBytes = randomBytes(12);
  const recoveryWrapped = await subtle.wrapKey('raw', rawDek, recoveryKek, {
    name: 'AES-GCM',
    iv: recoveryIvBytes,
  });

  // Re-unwrap as non-extractable for active in-memory use
  const vaultKey = await subtle.unwrapKey(
    'raw',
    wrapped,
    kek,
    { name: 'AES-GCM', iv: vaultKeyIvBytes },
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
  );

  return {
    authSecret,
    kdfSalt,
    kdfIterations: iterations,
    encryptedVaultKey,
    vaultKeyIv,
    recoveryCode,
    recoveryAuthSecret,
    recoverySalt,
    recoveryEncryptedVaultKey: bytesToBase64(new Uint8Array(recoveryWrapped)),
    recoveryVaultKeyIv: bytesToBase64(recoveryIvBytes),
    vaultKey,
  };
}

export async function createRecoveryBundleFromPassphrase(
  currentPassphrase: string,
  currentVault: VaultParams,
): Promise<
  RecoveryVaultPayload & {
    currentAuthSecret: string;
    recoveryCode: string;
  }
> {
  const subtle = getSubtle();
  const { authSecret: currentAuthSecret, kek } = await deriveKeysFromPassphrase(
    currentPassphrase,
    currentVault.kdfSalt,
    currentVault.kdfIterations,
  );

  const extractableDek = await unwrapVaultKey(
    kek,
    currentVault.encryptedVaultKey,
    currentVault.vaultKeyIv,
    true,
  );

  const recoveryCode = generateRecoveryCode();
  const recoverySalt = generateSaltBase64(16);
  const { recoveryAuthSecret, recoveryKek } = await deriveKeysFromRecoveryCode(
    recoveryCode,
    recoverySalt,
    currentVault.kdfIterations,
  );

  const recoveryIvBytes = randomBytes(12);
  const recoveryWrapped = await subtle.wrapKey('raw', extractableDek, recoveryKek, {
    name: 'AES-GCM',
    iv: recoveryIvBytes,
  });

  return {
    currentAuthSecret,
    recoveryCode,
    recoveryAuthSecret,
    recoverySalt,
    recoveryEncryptedVaultKey: bytesToBase64(new Uint8Array(recoveryWrapped)),
    recoveryVaultKeyIv: bytesToBase64(recoveryIvBytes),
  };
}

export async function recoverVaultWithCode(
  recoveryCode: string,
  recoverySalt: string,
  recoveryIterations: number,
  recoveryEncryptedVaultKey: string,
  recoveryVaultKeyIv: string,
  newPassphrase: string,
  newIterations = DEFAULT_KDF_ITERATIONS,
): Promise<{
  recoveryAuthSecret: string;
  newAuthSecret: string;
  newKdfSalt: string;
  newKdfIterations: number;
  newEncryptedVaultKey: string;
  newVaultKeyIv: string;
  newRecoveryCode: string;
  newRecoveryAuthSecret: string;
  newRecoverySalt: string;
  newRecoveryEncryptedVaultKey: string;
  newRecoveryVaultKeyIv: string;
  vaultKey: CryptoKey;
}> {
  const subtle = getSubtle();
  const { recoveryAuthSecret, recoveryKek } = await deriveKeysFromRecoveryCode(
    recoveryCode,
    recoverySalt,
    recoveryIterations,
  );

  const extractableDek = await unwrapVaultKey(
    recoveryKek,
    recoveryEncryptedVaultKey,
    recoveryVaultKeyIv,
    true,
  );

  const newKdfSalt = generateSaltBase64(16);
  const { authSecret: newAuthSecret, kek: newKek } = await deriveKeysFromPassphrase(
    newPassphrase,
    newKdfSalt,
    newIterations,
  );

  const newVaultKeyIvBytes = randomBytes(12);
  const wrapped = await subtle.wrapKey('raw', extractableDek, newKek, {
    name: 'AES-GCM',
    iv: newVaultKeyIvBytes,
  });

  const newEncryptedVaultKey = bytesToBase64(new Uint8Array(wrapped));
  const newVaultKeyIv = bytesToBase64(newVaultKeyIvBytes);

  // Rotate the Recovery Code atomically so the consumed code cannot be replayed
  const newRecoveryCode = generateRecoveryCode();
  const newRecoverySalt = generateSaltBase64(16);
  const { recoveryAuthSecret: newRecoveryAuthSecret, recoveryKek: newRecoveryKek } =
    await deriveKeysFromRecoveryCode(newRecoveryCode, newRecoverySalt, newIterations);
  const newRecoveryIvBytes = randomBytes(12);
  const newRecoveryWrapped = await subtle.wrapKey('raw', extractableDek, newRecoveryKek, {
    name: 'AES-GCM',
    iv: newRecoveryIvBytes,
  });

  const vaultKey = await unwrapVaultKey(newKek, newEncryptedVaultKey, newVaultKeyIv, false);

  return {
    recoveryAuthSecret,
    newAuthSecret,
    newKdfSalt,
    newKdfIterations: newIterations,
    newEncryptedVaultKey,
    newVaultKeyIv,
    newRecoveryCode,
    newRecoveryAuthSecret,
    newRecoverySalt,
    newRecoveryEncryptedVaultKey: bytesToBase64(new Uint8Array(newRecoveryWrapped)),
    newRecoveryVaultKeyIv: bytesToBase64(newRecoveryIvBytes),
    vaultKey,
  };
}

export async function unwrapVaultKey(
  kek: CryptoKey,
  encryptedVaultKey: string,
  vaultKeyIv: string,
  extractable = false,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  return subtle.unwrapKey(
    'raw',
    base64ToBytes(encryptedVaultKey),
    kek,
    { name: 'AES-GCM', iv: base64ToBytes(vaultKeyIv) },
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
  );
}

export async function unlockVault(
  passphrase: string,
  vaultParams: VaultParams,
): Promise<{ authSecret: string; vaultKey: CryptoKey }> {
  const { authSecret, kek } = await deriveKeysFromPassphrase(
    passphrase,
    vaultParams.kdfSalt,
    vaultParams.kdfIterations,
  );
  const vaultKey = await unwrapVaultKey(
    kek,
    vaultParams.encryptedVaultKey,
    vaultParams.vaultKeyIv,
    false,
  );
  return { authSecret, vaultKey };
}

export async function rotateVaultPassphrase(
  currentPassphrase: string,
  newPassphrase: string,
  currentVault: VaultParams,
  newIterations = DEFAULT_KDF_ITERATIONS,
): Promise<{
  currentAuthSecret: string;
  newAuthSecret: string;
  newKdfSalt: string;
  newKdfIterations: number;
  newEncryptedVaultKey: string;
  newVaultKeyIv: string;
  vaultKey: CryptoKey;
}> {
  const subtle = getSubtle();
  const { authSecret: currentAuthSecret, kek: currentKek } = await deriveKeysFromPassphrase(
    currentPassphrase,
    currentVault.kdfSalt,
    currentVault.kdfIterations,
  );

  // Transiently extractable only to re-wrap under the new KEK
  const extractableDek = await unwrapVaultKey(
    currentKek,
    currentVault.encryptedVaultKey,
    currentVault.vaultKeyIv,
    true,
  );

  const newKdfSalt = generateSaltBase64(16);
  const { authSecret: newAuthSecret, kek: newKek } = await deriveKeysFromPassphrase(
    newPassphrase,
    newKdfSalt,
    newIterations,
  );

  const newVaultKeyIvBytes = randomBytes(12);
  const wrapped = await subtle.wrapKey('raw', extractableDek, newKek, {
    name: 'AES-GCM',
    iv: newVaultKeyIvBytes,
  });

  const newEncryptedVaultKey = bytesToBase64(new Uint8Array(wrapped));
  const newVaultKeyIv = bytesToBase64(newVaultKeyIvBytes);

  const vaultKey = await unwrapVaultKey(newKek, newEncryptedVaultKey, newVaultKeyIv, false);

  return {
    currentAuthSecret,
    newAuthSecret,
    newKdfSalt,
    newKdfIterations: newIterations,
    newEncryptedVaultKey,
    newVaultKeyIv,
    vaultKey,
  };
}

export async function encryptSecret(
  vaultKey: CryptoKey,
  plaintext: string,
  aad: string,
): Promise<EncryptedSecretPayload> {
  const subtle = getSubtle();
  const iv = randomBytes(12);
  const ciphertext = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: utf8ToBytes(aad),
    },
    vaultKey,
    utf8ToBytes(plaintext),
  );

  return {
    passwordCiphertext: bytesToBase64(new Uint8Array(ciphertext)),
    passwordIv: bytesToBase64(iv),
    cryptoVersion: CRYPTO_VERSION,
  };
}

export async function decryptSecret(
  vaultKey: CryptoKey,
  payload: Pick<EncryptedSecretPayload, 'passwordCiphertext' | 'passwordIv'>,
  aad: string,
): Promise<string> {
  const subtle = getSubtle();
  const decrypted = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: base64ToBytes(payload.passwordIv),
      additionalData: utf8ToBytes(aad),
    },
    vaultKey,
    base64ToBytes(payload.passwordCiphertext),
  );

  return new TextDecoder().decode(decrypted);
}
