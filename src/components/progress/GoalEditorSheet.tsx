import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  getNonStaticExerciseTags,
  type Exercise,
  type Goal,
  type GoalMetricMode,
  type HandScope,
} from '../../types/domain';
import { BottomSheet } from '../common/BottomSheet';
import { ConfirmSheet } from '../common/ConfirmSheet';
import { NumericInput } from '../common/NumericInput';

interface GoalEditorSheetProps {
  open: boolean;
  initialGoal: Goal | null;
  exercises: Exercise[];
  onClose: () => void;
  onSave: (goal: Omit<Goal, 'id' | 'createdAt'> & { id?: string }) => void;
  onDelete?: (id: string) => void;
}

export function GoalEditorSheet({
  open,
  initialGoal,
  exercises,
  onClose,
  onSave,
  onDelete,
}: GoalEditorSheetProps) {
  const [title, setTitle] = useState('');
  const [exerciseId, setExerciseId] = useState<string>('');
  const [tagId, setTagId] = useState<string | null>(null);
  const [hand, setHand] = useState<HandScope>('both');
  const [metricMode, setMetricMode] = useState<GoalMetricMode>('e1rm');
  const [targetValue, setTargetValue] = useState<number>(100);
  const [startValue, setStartValue] = useState<number>(60);
  const [manualCurrentValue, setManualCurrentValue] = useState<number>(60);
  const [unit, setUnit] = useState('кг');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    if (initialGoal) {
      setTitle(initialGoal.title);
      setExerciseId(initialGoal.exerciseId ?? '');
      setTagId(initialGoal.tagId ?? null);
      setHand(initialGoal.hand);
      setMetricMode(initialGoal.metricMode);
      setTargetValue(initialGoal.targetValue);
      setStartValue(initialGoal.startValue);
      setManualCurrentValue(initialGoal.manualCurrentValue ?? 0);
      setUnit(initialGoal.unit || 'кг');
    } else {
      const firstEx = exercises[0];
      setTitle('');
      setExerciseId(firstEx?.id ?? '');
      setTagId(null);
      setHand(firstEx?.laterality === 'unilateral' ? 'right' : 'both');
      setMetricMode(firstEx ? 'e1rm' : 'manual');
      setTargetValue(100);
      setStartValue(60);
      setManualCurrentValue(60);
      setUnit('кг');
    }
  }, [open, initialGoal, exercises]);

  const selectedExercise = exercises.find((e) => e.id === exerciseId) ?? null;
  const availableNonStaticTags = getNonStaticExerciseTags(selectedExercise);
  const selectedTag =
    tagId ? availableNonStaticTags.find((t) => t.id === tagId) ?? null : null;

  const handleExerciseChange = (nextId: string) => {
    setExerciseId(nextId);
    setTagId(null);
    setError(null);
    if (nextId === '__bodyweight__') {
      setMetricMode('bodyweight');
      setHand('both');
      setUnit('кг');
      return;
    }
    const ex = exercises.find((e) => e.id === nextId);
    if (!ex) {
      setMetricMode('manual');
      setHand('both');
      return;
    }
    setHand(ex.laterality === 'unilateral' ? 'right' : 'both');
    setMetricMode(ex.includeBodyweight ? 'added_e1rm' : 'e1rm');
    setUnit('кг');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(targetValue) || targetValue < 0) {
      setError('Укажите корректное целевое значение (≥ 0)');
      return;
    }
    if (targetValue === startValue) {
      setError('Целевое и стартовое значения должны отличаться');
      return;
    }

    const isBodyweightGoal = metricMode === 'bodyweight';
    const resolvedUnit = metricMode === 'asymmetry' ? '%' : unit.trim() || 'кг';
    const resolvedTagId = !isBodyweightGoal && selectedExercise && selectedTag ? selectedTag.id : null;
    const exLabel = selectedExercise
      ? selectedTag
        ? `${selectedExercise.name} (${selectedTag.name})`
        : selectedExercise.name
      : '';
    const resolvedTitle =
      title.trim() ||
      (isBodyweightGoal
        ? `Вес тела — ${targetValue} кг`
        : selectedExercise
          ? metricMode === 'asymmetry'
            ? `${exLabel}: асимметрия ≤ ${targetValue}%`
            : `${exLabel} — ${targetValue} ${resolvedUnit}`
          : `Цель — ${targetValue} ${resolvedUnit}`);

    onSave({
      id: initialGoal?.id,
      title: resolvedTitle,
      exerciseId: !isBodyweightGoal && selectedExercise ? selectedExercise.id : null,
      tagId: resolvedTagId,
      hand:
        !isBodyweightGoal && selectedExercise
          ? selectedExercise.laterality === 'unilateral' && metricMode !== 'asymmetry'
            ? hand === 'left'
              ? 'left'
              : 'right'
            : 'both'
          : 'both',
      targetValue,
      startValue,
      metricMode: isBodyweightGoal
        ? 'bodyweight'
        : selectedExercise
          ? metricMode
          : 'manual',
      manualCurrentValue:
        !isBodyweightGoal && !selectedExercise ? manualCurrentValue : undefined,
      unit: resolvedUnit,
    });
    onClose();
  };

  const selectValue = metricMode === 'bodyweight' ? '__bodyweight__' : exerciseId;

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title={initialGoal ? 'Редактировать цель' : 'Новая цель'}
        subtitle="Поддерживаются цели на рост и на снижение (вес тела, асимметрия)"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Название цели
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setError(null);
              }}
              placeholder="Например: Жим лёжа — 100 кг"
              className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary placeholder:text-text-faint"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Источник прогресса
            </label>
            <select
              value={selectValue}
              onChange={(e) => handleExerciseChange(e.target.value)}
              className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary"
            >
              <option value="">Без привязки (ручной ввод)</option>
              <option value="__bodyweight__">Собственный вес (из настроек)</option>
              {exercises.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name}
                </option>
              ))}
            </select>
          </div>

          {selectedExercise && availableNonStaticTags.length > 0 && metricMode !== 'bodyweight' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-muted">
                Вариант / тег (чей 1ПМ отслеживать)
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setTagId(null)}
                  className={`min-h-[42px] rounded-xl border px-3 text-xs font-medium transition-colors ${
                    selectedTag === null
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted'
                  }`}
                >
                  Основной
                </button>
                {availableNonStaticTags.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTagId(t.id)}
                    className={`min-h-[42px] rounded-xl border px-3 text-xs font-medium transition-colors ${
                      selectedTag?.id === t.id
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-400'
                        : 'border-border-subtle bg-bg-elevated text-text-muted'
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedExercise?.laterality === 'unilateral' && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-text-muted">
                Метрика одностороннего упражнения
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMetricMode('e1rm');
                    setHand('right');
                    setUnit('кг');
                  }}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
                    metricMode !== 'asymmetry' && hand === 'right'
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted'
                  }`}
                >
                  Правая (1ПМ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMetricMode('e1rm');
                    setHand('left');
                    setUnit('кг');
                  }}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
                    metricMode !== 'asymmetry' && hand === 'left'
                      ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted'
                  }`}
                >
                  Левая (1ПМ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMetricMode('asymmetry');
                    setHand('both');
                    setUnit('%');
                  }}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
                    metricMode === 'asymmetry'
                      ? 'border-amber-500/60 bg-amber-500/20 text-amber-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted'
                  }`}
                >
                  Асимметрия %
                </button>
              </div>
            </div>
          )}

          {selectedExercise?.includeBodyweight && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-muted">
                Метрика
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMetricMode('added_e1rm')}
                  className={`min-h-[44px] rounded-xl border text-xs font-medium ${
                    metricMode === 'added_e1rm'
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted'
                  }`}
                >
                  Доп. вес (+кг)
                </button>
                <button
                  type="button"
                  onClick={() => setMetricMode('e1rm')}
                  className={`min-h-[44px] rounded-xl border text-xs font-medium ${
                    metricMode === 'e1rm'
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted'
                  }`}
                >
                  Общий 1ПМ (с телом)
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-muted">
                Старт ({metricMode === 'asymmetry' ? '%' : unit})
              </label>
              <NumericInput
                value={startValue}
                min={0}
                max={1000}
                onCommit={(v) => {
                  setStartValue(v);
                  setError(null);
                }}
                ariaLabel="Стартовое значение цели"
                className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 font-mono text-sm text-text-primary"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-muted">
                Цель ({metricMode === 'asymmetry' ? '%' : unit})
              </label>
              <NumericInput
                value={targetValue}
                min={0}
                max={1000}
                onCommit={(v) => {
                  setTargetValue(v);
                  setError(null);
                }}
                ariaLabel="Целевое значение"
                className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 font-mono text-sm text-text-primary"
              />
            </div>
          </div>

          {targetValue < startValue && (
            <p className="rounded-xl border border-sky-500/25 bg-sky-500/10 px-3 py-1.5 text-[11px] text-sky-400">
              Режим цели на снижение: от {startValue} к {targetValue}{' '}
              {metricMode === 'asymmetry' ? '%' : unit}
            </p>
          )}

          {metricMode === 'manual' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-text-muted">
                  Текущий результат
                </label>
                <NumericInput
                  value={manualCurrentValue}
                  min={0}
                  max={1000}
                  onCommit={setManualCurrentValue}
                  ariaLabel="Текущее значение цели"
                  className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 font-mono text-sm text-text-primary"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-text-muted">
                  Ед. измерения
                </label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary"
                />
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
            >
              {error}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            {initialGoal && onDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Удалить цель"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 active:scale-95"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="submit"
              className="min-h-[48px] flex-1 rounded-xl bg-btn-primary-bg text-sm font-semibold text-btn-primary-text active:scale-[0.99]"
            >
              Сохранить цель
            </button>
          </div>
        </form>
      </BottomSheet>

      <ConfirmSheet
        open={confirmDelete}
        title="Удалить цель?"
        description={`Цель «${initialGoal?.title ?? ''}» будет удалена.`}
        confirmLabel="Удалить"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          if (initialGoal && onDelete) {
            onDelete(initialGoal.id);
            onClose();
          }
        }}
      />
    </>
  );
}
