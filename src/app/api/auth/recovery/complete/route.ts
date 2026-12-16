import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { checkEmailRateLimit, guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { hashAuthSecret, verifyAuthSecretConstantTime } from '@/lib/auth/password';
import {
  generateSessionToken,
  getSessionExpiryIso,
  hashSessionToken,
  setSessionCookie,
} from '@/lib/auth/session';
import { recoveryCompleteSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';
import { toPublicUser, toVaultParams } from '@/lib/storage/types';

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: false,
      rateLimit: { scope: 'auth:recovery:complete', maxRequests: 10, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const body = recoveryCompleteSchema.parse(await request.json());
    const emailLimited = checkEmailRateLimit('auth:recovery:complete', body.email, 8, 60_000);
    if (emailLimited) return emailLimited;

    const storage = await getStorage();
    const user = await storage.findUserByEmail(body.email);

    const valid = await verifyAuthSecretConstantTime(
      body.recoveryAuthSecret,
      user?.recoveryAuthHash,
    );
    if (!user || !valid) {
      return jsonError(401, 'INVALID_RECOVERY_CODE', 'Invalid email or recovery code');
    }

    const [newPasswordHash, newRecoveryAuthHash] = await Promise.all([
      hashAuthSecret(body.newAuthSecret),
      hashAuthSecret(body.newRecoveryAuthSecret),
    ]);

    const vaultUpdated = await storage.updateUserVault(user.id, {
      passwordHash: newPasswordHash,
      kdfSalt: body.newKdfSalt,
      kdfIterations: body.newKdfIterations,
      encryptedVaultKey: body.newEncryptedVaultKey,
      vaultKeyIv: body.newVaultKeyIv,
    });

    if (!vaultUpdated) {
      return jsonError(404, 'NOT_FOUND', 'User not found');
    }

    // Rotate stored recovery credentials immediately so the consumed code cannot be replayed
    const updated = await storage.updateUserRecovery(user.id, {
      recoveryAuthHash: newRecoveryAuthHash,
      recoverySalt: body.newRecoverySalt,
      recoveryEncryptedVaultKey: body.newRecoveryEncryptedVaultKey,
      recoveryVaultKeyIv: body.newRecoveryVaultKeyIv,
    });

    if (!updated) {
      return jsonError(404, 'NOT_FOUND', 'User not found');
    }

    // Revoke all previous sessions on recovery, then issue a fresh session cookie
    await storage.deleteSessionsByUserId(user.id);
    const token = generateSessionToken();
    await storage.createSession({
      id: crypto.randomUUID(),
      userId: user.id,
      tokenHash: hashSessionToken(token),
      expiresAt: getSessionExpiryIso(),
    });

    const response = NextResponse.json({
      user: toPublicUser(updated),
      vault: toVaultParams(updated),
    });
    response.headers.set('Cache-Control', 'no-store');
    setSessionCookie(response, token);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
