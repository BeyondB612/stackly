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
    const storage = await getStorage();
    const user = await storage.findUserByEmail(body.email);

    if (!user || !user.recoveryAuthHash) {
      return jsonError(401, 'INVALID_RECOVERY_CODE', 'Invalid email or recovery code');
    }

    const valid = await verifyAuthSecret(body.recoveryAuthSecret, user.recoveryAuthHash);
    if (!valid) {
      return jsonError(401, 'INVALID_RECOVERY_CODE', 'Invalid email or recovery code');
    }

    const newPasswordHash = await hashAuthSecret(body.newAuthSecret);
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
