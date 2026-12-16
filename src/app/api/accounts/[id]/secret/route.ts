import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Returns the encrypted password payload for client-side zero-knowledge decryption.
 * Uses POST + Cache-Control: no-store to prevent prefetching or proxy caching.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: true,
      rateLimit: { scope: 'accounts:secret', maxRequests: 60, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const storage = await getStorage();
    const secret = await storage.getAccountSecret(guard.user!.id, id);
    if (!secret) return jsonError(404, 'NOT_FOUND', 'Resource account not found');

    const response = NextResponse.json(secret);
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    response.headers.set('Pragma', 'no-cache');
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
