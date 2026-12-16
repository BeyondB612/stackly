'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { unlockVault, type VaultParams } from '@/lib/crypto/vault';
import type { PublicUser } from '@/lib/storage/types';

const IDLE_LOCK_MS = 15 * 60 * 1000; // 15 minutes

interface VaultContextValue {
  user: PublicUser | null;
  vaultParams: VaultParams | null;
  vaultKey: CryptoKey | null;
  isUnlocked: boolean;
  setSessionData: (user: PublicUser, vaultParams: VaultParams, key?: CryptoKey | null) => void;
  unlockWithPassphrase: (passphrase: string) => Promise<CryptoKey>;
  lockVault: () => void;
  clearAll: () => void;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export function VaultProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [vaultParams, setVaultParams] = useState<VaultParams | null>(null);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lockVault = useCallback(() => {
    setVaultKey(null);
  }, []);

  const clearAll = useCallback(() => {
    setVaultKey(null);
    setUser(null);
    setVaultParams(null);
  }, []);

  const setSessionData = useCallback(
    (nextUser: PublicUser, nextVaultParams: VaultParams, key?: CryptoKey | null) => {
      setUser(nextUser);
      setVaultParams(nextVaultParams);
      if (key !== undefined) {
        setVaultKey(key);
      }
    },
    [],
  );

  const unlockWithPassphrase = useCallback(
    async (passphrase: string): Promise<CryptoKey> => {
      if (!vaultParams) {
        throw new Error('Vault metadata is not loaded yet.');
      }
      const { vaultKey: unwrapped } = await unlockVault(passphrase, vaultParams);
      setVaultKey(unwrapped);
      return unwrapped;
    },
    [vaultParams],
  );

  // Reset idle auto-lock timer on user interaction while unlocked
  useEffect(() => {
    if (!vaultKey) {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      return;
    }

    const resetTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        setVaultKey(null);
      }, IDLE_LOCK_MS);
    };

    resetTimer();
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'scroll'];
    for (const ev of events) {
      window.addEventListener(ev, resetTimer, { passive: true });
    }
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      for (const ev of events) {
        window.removeEventListener(ev, resetTimer);
      }
    };
  }, [vaultKey]);

  const value = useMemo<VaultContextValue>(
    () => ({
      user,
      vaultParams,
      vaultKey,
      isUnlocked: vaultKey !== null,
      setSessionData,
      unlockWithPassphrase,
      lockVault,
      clearAll,
    }),
    [user, vaultParams, vaultKey, setSessionData, unlockWithPassphrase, lockVault, clearAll],
  );

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

export function useVault(): VaultContextValue {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error('useVault must be used within VaultProvider');
  return ctx;
}
