import { useMemo, useState } from 'react';
import { ChevronRight, History } from 'lucide-react';
import {
  buildExerciseSetHistory,
  formatRuDate,
  getPeriodCutoffIso,
  type ChartPeriod,
  type ExerciseHistoryHandFilter,
  type ExerciseHistoryTagFilter,
} from '../../domain/analytics';
import { formatWeight } from '../../domain/periodization';
import {
  formatRir,
  type Exercise,
  type WorkoutSession,
} from '../../types/domain';

interface ExerciseHistoryViewProps {
  exercise: Exercise;
  sessions: WorkoutSession[];
  fallbackBodyweightKg: number;
  initialHand?: ExerciseHistoryHandFilter;
  initialTag?: ExerciseHistoryTagFilter;
  initialPeriod?: ChartPeriod;
  excludeSessionId?: string;
  pageSize?: number;
  onOpenSession?: (sessionId: string) => void;
}

const PERIOD_OPTIONS: Array<{ id: ChartPeriod; label: string }> = [
  { id: '1m', label: '1М' },
  { id: '3m', label: '3М' },
  { id: '6m', label: '6М' },
  { id: 'all', label: 'Всё' },
];

export function ExerciseHistoryView({
  exercise,
  sessions,
  fallbackBodyweightKg,
  initialHand = 'all',
  initialTag = 'all',
  initialPeriod = 'all',
  excludeSessionId,
  pageSize = 10,
  onOpenSession,
}: ExerciseHistoryViewProps) {
  const isUnilateral = exercise.laterality === 'unilateral';
  const [hand, setHand] = useState<ExerciseHistoryHandFilter>(
    isUnilateral ? initialHand : 'all',
  );
  const [tag, setTag] = useState<ExerciseHistoryTagFilter>(initialTag);
  const [period, setPeriod] = useState<ChartPeriod>(initialPeriod);
  const [includeWarmups, setIncludeWarmups] = useState(true);
  const [visibleCount, setVisibleCount] = useState(pageSize);

  const cutoffIso = useMemo(() => getPeriodCutoffIso(period), [period]);

  const summary = useMemo(
    () =>
      buildExerciseSetHistory(exercise, sessions, fallbackBodyweightKg, {
        hand: isUnilateral ? hand : 'all',
        tag,
        includeWarmups,
        cutoffIsoDate: cutoffIso,
        excludeSessionId,
      }),
    [
      exercise,
      sessions,
      fallbackBodyweightKg,
      isUnilateral,
      hand,
      tag,
      includeWarmups,
      cutoffIso,
      excludeSessionId,
    ],
  );

  const activeTagOption = useMemo(
    () =>
      tag !== 'all' && tag !== 'base'
        ? summary.availableTags.find((t) => t.id === tag) ?? null
        : null,
    [summary.availableTags, tag],
  );

  const effectiveTag: ExerciseHistoryTagFilter =
    tag === 'all' || tag === 'base' || activeTagOption ? tag : 'all';

  const hasNarrowFilters =
    (isUnilateral && hand !== 'all') ||
    effectiveTag !== 'all' ||
    !includeWarmups ||
    period !== 'all';

  const showStaticKpi =
    Boolean(activeTagOption?.isStatic) ||
    (summary.bestE1RM === null && summary.bestStaticSeconds !== null);

  const visibleEntries = useMemo(
    () => summary.entries.slice(0, visibleCount),
    [summary.entries, visibleCount],
  );

  const resetFilters = () => {
    setHand('all');
    setTag('all');
    setPeriod('all');
    setIncludeWarmups(true);
    setVisibleCount(pageSize);
  };

  return (
    <div className="space-y-3">
      {/* Compact Filters */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex rounded-lg border border-border-muted bg-bg-elevated p-0.5">
            {PERIOD_OPTIONS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setPeriod(id);
                  setVisibleCount(pageSize);
                }}
                className={`min-h-[38px] min-w-[38px] rounded-md px-2 text-xs font-medium transition-colors ${
                  period === id
                    ? 'bg-surface-hover text-text-primary'
                    : 'text-text-muted hover:text-text-secondary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {summary.hasWarmupSets && (
            <button
              type="button"
              aria-pressed={includeWarmups}
              onClick={() => {
                setIncludeWarmups((v) => !v);
                setVisibleCount(pageSize);
              }}
              className={`min-h-[38px] rounded-xl border px-3 text-xs font-medium transition-colors active:scale-95 ${
                includeWarmups
                  ? 'border-border-subtle bg-bg-elevated text-text-secondary'
                  : 'border-sky-500/50 bg-sky-500/15 text-sky-400'
              }`}
            >
              {includeWarmups ? 'С разминкой' : 'Только рабочие'}
            </button>
          )}
        </div>

        {isUnilateral && (
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-bg-input p-1">
            {(
              [
                { id: 'all', label: 'Обе руки' },
                { id: 'right', label: 'Правая' },
                { id: 'left', label: 'Левая' },
              ] as const
            ).map(({ id, label }) => {
              const active = hand === id;
              const activeStyle =
                id === 'right'
                  ? 'bg-sky-500/20 text-sky-400 ring-1 ring-sky-500/40'
                  : id === 'left'
                    ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
                    : 'bg-surface text-text-primary shadow-sm';
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setHand(id);
                    setVisibleCount(pageSize);
                  }}
                  className={`min-h-[40px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                    active
                      ? activeStyle
                      : 'text-text-muted hover:text-text-secondary'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {summary.availableTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTag('all');
                setVisibleCount(pageSize);
              }}
              className={`min-h-[36px] rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                effectiveTag === 'all'
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-400'
                  : 'border-border-subtle bg-bg-elevated text-text-muted hover:text-text-primary'
              }`}
            >
              Все варианты
            </button>
            <button
              type="button"
              onClick={() => {
                setTag('base');
                setVisibleCount(pageSize);
              }}
              className={`min-h-[36px] rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                effectiveTag === 'base'
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-400'
                  : 'border-border-subtle bg-bg-elevated text-text-muted hover:text-text-primary'
              }`}
            >
              Основной
            </button>
            {summary.availableTags.map((t) => {
              const active = effectiveTag === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTag(t.id);
                    setVisibleCount(pageSize);
                  }}
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                    active
                      ? t.isStatic
                        ? 'border-violet-500/50 bg-violet-500/15 text-violet-400'
                        : 'border-amber-500/50 bg-amber-500/15 text-amber-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted hover:text-text-primary'
                  }`}
                >
                  <span>{t.name}</span>
                  {t.isStatic && (
                    <span className="font-mono text-[10px] opacity-75">сек</span>
                  )}
                  {t.archived && (
                    <span className="text-[10px] opacity-70">(архив)</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Compact Summary Strip */}
      {summary.totalSessions > 0 && (
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-border-muted bg-bg-elevated px-2.5 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wider text-text-faint">
              Сессии
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold text-text-primary">
              {summary.totalSessions}
            </div>
            <div className="font-mono text-[10px] text-text-muted">
              {summary.totalWorkingSets} раб. подх.
            </div>
          </div>

          <div className="rounded-xl border border-border-muted bg-bg-elevated px-2.5 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wider text-text-faint">
              Макс. вес
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold text-text-primary">
              {summary.bestWeight !== null
                ? `${formatWeight(summary.bestWeight, exercise.includeBodyweight)} кг`
                : '—'}
            </div>
            <div className="text-[10px] text-text-muted">
              {exercise.includeBodyweight ? 'доп. вес' : 'рабочий'}
            </div>
          </div>

          <div className="rounded-xl border border-border-muted bg-bg-elevated px-2.5 py-2">
            <div className="text-[10px] font-medium uppercase tracking-wider text-text-faint">
              {showStaticKpi ? 'Макс. статика' : 'Лучший 1ПМ'}
            </div>
            <div
              className={`mt-0.5 font-mono text-sm font-bold ${
                showStaticKpi ? 'text-violet-400' : 'text-emerald-400'
              }`}
            >
              {showStaticKpi
                ? summary.bestStaticSeconds !== null
                  ? `${summary.bestStaticSeconds}с`
                  : '—'
                : summary.bestE1RM !== null
                  ? `${summary.bestE1RM} кг`
                  : '—'}
            </div>
            <div className="text-[10px] text-text-muted">
              {showStaticKpi ? 'удержание' : 'за период'}
            </div>
          </div>
        </div>
      )}

      {/* Session Entries */}
      {visibleEntries.length === 0 ? (
        <div className="space-y-2.5 rounded-2xl border border-dashed border-border-subtle px-4 py-7 text-center">
          <History className="mx-auto h-5 w-5 text-text-faint" />
          <p className="text-xs text-text-muted">
            {hasNarrowFilters
              ? 'Нет подходов по выбранным фильтрам'
              : 'Завершённых подходов по этому упражнению пока нет'}
          </p>
          {hasNarrowFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-[40px] rounded-xl border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-sky-400 hover:bg-surface-hover active:scale-95"
            >
              Сбросить фильтры
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleEntries.map((entry) => {
            const cycleBadge =
              entry.cycleNumber !== null && entry.weekIndex !== null
                ? `Ц${entry.cycleNumber}·Н${entry.weekIndex + 1}`
                : entry.weekName;

            const headerContent = (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-text-primary">
                      {formatRuDate(entry.date, true)}
                    </span>
                    {cycleBadge && (
                      <span className="rounded-md bg-bg-elevated px-1.5 py-0.5 font-mono text-[10px] font-medium text-text-muted">
                        {cycleBadge}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-text-muted">
                    {entry.programDayName}
                    {exercise.includeBodyweight ? ` · тело ${entry.bodyweightKg} кг` : ''}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <div className="text-right font-mono">
                    <div className="text-xs font-semibold text-text-secondary">
                      {entry.workingSetsCount} раб.
                    </div>
                    {entry.bestE1RM !== null ? (
                      <div className="text-[10px] text-emerald-400">
                        1ПМ {entry.bestE1RM}
                      </div>
                    ) : entry.staticSeconds > 0 ? (
                      <div className="text-[10px] text-violet-400">
                        {entry.staticSeconds}с
                      </div>
                    ) : null}
                  </div>
                  {onOpenSession && (
                    <ChevronRight className="h-4 w-4 text-text-faint" />
                  )}
                </div>
              </div>
            );

            return (
              <div
                key={entry.sessionId}
                className="overflow-hidden rounded-2xl border border-border-muted bg-surface"
              >
                {onOpenSession ? (
                  <button
                    type="button"
                    onClick={() => onOpenSession(entry.sessionId)}
                    className="w-full px-3 py-2.5 text-left transition-colors hover:bg-surface-hover active:scale-[0.99]"
                  >
                    {headerContent}
                  </button>
                ) : (
                  <div className="px-3 py-2.5">{headerContent}</div>
                )}

                <div className="space-y-1 border-t border-border-muted bg-bg-elevated/40 px-2.5 py-2">
                  {entry.sets.map((item) => {
                    const s = item.set;
                    return (
                      <div
                        key={s.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                          s.isWarmup
                            ? 'border-border-muted/60 bg-bg-elevated/50 text-text-muted'
                            : 'border-border-muted bg-bg-input text-text-primary'
                        }`}
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="w-5 font-mono text-[11px] text-text-faint">
                            {s.isWarmup ? 'Р' : `#${item.workingIndex}`}
                          </span>
                          {s.hand !== 'both' && (!isUnilateral || hand === 'all') && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                s.hand === 'right'
                                  ? 'bg-sky-500/20 text-sky-400'
                                  : 'bg-emerald-500/20 text-emerald-400'
                              }`}
                            >
                              {s.hand === 'right' ? 'П' : 'Л'}
                            </span>
                          )}
                          <span className="font-mono font-semibold">
                            {formatWeight(s.weight, exercise.includeBodyweight)} кг
                          </span>
                          <span className="font-mono text-text-secondary">
                            {s.isStatic ? `${s.reps}с` : `× ${s.reps}`}
                          </span>
                          {!s.isWarmup && s.rir !== null && (
                            <span className="rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[10px] text-sky-400">
                              RIR {formatRir(s.rir)}
                            </span>
                          )}
                          {s.isWarmup && (
                            <span className="text-[11px] text-text-faint">Разминка</span>
                          )}
                          {item.tagLabel && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                s.isStatic
                                  ? 'bg-violet-500/15 text-violet-400'
                                  : 'bg-amber-500/15 text-amber-400'
                              }`}
                            >
                              {item.tagLabel}
                            </span>
                          )}
                        </div>

                        {item.e1rm !== null && (
                          <span className="shrink-0 font-mono text-[11px] font-medium text-emerald-400">
                            {item.e1rm}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {summary.entries.length > visibleCount && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + pageSize)}
              className="min-h-[44px] w-full rounded-xl border border-border-subtle bg-surface text-xs font-medium text-sky-400 hover:bg-surface-hover active:scale-[0.99]"
            >
              Показать ещё ({summary.entries.length - visibleCount})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
