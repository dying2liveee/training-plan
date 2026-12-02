import { useEffect, useState } from 'react';
import {
  getNonStaticExerciseTags,
  type AppSettings,
  type Exercise,
  type ExercisePeriodizationOverride,
  type PeriodizationCycle,
  type PeriodizationWeekPatch,
} from '../../types/domain';
import type { Exercise1RMSnapshot } from '../../domain/e1rm';
import {
  calculateExercisePrescription,
  formatWeight,
} from '../../domain/periodization';
import { BottomSheet } from '../common/BottomSheet';
import { NumericInput } from '../common/NumericInput';

interface ExerciseOverrideSheetProps {
  open: boolean;
  exercise: Exercise | null;
  snapshot: Exercise1RMSnapshot | null;
  cycle: PeriodizationCycle;
  settings: AppSettings;
  onClose: () => void;
  onSave: (exerciseId: string, override: ExercisePeriodizationOverride) => void;
}

export function ExerciseOverrideSheet({
  open,
  exercise,
  snapshot,
  cycle,
  settings,
  onClose,
  onSave,
}: ExerciseOverrideSheetProps) {
  const [draft, setDraft] = useState<ExercisePeriodizationOverride | null>(null);

  useEffect(() => {
    if (!open || !exercise) return;
    const existing = cycle.exerciseOverrides?.[exercise.id];
    setDraft(
      existing
        ? {
            ...existing,
            weekOverrides: { ...existing.weekOverrides },
          }
        : {
            exerciseId: exercise.id,
            enabled: false,
            percentOffset: 0,
            setsOffset: 0,
            weekOverrides: {},
          },
    );
  }, [open, exercise, cycle]);

  if (!exercise || !draft || !snapshot) return null;

  const previewCycle: PeriodizationCycle = {
    ...cycle,
    exerciseOverrides: {
      ...cycle.exerciseOverrides,
      [exercise.id]: draft,
    },
  };

  const patchWeek = (weekIndex: number, patch: PeriodizationWeekPatch) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const mergedWeek: PeriodizationWeekPatch = {
        ...(prev.weekOverrides[weekIndex] ?? {}),
        ...patch,
      };
      for (const key of Object.keys(mergedWeek) as Array<keyof PeriodizationWeekPatch>) {
        if (mergedWeek[key] === undefined) {
          delete mergedWeek[key];
        }
      }
      return {
        ...prev,
        enabled: true,
        weekOverrides: {
          ...prev.weekOverrides,
          [weekIndex]: mergedWeek,
        },
      };
    });
  };

  const clearWeekOverride = (weekIndex: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = { ...prev.weekOverrides };
      delete next[weekIndex];
      return { ...prev, weekOverrides: next };
    });
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Периодизация упражнения"
      subtitle={exercise.name}
      footer={
        <button
          type="button"
          onClick={() => {
            onSave(exercise.id, draft);
            onClose();
          }}
          className="min-h-[48px] w-full rounded-xl bg-btn-primary-bg text-sm font-semibold text-btn-primary-text active:scale-[0.99]"
        >
          Сохранить
        </button>
      }
    >
      <div className="space-y-4">
        <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-elevated px-3.5 py-2.5">
          <div>
            <div className="text-sm font-medium text-text-primary">
              Индивидуальная схема
            </div>
            <div className="text-xs text-text-muted">
              Свои % и подходы для этого упражнения
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
            className="h-5 w-5 accent-sky-400"
          />
        </label>

        {draft.enabled && (
          <>
            <div className="space-y-3 rounded-xl border border-border-muted bg-bg-elevated p-3">
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-text-muted">Общий сдвиг % от 1ПМ</span>
                  <span className="font-mono font-semibold text-sky-400">
                    {draft.percentOffset > 0 ? '+' : ''}
                    {draft.percentOffset}%
                  </span>
                </div>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={2.5}
                  value={draft.percentOffset}
                  onChange={(e) =>
                    setDraft({ ...draft, percentOffset: Number(e.target.value) })
                  }
                  className="dark-slider w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-text-muted">Сдвиг подходов</span>
                  <span className="font-mono font-semibold text-text-primary">
                    {draft.setsOffset > 0 ? '+' : ''}
                    {draft.setsOffset}
                  </span>
                </div>
                <input
                  type="range"
                  min={-2}
                  max={3}
                  step={1}
                  value={draft.setsOffset}
                  onChange={(e) =>
                    setDraft({ ...draft, setsOffset: Number(e.target.value) })
                  }
                  className="dark-slider w-full"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              {cycle.weeks.map((baseWeek, idx) => {
                const rx = calculateExercisePrescription(
                  exercise,
                  snapshot,
                  previewCycle,
                  settings,
                  idx,
                );
                const customWeek = draft.weekOverrides[idx];
                const hasCustom = Boolean(
                  customWeek && Object.keys(customWeek).length > 0,
                );
                const repsRange =
                  rx.week.targetRepsMin === rx.week.targetRepsMax
                    ? `${rx.week.targetRepsMin}`
                    : `${rx.week.targetRepsMin}–${rx.week.targetRepsMax}`;

                return (
                  <div
                    key={baseWeek.id}
                    className="rounded-xl border border-border-muted bg-bg-elevated p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-text-muted">
                          Н{idx + 1}
                        </span>
                        <span className="text-xs font-semibold text-text-primary">
                          {baseWeek.name}
                        </span>
                      </div>
                      {hasCustom && (
                        <button
                          type="button"
                          onClick={() => clearWeekOverride(idx)}
                          className="min-h-[36px] px-2 text-[11px] text-sky-400 hover:underline"
                        >
                          Сбросить
                        </button>
                      )}
                    </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg-input px-2.5 py-2 text-xs">
                        <span className="font-mono font-semibold text-text-primary">
                          {exercise.laterality === 'bilateral'
                            ? `${formatWeight(
                                rx.both?.recommendedWeight ?? null,
                                exercise.includeBodyweight,
                              )} кг`
                            : `П ${formatWeight(rx.right?.recommendedWeight ?? null)} / Л ${formatWeight(
                                rx.left?.recommendedWeight ?? null,
                              )} кг`}
                        </span>
                        <span className="font-mono font-medium text-sky-400">
                          {rx.week.effectiveSets}×{repsRange} повт. ·{' '}
                          {rx.week.effectivePercentMin === rx.week.effectivePercentMax
                            ? `${rx.week.effectivePercentMin}%`
                            : `${rx.week.effectivePercentMin}–${rx.week.effectivePercentMax}%`}
                        </span>
                      </div>

                      {getNonStaticExerciseTags(exercise).length > 0 && (
                        <div className="mt-1.5 space-y-1">
                          {getNonStaticExerciseTags(exercise).map((tag) => {
                            const tagRx = rx.byTagId[tag.id];
                            if (!tagRx) return null;
                            return (
                              <div
                                key={tag.id}
                                className="flex items-center justify-between gap-2 rounded-lg bg-bg-input/60 px-2.5 py-1 text-[11px]"
                              >
                                <span className="text-amber-400">{tag.name}</span>
                                <span className="font-mono font-semibold text-text-secondary">
                                  {exercise.laterality === 'bilateral'
                                    ? `${formatWeight(
                                        tagRx.both?.recommendedWeight ?? null,
                                        exercise.includeBodyweight,
                                      )} кг`
                                    : `П ${formatWeight(tagRx.right?.recommendedWeight ?? null)} / Л ${formatWeight(
                                        tagRx.left?.recommendedWeight ?? null,
                                      )} кг`}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                    <div className="mt-2 grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] text-text-faint">Свой %</label>
                        <NumericInput
                          value={
                            customWeek?.targetPercentMin ?? baseWeek.targetPercentMin
                          }
                          min={20}
                          max={115}
                          onCommit={(val) =>
                            patchWeek(idx, {
                              percentMode: 'exact',
                              targetPercentMin: val,
                              targetPercentMax: val,
                            })
                          }
                          ariaLabel={`Свой процент для недели ${idx + 1}`}
                          className="mt-0.5 h-11 w-full rounded-lg border border-border-subtle bg-bg-input px-2 text-center font-mono text-xs text-text-primary"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-text-faint">Подходы</label>
                        <NumericInput
                          value={customWeek?.targetSets ?? baseWeek.targetSets}
                          min={1}
                          max={12}
                          integer
                          onCommit={(val) => patchWeek(idx, { targetSets: val })}
                          ariaLabel={`Подходы для недели ${idx + 1}`}
                          className="mt-0.5 h-11 w-full rounded-lg border border-border-subtle bg-bg-input px-2 text-center font-mono text-xs text-text-primary"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-text-faint">
                          Повт. (макс)
                        </label>
                        <NumericInput
                          value={customWeek?.targetRepsMax ?? baseWeek.targetRepsMax}
                          min={1}
                          max={30}
                          integer
                          onCommit={(val) =>
                            patchWeek(idx, {
                              targetRepsMin:
                                val < baseWeek.targetRepsMin ? val : undefined,
                              targetRepsMax: val,
                            })
                          }
                          ariaLabel={`Максимум повторений для недели ${idx + 1}`}
                          className="mt-0.5 h-11 w-full rounded-lg border border-border-subtle bg-bg-input px-2 text-center font-mono text-xs text-text-primary"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
