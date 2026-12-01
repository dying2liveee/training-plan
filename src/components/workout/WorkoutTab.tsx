import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Dumbbell,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { createId, db } from '../../db/database';
import { clearDemoRecordsOnly, resetToDemoData } from '../../db/seed';
import {
  countSessionWorkingSets,
  formatRuDate,
  getTodayIsoDate,
} from '../../domain/analytics';
import type { AppDataState } from '../../hooks/useAppData';
import { useDebouncedCallback } from '../../hooks/useDebouncedCallback';
import type {
  HandScope,
  ProgramDay,
  WorkoutSession,
  WorkoutSet,
} from '../../types/domain';
import { BottomSheet } from '../common/BottomSheet';
import { ConfirmSheet } from '../common/ConfirmSheet';
import { NumericInput } from '../common/NumericInput';
import { ExerciseLogCard } from './ExerciseLogCard';
import type { SetDraft } from './SetEditorForm';
import { WorkoutDetailSheet } from './WorkoutDetailSheet';

interface WorkoutTabProps {
  data: AppDataState;
  onNotify: (
    text: string,
    tone?: 'info' | 'success' | 'error',
    action?: { label: string; onClick: () => void },
  ) => void;
}

function getCleanDayTitle(day: ProgramDay): string {
  const label = day.shortLabel.trim();
  const name = day.name.trim();
  if (!label) return name;
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = name.replace(new RegExp(`^${escaped}\\s*[·:\\-–—]?\\s*`, 'i'), '').trim();
  return stripped || name;
}

