import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { createProjectTokenSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true, checkOrigin: false });
    if (!guard.ok) return guard.response;

    const { id: projectId } = await context.params;
    const storage = await getStorage();
    const project = await storage.getProject(guard.user!.id, projectId);
    if (!project) return jsonError(404, 'NOT_FOUND', 'Project not found');

    const tokens = await storage.listProjectTokens(guard.user!.id, projectId);
    return NextResponse.json({ tokens });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const { id: projectId } = await context.params;
    const body = createProjectTokenSchema.parse(await request.json());
    const storage = await getStorage();
    const project = await storage.getProject(guard.user!.id, projectId);
    if (!project) return jsonError(404, 'NOT_FOUND', 'Project not found');

    const token = await storage.createProjectToken({
      id: crypto.randomUUID(),
      userId: guard.user!.id,
      projectId,
      name: body.name,
      tokenPrefix: body.tokenPrefix,
      tokenHash: body.tokenHash,
      expiresAt: body.expiresAt,
    });

    return NextResponse.json({ token }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
