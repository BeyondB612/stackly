'use client';

import { useCallback, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import type { ProjectRecord } from '@/lib/storage/types';
import type { ProjectColorId } from '@/lib/utils';

export function useProjects() {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const refreshProjects = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ projects: ProjectRecord[] }>('/api/projects');
      setProjects(res.projects);
    } finally {
      setLoading(false);
    }
  }, []);

  const createProject = useCallback(
    async (input: {
      name: string;
      description: string;
      color: ProjectColorId;
      encryptedProjectKey?: string;
      projectKeyIv?: string;
    }) => {
      const res = await apiFetch<{ project: ProjectRecord }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      await refreshProjects();
      return res.project;
    },
    [refreshProjects],
  );

  const setProjectKey = useCallback(
    async (id: string, encryptedProjectKey: string, projectKeyIv: string) => {
      const res = await apiFetch<{ project: ProjectRecord }>(`/api/projects/${id}/key`, {
        method: 'PUT',
        body: JSON.stringify({ encryptedProjectKey, projectKeyIv }),
      });
      await refreshProjects();
      return res.project;
    },
    [refreshProjects],
  );

  const updateProject = useCallback(
    async (
      id: string,
      input: { name?: string; description?: string; color?: ProjectColorId },
    ) => {
      const res = await apiFetch<{ project: ProjectRecord }>(`/api/projects/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      await refreshProjects();
      return res.project;
    },
    [refreshProjects],
  );

  const deleteProject = useCallback(
    async (id: string) => {
      await apiFetch(`/api/projects/${id}`, { method: 'DELETE' });
      await refreshProjects();
    },
    [refreshProjects],
  );

  const syncProjectAccounts = useCallback(
    async (projectId: string, accountIds: string[]) => {
      await apiFetch(`/api/projects/${projectId}/accounts`, {
        method: 'PUT',
        body: JSON.stringify({ accountIds }),
      });
      await refreshProjects();
    },
    [refreshProjects],
  );

  return {
    projects,
    loading,
    refreshProjects,
    createProject,
    setProjectKey,
    updateProject,
    deleteProject,
    syncProjectAccounts,
  };
}
