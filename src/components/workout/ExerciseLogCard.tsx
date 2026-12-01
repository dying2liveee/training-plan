import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  formatRir,
  type Exercise,
  type Hand,
  type HandScope,
  type WorkoutSession,
  type WorkoutSet,
} from '../../types/domain';
import { calculateSetE1RM } from '../../domain/e1rm';
import { formatWeight, type ExercisePrescription } from '../../domain/periodization';
import {
  countExerciseWorkingSets,
  formatRuDate,
  getLastLoggedWeightAndReps,
  getPreviousExerciseResult,
} from '../../domain/analytics';
import { BottomSheet } from '../common/BottomSheet';
import { ConfirmSheet } from '../common/ConfirmSheet';
import { SetEditorForm, type SetDraft } from './SetEditorForm';

interface ExerciseLogCardProps {
  exercise: Exercise;
  index: number;
  totalExercises: number;
  session: WorkoutSession;
  allSessions: WorkoutSession[];
  prescription: ExercisePrescription | null;
  globalRoundingStep: number;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onAddSet: (hand: HandScope, draft: SetDraft, applyToBothHands?: boolean) => void;
  onUpdateSet: (setId: string, draft: SetDraft) => void;
  onDeleteSet: (setId: string) => void;
  onRemoveExercise?: () => void;
}

