import { describe, expect, it } from 'vitest';
import { createNewVaultBundle } from '@/lib/crypto/vault';
import {
  decryptKeyVaultValue,
  encryptKeyVaultValue,
  generateProjectKeyBundle,
  generateSecretKeyBundle,
  mintProjectTokenClient,
  unwrapProjectKey,
  unwrapSecretKey,
  wrapSecretKeyForProject,
} from '@/lib/crypto/keyvault-client';
import {
  decryptKeyVaultValueServer,
  parseProjectBearerToken,
  unwrapSecretKeyServer,
} from '@/lib/crypto/keyvault-server';

describe('KeyVault zero-knowledge client <-> server crypto interop', () => {
  it('wraps secretKey under vaultKey and projectKey and decrypts identically in browser and Node', async () => {
    const { vaultKey } = await createNewVaultBundle('master-passphrase-kv-test-123!', 1000);
    const userId = '11111111-1111-4111-8111-111111111111';
    const secretId = '22222222-2222-4222-8222-222222222222';
    const plaintext = 're_live_9876543210_super_secret_token';

    // 1. Browser creates projectKey & secretKey wrapped by non-extractable vaultKey
    const projBundle = await generateProjectKeyBundle(vaultKey);
    const secBundle = await generateSecretKeyBundle(vaultKey);

    // 2. Browser encrypts v1 with secretKey + AAD
    const encV1 = await encryptKeyVaultValue(secBundle.secretKey, plaintext, userId, secretId, 1);

    // 3. Browser unwraps secretKey from vaultKey and decrypts locally
    const unwrappedForBrowser = await unwrapSecretKey(
      vaultKey,
      secBundle.encryptedSecretKey,
      secBundle.secretKeyIv,
      false,
    );
    const browserPlaintext = await decryptKeyVaultValue(
      unwrappedForBrowser,
      encV1.valueCiphertext,
      encV1.valueIv,
      userId,
      secretId,
      1,
    );
    expect(browserPlaintext).toBe(plaintext);

    // 4. Browser wraps secretKey under projectKey for project_secrets
    const unwrappedProj = await unwrapProjectKey(
      vaultKey,
      projBundle.encryptedProjectKey,
      projBundle.projectKeyIv,
      true,
    );
    const linkWrap = await wrapSecretKeyForProject(secBundle.secretKey, unwrappedProj);

    // 5. Browser mints zero-knowledge Bearer token containing <projectKey>
    const minted = await mintProjectTokenClient(unwrappedProj);
    expect(minted.rawToken.startsWith('stk_kv_')).toBe(true);
    expect(minted.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(minted.tokenPrefix.startsWith('stk_kv_')).toBe(true);

    // 6. Server parses Bearer token, unwraps secretKey in RAM, and decrypts v1
    const parsed = parseProjectBearerToken(`Bearer ${minted.rawToken}`);
    expect(parsed).not.toBeNull();
    expect(parsed!.tokenHash).toBe(minted.tokenHash);
    expect(parsed!.projectKeyBytes.length).toBe(32);

    const serverSecretKey = unwrapSecretKeyServer(
      parsed!.projectKeyBytes,
      linkWrap.wrappedSecretKey,
      linkWrap.wrappedSecretKeyIv,
    );
    const serverPlaintext = decryptKeyVaultValueServer(
      serverSecretKey,
      encV1.valueCiphertext,
      encV1.valueIv,
      userId,
      secretId,
      1,
    );
    expect(serverPlaintext).toBe(plaintext);
  });

  it('rejects wrong version AAD, wrong projectKey, and malformed bearer tokens', async () => {
    const { vaultKey } = await createNewVaultBundle('master-passphrase-kv-test-456!', 1000);
    const userId = '11111111-1111-4111-8111-111111111111';
    const secretId = '33333333-3333-4333-8333-333333333333';

    const projA = await generateProjectKeyBundle(vaultKey);
    const projB = await generateProjectKeyBundle(vaultKey);
    const sec = await generateSecretKeyBundle(vaultKey);
    const encV1 = await encryptKeyVaultValue(sec.secretKey, 'top-secret', userId, secretId, 1);
    const linkA = await wrapSecretKeyForProject(sec.secretKey, projA.projectKey);

    // Wrong projectKey fails unwrap
    const tokenB = await mintProjectTokenClient(projB.projectKey);
    const parsedB = parseProjectBearerToken(`Bearer ${tokenB.rawToken}`)!;
    expect(() =>
      unwrapSecretKeyServer(parsedB.projectKeyBytes, linkA.wrappedSecretKey, linkA.wrappedSecretKeyIv),
    ).toThrow();

    // Right projectKey but wrong version AAD fails decrypt
    const tokenA = await mintProjectTokenClient(projA.projectKey);
    const parsedA = parseProjectBearerToken(`Bearer ${tokenA.rawToken}`)!;
    const secKeyBytes = unwrapSecretKeyServer(
      parsedA.projectKeyBytes,
      linkA.wrappedSecretKey,
      linkA.wrappedSecretKeyIv,
    );
    expect(() =>
      decryptKeyVaultValueServer(secKeyBytes, encV1.valueCiphertext, encV1.valueIv, userId, secretId, 2),
    ).toThrow();

    // Malformed bearer tokens return null
    expect(parseProjectBearerToken(null)).toBeNull();
    expect(parseProjectBearerToken('Basic abc')).toBeNull();
    expect(parseProjectBearerToken('Bearer invalid_prefix.abc')).toBeNull();
    expect(parseProjectBearerToken('Bearer stk_kv_onlyonepart')).toBeNull();
    expect(parseProjectBearerToken('Bearer stk_kv_short.short')).toBeNull();
  });
});
