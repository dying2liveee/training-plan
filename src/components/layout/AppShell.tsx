import type { ReactNode } from 'react';
import { Dumbbell } from 'lucide-react';
import { BottomNav, NAV_ITEMS, type NavTab } from './BottomNav';

interface AppShellProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  hasActiveWorkout: boolean;
  children: ReactNode;
}

const TAB_TITLES: Record<NavTab, string> = {
  workout: 'Тренировка',
  periodization: 'Периодизация',
  progress: '1ПМ и Прогресс',
  settings: 'Настройки',
};

export function AppShell({
  activeTab,
  onTabChange,
  hasActiveWorkout,
  children,
}: AppShellProps) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-bg-base text-text-primary">
      {/* Adaptive Header: compact title on iPhone, top navigation bar on PC */}
      <header className="sticky top-0 z-30 border-b border-border-muted bg-bg-elevated/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-4 px-4 py-3 md:max-w-5xl md:px-6 md:py-2.5">
          {/* Mobile title */}
          <h1 className="truncate text-lg font-semibold tracking-tight text-text-primary md:hidden">
            {TAB_TITLES[activeTab]}
          </h1>

          {/* Desktop brand */}
          <div className="hidden items-center gap-2.5 md:flex">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
              <Dumbbell className="h-4 w-4" />
            </div>
            <span className="text-base font-semibold tracking-tight text-text-primary">
              Тренировочный план
            </span>
          </div>

          {/* Desktop horizontal navigation */}
          <nav
            aria-label="Основная навигация"
            className="hidden items-center gap-1 rounded-xl border border-border-muted bg-bg-base/70 p-1 md:flex"
          >
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onTabChange(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-surface text-text-primary shadow-sm'
                      : 'text-text-muted hover:bg-surface-hover/60 hover:text-text-primary'
                  }`}
                >
                  <span className="relative flex items-center">
                    <Icon
                      className={`h-4 w-4 ${active ? 'text-sky-400' : 'text-current'}`}
                      strokeWidth={active ? 2.2 : 1.8}
                    />
                    {id === 'workout' && hasActiveWorkout && (
                      <span
                        aria-label="Активная тренировка"
                        className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-surface"
                      />
                    )}
                  </span>
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Scrollable Main Content */}
      <main className="mx-auto w-full max-w-lg flex-1 px-3.5 pt-3.5 pb-nav-safe md:max-w-5xl md:px-6 md:pt-6 md:pb-10">
        {children}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (hidden on PC) */}
      <BottomNav
        activeTab={activeTab}
        onChange={onTabChange}
        hasActiveWorkout={hasActiveWorkout}
      />
    </div>
  );
}
