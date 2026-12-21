'use client';

import type { RefObject } from 'react';
import { Download, Link2, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ProjectRecord } from '@/lib/storage/types';
import {
  cn,
  ENVIRONMENT_OPTIONS,
  getProjectColorStyle,
  type EnvironmentId,
} from '@/lib/utils';
import type { SidebarView } from '@/components/sidebar/ProjectSidebar';

interface AccountToolbarProps {
  view: SidebarView;
  activeProject: ProjectRecord | null;
  searchInputRef: RefObject<HTMLInputElement | null>;
  search: string;
  envFilter: EnvironmentId | '';
  tagFilter: string;
  availableTags: string[];
  accountCount: number;
  onSearchChange: (value: string) => void;
  onEnvChange: (value: EnvironmentId | '') => void;
  onTagChange: (value: string) => void;
  onNewAccount: () => void;
  onImportAccounts: () => void;
  onExportAccounts: () => void;
  exporting?: boolean;
  onEditProject: (project: ProjectRecord) => void;
  onDeleteProject: (project: ProjectRecord) => void;
  onLinkAccounts: (project: ProjectRecord) => void;
}

export function AccountToolbar({
  view,
  activeProject,
  searchInputRef,
  search,
  envFilter,
  tagFilter,
  availableTags,
  accountCount,
  onSearchChange,
  onEnvChange,
  onTagChange,
  onNewAccount,
  onImportAccounts,
  onExportAccounts,
  exporting = false,
  onEditProject,
  onDeleteProject,
  onLinkAccounts,
}: AccountToolbarProps) {
  const title =
    view.kind === 'all'
      ? 'All Accounts'
      : view.kind === 'unassigned'
        ? 'Unassigned Accounts'
        : activeProject?.name ?? 'Project';

  const projectColor = activeProject ? getProjectColorStyle(activeProject.color) : null;

  return (
    <div className="border-b border-hairline bg-surface px-4 py-3 space-y-2.5">
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {projectColor && <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', projectColor.dot)} />}
            <h1 className="truncate text-sm font-semibold tracking-tight text-fg-bright">
              {title}
            </h1>
            <span className="rounded bg-fill px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
              {accountCount}
            </span>
          </div>
          {activeProject?.description && (
            <p className="mt-0.5 truncate text-xs text-fg-muted">{activeProject.description}</p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {activeProject && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onLinkAccounts(activeProject)}
                title="Link existing dev resources to this project"
              >
                <Link2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span className="hidden sm:inline">Link Resources</span>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onEditProject(activeProject)}
                title="Edit project"
                aria-label="Edit project"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onDeleteProject(activeProject)}
                title="Delete project (keeps accounts)"
                aria-label="Delete project"
                className="hover:text-danger"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={exporting || accountCount === 0}
            onClick={onExportAccounts}
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
            {exporting ? 'Exporting...' : 'Export'}
          </Button>
          <Button variant="secondary" size="sm" onClick={onImportAccounts}>
            <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
            Import
          </Button>
          <Button variant="primary" size="sm" onClick={onNewAccount}>
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            New Account
          </Button>
        </div>
      </div>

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
            placeholder="Search name, email, domain, tags... (/)"
            className="h-7 w-full rounded-md border border-hairline-strong bg-sunken pl-8 pr-7 text-xs text-fg placeholder:text-fg-subtle transition-colors focus:border-brand focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Env filter pills */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onEnvChange('')}
            className={cn(
              'h-7 rounded-md border px-2 font-mono text-[11px] transition-colors',
              envFilter === ''
                ? 'border-brand/40 bg-brand-tint/15 text-brand'
                : 'border-hairline bg-raised text-fg-muted hover:border-edge hover:text-fg',
            )}
          >
            all
          </button>
          {ENVIRONMENT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onEnvChange(envFilter === opt.id ? '' : opt.id)}
              className={cn(
                'h-7 rounded-md border px-2 font-mono text-[11px] transition-colors',
                envFilter === opt.id
                  ? opt.badge
                  : 'border-hairline bg-raised text-fg-muted hover:border-edge hover:text-fg',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {availableTags.length > 0 && (
          <select
            aria-label="Filter by tag"
            value={tagFilter}
            onChange={(e) => onTagChange(e.target.value)}
            className="h-7 rounded-md border border-hairline-strong bg-raised px-2 font-mono text-[11px] text-fg-secondary focus:border-brand focus:outline-none"
          >
            <option value="">All tags</option>
            {availableTags.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
