import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { updateKeyVaultSecretSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true, checkOrigin: false });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const storage = await getStorage();
    const secret = await storage.getKeyVaultSecret(guard.user!.id, id);
    if (!secret) return jsonError(404, 'NOT_FOUND', 'KeyVault secret not found');

    return NextResponse.json({ secret });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const body = updateKeyVaultSecretSchema.parse(await request.json());
    const storage = await getStorage();
    const secret = await storage.updateKeyVaultSecret(guard.user!.id, id, {
      name: body.name,
      description: body.description,
      environment: body.environment,
      tags: body.tags,
      accountId: body.accountId,
      expiresAt: body.expiresAt,
      valueCiphertext: body.valueCiphertext,
      valueIv: body.valueIv,
      expectedNextVersion: body.expectedNextVersion,
      projectLinks: body.projectLinks,
    });
    if (!secret) return jsonError(404, 'NOT_FOUND', 'KeyVault secret not found');

    return NextResponse.json({ secret });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const storage = await getStorage();
    const deleted = await storage.deleteKeyVaultSecret(guard.user!.id, id);
    if (!deleted) return jsonError(404, 'NOT_FOUND', 'KeyVault secret not found');

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
