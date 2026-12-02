import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export type UpdateCheckOutcome = 'applied' | 'up-to-date' | 'offline';
export type HardRefreshOutcome = 'reloading' | 'offline';

export interface PwaUpdateController {
  updateAvailable: boolean;
  checkingUpdate: boolean;
  checkAndApplyUpdate: () => Promise<UpdateCheckOutcome>;
  applyPendingUpdate: () => Promise<void>;
  forceHardRefresh: () => Promise<HardRefreshOutcome>;
}

const PASSIVE_CHECK_THROTTLE_MS = 30_000;
const INSTALL_WAIT_TIMEOUT_MS = 8_000;
const RELOAD_FALLBACK_TIMEOUT_MS = 1_500;

function waitForWorkerInstalled(
  worker: ServiceWorker,
  timeoutMs = INSTALL_WAIT_TIMEOUT_MS,
): Promise<'installed' | 'activated' | 'redundant' | 'timeout'> {
  if (worker.state === 'installed') return Promise.resolve('installed');
  if (worker.state === 'activated') return Promise.resolve('activated');
  if (worker.state === 'redundant') return Promise.resolve('redundant');

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: 'installed' | 'activated' | 'redundant' | 'timeout') => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.removeEventListener('statechange', onStateChange);
      resolve(res);
    };

    const onStateChange = () => {
      if (worker.state === 'installed') finish('installed');
      else if (worker.state === 'activated') finish('activated');
      else if (worker.state === 'redundant') finish('redundant');
    };

    const timer = window.setTimeout(() => finish('timeout'), timeoutMs);
    worker.addEventListener('statechange', onStateChange);
  });
}

async function revalidateSwScript(swUrl: string | null): Promise<void> {
  if (!swUrl || typeof fetch !== 'function') return;
  try {
    await fetch(swUrl, {
      cache: 'no-store',
      headers: {
        'cache-control': 'no-cache',
      },
    });
  } catch {
    // Ignore transient network/CORS failures; registration.update() will still run
  }
}

export function usePwaUpdate(): PwaUpdateController {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const swUrlRef = useRef<string | null>(null);
  const lastPassiveCheckRef = useRef<number>(0);

  // Strip cache-busting query param left by forceHardRefresh so the URL stays clean
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('_refresh')) {
        url.searchParams.delete('_refresh');
        window.history.replaceState(null, '', url.toString());
      }
    } catch {
      // Ignore in non-standard environments
    }
  }, []);

  const triggerPassiveCheck = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.onLine) return;
    const now = Date.now();
    if (now - lastPassiveCheckRef.current < PASSIVE_CHECK_THROTTLE_MS) return;
    lastPassiveCheckRef.current = now;

    try {
      const reg =
        registrationRef.current ??
        (typeof navigator.serviceWorker !== 'undefined'
          ? (await navigator.serviceWorker.getRegistration()) ?? null
          : null);
      if (!reg) return;
      registrationRef.current = reg;

      if (reg.waiting) {
        setUpdateAvailable(true);
        return;
      }

      const swUrl = swUrlRef.current ?? reg.active?.scriptURL ?? null;
      await revalidateSwScript(swUrl);
      await reg.update();

      if (reg.waiting) {
        setUpdateAvailable(true);
      }
    } catch {
      // Ignore silent background update errors
    }
  }, []);

  useEffect(() => {
    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setUpdateAvailable(true);
        },
        onRegisteredSW(swScriptUrl, registration) {
          swUrlRef.current = swScriptUrl;
          registrationRef.current = registration ?? null;
          if (registration?.waiting) {
            setUpdateAvailable(true);
          } else {
            void triggerPassiveCheck();
          }
        },
      });
      updateSwRef.current = updateSW;
    } catch {
      // Ignore in non-PWA / test environments
    }
  }, [triggerPassiveCheck]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void triggerPassiveCheck();
      }
    };
    const onFocusOrOnline = () => {
      void triggerPassiveCheck();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
    };
  }, [triggerPassiveCheck]);

  const applyPendingUpdate = useCallback(async () => {
    let reloaded = false;
    const reloadOnce = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };

    // Fallback timer in case iOS Safari standalone PWA doesn't fire controllerchange
    const fallbackTimer = window.setTimeout(reloadOnce, RELOAD_FALLBACK_TIMEOUT_MS);

    try {
      if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
        navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, {
          once: true,
        });
      }

      if (updateSwRef.current) {
        await updateSwRef.current(true);
      }

      const reg =
        registrationRef.current ??
        (typeof navigator !== 'undefined' && navigator.serviceWorker
          ? (await navigator.serviceWorker.getRegistration()) ?? null
          : null);
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    } catch {
      window.clearTimeout(fallbackTimer);
      reloadOnce();
    }
  }, []);

  const checkAndApplyUpdate = useCallback(async (): Promise<UpdateCheckOutcome> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 'offline';
    }

    setCheckingUpdate(true);
    try {
      if (updateAvailable) {
        await applyPendingUpdate();
        return 'applied';
      }

      if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
        window.location.reload();
        return 'applied';
      }

      const reg =
        registrationRef.current ?? (await navigator.serviceWorker.getRegistration()) ?? null;

      if (!reg) {
        window.location.reload();
        return 'applied';
      }
      registrationRef.current = reg;

      if (reg.waiting) {
        setUpdateAvailable(true);
        await applyPendingUpdate();
        return 'applied';
      }

      const swUrl = swUrlRef.current ?? reg.active?.scriptURL ?? null;
      await revalidateSwScript(swUrl);
      await reg.update();

      if (reg.waiting) {
        setUpdateAvailable(true);
        await applyPendingUpdate();
        return 'applied';
      }

      if (reg.installing) {
        const result = await waitForWorkerInstalled(reg.installing);
        if (result === 'installed' || reg.waiting) {
          setUpdateAvailable(true);
          await applyPendingUpdate();
          return 'applied';
        }
        if (result === 'activated') {
          window.location.reload();
          return 'applied';
        }
      }

      return 'up-to-date';
    } finally {
      setCheckingUpdate(false);
    }
  }, [updateAvailable, applyPendingUpdate]);

  const forceHardRefresh = useCallback(async (): Promise<HardRefreshOutcome> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 'offline';
    }

    setCheckingUpdate(true);
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
      }
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
      }
    } catch {
      // Proceed to cache-busted navigation anyway
    }

    try {
      const url = new URL(window.location.href);
      url.searchParams.set('_refresh', String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
    return 'reloading';
  }, []);

  return {
    updateAvailable,
    checkingUpdate,
    checkAndApplyUpdate,
    applyPendingUpdate,
    forceHardRefresh,
  };
}
