import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError } from '@/lib/api/errors';
import { createProjectSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

export async function GET(request: NextRequest) {
  try {
    const guard = await guardRoute(request, { requireAuth: true, checkOrigin: false });
    if (!guard.ok) return guard.response;

    const storage = await getStorage();
    const projects = await storage.listProjects(guard.user!.id);
    return NextResponse.json({ projects });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const body = createProjectSchema.parse(await request.json());
    const storage = await getStorage();
    const project = await storage.createProject({
      id: crypto.randomUUID(),
      userId: guard.user!.id,
      name: body.name,
      description: body.description,
      color: body.color,
      encryptedProjectKey: body.encryptedProjectKey ?? null,
      projectKeyIv: body.projectKeyIv ?? null,
    });

    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