export function ExerciseLogCard({
  exercise,
  index,
  totalExercises,
  session,
  allSessions,
  prescription,
  globalRoundingStep,
  onMoveUp,
  onMoveDown,
  onAddSet,
  onUpdateSet,
  onDeleteSet,
  onRemoveExercise,
}: ExerciseLogCardProps) {
  const isUnilateral = exercise.laterality === 'unilateral';
  const [selectedHand, setSelectedHand] = useState<Hand>('right');
  const [collapsed, setCollapsed] = useState(false);
  const [editingSet, setEditingSet] = useState<WorkoutSet | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [externalFill, setExternalFill] = useState<{
    token: number;
    draft: SetDraft;
  } | null>(null);

  const activeHandScope: HandScope = isUnilateral ? selectedHand : 'both';

  const exerciseSets = useMemo(
    () => session.sets.filter((s) => s.exerciseId === exercise.id),
    [session.sets, exercise.id],
  );

  const visibleSets = useMemo(
    () => exerciseSets.filter((s) => s.hand === activeHandScope),
    [exerciseSets, activeHandScope],
  );

  const rightWorkingCount = useMemo(
    () => exerciseSets.filter((s) => s.hand === 'right' && !s.tags.warmup).length,
    [exerciseSets],
  );
  const leftWorkingCount = useMemo(
    () => exerciseSets.filter((s) => s.hand === 'left' && !s.tags.warmup).length,
    [exerciseSets],
  );
  const bothWorkingCount = useMemo(
    () => exerciseSets.filter((s) => s.hand === 'both' && !s.tags.warmup).length,
    [exerciseSets],
  );
  const effectiveWorkingCount = useMemo(
    () => countExerciseWorkingSets(exerciseSets),
    [exerciseSets],
  );
  const lastLoggedDefaults = useMemo(
    () => getLastLoggedWeightAndReps(session.sets, exercise.id, activeHandScope),
    [session.sets, exercise.id, activeHandScope],
  );

  const activeHandPrescription = useMemo(() => {
    if (!prescription) return null;
    if (!isUnilateral) return prescription.both;
    return selectedHand === 'right' ? prescription.right : prescription.left;
  }, [prescription, isUnilateral, selectedHand]);

  const previousResult = useMemo(
    () => getPreviousExerciseResult(exercise, activeHandScope, allSessions, session.id),
    [exercise, activeHandScope, allSessions, session.id],
  );

  const roundingStep = exercise.customRoundingStep ?? globalRoundingStep;
  const targetSets = activeHandPrescription?.targetSets ?? 0;

  const handleTriggerAutofill = () => {
    if (!activeHandPrescription) return;
    setExternalFill({
      token: Date.now(),
      draft: {
        weight: activeHandPrescription.recommendedWeight ?? 0,
        reps: activeHandPrescription.suggestedReps,
        rir: activeHandPrescription.targetRir,
        tags: { strap: false, static: false, warmup: false },
      },
    });
  };

  let workingSeq = 0;

  return (
    <section className="overflow-hidden rounded-2xl border border-border-subtle bg-surface">
      {/* Header with Exercise Order Controls */}
      <div className="flex items-start justify-between gap-1 px-3.5 py-3">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
        >
          <div className="mt-0.5 text-text-muted">
            {collapsed ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronUp className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs font-semibold text-text-faint">
                {index + 1}.
              </span>
              <h3 className="text-[15px] font-semibold leading-snug text-text-primary">
                {exercise.name}
              </h3>
              {isUnilateral && (
                <span className="rounded-md bg-surface-hover px-1.5 py-0.5 text-[10px] font-semibold text-text-secondary">
                  П + Л
                </span>
              )}
            </div>

            <div className="mt-0.5 text-xs text-text-muted">
              {isUnilateral ? (
                <div className="flex flex-wrap items-center gap-x-1.5 font-mono">
                  <span className="whitespace-nowrap">
                    Раб. подходы: {effectiveWorkingCount}/{targetSets || '—'}
                  </span>
                  <span className="whitespace-nowrap text-text-faint">
                    (П: {rightWorkingCount} · Л: {leftWorkingCount})
                  </span>
                </div>
              ) : (
                <div className="font-mono">
                  Раб. подходы: {bothWorkingCount}/{targetSets || '—'}
                </div>
              )}
              {exercise.notes && (
                <p className="mt-0.5 truncate text-[11px] text-text-faint">
                  {exercise.notes}
                </p>
              )}
            </div>
          </div>
        </button>

        {/* Order & Remove Controls */}
        <div className="flex shrink-0 items-center">
          {onMoveUp && (
            <button
              type="button"
              disabled={index === 0}
              onClick={onMoveUp}
              aria-label="Переместить упражнение выше"
              className="flex h-11 w-10 items-center justify-center rounded-xl text-text-muted hover:bg-surface-hover hover:text-text-primary disabled:opacity-25 active:scale-95"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
          {onMoveDown && (
            <button
              type="button"
              disabled={index >= totalExercises - 1}
              onClick={onMoveDown}
              aria-label="Переместить упражнение ниже"
              className="flex h-11 w-10 items-center justify-center rounded-xl text-text-muted hover:bg-surface-hover hover:text-text-primary disabled:opacity-25 active:scale-95"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          )}
          {onRemoveExercise && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              aria-label="Убрать упражнение из тренировки"
              className="flex h-11 w-10 items-center justify-center rounded-xl text-text-faint hover:bg-surface-hover hover:text-rose-400 active:scale-95"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="space-y-3 border-t border-border-muted px-3.5 py-3">
          {/* Unilateral Hand Switcher */}
          {isUnilateral && (
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-bg-input p-1">
              {(
                [
                  { id: 'right', label: 'Правая', count: rightWorkingCount },
                  { id: 'left', label: 'Левая', count: leftWorkingCount },
                ] as const
              ).map(({ id, label, count }) => {
                const active = selectedHand === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSelectedHand(id);
                      setExternalFill(null);
                    }}
                    className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors active:scale-[0.98] ${
                      active
                        ? id === 'right'
                          ? 'bg-sky-500/20 text-sky-400 ring-1 ring-sky-500/40'
                          : 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
                        : 'text-text-muted hover:text-text-secondary'
                    }`}
                  >
                    <span>{label}</span>
                    <span className="rounded-md bg-black/15 px-1.5 py-0.5 font-mono text-xs">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Unified Plan + 1-Tap Autofill Box */}
          {activeHandPrescription && (
            <div className="space-y-1.5 rounded-xl border border-border-muted bg-bg-elevated p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-mono text-base font-bold text-text-primary">
                      {activeHandPrescription.hasWeight
                        ? activeHandPrescription.weightMin !==
                          activeHandPrescription.weightMax
                          ? `${formatWeight(
                              activeHandPrescription.weightMin,
                              exercise.includeBodyweight,
                            )}–${formatWeight(
                              activeHandPrescription.weightMax,
                              exercise.includeBodyweight,
                            )} кг`
                          : `${formatWeight(
                              activeHandPrescription.recommendedWeight,
                              exercise.includeBodyweight,
                            )} кг`
                        : 'Задайте 1ПМ'}
                    </span>
                    <span className="font-mono text-sm font-medium text-text-secondary">
                      {activeHandPrescription.targetSets}×
                      {activeHandPrescription.targetRepsMin ===
                      activeHandPrescription.targetRepsMax
                        ? activeHandPrescription.targetRepsMin
                        : `${activeHandPrescription.targetRepsMin}–${activeHandPrescription.targetRepsMax}`}
                      {activeHandPrescription.targetRir !== null
                        ? ` · RIR ${formatRir(activeHandPrescription.targetRir)}`
                        : ''}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-text-faint">
                    {activeHandPrescription.effectivePercentMin ===
                    activeHandPrescription.effectivePercentMax
                      ? `${activeHandPrescription.effectivePercentMin}%`
                      : `${activeHandPrescription.effectivePercentMin}–${activeHandPrescription.effectivePercentMax}%`}{' '}
                    от 1ПМ {activeHandPrescription.current1RM ?? '—'} кг
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleTriggerAutofill}
                  className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/15 px-3 text-xs font-semibold text-sky-400 active:scale-95"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Подставить
                </button>
              </div>

              {activeHandPrescription.isAssistedWeight &&
                activeHandPrescription.assistanceHint && (
                  <p className="text-[11px] text-sky-400">
                    {activeHandPrescription.assistanceHint}
                  </p>
                )}

              {activeHandPrescription.isStale1RM && (
                <p className="flex items-center gap-1 text-[11px] text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  1ПМ старше {activeHandPrescription.daysSinceLastValid} дн. — проверьте
                  веса.
                </p>
              )}

              {previousResult && (
                <div className="border-t border-border-muted pt-1.5 text-[11px] text-text-muted">
                  Прошлая ({formatRuDate(previousResult.date)}):{' '}
                  <span className="font-mono font-medium text-text-secondary">
                    {previousResult.topSetSummary}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Logged Sets List (Warmups marked 'Р', working sets numbered #1, #2...) */}
          {visibleSets.length > 0 && (
            <div className="space-y-1.5">
              {visibleSets.map((set) => {
                const isWarmup = set.tags.warmup;
                if (!isWarmup) workingSeq += 1;
                const badgeText = isWarmup ? 'Р' : `#${workingSeq}`;
                const e1rm = calculateSetE1RM(set, exercise, session.bodyweightKg);
                return (
                  <div
                    key={set.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 ${
                      isWarmup
                        ? 'border-border-muted bg-bg-elevated/60 text-text-muted'
                        : 'border-border-muted bg-surface-alt text-text-primary'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`w-6 font-mono text-xs ${
                            isWarmup ? 'text-text-faint' : 'text-text-muted'
                          }`}
                        >
                          {badgeText}
                        </span>
                        <span className="font-mono text-sm font-semibold">
                          {formatWeight(set.weight, exercise.includeBodyweight)} кг
                        </span>
                        <span className="font-mono text-sm text-text-secondary">
                          {set.tags.static ? `${set.reps}с` : `× ${set.reps}`}
                        </span>
                        {!isWarmup && set.rir !== null && (
                          <span className="rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[11px] text-sky-400">
                            RIR {formatRir(set.rir)}
                          </span>
                        )}
                        {isWarmup && (
                          <span className="text-[11px] text-text-faint">Разминка</span>
                        )}
                        {set.tags.strap && (
                          <span className="text-[11px] text-amber-400">Лямка</span>
                        )}
                        {set.tags.static && (
                          <span className="text-[11px] text-violet-400">Статика</span>
                        )}
                      </div>
                      {e1rm !== null && (
                        <div className="pl-8 font-mono text-[11px] text-emerald-400">
                          1ПМ: {e1rm} кг
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        onClick={() => setEditingSet(set)}
                        aria-label="Редактировать подход"
                        className="flex h-11 w-10 items-center justify-center rounded-xl text-text-muted hover:text-text-primary active:scale-95"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSet(set.id)}
                        aria-label="Удалить подход"
                        className="flex h-11 w-10 items-center justify-center rounded-xl text-text-muted hover:text-rose-400 active:scale-95"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Set Input Form */}
          <SetEditorForm
            key={`${exercise.id}-${activeHandScope}`}
            exercise={exercise}
            hand={activeHandScope}
            roundingStep={roundingStep}
            bodyweightKg={session.bodyweightKg}
            defaultValues={lastLoggedDefaults}
            allowDuplicateToOtherHand={isUnilateral}
            externalFill={externalFill}
            onSubmit={(draft, opts) =>
              onAddSet(activeHandScope, draft, opts?.applyToBothHands)
            }
          />
        </div>
      )}

      {/* Edit Existing Set Sheet */}
      <BottomSheet
        open={editingSet !== null}
        onClose={() => setEditingSet(null)}
        title="Редактировать подход"
        subtitle={`${exercise.name}${
          isUnilateral
            ? editingSet?.hand === 'right'
              ? ' · Правая рука'
              : ' · Левая рука'
            : ''
        }`}
      >
        {editingSet && (
          <SetEditorForm
            exercise={exercise}
            hand={editingSet.hand}
            roundingStep={roundingStep}
            bodyweightKg={editingSet.bodyweightKg ?? session.bodyweightKg}
            initialValues={{
              weight: editingSet.weight,
              reps: editingSet.reps,
              rir: editingSet.rir,
              tags: editingSet.tags,
            }}
            submitLabel="Сохранить"
            onCancel={() => setEditingSet(null)}
            onSubmit={(draft) => {
              onUpdateSet(editingSet.id, draft);
              setEditingSet(null);
            }}
          />
        )}
      </BottomSheet>

      <ConfirmSheet
        open={confirmRemove}
        title="Убрать упражнение?"
        description={
          exerciseSets.length > 0
            ? `Будут удалены «${exercise.name}» и все записанные подходы в этой сессии.`
            : `Убрать «${exercise.name}» из текущей тренировки?`
        }
        confirmLabel="Убрать"
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => {
          setConfirmRemove(false);
          onRemoveExercise?.();
        }}
      />
    </section>
  );
}
