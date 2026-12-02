import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import {
  formatRir,
  getExerciseTags,
  isRirExcludedFrom1RM,
  RIR_OPTIONS,
  type Exercise,
  type HandScope,
  type WorkoutSet,
} from '../../types/domain';
import {
  calculateSetE1RM,
  getEffectiveWeight,
  isHighRepEstimate,
  MAX_ELIGIBLE_REFF,
} from '../../domain/e1rm';
import { formatWeight } from '../../domain/periodization';

export interface SetDraft {
  weight: number;
  reps: number;
  rir: number | null;
  isWarmup: boolean;
  tagId: string | null;
  tagNameSnapshot: string | null;
  isStatic: boolean;
}

export interface SetSubmitOptions {
  applyToBothHands?: boolean;
}

interface SetEditorFormProps {
  exercise: Exercise;
  hand: HandScope;
  roundingStep: number;
  bodyweightKg: number;
  initialValues?: SetDraft;
  /** Prefills weight & reps on initial mount (e.g. from the previous logged set) when initialValues is absent */
  defaultValues?: { weight: number; reps: number };
  /** Initial custom tag selection on mount when initialValues is absent (e.g. preserved when switching hands) */
  defaultTagId?: string | null;
  /** Shows the checkbox to duplicate this set to the opposite hand on unilateral exercises */
  allowDuplicateToOtherHand?: boolean;
  /** Incrementing token with draft values applied when user taps "Подставить" on the plan bar */
  externalFill?: { token: number; draft: SetDraft } | null;
  /** Called whenever the selected custom tag changes (so parent card can update plan & previous result live) */
  onTagChange?: (tagId: string | null) => void;
  submitLabel?: string;
  onSubmit: (draft: SetDraft, options?: SetSubmitOptions) => void;
  onCancel?: () => void;
}

const NUMERIC_RIR_OPTIONS: number[] = RIR_OPTIONS.filter(
  (opt): opt is number => opt !== null,
);

