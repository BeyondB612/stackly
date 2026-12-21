'use client';

import { useCallback, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import {
  decryptKeyVaultValue,
  encryptKeyVaultValue,
  generateProjectKeyBundle,
  generateSecretKeyBundle,
  mintProjectTokenClient,
  unwrapProjectKey,
  unwrapSecretKey,
  wrapSecretKeyForProject,
} from '@/lib/crypto/keyvault-client';
import type {
  KeyVaultSecretDetail,
  KeyVaultSecretEncryptedPayload,
  KeyVaultSecretRecord,
  KeyVaultTokenRecord,
  ProjectRecord,
  ProjectSecretLinkInput,
} from '@/lib/storage/types';
import type { EnvironmentId } from '@/lib/utils';

export interface KeyVaultFilter {
  projectId?: string;
  accountId?: string;
  unassigned?: boolean;
  q?: string;
  env?: EnvironmentId | '';
  tag?: string;
}

export interface SaveKeyVaultSecretInput {
  name: string;
  value?: string;
  description: string;
  environment: EnvironmentId | null;
  tags: string[];
  accountId: string | null;
  expiresAt: string | null;
  projectIds: string[];
}

export async function ensureProjectCryptoKey(
  project: ProjectRecord,
  vaultKey: CryptoKey,
  onPersistKey: (projectId: string, encryptedProjectKey: string, projectKeyIv: string) => Promise<ProjectRecord>,
): Promise<CryptoKey> {
  if (project.encryptedProjectKey && project.projectKeyIv) {
    return unwrapProjectKey(vaultKey, project.encryptedProjectKey, project.projectKeyIv, true);
  }
  const bundle = await generateProjectKeyBundle(vaultKey);
  const persisted = await onPersistKey(project.id, bundle.encryptedProjectKey, bundle.projectKeyIv);
  if (
    persisted.encryptedProjectKey &&
    persisted.projectKeyIv &&
    persisted.encryptedProjectKey !== bundle.encryptedProjectKey
  ) {
    return unwrapProjectKey(vaultKey, persisted.encryptedProjectKey, persisted.projectKeyIv, true);
  }
  return bundle.projectKey;
}

export function useKeyVault() {
  const [secrets, setSecrets] = useState<KeyVaultSecretRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchSecrets = useCallback(async (filter: KeyVaultFilter = {}) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filter.projectId) params.set('projectId', filter.projectId);
      if (filter.accountId) params.set('accountId', filter.accountId);
      if (filter.unassigned) params.set('unassigned', 'true');
      if (filter.q?.trim()) params.set('q', filter.q.trim());
      if (filter.env) params.set('env', filter.env);
      if (filter.tag?.trim()) params.set('tag', filter.tag.trim());

      const qs = params.toString();
      const res = await apiFetch<{ secrets: KeyVaultSecretRecord[] }>(
        `/api/keyvault/secrets${qs ? `?${qs}` : ''}`,
      );
      setSecrets(res.secrets);
      return res.secrets;
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchSecretDetail = useCallback(async (secretId: string) => {
    const res = await apiFetch<{ secret: KeyVaultSecretDetail }>(`/api/keyvault/secrets/${secretId}`);
    return res.secret;
  }, []);

  const revealSecretVersion = useCallback(
    async (userId: string, secretId: string, vaultKey: CryptoKey, version?: number) => {
      const payload = await apiFetch<KeyVaultSecretEncryptedPayload>(
        `/api/keyvault/secrets/${secretId}/secret`,
        {
          method: 'POST',
          body: JSON.stringify(version !== undefined ? { version } : {}),
        },
      );
      const secretKey = await unwrapSecretKey(
        vaultKey,
        payload.encryptedSecretKey,
        payload.secretKeyIv,
        false,
      );
      const plaintext = await decryptKeyVaultValue(
        secretKey,
        payload.valueCiphertext,
        payload.valueIv,
        userId,
        secretId,
        payload.version,
      );
      return { plaintext, version: payload.version };
    },
    [],
  );

  const createSecret = useCallback(
    async (
      userId: string,
      input: SaveKeyVaultSecretInput & { value: string },
      vaultKey: CryptoKey,
      allProjects: ProjectRecord[],
      onPersistProjectKey: (
        projectId: string,
        encryptedProjectKey: string,
        projectKeyIv: string,
      ) => Promise<ProjectRecord>,
    ) => {
      const secretId = crypto.randomUUID();
      const { secretKey, encryptedSecretKey, secretKeyIv } = await generateSecretKeyBundle(vaultKey);
      const { valueCiphertext, valueIv } = await encryptKeyVaultValue(
        secretKey,
        input.value,
        userId,
        secretId,
        1,
      );

      const projectLinks: ProjectSecretLinkInput[] = [];
      for (const projectId of Array.from(new Set(input.projectIds))) {
        const proj = allProjects.find((p) => p.id === projectId);
        if (!proj) continue;
        const projectKey = await ensureProjectCryptoKey(proj, vaultKey, onPersistProjectKey);
        const wrapped = await wrapSecretKeyForProject(secretKey, projectKey);
        projectLinks.push({
          projectId,
          wrappedSecretKey: wrapped.wrappedSecretKey,
          wrappedSecretKeyIv: wrapped.wrappedSecretKeyIv,
        });
      }

      const res = await apiFetch<{ secret: KeyVaultSecretDetail }>('/api/keyvault/secrets', {
        method: 'POST',
        body: JSON.stringify({
          id: secretId,
          name: input.name,
          description: input.description,
          environment: input.environment,
          tags: input.tags,
          accountId: input.accountId,
          expiresAt: input.expiresAt,
          encryptedSecretKey,
          secretKeyIv,
          valueCiphertext,
          valueIv,
          projectLinks,
        }),
      });
      return res.secret;
    },
    [],
  );

  const updateSecret = useCallback(
    async (
      userId: string,
      existing: KeyVaultSecretRecord,
      input: SaveKeyVaultSecretInput,
      vaultKey: CryptoKey,
      allProjects: ProjectRecord[],
      onPersistProjectKey: (
        projectId: string,
        encryptedProjectKey: string,
        projectKeyIv: string,
      ) => Promise<ProjectRecord>,
    ) => {
      const secretKey = await unwrapSecretKey(
        vaultKey,
        existing.encryptedSecretKey,
        existing.secretKeyIv,
        true,
      );

      let valueCiphertext: string | undefined;
      let valueIv: string | undefined;
      let expectedNextVersion: number | undefined;

      if (input.value !== undefined && input.value !== '') {
        expectedNextVersion = existing.currentVersion + 1;
        const enc = await encryptKeyVaultValue(
          secretKey,
          input.value,
          userId,
          existing.id,
          expectedNextVersion,
        );
        valueCiphertext = enc.valueCiphertext;
        valueIv = enc.valueIv;
      }

      const projectLinks: ProjectSecretLinkInput[] = [];
      for (const projectId of Array.from(new Set(input.projectIds))) {
        const proj = allProjects.find((p) => p.id === projectId);
        if (!proj) continue;
        const projectKey = await ensureProjectCryptoKey(proj, vaultKey, onPersistProjectKey);
        const wrapped = await wrapSecretKeyForProject(secretKey, projectKey);
        projectLinks.push({
          projectId,
          wrappedSecretKey: wrapped.wrappedSecretKey,
          wrappedSecretKeyIv: wrapped.wrappedSecretKeyIv,
        });
      }

      const res = await apiFetch<{ secret: KeyVaultSecretDetail }>(
        `/api/keyvault/secrets/${existing.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: input.name,
            description: input.description,
            environment: input.environment,
            tags: input.tags,
            accountId: input.accountId,
            expiresAt: input.expiresAt,
            valueCiphertext,
            valueIv,
            expectedNextVersion,
            projectLinks,
          }),
        },
      );
      return res.secret;
    },
    [],
  );

  const rollbackSecret = useCallback(
    async (
      userId: string,
      secret: KeyVaultSecretRecord,
      targetVersion: number,
      vaultKey: CryptoKey,
    ) => {
      const payload = await apiFetch<KeyVaultSecretEncryptedPayload>(
        `/api/keyvault/secrets/${secret.id}/secret`,
        {
          method: 'POST',
          body: JSON.stringify({ version: targetVersion }),
        },
      );
      const secretKey = await unwrapSecretKey(
        vaultKey,
        payload.encryptedSecretKey,
        payload.secretKeyIv,
        false,
      );
      const plaintext = await decryptKeyVaultValue(
        secretKey,
        payload.valueCiphertext,
        payload.valueIv,
        userId,
        secret.id,
        payload.version,
      );

      const expectedNextVersion = secret.currentVersion + 1;
      const reencrypted = await encryptKeyVaultValue(
        secretKey,
        plaintext,
        userId,
        secret.id,
        expectedNextVersion,
      );

      const res = await apiFetch<{ secret: KeyVaultSecretDetail }>(
        `/api/keyvault/secrets/${secret.id}/rollback`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetVersion,
            valueCiphertext: reencrypted.valueCiphertext,
            valueIv: reencrypted.valueIv,
            expectedNextVersion,
          }),
        },
      );
      return res.secret;
    },
    [],
  );

  const deleteSecret = useCallback(async (secretId: string) => {
    await apiFetch(`/api/keyvault/secrets/${secretId}`, { method: 'DELETE' });
  }, []);

  const fetchProjectTokens = useCallback(async (projectId: string) => {
    const res = await apiFetch<{ tokens: KeyVaultTokenRecord[] }>(
      `/api/projects/${projectId}/tokens`,
    );
    return res.tokens;
  }, []);

  const mintProjectToken = useCallback(
    async (
      project: ProjectRecord,
      name: string,
      expiresAt: string | null,
      vaultKey: CryptoKey,
      onPersistProjectKey: (
        projectId: string,
        encryptedProjectKey: string,
        projectKeyIv: string,
      ) => Promise<ProjectRecord>,
    ) => {
      const projectKey = await ensureProjectCryptoKey(project, vaultKey, onPersistProjectKey);
      const { rawToken, tokenPrefix, tokenHash } = await mintProjectTokenClient(projectKey);
      const res = await apiFetch<{ token: KeyVaultTokenRecord }>(
        `/api/projects/${project.id}/tokens`,
        {
          method: 'POST',
          body: JSON.stringify({ name, tokenPrefix, tokenHash, expiresAt }),
        },
      );
      return { token: res.token, rawToken };
    },
    [],
  );

  const revokeProjectToken = useCallback(async (projectId: string, tokenId: string) => {
    await apiFetch(`/api/projects/${projectId}/tokens/${tokenId}`, { method: 'DELETE' });
  }, []);

  return {
    secrets,
    loading,
    fetchSecrets,
    fetchSecretDetail,
    revealSecretVersion,
    createSecret,
    updateSecret,
    rollbackSecret,
    deleteSecret,
    fetchProjectTokens,
    mintProjectToken,
    revokeProjectToken,
  };
}
