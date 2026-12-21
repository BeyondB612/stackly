import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { rollbackKeyVaultSecretSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const body = rollbackKeyVaultSecretSchema.parse(await request.json());
    const storage = await getStorage();

    // Ensure the target version actually exists for this secret
    const existingTarget = await storage.getKeyVaultSecretPayload(
      guard.user!.id,
      id,
      body.targetVersion,
    );
    if (!existingTarget) {
      return jsonError(404, 'NOT_FOUND', `Version v${body.targetVersion} not found`);
    }

    const secret = await storage.appendKeyVaultSecretVersion(
      guard.user!.id,
      id,
      body.valueCiphertext,
      body.valueIv,
      body.expectedNextVersion,
    );
    if (!secret) return jsonError(404, 'NOT_FOUND', 'KeyVault secret not found');

    return NextResponse.json({ secret });
  } catch (err) {
    return handleRouteError(err);
  }
}
