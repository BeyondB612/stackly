import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const revealBodySchema = z
  .object({
    version: z.number().int().min(1).max(100000).optional(),
  })
  .optional();

/**
 * Returns the encrypted KeyVault secret version + vault-wrapped secretKey for client-side decryption.
 * Uses POST + Cache-Control: no-store to prevent prefetching or proxy caching.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: true,
      rateLimit: { scope: 'keyvault:secret', maxRequests: 60, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const rawText = await request.text();
    const parsed = revealBodySchema.parse(rawText ? JSON.parse(rawText) : undefined);

    const { id } = await context.params;
    const storage = await getStorage();
    const payload = await storage.getKeyVaultSecretPayload(guard.user!.id, id, parsed?.version);
    if (!payload) return jsonError(404, 'NOT_FOUND', 'KeyVault secret version not found');

    const response = NextResponse.json(payload);
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    response.headers.set('Pragma', 'no-cache');
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