function parseStrictLocaleNumber(raw: string): number | null {
  const normalized = raw.replace(',', '.').trim();
  if (normalized === '') return null;
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

export function SetEditorForm({
  exercise,
  hand,
  roundingStep,
  bodyweightKg,
  initialValues,
  defaultValues,
  defaultTagId = null,
  allowDuplicateToOtherHand = false,
  externalFill,
  onTagChange,
  submitLabel = 'Записать подход',
  onSubmit,
  onCancel,
}: SetEditorFormProps) {
  const step = roundingStep > 0 ? roundingStep : 2.5;
  const exerciseTags = useMemo(() => getExerciseTags(exercise), [exercise]);

  const [weightStr, setWeightStr] = useState<string>(() => {
    if (initialValues) return String(initialValues.weight);
    if (defaultValues) return String(defaultValues.weight);
    return '';
  });
  const [repsStr, setRepsStr] = useState<string>(() => {
    if (initialValues) return String(initialValues.reps);
    if (defaultValues) return String(defaultValues.reps);
    return '';
  });
  const [isWarmup, setIsWarmup] = useState<boolean>(
    initialValues ? initialValues.isWarmup : false,
  );
  const [rir, setRir] = useState<number | null>(
    initialValues && !initialValues.isWarmup ? initialValues.rir : null,
  );
  const [tagId, setTagId] = useState<string | null>(() => {
    if (initialValues) return initialValues.tagId;
    if (defaultTagId && exerciseTags.some((t) => t.id === defaultTagId)) {
      return defaultTagId;
    }
    return null;
  });
  const [archivedTagSnapshot, setArchivedTagSnapshot] = useState<{
    id: string;
    name: string;
    isStatic: boolean;
  } | null>(() => {
    if (
      initialValues?.tagId &&
      !exerciseTags.some((t) => t.id === initialValues.tagId) &&
      initialValues.tagNameSnapshot
    ) {
      return {
        id: initialValues.tagId,
        name: initialValues.tagNameSnapshot,
        isStatic: initialValues.isStatic,
      };
    }
    return null;
  });
  const [applyToBothHands, setApplyToBothHands] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canDuplicateHand =
    allowDuplicateToOtherHand &&
    exercise.laterality === 'unilateral' &&
    (hand === 'right' || hand === 'left');

  const hasInitialValues = initialValues !== undefined;
  const initWeight = initialValues?.weight;
  const initReps = initialValues?.reps;
  const initRir = initialValues?.rir ?? null;
  const initWarmup = initialValues?.isWarmup ?? false;
  const initTagId = initialValues?.tagId ?? null;
  const initTagName = initialValues?.tagNameSnapshot ?? null;
  const initStatic = initialValues?.isStatic ?? false;

  useEffect(() => {
    if (!hasInitialValues) return;
    setWeightStr(String(initWeight));
    setRepsStr(String(initReps));
    setIsWarmup(initWarmup);
    setRir(initWarmup ? null : initRir);
    setTagId(initTagId);
    if (initTagId && !exerciseTags.some((t) => t.id === initTagId) && initTagName) {
      setArchivedTagSnapshot({
        id: initTagId,
        name: initTagName,
        isStatic: initStatic,
      });
    } else {
      setArchivedTagSnapshot(null);
    }
  }, [
    hasInitialValues,
    initWeight,
    initReps,
    initRir,
    initWarmup,
    initTagId,
    initTagName,
    initStatic,
    exerciseTags,
  ]);

  // If a selected tag was deleted from the exercise while adding a new set, reset cleanly to untagged
  useEffect(() => {
    if (hasInitialValues) return;
    if (tagId !== null && !exerciseTags.some((t) => t.id === tagId)) {
      setTagId(null);
      onTagChange?.(null);
    }
  }, [hasInitialValues, tagId, exerciseTags, onTagChange]);

  useEffect(() => {
    if (!externalFill) return;
    setWeightStr(String(externalFill.draft.weight));
    setRepsStr(String(externalFill.draft.reps));
    setIsWarmup(externalFill.draft.isWarmup);
    setRir(externalFill.draft.isWarmup ? null : externalFill.draft.rir);
    setTagId(externalFill.draft.tagId);
    setError(null);
  }, [externalFill]);

  const selectedTag = useMemo(
    () => (tagId ? exerciseTags.find((t) => t.id === tagId) ?? null : null),
    [exerciseTags, tagId],
  );

  const isStatic = selectedTag
    ? selectedTag.isStatic
    : archivedTagSnapshot && archivedTagSnapshot.id === tagId
      ? archivedTagSnapshot.isStatic
      : false;

  const selectedTagName = selectedTag
    ? selectedTag.name
    : archivedTagSnapshot && archivedTagSnapshot.id === tagId
      ? archivedTagSnapshot.name
      : null;

  const trimmedWeight = weightStr.trim();
  const parsedWeight = parseStrictLocaleNumber(weightStr);
  const isWeightValid =
    parsedWeight !== null || (exercise.includeBodyweight && trimmedWeight === '');
  const weightKg = parsedWeight ?? 0;
  const repsNum = Math.max(0, Math.round(parseStrictLocaleNumber(repsStr) ?? 0));

  const adjustWeight = (delta: number) => {
    const next = Number((weightKg + delta).toFixed(2));
    const clamped = exercise.includeBodyweight ? next : Math.max(0, next);
    setWeightStr(String(clamped));
    setError(null);
  };

  const adjustReps = (delta: number) => {
    const next = Math.max(1, repsNum + delta);
    setRepsStr(String(next));
    setError(null);
  };

  const handleSelectRir = (opt: number | null) => {
    setIsWarmup(false);
    setRir(opt);
  };

  const handleSelectWarmup = () => {
    setIsWarmup(true);
    setRir(null);
  };

  const handleToggleTag = (clickedTagId: string) => {
    const nextTagId = tagId === clickedTagId ? null : clickedTagId;
    setTagId(nextTagId);
    onTagChange?.(nextTagId);
  };

  const effectiveRir = isWarmup ? null : rir;

  const previewE1RM = useMemo(() => {
    if (!isWeightValid || repsNum <= 0) return null;
    const mockSet: WorkoutSet = {
      id: 'preview',
      exerciseId: exercise.id,
      hand,
      weight: weightKg,
      reps: repsNum,
      rir: effectiveRir,
      isWarmup,
      tagId,
      tagNameSnapshot: selectedTagName,
      isStatic,
      bodyweightKg,
      loggedAt: 0,
    };
    return calculateSetE1RM(mockSet, exercise, bodyweightKg);
  }, [
    isWeightValid,
    weightKg,
    repsNum,
    effectiveRir,
    isWarmup,
    tagId,
    selectedTagName,
    isStatic,
    exercise,
    hand,
    bodyweightKg,
  ]);

  const effectiveTotalWeightKg = getEffectiveWeight(
    weightKg,
    exercise.includeBodyweight,
    bodyweightKg,
  );

  const highRepWarning =
    !isRirExcludedFrom1RM(effectiveRir) &&
    !isStatic &&
    !isWarmup &&
    isHighRepEstimate(repsNum, effectiveRir);
  const exceedsMaxREff =
    !isRirExcludedFrom1RM(effectiveRir) &&
    !isStatic &&
    !isWarmup &&
    repsNum + (effectiveRir as number) > MAX_ELIGIBLE_REFF;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isWeightValid) {
      setError('Укажите корректный вес');
      return;
    }
    if (repsNum <= 0) {
      setError(
        isStatic ? 'Укажите длительность в секундах' : 'Укажите повторения',
      );
      return;
    }
    if (!exercise.includeBodyweight && weightKg < 0) {
      setError('Вес не может быть отрицательным');
      return;
    }
    if (exercise.includeBodyweight && effectiveTotalWeightKg <= 0) {
      setError('Общий вес (тело + доп. вес) должен быть больше 0');
      return;
    }
    setError(null);
    const payload: SetDraft = {
      weight: Number(weightKg.toFixed(2)),
      reps: repsNum,
      rir: effectiveRir,
      isWarmup,
      tagId,
      tagNameSnapshot: selectedTagName,
      isStatic,
    };
    if (canDuplicateHand && applyToBothHands) {
      onSubmit(payload, { applyToBothHands: true });
    } else {
      onSubmit(payload);
    }
  };

  const tagButtons = useMemo(() => {
    const list = exerciseTags.map((t) => ({
      id: t.id,
      name: t.name,
      isStatic: t.isStatic,
      archived: false,
    }));
    if (archivedTagSnapshot) {
      list.push({
        id: archivedTagSnapshot.id,
        name: archivedTagSnapshot.name,
        isStatic: archivedTagSnapshot.isStatic,
        archived: true,
      });
    }
    return list;
  }, [exerciseTags, archivedTagSnapshot]);

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {/* Side-by-side Weight & Reps — extra room for decimal Weight on 390px iPhone 13 */}
      <div className="grid grid-cols-[minmax(0,1.22fr)_minmax(0,1fr)] gap-2 sm:grid-cols-2 sm:gap-2.5">
        <div className="min-w-0 rounded-xl border border-border-muted bg-bg-elevated p-1.5 sm:p-2">
          <div className="mb-1.5 flex h-4 items-center justify-between px-0.5">
            <label className="truncate text-[11px] font-medium leading-none text-text-muted">
              {exercise.includeBodyweight ? 'Доп. вес (кг)' : 'Вес (кг)'}
            </label>
            <span className="shrink-0 font-mono text-[10px] leading-none text-text-faint">
              ±{step}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => adjustWeight(-step)}
              aria-label={`Уменьшить вес на ${step} кг`}
              className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-hover text-text-primary active:scale-95 sm:w-11"
            >
              <Minus className="h-4 w-4" />
            </button>
            <input
              type="text"
              inputMode="decimal"
              value={weightStr}
              onChange={(e) => {
                setWeightStr(e.target.value);
                setError(null);
              }}
              placeholder="0"
              aria-label="Вес"
              className="h-11 w-full min-w-0 flex-1 rounded-xl border border-border-subtle bg-bg-input px-1 text-center font-mono text-base font-semibold text-text-primary placeholder:text-text-faint focus:border-sky-500/60 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => adjustWeight(step)}
              aria-label={`Увеличить вес на ${step} кг`}
              className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-hover text-text-primary active:scale-95 sm:w-11"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          {exercise.includeBodyweight && (
            <div className="mt-1 text-center font-mono text-[10px] text-text-faint">
              Всего: {isWeightValid ? `${formatWeight(effectiveTotalWeightKg)} кг` : '—'}
            </div>
          )}
        </div>

        <div className="min-w-0 rounded-xl border border-border-muted bg-bg-elevated p-1.5 sm:p-2">
          <div className="mb-1.5 flex h-4 items-center justify-between px-0.5">
            <label className="truncate text-[11px] font-medium leading-none text-text-muted">
              {isStatic ? 'Секунды' : 'Повторения'}
            </label>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => adjustReps(-1)}
              aria-label="Уменьшить повторения"
              className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-hover text-text-primary active:scale-95 sm:w-11"
            >
              <Minus className="h-4 w-4" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              value={repsStr}
              onChange={(e) => {
                setRepsStr(e.target.value.replace(/[^\d]/g, ''));
                setError(null);
              }}
              placeholder={isStatic ? '15' : '8'}
              aria-label={isStatic ? 'Секунды' : 'Повторения'}
              className="h-11 w-full min-w-0 flex-1 rounded-xl border border-border-subtle bg-bg-input px-1 text-center font-mono text-base font-semibold text-text-primary placeholder:text-text-faint focus:border-sky-500/60 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => adjustReps(1)}
              aria-label="Увеличить повторения"
              className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-hover text-text-primary active:scale-95 sm:w-11"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* RIR selector (includes system "Разминка" option) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-text-muted">
            RIR (в запасе)
          </span>
          {isWarmup ? (
            <span className="text-[11px] text-amber-400">разминка · без 1ПМ</span>
          ) : isRirExcludedFrom1RM(rir) ? (
            <span className="text-[11px] text-text-faint">без расчёта 1ПМ</span>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => handleSelectRir(null)}
            className={`min-h-[44px] rounded-xl border px-2 text-xs font-medium transition-colors active:scale-95 ${
              !isWarmup && rir === null
                ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                : 'border-border-subtle bg-bg-elevated text-text-muted hover:bg-surface-hover'
            }`}
          >
            Нет
          </button>
          <button
            type="button"
            onClick={handleSelectWarmup}
            className={`min-h-[44px] rounded-xl border px-2 text-xs font-medium transition-colors active:scale-95 ${
              isWarmup
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-400'
                : 'border-border-subtle bg-bg-elevated text-text-muted hover:bg-surface-hover'
            }`}
          >
            Разминка
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
          {NUMERIC_RIR_OPTIONS.map((opt) => {
            const active = !isWarmup && rir === opt;
            const label = formatRir(opt);
            return (
              <button
                key={label}
                type="button"
                onClick={() => handleSelectRir(opt)}
                className={`min-h-[44px] rounded-xl border px-2 text-xs font-medium transition-colors active:scale-95 ${
                  active
                    ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                    : 'border-border-subtle bg-bg-elevated text-text-muted hover:bg-surface-hover'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Exercise Tags (single-select toggle; leave unselected for base/no tag) */}
      {tagButtons.length > 0 && (
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-medium text-text-muted">Теги</span>
            {selectedTagName && (
              <span className="text-[11px] text-text-faint">
                {isStatic ? 'статика (сек.)' : 'свой 1ПМ'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {tagButtons.map((tag) => {
              const active = tagId === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleTag(tag.id)}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors active:scale-95 ${
                    active
                      ? tag.isStatic
                        ? 'border-violet-500/50 bg-violet-500/15 text-violet-400'
                        : 'border-amber-500/50 bg-amber-500/15 text-amber-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted hover:bg-surface-hover'
                  }`}
                >
                  <span>{tag.name}</span>
                  {tag.isStatic && (
                    <span className="font-mono text-[10px] opacity-75">сек</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Dual-hand sync checkbox for unilateral exercises */}
      {canDuplicateHand && (
        <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border-muted bg-bg-elevated px-3 py-2 transition-colors hover:bg-surface-hover">
          <div className="min-w-0">
            <div className="text-xs font-medium text-text-primary">
              {hand === 'right'
                ? 'Также записать на левую руку'
                : 'Также записать на правую руку'}
            </div>
            <div className="text-[11px] text-text-faint">
              Одинаковый вес и повторения на обе руки
            </div>
          </div>
          <input
            type="checkbox"
            checked={applyToBothHands}
            onChange={(e) => setApplyToBothHands(e.target.checked)}
            className="h-5 w-5 shrink-0 accent-sky-400"
          />
        </label>
      )}

      {/* Quiet contextual warnings only when relevant */}
      {isWarmup ? (
        <p className="text-[11px] text-text-muted">
          Разминочный подход — не учитывается в рабочих подходах и расчёте 1ПМ.
        </p>
      ) : isStatic ? (
        <p className="text-[11px] text-violet-400">
          Статический тег — длительность в секундах, не участвует в расчёте 1ПМ.
        </p>
      ) : null}
      {exceedsMaxREff ? (
        <p className="text-[11px] text-amber-400">
          Более {MAX_ELIGIBLE_REFF} эфф. повторений — подход не пойдёт в 1ПМ.
        </p>
      ) : highRepWarning ? (
        <p className="text-[11px] text-amber-400">
          Многоповторный подход (&gt;10 повт.) — оценка 1ПМ приближённая.
        </p>
      ) : null}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
        >
          {error}
        </p>
      )}

      {/* Submit */}
      <div className="flex items-center gap-2 pt-0.5">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[46px] rounded-xl border border-border-subtle bg-surface-hover px-4 text-sm font-medium text-text-muted active:scale-95"
          >
            Отмена
          </button>
        )}
        <button
          type="submit"
          className="flex min-h-[46px] flex-1 items-center justify-between rounded-xl bg-btn-primary-bg px-4 text-sm font-semibold text-btn-primary-text transition-opacity hover:opacity-95 active:scale-[0.99]"
        >
          <span>
            {canDuplicateHand && applyToBothHands
              ? submitLabel === 'Записать подход'
                ? 'Записать на обе руки'
                : `${submitLabel} (П + Л)`
              : submitLabel}
          </span>
          {previewE1RM !== null && (
            <span className="font-mono text-xs font-medium opacity-75">
              1ПМ ≈ {previewE1RM} кг
            </span>
          )}
        </button>
      </div>
    </form>
  );
}
