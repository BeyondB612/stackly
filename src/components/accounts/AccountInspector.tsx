'use client';

import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FolderKanban,
  KeyRound,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PasswordRevealField } from './PasswordRevealField';
import type {
  KeyVaultSecretRecord,
  ProjectRecord,
  ResourceAccountRecord,
} from '@/lib/storage/types';
import {
  cn,
  extractDomain,
  formatRelativeDate,
  getEnvironmentStyle,
  getProjectColorStyle,
} from '@/lib/utils';

interface AccountInspectorProps {
  account: ResourceAccountRecord | null;
  allProjects: ProjectRecord[];
  linkedSecrets?: KeyVaultSecretRecord[];
  onSelectSecret?: (secret: KeyVaultSecretRecord) => void;
  onEdit: (account: ResourceAccountRecord) => void;
  onDelete: (account: ResourceAccountRecord) => void;
  onUpdateProjectLinks: (account: ResourceAccountRecord, projectIds: string[]) => Promise<void>;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
  onCloseMobile?: () => void;
}

export function AccountInspector({
  account,
  allProjects,
  linkedSecrets = [],
  onSelectSecret,
  onEdit,
  onDelete,
  onUpdateProjectLinks,
  onRequestUnlock,
  onCloseMobile,
}: AccountInspectorProps) {
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [updatingProjects, setUpdatingProjects] = useState(false);

  if (!account) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-surface p-6 text-center">
        <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-lg border border-hairline bg-raised text-fg-subtle">
          <KeyRound className="h-4 w-4" strokeWidth={1.5} />
        </div>
        <p className="text-xs font-medium text-fg-secondary">Select a resource account</p>
        <p className="mt-1 max-w-[220px] text-xs text-fg-muted">
          Inspect details, open service dashboards, or click to decrypt passwords locally.
        </p>
      </div>
    );
  }

  const envStyle = getEnvironmentStyle(account.environment);
  const linkedIds = new Set(account.projects.map((p) => p.id));

  async function copyEmail() {
    if (!account) return;
    await navigator.clipboard.writeText(account.email);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 1800);
  }

  async function toggleProject(projectId: string) {
    if (!account) return;
    setUpdatingProjects(true);
    try {
      const next = new Set(linkedIds);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      await onUpdateProjectLinks(account, Array.from(next));
    } finally {
      setUpdatingProjects(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-surface">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-hairline px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-fg-bright">{account.name}</h2>
            {envStyle && (
              <span
                className={cn(
                  'shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none',
                  envStyle.badge,
                )}
              >
                {envStyle.label}
              </span>
            )}
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-fg-muted">
            Updated {formatRelativeDate(account.updatedAt)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onEdit(account)}
            title="Edit account"
            aria-label="Edit account"
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onDelete(account)}
            title="Delete account"
            aria-label="Delete account"
            className="hover:text-danger"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>
          {onCloseMobile && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onCloseMobile}
              aria-label="Close details"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </Button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Email */}
        <div className="space-y-1.5">
          <span className="block font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            Account Email / Login
          </span>
          <div className="flex items-center justify-between gap-2 rounded-md border border-hairline-strong bg-sunken px-2.5 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg">
              {account.email}
            </span>
            <Button type="button" variant="secondary" size="xs" onClick={copyEmail}>
              {copiedEmail ? (
                <>
                  <Check className="h-3 w-3 text-success" strokeWidth={1.75} />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" strokeWidth={1.5} />
                  Copy
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Click-to-decrypt Password */}
        <PasswordRevealField accountId={account.id} onRequestUnlock={onRequestUnlock} />

        {/* Service Link */}
        <div className="space-y-1.5">
          <span className="block font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            Service Link
          </span>
          {account.serviceUrl ? (
            <a
              href={account.serviceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 rounded-md border border-hairline-strong bg-raised px-2.5 py-2 text-xs text-brand transition-colors hover:border-brand/50 hover:bg-brand-tint/10"
            >
              <span className="truncate font-mono text-[11px]">
                {extractDomain(account.serviceUrl)} — {account.serviceUrl}
              </span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
            </a>
          ) : (
            <p className="text-xs text-fg-subtle">No service URL added</p>
          )}
        </div>

        {/* Description */}
        <div className="space-y-1.5">
          <span className="block font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            Description &amp; Notes
          </span>
          {account.description ? (
            <div className="whitespace-pre-wrap rounded-md border border-hairline bg-raised p-2.5 text-xs leading-relaxed text-fg-secondary">
              {account.description}
            </div>
          ) : (
            <p className="text-xs text-fg-subtle">No description</p>
          )}
        </div>

        {/* Tags */}
        {account.tags.length > 0 && (
          <div className="space-y-1.5">
            <span className="block font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
              Tags
            </span>
            <div className="flex flex-wrap gap-1.5">
              {account.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded border border-hairline-strong bg-raised px-2 py-0.5 font-mono text-[11px] text-fg-secondary"
                >
                  #{tag}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Linked Projects (Many-to-many) */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            <FolderKanban className="h-3 w-3" strokeWidth={1.5} />
            Projects
          </div>
          {allProjects.length === 0 ? (
            <p className="text-xs text-fg-subtle">Create a project in the sidebar to group accounts.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {allProjects.map((project) => {
                const isLinked = linkedIds.has(project.id);
                const c = getProjectColorStyle(project.color);
                return (
                  <button
                    key={project.id}
                    type="button"
                    disabled={updatingProjects}
                    onClick={() => void toggleProject(project.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors',
                      isLinked
                        ? c.badge
                        : 'border-hairline bg-raised text-fg-muted hover:border-edge hover:text-fg',
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', c.dot)} />
                    {project.name}
                    {isLinked && <Check className="h-3 w-3" strokeWidth={2} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Linked KeyVault Secrets */}
        {linkedSecrets.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
              <KeyRound className="h-3 w-3" strokeWidth={1.5} />
              KeyVault Secrets ({linkedSecrets.length})
            </div>
            <div className="space-y-1">
              {linkedSecrets.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => onSelectSecret?.(sec)}
                  className="flex w-full items-center justify-between gap-2 rounded-md border border-hairline-strong bg-raised px-2.5 py-1.5 text-left text-xs transition-colors hover:border-edge"
                >
                  <span className="truncate font-mono text-fg-bright">{sec.name}</span>
                  <span className="shrink-0 font-mono text-[10px] text-fg-muted">
                    v{sec.currentVersion}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
