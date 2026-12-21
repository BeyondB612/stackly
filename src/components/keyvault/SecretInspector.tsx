'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FolderKanban,
  History,
  KeyRound,
  Lock,
  Pencil,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useVault } from '@/components/vault/vault-context';
import type {
  KeyVaultSecretDetail,
  KeyVaultSecretRecord,
  ProjectRecord,
} from '@/lib/storage/types';
import {
  cn,
  formatRelativeDate,
  getEnvironmentStyle,
  getProjectColorStyle,
} from '@/lib/utils';

const AUTO_MASK_SECONDS = 30;

interface SecretInspectorProps {
  secret: KeyVaultSecretDetail | null;
  allProjects: ProjectRecord[];
  onEdit: (secret: KeyVaultSecretRecord) => void;
  onDelete: (secret: KeyVaultSecretRecord) => void;
  onRevealVersion: (
    secretId: string,
    vaultKey: CryptoKey,
    version?: number,
  ) => Promise<{ plaintext: string; version: number }>;
  onRollback: (
    secret: KeyVaultSecretDetail,
    targetVersion: number,
    vaultKey: CryptoKey,
  ) => Promise<void>;
  onToggleProjectLink: (
    secret: KeyVaultSecretDetail,
    nextProjectIds: string[],
    vaultKey: CryptoKey,
  ) => Promise<void>;
  onSelectAccount?: (accountId: string) => void;
  onRequestUnlock: (afterUnlock: (vaultKey: CryptoKey) => void) => void;
  onCloseMobile?: () => void;
}

