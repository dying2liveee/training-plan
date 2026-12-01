import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  formatRir,
  type Exercise,
  type HandScope,
  type WorkoutSession,
  type WorkoutSet,
} from '../../types/domain';
import { calculateSetE1RM } from '../../domain/e1rm';
import { formatWeight } from '../../domain/periodization';
import {
  countExerciseWorkingSets,
  countSessionWorkingSets,
  formatRuDate,
  getLastLoggedWeightAndReps,
  isoDateToLocalTimestamp,
} from '../../domain/analytics';
import { useDebouncedCallback } from '../../hooks/useDebouncedCallback';
import { BottomSheet } from '../common/BottomSheet';
import { ConfirmSheet } from '../common/ConfirmSheet';
import { NumericInput } from '../common/NumericInput';
import { SetEditorForm, type SetDraft } from './SetEditorForm';

interface WorkoutDetailSheetProps {
  session: WorkoutSession | null;
  exercisesById: Map<string, Exercise>;
  allExercises: Exercise[];
  globalRoundingStep: number;
  onClose: () => void;
  onUpdateSession: (updated: WorkoutSession) => void;
  onDeleteSession: (sessionId: string) => void;
  onNotify?: (
    text: string,
    tone?: 'info' | 'success' | 'error',
    action?: { label: string; onClick: () => void },
  ) => void;
}

