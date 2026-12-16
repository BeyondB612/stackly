import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError } from '@/lib/api/errors';
import { generateFakePreloginSalt } from '@/lib/auth/password';
import { DEFAULT_KDF_ITERATIONS } from '@/lib/crypto/vault';
import { recoveryPreloginSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: false,
      rateLimit: { scope: 'auth:recovery:prelogin', maxRequests: 20, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const body = recoveryPreloginSchema.parse(await request.json());
    const storage = await getStorage();
    const user = await storage.findUserByEmail(body.email);

    // Return deterministic pseudo-salt when email is unknown or has no recovery code to prevent enumeration
    const hasRecovery = Boolean(
      user?.recoverySalt &&
        user.recoveryAuthHash &&
        user.recoveryEncryptedVaultKey &&
        user.recoveryVaultKeyIv,
    );

    const recoverySalt = hasRecovery
      ? user!.recoverySalt!
      : generateFakePreloginSalt(`recovery:${body.email}`);
    const kdfIterations = hasRecovery ? user!.kdfIterations : DEFAULT_KDF_ITERATIONS;

    const response = NextResponse.json({ recoverySalt, kdfIterations });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
