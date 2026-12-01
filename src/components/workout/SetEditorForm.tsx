import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import {
  formatRir,
  isRirExcludedFrom1RM,
  RIR_OPTIONS,
  type Exercise,
  type HandScope,
  type SetTags,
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
  tags: SetTags;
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
  /** Shows the checkbox to duplicate this set to the opposite hand on unilateral exercises */
  allowDuplicateToOtherHand?: boolean;
  /** Incrementing token with draft values applied when user taps "Подставить" on the plan bar */
  externalFill?: { token: number; draft: SetDraft } | null;
  submitLabel?: string;
  onSubmit: (draft: SetDraft, options?: SetSubmitOptions) => void;
  onCancel?: () => void;
}

function parseLocaleNumber(raw: string): number {
  const normalized = raw.replace(',', '.').trim();
  if (normalized === '' || normalized === '-' || normalized === '.') return 0;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : 0;
}

export function SetEditorForm({
  exercise,
  hand,
  roundingStep,
  bodyweightKg,
  initialValues,
  defaultValues,
  allowDuplicateToOtherHand = false,
  externalFill,
  submitLabel = 'Записать подход',
  onSubmit,
  onCancel,
}: SetEditorFormProps) {
  const step = roundingStep > 0 ? roundingStep : 2.5;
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
  const [rir, setRir] = useState<number | null>(
    initialValues && !initialValues.tags.warmup ? initialValues.rir : null,
  );
  const [tags, setTags] = useState<SetTags>(
    initialValues
      ? { ...initialValues.tags }
      : { strap: false, static: false, warmup: false },
  );
  const [applyToBothHands, setApplyToBothHands] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canDuplicateHand =
    allowDuplicateToOtherHand &&
    exercise.laterality === 'unilateral' &&
    (hand === 'right' || hand === 'left');

  useEffect(() => {
    if (initialValues) {
      setWeightStr(String(initialValues.weight));
      setRepsStr(String(initialValues.reps));
      setRir(initialValues.tags.warmup ? null : initialValues.rir);
      setTags({ ...initialValues.tags });
    }
  }, [initialValues]);

  useEffect(() => {
    if (!externalFill) return;
    setWeightStr(String(externalFill.draft.weight));
    setRepsStr(String(externalFill.draft.reps));
    setRir(externalFill.draft.tags.warmup ? null : externalFill.draft.rir);
    setTags({ ...externalFill.draft.tags });
    setError(null);
  }, [externalFill]);

  const weightKg = parseLocaleNumber(weightStr);
  const repsNum = Math.max(0, Math.round(parseLocaleNumber(repsStr)));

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

  const toggleTag = (key: keyof SetTags) => {
    setTags((prev) => {
      const nextValue = !prev[key];
      if (key === 'warmup' && nextValue) {
        setRir(null);
      }
      return { ...prev, [key]: nextValue };
    });
  };

  const effectiveRir = tags.warmup ? null : rir;

  const previewE1RM = useMemo(() => {
    if (repsNum <= 0) return null;
    const mockSet: WorkoutSet = {
      id: 'preview',
      exerciseId: exercise.id,
      hand,
      weight: weightKg,
      reps: repsNum,
      rir: effectiveRir,
      tags,
      bodyweightKg,
      loggedAt: 0,
    };
    return calculateSetE1RM(mockSet, exercise, bodyweightKg);
  }, [weightKg, repsNum, effectiveRir, tags, exercise, hand, bodyweightKg]);

  const effectiveTotalWeightKg = getEffectiveWeight(
    weightKg,
    exercise.includeBodyweight,
    bodyweightKg,
  );

  const highRepWarning =
    !isRirExcludedFrom1RM(effectiveRir) &&
    !tags.static &&
    !tags.warmup &&
    !tags.strap &&
    isHighRepEstimate(repsNum, effectiveRir);
  const exceedsMaxREff =
    !isRirExcludedFrom1RM(effectiveRir) &&
    !tags.static &&
    !tags.warmup &&
    !tags.strap &&
    repsNum + (effectiveRir as number) > MAX_ELIGIBLE_REFF;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (repsNum <= 0) {
      setError(
        tags.static ? 'Укажите длительность в секундах' : 'Укажите повторения',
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
      tags: { ...tags },
    };
    if (canDuplicateHand && applyToBothHands) {
      onSubmit(payload, { applyToBothHands: true });
    } else {
      onSubmit(payload);
    }
  };

  const hasNonWarmupExclusion = tags.strap || tags.static;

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
              Всего: {formatWeight(effectiveTotalWeightKg)} кг
            </div>
          )}
        </div>

        <div className="min-w-0 rounded-xl border border-border-muted bg-bg-elevated p-1.5 sm:p-2">
          <div className="mb-1.5 flex h-4 items-center justify-between px-0.5">
            <label className="truncate text-[11px] font-medium leading-none text-text-muted">
              {tags.static ? 'Секунды' : 'Повторения'}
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
              placeholder={tags.static ? '15' : '8'}
              aria-label={tags.static ? 'Секунды' : 'Повторения'}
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

      {/* RIR selector (hidden when Warmup is active) */}
      {!tags.warmup && (
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-medium text-text-muted">
              RIR (в запасе)
            </span>
            {isRirExcludedFrom1RM(rir) && (
              <span className="text-[11px] text-text-faint">без расчёта 1ПМ</span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-9">
            {RIR_OPTIONS.map((opt) => {
              const active = rir === opt;
              const label = formatRir(opt);
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => setRir(opt)}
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
      )}

      {/* Modifier tags */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            { key: 'strap', label: 'Лямка' },
            { key: 'static', label: 'Статика' },
            { key: 'warmup', label: 'Разминка' },
          ] as const
        ).map(({ key, label }) => {
          const active = tags[key];
          return (
            <button
              key={key}
              type="button"
              onClick={() => toggleTag(key)}
              className={`flex min-h-[44px] items-center justify-center rounded-xl border px-2 text-xs font-medium transition-colors active:scale-95 ${
                active
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-400'
                  : 'border-border-subtle bg-bg-elevated text-text-muted hover:bg-surface-hover'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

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
      {tags.warmup ? (
        <p className="text-[11px] text-text-muted">
          Разминочный подход — не учитывается в рабочих подходах и расчёте 1ПМ.
        </p>
      ) : hasNonWarmupExclusion ? (
        <p className="text-[11px] text-amber-400">
          Тег исключает подход из расчёта базового 1ПМ.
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
