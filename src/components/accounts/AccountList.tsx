'use client';

import { ExternalLink, Globe, KeyRound, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ResourceAccountRecord } from '@/lib/storage/types';
import {
  cn,
  extractDomain,
  formatRelativeDate,
  getEnvironmentStyle,
  getProjectColorStyle,
} from '@/lib/utils';

interface AccountListProps {
  accounts: ResourceAccountRecord[];
  selectedId: string | null;
  loading: boolean;
  onSelect: (account: ResourceAccountRecord) => void;
  onCreateNew: () => void;
}

export function AccountList({
  accounts,
  selectedId,
  loading,
  onSelect,
  onCreateNew,
}: AccountListProps) {
  if (loading && accounts.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-xs text-fg-muted">
        Loading dev resource accounts...
      </div>
    );
  }

  if (accounts.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-hairline-strong bg-raised text-fg-muted">
          <KeyRound className="h-4 w-4" strokeWidth={1.5} />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium text-fg">No dev resource accounts here</p>
          <p className="max-w-xs text-xs text-fg-muted">
            Add credentials for external services like Cloudflare, Resend, Stripe, or Neon. Passwords are encrypted in your browser.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={onCreateNew}>
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          Add Resource Account
        </Button>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto divide-y divide-hairline">
      {accounts.map((account) => {
        const isSelected = account.id === selectedId;
        const envStyle = getEnvironmentStyle(account.environment);
        const domain = extractDomain(account.serviceUrl);

        return (
          <div
            key={account.id}
            role="button"
            tabIndex={0}
            onClick={() => onSelect(account)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(account);
              }
            }}
            className={cn(
              'group relative flex cursor-pointer items-start justify-between gap-3 px-4 py-2.5 transition-colors focus:outline-none focus-visible:bg-fill',
              isSelected
                ? 'bg-brand-tint/10 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-brand-solid'
                : 'hover:bg-fill-subtle',
            )}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-xs font-medium text-fg-bright">
                  {account.name}
                </span>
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

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] text-fg-muted">
                <span className="truncate">{account.email}</span>
                {domain && (
                  <span className="inline-flex items-center gap-1 text-fg-subtle">
                    <Globe className="h-3 w-3" strokeWidth={1.5} />
                    {domain}
                  </span>
                )}
              </div>

              {(account.projects.length > 0 || account.tags.length > 0) && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {account.projects.map((p) => {
                    const c = getProjectColorStyle(p.color);
                    return (
                      <span
                        key={p.id}
                        className={cn(
                          'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] leading-none',
                          c.badge,
                        )}
                      >
                        <span className={cn('h-1.5 w-1.5 rounded-full', c.dot)} />
                        {p.name}
                      </span>
                    );
                  })}
                  {account.tags.slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-fill px-1.5 py-0.5 font-mono text-[10px] leading-none text-fg-muted"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <span className="font-mono text-[10px] text-fg-subtle">
                {formatRelativeDate(account.updatedAt)}
              </span>
              {account.serviceUrl && (
                <a
                  href={account.serviceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  title={`Open ${domain}`}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-fg-subtle opacity-0 transition-opacity hover:bg-fill hover:text-brand group-hover:opacity-100"
                >
                  <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
                </a>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
