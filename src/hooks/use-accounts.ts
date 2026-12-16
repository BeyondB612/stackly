'use client';

import { useCallback, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import type { ResourceAccountRecord } from '@/lib/storage/types';
import type { EnvironmentId } from '@/lib/utils';

export interface AccountFilters {
  projectId?: string;
  unassigned?: boolean;
  q?: string;
  env?: EnvironmentId | '';
  tag?: string;
}

export interface CreateAccountPayload {
  name: string;
  email: string;
  passwordCiphertext: string;
  passwordIv: string;
  cryptoVersion: number;
  description: string;
  serviceUrl: string;
  environment: EnvironmentId | null;
  tags: string[];
  projectIds: string[];
}

export interface UpdateAccountPayload {
  name?: string;
  email?: string;
  passwordCiphertext?: string;
  passwordIv?: string;
  cryptoVersion?: number;
  description?: string;
  serviceUrl?: string;
  environment?: EnvironmentId | null;
  tags?: string[];
  projectIds?: string[];
}

export function useAccounts() {
  const [accounts, setAccounts] = useState<ResourceAccountRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAccounts = useCallback(async (filters: AccountFilters = {}) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filters.projectId) params.set('projectId', filters.projectId);
      if (filters.unassigned) params.set('unassigned', 'true');
      if (filters.q?.trim()) params.set('q', filters.q.trim());
      if (filters.env) params.set('env', filters.env);
      if (filters.tag?.trim()) params.set('tag', filters.tag.trim());

      const qs = params.toString();
      const res = await apiFetch<{ accounts: ResourceAccountRecord[] }>(
        `/api/accounts${qs ? `?${qs}` : ''}`,
      );
      setAccounts(res.accounts);
      return res.accounts;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load accounts');
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  const createAccount = useCallback(async (payload: CreateAccountPayload) => {
    const res = await apiFetch<{ account: ResourceAccountRecord }>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.account;
  }, []);

  const updateAccount = useCallback(async (id: string, payload: UpdateAccountPayload) => {
    const res = await apiFetch<{ account: ResourceAccountRecord }>(`/api/accounts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return res.account;
  }, []);

  const deleteAccount = useCallback(async (id: string) => {
    await apiFetch(`/api/accounts/${id}`, { method: 'DELETE' });
  }, []);

  return {
    accounts,
    loading,
    error,
    fetchAccounts,
    createAccount,
    updateAccount,
    deleteAccount,
  };
}
