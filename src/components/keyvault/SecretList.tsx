'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useVault } from '@/components/vault/vault-context';
import type { KeyVaultSecretRecord } from '@/lib/storage/types';
import { cn, getEnvironmentStyle } from '@/lib/utils';

const AUTO_MASK_SECONDS = 30;

interface SecretListProps {
  secrets: KeyVaultSecretRecord[];
  selectedId: string | null;
  loading: boolean;
  onSelect: (secret: KeyVaultSecretRecord) => void;
  onCreateNew: () => void;
  onRevealValue: (
    secretId: string,
    vaultKey: CryptoKey,
  ) => Promise<{ plaintext: string; version: number }>;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
}

interface TableSecretValueCellProps {
  secret: KeyVaultSecretRecord;
  onRevealValue: (
    secretId: string,
    vaultKey: CryptoKey,
  ) => Promise<{ plaintext: string; version: number }>;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
}

function TableSecretValueCell({
  secret,
  onRevealValue,
  onRequestUnlock,
}: TableSecretValueCellProps) {
  const { vaultKey } = useVault();
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    setPlaintext(null);
    setError(null);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    hide();
    setCopied(false);
  }, [secret.id, secret.currentVersion, hide]);

  useEffect(() => {
    if (!vaultKey) hide();
  }, [vaultKey, hide]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  async function runReveal(activeKey: CryptoKey) {
    setLoading(true);
    setError(null);
    try {
      const result = await onRevealValue(secret.id, activeKey);
      setPlaintext(result.plaintext);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setPlaintext(null);
        timerRef.current = null;
      }, AUTO_MASK_SECONDS * 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to decrypt secret');
    } finally {
      setLoading(false);
    }
  }

  async function runCopy(activeKey: CryptoKey) {
    setLoading(true);
    setError(null);
    try {
      const value = plaintext ?? (await onRevealValue(secret.id, activeKey)).plaintext;
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to copy secret');
    } finally {
      setLoading(false);
    }
  }

  function handleToggle(e: React.MouseEvent) {
    e.stopPropagation();
    if (plaintext !== null) {
      hide();
      return;
    }
    if (vaultKey) {
      void runReveal(vaultKey);
    } else {
      onRequestUnlock((key) => void runReveal(key));
    }
  }

  function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    if (vaultKey) {
      void runCopy(vaultKey);
    } else {
      onRequestUnlock((key) => void runCopy(key));
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5" title={error ?? undefined}>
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
          aria-label={plaintext !== null ? 'Mask value' : 'Show value'}
          title={plaintext !== null ? 'Mask value' : 'Show value'}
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
          aria-label="Copy value"
          title={copied ? 'Copied' : 'Copy value'}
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

export function SecretList({
  secrets,
  selectedId,
  loading,
  onSelect,
  onCreateNew,
  onRevealValue,
  onRequestUnlock,
}: SecretListProps) {
  if (loading && secrets.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-xs text-fg-muted">
        Loading KeyVault secrets...
      </div>
    );
  }

  if (secrets.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-hairline-strong bg-raised text-fg-subtle">
          <KeyRound className="h-5 w-5" strokeWidth={1.5} />
        </div>
        <p className="text-sm font-medium text-fg-bright">No KeyVault secrets yet</p>
        <p className="mt-1 max-w-xs text-xs text-fg-muted">
          Store encrypted API keys, tokens, and runtime configuration secrets. Link them to projects
          to serve over the zero-knowledge KeyVault API.
        </p>
        <Button size="sm" className="mt-4" onClick={onCreateNew}>
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          Add KeyVault Secret
        </Button>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto">
      <table className="w-full min-w-[480px] table-fixed border-collapse text-left">
        <thead className="sticky top-0 z-10 border-b border-hairline bg-surface">
          <tr>
            <th
              scope="col"
              className="w-[40%] py-2 pl-4 pr-3 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle"
            >
              Name
            </th>
            <th
              scope="col"
              className="w-[38%] px-3 py-2 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle"
            >
              Value
            </th>
            <th
              scope="col"
              className="w-[22%] py-2 pl-3 pr-4 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle"
            >
              Expiration
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {secrets.map((secret) => {
            const isSelected = secret.id === selectedId;
            const envStyle = getEnvironmentStyle(secret.environment);
            const expiresDate = secret.expiresAt ? new Date(secret.expiresAt) : null;
            const expiresMs = expiresDate && !Number.isNaN(expiresDate.getTime()) ? expiresDate.getTime() : null;
            const now = Date.now();
            const isExpired = expiresMs !== null && expiresMs <= now;
            const isExpiringSoon =
              expiresMs !== null && !isExpired && expiresMs - now <= 7 * 24 * 60 * 60 * 1000;

            return (
              <tr
                key={secret.id}
                tabIndex={0}
                aria-selected={isSelected}
                onClick={() => onSelect(secret)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(secret);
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
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="truncate font-mono text-xs font-semibold text-fg-bright"
                      title={secret.name}
                    >
                      {secret.name}
                    </span>
                    <span className="shrink-0 rounded border border-hairline-strong bg-raised px-1.5 py-0.5 font-mono text-[10px] leading-none text-fg-muted">
                      v{secret.currentVersion}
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
                  <TableSecretValueCell
                    secret={secret}
                    onRevealValue={onRevealValue}
                    onRequestUnlock={onRequestUnlock}
                  />
                </td>

                <td className="py-2.5 pl-3 pr-4 align-middle">
                  {expiresDate && expiresMs !== null ? (
                    <span
                      title={expiresDate.toLocaleString()}
                      className={cn(
                        'inline-flex items-center gap-1.5 truncate font-mono text-[11px]',
                        isExpired
                          ? 'text-danger'
                          : isExpiringSoon
                            ? 'text-warning'
                            : 'text-fg-muted',
                      )}
                    >
                      {isExpired && (
                        <span className="shrink-0 rounded border border-danger-tint/40 bg-danger-tint/15 px-1 py-0.5 text-[10px] leading-none text-danger">
                          Expired
                        </span>
                      )}
                      <span className="truncate">{expiresDate.toLocaleDateString()}</span>
                    </span>
                  ) : (
                    <span className="font-mono text-[11px] text-fg-subtle">Never</span>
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