export function SecretInspector({
  secret,
  allProjects,
  onEdit,
  onDelete,
  onRevealVersion,
  onRollback,
  onToggleProjectLink,
  onSelectAccount,
  onRequestUnlock,
  onCloseMobile,
}: SecretInspectorProps) {
  const { vaultKey } = useVault();

  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [revealedVersion, setRevealedVersion] = useState<number | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [revealError, setRevealError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [copiedValue, setCopiedValue] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [updatingProjects, setUpdatingProjects] = useState(false);
  const [projectError, setProjectError] = useState('');
  const [rollingBackVersion, setRollingBackVersion] = useState<number | null>(null);
  const [selectedEndpointProjectId, setSelectedEndpointProjectId] = useState<string>('');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearPlaintext = useCallback(() => {
    setPlaintext(null);
    setRevealedVersion(null);
    setSecondsLeft(0);
    setRevealError('');
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearPlaintext();
    setProjectError('');
    if (secret && secret.projects.length > 0) {
      setSelectedEndpointProjectId(secret.projects[0].id);
    } else {
      setSelectedEndpointProjectId('');
    }
  }, [secret?.id, secret?.currentVersion, secret?.projects.length, clearPlaintext]);

  useEffect(() => {
    if (!vaultKey) clearPlaintext();
  }, [vaultKey, clearPlaintext]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  if (!secret) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-surface p-6 text-center">
        <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-lg border border-hairline bg-raised text-fg-subtle">
          <KeyRound className="h-4 w-4" strokeWidth={1.5} />
        </div>
        <p className="text-xs font-medium text-fg-secondary">Select a KeyVault secret</p>
        <p className="mt-1 max-w-[230px] text-xs text-fg-muted">
          Click to decrypt secret values locally, inspect version history, or copy the runtime API
          endpoint.
        </p>
      </div>
    );
  }

  const activeSecret = secret;
  const envStyle = getEnvironmentStyle(activeSecret.environment);
  const linkedProjectIds = new Set(activeSecret.projects.map((p) => p.id));

  async function runReveal(activeKey: CryptoKey, version?: number) {
    setRevealing(true);
    setRevealError('');
    try {
      const result = await onRevealVersion(activeSecret.id, activeKey, version);
      setPlaintext(result.plaintext);
      setRevealedVersion(result.version);
      setSecondsLeft(AUTO_MASK_SECONDS);
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            clearPlaintext();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch (err) {
      setRevealError(err instanceof Error ? err.message : 'Decryption failed');
    } finally {
      setRevealing(false);
    }
  }

  function handleRevealClick(version?: number) {
    if (plaintext !== null && (version === undefined || version === revealedVersion)) {
      clearPlaintext();
      return;
    }
    if (!vaultKey) {
      onRequestUnlock((unlocked) => {
        void runReveal(unlocked, version);
      });
      return;
    }
    void runReveal(vaultKey, version);
  }

  async function handleCopyValue() {
    if (plaintext === null) return;
    await navigator.clipboard.writeText(plaintext);
    setCopiedValue(true);
    setTimeout(() => setCopiedValue(false), 1800);
  }

  function handleToggleProject(projectId: string) {
    const next = new Set(linkedProjectIds);
    if (next.has(projectId)) next.delete(projectId);
    else next.add(projectId);
    const nextIds = Array.from(next);

    async function run(activeKey: CryptoKey) {
      setUpdatingProjects(true);
      setProjectError('');
      try {
        await onToggleProjectLink(activeSecret, nextIds, activeKey);
      } catch (err) {
        setProjectError(err instanceof Error ? err.message : 'Failed to update project links');
      } finally {
        setUpdatingProjects(false);
      }
    }

    if (!vaultKey) {
      onRequestUnlock((unlocked) => {
        void run(unlocked);
      });
      return;
    }
    void run(vaultKey);
  }

  function handleRollbackClick(targetVersion: number) {
    if (
      !window.confirm(
        `Rollback "${activeSecret.name}" to v${targetVersion}? This creates a new version v${activeSecret.currentVersion + 1} with v${targetVersion}'s value.`,
      )
    ) {
      return;
    }

    async function run(activeKey: CryptoKey) {
      setRollingBackVersion(targetVersion);
      try {
        await onRollback(activeSecret, targetVersion, activeKey);
        clearPlaintext();
      } catch (err) {
        setRevealError(err instanceof Error ? err.message : 'Rollback failed');
      } finally {
        setRollingBackVersion(null);
      }
    }

    if (!vaultKey) {
      onRequestUnlock((unlocked) => {
        void run(unlocked);
      });
      return;
    }
    void run(vaultKey);
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-host';
  const endpointProjectId = selectedEndpointProjectId || activeSecret.projects[0]?.id || '';
  const endpointPath = endpointProjectId
    ? `/${endpointProjectId}/secrets/${encodeURIComponent(activeSecret.name)}`
    : '';
  const endpointUrl = endpointPath ? `${origin}${endpointPath}` : '';
  const curlCommand = endpointUrl
    ? `curl -H "Authorization: Bearer <PROJECT_TOKEN>" "${endpointUrl}"`
    : '';

  return (
    <div className="flex h-full flex-col bg-surface">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-hairline px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate font-mono text-sm font-semibold text-fg-bright">
              {activeSecret.name}
            </h2>
            <span className="shrink-0 rounded border border-hairline-strong bg-raised px-1.5 py-0.5 font-mono text-[10px] leading-none text-fg-muted">
              v{activeSecret.currentVersion}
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
          <p className="mt-0.5 font-mono text-[11px] text-fg-muted">
            Updated {formatRelativeDate(activeSecret.updatedAt)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onEdit(activeSecret)}
            title="Edit or rotate secret"
            aria-label="Edit secret"
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onDelete(activeSecret)}
            title="Delete secret"
            aria-label="Delete secret"
            className="hover:text-danger"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>
          {onCloseMobile && (
            <Button variant="ghost" size="icon" onClick={onCloseMobile} aria-label="Close details">
              <X className="h-4 w-4" strokeWidth={1.5} />
            </Button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Click-to-decrypt secret value */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
              Secret Value {revealedVersion ? `(v${revealedVersion})` : `(v${activeSecret.currentVersion})`}
            </span>
            {plaintext !== null && secondsLeft > 0 && (
              <span className="font-mono text-[10px] text-warning">
                Auto-masking in {secondsLeft}s
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 rounded-md border border-hairline-strong bg-sunken px-2.5 py-2">
            <div className="min-w-0 flex-1 overflow-x-auto font-mono text-xs">
              {plaintext !== null ? (
                <span className="select-all break-all text-fg-bright">{plaintext}</span>
              ) : (
                <span className="tracking-widest text-fg-subtle">••••••••••••••••</span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {plaintext !== null && (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => void handleCopyValue()}
                >
                  {copiedValue ? (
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
              )}

              <Button
                type="button"
                variant={plaintext !== null ? 'ghost' : 'secondary'}
                size="xs"
                onClick={() => handleRevealClick()}
                disabled={revealing}
              >
                {plaintext !== null ? (
                  <>
                    <EyeOff className="h-3 w-3" strokeWidth={1.5} />
                    Hide
                  </>
                ) : !vaultKey ? (
                  <>
                    <Lock className="h-3 w-3" strokeWidth={1.5} />
                    Unlock &amp; Reveal
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" strokeWidth={1.5} />
                    {revealing ? 'Decrypting...' : 'Reveal'}
                  </>
                )}
              </Button>
            </div>
          </div>

          {revealError && <p className="text-xs text-danger">{revealError}</p>}
        </div>

        {/* Runtime API Endpoint Card */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
              <Terminal className="h-3 w-3" strokeWidth={1.5} />
              Runtime API Endpoint
            </span>
            {activeSecret.projects.length > 1 && (
              <select
                aria-label="Select project endpoint"
                value={endpointProjectId}
                onChange={(e) => setSelectedEndpointProjectId(e.target.value)}
                className="rounded border border-hairline-strong bg-raised px-1.5 py-0.5 font-mono text-[10px] text-fg"
              >
                {activeSecret.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {endpointUrl ? (
            <div className="space-y-2 rounded-md border border-hairline-strong bg-sunken p-2.5">
              <div className="flex items-center justify-between gap-2">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-brand">
                  GET {endpointPath}
                </code>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={async () => {
                      await navigator.clipboard.writeText(endpointUrl);
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 1800);
                    }}
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="h-3 w-3 text-success" strokeWidth={1.75} />
                        URL
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" strokeWidth={1.5} />
                        URL
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={async () => {
                      await navigator.clipboard.writeText(curlCommand);
                      setCopiedCurl(true);
                      setTimeout(() => setCopiedCurl(false), 1800);
                    }}
                  >
                    {copiedCurl ? (
                      <>
                        <Check className="h-3 w-3 text-success" strokeWidth={1.75} />
                        curl
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" strokeWidth={1.5} />
                        curl
                      </>
                    )}
                  </Button>
                </div>
              </div>
              <p className="font-mono text-[10px] text-fg-subtle">
                Returns <code>{`{"name":"${activeSecret.name}","value":"..."}`}</code> with a
                Project Bearer token.
              </p>
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-hairline-strong bg-raised/50 p-2.5 text-xs text-fg-muted">
              Link this secret to a Project below to expose it via the Runtime API.
            </div>
          )}
        </div>

        {/* Linked Projects */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            <FolderKanban className="h-3 w-3" strokeWidth={1.5} />
            Linked Projects
          </div>
          {allProjects.length === 0 ? (
            <p className="text-xs text-fg-subtle">Create a project in the sidebar to link secrets.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {allProjects.map((project) => {
                const isLinked = linkedProjectIds.has(project.id);
                const c = getProjectColorStyle(project.color);
                return (
                  <button
                    key={project.id}
                    type="button"
                    disabled={updatingProjects}
                    onClick={() => handleToggleProject(project.id)}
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
          {projectError && <p className="text-xs text-danger">{projectError}</p>}
        </div>

        {/* Linked Service Account */}
        <div className="space-y-1.5">
          <span className="block font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            Linked Service Account
          </span>
          {activeSecret.account ? (
            <button
              type="button"
              onClick={() => onSelectAccount?.(activeSecret.account!.id)}
              className="flex w-full items-center justify-between gap-2 rounded-md border border-hairline-strong bg-raised px-2.5 py-2 text-left text-xs transition-colors hover:border-edge"
            >
              <span className="flex min-w-0 items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-brand" strokeWidth={1.5} />
                <span className="truncate font-medium text-fg-bright">
                  {activeSecret.account.name}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[11px] text-fg-muted">
                {activeSecret.account.email}
              </span>
            </button>
          ) : (
            <p className="text-xs text-fg-subtle">Not linked to a service account</p>
          )}
        </div>

        {/* Description */}
        {activeSecret.description && (
          <div className="space-y-1.5">
            <span className="block font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
              Description &amp; Notes
            </span>
            <div className="whitespace-pre-wrap rounded-md border border-hairline bg-raised p-2.5 text-xs leading-relaxed text-fg-secondary">
              {activeSecret.description}
            </div>
          </div>
        )}

        {/* Tags */}
        {activeSecret.tags.length > 0 && (
          <div className="space-y-1.5">
            <span className="block font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
              Tags
            </span>
            <div className="flex flex-wrap gap-1.5">
              {activeSecret.tags.map((tag) => (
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

        {/* Version History */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-fg-subtle">
            <History className="h-3 w-3" strokeWidth={1.5} />
            Version History ({activeSecret.versions.length})
          </div>

          <div className="divide-y divide-hairline rounded-md border border-hairline-strong bg-raised">
            {activeSecret.versions.map((ver) => {
              const isCurrent = ver.version === activeSecret.currentVersion;
              return (
                <div
                  key={ver.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-fg-bright">v{ver.version}</span>
                    {isCurrent && (
                      <span className="rounded border border-brand/30 bg-brand-tint/15 px-1.5 py-0.5 font-mono text-[10px] leading-none text-brand">
                        current
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-fg-subtle">
                      {formatRelativeDate(ver.createdAt)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => handleRevealClick(ver.version)}
                    >
                      <Eye className="h-3 w-3" strokeWidth={1.5} />
                      View
                    </Button>
                    {!isCurrent && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        disabled={rollingBackVersion === ver.version}
                        onClick={() => handleRollbackClick(ver.version)}
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.5} />
                        {rollingBackVersion === ver.version ? 'Rolling back...' : 'Rollback'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
