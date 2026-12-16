import crypto from 'node:crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

export function hashAuthSecret(authSecret: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(
      authSecret,
      salt,
      KEY_LEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, derivedKey) => {
        if (err) return reject(err);
        resolve(`scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derivedKey.toString('hex')}`);
      },
    );
  });
}

export function verifyAuthSecret(authSecret: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = storedHash.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') {
      resolve(false);
      return;
    }

    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = parts[4];
    const expectedHex = parts[5];

    if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p) || !salt || !expectedHex) {
      resolve(false);
      return;
    }

    const expected = Buffer.from(expectedHex, 'hex');
    crypto.scrypt(authSecret, salt, expected.length, { N, r, p }, (err, derivedKey) => {
      if (err || derivedKey.length !== expected.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derivedKey, expected));
    });
  });
}

// Precomputed valid scrypt hash used to equalize latency when an email/recovery record does not exist
const DUMMY_AUTH_HASH =
  'scrypt$16384$8$1$00000000000000000000000000000000$' + '0'.repeat(KEY_LEN * 2);

/**
 * Always runs scrypt even when storedHash is null/undefined so missing-user
 * and unconfigured-recovery paths cannot be distinguished by response timing.
 */
export async function verifyAuthSecretConstantTime(
  authSecret: string,
  storedHash: string | null | undefined,
): Promise<boolean> {
  const matches = await verifyAuthSecret(authSecret, storedHash || DUMMY_AUTH_HASH);
  return Boolean(storedHash) && matches;
}

let ephemeralFallbackSecret: string | null = null;
let warnedMissingPreloginSecret = false;

function getPreloginSecret(): string {
  const configured = process.env.PRELOGIN_SALT_SECRET?.trim();
  if (configured) return configured;
  if (!ephemeralFallbackSecret) {
    ephemeralFallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  if (process.env.NODE_ENV === 'production' && !warnedMissingPreloginSecret) {
    warnedMissingPreloginSecret = true;
    console.warn(
      '[stackly] PRELOGIN_SALT_SECRET is not set. Set a persistent random secret in production so anti-enumeration salts remain stable across restarts.',
    );
  }
  return ephemeralFallbackSecret;
}

/**
 * Deterministic 16-byte base64 salt for unknown emails so /api/auth/prelogin
 * does not leak whether an email is registered.
 */
export function generateFakePreloginSalt(email: string): string {
  const normalized = email.trim().toLowerCase();
  const digest = crypto
    .createHmac('sha256', getPreloginSecret())
    .update(`prelogin:${normalized}`)
    .digest();
  return digest.subarray(0, 16).toString('base64');
}
