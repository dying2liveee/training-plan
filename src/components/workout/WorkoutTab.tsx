import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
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
import {
  buildBodyweightUpdatePatch,
  createId,
  db,
  patchWorkoutSafely,
} from '../../db/database';
import { clearDemoRecordsOnly, resetToDemoData } from '../../db/seed';
import {
  countExerciseWorkingSets,
  countSessionWorkingSets,
  formatRuDate,
  getTodayIsoDate,
} from '../../domain/analytics';
import {
  calculateExercisePrescription,
  formatWeight,
  type ExercisePrescription,
} from '../../domain/periodization';
import type { AppDataState } from '../../hooks/useAppData';
import { useDebouncedCallback } from '../../hooks/useDebouncedCallback';
import {
  formatRir,
  type HandScope,
  type ProgramDay,
  type WorkoutSession,
  type WorkoutSet,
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
  const [confirmLoadDemo, setConfirmLoadDemo] = useState(false);
  const [confirmRemoveDeletedExId, setConfirmRemoveDeletedExId] = useState<string | null>(
    null,
  );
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
    snapshotsByExerciseId,
    prescriptionsByExerciseId,
  } = data;

  const [sessionNotesDraft, setSessionNotesDraft] = useState('');

  useEffect(() => {
    setSessionNotesDraft(activeWorkout?.notes ?? '');
    setShowSessionMeta(false);
  }, [activeWorkout?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const debouncedSaveNotes = useDebouncedCallback(
    async (workoutId: string, nextNotes: string) => {
      try {
        await patchWorkoutSafely(workoutId, () => ({ notes: nextNotes }));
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

  // Recalculate working-weight prescriptions against the active session's bodyweightKg
  // whenever the user overrides bodyweight for today's workout.
  const activePrescriptionsByExerciseId = useMemo(() => {
    if (
      !activeWorkout ||
      !activeCycle ||
      !settings ||
      activeWorkout.bodyweightKg === settings.bodyweightKg
    ) {
      return prescriptionsByExerciseId;
    }
    const map = new Map<string, ExercisePrescription>();
    const sessionSettings = {
      globalRoundingStep: settings.globalRoundingStep,
      bodyweightKg: activeWorkout.bodyweightKg,
    };
    for (const exId of activeWorkout.exerciseIds) {
      const ex = exercisesById.get(exId);
      const snap = snapshotsByExerciseId.get(exId);
      if (!ex || !snap) continue;
      map.set(
        exId,
        calculateExercisePrescription(ex, snap, activeCycle, sessionSettings),
      );
    }
    return map;
  }, [
    activeWorkout,
    activeCycle,
    settings,
    prescriptionsByExerciseId,
    exercisesById,
    snapshotsByExerciseId,
  ]);

  // Keep only catalog exercises and deleted exercises that already have logged sets in this session
  const activeExerciseIds = useMemo(() => {
    if (!activeWorkout) return [];
    const setExIds = new Set(activeWorkout.sets.map((s) => s.exerciseId));
    const seen = new Set<string>();
    for (const id of activeWorkout.exerciseIds) {
      if (exercisesById.has(id) || setExIds.has(id)) {
        seen.add(id);
      }
    }
    for (const s of activeWorkout.sets) {
      seen.add(s.exerciseId);
    }
    return Array.from(seen);
  }, [activeWorkout, exercisesById]);

  const safePatchWorkout = async (
    workoutId: string,
    updater: (current: WorkoutSession) => Partial<WorkoutSession> | null,
  ): Promise<boolean> => {
    try {
      return await patchWorkoutSafely(workoutId, updater);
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

    await safePatchWorkout(activeWorkout.id, (current) => {
      const newSets: WorkoutSet[] = handsToLog.map((targetHand, idx) => ({
        id: createId('set'),
        exerciseId,
        exerciseNameSnapshot: ex?.name,
        hand: targetHand,
        weight: draft.weight,
        reps: draft.reps,
        rir: draft.rir,
        isWarmup: draft.isWarmup,
        tagId: draft.tagId,
        tagNameSnapshot: draft.tagNameSnapshot,
        isStatic: draft.isStatic,
        bodyweightKg: ex?.includeBodyweight ? current.bodyweightKg : undefined,
        loggedAt: now + idx,
      }));
      return { sets: [...current.sets, ...newSets] };
    });
  };

  const handleUpdateSet = async (setId: string, draft: SetDraft) => {
    if (!activeWorkout) return;
    const ok = await safePatchWorkout(activeWorkout.id, (current) => ({
      sets: current.sets.map((s) =>
        s.id === setId
          ? {
              ...s,
              weight: draft.weight,
              reps: draft.reps,
              rir: draft.rir,
              isWarmup: draft.isWarmup,
              tagId: draft.tagId,
              tagNameSnapshot: draft.tagNameSnapshot,
              isStatic: draft.isStatic,
            }
          : s,
      ),
    }));
    if (ok) {
      onNotify('Подход обновлён', 'success');
    }
  };

  const handleDeleteSet = async (setId: string) => {
    if (!activeWorkout) return;
    const workoutId = activeWorkout.id;
    const removed: { set: WorkoutSet | null; index: number } = {
      set: null,
      index: -1,
    };
    const ok = await safePatchWorkout(workoutId, (current) => {
      const idx = current.sets.findIndex((s) => s.id === setId);
      if (idx === -1) return null;
      removed.index = idx;
      removed.set = current.sets[idx];
      return { sets: current.sets.filter((s) => s.id !== setId) };
    });
    const setToRestore = removed.set;
    if (ok && setToRestore) {
      const restoreIdx = removed.index;
      onNotify('Подход удалён', 'info', {
        label: 'Отменить',
        onClick: () => {
          void safePatchWorkout(workoutId, (current) => {
            if (current.sets.some((s) => s.id === setToRestore.id)) return null;
            const nextSets = [...current.sets];
            nextSets.splice(Math.min(restoreIdx, nextSets.length), 0, setToRestore);
            return { sets: nextSets };
          });
        },
      });
    }
  };

  const handleAddExerciseToActive = async (exerciseId: string) => {
    if (!activeWorkout) return;
    await safePatchWorkout(activeWorkout.id, (current) =>
      current.exerciseIds.includes(exerciseId)
        ? null
        : { exerciseIds: [...current.exerciseIds, exerciseId] },
    );
    setAddExerciseOpen(false);
  };

  const handleMoveExerciseInActive = async (fromIdx: number, toIdx: number) => {
    if (!activeWorkout) return;
    await safePatchWorkout(activeWorkout.id, (current) => {
      const setExIds = new Set(current.sets.map((s) => s.exerciseId));
      const seen = new Set<string>();
      for (const id of current.exerciseIds) {
        if (exercisesById.has(id) || setExIds.has(id)) {
          seen.add(id);
        }
      }
      for (const s of current.sets) {
        seen.add(s.exerciseId);
      }
      const nextIds = Array.from(seen);
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= nextIds.length ||
        toIdx >= nextIds.length
      ) {
        return null;
      }
      const [moved] = nextIds.splice(fromIdx, 1);
      nextIds.splice(toIdx, 0, moved);
      return { exerciseIds: nextIds };
    });
  };

  const handleRemoveExerciseFromActive = async (exerciseId: string) => {
    if (!activeWorkout) return;
    const workoutId = activeWorkout.id;
    let removedIdx = -1;
    let removedSets: WorkoutSet[] = [];
    const ok = await safePatchWorkout(workoutId, (current) => {
      removedIdx = current.exerciseIds.indexOf(exerciseId);
      removedSets = current.sets.filter((s) => s.exerciseId === exerciseId);
      if (removedIdx === -1 && removedSets.length === 0) return null;
      return {
        exerciseIds: current.exerciseIds.filter((id) => id !== exerciseId),
        sets: current.sets.filter((s) => s.exerciseId !== exerciseId),
      };
    });
    if (ok) {
      const setsToRestore = removedSets;
      const restoreIdx = removedIdx;
      onNotify('Упражнение убрано', 'info', {
        label: 'Отменить',
        onClick: () => {
          void safePatchWorkout(workoutId, (current) => {
            const nextIds = [...current.exerciseIds];
            if (!nextIds.includes(exerciseId)) {
              const targetIdx =
                restoreIdx >= 0 ? Math.min(restoreIdx, nextIds.length) : nextIds.length;
              nextIds.splice(targetIdx, 0, exerciseId);
            }
            const existingSetIds = new Set(current.sets.map((s) => s.id));
            const missingSets = setsToRestore.filter((s) => !existingSetIds.has(s.id));
            const nextSets = [...current.sets, ...missingSets].sort(
              (a, b) => a.loggedAt - b.loggedAt,
            );
            return { exerciseIds: nextIds, sets: nextSets };
          });
        },
      });
    }
  };

  const handleFinishWorkout = async () => {
    if (!activeWorkout) return;
    debouncedSaveNotes.cancel();
    const ok = await safePatchWorkout(activeWorkout.id, () => ({
      notes: sessionNotesDraft,
      finishedAt: Date.now(),
    }));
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
      (ex) => !activeExerciseIds.includes(ex.id),
    );
    const pendingDeleteExSets = confirmRemoveDeletedExId
      ? activeWorkout.sets.filter((s) => s.exerciseId === confirmRemoveDeletedExId)
      : [];
    const pendingDeleteExName =
      pendingDeleteExSets.find((s) => s.exerciseNameSnapshot)?.exerciseNameSnapshot ??
      'Удалённое упражнение';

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
                      void safePatchWorkout(activeWorkout.id, (current) =>
                        buildBodyweightUpdatePatch(current, bw, exercisesById),
                      );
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
                  debouncedSaveNotes.run(activeWorkout.id, val);
                }}
                placeholder="Заметка к сессии..."
                className="h-11 rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary placeholder:text-text-faint sm:col-span-2"
              />
            </div>
          )}
        </div>

        {/* Exercise Cards with Reordering (1 col on iPhone 13, 2 cols on PC) */}
        {activeExerciseIds.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border-subtle bg-surface-alt p-6 text-center text-sm text-text-muted">
            Добавьте упражнения в эту тренировку
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start lg:gap-4">
            {activeExerciseIds.map((exId, idx) => {
              const ex = exercisesById.get(exId);
              if (!ex) {
                const deletedSets = activeWorkout.sets.filter(
                  (s) => s.exerciseId === exId,
                );
                const fallbackName =
                  deletedSets.find((s) => s.exerciseNameSnapshot)
                    ?.exerciseNameSnapshot ?? 'Удалённое упражнение';
                const deletedWorkCount = countExerciseWorkingSets(deletedSets);
                const workSeqByHand: Record<HandScope, number> = {
                  both: 0,
                  right: 0,
                  left: 0,
                };
                return (
                  <section
                    key={exId}
                    className="overflow-hidden rounded-2xl border border-border-subtle bg-surface"
                  >
                    <div className="flex items-start justify-between gap-1 px-3.5 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-text-faint">
                            {idx + 1}.
                          </span>
                          <h3 className="text-[15px] font-semibold leading-snug text-text-primary">
                            {fallbackName}
                          </h3>
                          <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                            Удалено
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-text-muted">
                          Раб. подходы: {deletedWorkCount}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveExerciseInActive(idx, idx - 1)}
                          aria-label="Переместить упражнение выше"
                          className="flex h-11 w-10 items-center justify-center rounded-xl text-text-muted hover:bg-surface-hover hover:text-text-primary disabled:opacity-25 active:scale-95"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx >= activeExerciseIds.length - 1}
                          onClick={() => handleMoveExerciseInActive(idx, idx + 1)}
                          aria-label="Переместить упражнение ниже"
                          className="flex h-11 w-10 items-center justify-center rounded-xl text-text-muted hover:bg-surface-hover hover:text-text-primary disabled:opacity-25 active:scale-95"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveDeletedExId(exId)}
                          aria-label="Убрать упражнение из тренировки"
                          className="flex h-11 w-10 items-center justify-center rounded-xl text-text-faint hover:bg-surface-hover hover:text-rose-400 active:scale-95"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {deletedSets.length > 0 && (
                      <div className="space-y-1.5 border-t border-border-muted px-3.5 py-3">
                        {deletedSets.map((set) => {
                          if (!set.isWarmup) workSeqByHand[set.hand] += 1;
                          const badgeText = set.isWarmup
                            ? 'Р'
                            : `#${workSeqByHand[set.hand]}`;
                          return (
                            <div
                              key={set.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-border-muted bg-surface-alt px-3 py-1.5 text-text-primary"
                            >
                              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                                <span className="w-6 font-mono text-text-muted">
                                  {badgeText}
                                </span>
                                {set.hand !== 'both' && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                      set.hand === 'right'
                                        ? 'bg-sky-500/20 text-sky-400'
                                        : 'bg-emerald-500/20 text-emerald-400'
                                    }`}
                                  >
                                    {set.hand === 'right' ? 'П' : 'Л'}
                                  </span>
                                )}
                                <span className="font-mono text-sm font-semibold">
                                  {formatWeight(set.weight, set.bodyweightKg != null)} кг
                                </span>
                                <span className="font-mono text-sm text-text-secondary">
                                  {set.isStatic ? `${set.reps}с` : `× ${set.reps}`}
                                </span>
                                {!set.isWarmup && set.rir !== null && (
                                  <span className="rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[11px] text-sky-400">
                                    RIR {formatRir(set.rir)}
                                  </span>
                                )}
                                {set.isWarmup && (
                                  <span className="text-[11px] text-text-faint">
                                    Разминка
                                  </span>
                                )}
                                {set.tagNameSnapshot && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                                      set.isStatic
                                        ? 'bg-violet-500/15 text-violet-400'
                                        : 'bg-amber-500/15 text-amber-400'
                                    }`}
                                  >
                                    {set.tagNameSnapshot}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleDeleteSet(set.id)}
                                aria-label="Удалить подход"
                                className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl text-text-muted hover:text-rose-400 active:scale-95"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              }
              return (
                <ExerciseLogCard
                  key={ex.id}
                  exercise={ex}
                  index={idx}
                  totalExercises={activeExerciseIds.length}
                  session={activeWorkout}
                  allSessions={completedWorkouts}
                  prescription={activePrescriptionsByExerciseId.get(ex.id) ?? null}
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

        <ConfirmSheet
          open={confirmRemoveDeletedExId !== null}
          title="Убрать упражнение?"
          description={`Будут удалены «${pendingDeleteExName}» и записанные подходы в этой сессии.`}
          confirmLabel="Убрать"
          onCancel={() => setConfirmRemoveDeletedExId(null)}
          onConfirm={() => {
            const targetId = confirmRemoveDeletedExId;
            setConfirmRemoveDeletedExId(null);
            if (targetId) {
              void handleRemoveExerciseFromActive(targetId);
            }
          }}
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
                <strong>Шаблон готов.</strong> Хотите заменить его на демо-набор с
                4-недельной историей, чтобы сразу увидеть графики?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmLoadDemo(true)}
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

      <ConfirmSheet
        open={confirmLoadDemo}
        title="Заменить данные на демо?"
        description="Текущие упражнения, дни, режимы, цели и настройки заменятся демо-шаблоном с историей."
        confirmLabel="Загрузить демо"
        destructive
        onCancel={() => setConfirmLoadDemo(false)}
        onConfirm={async () => {
          setConfirmLoadDemo(false);
          try {
            await resetToDemoData();
            onNotify('Загружены демо-данные', 'success');
          } catch {
            onNotify('Ошибка загрузки демо-данных', 'error');
          }
        }}
      />

      <WorkoutDetailSheet
        session={inspectingWorkout}
        exercisesById={exercisesById}
        allExercises={exercises}
        globalRoundingStep={settings?.globalRoundingStep ?? 2.5}
        onClose={() => setInspectingWorkoutId(null)}
        onPatchSession={(id, updater) => safePatchWorkout(id, updater)}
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
