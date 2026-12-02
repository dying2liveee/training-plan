import { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CalendarPlus,
  CheckCircle2,
  ChevronRight,
  Dumbbell,
  History,
  Plus,
  Search,
  Target,
} from 'lucide-react';
import { createId, db, patchWorkoutSafely } from '../../db/database';
import {
  buildDeletedExercisesFromHistory,
  buildWeeklyVolumeSeries,
  compute30DayDelta,
  countSessionWorkingSets,
  evaluateGoalProgress,
  formatRuDate,
  getPeriodCutoffIso,
  getTodayIsoDate,
  isoDateToLocalTimestamp,
  type ChartPeriod,
  type Delta30Days,
} from '../../domain/analytics';
import {
  daysBetweenIsoDates,
  getVariant1RMSnapshot,
} from '../../domain/e1rm';
import type { AppDataState } from '../../hooks/useAppData';
import {
  getExerciseTags,
  getNonStaticExerciseTags,
  type Exercise,
  type Goal,
  type PeriodizationCycle,
  type WorkoutSession,
} from '../../types/domain';
import { BottomSheet } from '../common/BottomSheet';
import { ExerciseHistorySheet } from '../workout/ExerciseHistorySheet';
import { ExerciseHistoryView } from '../workout/ExerciseHistoryView';
import { WorkoutDetailSheet } from '../workout/WorkoutDetailSheet';
import { GoalEditorSheet } from './GoalEditorSheet';

interface ProgressTabProps {
  data: AppDataState;
  onNotify: (
    text: string,
    tone?: 'info' | 'success' | 'error',
    action?: { label: string; onClick: () => void },
  ) => void;
}

type ProgressSubTab = 'stats' | 'goals' | 'history';

const PERIOD_OPTIONS: Array<{ id: ChartPeriod; label: string }> = [
  { id: '1m', label: '1М' },
  { id: '3m', label: '3М' },
  { id: 'all', label: 'Всё' },
];

const HISTORY_PAGE_SIZE = 20;

function formatDeltaBadge(delta: Delta30Days | null): { text: string; cls: string } {
  if (!delta || delta.deltaKg === null) {
    return {
      text: delta?.isStale ? 'устар.' : '—',
      cls: delta?.isStale ? 'text-amber-400' : 'text-text-faint',
    };
  }
  if (delta.deltaKg > 0) return { text: `+${delta.deltaKg}`, cls: 'text-emerald-400' };
  if (delta.deltaKg < 0) return { text: `${delta.deltaKg}`, cls: 'text-rose-400' };
  return { text: '0', cls: 'text-text-muted' };
}

function formatTsDate(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')}`;
  return formatRuDate(iso);
}

function isDateInActiveWeek(
  isoDate: string,
  cycle: PeriodizationCycle | null,
): boolean {
  if (!cycle?.weekStartedAt) return false;
  const diff = daysBetweenIsoDates(cycle.weekStartedAt, isoDate);
  return diff >= 0 && diff < 7;
}

