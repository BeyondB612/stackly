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
import { useProjects } from '@/hooks/use-projects';
import { useAccounts, type CreateAccountPayload, type UpdateAccountPayload } from '@/hooks/use-accounts';
import { useIsMobile } from '@/hooks/use-viewport';
import { apiFetch } from '@/lib/api/client';
import type { VaultParams } from '@/lib/crypto/vault';
import type { ProjectRecord, PublicUser, ResourceAccountRecord } from '@/lib/storage/types';
import type { EnvironmentId, ProjectColorId } from '@/lib/utils';

export function Workbench() {
  const router = useRouter();
  const isMobile = useIsMobile();
  const { user, isUnlocked, setSessionData, lockVault, clearAll } = useVault();

  const {
    projects,
    refreshProjects,
    createProject,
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

  const [allAccountsSnapshot, setAllAccountsSnapshot] = useState<ResourceAccountRecord[]>([]);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<SidebarView>({ kind: 'all' });
  const [search, setSearch] = useState('');
  const [envFilter, setEnvFilter] = useState<EnvironmentId | ''>('');
  const [tagFilter, setTagFilter] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  // Dialog & drawer states
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(null);
  const [linkDialogProject, setLinkDialogProject] = useState<ProjectRecord | null>(null);

  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<ResourceAccountRecord | null>(null);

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
        const all = await apiFetch<{ accounts: ResourceAccountRecord[] }>('/api/accounts');
        if (active) setAllAccountsSnapshot(all.accounts);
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

  // Refetch filtered accounts whenever view/filters change
  const refreshCurrentView = useCallback(async () => {
    const list = await fetchAccounts({
      projectId: view.kind === 'project' ? view.projectId : undefined,
      unassigned: view.kind === 'unassigned' ? true : undefined,
      q: search,
      env: envFilter,
      tag: tagFilter,
    });

    // Also refresh unfiltered snapshot for sidebar counts & link modal
    const allRes = await apiFetch<{ accounts: ResourceAccountRecord[] }>('/api/accounts');
    setAllAccountsSnapshot(allRes.accounts);
    return list;
  }, [fetchAccounts, view, search, envFilter, tagFilter]);

  useEffect(() => {
    if (!booting && user) {
      void refreshCurrentView();
    }
  }, [booting, user, refreshCurrentView]);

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
    for (const acc of allAccountsSnapshot) {
      for (const t of acc.tags) set.add(t);
    }
    return Array.from(set).sort();
  }, [allAccountsSnapshot]);

  const unassignedCount = useMemo(
    () => allAccountsSnapshot.filter((a) => a.projects.length === 0).length,
    [allAccountsSnapshot],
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
      const created = await createProject(input);
      setView({ kind: 'project', projectId: created.id });
    }
    await refreshCurrentView();
  }

  async function handleDeleteProject(project: ProjectRecord) {
    if (
      !window.confirm(
        `Delete project "${project.name}"? Linked dev resource accounts will be preserved.`,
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
      {isMobile ? (
        <div className="relative flex flex-1 flex-col overflow-hidden">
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
              setMobileInspectorOpen(true);
            }}
            onCreateNew={() => {
              setEditingAccount(null);
              setAccountDialogOpen(true);
            }}
          />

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
                  view={view}
                  projects={projects}
                  totalAccountCount={allAccountsSnapshot.length}
                  unassignedCount={unassignedCount}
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
          {mobileInspectorOpen && selectedAccount && (
            <div className="fixed inset-0 z-40 bg-surface">
              <AccountInspector
                account={selectedAccount}
                allProjects={projects}
                onEdit={(acc) => {
                  setEditingAccount(acc);
                  setAccountDialogOpen(true);
                }}
                onDelete={(acc) => void handleDeleteAccount(acc)}
                onUpdateProjectLinks={handleQuickToggleProjects}
                onRequestUnlock={requestUnlock}
                onCloseMobile={() => setMobileInspectorOpen(false)}
              />
            </div>
          )}
        </div>
      ) : (
        <PanelGroup direction="horizontal" autoSaveId="stackly-workbench-layout" className="flex-1">
          <Panel id="stackly-sidebar" defaultSize={20} minSize={14} maxSize={32}>
            <ProjectSidebar
              view={view}
              projects={projects}
              totalAccountCount={allAccountsSnapshot.length}
              unassignedCount={unassignedCount}
              onSelectView={setView}
              onCreateProject={() => {
                setEditingProject(null);
                setProjectDialogOpen(true);
              }}
            />
          </Panel>

          <PanelResizeHandle className="w-px bg-hairline transition-colors hover:bg-brand-solid" />

          <Panel id="stackly-main" defaultSize={46} minSize={30}>
            <div className="flex h-full flex-col bg-canvas">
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
                onSelect={(acc) => setSelectedAccountId(acc.id)}
                onCreateNew={() => {
                  setEditingAccount(null);
                  setAccountDialogOpen(true);
                }}
              />
            </div>
          </Panel>

          <PanelResizeHandle className="w-px bg-hairline transition-colors hover:bg-brand-solid" />

          <Panel id="stackly-inspector" defaultSize={34} minSize={24} maxSize={48}>
            <AccountInspector
              account={selectedAccount}
              allProjects={projects}
              onEdit={(acc) => {
                setEditingAccount(acc);
                setAccountDialogOpen(true);
              }}
              onDelete={(acc) => void handleDeleteAccount(acc)}
              onUpdateProjectLinks={handleQuickToggleProjects}
              onRequestUnlock={requestUnlock}
            />
          </Panel>
        </PanelGroup>
      )}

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
