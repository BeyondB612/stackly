import { describe, expect, it } from 'vitest';
import {
  createNewVaultBundle,
  createRecoveryBundleFromPassphrase,
  decryptSecret,
  deriveKeysFromPassphrase,
  encryptSecret,
  generateRecoveryCode,
  normalizeRecoveryCode,
  recoverVaultWithCode,
  rotateVaultPassphrase,
  unlockVault,
} from '@/lib/crypto/vault';
import { buildEmergencyKitPdfBytes } from '@/lib/crypto/emergency-kit-pdf';

const TEST_ITERATIONS = 10_000;

describe('zero-knowledge vault crypto', () => {
  it('derives distinct authSecret and KEK and roundtrips DEK wrap/unwrap', async () => {
    const bundle = await createNewVaultBundle('amber-rocket-cloud-94', TEST_ITERATIONS);
    expect(bundle.authSecret).toBeTruthy();
    expect(bundle.vaultKey.extractable).toBe(false);

    const unlocked = await unlockVault('amber-rocket-cloud-94', {
      kdfSalt: bundle.kdfSalt,
      kdfIterations: bundle.kdfIterations,
      encryptedVaultKey: bundle.encryptedVaultKey,
      vaultKeyIv: bundle.vaultKeyIv,
    });

    expect(unlocked.authSecret).toBe(bundle.authSecret);
    expect(unlocked.vaultKey.extractable).toBe(false);

    const sameDerivation = await deriveKeysFromPassphrase(
      'amber-rocket-cloud-94',
      bundle.kdfSalt,
      bundle.kdfIterations,
    );
    expect(sameDerivation.authSecret).toBe(bundle.authSecret);
  });

  it('rejects wrong master passphrase on unlock', async () => {
    const bundle = await createNewVaultBundle('correct-horse-battery-staple', TEST_ITERATIONS);

    await expect(
      unlockVault('wrong-passphrase-value', {
        kdfSalt: bundle.kdfSalt,
        kdfIterations: bundle.kdfIterations,
        encryptedVaultKey: bundle.encryptedVaultKey,
        vaultKeyIv: bundle.vaultKeyIv,
      }),
    ).rejects.toThrow();
  });

  it('encrypts and decrypts secrets with unique IVs and enforces AAD + integrity', async () => {
    const bundle = await createNewVaultBundle('super-secret-master-phrase', TEST_ITERATIONS);
    const userId = 'user-123';

    const enc1 = await encryptSecret(bundle.vaultKey, 'cf_live_token_9876', userId);
    const enc2 = await encryptSecret(bundle.vaultKey, 'cf_live_token_9876', userId);

    expect(enc1.passwordIv).not.toBe(enc2.passwordIv);
    expect(enc1.passwordCiphertext).not.toBe(enc2.passwordCiphertext);

    const plain = await decryptSecret(bundle.vaultKey, enc1, userId);
    expect(plain).toBe('cf_live_token_9876');

    // Wrong AAD must fail GCM authentication
    await expect(decryptSecret(bundle.vaultKey, enc1, 'other-user')).rejects.toThrow();

    // Tampered ciphertext must fail GCM authentication
    const tampered = {
      ...enc1,
      passwordCiphertext:
        enc1.passwordCiphertext.slice(0, -2) + (enc1.passwordCiphertext.endsWith('AA') ? 'BB' : 'AA'),
    };
    await expect(decryptSecret(bundle.vaultKey, tampered, userId)).rejects.toThrow();
  });

  it('rotates master passphrase by re-wrapping DEK without re-encrypting secrets', async () => {
    const initial = await createNewVaultBundle('old-master-passphrase-1', TEST_ITERATIONS);
    const encrypted = await encryptSecret(initial.vaultKey, 'resend_secret_pass!', 'user-abc');

    const rotated = await rotateVaultPassphrase(
      'old-master-passphrase-1',
      'brand-new-passphrase-2',
      {
        kdfSalt: initial.kdfSalt,
        kdfIterations: initial.kdfIterations,
        encryptedVaultKey: initial.encryptedVaultKey,
        vaultKeyIv: initial.vaultKeyIv,
      },
      TEST_ITERATIONS,
    );

    expect(rotated.currentAuthSecret).toBe(initial.authSecret);
    expect(rotated.newAuthSecret).not.toBe(initial.authSecret);

    const unlockedNew = await unlockVault('brand-new-passphrase-2', {
      kdfSalt: rotated.newKdfSalt,
      kdfIterations: rotated.newKdfIterations,
      encryptedVaultKey: rotated.newEncryptedVaultKey,
      vaultKeyIv: rotated.newVaultKeyIv,
    });

    // Existing account ciphertext decrypts cleanly under the re-wrapped DEK
    const decrypted = await decryptSecret(unlockedNew.vaultKey, encrypted, 'user-abc');
    expect(decrypted).toBe('resend_secret_pass!');
  });

  it('recovers vault with 24-char recovery code, resets passphrase, and preserves encrypted secrets', async () => {
    const initial = await createNewVaultBundle('forgotten-passphrase-123', TEST_ITERATIONS);
    expect(initial.recoveryCode).toMatch(/^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){5}$/);
    expect(normalizeRecoveryCode(initial.recoveryCode.toLowerCase())).toHaveLength(24);

    const encrypted = await encryptSecret(initial.vaultKey, 'stripe_live_sk_999', 'user-rec');

    // Recover using lowercase & spaces to verify normalization
    const recovered = await recoverVaultWithCode(
      initial.recoveryCode.toLowerCase().replace(/-/g, ' '),
      initial.recoverySalt,
      initial.kdfIterations,
      initial.recoveryEncryptedVaultKey,
      initial.recoveryVaultKeyIv,
      'brand-new-recovered-pass-99',
      TEST_ITERATIONS,
    );

    expect(recovered.recoveryAuthSecret).toBe(initial.recoveryAuthSecret);
    expect(recovered.newAuthSecret).not.toBe(initial.authSecret);

    const decrypted = await decryptSecret(recovered.vaultKey, encrypted, 'user-rec');
    expect(decrypted).toBe('stripe_live_sk_999');

    // Wrong recovery code must fail to unwrap
    const wrongCode = generateRecoveryCode();
    await expect(
      recoverVaultWithCode(
        wrongCode,
        initial.recoverySalt,
        initial.kdfIterations,
        initial.recoveryEncryptedVaultKey,
        initial.recoveryVaultKeyIv,
        'another-passphrase-123',
        TEST_ITERATIONS,
      ),
    ).rejects.toThrow();

    // Rotating recovery code from passphrase produces a working new recovery bundle
    const rotatedRecovery = await createRecoveryBundleFromPassphrase(
      'brand-new-recovered-pass-99',
      {
        kdfSalt: recovered.newKdfSalt,
        kdfIterations: recovered.newKdfIterations,
        encryptedVaultKey: recovered.newEncryptedVaultKey,
        vaultKeyIv: recovered.newVaultKeyIv,
      },
    );
    expect(rotatedRecovery.recoveryCode).not.toBe(initial.recoveryCode);
    expect(rotatedRecovery.currentAuthSecret).toBe(recovered.newAuthSecret);
  });

  it('builds a valid client-side Emergency Kit PDF containing account email and 24-char recovery code', () => {
    const code = generateRecoveryCode();
    const pdfBytes = buildEmergencyKitPdfBytes({
      email: 'alex@acme-dev.test',
      recoveryCode: code,
      serverUrl: 'https://vault.acme.dev',
      createdAt: '2026-12-16T12:00:00.000Z',
    });

    const text = new TextDecoder('latin1').decode(pdfBytes);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('Stackly Emergency Kit');
    expect(text).toContain('alex@acme-dev.test');
    expect(text).toContain(code);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  });
});