export function ProgressTab({ data, onNotify }: ProgressTabProps) {
  const {
    exercises,
    exercisesById,
    programDays,
    activeCycle,
    workouts,
    completedWorkouts,
    goals,
    settings,
    snapshotsByExerciseId,
  } = data;

  const [subTab, setSubTab] = useState<ProgressSubTab>('stats');
  const [selectedExerciseId, setSelectedExerciseId] = useState<string>(
    () => exercises[0]?.id ?? '',
  );
  const [selectedTagIdByExercise, setSelectedTagIdByExercise] = useState<
    Record<string, string | null>
  >({});
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>('3m');
  const [historyMode, setHistoryMode] = useState<'workouts' | 'exercises'>('workouts');
  const [historyExerciseId, setHistoryExerciseId] = useState<string>('');
  const [historySearch, setHistorySearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(HISTORY_PAGE_SIZE);

  const [goalSheetOpen, setGoalSheetOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [inspectingWorkoutId, setInspectingWorkoutId] = useState<string | null>(null);
  const [exerciseHistorySheetOpen, setExerciseHistorySheetOpen] = useState(false);

  const [retroOpen, setRetroOpen] = useState(false);
  const [retroDate, setRetroDate] = useState(getTodayIsoDate());
  const [retroDayId, setRetroDayId] = useState('');
  const [retroAttachToCycle, setRetroAttachToCycle] = useState(false);

  const activeExercise = useMemo(
    () => exercises.find((e) => e.id === selectedExerciseId) ?? exercises[0] ?? null,
    [exercises, selectedExerciseId],
  );

  const deletedHistoryExercises = useMemo(
    () => buildDeletedExercisesFromHistory(completedWorkouts, exercisesById),
    [completedWorkouts, exercisesById],
  );

  const sessionCountByExerciseId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of completedWorkouts) {
      const seenInSession = new Set<string>();
      for (const s of w.sets) {
        seenInSession.add(s.exerciseId);
      }
      for (const exId of seenInSession) {
        counts.set(exId, (counts.get(exId) ?? 0) + 1);
      }
    }
    return counts;
  }, [completedWorkouts]);

  const selectedHistoryExercise = useMemo(() => {
    const targetId = historyExerciseId || activeExercise?.id || '';
    if (targetId) {
      const catalogMatch = exercises.find((e) => e.id === targetId);
      if (catalogMatch) return catalogMatch;
      const deletedMatch = deletedHistoryExercises.find((e) => e.id === targetId);
      if (deletedMatch) return deletedMatch;
    }
    return exercises[0] ?? deletedHistoryExercises[0] ?? null;
  }, [historyExerciseId, activeExercise?.id, exercises, deletedHistoryExercises]);

  const resolveSelectedTagId = (ex: Exercise | null): string | null => {
    if (!ex) return null;
    const raw = selectedTagIdByExercise[ex.id] ?? null;
    if (!raw) return null;
    return getNonStaticExerciseTags(ex).some((t) => t.id === raw) ? raw : null;
  };

  const activeTagId = resolveSelectedTagId(activeExercise);
  const activeNonStaticTags = useMemo(
    () => getNonStaticExerciseTags(activeExercise),
    [activeExercise],
  );
  const activeTag = useMemo(
    () =>
      activeTagId
        ? activeNonStaticTags.find((t) => t.id === activeTagId) ?? null
        : null,
    [activeNonStaticTags, activeTagId],
  );

  const handleSelectVariant = (exerciseId: string, tagId: string | null) => {
    setSelectedExerciseId(exerciseId);
    setSelectedTagIdByExercise((prev) => ({
      ...prev,
      [exerciseId]: tagId,
    }));
  };

  const activeSnapshot = activeExercise
    ? snapshotsByExerciseId.get(activeExercise.id) ?? null
    : null;

  const activeVariantSnapshot = useMemo(
    () => getVariant1RMSnapshot(activeSnapshot, activeTagId),
    [activeSnapshot, activeTagId],
  );

  const variantSummaryByExerciseId = useMemo(() => {
    const map = new Map<
      string,
      {
        selectedTagId: string | null;
        variant: ReturnType<typeof getVariant1RMSnapshot>;
        bothDelta: Delta30Days | null;
        rightDelta: Delta30Days | null;
        leftDelta: Delta30Days | null;
      }
    >();
    for (const ex of exercises) {
      const snap = snapshotsByExerciseId.get(ex.id);
      if (!snap) continue;
      const rawTagId = selectedTagIdByExercise[ex.id] ?? null;
      const validTagId =
        rawTagId && getNonStaticExerciseTags(ex).some((t) => t.id === rawTagId)
          ? rawTagId
          : null;
      const variant = getVariant1RMSnapshot(snap, validTagId);
      if (ex.laterality === 'bilateral') {
        map.set(ex.id, {
          selectedTagId: validTagId,
          variant,
          bothDelta: variant?.both ? compute30DayDelta(variant.both.history) : null,
          rightDelta: null,
          leftDelta: null,
        });
      } else {
        map.set(ex.id, {
          selectedTagId: validTagId,
          variant,
          bothDelta: null,
          rightDelta: variant?.right ? compute30DayDelta(variant.right.history) : null,
          leftDelta: variant?.left ? compute30DayDelta(variant.left.history) : null,
        });
      }
    }
    return map;
  }, [exercises, snapshotsByExerciseId, selectedTagIdByExercise]);

  const cutoffIso = useMemo(() => getPeriodCutoffIso(chartPeriod), [chartPeriod]);

  const e1rmChartData = useMemo(() => {
    if (!activeExercise || !activeVariantSnapshot) return [];

    if (activeExercise.laterality === 'bilateral') {
      return (activeVariantSnapshot.both?.history ?? [])
        .filter((pt) => !cutoffIso || pt.date >= cutoffIso)
        .map((pt) => ({
          ts: Date.parse(`${pt.date}T12:00:00Z`),
          date: pt.date,
          both: pt.e1rm,
        }));
    }

    const byDate = new Map<
      string,
      { ts: number; date: string; right?: number; left?: number }
    >();

    for (const pt of activeVariantSnapshot.right?.history ?? []) {
      if (cutoffIso && pt.date < cutoffIso) continue;
      const existing = byDate.get(pt.date) ?? {
        ts: Date.parse(`${pt.date}T12:00:00Z`),
        date: pt.date,
      };
      existing.right = pt.e1rm;
      byDate.set(pt.date, existing);
    }

    for (const pt of activeVariantSnapshot.left?.history ?? []) {
      if (cutoffIso && pt.date < cutoffIso) continue;
      const existing = byDate.get(pt.date) ?? {
        ts: Date.parse(`${pt.date}T12:00:00Z`),
        date: pt.date,
      };
      existing.left = pt.e1rm;
      byDate.set(pt.date, existing);
    }

    return Array.from(byDate.values()).sort((a, b) => a.ts - b.ts);
  }, [activeExercise, activeVariantSnapshot, cutoffIso]);

  const weeklyVolumeData = useMemo(
    () =>
      buildWeeklyVolumeSeries(
        completedWorkouts,
        exercisesById,
        settings?.bodyweightKg ?? 85,
        cutoffIso,
      ),
    [completedWorkouts, exercisesById, settings?.bodyweightKg, cutoffIso],
  );

  const evaluatedGoals = useMemo(() => {
    const bw = settings?.bodyweightKg ?? 85;
    return goals.map((g) => evaluateGoalProgress(g, snapshotsByExerciseId, bw));
  }, [goals, snapshotsByExerciseId, settings?.bodyweightKg]);

  const filteredWorkouts = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return completedWorkouts
      .filter((w) => {
        if (!q) return true;
        const exNames = w.exerciseIds
          .map((id) => exercisesById.get(id)?.name ?? '')
          .join(' ');
        const tagNames = w.sets
          .map((s) => {
            if (!s.tagId) return '';
            const ex = exercisesById.get(s.exerciseId);
            return (
              getExerciseTags(ex).find((t) => t.id === s.tagId)?.name ??
              s.tagNameSnapshot ??
              ''
            );
          })
          .join(' ');
        const hay =
          `${w.programDayName} ${w.notes} ${w.weekName ?? ''} ${w.date} ${exNames} ${tagNames}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => b.startedAt - a.startedAt);
  }, [completedWorkouts, historySearch, exercisesById]);

  const paginatedWorkouts = useMemo(
    () => filteredWorkouts.slice(0, visibleCount),
    [filteredWorkouts, visibleCount],
  );

  const inspectingWorkout = useMemo(
    () => workouts.find((w) => w.id === inspectingWorkoutId) ?? null,
    [workouts, inspectingWorkoutId],
  );

  const handleSaveGoal = async (
    payload: Omit<Goal, 'id' | 'createdAt'> & { id?: string },
  ) => {
    const record: Goal = {
      id: payload.id ?? createId('goal'),
      title: payload.title,
      exerciseId: payload.exerciseId,
      tagId: payload.tagId ?? null,
      hand: payload.hand,
      targetValue: payload.targetValue,
      startValue: payload.startValue,
      metricMode: payload.metricMode,
      manualCurrentValue: payload.manualCurrentValue,
      unit: payload.unit,
      createdAt: editingGoal?.createdAt ?? Date.now(),
    };
    try {
      await db.goals.put(record);
      setEditingGoal(null);
      onNotify('Цель сохранена', 'success');
    } catch {
      onNotify('Ошибка сохранения цели', 'error');
    }
  };

  const handleDeleteGoal = async (id: string) => {
    try {
      await db.goals.delete(id);
      setEditingGoal(null);
      onNotify('Цель удалена', 'info');
    } catch {
      onNotify('Ошибка удаления цели', 'error');
    }
  };

  const handleCreateRetroWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    const day = programDays.find((d) => d.id === retroDayId) ?? null;
    const currentWeek =
      retroAttachToCycle &&
      activeCycle &&
      activeCycle.weeks[activeCycle.activeWeekIndex]
        ? activeCycle.weeks[activeCycle.activeWeekIndex]
        : null;
    const startTs = isoDateToLocalTimestamp(retroDate, null, 18);
    const session: WorkoutSession = {
      id: createId('wk'),
      date: retroDate,
      startedAt: startTs,
      finishedAt: startTs + 60 * 60 * 1000,
      programDayId: day?.id ?? null,
      programDayName: day?.name ?? 'Прошлая тренировка',
      exerciseIds: day ? [...day.exerciseIds] : [],
      sets: [],
      cycleId: retroAttachToCycle ? (activeCycle?.id ?? null) : null,
      cycleNumber: retroAttachToCycle ? (activeCycle?.cycleNumber ?? null) : null,
      weekIndex: retroAttachToCycle ? (activeCycle?.activeWeekIndex ?? null) : null,
      weekName: currentWeek?.name ?? null,
      weekPhase: currentWeek?.phase ?? null,
      bodyweightKg: settings?.bodyweightKg ?? 85,
      notes: '',
    };
    try {
      await db.workouts.add(session);
      setRetroOpen(false);
      setInspectingWorkoutId(session.id);
      onNotify('Запись создана — добавьте подходы', 'success');
    } catch {
      onNotify('Ошибка создания записи', 'error');
    }
  };

  const isLight = settings?.theme === 'light';
  const gridStroke = isLight ? '#E4E4EA' : '#2A2A30';
  const tooltipTextColor = isLight ? '#18181B' : '#E4E4E7';
  const tooltipStyle = {
    backgroundColor: isLight ? '#FFFFFF' : '#1E1E22',
    borderColor: isLight ? '#D4D4DC' : '#323238',
    borderRadius: '12px',
    fontSize: '12px',
    color: tooltipTextColor,
  };
  const tooltipLabelStyle = {
    color: tooltipTextColor,
    fontWeight: 600,
    marginBottom: '4px',
  };
  const tooltipItemStyle = {
    color: tooltipTextColor,
  };

  return (
    <div className="space-y-4">
      {/* Clean 3-Section Switcher (full width on iPhone 13, neat pill width on PC) */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-border-muted bg-surface p-1 md:max-w-md">
        {(
          [
            { id: 'stats', label: '1ПМ и графики' },
            { id: 'goals', label: `Цели (${goals.length})` },
            { id: 'history', label: `История (${completedWorkouts.length})` },
          ] as const
        ).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`min-h-[44px] rounded-xl px-2 text-xs font-semibold transition-colors ${
              subTab === id
                ? 'bg-surface-hover text-text-primary shadow-sm'
                : 'text-text-muted hover:text-text-secondary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* SUB-TAB 1: 1RM SUMMARY & CHARTS (side-by-side on PC, stacked on iPhone 13) */}
      {subTab === 'stats' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
          <section className="overflow-hidden rounded-2xl border border-border-subtle bg-surface lg:col-span-5">
            <div className="flex items-center justify-between border-b border-border-muted px-3.5 py-2.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                Актуальный 1ПМ (кг)
              </span>
              <span className="font-mono text-[11px] text-text-faint">Δ 30д</span>
            </div>

            <div className="divide-y divide-border-muted">
              {exercises.map((ex) => {
                const summary = variantSummaryByExerciseId.get(ex.id);
                const variant = summary?.variant ?? null;
                const exTagId = summary?.selectedTagId ?? null;
                const nonStaticTags = getNonStaticExerciseTags(ex);
                const selected = activeExercise?.id === ex.id;
                const isUni = ex.laterality === 'unilateral';
                const asym = variant?.asymmetryPercent ?? null;
                const asymHigh = asym !== null && Math.abs(asym) >= 8;

                const dBoth = formatDeltaBadge(summary?.bothDelta ?? null);
                const dR = formatDeltaBadge(summary?.rightDelta ?? null);
                const dL = formatDeltaBadge(summary?.leftDelta ?? null);

                return (
                  <div
                    key={ex.id}
                    className={`transition-colors ${
                      selected ? 'bg-sky-500/10' : 'hover:bg-surface-hover'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedExerciseId(ex.id)}
                      className="flex min-h-[54px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <div
                          className={`truncate text-sm font-medium ${
                            selected ? 'text-sky-400' : 'text-text-primary'
                          }`}
                        >
                          {ex.name}
                        </div>
                        {isUni && asym !== null && (
                          <span
                            className={`mt-0.5 inline-block font-mono text-[11px] ${
                              asymHigh ? 'text-amber-400' : 'text-text-faint'
                            }`}
                          >
                            Асимметрия:{' '}
                            {asym > 0
                              ? `П +${asym}%`
                              : asym < 0
                                ? `Л +${Math.abs(asym)}%`
                                : '0%'}
                          </span>
                        )}
                      </div>

                      {!isUni ? (
                        <div className="shrink-0 text-right font-mono">
                          <div className="text-sm font-semibold text-text-primary">
                            {variant?.both?.current ?? '—'}
                          </div>
                          <div className={`text-[11px] ${dBoth.cls}`}>
                            {dBoth.text}
                            {summary?.bothDelta?.deltaKg != null ? ' кг' : ''}
                          </div>
                        </div>
                      ) : (
                        <div className="flex shrink-0 items-center gap-3 text-right font-mono">
                          <div>
                            <div className="text-xs font-semibold text-sky-400">
                              П {variant?.right?.current ?? '—'}
                            </div>
                            <div className={`text-[10px] ${dR.cls}`}>{dR.text}</div>
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-emerald-400">
                              Л {variant?.left?.current ?? '—'}
                            </div>
                            <div className={`text-[10px] ${dL.cls}`}>{dL.text}</div>
                          </div>
                        </div>
                      )}
                    </button>

                    {nonStaticTags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 px-3.5 pb-2.5">
                        <button
                          type="button"
                          onClick={() => handleSelectVariant(ex.id, null)}
                          className={`min-h-[30px] rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                            exTagId === null
                              ? 'border-sky-500/50 bg-sky-500/15 text-sky-400'
                              : 'border-border-muted bg-bg-elevated text-text-muted hover:text-text-primary'
                          }`}
                        >
                          Основной
                        </button>
                        {nonStaticTags.map((tag) => (
                          <button
                            key={tag.id}
                            type="button"
                            onClick={() => handleSelectVariant(ex.id, tag.id)}
                            className={`min-h-[30px] rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                              exTagId === tag.id
                                ? 'border-amber-500/50 bg-amber-500/15 text-amber-400'
                                : 'border-border-muted bg-bg-elevated text-text-muted hover:text-text-primary'
                            }`}
                          >
                            {tag.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Charts column on PC */}
          <div className="space-y-4 lg:col-span-7">
            {/* 1RM Trend Chart */}
            {activeExercise && (
              <section className="rounded-2xl border border-border-subtle bg-surface p-3.5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-text-primary">
                      {activeExercise.name}
                    </p>
                    <p className="text-[11px] text-text-muted">
                      Динамика 1ПМ{activeTag ? ` · ${activeTag.name}` : ''} (кг)
                    </p>
                  </div>

                  <div className="flex shrink-0 rounded-lg border border-border-muted bg-bg-elevated p-0.5">
                    {PERIOD_OPTIONS.map(({ id, label }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setChartPeriod(id)}
                        className={`min-h-[40px] min-w-[40px] rounded-md px-2.5 text-xs font-medium transition-colors ${
                          chartPeriod === id
                            ? 'bg-surface-hover text-text-primary'
                            : 'text-text-muted hover:text-text-secondary'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {activeNonStaticTags.length > 0 && (
                  <div className="mb-3 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectVariant(activeExercise.id, null)}
                      className={`min-h-[34px] rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                        activeTagId === null
                          ? 'border-sky-500/50 bg-sky-500/15 text-sky-400'
                          : 'border-border-subtle bg-bg-elevated text-text-muted hover:text-text-primary'
                      }`}
                    >
                      Основной
                    </button>
                    {activeNonStaticTags.map((tag) => (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => handleSelectVariant(activeExercise.id, tag.id)}
                        className={`min-h-[34px] rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                          activeTagId === tag.id
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-400'
                            : 'border-border-subtle bg-bg-elevated text-text-muted hover:text-text-primary'
                        }`}
                      >
                        {tag.name}
                      </button>
                    ))}
                  </div>
                )}

                {e1rmChartData.length === 0 ? (
                  <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-border-subtle px-4 text-center text-xs text-text-faint md:h-52">
                    Нет валидных подходов с RIR за выбранный период
                  </div>
                ) : (
                  <div className="h-48 w-full md:h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={e1rmChartData}
                        margin={{ top: 8, right: 14, left: -12, bottom: 0 }}
                      >
                        <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          dataKey="ts"
                          type="number"
                          scale="time"
                          domain={['dataMin', 'dataMax']}
                          padding={{ left: 14, right: 14 }}
                          tickFormatter={(val: number) => formatTsDate(val)}
                          tick={{ fill: '#8B8B95', fontSize: 11 }}
                          axisLine={{ stroke: gridStroke }}
                          tickLine={false}
                        />
                      <YAxis
                        domain={['auto', 'auto']}
                        tick={{ fill: '#8B8B95', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        labelStyle={tooltipLabelStyle}
                        itemStyle={tooltipItemStyle}
                        labelFormatter={(ts) => formatTsDate(Number(ts))}
                        formatter={(value: number, name: string) => [
                          `${value} кг`,
                          name === 'right'
                            ? 'Правая'
                            : name === 'left'
                              ? 'Левая'
                              : '1ПМ',
                        ]}
                      />
                      {activeExercise.laterality === 'bilateral' ? (
                        <Line
                          type="monotone"
                          dataKey="both"
                          stroke="#38BDF8"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: '#38BDF8', stroke: '#121214', strokeWidth: 1.5 }}
                          connectNulls
                        />
                      ) : (
                        <>
                          <Line
                            type="monotone"
                            dataKey="right"
                            stroke="#38BDF8"
                            strokeWidth={2.5}
                            dot={{ r: 4, fill: '#38BDF8', stroke: '#121214', strokeWidth: 1.5 }}
                            connectNulls
                          />
                          <Line
                            type="monotone"
                            dataKey="left"
                            stroke="#34D399"
                            strokeWidth={2.5}
                            dot={{ r: 4, fill: '#34D399', stroke: '#121214', strokeWidth: 1.5 }}
                            connectNulls
                          />
                        </>
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}

              <button
                type="button"
                onClick={() => setExerciseHistorySheetOpen(true)}
                className="mt-3 flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-border-muted bg-bg-elevated px-3 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary active:scale-[0.99]"
              >
                <span className="flex items-center gap-2">
                  <History className="h-4 w-4 text-sky-400" />
                  <span>История подходов</span>
                </span>
                <span className="flex items-center gap-1 font-mono text-[11px] text-text-muted">
                  <span>
                    {sessionCountByExerciseId.get(activeExercise.id) ?? 0} трен.
                  </span>
                  <ChevronRight className="h-4 w-4 text-text-faint" />
                </span>
              </button>
            </section>
          )}

          {/* Weekly Volume Wave (fixed dark-mode Tooltip colors!) */}
          <section className="rounded-2xl border border-border-subtle bg-surface p-3.5">
            <div className="mb-3">
              <p className="text-sm font-semibold text-text-primary">
                Объём по неделям
              </p>
              <p className="text-[11px] text-text-muted">
                Тоннаж (столбцы) и рабочие подходы (линия)
              </p>
            </div>

            {weeklyVolumeData.length === 0 ? (
              <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-border-subtle text-xs text-text-faint md:h-52">
                Завершите первую тренировку для графика объёма
              </div>
            ) : (
              <div className="h-48 w-full md:h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={weeklyVolumeData}
                    margin={{ top: 8, right: -12, left: -10, bottom: 0 }}
                  >
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#8B8B95', fontSize: 11 }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fill: '#8B8B95', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tick={{ fill: '#8B8B95', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelStyle={tooltipLabelStyle}
                      itemStyle={tooltipItemStyle}
                      formatter={(value: number, name: string) => [
                        name === 'tonnageKg'
                          ? `${value.toLocaleString('ru-RU')} кг`
                          : `${value} подх.`,
                        name === 'tonnageKg' ? 'Тоннаж' : 'Раб. подходы',
                      ]}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="tonnageKg"
                      fill="#38BDF8"
                      fillOpacity={0.8}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={32}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="workingSets"
                      stroke={isLight ? '#18181B' : '#E4E4E7'}
                      strokeWidth={2}
                      dot={{ r: 3.5, fill: isLight ? '#18181B' : '#E4E4E7' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: GOALS */}
      {subTab === 'goals' && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              setEditingGoal(null);
              setGoalSheetOpen(true);
            }}
            className="flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl border border-border-subtle bg-surface px-4 text-sm font-medium text-sky-400 hover:bg-surface-hover active:scale-[0.99] md:w-auto"
          >
            <Plus className="h-4 w-4" />
            Новая цель
          </button>

          {evaluatedGoals.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-faint">
              Добавьте первую силовую цель
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:gap-3">
              {evaluatedGoals.map((item) => {
                const goalEx = item.goal.exerciseId
                  ? exercisesById.get(item.goal.exerciseId)
                  : null;
                const goalTag =
                  item.goal.tagId && goalEx
                    ? getExerciseTags(goalEx).find((t) => t.id === item.goal.tagId) ?? null
                    : null;
                return (
                  <button
                    key={item.goal.id}
                    type="button"
                    onClick={() => {
                      setEditingGoal(item.goal);
                      setGoalSheetOpen(true);
                    }}
                    className="w-full rounded-2xl border border-border-subtle bg-surface p-3.5 text-left hover:bg-surface-hover active:scale-[0.99]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {item.isAchieved ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        ) : (
                          <Target className="h-4 w-4 shrink-0 text-sky-400" />
                        )}
                        <span className="truncate text-sm font-semibold text-text-primary">
                          {item.goal.title}
                        </span>
                        {goalTag && (
                          <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-400">
                            {goalTag.name}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold text-text-primary">
                        {item.progressPercent}%
                      </span>
                    </div>

                    <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-surface-hover">
                      <div
                        className={`h-full rounded-full transition-all ${
                          item.isAchieved ? 'bg-emerald-400' : 'bg-sky-400'
                        }`}
                        style={{ width: `${item.progressPercent}%` }}
                      />
                    </div>

                    <div className="mt-2 flex items-center justify-between font-mono text-xs text-text-muted">
                      <span>
                        Сейчас:{' '}
                        <strong className="text-text-secondary">
                          {item.currentValue != null
                            ? `${item.currentValue} ${item.goal.unit}`
                            : '—'}
                        </strong>
                      </span>
                      <span>
                        {item.isAchieved
                          ? 'Выполнено'
                          : `Осталось ${item.remaining} ${item.goal.unit}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: HISTORY (By Workouts or By Exercise) */}
      {subTab === 'history' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-border-muted bg-surface p-1 md:max-w-sm">
            <button
              type="button"
              onClick={() => setHistoryMode('workouts')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors ${
                historyMode === 'workouts'
                  ? 'bg-surface-hover text-text-primary shadow-sm'
                  : 'text-text-muted hover:text-text-secondary'
              }`}
            >
              <Dumbbell className="h-3.5 w-3.5" />
              По тренировкам
            </button>
            <button
              type="button"
              onClick={() => setHistoryMode('exercises')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors ${
                historyMode === 'exercises'
                  ? 'bg-surface-hover text-text-primary shadow-sm'
                  : 'text-text-muted hover:text-text-secondary'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              По упражнениям
            </button>
          </div>

          {historyMode === 'workouts' ? (
            <>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-faint" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => {
                      setHistorySearch(e.target.value);
                      setVisibleCount(HISTORY_PAGE_SIZE);
                    }}
                    placeholder="Поиск по дате, дню, упражнениям..."
                    className="h-11 w-full rounded-xl border border-border-subtle bg-surface pl-9 pr-3 text-sm text-text-primary placeholder:text-text-faint"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const today = getTodayIsoDate();
                    setRetroDate(today);
                    setRetroDayId(programDays[0]?.id ?? '');
                    setRetroAttachToCycle(isDateInActiveWeek(today, activeCycle));
                    setRetroOpen(true);
                  }}
                  aria-label="Добавить прошлую тренировку"
                  title="Записать задним числом"
                  className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border-subtle bg-surface px-3 text-xs font-medium text-sky-400 hover:bg-surface-hover active:scale-95"
                >
                  <CalendarPlus className="h-4 w-4" />
                  Записать
                </button>
              </div>

              {paginatedWorkouts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-faint">
                  Записей пока нет
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:gap-2.5">
                    {paginatedWorkouts.map((w) => {
                      const workingCount = countSessionWorkingSets(w.sets);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => setInspectingWorkoutId(w.id)}
                          className="flex min-h-[58px] w-full items-center justify-between gap-3 rounded-2xl border border-border-muted bg-surface px-3.5 py-2.5 text-left hover:bg-surface-hover active:scale-[0.99]"
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            <Dumbbell className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium text-text-primary">
                                {w.programDayName}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
                                <span>{formatRuDate(w.date, true)}</span>
                                <span>· {workingCount} раб. подх.</span>
                                {w.weekName && <span>· {w.weekName}</span>}
                              </div>
                            </div>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-text-faint" />
                        </button>
                      );
                    })}
                  </div>

                  {filteredWorkouts.length > visibleCount && (
                    <button
                      type="button"
                      onClick={() => setVisibleCount((n) => n + HISTORY_PAGE_SIZE)}
                      className="min-h-[46px] w-full rounded-xl border border-border-subtle bg-surface text-xs font-medium text-sky-400 hover:bg-surface-hover"
                    >
                      Показать ещё ({filteredWorkouts.length - visibleCount})
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              {selectedHistoryExercise ? (
                <>
                  <select
                    value={selectedHistoryExercise.id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setHistoryExerciseId(nextId);
                      if (exercisesById.has(nextId)) {
                        setSelectedExerciseId(nextId);
                      }
                    }}
                    aria-label="Выбор упражнения для истории подходов"
                    className="h-11 w-full rounded-xl border border-border-subtle bg-surface px-3 text-sm font-medium text-text-primary md:max-w-md"
                  >
                    {exercises.map((ex) => {
                      const count = sessionCountByExerciseId.get(ex.id) ?? 0;
                      return (
                        <option key={ex.id} value={ex.id}>
                          {ex.name} ({count} трен.)
                        </option>
                      );
                    })}
                    {deletedHistoryExercises.length > 0 && (
                      <optgroup label="Удалённые из каталога">
                        {deletedHistoryExercises.map((ex) => {
                          const count = sessionCountByExerciseId.get(ex.id) ?? 0;
                          return (
                            <option key={ex.id} value={ex.id}>
                              {ex.name} ({count} трен.)
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                  </select>

                  <ExerciseHistoryView
                    key={selectedHistoryExercise.id}
                    exercise={selectedHistoryExercise}
                    sessions={completedWorkouts}
                    fallbackBodyweightKg={settings?.bodyweightKg ?? 85}
                    onOpenSession={(id) => setInspectingWorkoutId(id)}
                  />
                </>
              ) : (
                <div className="rounded-2xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-faint">
                  Упражнений пока нет
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <GoalEditorSheet
        open={goalSheetOpen}
        initialGoal={editingGoal}
        exercises={exercises}
        onClose={() => {
          setGoalSheetOpen(false);
          setEditingGoal(null);
        }}
        onSave={handleSaveGoal}
        onDelete={handleDeleteGoal}
      />

      <BottomSheet
        open={retroOpen}
        onClose={() => setRetroOpen(false)}
        title="Записать прошлую тренировку"
      >
        <form onSubmit={handleCreateRetroWorkout} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Дата
            </label>
            <input
              type="date"
              required
              value={retroDate}
              onChange={(e) => {
                const nextDate = e.target.value;
                setRetroDate(nextDate);
                setRetroAttachToCycle(isDateInActiveWeek(nextDate, activeCycle));
              }}
              className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              День программы
            </label>
            <select
              value={retroDayId}
              onChange={(e) => setRetroDayId(e.target.value)}
              className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary"
            >
              <option value="">Свободная тренировка</option>
              {programDays.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {activeCycle && activeCycle.weeks[activeCycle.activeWeekIndex] && (
            <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border-muted bg-bg-elevated px-3 py-2 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-text-primary">
                  Привязать к текущей неделе цикла
                </div>
                <div className="text-[11px] text-text-muted">
                  Цикл #{activeCycle.cycleNumber} · Н{activeCycle.activeWeekIndex + 1} (
                  {activeCycle.weeks[activeCycle.activeWeekIndex].name})
                </div>
              </div>
              <input
                type="checkbox"
                checked={retroAttachToCycle}
                onChange={(e) => setRetroAttachToCycle(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-sky-400"
              />
            </label>
          )}

          <button
            type="submit"
            className="min-h-[48px] w-full rounded-xl bg-btn-primary-bg text-sm font-semibold text-btn-primary-text"
          >
            Создать и заполнить подходы
          </button>
        </form>
      </BottomSheet>

      <ExerciseHistorySheet
        open={exerciseHistorySheetOpen}
        exercise={activeExercise}
        sessions={completedWorkouts}
        fallbackBodyweightKg={settings?.bodyweightKg ?? 85}
        initialTag={activeTagId ?? 'all'}
        initialPeriod={chartPeriod}
        onClose={() => setExerciseHistorySheetOpen(false)}
        onOpenSession={(id) => setInspectingWorkoutId(id)}
      />

      <WorkoutDetailSheet
        session={inspectingWorkout}
        exercisesById={exercisesById}
        allExercises={exercises}
        globalRoundingStep={settings?.globalRoundingStep ?? 2.5}
        onClose={() => setInspectingWorkoutId(null)}
        onPatchSession={async (id, updater) => {
          try {
            return await patchWorkoutSafely(id, updater);
          } catch {
            onNotify('Ошибка обновления', 'error');
            return false;
          }
        }}
        onDeleteSession={async (id) => {
          try {
            await db.workouts.delete(id);
            onNotify('Тренировка удалена', 'info');
          } catch {
            onNotify('Ошибка удаления', 'error');
          }
        }}
        onNotify={onNotify}
      />
    </div>
  );
}
