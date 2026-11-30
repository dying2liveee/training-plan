import { CalendarRange, Dumbbell, Settings, TrendingUp } from 'lucide-react';

export type NavTab = 'workout' | 'periodization' | 'progress' | 'settings';

interface BottomNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
  hasActiveWorkout: boolean;
}

export const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof Dumbbell;
}> = [
  { id: 'workout', label: 'Тренировка', icon: Dumbbell },
  { id: 'periodization', label: 'Периодизация', icon: CalendarRange },
  { id: 'progress', label: '1ПМ и Прогресс', icon: TrendingUp },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

export function BottomNav({ activeTab, onChange, hasActiveWorkout }: BottomNavProps) {
  return (
    <nav
      aria-label="Основная навигация"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border-muted bg-bg-elevated/95 backdrop-blur-md pb-safe md:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-4 px-1">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors active:scale-95 ${
                active
                  ? 'text-text-primary'
                  : 'text-text-muted hover:text-text-secondary'
              }`}
            >
              <div className="relative">
                <Icon
                  className={`h-5 w-5 transition-colors ${
                    active ? 'text-sky-400' : 'text-current'
                  }`}
                  strokeWidth={active ? 2.2 : 1.8}
                />
                {id === 'workout' && hasActiveWorkout && (
                  <span
                    aria-label="Активная тренировка"
                    className="absolute -right-1.5 -top-1 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-bg-elevated"
                  />
                )}
              </div>
              <span className="max-w-full truncate text-[10px] font-medium leading-tight">
                {label}
              </span>
              {active && (
                <span className="absolute top-0 h-0.5 w-8 rounded-full bg-sky-400" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
