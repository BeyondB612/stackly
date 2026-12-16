import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { hashAuthSecret, verifyAuthSecret } from '@/lib/auth/password';
import { recoverySetupSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';
import { toPublicUser } from '@/lib/storage/types';

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: true,
      rateLimit: { scope: 'auth:recovery:setup', maxRequests: 10, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;
    const user = guard.user;
    if (!user) return jsonError(401, 'UNAUTHORIZED', 'Authentication required');

    const body = recoverySetupSchema.parse(await request.json());

    const valid = await verifyAuthSecret(body.currentAuthSecret, user.passwordHash);
    if (!valid) {
      return jsonError(401, 'INVALID_CREDENTIALS', 'Current master passphrase is incorrect');
    }

    const recoveryAuthHash = await hashAuthSecret(body.recoveryAuthSecret);
    const storage = await getStorage();
    const updated = await storage.updateUserRecovery(user.id, {
      recoveryAuthHash,
      recoverySalt: body.recoverySalt,
      recoveryEncryptedVaultKey: body.recoveryEncryptedVaultKey,
      recoveryVaultKeyIv: body.recoveryVaultKeyIv,
    });

    if (!updated) {
      return jsonError(404, 'NOT_FOUND', 'User not found');
    }

    const response = NextResponse.json({ user: toPublicUser(updated) });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
