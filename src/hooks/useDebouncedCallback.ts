import { useCallback, useEffect, useRef } from 'react';

/**
 * Debounces a callback and automatically flushes any pending call on unmount
 * so no user edits are ever lost when navigating away.
 */
export function useDebouncedCallback<T extends unknown[]>(
  callback: (...args: T) => void | Promise<void>,
  delayMs = 250,
): {
  run: (...args: T) => void;
  flush: () => void;
  cancel: () => void;
} {
  const cbRef = useRef(callback);
  cbRef.current = callback;

  const timerRef = useRef<number | null>(null);
  const pendingArgsRef = useRef<T | null>(null);

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (pendingArgsRef.current !== null) {
      const args = pendingArgsRef.current;
      pendingArgsRef.current = null;
      void cbRef.current(...args);
    }
  }, []);

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingArgsRef.current = null;
  }, []);

  const run = useCallback(
    (...args: T) => {
      pendingArgsRef.current = args;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (pendingArgsRef.current !== null) {
          const toRun = pendingArgsRef.current;
          pendingArgsRef.current = null;
          void cbRef.current(...toRun);
        }
      }, delayMs);
    },
    [delayMs],
  );

  useEffect(() => {
    return () => {
      flush();
    };
  }, [flush]);

  return { run, flush, cancel };
}
