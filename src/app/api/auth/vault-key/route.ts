import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { hashAuthSecret, verifyAuthSecret } from '@/lib/auth/password';
import {
  generateSessionToken,
  getSessionExpiryIso,
  hashSessionToken,
  setSessionCookie,
} from '@/lib/auth/session';
import { rotateVaultKeySchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';
import { toPublicUser, toVaultParams } from '@/lib/storage/types';

export async function PATCH(request: NextRequest) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: true,
      rateLimit: { scope: 'auth:vault-key', maxRequests: 10, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const body = rotateVaultKeySchema.parse(await request.json());
    const user = guard.user!;

    const valid = await verifyAuthSecret(body.currentAuthSecret, user.passwordHash);
    if (!valid) {
      return jsonError(401, 'INVALID_PASSPHRASE', 'Current master passphrase is incorrect');
    }

    const newPasswordHash = await hashAuthSecret(body.newAuthSecret);
    const storage = await getStorage();
    const updated = await storage.updateUserVault(user.id, {
      passwordHash: newPasswordHash,
      kdfSalt: body.newKdfSalt,
      kdfIterations: body.newKdfIterations,
      encryptedVaultKey: body.newEncryptedVaultKey,
      vaultKeyIv: body.newVaultKeyIv,
    });

    if (!updated) {
      return jsonError(404, 'NOT_FOUND', 'User not found');
    }

    // Revoke all previous sessions on passphrase rotation and issue a fresh session cookie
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
