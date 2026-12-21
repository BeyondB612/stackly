import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import {
  decryptKeyVaultValueServer,
  parseProjectBearerToken,
  unwrapSecretKeyServer,
} from '@/lib/crypto/keyvault-server';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: false,
      checkOrigin: false,
      rateLimit: { scope: 'keyvault:runtime', maxRequests: 120, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const { projectId } = await context.params;
    const parsedToken = parseProjectBearerToken(request.headers.get('authorization'));
    if (!parsedToken) {
      return jsonError(401, 'UNAUTHORIZED', 'Missing or malformed project API token');
    }

    const storage = await getStorage();
    const tokenRecord = await storage.findProjectTokenByHash(projectId, parsedToken.tokenHash);
    if (!tokenRecord) {
      return jsonError(401, 'UNAUTHORIZED', 'Invalid project API token');
    }

    const nowMs = Date.now();
    if (tokenRecord.expiresAt && new Date(tokenRecord.expiresAt).getTime() <= nowMs) {
      return jsonError(401, 'TOKEN_EXPIRED', 'Project API token has expired');
    }

    await storage.touchProjectTokenLastUsed(tokenRecord.id);

    const rows = await storage.listRuntimeSecretsByProject(projectId);
    const secrets: { name: string; value: string }[] = [];

    for (const row of rows) {
      if (row.expiresAt && new Date(row.expiresAt).getTime() <= nowMs) {
        continue;
      }
      try {
        const secretKeyBytes = unwrapSecretKeyServer(
          parsedToken.projectKeyBytes,
          row.wrappedSecretKey,
          row.wrappedSecretKeyIv,
        );
        const value = decryptKeyVaultValueServer(
          secretKeyBytes,
          row.valueCiphertext,
          row.valueIv,
          row.userId,
          row.secretId,
          row.version,
        );
        secrets.push({ name: row.name, value });
      } catch {
        return jsonError(401, 'INVALID_PROJECT_KEY', 'Project token key could not decrypt secrets');
      }
    }

    const response = NextResponse.json({ secrets });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    response.headers.set('Pragma', 'no-cache');
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
