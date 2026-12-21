'use client';

import { Check, Copy, Eye, EyeOff, KeyRound, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useVault } from '@/components/vault/vault-context';
import { useSecretReveal } from '@/hooks/use-secret-reveal';
import type { ResourceAccountRecord } from '@/lib/storage/types';
import { cn, getEnvironmentStyle } from '@/lib/utils';

interface AccountListProps {
  accounts: ResourceAccountRecord[];
  selectedId: string | null;
  loading: boolean;
  onSelect: (account: ResourceAccountRecord) => void;
  onCreateNew: () => void;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
}

interface TablePasswordCellProps {
  account: ResourceAccountRecord;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
}

function TablePasswordCell({ account, onRequestUnlock }: TablePasswordCellProps) {
  const { user, vaultKey } = useVault();
  const { plaintext, loading, copied, error, reveal, hide, copyPassword } = useSecretReveal(
    account.id,
    user?.id ?? null,
  );

  if (!account.hasPassword) {
    return <span className="font-mono text-[11px] text-fg-subtle">—</span>;
  }

  function handleToggle(e: React.MouseEvent) {
    e.stopPropagation();
    if (plaintext !== null) {
      hide();
      return;
    }
    if (vaultKey) {
      void reveal(vaultKey);
    } else {
      onRequestUnlock((key) => void reveal(key));
    }
  }

  function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    if (vaultKey) {
      void copyPassword(vaultKey);
    } else {
      onRequestUnlock((key) => void copyPassword(key));
    }
  }

  return (
    <div className="flex items-center gap-1.5 min-w-0" title={error ?? undefined}>
      {plaintext !== null ? (
        <code
          onClick={(e) => e.stopPropagation()}
          className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-bright select-all"
          title={plaintext}
        >
          {plaintext}
        </code>
      ) : (
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] tracking-wider text-fg-subtle">
          ••••••••
        </span>
      )}

      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          disabled={loading}
          onClick={handleToggle}
          aria-label={plaintext !== null ? 'Mask password' : 'Show password'}
          title={plaintext !== null ? 'Mask password' : 'Show password'}
          className="inline-flex h-6 w-6 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-fill hover:text-fg disabled:opacity-50"
        >
          {plaintext !== null ? (
            <EyeOff className="h-3 w-3" strokeWidth={1.5} />
          ) : (
            <Eye className="h-3 w-3" strokeWidth={1.5} />
          )}
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={handleCopy}
          aria-label="Copy password"
          title={copied ? 'Copied' : 'Copy password'}
          className="inline-flex h-6 w-6 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-fill hover:text-fg disabled:opacity-50"
        >
          {copied ? (
            <Check className="h-3 w-3 text-success" strokeWidth={1.75} />
          ) : (
            <Copy className="h-3 w-3" strokeWidth={1.5} />
          )}
        </button>
      </div>
    </div>
  );
}

export function AccountList({
  accounts,
  selectedId,
  loading,
  onSelect,
  onCreateNew,
  onRequestUnlock,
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
    <div className="flex-1 overflow-auto">
      <table className="w-full min-w-[520px] table-fixed border-collapse text-left">
        <thead className="sticky top-0 z-10 border-b border-hairline bg-surface">
          <tr>
            <th
              scope="col"
              className="w-[26%] py-2 pl-4 pr-3 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle"
            >
              Name
            </th>
            <th
              scope="col"
              className="w-[26%] px-3 py-2 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle"
            >
              Email
            </th>
            <th
              scope="col"
              className="w-[24%] px-3 py-2 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle"
            >
              Password
            </th>
            <th
              scope="col"
              className="w-[24%] py-2 pl-3 pr-4 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle"
            >
              Link
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {accounts.map((account) => {
            const isSelected = account.id === selectedId;
            const envStyle = getEnvironmentStyle(account.environment);

            return (
              <tr
                key={account.id}
                tabIndex={0}
                aria-selected={isSelected}
                onClick={() => onSelect(account)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(account);
                  }
                }}
                className={cn(
                  'group cursor-pointer transition-colors focus:outline-none focus-visible:bg-fill',
                  isSelected ? 'bg-brand-tint/10' : 'hover:bg-fill-subtle',
                )}
              >
                <td
                  className={cn(
                    'border-l-2 py-2.5 pl-3.5 pr-3 align-middle',
                    isSelected ? 'border-l-brand-solid' : 'border-l-transparent',
                  )}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="truncate text-xs font-medium text-fg-bright"
                      title={account.name}
                    >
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
                </td>

                <td className="px-3 py-2.5 align-middle">
                  <span
                    className="block truncate font-mono text-[11px] text-fg-muted"
                    title={account.email}
                  >
                    {account.email}
                  </span>
                </td>

                <td className="px-3 py-2.5 align-middle">
                  <TablePasswordCell account={account} onRequestUnlock={onRequestUnlock} />
                </td>

                <td className="py-2.5 pl-3 pr-4 align-middle">
                  {account.serviceUrl ? (
                    <a
                      href={account.serviceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      title={account.serviceUrl}
                      className="block truncate font-mono text-[11px] text-brand underline decoration-brand/50 underline-offset-2 transition-colors hover:text-brand-bright hover:decoration-brand-bright"
                    >
                      {account.serviceUrl}
                    </a>
                  ) : (
                    <span className="font-mono text-[11px] text-fg-subtle">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
