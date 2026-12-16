import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError } from '@/lib/api/errors';
import { generateFakePreloginSalt } from '@/lib/auth/password';
import { DEFAULT_KDF_ITERATIONS } from '@/lib/crypto/vault';
import { preloginSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: false,
      rateLimit: { scope: 'auth:prelogin', maxRequests: 30, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const body = preloginSchema.parse(await request.json());
    const storage = await getStorage();
    const user = await storage.findUserByEmail(body.email);

    const kdfSalt = user ? user.kdfSalt : generateFakePreloginSalt(body.email);
    const kdfIterations = user ? user.kdfIterations : DEFAULT_KDF_ITERATIONS;

    const res = NextResponse.json({ kdfSalt, kdfIterations });
    res.headers.set('Cache-Control', 'no-store');
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
