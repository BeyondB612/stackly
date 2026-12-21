'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import {
  Github,
  KeyRound,
  Layers,
  LifeBuoy,
  Lock,
  LogOut,
  Menu,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/theme-toggle';
import { useVault } from '@/components/vault/vault-context';
import { VaultUnlockOverlay } from '@/components/vault/VaultUnlockOverlay';
import { ChangePassphraseDialog } from '@/components/vault/ChangePassphraseDialog';
import { RecoveryKitDialog } from '@/components/vault/RecoveryKitDialog';
import { ProjectSidebar, type SidebarView } from '@/components/sidebar/ProjectSidebar';
import { ProjectDialog } from '@/components/sidebar/ProjectDialog';
import { LinkAccountsDialog } from '@/components/projects/LinkAccountsDialog';
import { AccountToolbar } from '@/components/accounts/AccountToolbar';
import { AccountList } from '@/components/accounts/AccountList';
import { AccountInspector } from '@/components/accounts/AccountInspector';
import { AccountDialog } from '@/components/accounts/AccountDialog';
import { KeyVaultToolbar } from '@/components/keyvault/KeyVaultToolbar';
import { SecretList } from '@/components/keyvault/SecretList';
import { SecretInspector } from '@/components/keyvault/SecretInspector';
import { SecretDialog } from '@/components/keyvault/SecretDialog';
import { ProjectTokensPanel } from '@/components/keyvault/ProjectTokensPanel';
import { ImportDialog, type ImportMode } from '@/components/import/ImportDialog';
import { useProjects } from '@/hooks/use-projects';
import { useAccounts, type CreateAccountPayload, type UpdateAccountPayload } from '@/hooks/use-accounts';
import { useKeyVault, type SaveKeyVaultSecretInput } from '@/hooks/use-keyvault';
import { useIsMobile } from '@/hooks/use-viewport';
import { apiFetch } from '@/lib/api/client';
import { generateProjectKeyBundle } from '@/lib/crypto/keyvault-client';
import { decryptSecret, encryptSecret, type VaultParams } from '@/lib/crypto/vault';
import {
  downloadTextFile,
  formatAccountsJson,
  formatSecretsEnv,
  type ExportedAccount,
  type ExportedSecret,
} from '@/lib/export-formatter';
import type { ParsedAccountImport, ParsedSecretImport } from '@/lib/import-parser';
import type {
  AccountSecretRecord,
  KeyVaultSecretDetail,
  KeyVaultSecretRecord,
  KeyVaultTokenRecord,
  ProjectRecord,
  PublicUser,
  ResourceAccountRecord,
} from '@/lib/storage/types';
import {
  cn,
  getProjectColorStyle,
  type EnvironmentId,
  type ProjectColorId,
} from '@/lib/utils';

type ProjectTab = 'accounts' | 'keyvault' | 'tokens';