export function WorkoutDetailSheet({
  session,
  exercisesById,
  allExercises,
  globalRoundingStep,
  onClose,
  onUpdateSession,
  onDeleteSession,
  onNotify,
}: WorkoutDetailSheetProps) {
  const [editingSet, setEditingSet] = useState<WorkoutSet | null>(null);
  const [addingFor, setAddingFor] = useState<{
    exercise: Exercise;
    hand: HandScope;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showMeta, setShowMeta] = useState(false);

  const [titleDraft, setTitleDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');

  useEffect(() => {
    if (!session) return;
    setTitleDraft(session.programDayName);
    setNotesDraft(session.notes);
    setShowMeta(false);
  }, [session?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const debouncedMetaSave = useDebouncedCallback(
    (nextSession: WorkoutSession) => {
      onUpdateSession(nextSession);
    },
    300,
  );

  const groupedExerciseIds = useMemo(() => {
    if (!session) return [];
    const seen = new Set<string>(session.exerciseIds);
    for (const s of session.sets) seen.add(s.exerciseId);
    return Array.from(seen);
  }, [session]);

  if (!session) return null;

  // Count effective working sets (warmups excluded; unilateral R+L pair = 1 set)
  const workingSetsCount = countSessionWorkingSets(session.sets);

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    const prevDurMs =
      session.finishedAt && session.finishedAt > session.startedAt
        ? session.finishedAt - session.startedAt
        : 60 * 60 * 1000;
    const nextStarted = isoDateToLocalTimestamp(nextDate, session.startedAt, 18);
    onUpdateSession({
      ...session,
      date: nextDate,
      startedAt: nextStarted,
      finishedAt: session.finishedAt !== null ? nextStarted + prevDurMs : null,
    });
  };

  const handleMoveExercise = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= groupedExerciseIds.length) return;
    const nextOrder = [...groupedExerciseIds];
    const [moved] = nextOrder.splice(fromIdx, 1);
    nextOrder.splice(toIdx, 0, moved);
    onUpdateSession({ ...session, exerciseIds: nextOrder });
  };

  const handleUpdateSet = (setId: string, draft: SetDraft) => {
    const nextSets = session.sets.map((s) =>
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
    onUpdateSession({ ...session, sets: nextSets });
    setEditingSet(null);
  };

  const handleDeleteSet = (setId: string) => {
    const deleted = session.sets.find((s) => s.id === setId);
    const prevSets = session.sets;
    const nextSets = session.sets.filter((s) => s.id !== setId);
    onUpdateSession({ ...session, sets: nextSets });
    if (deleted && onNotify) {
      onNotify('Подход удалён', 'info', {
        label: 'Отменить',
        onClick: () => onUpdateSession({ ...session, sets: prevSets }),
      });
    }
  };

  const handleAddSet = (
    exercise: Exercise,
    hand: HandScope,
    draft: SetDraft,
    applyToBothHands = false,
  ) => {
    const now = Date.now();
    const handsToLog: HandScope[] =
      applyToBothHands && (hand === 'right' || hand === 'left')
        ? [hand, hand === 'right' ? 'left' : 'right']
        : [hand];

    const newSets: WorkoutSet[] = handsToLog.map((targetHand, idx) => ({
      id: `set-${now.toString(36)}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      exerciseId: exercise.id,
      exerciseNameSnapshot: exercise.name,
      hand: targetHand,
      weight: draft.weight,
      reps: draft.reps,
      rir: draft.rir,
      tags: { ...draft.tags },
      bodyweightKg: exercise.includeBodyweight ? session.bodyweightKg : undefined,
      loggedAt: now + idx,
    }));

    const nextIds = groupedExerciseIds.includes(exercise.id)
      ? groupedExerciseIds
      : [...groupedExerciseIds, exercise.id];
    onUpdateSession({
      ...session,
      exerciseIds: nextIds,
      sets: [...session.sets, ...newSets],
    });
    setAddingFor(null);
  };

  const editingExercise = editingSet
    ? exercisesById.get(editingSet.exerciseId)
    : undefined;

  return (
    <>
      <BottomSheet
        open={Boolean(session)}
        size="lg"
        onClose={() => {
          debouncedMetaSave.flush();
          setConfirmDelete(false);
          onClose();
        }}
        title={titleDraft || session.programDayName}
        subtitle={`${formatRuDate(session.date, true)} · ${workingSetsCount} раб. подх.`}
      >
        <div className="space-y-4">
          {/* Collapsible Metadata Editor */}
          <div className="overflow-hidden rounded-xl border border-border-muted bg-bg-elevated">
            <button
              type="button"
              onClick={() => setShowMeta((v) => !v)}
              className="flex min-h-[44px] w-full items-center justify-between px-3 text-xs font-medium text-text-muted hover:text-text-primary"
            >
              <span>
                Параметры и заметка ({formatRuDate(session.date)}, {session.bodyweightKg}{' '}
                кг)
              </span>
              {showMeta ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>

            {showMeta && (
              <div className="space-y-2.5 border-t border-border-muted p-3">
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTitleDraft(val);
                    debouncedMetaSave.run({
                      ...session,
                      programDayName: val.trim() || 'Тренировка',
                      notes: notesDraft,
                    });
                  }}
                  aria-label="Название тренировки"
                  placeholder="Название тренировки"
                  className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary"
                />

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-text-muted">Дата</label>
                    <input
                      type="date"
                      value={session.date}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-2.5 text-xs text-text-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-text-muted">
                      Вес тела (кг)
                    </label>
                    <NumericInput
                      value={session.bodyweightKg}
                      min={25}
                      max={250}
                      onCommit={(bw) =>
                        onUpdateSession({ ...session, bodyweightKg: bw })
                      }
                      ariaLabel="Вес тела на тренировке"
                      className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-2 text-center font-mono text-sm text-text-primary"
                    />
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={notesDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNotesDraft(val);
                    debouncedMetaSave.run({
                      ...session,
                      programDayName: titleDraft || session.programDayName,
                      notes: val,
                    });
                  }}
                  placeholder="Заметка к тренировке..."
                  className="w-full rounded-xl border border-border-subtle bg-bg-input p-2.5 text-sm text-text-primary placeholder:text-text-faint"
                />
              </div>
            )}
          </div>

          {/* Exercises & Sets (with Up/Down reorder buttons!) */}
          <div className="space-y-3">
            {groupedExerciseIds.map((exId, exIdx) => {
              const ex = exercisesById.get(exId);
              const sets = session.sets.filter((s) => s.exerciseId === exId);
              if (!ex && sets.length === 0) return null;
              const fallbackName =
                ex?.name ??
                sets.find((s) => s.exerciseNameSnapshot)?.exerciseNameSnapshot ??
                'Удалённое упражнение';
              const exWorkCount = countExerciseWorkingSets(sets);
              const exRightWork = sets.filter(
                (s) => s.hand === 'right' && !s.tags.warmup,
              ).length;
              const exLeftWork = sets.filter(
                (s) => s.hand === 'left' && !s.tags.warmup,
              ).length;
              const isUniEx =
                ex?.laterality === 'unilateral' || exRightWork > 0 || exLeftWork > 0;
              const workIdxByHand: Record<HandScope, number> = {
                both: 0,
                right: 0,
                left: 0,
              };

              return (
                <div
                  key={exId}
                  className="rounded-xl border border-border-muted bg-surface p-3"
                >
                  <div className="mb-2.5 space-y-1.5">
                    {/* Row 1: Full readable exercise name + Up/Down order controls */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
                        <span className="shrink-0 font-mono text-xs font-semibold text-text-faint">
                          {exIdx + 1}.
                        </span>
                        <span className="text-sm font-semibold leading-snug text-text-primary">
                          {fallbackName}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          disabled={exIdx === 0}
                          onClick={() => handleMoveExercise(exIdx, exIdx - 1)}
                          aria-label="Переместить упражнение выше"
                          className="flex h-11 w-10 items-center justify-center rounded-xl text-text-muted hover:bg-surface-hover hover:text-text-primary disabled:opacity-25 active:scale-95"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={exIdx >= groupedExerciseIds.length - 1}
                          onClick={() => handleMoveExercise(exIdx, exIdx + 1)}
                          aria-label="Переместить упражнение ниже"
                          className="flex h-11 w-10 items-center justify-center rounded-xl text-text-muted hover:bg-surface-hover hover:text-text-primary disabled:opacity-25 active:scale-95"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {/* Row 2: Working sets count + Add set buttons (44px+ touch targets) */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-text-muted">
                        Раб. подходов:{' '}
                        <strong className="font-mono text-text-secondary">
                          {exWorkCount}
                        </strong>
                        {isUniEx && (exRightWork > 0 || exLeftWork > 0) && (
                          <span className="ml-1.5 font-mono text-[11px] text-text-faint">
                            (П: {exRightWork} · Л: {exLeftWork})
                          </span>
                        )}
                      </span>

                      {ex && (
                        <div className="flex shrink-0 items-center gap-1.5">
                          {ex.laterality === 'unilateral' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setAddingFor({ exercise: ex, hand: 'right' })}
                                className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-border-subtle bg-surface-hover px-3 text-xs font-medium text-sky-400 active:scale-95"
                              >
                                <Plus className="h-3.5 w-3.5" />П
                              </button>
                              <button
                                type="button"
                                onClick={() => setAddingFor({ exercise: ex, hand: 'left' })}
                                className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-border-subtle bg-surface-hover px-3 text-xs font-medium text-emerald-400 active:scale-95"
                              >
                                <Plus className="h-3.5 w-3.5" />Л
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setAddingFor({ exercise: ex, hand: 'both' })}
                              className="flex min-h-[44px] items-center gap-1 rounded-xl border border-border-subtle bg-surface-hover px-3 text-xs font-medium text-text-primary active:scale-95"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Подход
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {sets.length === 0 ? (
                    <p className="text-xs text-text-faint">Нет записанных подходов</p>
                  ) : (
                    <div className="space-y-1.5">
                      {sets.map((s) => {
                        const isWarmup = s.tags.warmup;
                        if (!isWarmup) workIdxByHand[s.hand] += 1;
                        const displaySeq = workIdxByHand[s.hand];
                        const e1rm = ex
                          ? calculateSetE1RM(s, ex, session.bodyweightKg)
                          : null;
                        return (
                          <div
                            key={s.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border-muted bg-bg-input px-2.5 py-1.5"
                          >
                            <div className="min-w-0 flex-1 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="w-5 font-mono text-[11px] text-text-faint">
                                  {isWarmup ? 'Р' : `#${displaySeq}`}
                                </span>
                                {s.hand !== 'both' && (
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
                                <span className="font-mono font-semibold text-text-primary">
                                  {formatWeight(s.weight, ex?.includeBodyweight)} кг
                                </span>
                                <span className="font-mono text-text-secondary">
                                  {s.tags.static ? `${s.reps}с` : `× ${s.reps}`}
                                </span>
                                {!isWarmup && s.rir !== null && (
                                  <span className="font-mono text-sky-400">
                                    RIR {formatRir(s.rir)}
                                  </span>
                                )}
                                {s.tags.strap && (
                                  <span className="text-amber-400">Лямка</span>
                                )}
                                {s.tags.static && (
                                  <span className="text-violet-400">Статика</span>
                                )}
                                {isWarmup && (
                                  <span className="text-text-faint">Разминка</span>
                                )}
                              </div>
                              {e1rm !== null && (
                                <div className="mt-0.5 pl-6 font-mono text-[11px] text-emerald-400">
                                  1ПМ: {e1rm} кг
                                </div>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center">
                              {ex && (
                                <button
                                  type="button"
                                  onClick={() => setEditingSet(s)}
                                  aria-label="Редактировать"
                                  className="flex h-11 w-10 items-center justify-center rounded-lg text-text-muted hover:text-text-primary"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteSet(s.id)}
                                aria-label="Удалить"
                                className="flex h-11 w-10 items-center justify-center rounded-lg text-text-muted hover:text-rose-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {allExercises.length > groupedExerciseIds.length && (
            <select
              defaultValue=""
              aria-label="Добавить упражнение в запись"
              onChange={(e) => {
                const ex = exercisesById.get(e.target.value);
                if (ex) {
                  setAddingFor({
                    exercise: ex,
                    hand: ex.laterality === 'unilateral' ? 'right' : 'both',
                  });
                }
                e.target.value = '';
              }}
              className="h-11 w-full rounded-xl border border-dashed border-border-subtle bg-bg-input px-3 text-sm text-text-primary"
            >
              <option value="">+ Добавить упражнение в эту запись...</option>
              {allExercises
                .filter((ex) => !groupedExerciseIds.includes(ex.id))
                .map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name}
                  </option>
                ))}
            </select>
          )}

          <div className="border-t border-border-muted pt-3">
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs font-medium text-rose-400 active:scale-[0.99]"
            >
              <Trash2 className="h-4 w-4" />
              Удалить тренировку
            </button>
          </div>
        </div>
      </BottomSheet>

      <ConfirmSheet
        open={confirmDelete}
        title="Удалить тренировку?"
        description="Все подходы этой сессии будут удалены, а 1ПМ пересчитается автоматически."
        confirmLabel="Удалить"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          onDeleteSession(session.id);
          onClose();
        }}
      />

      <BottomSheet
        open={Boolean(editingSet && editingExercise)}
        onClose={() => setEditingSet(null)}
        title="Редактировать подход"
        subtitle={editingExercise?.name}
      >
        {editingSet && editingExercise && (
          <SetEditorForm
            exercise={editingExercise}
            hand={editingSet.hand}
            roundingStep={editingExercise.customRoundingStep ?? globalRoundingStep}
            bodyweightKg={editingSet.bodyweightKg ?? session.bodyweightKg}
            initialValues={{
              weight: editingSet.weight,
              reps: editingSet.reps,
              rir: editingSet.rir,
              tags: editingSet.tags,
            }}
            submitLabel="Сохранить"
            onCancel={() => setEditingSet(null)}
            onSubmit={(draft) => handleUpdateSet(editingSet.id, draft)}
          />
        )}
      </BottomSheet>

      <BottomSheet
        open={Boolean(addingFor)}
        onClose={() => setAddingFor(null)}
        title="Добавить подход"
        subtitle={
          addingFor
            ? `${addingFor.exercise.name}${
                addingFor.hand === 'right'
                  ? ' · Правая'
                  : addingFor.hand === 'left'
                    ? ' · Левая'
                    : ''
              }`
            : undefined
        }
      >
        {addingFor && (
          <SetEditorForm
            key={`add-${addingFor.exercise.id}-${addingFor.hand}`}
            exercise={addingFor.exercise}
            hand={addingFor.hand}
            roundingStep={addingFor.exercise.customRoundingStep ?? globalRoundingStep}
            bodyweightKg={session.bodyweightKg}
            defaultValues={getLastLoggedWeightAndReps(
              session.sets,
              addingFor.exercise.id,
              addingFor.hand,
            )}
            allowDuplicateToOtherHand={addingFor.exercise.laterality === 'unilateral'}
            submitLabel="Добавить"
            onCancel={() => setAddingFor(null)}
            onSubmit={(draft, opts) =>
              handleAddSet(
                addingFor.exercise,
                addingFor.hand,
                draft,
                opts?.applyToBothHands,
              )
            }
          />
        )}
      </BottomSheet>
    </>
  );
}
