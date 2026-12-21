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
  params: Promise<{ projectId: string; name: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: false,
      checkOrigin: false,
      rateLimit: { scope: 'keyvault:runtime', maxRequests: 120, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const { projectId, name: rawName } = await context.params;
    const name = decodeURIComponent(rawName);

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

    const versionParam = request.nextUrl.searchParams.get('version');
    let version: number | undefined;
    if (versionParam !== null) {
      const parsedVersion = Number(versionParam);
      if (!Number.isInteger(parsedVersion) || parsedVersion < 1) {
        return jsonError(400, 'VALIDATION_ERROR', 'version query parameter must be a positive integer');
      }
      version = parsedVersion;
    }

    await storage.touchProjectTokenLastUsed(tokenRecord.id);

    const record = await storage.getRuntimeSecretByName(projectId, name, version);
    if (!record || (record.expiresAt && new Date(record.expiresAt).getTime() <= nowMs)) {
      const response = NextResponse.json({ name, value: '' });
      response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      response.headers.set('Pragma', 'no-cache');
      return response;
    }

    let value: string;
    try {
      const secretKeyBytes = unwrapSecretKeyServer(
        parsedToken.projectKeyBytes,
        record.wrappedSecretKey,
        record.wrappedSecretKeyIv,
      );
      value = decryptKeyVaultValueServer(
        secretKeyBytes,
        record.valueCiphertext,
        record.valueIv,
        record.userId,
        record.secretId,
        record.version,
      );
    } catch {
      return jsonError(401, 'INVALID_PROJECT_KEY', 'Project token key could not decrypt secret');
    }

    const response = NextResponse.json({ name: record.name, value });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    response.headers.set('Pragma', 'no-cache');
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
