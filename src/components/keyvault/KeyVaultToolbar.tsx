'use client';

import type { RefObject } from 'react';
import { Download, Plus, Search, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ProjectRecord } from '@/lib/storage/types';
import {
  cn,
  ENVIRONMENT_OPTIONS,
  getProjectColorStyle,
  type EnvironmentId,
} from '@/lib/utils';
import type { SidebarView } from '@/components/sidebar/ProjectSidebar';

interface KeyVaultToolbarProps {
  view: SidebarView;
  activeProject: ProjectRecord | null;
  searchInputRef: RefObject<HTMLInputElement | null>;
  search: string;
  envFilter: EnvironmentId | '';
  tagFilter: string;
  availableTags: string[];
  secretCount: number;
  onSearchChange: (value: string) => void;
  onEnvChange: (value: EnvironmentId | '') => void;
  onTagChange: (value: string) => void;
  onNewSecret: () => void;
  onImportSecrets: () => void;
  onExportSecrets: () => void;
  exporting?: boolean;
  hideHeader?: boolean;
}

export function KeyVaultToolbar({
  view,
  activeProject,
  searchInputRef,
  search,
  envFilter,
  tagFilter,
  availableTags,
  secretCount,
  onSearchChange,
  onEnvChange,
  onTagChange,
  onNewSecret,
  onImportSecrets,
  onExportSecrets,
  exporting = false,
  hideHeader = false,
}: KeyVaultToolbarProps) {
  const title =
    view.kind === 'kv-all'
      ? 'All Secrets'
      : view.kind === 'kv-unassigned'
        ? 'Unassigned Secrets'
        : `${activeProject?.name ?? 'Project'} — KeyVault`;

  const projectColor = activeProject ? getProjectColorStyle(activeProject.color) : null;

  return (
    <div className="border-b border-hairline bg-surface px-4 py-3 space-y-2.5">
      {!hideHeader && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {projectColor && (
                <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', projectColor.dot)} />
              )}
              <h1 className="truncate text-sm font-semibold tracking-tight text-fg-bright">
                {title}
              </h1>
              <span className="rounded bg-fill px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                {secretCount}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={exporting || secretCount === 0}
              onClick={onExportSecrets}
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              {exporting ? 'Exporting...' : 'Export'}
            </Button>
            <Button variant="secondary" size="sm" onClick={onImportSecrets}>
              <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
              Import
            </Button>
            <Button variant="primary" size="sm" onClick={onNewSecret}>
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              New Secret
            </Button>
          </div>
        </div>
      )}

      {/* Filter strip */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle"
            strokeWidth={1.5}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter secrets by name, description, account, or tag..."
            className="h-8 w-full rounded-md border border-hairline-strong bg-sunken pl-8 pr-7 text-xs text-fg placeholder:text-fg-subtle focus:border-brand focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          )}
        </div>

        <select
          aria-label="Filter by environment"
          value={envFilter}
          onChange={(e) => onEnvChange(e.target.value as EnvironmentId | '')}
          className="h-8 rounded-md border border-hairline-strong bg-sunken px-2 text-xs text-fg focus:border-brand focus:outline-none"
        >
          <option value="">All envs</option>
          {ENVIRONMENT_OPTIONS.map((env) => (
            <option key={env.id} value={env.id}>
              {env.label}
            </option>
          ))}
        </select>

        {availableTags.length > 0 && (
          <select
            aria-label="Filter by tag"
            value={tagFilter}
            onChange={(e) => onTagChange(e.target.value)}
            className="h-8 rounded-md border border-hairline-strong bg-sunken px-2 text-xs text-fg focus:border-brand focus:outline-none"
          >
            <option value="">All tags</option>
            {availableTags.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </select>
        )}

        {hideHeader && (
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={exporting || secretCount === 0}
              onClick={onExportSecrets}
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              {exporting ? 'Exporting...' : 'Export'}
            </Button>
            <Button variant="secondary" size="sm" onClick={onImportSecrets}>
              <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
              Import
            </Button>
            <Button variant="primary" size="sm" onClick={onNewSecret}>
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              New Secret
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
