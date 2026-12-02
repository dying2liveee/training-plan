import { useCallback, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { Toast, type ToastMessage } from './components/common/Toast';
import { AppShell } from './components/layout/AppShell';
import type { NavTab } from './components/layout/BottomNav';
import { PeriodizationTab } from './components/periodization/PeriodizationTab';
import { ProgressTab } from './components/progress/ProgressTab';
import { SettingsTab } from './components/settings/SettingsTab';
import { WorkoutTab } from './components/workout/WorkoutTab';
import { useAppData } from './hooks/useAppData';
import { usePwaUpdate } from './hooks/usePwaUpdate';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('workout');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const data = useAppData();
  const pwa = usePwaUpdate();

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const notify = useCallback(
    (
      text: string,
      tone: 'info' | 'success' | 'error' = 'info',
      action?: { label: string; onClick: () => void },
    ) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({
        id: Date.now(),
        text,
        tone,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      toastTimerRef.current = window.setTimeout(
        () => {
          setToast(null);
        },
        action ? 4500 : 2600,
      );
    },
    [],
  );

  const handleCheckAndUpdate = useCallback(async () => {
    const outcome = await pwa.checkAndApplyUpdate();
    if (outcome === 'offline') {
      notify('Нет подключения к интернету', 'error');
    } else if (outcome === 'applied') {
      notify('Обновляем приложение...', 'success');
    } else {
      notify('Установлена актуальная версия', 'info', {
        label: 'Сбросить кэш',
        onClick: () => {
          void pwa.forceHardRefresh();
        },
      });
    }
  }, [pwa, notify]);

  const handleForceHardRefresh = useCallback(async () => {
    const outcome = await pwa.forceHardRefresh();
    if (outcome === 'offline') {
      notify('Нет подключения к интернету', 'error');
    }
  }, [pwa, notify]);

  if (data.dbError) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-bg-base p-4 text-text-primary">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-500/35 bg-surface p-5 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-text-primary">
                Локальное хранилище недоступно
              </h1>
              <p className="text-xs text-text-muted">
                Не удалось открыть IndexedDB на этом устройстве
              </p>
            </div>
          </div>
          <p className="rounded-xl border border-border-muted bg-bg-elevated p-3 text-xs text-text-secondary">
            {data.dbError}
          </p>
          <button
            type="button"
            onClick={data.retryInit}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-btn-primary-bg text-sm font-semibold text-btn-primary-text"
          >
            <RotateCcw className="h-4 w-4" />
            Повторить попытку
          </button>
        </div>
      </div>
    );
  }

  if (!data.ready) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-bg-base text-text-muted">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-border-subtle border-t-sky-400" />
          <p className="mt-3 text-sm">Загрузка Тренировочного плана 2.0...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Toast toast={toast} onDismiss={dismissToast} />

      <AppShell
        activeTab={activeTab}
        onTabChange={setActiveTab}
        hasActiveWorkout={Boolean(data.activeWorkout)}
        updateAvailable={pwa.updateAvailable}
        checkingUpdate={pwa.checkingUpdate}
        onRefreshApp={() => {
          void handleCheckAndUpdate();
        }}
      >
        {pwa.updateAvailable && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2.5 text-xs">
            <span className="font-medium text-text-primary">
              Доступна новая версия приложения
            </span>
            <button
              type="button"
              onClick={() => {
                void pwa.applyPendingUpdate();
              }}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-3 text-xs font-semibold text-white active:scale-95"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Обновить
            </button>
          </div>
        )}

        {activeTab === 'workout' && <WorkoutTab data={data} onNotify={notify} />}

        {activeTab === 'periodization' && (
          <PeriodizationTab data={data} onNotify={notify} />
        )}

        {activeTab === 'progress' && <ProgressTab data={data} onNotify={notify} />}

        {activeTab === 'settings' && (
          <SettingsTab
            data={data}
            onNotify={notify}
            updateAvailable={pwa.updateAvailable}
            checkingUpdate={pwa.checkingUpdate}
            onCheckAndUpdate={handleCheckAndUpdate}
            onForceHardRefresh={handleForceHardRefresh}
          />
        )}
      </AppShell>
    </>
  );
}

export default App;
