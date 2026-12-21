'use client';

import { FolderKanban, Inbox, KeyRound, Layers, Plus } from 'lucide-react';
import type { ProjectRecord } from '@/lib/storage/types';
import { cn, getProjectColorStyle } from '@/lib/utils';

export type SidebarView =
  | { kind: 'all' }
  | { kind: 'unassigned' }
  | { kind: 'kv-all' }
  | { kind: 'kv-unassigned' }
  | { kind: 'project'; projectId: string };

interface ProjectSidebarProps {
  view: SidebarView;
  projects: ProjectRecord[];
  totalAccountCount: number;
  unassignedCount: number;
  totalSecretCount: number;
  unassignedSecretCount: number;
  onSelectView: (view: SidebarView) => void;
  onCreateProject: () => void;
}

export function ProjectSidebar({
  view,
  projects,
  totalAccountCount,
  unassignedCount,
  totalSecretCount,
  unassignedSecretCount,
  onSelectView,
  onCreateProject,
}: ProjectSidebarProps) {
  return (
    <aside className="flex h-full flex-col bg-surface select-none">
      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        {/* Views */}
        <div>
          <p className="mb-1.5 px-2 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            Views
          </p>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => onSelectView({ kind: 'all' })}
              className={cn(
                'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors',
                view.kind === 'all'
                  ? 'bg-brand-tint/15 font-medium text-brand'
                  : 'text-fg-secondary hover:bg-fill hover:text-fg',
              )}
            >
              <span className="flex items-center gap-2 truncate">
                <Layers className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                All Accounts
              </span>
              <span className="font-mono text-[11px] text-fg-muted">{totalAccountCount}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectView({ kind: 'unassigned' })}
              className={cn(
                'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors',
                view.kind === 'unassigned'
                  ? 'bg-brand-tint/15 font-medium text-brand'
                  : 'text-fg-secondary hover:bg-fill hover:text-fg',
              )}
            >
              <span className="flex items-center gap-2 truncate">
                <Inbox className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                Unassigned
              </span>
              <span className="font-mono text-[11px] text-fg-muted">{unassignedCount}</span>
            </button>
          </div>
        </div>

        {/* KeyVault */}
        <div>
          <p className="mb-1.5 px-2 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            KeyVault
          </p>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => onSelectView({ kind: 'kv-all' })}
              className={cn(
                'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors',
                view.kind === 'kv-all'
                  ? 'bg-brand-tint/15 font-medium text-brand'
                  : 'text-fg-secondary hover:bg-fill hover:text-fg',
              )}
            >
              <span className="flex items-center gap-2 truncate">
                <KeyRound className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                All Secrets
              </span>
              <span className="font-mono text-[11px] text-fg-muted">{totalSecretCount}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectView({ kind: 'kv-unassigned' })}
              className={cn(
                'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors',
                view.kind === 'kv-unassigned'
                  ? 'bg-brand-tint/15 font-medium text-brand'
                  : 'text-fg-secondary hover:bg-fill hover:text-fg',
              )}
            >
              <span className="flex items-center gap-2 truncate">
                <Inbox className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                Unassigned Secrets
              </span>
              <span className="font-mono text-[11px] text-fg-muted">{unassignedSecretCount}</span>
            </button>
          </div>
        </div>

        {/* Projects */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2">
            <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
              Projects
            </p>
            <button
              type="button"
              onClick={onCreateProject}
              title="New Project"
              aria-label="New Project"
              className="inline-flex h-5 w-5 items-center justify-center rounded text-fg-muted transition-colors hover:bg-fill hover:text-fg"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          </div>

          {projects.length === 0 ? (
            <button
              type="button"
              onClick={onCreateProject}
              className="flex w-full items-center gap-2 rounded-md border border-dashed border-hairline-strong px-2.5 py-2 text-left text-xs text-fg-muted transition-colors hover:border-edge hover:bg-fill-subtle hover:text-fg"
            >
              <FolderKanban className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              <span>Create first project</span>
            </button>
          ) : (
            <div className="space-y-0.5">
              {projects.map((project) => {
                const isActive = view.kind === 'project' && view.projectId === project.id;
                const colorStyle = getProjectColorStyle(project.color);
                return (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => onSelectView({ kind: 'project', projectId: project.id })}
                    className={cn(
                      'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors',
                      isActive
                        ? 'bg-brand-tint/15 font-medium text-brand'
                        : 'text-fg-secondary hover:bg-fill hover:text-fg',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', colorStyle.dot)} />
                      <span className="truncate">{project.name}</span>
                    </span>
                    <span className="ml-2 shrink-0 font-mono text-[11px] text-fg-muted">
                      {project.accountCount}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-hairline px-3 py-2 font-mono text-[10px] text-fg-subtle">
        Zero-knowledge AES-256-GCM
      </div>
    </aside>
  );
}
