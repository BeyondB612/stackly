'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Lock, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useVault } from '@/components/vault/vault-context';
import type { KeyVaultTokenRecord, ProjectRecord } from '@/lib/storage/types';
import { formatRelativeDate } from '@/lib/utils';

interface ProjectTokensPanelProps {
  project: ProjectRecord;
  tokens: KeyVaultTokenRecord[];
  loading: boolean;
  onMintToken: (
    project: ProjectRecord,
    name: string,
    expiresAt: string | null,
    vaultKey: CryptoKey,
  ) => Promise<{ token: KeyVaultTokenRecord; rawToken: string }>;
  onRevokeToken: (projectId: string, tokenId: string) => Promise<void>;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
}

export function ProjectTokensPanel({
  project,
  tokens,
  loading,
  onMintToken,
  onRevokeToken,
  onRequestUnlock,
}: ProjectTokensPanelProps) {
  const { vaultKey } = useVault();

  const [name, setName] = useState('');
  const [expiresAtLocal, setExpiresAtLocal] = useState('');
  const [minting, setMinting] = useState(false);
  const [error, setError] = useState('');
  const [mintedToken, setMintedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedBatchCurl, setCopiedBatchCurl] = useState(false);

  useEffect(() => {
    setMintedToken(null);
    setError('');
  }, [project.id]);

  async function doMint(activeKey: CryptoKey) {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Token name is required.');
      return;
    }
    setMinting(true);
    setError('');
    try {
      const expiresAt = expiresAtLocal ? new Date(expiresAtLocal).toISOString() : null;
      const res = await onMintToken(project, trimmed, expiresAt, activeKey);
      setMintedToken(res.rawToken);
      setName('');
      setExpiresAtLocal('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create token');
    } finally {
      setMinting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!vaultKey) {
      onRequestUnlock((unlocked) => {
        void doMint(unlocked);
      });
      return;
    }
    void doMint(vaultKey);
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-host';
  const batchEndpoint = `${origin}/${project.id}/secrets`;

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-5">
      {/* Create Token Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-hairline-strong bg-surface p-4 space-y-3"
      >
        <div>
          <h3 className="text-xs font-semibold text-fg-bright">Create Project API Token</h3>
          <p className="mt-0.5 text-xs text-fg-muted">
            Minted client-side with this project&apos;s zero-knowledge decryption key embedded in the
            Bearer token. The server only stores the SHA-256 hash and cannot decrypt secrets without
            your token.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="kv-token-name" className="block text-[11px] font-medium text-fg-secondary">
              Token Name
            </label>
            <Input
              id="kv-token-name"
              placeholder="e.g. prod-vercel-runtime"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="kv-token-exp" className="block text-[11px] font-medium text-fg-secondary">
              Expires At (optional)
            </label>
            <Input
              id="kv-token-exp"
              type="datetime-local"
              value={expiresAtLocal}
              onChange={(e) => setExpiresAtLocal(e.target.value)}
            />
          </div>
        </div>

        {error && <p className="text-xs text-danger">{error}</p>}

        <div className="flex items-center justify-between pt-1">
          <span className="flex items-center gap-1 font-mono text-[10px] text-fg-subtle">
            <Lock className="h-3 w-3" strokeWidth={1.5} />
            Scoped to project: <strong className="text-fg-secondary">{project.name}</strong>
          </span>
          <Button type="submit" size="sm" disabled={minting}>
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            {minting ? 'Minting...' : 'Generate Token'}
          </Button>
        </div>
      </form>

      {/* One-Time Minted Token Callout */}
      {mintedToken && (
        <div className="rounded-lg border border-warning-tint/45 bg-warning-tint/10 p-4 space-y-2.5">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-fg-bright">
                Copy your new API token now — it will never be shown again
              </p>
              <p className="mt-0.5 text-xs text-fg-muted">
                Stackly does not store the raw token or decryption key on the server.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-md border border-hairline-strong bg-sunken px-2.5 py-2">
            <code
              data-testid="minted-project-token"
              className="min-w-0 flex-1 select-all break-all font-mono text-xs text-fg-bright"
            >
              {mintedToken}
            </code>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={async () => {
                await navigator.clipboard.writeText(mintedToken);
                setCopiedToken(true);
                setTimeout(() => setCopiedToken(false), 1800);
              }}
            >
              {copiedToken ? (
                <>
                  <Check className="h-3 w-3 text-success" strokeWidth={1.75} />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" strokeWidth={1.5} />
                  Copy Token
                </>
              )}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <code className="truncate font-mono text-[11px] text-fg-secondary">
              GET {batchEndpoint}
            </code>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={async () => {
                await navigator.clipboard.writeText(
                  `curl -H "Authorization: Bearer ${mintedToken}" "${batchEndpoint}"`,
                );
                setCopiedBatchCurl(true);
                setTimeout(() => setCopiedBatchCurl(false), 1800);
              }}
            >
              {copiedBatchCurl ? (
                <>
                  <Check className="h-3 w-3 text-success" strokeWidth={1.75} />
                  Copied curl
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" strokeWidth={1.5} />
                  Copy Batch curl
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* Existing Tokens List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            Active Tokens ({tokens.length})
          </h4>
          <span className="font-mono text-[10px] text-fg-subtle">
            Project ID: <code>{project.id}</code>
          </span>
        </div>

        {loading && tokens.length === 0 ? (
          <p className="text-xs text-fg-muted">Loading tokens...</p>
        ) : tokens.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-hairline-strong p-6 text-center">
            <KeyRound className="mb-2 h-5 w-5 text-fg-subtle" strokeWidth={1.5} />
            <p className="text-xs font-medium text-fg-secondary">No API tokens for this project</p>
            <p className="mt-0.5 text-xs text-fg-muted">
              Generate a token above to fetch secrets from your apps or CI pipelines.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-hairline rounded-lg border border-hairline-strong bg-surface">
            {tokens.map((tok) => {
              const isExpired =
                tok.expiresAt !== null && new Date(tok.expiresAt).getTime() <= Date.now();
              return (
                <div
                  key={tok.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-fg-bright">{tok.name}</span>
                      <code className="rounded border border-hairline-strong bg-raised px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                        {tok.tokenPrefix}…
                      </code>
                      {isExpired && (
                        <span className="rounded border border-danger-tint/40 bg-danger-tint/15 px-1.5 py-0.5 font-mono text-[10px] text-danger">
                          Expired
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-[10px] text-fg-subtle">
                      Created {formatRelativeDate(tok.createdAt)} · Last used{' '}
                      {tok.lastUsedAt ? formatRelativeDate(tok.lastUsedAt) : 'never'}
                      {tok.expiresAt ? ` · Expires ${new Date(tok.expiresAt).toLocaleDateString()}` : ''}
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="hover:text-danger"
                    onClick={async () => {
                      if (
                        !window.confirm(
                          `Revoke API token "${tok.name}"? Any apps using it will immediately receive 401 Unauthorized.`,
                        )
                      ) {
                        return;
                      }
                      await onRevokeToken(project.id, tok.id);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Revoke
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
