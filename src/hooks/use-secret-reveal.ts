'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { decryptSecret } from '@/lib/crypto/vault';
import type { AccountSecretRecord } from '@/lib/storage/types';

const AUTO_HIDE_SECONDS = 30;

export function useSecretReveal(accountId: string | null, userId: string | null) {
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const hide = useCallback(() => {
    setPlaintext(null);
    setSecondsLeft(0);
    setError(null);
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  // Clear revealed secret immediately whenever selected account changes or unmounts
  useEffect(() => {
    hide();
    setCopied(false);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [accountId, hide]);

  const fetchAndDecrypt = useCallback(
    async (targetId: string, vaultKey: CryptoKey): Promise<string> => {
      if (!userId) throw new Error('User context unavailable');
      const secret = await apiFetch<AccountSecretRecord>(`/api/accounts/${targetId}/secret`, {
        method: 'POST',
      });
      return decryptSecret(vaultKey, secret, userId);
    },
    [userId],
  );

  const reveal = useCallback(
    async (vaultKey: CryptoKey) => {
      if (!accountId) return;
      setLoading(true);
      setError(null);
      try {
        const value = await fetchAndDecrypt(accountId, vaultKey);
        setPlaintext(value);
        setSecondsLeft(AUTO_HIDE_SECONDS);

        if (intervalRef.current) clearInterval(intervalRef.current);
        intervalRef.current = setInterval(() => {
          setSecondsLeft((prev) => {
            if (prev <= 1) {
              if (intervalRef.current) {
                clearInterval(intervalRef.current);
                intervalRef.current = null;
              }
              setPlaintext(null);
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to decrypt password with the current vault key.',
        );
      } finally {
        setLoading(false);
      }
    },
    [accountId, fetchAndDecrypt],
  );

  const copyPassword = useCallback(
    async (vaultKey: CryptoKey) => {
      if (!accountId) return;
      setLoading(true);
      setError(null);
      try {
        const value = plaintext ?? (await fetchAndDecrypt(accountId, vaultKey));
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to copy password');
      } finally {
        setLoading(false);
      }
    },
    [accountId, plaintext, fetchAndDecrypt],
  );

  return {
    plaintext,
    secondsLeft,
    loading,
    copied,
    error,
    reveal,
    hide,
    copyPassword,
  };
}