export function Workbench() {
  const router = useRouter();
  const isMobile = useIsMobile();
  const { user, vaultKey, isUnlocked, setSessionData, lockVault, clearAll } = useVault();

  const {
    projects,
    refreshProjects,
    createProject,
    setProjectKey,
    updateProject,
    deleteProject,
    syncProjectAccounts,
  } = useProjects();

  const {
    accounts,
    loading: accountsLoading,
    fetchAccounts,
    createAccount,
    updateAccount,
    deleteAccount,
  } = useAccounts();

  const {
    secrets,
    loading: secretsLoading,
    fetchSecrets,
    fetchSecretDetail,
    revealSecretVersion,
    createSecret,
    updateSecret,
    rollbackSecret,
    deleteSecret,
    fetchProjectTokens,
    mintProjectToken,
    revokeProjectToken,
  } = useKeyVault();

  const [allAccountsSnapshot, setAllAccountsSnapshot] = useState<ResourceAccountRecord[]>([]);
  const [allSecretsSnapshot, setAllSecretsSnapshot] = useState<KeyVaultSecretRecord[]>([]);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<SidebarView>({ kind: 'all' });
  const [projectTab, setProjectTab] = useState<ProjectTab>('accounts');
  const [search, setSearch] = useState('');
  const [envFilter, setEnvFilter] = useState<EnvironmentId | ''>('');
  const [tagFilter, setTagFilter] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [selectedSecretId, setSelectedSecretId] = useState<string | null>(null);
  const [selectedSecretDetail, setSelectedSecretDetail] = useState<KeyVaultSecretDetail | null>(
    null,
  );
  const [projectTokens, setProjectTokens] = useState<KeyVaultTokenRecord[]>([]);
  const [tokensLoading, setTokensLoading] = useState(false);

  // Dialog & drawer states
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(null);
  const [linkDialogProject, setLinkDialogProject] = useState<ProjectRecord | null>(null);

  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<ResourceAccountRecord | null>(null);

  const [secretDialogOpen, setSecretDialogOpen] = useState(false);
  const [editingSecret, setEditingSecret] = useState<KeyVaultSecretRecord | null>(null);

  const [importMode, setImportMode] = useState<ImportMode | null>(null);
  const [exporting, setExporting] = useState(false);

  const [unlockOpen, setUnlockOpen] = useState(false);
  const pendingUnlockActionRef = useRef<((vaultKey: CryptoKey) => void) | null>(null);
  const [changePassphraseOpen, setChangePassphraseOpen] = useState(false);
  const [recoveryKitOpen, setRecoveryKitOpen] = useState(false);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Bootstrap session + projects + accounts
  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        const me = await apiFetch<{ user: PublicUser; vault: VaultParams }>('/api/auth/me');
        if (!active) return;
        setSessionData(me.user, me.vault);
        await refreshProjects();
        const [allAcc, allSec] = await Promise.all([
          apiFetch<{ accounts: ResourceAccountRecord[] }>('/api/accounts'),
          apiFetch<{ secrets: KeyVaultSecretRecord[] }>('/api/keyvault/secrets'),
        ]);
        if (active) {
          setAllAccountsSnapshot(allAcc.accounts);
          setAllSecretsSnapshot(allSec.secrets);
        }
      } catch {
        if (active) {
          clearAll();
          router.replace('/login');
        }
      } finally {
        if (active) setBooting(false);
      }
    }
    void boot();
    return () => {
      active = false;
    };
  }, [clearAll, refreshProjects, router, setSessionData]);

  const isKeyVaultMode =
    view.kind === 'kv-all' ||
    view.kind === 'kv-unassigned' ||
    (view.kind === 'project' && projectTab === 'keyvault');
  const isTokensMode = view.kind === 'project' && projectTab === 'tokens';

  // Refetch filtered accounts/secrets/tokens whenever view/tab/filters change
  const refreshCurrentView = useCallback(async () => {
    const projectId = view.kind === 'project' ? view.projectId : undefined;

    if (isTokensMode && projectId) {
      setTokensLoading(true);
      try {
        const list = await fetchProjectTokens(projectId);
        setProjectTokens(list);
      } finally {
        setTokensLoading(false);
      }
    } else if (isKeyVaultMode) {
      await fetchSecrets({
        projectId,
        unassigned: view.kind === 'kv-unassigned' ? true : undefined,
        q: search,
        env: envFilter,
        tag: tagFilter,
      });
    } else {
      await fetchAccounts({
        projectId,
        unassigned: view.kind === 'unassigned' ? true : undefined,
        q: search,
        env: envFilter,
        tag: tagFilter,
      });
    }

    // Also refresh unfiltered snapshots for sidebar counts & cross-links
    const [allAcc, allSec] = await Promise.all([
      apiFetch<{ accounts: ResourceAccountRecord[] }>('/api/accounts'),
      apiFetch<{ secrets: KeyVaultSecretRecord[] }>('/api/keyvault/secrets'),
    ]);
    setAllAccountsSnapshot(allAcc.accounts);
    setAllSecretsSnapshot(allSec.secrets);
  }, [
    fetchAccounts,
    fetchSecrets,
    fetchProjectTokens,
    isKeyVaultMode,
    isTokensMode,
    view,
    search,
    envFilter,
    tagFilter,
  ]);

  useEffect(() => {
    if (!booting && user) {
      void refreshCurrentView();
    }
  }, [booting, user, refreshCurrentView]);

  // Load full detail (with versions) for selected KeyVault secret
  const refreshSelectedSecretDetail = useCallback(
    async (id: string | null) => {
      if (!id) {
        setSelectedSecretDetail(null);
        return;
      }
      try {
        const detail = await fetchSecretDetail(id);
        setSelectedSecretDetail(detail);
      } catch {
        setSelectedSecretDetail(null);
      }
    },
    [fetchSecretDetail],
  );

  useEffect(() => {
    if (!booting && user && isKeyVaultMode) {
      void refreshSelectedSecretDetail(selectedSecretId);
    }
  }, [booting, user, isKeyVaultMode, selectedSecretId, refreshSelectedSecretDetail]);

  // Keyboard shortcut: `/` or `Cmd/Ctrl+K` focuses search
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeProject = useMemo(
    () =>
      view.kind === 'project'
        ? projects.find((p) => p.id === view.projectId) ?? null
        : null,
    [projects, view],
  );

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId],
  );

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    const source = isKeyVaultMode ? allSecretsSnapshot : allAccountsSnapshot;
    for (const item of source) {
      for (const t of item.tags) set.add(t);
    }
    return Array.from(set).sort();
  }, [allAccountsSnapshot, allSecretsSnapshot, isKeyVaultMode]);

  const unassignedCount = useMemo(
    () => allAccountsSnapshot.filter((a) => a.projects.length === 0).length,
    [allAccountsSnapshot],
  );

  const unassignedSecretCount = useMemo(
    () => allSecretsSnapshot.filter((s) => s.projects.length === 0).length,
    [allSecretsSnapshot],
  );

  const selectedAccountSecrets = useMemo(
    () =>
      selectedAccount
        ? allSecretsSnapshot.filter((s) => s.accountId === selectedAccount.id)
        : [],
    [allSecretsSnapshot, selectedAccount],
  );

  function requestUnlock(afterUnlock: (vaultKey: CryptoKey) => void) {
    pendingUnlockActionRef.current = afterUnlock;
    setUnlockOpen(true);
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearAll();
    router.replace('/login');
  }

  async function handleSaveProject(input: {
    name: string;
    description: string;
    color: ProjectColorId;
  }) {
    if (editingProject) {
      await updateProject(editingProject.id, input);
    } else {
      let encryptedProjectKey: string | undefined;
      let projectKeyIv: string | undefined;
      if (vaultKey) {
        const bundle = await generateProjectKeyBundle(vaultKey);
        encryptedProjectKey = bundle.encryptedProjectKey;
        projectKeyIv = bundle.projectKeyIv;
      }
      const created = await createProject({
        ...input,
        encryptedProjectKey,
        projectKeyIv,
      });
      setView({ kind: 'project', projectId: created.id });
      setProjectTab('accounts');
    }
    await refreshCurrentView();
  }

  async function handleDeleteProject(project: ProjectRecord) {
    if (
      !window.confirm(
        `Delete project "${project.name}"? Linked dev resource accounts and KeyVault secrets will be preserved.`,
      )
    ) {
      return;
    }
    await deleteProject(project.id);
    if (view.kind === 'project' && view.projectId === project.id) {
      setView({ kind: 'all' });
    }
    await refreshCurrentView();
  }

  async function handleSyncProjectAccounts(projectId: string, accountIds: string[]) {
    await syncProjectAccounts(projectId, accountIds);
    await refreshCurrentView();
  }

  async function handleCreateAccount(payload: CreateAccountPayload) {
    const created = await createAccount(payload);
    await refreshProjects();
    await refreshCurrentView();
    setSelectedAccountId(created.id);
  }

  async function handleImportAccounts(
    items: ParsedAccountImport[],
    projectIds: string[],
    activeKey: CryptoKey,
    onProgress: (done: number, total: number) => void,
  ): Promise<{ imported: number; failed: string[] }> {
    if (!user) return { imported: 0, failed: ['User session unavailable'] };
    let imported = 0;
    const failed: string[] = [];

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      try {
        const enc = await encryptSecret(activeKey, item.password, user.id);
        await createAccount({
          name: item.name,
          email: item.email,
          passwordCiphertext: enc.passwordCiphertext,
          passwordIv: enc.passwordIv,
          cryptoVersion: enc.cryptoVersion,
          description: item.description,
          serviceUrl: item.serviceUrl,
          environment: item.environment,
          tags: item.tags,
          projectIds,
        });
        imported += 1;
      } catch (err) {
        failed.push(`${item.name}: ${err instanceof Error ? err.message : 'Failed to import'}`);
      }
      onProgress(i + 1, items.length);
    }

    if (imported > 0) {
      await refreshProjects();
      await refreshCurrentView();
    }
    return { imported, failed };
  }

  async function handleImportSecrets(
    items: ParsedSecretImport[],
    projectIds: string[],
    activeKey: CryptoKey,
    onProgress: (done: number, total: number) => void,
  ): Promise<{ imported: number; failed: string[] }> {
    if (!user) return { imported: 0, failed: ['User session unavailable'] };
    let imported = 0;
    const failed: string[] = [];
    let workingProjects = [...projects];

    const persistProjectKey = async (
      projectId: string,
      encryptedProjectKey: string,
      projectKeyIv: string,
    ) => {
      const updated = await setProjectKey(projectId, encryptedProjectKey, projectKeyIv);
      workingProjects = workingProjects.map((p) => (p.id === updated.id ? updated : p));
      return updated;
    };

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      try {
        await createSecret(
          user.id,
          {
            name: item.name,
            value: item.value,
            description: item.description,
            environment: item.environment,
            tags: item.tags,
            accountId: null,
            expiresAt: item.expiresAt,
            projectIds,
          },
          activeKey,
          workingProjects,
          persistProjectKey,
        );
        imported += 1;
      } catch (err) {
        failed.push(`${item.name}: ${err instanceof Error ? err.message : 'Failed to import'}`);
      }
      onProgress(i + 1, items.length);
    }

    if (imported > 0) {
      await refreshProjects();
      await refreshCurrentView();
    }
    return { imported, failed };
  }

  async function executeExportAccounts(activeKey: CryptoKey) {
    if (!user || accounts.length === 0) return;
    setExporting(true);
    try {
      const exported: ExportedAccount[] = [];
      for (const account of accounts) {
        let password = '';
        if (account.hasPassword) {
          const secret = await apiFetch<AccountSecretRecord>(`/api/accounts/${account.id}/secret`, {
            method: 'POST',
          });
          password = await decryptSecret(activeKey, secret, user.id);
        }
        exported.push({
          name: account.name,
          email: account.email,
          password,
          link: account.serviceUrl,
          description: account.description,
          projects: account.projects.map((p) => p.name),
          tags: account.tags,
        });
      }
      downloadTextFile(
        formatAccountsJson(exported),
        'accounts.json',
        'application/json;charset=utf-8',
      );
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to export accounts');
    } finally {
      setExporting(false);
    }
  }

  function handleExportAccounts() {
    if (exporting || accounts.length === 0) return;
    if (vaultKey) {
      void executeExportAccounts(vaultKey);
    } else {
      requestUnlock((key) => void executeExportAccounts(key));
    }
  }

  async function executeExportSecrets(activeKey: CryptoKey) {
    if (!user || secrets.length === 0) return;
    setExporting(true);
    try {
      const exported: ExportedSecret[] = [];
      for (const sec of secrets) {
        const revealed = await revealSecretVersion(user.id, sec.id, activeKey);
        exported.push({ name: sec.name, value: revealed.plaintext });
      }
      downloadTextFile(formatSecretsEnv(exported), 'secrets.env.txt', 'text/plain;charset=utf-8');
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to export secrets');
    } finally {
      setExporting(false);
    }
  }

  function handleExportSecrets() {
    if (exporting || secrets.length === 0) return;
    if (vaultKey) {
      void executeExportSecrets(vaultKey);
    } else {
      requestUnlock((key) => void executeExportSecrets(key));
    }
  }

  async function handleUpdateAccount(id: string, payload: UpdateAccountPayload) {
    await updateAccount(id, payload);
    await refreshProjects();
    await refreshCurrentView();
  }

  async function handleDeleteAccount(account: ResourceAccountRecord) {
    if (!window.confirm(`Permanently delete "${account.name}" (${account.email})?`)) {
      return;
    }
    await deleteAccount(account.id);
    if (selectedAccountId === account.id) {
      setSelectedAccountId(null);
      setMobileInspectorOpen(false);
    }
    await refreshProjects();
    await refreshCurrentView();
  }

  async function handleQuickToggleProjects(
    account: ResourceAccountRecord,
    nextProjectIds: string[],
  ) {
    await updateAccount(account.id, { projectIds: nextProjectIds });
    await refreshProjects();
    await refreshCurrentView();
  }

  async function handleSaveSecret(input: SaveKeyVaultSecretInput, activeKey: CryptoKey) {
    if (!user) return;
    if (editingSecret) {
      const updated = await updateSecret(
        user.id,
        editingSecret,
        input,
        activeKey,
        projects,
        setProjectKey,
      );
      setSelectedSecretId(updated.id);
      setSelectedSecretDetail(updated);
    } else {
      const created = await createSecret(
        user.id,
        { ...input, value: input.value ?? '' },
        activeKey,
        projects,
        setProjectKey,
      );
      setSelectedSecretId(created.id);
      setSelectedSecretDetail(created);
    }
    await refreshProjects();
    await refreshCurrentView();
  }

  async function handleDeleteSecret(secret: KeyVaultSecretRecord) {
    if (
      !window.confirm(
        `Permanently delete KeyVault secret "${secret.name}" and all ${secret.currentVersion} version(s)?`,
      )
    ) {
      return;
    }
    await deleteSecret(secret.id);
    if (selectedSecretId === secret.id) {
      setSelectedSecretId(null);
      setSelectedSecretDetail(null);
      setMobileInspectorOpen(false);
    }
    await refreshProjects();
    await refreshCurrentView();
  }

  async function handleToggleSecretProjectLinks(
    secret: KeyVaultSecretDetail,
    nextProjectIds: string[],
    activeKey: CryptoKey,
  ) {
    if (!user) return;
    const updated = await updateSecret(
      user.id,
      secret,
      {
        name: secret.name,
        description: secret.description,
        environment: secret.environment,
        tags: secret.tags,
        accountId: secret.accountId,
        expiresAt: secret.expiresAt,
        projectIds: nextProjectIds,
      },
      activeKey,
      projects,
      setProjectKey,
    );
    setSelectedSecretDetail(updated);
    await refreshProjects();
    await refreshCurrentView();
  }

  async function handleRollbackSecret(
    secret: KeyVaultSecretDetail,
    targetVersion: number,
    activeKey: CryptoKey,
  ) {
    if (!user) return;
    const updated = await rollbackSecret(user.id, secret, targetVersion, activeKey);
    setSelectedSecretDetail(updated);
    await refreshCurrentView();
  }

  async function handleMintProjectToken(
    project: ProjectRecord,
    name: string,
    expiresAt: string | null,
    activeKey: CryptoKey,
  ) {
    const res = await mintProjectToken(project, name, expiresAt, activeKey, setProjectKey);
    const list = await fetchProjectTokens(project.id);
    setProjectTokens(list);
    return res;
  }

  async function handleRevokeProjectToken(projectId: string, tokenId: string) {
    await revokeProjectToken(projectId, tokenId);
    const list = await fetchProjectTokens(projectId);
    setProjectTokens(list);
  }

  if (booting) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas text-xs text-fg-muted">
        Loading Stackly workbench...
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-canvas text-fg">
      {/* Top global workbench bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-hairline bg-surface px-3">
        <div className="flex items-center gap-2">
          {isMobile && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open projects menu"
            >
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            </Button>
          )}
          <div className="flex h-6 w-6 items-center justify-center rounded bg-brand-solid text-white">
            <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
          </div>
          <span className="text-xs font-semibold tracking-tight text-fg-bright">Stackly</span>
          <span className="hidden rounded border border-hairline-strong bg-raised px-1.5 py-0.5 font-mono text-[10px] text-fg-muted sm:inline">
            workbench
          </span>
          <a
            href="https://github.com/BeyondB612/stackly"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Stackly on GitHub (opens in a new tab)"
            title="Stackly on GitHub"
            className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-raised hover:text-fg-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            <Github className="h-4 w-4" strokeWidth={1.5} />
          </a>
          <a
            href="https://x.com/danni8c"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="X account (opens in a new tab)"
            title="X account"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md font-semibold text-fg-muted transition-colors hover:bg-raised hover:text-fg-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            X
          </a>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Vault lock / unlock status */}
          {isUnlocked ? (
            <button
              type="button"
              onClick={lockVault}
              title="Vault is unlocked in memory. Click to lock now."
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-success-tint/30 bg-success-tint/10 px-2 font-mono text-[11px] text-success transition-colors hover:bg-success-tint/20"
            >
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Unlocked</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setUnlockOpen(true)}
              title="Vault key is locked. Click to unlock with master passphrase."
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-warning-tint/35 bg-warning-tint/12 px-2 font-mono text-[11px] text-warning transition-colors hover:bg-warning-tint/20"
            >
              <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Unlock Vault</span>
            </button>
          )}

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setRecoveryKitOpen(true)}
            title="Emergency Kit & Recovery Code"
            aria-label="Emergency Kit & Recovery Code"
          >
            <LifeBuoy className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setChangePassphraseOpen(true)}
            title="Change master passphrase"
            aria-label="Change master passphrase"
          >
            <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>

          <ThemeToggle />

          {user && (
            <span className="hidden max-w-[140px] truncate px-1.5 font-mono text-[11px] text-fg-muted md:inline">
              {user.email}
            </span>
          )}

          <Button
            variant="ghost"
            size="icon"
            onClick={() => void handleLogout()}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>
        </div>
      </header>

      {/* Main content area */}
      {(() => {
        const projectTabBar =
          view.kind === 'project' && activeProject ? (
            <div className="flex items-center justify-between gap-2 border-b border-hairline bg-surface px-4 py-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'accounts', label: 'Accounts', count: activeProject.accountCount },
                    { id: 'keyvault', label: 'KeyVault', count: activeProject.secretCount },
                    { id: 'tokens', label: 'API Tokens', count: null },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setProjectTab(tab.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-colors',
                      projectTab === tab.id
                        ? 'bg-brand-tint/15 font-medium text-brand'
                        : 'text-fg-secondary hover:bg-fill hover:text-fg',
                    )}
                  >
                    <span>{tab.label}</span>
                    {tab.count !== null && (
                      <span className="font-mono text-[10px] text-fg-muted">{tab.count}</span>
                    )}
                  </button>
                ))}
              </div>
              {projectTab !== 'accounts' && (
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      getProjectColorStyle(activeProject.color).dot,
                    )}
                  />
                  <span className="truncate text-xs font-medium text-fg-bright">
                    {activeProject.name}
                  </span>
                </div>
              )}
            </div>
          ) : null;

        const mainPaneContent = (
          <div className="flex h-full flex-col bg-canvas">
            {projectTabBar}
            {isTokensMode && activeProject ? (
              <ProjectTokensPanel
                project={activeProject}
                tokens={projectTokens}
                loading={tokensLoading}
                onMintToken={handleMintProjectToken}
                onRevokeToken={handleRevokeProjectToken}
                onRequestUnlock={requestUnlock}
              />
            ) : isKeyVaultMode ? (
              <>
                <KeyVaultToolbar
                  view={view}
                  activeProject={activeProject}
                  searchInputRef={searchInputRef}
                  search={search}
                  envFilter={envFilter}
                  tagFilter={tagFilter}
                  availableTags={availableTags}
                  secretCount={secrets.length}
                  onSearchChange={setSearch}
                  onEnvChange={setEnvFilter}
                  onTagChange={setTagFilter}
                  onNewSecret={() => {
                    setEditingSecret(null);
                    setSecretDialogOpen(true);
                  }}
                  onImportSecrets={() => setImportMode('secrets')}
                  onExportSecrets={handleExportSecrets}
                  exporting={exporting}
                  hideHeader={view.kind === 'project'}
                />
                <SecretList
                  secrets={secrets}
                  selectedId={selectedSecretId}
                  loading={secretsLoading}
                  onSelect={(sec) => {
                    setSelectedSecretId(sec.id);
                    if (isMobile) setMobileInspectorOpen(true);
                  }}
                  onCreateNew={() => {
                    setEditingSecret(null);
                    setSecretDialogOpen(true);
                  }}
                  onRevealValue={(secretId, key) =>
                    revealSecretVersion(user?.id ?? '', secretId, key)
                  }
                  onRequestUnlock={requestUnlock}
                />
              </>
            ) : (
              <>
                <AccountToolbar
                  view={view}
                  activeProject={activeProject}
                  searchInputRef={searchInputRef}
                  search={search}
                  envFilter={envFilter}
                  tagFilter={tagFilter}
                  availableTags={availableTags}
                  accountCount={accounts.length}
                  onSearchChange={setSearch}
                  onEnvChange={setEnvFilter}
                  onTagChange={setTagFilter}
                  onNewAccount={() => {
                    setEditingAccount(null);
                    setAccountDialogOpen(true);
                  }}
                  onImportAccounts={() => setImportMode('accounts')}
                  onExportAccounts={handleExportAccounts}
                  exporting={exporting}
                  onEditProject={(p) => {
                    setEditingProject(p);
                    setProjectDialogOpen(true);
                  }}
                  onDeleteProject={(p) => void handleDeleteProject(p)}
                  onLinkAccounts={(p) => setLinkDialogProject(p)}
                />
                <AccountList
                  accounts={accounts}
                  selectedId={selectedAccountId}
                  loading={accountsLoading}
                  onSelect={(acc) => {
                    setSelectedAccountId(acc.id);
                    if (isMobile) setMobileInspectorOpen(true);
                  }}
                  onCreateNew={() => {
                    setEditingAccount(null);
                    setAccountDialogOpen(true);
                  }}
                  onRequestUnlock={requestUnlock}
                />
              </>
            )}
          </div>
        );

        const inspectorPaneContent = isKeyVaultMode ? (
          <SecretInspector
            secret={selectedSecretDetail}
            allProjects={projects}
            onEdit={(sec) => {
              setEditingSecret(sec);
              setSecretDialogOpen(true);
            }}
            onDelete={(sec) => void handleDeleteSecret(sec)}
            onRevealVersion={(secretId, key, ver) =>
              revealSecretVersion(user?.id ?? '', secretId, key, ver)
            }
            onRollback={handleRollbackSecret}
            onToggleProjectLink={handleToggleSecretProjectLinks}
            onSelectAccount={(accId) => {
              setView({ kind: 'all' });
              setSelectedAccountId(accId);
            }}
            onRequestUnlock={requestUnlock}
            onCloseMobile={isMobile ? () => setMobileInspectorOpen(false) : undefined}
          />
        ) : isTokensMode && activeProject ? (
          <div className="flex h-full flex-col justify-center bg-surface p-6 text-center">
            <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-lg border border-hairline bg-raised text-fg-subtle">
              <KeyRound className="h-4 w-4" strokeWidth={1.5} />
            </div>
            <p className="text-xs font-medium text-fg-secondary">Zero-Knowledge Runtime API</p>
            <p className="mx-auto mt-1 max-w-[240px] text-xs text-fg-muted">
              Call <code className="font-mono">GET /{activeProject.id}/secrets/&lt;NAME&gt;</code>{' '}
              or <code className="font-mono">GET /{activeProject.id}/secrets</code> with a Bearer
              token from this panel.
            </p>
          </div>
        ) : (
          <AccountInspector
            account={selectedAccount}
            allProjects={projects}
            linkedSecrets={selectedAccountSecrets}
            onSelectSecret={(sec) => {
              setView({ kind: 'kv-all' });
              setSelectedSecretId(sec.id);
            }}
            onEdit={(acc) => {
              setEditingAccount(acc);
              setAccountDialogOpen(true);
            }}
            onDelete={(acc) => void handleDeleteAccount(acc)}
            onUpdateProjectLinks={handleQuickToggleProjects}
            onRequestUnlock={requestUnlock}
            onCloseMobile={isMobile ? () => setMobileInspectorOpen(false) : undefined}
          />
        );

        const sidebarProps = {
          view,
          projects,
          totalAccountCount: allAccountsSnapshot.length,
          unassignedCount,
          totalSecretCount: allSecretsSnapshot.length,
          unassignedSecretCount,
        };

        return isMobile ? (
          <div className="relative flex flex-1 flex-col overflow-hidden">
            {mainPaneContent}

            {/* Mobile sidebar drawer */}
            {mobileNavOpen && (
              <div className="fixed inset-0 z-40 flex">
                <div className="w-64 border-r border-hairline-strong bg-surface shadow-2xl">
                  <div className="flex h-11 items-center justify-between border-b border-hairline px-3">
                    <span className="text-xs font-semibold text-fg-bright">Navigation</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setMobileNavOpen(false)}
                      aria-label="Close navigation"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                  <ProjectSidebar
                    {...sidebarProps}
                    onSelectView={(next) => {
                      setView(next);
                      setMobileNavOpen(false);
                    }}
                    onCreateProject={() => {
                      setMobileNavOpen(false);
                      setEditingProject(null);
                      setProjectDialogOpen(true);
                    }}
                  />
                </div>
                <div className="flex-1 bg-black/50" onClick={() => setMobileNavOpen(false)} />
              </div>
            )}

            {/* Mobile inspector sheet */}
            {mobileInspectorOpen && (selectedAccount || selectedSecretDetail) && (
              <div className="fixed inset-0 z-40 bg-surface">{inspectorPaneContent}</div>
            )}
          </div>
        ) : (
          <PanelGroup
            direction="horizontal"
            autoSaveId="stackly-workbench-layout"
            className="flex-1"
          >
            <Panel id="stackly-sidebar" defaultSize={20} minSize={14} maxSize={32}>
              <ProjectSidebar
                {...sidebarProps}
                onSelectView={setView}
                onCreateProject={() => {
                  setEditingProject(null);
                  setProjectDialogOpen(true);
                }}
              />
            </Panel>

            <PanelResizeHandle className="w-px bg-hairline transition-colors hover:bg-brand-solid" />

            <Panel id="stackly-main" defaultSize={46} minSize={30}>
              {mainPaneContent}
            </Panel>

            <PanelResizeHandle className="w-px bg-hairline transition-colors hover:bg-brand-solid" />

            <Panel id="stackly-inspector" defaultSize={34} minSize={24} maxSize={48}>
              {inspectorPaneContent}
            </Panel>
          </PanelGroup>
        );
      })()}

      {/* Modals */}
      <ProjectDialog
        open={projectDialogOpen}
        onOpenChange={setProjectDialogOpen}
        project={editingProject}
        onSave={handleSaveProject}
      />

      <LinkAccountsDialog
        open={linkDialogProject !== null}
        onOpenChange={(open) => {
          if (!open) setLinkDialogProject(null);
        }}
        project={linkDialogProject}
        allAccounts={allAccountsSnapshot}
        onSave={handleSyncProjectAccounts}
      />

      <AccountDialog
        open={accountDialogOpen}
        onOpenChange={setAccountDialogOpen}
        account={editingAccount}
        defaultProjectId={view.kind === 'project' ? view.projectId : undefined}
        projects={projects}
        onCreate={handleCreateAccount}
        onUpdate={handleUpdateAccount}
        onRequestUnlock={requestUnlock}
      />

      <SecretDialog
        open={secretDialogOpen}
        editing={editingSecret}
        defaultProjectIds={view.kind === 'project' ? [view.projectId] : []}
        allProjects={projects}
        allAccounts={allAccountsSnapshot}
        onClose={() => setSecretDialogOpen(false)}
        onRequestUnlock={requestUnlock}
        onSave={handleSaveSecret}
      />

      <ImportDialog
        open={importMode !== null}
        onOpenChange={(open) => {
          if (!open) setImportMode(null);
        }}
        mode={importMode ?? 'accounts'}
        projects={projects}
        defaultProjectId={view.kind === 'project' ? view.projectId : undefined}
        onImportAccounts={handleImportAccounts}
        onImportSecrets={handleImportSecrets}
        onRequestUnlock={requestUnlock}
      />

      <VaultUnlockOverlay
        open={unlockOpen}
        onOpenChange={(open) => {
          setUnlockOpen(open);
          if (!open) pendingUnlockActionRef.current = null;
        }}
        onUnlocked={(key) => {
          const cb = pendingUnlockActionRef.current;
          pendingUnlockActionRef.current = null;
          cb?.(key);
        }}
      />

      <ChangePassphraseDialog
        open={changePassphraseOpen}
        onOpenChange={setChangePassphraseOpen}
      />

      <RecoveryKitDialog
        open={recoveryKitOpen}
        onOpenChange={setRecoveryKitOpen}
      />
    </div>
  );
}
