import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Trash2,
} from 'lucide-react';
import { formatRir, RIR_OPTIONS, type PeriodizationWeek } from '../../types/domain';
import { ConfirmSheet } from '../common/ConfirmSheet';
import { NumericInput } from '../common/NumericInput';

interface WeekEditorCardProps {
  week: PeriodizationWeek;
  index: number;
  totalWeeks: number;
  isActive: boolean;
  canDelete: boolean;
  onSelectActive: () => void;
  onChange: (updated: PeriodizationWeek) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}

export function WeekEditorCard({
  week,
  index,
  totalWeeks,
  isActive,
  canDelete,
  onSelectActive,
  onChange,
  onMoveUp,
  onMoveDown,
  onDelete,
}: WeekEditorCardProps) {
  const [expanded, setExpanded] = useState(isActive);
  const [showAdvanced, setShowAdvanced] = useState(
    () => week.volumeMultiplier !== 1 || week.intensityMultiplier !== 1,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);

  const patch = (partial: Partial<PeriodizationWeek>) => {
    const next = { ...week, ...partial };
    if (next.percentMode === 'exact') {
      next.targetPercentMax = next.targetPercentMin;
    } else if (next.targetPercentMax < next.targetPercentMin) {
      next.targetPercentMax = next.targetPercentMin;
    }
    if (next.targetRepsMax < next.targetRepsMin) {
      next.targetRepsMax = next.targetRepsMin;
    }
    onChange(next);
  };

  const percentLabel =
    week.percentMode === 'exact'
      ? `${week.targetPercentMin}%`
      : `${week.targetPercentMin}–${week.targetPercentMax}%`;

  const repsLabel =
    week.targetRepsMin === week.targetRepsMax
      ? `${week.targetRepsMin}`
      : `${week.targetRepsMin}–${week.targetRepsMax}`;

  return (
    <>
      <div
        className={`overflow-hidden rounded-2xl border transition-colors ${
          isActive
            ? 'border-sky-500/45 bg-surface'
            : 'border-border-subtle bg-surface'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold ${
                isActive
                  ? 'bg-sky-500/20 text-sky-400 ring-1 ring-sky-500/40'
                  : 'bg-surface-hover text-text-muted'
              }`}
            >
              Н{index + 1}
            </div>

            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-text-primary">
                {week.name}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono text-xs text-text-secondary">
                <span className="whitespace-nowrap">{percentLabel}</span>
                <span className="whitespace-nowrap">
                  · {week.targetSets}×{repsLabel} повт.
                </span>
                {week.targetRir !== null && (
                  <span className="whitespace-nowrap">
                    · RIR {formatRir(week.targetRir)}
                  </span>
                )}
              </div>
            </div>

            <div className="text-text-faint">
              {expanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={onSelectActive}
            className={`flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition-colors active:scale-95 ${
              isActive
                ? 'border-sky-500/50 bg-sky-500/20 text-sky-400'
                : 'border-border-subtle bg-bg-elevated text-text-muted hover:text-text-primary'
            }`}
          >
            {isActive && <Check className="h-3.5 w-3.5" />}
            <span>{isActive ? 'Активна' : 'Выбрать'}</span>
          </button>
        </div>

        {expanded && (
          <div className="space-y-4 border-t border-border-muted px-3.5 py-3.5">
            {/* Name + Reorder + Delete */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={week.name}
                onChange={(e) => patch({ name: e.target.value })}
                aria-label="Название недели"
                placeholder="Название недели"
                className="h-11 min-w-0 flex-1 rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary focus:border-sky-500/60 focus:outline-none"
              />
              <button
                type="button"
                disabled={index === 0}
                onClick={onMoveUp}
                aria-label="Переместить выше"
                className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-text-muted disabled:opacity-35 active:scale-95"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={index >= totalWeeks - 1}
                onClick={onMoveDown}
                aria-label="Переместить ниже"
                className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-text-muted disabled:opacity-35 active:scale-95"
              >
                <ArrowDown className="h-4 w-4" />
              </button>
              {canDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  aria-label="Удалить неделю"
                  className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 active:scale-95"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Target % 1RM */}
            <div className="space-y-2.5 rounded-xl border border-border-muted bg-bg-elevated p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">% от 1ПМ</span>
                <div className="flex rounded-lg bg-bg-input p-0.5">
                  {(
                    [
                      { id: 'exact', label: 'Точный' },
                      { id: 'range', label: 'Диапазон' },
                    ] as const
                  ).map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() =>
                        patch({
                          percentMode: id,
                          targetPercentMax:
                            id === 'range'
                              ? Math.min(105, week.targetPercentMin + 5)
                              : week.targetPercentMin,
                        })
                      }
                      className={`min-h-[40px] rounded-md px-3 text-xs font-medium transition-colors ${
                        week.percentMode === id
                          ? 'bg-surface-hover text-text-primary'
                          : 'text-text-faint'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-text-muted">
                    {week.percentMode === 'exact' ? 'Интенсивность' : 'От %'}
                  </span>
                  <span className="font-mono font-semibold text-sky-400">
                    {week.targetPercentMin}%
                  </span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={105}
                  step={2.5}
                  value={week.targetPercentMin}
                  onChange={(e) => patch({ targetPercentMin: Number(e.target.value) })}
                  className="dark-slider w-full"
                />
              </div>

              {week.percentMode === 'range' && (
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-text-muted">До %</span>
                    <span className="font-mono font-semibold text-sky-400">
                      {week.targetPercentMax}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={week.targetPercentMin}
                    max={105}
                    step={2.5}
                    value={week.targetPercentMax}
                    onChange={(e) => patch({ targetPercentMax: Number(e.target.value) })}
                    className="dark-slider w-full"
                  />
                </div>
              )}
            </div>

            {/* Sets & Reps */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border-muted bg-bg-elevated p-3">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-text-muted">Подходы</span>
                  <span className="font-mono font-semibold text-text-primary">
                    {week.targetSets}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={week.targetSets}
                  onChange={(e) => patch({ targetSets: Number(e.target.value) })}
                  className="dark-slider w-full"
                />
              </div>

              <div className="rounded-xl border border-border-muted bg-bg-elevated p-3">
                <div className="mb-1.5 text-xs text-text-muted">Повторения</div>
                <div className="flex items-center gap-1.5">
                  <NumericInput
                    value={week.targetRepsMin}
                    min={1}
                    max={30}
                    integer
                    onCommit={(n) => patch({ targetRepsMin: n })}
                    ariaLabel="Минимум повторений"
                    className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input text-center font-mono text-sm font-semibold text-text-primary"
                  />
                  <span className="text-text-faint">—</span>
                  <NumericInput
                    value={week.targetRepsMax}
                    min={1}
                    max={30}
                    integer
                    onCommit={(n) =>
                      patch({ targetRepsMax: Math.max(week.targetRepsMin, n) })
                    }
                    ariaLabel="Максимум повторений"
                    className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input text-center font-mono text-sm font-semibold text-text-primary"
                  />
                </div>
              </div>
            </div>

            {/* Target RIR */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-text-muted">
                <span>Целевой RIR</span>
                {week.targetRir !== null && week.targetRir >= 5 && (
                  <span className="text-[11px] font-normal text-text-faint">
                    лёгкий подход (без 1ПМ)
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-9">
                {RIR_OPTIONS.map((opt) => {
                  const active = week.targetRir === opt;
                  return (
                    <button
                      key={String(opt)}
                      type="button"
                      onClick={() => patch({ targetRir: opt })}
                      className={`min-h-[44px] rounded-xl border px-2 text-xs font-medium transition-colors active:scale-95 ${
                        active
                          ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                          : 'border-border-subtle bg-bg-elevated text-text-muted hover:bg-surface-hover'
                      }`}
                    >
                      {formatRir(opt)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Advanced Multipliers */}
            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex min-h-[44px] items-center gap-1 text-xs text-text-faint hover:text-text-muted"
              >
                <span>Доп. коэффициенты объёма и интенсивности</span>
                {showAdvanced ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showAdvanced && (
                <div className="mt-2 grid grid-cols-2 gap-3 rounded-xl border border-border-muted bg-bg-elevated p-3">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px]">
                      <span className="text-text-muted">Объём</span>
                      <span className="font-mono text-text-primary">
                        ×{week.volumeMultiplier.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.1}
                      value={week.volumeMultiplier}
                      onChange={(e) =>
                        patch({ volumeMultiplier: Number(e.target.value) })
                      }
                      className="dark-slider w-full"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px]">
                      <span className="text-text-muted">Интенсивность</span>
                      <span className="font-mono text-text-primary">
                        ×{week.intensityMultiplier.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.85}
                      max={1.15}
                      step={0.025}
                      value={week.intensityMultiplier}
                      onChange={(e) =>
                        patch({ intensityMultiplier: Number(e.target.value) })
                      }
                      className="dark-slider w-full"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <ConfirmSheet
        open={confirmDelete}
        title="Удалить неделю из цикла?"
        description={`Неделя «${week.name}» будет удалена.`}
        confirmLabel="Удалить"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          onDelete();
        }}
      />
    </>
  );
}