export function WorkoutTab({ data, onNotify }: WorkoutTabProps) {
  const [addExerciseOpen, setAddExerciseOpen] = useState(false);
  const [inspectingWorkoutId, setInspectingWorkoutId] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [showSessionMeta, setShowSessionMeta] = useState(false);

  const {
    activeWorkout,
    activeCycle,
    programDays,
    exercises,
    exercisesById,
    workouts,
    completedWorkouts,
    settings,
    hasDemoRecords,
    prescriptionsByExerciseId,
  } = data;

  const [sessionNotesDraft, setSessionNotesDraft] = useState('');

  useEffect(() => {
    setSessionNotesDraft(activeWorkout?.notes ?? '');
    setShowSessionMeta(false);
  }, [activeWorkout?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const debouncedSaveNotes = useDebouncedCallback(
    async (workout: WorkoutSession, nextNotes: string) => {
      try {
        await db.workouts.put({ ...workout, notes: nextNotes });
      } catch {
        onNotify('Ошибка сохранения заметки', 'error');
      }
    },
    300,
  );

  const currentWeek =
    activeCycle && activeCycle.weeks[activeCycle.activeWeekIndex]
      ? activeCycle.weeks[activeCycle.activeWeekIndex]
      : null;

  const inspectingWorkout = useMemo(
    () => workouts.find((w) => w.id === inspectingWorkoutId) ?? null,
    [workouts, inspectingWorkoutId],
  );

  const recentWorkouts = useMemo(
    () => [...completedWorkouts].sort((a, b) => b.startedAt - a.startedAt).slice(0, 5),
    [completedWorkouts],
  );

  const safePutWorkout = async (next: WorkoutSession): Promise<boolean> => {
    try {
      await db.workouts.put(next);
      return true;
    } catch {
      onNotify('Не удалось сохранить в БД', 'error');
      return false;
    }
  };

  const startWorkoutFromDay = async (day: ProgramDay | null) => {
    const session: WorkoutSession = {
      id: createId('wk'),
      date: getTodayIsoDate(),
      startedAt: Date.now(),
      finishedAt: null,
      programDayId: day?.id ?? null,
      programDayName: day?.name ?? 'Свободная тренировка',
      exerciseIds: day ? [...day.exerciseIds] : [],
      sets: [],
      cycleId: activeCycle?.id ?? null,
      cycleNumber: activeCycle?.cycleNumber ?? null,
      weekIndex: activeCycle?.activeWeekIndex ?? null,
      weekName: currentWeek?.name ?? null,
      weekPhase: currentWeek?.phase ?? null,
      bodyweightKg: settings?.bodyweightKg ?? 85,
      notes: '',
    };
    try {
      await db.workouts.add(session);
      onNotify('Тренировка начата', 'success');
    } catch {
      onNotify('Не удалось создать тренировку', 'error');
    }
  };

  const handleAddSet = async (
    exerciseId: string,
    hand: HandScope,
    draft: SetDraft,
    applyToBothHands = false,
  ) => {
    if (!activeWorkout) return;
    const ex = exercisesById.get(exerciseId);
    const now = Date.now();
    const handsToLog: HandScope[] =
      applyToBothHands && (hand === 'right' || hand === 'left')
        ? [hand, hand === 'right' ? 'left' : 'right']
        : [hand];

    const newSets: WorkoutSet[] = handsToLog.map((targetHand, idx) => ({
      id: createId('set'),
      exerciseId,
      exerciseNameSnapshot: ex?.name,
      hand: targetHand,
      weight: draft.weight,
      reps: draft.reps,
      rir: draft.rir,
      tags: { ...draft.tags },
      bodyweightKg: ex?.includeBodyweight ? activeWorkout.bodyweightKg : undefined,
      loggedAt: now + idx,
    }));

    await safePutWorkout({
      ...activeWorkout,
      notes: sessionNotesDraft,
      sets: [...activeWorkout.sets, ...newSets],
    });
  };

  const handleUpdateSet = async (setId: string, draft: SetDraft) => {
    if (!activeWorkout) return;
    const nextSets = activeWorkout.sets.map((s) =>
      s.id === setId
        ? {
            ...s,
            weight: draft.weight,
            reps: draft.reps,
            rir: draft.rir,
            tags: draft.tags,
          }
        : s,
    );
    if (await safePutWorkout({ ...activeWorkout, sets: nextSets })) {
      onNotify('Подход обновлён', 'success');
    }
  };

  const handleDeleteSet = async (setId: string) => {
    if (!activeWorkout) return;
    const previousWorkout = activeWorkout;
    const nextSets = activeWorkout.sets.filter((s) => s.id !== setId);
    if (await safePutWorkout({ ...activeWorkout, sets: nextSets })) {
      onNotify('Подход удалён', 'info', {
        label: 'Отменить',
        onClick: () => {
          void safePutWorkout(previousWorkout);
        },
      });
    }
  };

  const handleAddExerciseToActive = async (exerciseId: string) => {
    if (!activeWorkout) return;
    if (!activeWorkout.exerciseIds.includes(exerciseId)) {
      await safePutWorkout({
        ...activeWorkout,
        exerciseIds: [...activeWorkout.exerciseIds, exerciseId],
      });
    }
    setAddExerciseOpen(false);
  };

  const handleMoveExerciseInActive = async (fromIdx: number, toIdx: number) => {
    if (!activeWorkout) return;
    if (toIdx < 0 || toIdx >= activeWorkout.exerciseIds.length) return;
    const nextIds = [...activeWorkout.exerciseIds];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    await safePutWorkout({ ...activeWorkout, exerciseIds: nextIds });
  };

  const handleRemoveExerciseFromActive = async (exerciseId: string) => {
    if (!activeWorkout) return;
    const previousWorkout = activeWorkout;
    const ok = await safePutWorkout({
      ...activeWorkout,
      exerciseIds: activeWorkout.exerciseIds.filter((id) => id !== exerciseId),
      sets: activeWorkout.sets.filter((s) => s.exerciseId !== exerciseId),
    });
    if (ok) {
      onNotify('Упражнение убрано', 'info', {
        label: 'Отменить',
        onClick: () => {
          void safePutWorkout(previousWorkout);
        },
      });
    }
  };

  const handleFinishWorkout = async () => {
    if (!activeWorkout) return;
    debouncedSaveNotes.cancel();
    const ok = await safePutWorkout({
      ...activeWorkout,
      notes: sessionNotesDraft,
      finishedAt: Date.now(),
    });
    if (ok) {
      onNotify('Тренировка сохранена, 1ПМ обновлён', 'success');
    }
  };

  const handleCancelActiveWorkout = async () => {
    if (!activeWorkout) return;
    debouncedSaveNotes.cancel();
    try {
      await db.workouts.delete(activeWorkout.id);
      setConfirmCancel(false);
      onNotify('Тренировка отменена', 'info');
    } catch {
      onNotify('Ошибка удаления сессии', 'error');
    }
  };

  // --- ACTIVE WORKOUT VIEW ---
  if (activeWorkout) {
    const workingSetsCount = countSessionWorkingSets(activeWorkout.sets);
    const availableToAdd = exercises.filter(
      (ex) => !activeWorkout.exerciseIds.includes(ex.id),
    );

    return (
      <div className="space-y-3.5">
        {/* Clean Active Session Bar (no timer!) */}
        <div className="rounded-2xl border border-emerald-500/35 bg-surface p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span className="text-text-muted">
                  Раб. подходов: <strong className="text-text-primary">{workingSetsCount}</strong>
                </span>
              </div>
              <h2 className="mt-0.5 truncate text-base font-semibold text-text-primary">
                {activeWorkout.programDayName}
              </h2>
            </div>

            <button
              type="button"
              onClick={handleFinishWorkout}
              className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-sm font-semibold text-[#0B140F] active:scale-95"
            >
              <CheckCircle2 className="h-4 w-4" />
              Завершить
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowSessionMeta((v) => !v)}
            className="mt-1.5 flex min-h-[40px] items-center gap-1 text-xs text-text-muted hover:text-text-primary"
          >
            <span>Заметка и вес тела ({activeWorkout.bodyweightKg} кг)</span>
            {showSessionMeta ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showSessionMeta && (
            <div className="mt-2 grid grid-cols-1 gap-2 border-t border-border-muted pt-2.5 sm:grid-cols-3">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-bg-input px-3 py-1 sm:col-span-1">
                <span className="text-xs text-text-muted">Вес тела</span>
                <div className="flex items-center gap-1">
                  <NumericInput
                    value={activeWorkout.bodyweightKg}
                    min={25}
                    max={250}
                    onCommit={(bw) => {
                      void safePutWorkout({ ...activeWorkout, bodyweightKg: bw });
                    }}
                    ariaLabel="Собственный вес"
                    className="h-9 w-16 bg-transparent text-right font-mono text-sm font-semibold text-text-primary focus:outline-none"
                  />
                  <span className="text-xs text-text-faint">кг</span>
                </div>
              </div>

              <input
                type="text"
                value={sessionNotesDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setSessionNotesDraft(val);
                  debouncedSaveNotes.run(activeWorkout, val);
                }}
                placeholder="Заметка к сессии..."
                className="h-11 rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary placeholder:text-text-faint sm:col-span-2"
              />
            </div>
          )}
        </div>

        {/* Exercise Cards with Reordering (1 col on iPhone 13, 2 cols on PC) */}
        {activeWorkout.exerciseIds.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border-subtle bg-surface-alt p-6 text-center text-sm text-text-muted">
            Добавьте упражнения в эту тренировку
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start lg:gap-4">
            {activeWorkout.exerciseIds.map((exId, idx) => {
              const ex = exercisesById.get(exId);
              if (!ex) return null;
              return (
                <ExerciseLogCard
                  key={ex.id}
                  exercise={ex}
                  index={idx}
                  totalExercises={activeWorkout.exerciseIds.length}
                  session={activeWorkout}
                  allSessions={completedWorkouts}
                  prescription={prescriptionsByExerciseId.get(ex.id) ?? null}
                  globalRoundingStep={settings?.globalRoundingStep ?? 2.5}
                  onMoveUp={() => handleMoveExerciseInActive(idx, idx - 1)}
                  onMoveDown={() => handleMoveExerciseInActive(idx, idx + 1)}
                  onAddSet={(hand, draft, applyToBothHands) =>
                    handleAddSet(ex.id, hand, draft, applyToBothHands)
                  }
                  onUpdateSet={handleUpdateSet}
                  onDeleteSet={handleDeleteSet}
                  onRemoveExercise={() => handleRemoveExerciseFromActive(ex.id)}
                />
              );
            })}
          </div>
        )}

        {/* Bottom Actions (stacked on iPhone, clean action row on PC) */}
        <div className="flex flex-col gap-2 pt-1 md:flex-row md:items-center md:justify-between">
          <button
            type="button"
            onClick={() => setAddExerciseOpen(true)}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-hover active:scale-[0.99] md:w-auto"
          >
            <Plus className="h-4 w-4 text-sky-400" />
            Добавить упражнение
          </button>

          <div className="flex flex-col gap-2 md:flex-row-reverse md:items-center">
            <button
              type="button"
              onClick={handleFinishWorkout}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-[#0B140F] active:scale-[0.99] md:min-h-[48px] md:w-auto"
            >
              <CheckCircle2 className="h-4 w-4" />
              Завершить тренировку ({workingSetsCount} раб. подх.)
            </button>

            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs text-text-faint hover:text-rose-400 md:w-auto"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Отменить тренировку
            </button>
          </div>
        </div>

        <ConfirmSheet
          open={confirmCancel}
          title="Отменить тренировку?"
          description="Все подходы текущей незавершённой сессии будут удалены."
          confirmLabel="Удалить сессию"
          onCancel={() => setConfirmCancel(false)}
          onConfirm={handleCancelActiveWorkout}
        />

        <BottomSheet
          open={addExerciseOpen}
          onClose={() => setAddExerciseOpen(false)}
          title="Добавить упражнение"
        >
          {availableToAdd.length === 0 ? (
            <p className="py-4 text-center text-sm text-text-muted">
              Все упражнения из каталога уже в тренировке.
            </p>
          ) : (
            <div className="space-y-2">
              {availableToAdd.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => handleAddExerciseToActive(ex.id)}
                  className="flex min-h-[52px] w-full items-center justify-between rounded-xl border border-border-subtle bg-bg-elevated px-3.5 py-2.5 text-left hover:bg-surface-hover active:scale-[0.99]"
                >
                  <div>
                    <div className="text-sm font-medium text-text-primary">
                      {ex.name}
                    </div>
                    <div className="text-xs text-text-muted">
                      {ex.category} ·{' '}
                      {ex.laterality === 'unilateral' ? 'П + Л' : 'Двустороннее'}
                    </div>
                  </div>
                  <Plus className="h-4 w-4 text-sky-400" />
                </button>
              ))}
            </div>
          )}
        </BottomSheet>
      </div>
    );
  }

  // --- LAUNCHER VIEW (NO ACTIVE WORKOUT) ---
  const showOnboarding =
    !settings?.dismissedOnboarding && completedWorkouts.length === 0;

  return (
    <div className="space-y-4">
      {showOnboarding && (
        <div className="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-3.5">
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs text-text-primary">
                <strong>Шаблон готов.</strong> Хотите загрузить 4-недельную демо-историю,
                чтобы сразу увидеть графики?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await resetToDemoData();
                    onNotify('Загружена демо-история', 'success');
                  }}
                  className="min-h-[44px] rounded-xl bg-btn-primary-bg px-3 text-xs font-semibold text-btn-primary-text active:scale-95"
                >
                  Загрузить демо
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (settings) {
                      await db.settings.put({ ...settings, dismissedOnboarding: true });
                    }
                  }}
                  className="min-h-[44px] rounded-xl border border-border-subtle bg-surface px-3 text-xs font-medium text-text-muted active:scale-95"
                >
                  С чистого листа
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {hasDemoRecords && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs">
          <span className="text-amber-400">Показаны демо-данные</span>
          <button
            type="button"
            onClick={async () => {
              const removed = await clearDemoRecordsOnly();
              onNotify(`Убрано демо-записей: ${removed}`, 'info');
            }}
            className="min-h-[40px] shrink-0 rounded-lg border border-amber-500/40 bg-surface px-3 text-xs font-medium text-text-primary hover:bg-surface-hover active:scale-95"
          >
            Убрать демо
          </button>
        </div>
      )}

      {/* Adaptive 2-column layout on PC, clean vertical stack on iPhone 13 */}
      <div
        className={`grid grid-cols-1 gap-5 ${
          recentWorkouts.length > 0 ? 'lg:grid-cols-12 lg:items-start lg:gap-6' : ''
        }`}
      >
        {/* Program Days */}
        <section
          className={`space-y-2.5 ${recentWorkouts.length > 0 ? 'lg:col-span-7' : ''}`}
        >
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Тренировочные дни
            </h2>
            <button
              type="button"
              onClick={() => startWorkoutFromDay(null)}
              className="min-h-[44px] rounded-xl px-2.5 text-xs font-medium text-sky-400 hover:bg-sky-500/10"
            >
              + Свободная
            </button>
          </div>

          <div className="space-y-2.5">
            {programDays.map((day) => {
              const dayExercises = day.exerciseIds
                .map((id) => exercisesById.get(id))
                .filter(Boolean);
              const cleanTitle = getCleanDayTitle(day);
              return (
                <div
                  key={day.id}
                  className="rounded-2xl border border-border-subtle bg-surface p-3.5 transition-colors hover:border-border-subtle/80"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 whitespace-nowrap rounded-md bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-400">
                          {day.shortLabel}
                        </span>
                        <h3 className="truncate text-[15px] font-semibold text-text-primary">
                          {cleanTitle}
                        </h3>
                      </div>
                      <p className="mt-1.5 truncate text-xs text-text-muted">
                        {dayExercises.map((e) => e!.name).join(' · ') || 'Нет упражнений'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => startWorkoutFromDay(day)}
                      className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-btn-primary-bg px-3.5 text-xs font-semibold text-btn-primary-text hover:opacity-95 active:scale-95"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Начать
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Recent Workouts */}
        {recentWorkouts.length > 0 && (
          <section className="space-y-2.5 lg:col-span-5">
            <div className="flex min-h-[44px] items-center px-0.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                Недавние тренировки
              </h2>
            </div>
            <div className="space-y-2">
              {recentWorkouts.map((w) => {
                const workSets = countSessionWorkingSets(w.sets);
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setInspectingWorkoutId(w.id)}
                    className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border border-border-muted bg-surface-alt px-3.5 py-2 text-left hover:bg-surface-hover active:scale-[0.99]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Dumbbell className="h-4 w-4 shrink-0 text-sky-400" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-text-primary">
                          {w.programDayName}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
                          <span>{formatRuDate(w.date)}</span>
                          <span>· {workSets} раб. подх.</span>
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-text-faint" />
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <WorkoutDetailSheet
        session={inspectingWorkout}
        exercisesById={exercisesById}
        allExercises={exercises}
        globalRoundingStep={settings?.globalRoundingStep ?? 2.5}
        onClose={() => setInspectingWorkoutId(null)}
        onUpdateSession={async (updated) => {
          await safePutWorkout(updated);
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
