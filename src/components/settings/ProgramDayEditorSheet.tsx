import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import type { Exercise, ProgramDay } from '../../types/domain';
import { BottomSheet } from '../common/BottomSheet';
import { ConfirmSheet } from '../common/ConfirmSheet';

interface ProgramDayEditorSheetProps {
  open: boolean;
  initialDay: ProgramDay | null;
  allExercises: Exercise[];
  canDelete: boolean;
  onClose: () => void;
  onSave: (data: Omit<ProgramDay, 'id' | 'order'> & { id?: string }) => void;
  onDelete?: (id: string) => void;
}

export function ProgramDayEditorSheet({
  open,
  initialDay,
  allExercises,
  canDelete,
  onClose,
  onSave,
  onDelete,
}: ProgramDayEditorSheetProps) {
  const [name, setName] = useState('');
  const [shortLabel, setShortLabel] = useState('');
  const [description, setDescription] = useState('');
  const [exerciseIds, setExerciseIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    if (initialDay) {
      setName(initialDay.name);
      setShortLabel(initialDay.shortLabel);
      setDescription(initialDay.description ?? '');
      setExerciseIds([...initialDay.exerciseIds]);
    } else {
      setName('');
      setShortLabel('День');
      setDescription('');
      setExerciseIds([]);
    }
  }, [open, initialDay]);

  const exercisesById = new Map(allExercises.map((e) => [e.id, e]));
  const remaining = allExercises.filter((e) => !exerciseIds.includes(e.id));

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= exerciseIds.length) return;
    const next = [...exerciseIds];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setExerciseIds(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Введите название тренировочного дня');
      return;
    }
    setError(null);
    onSave({
      id: initialDay?.id,
      name: trimmed,
      shortLabel: shortLabel.trim() || trimmed.slice(0, 10),
      description: description.trim() || undefined,
      exerciseIds,
    });
    onClose();
  };

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title={initialDay ? 'Редактировать день' : 'Новый день программы'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-text-muted">
                Название дня
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                placeholder="День 1 · Жим + Верх"
                className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-muted">
                Кратко
              </label>
              <input
                type="text"
                value={shortLabel}
                onChange={(e) => setShortLabel(e.target.value)}
                placeholder="День 1"
                className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Описание (опционально)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Краткий фокус дня..."
              className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Упражнения ({exerciseIds.length})
            </label>
            {exerciseIds.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border-subtle p-3 text-center text-xs text-text-faint">
                Добавьте упражнения из списка ниже
              </p>
            ) : (
              <div className="space-y-1.5">
                {exerciseIds.map((id, idx) => {
                  const ex = exercisesById.get(id);
                  if (!ex) return null;
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border-muted bg-bg-elevated px-3 py-1.5"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm text-text-primary">
                        {idx + 1}. {ex.name}
                      </span>
                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => move(idx, -1)}
                          aria-label="Выше"
                          className="flex h-11 w-10 items-center justify-center rounded-lg text-text-muted disabled:opacity-30"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === exerciseIds.length - 1}
                          onClick={() => move(idx, 1)}
                          aria-label="Ниже"
                          className="flex h-11 w-10 items-center justify-center rounded-lg text-text-muted disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExerciseIds((prev) => prev.filter((x) => x !== id))
                          }
                          aria-label="Убрать"
                          className="flex h-11 w-10 items-center justify-center rounded-lg text-text-muted hover:text-rose-400"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {remaining.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-muted">
                Добавить упражнение
              </label>
              <div className="flex flex-wrap gap-1.5">
                {remaining.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => setExerciseIds((prev) => [...prev, ex.id])}
                    className="flex min-h-[44px] items-center gap-1 rounded-xl border border-border-subtle bg-bg-elevated px-3 text-xs text-text-secondary hover:bg-surface-hover active:scale-95"
                  >
                    <Plus className="h-3.5 w-3.5 text-sky-400" />
                    {ex.name}
                  </button>
                ))}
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
            {initialDay && canDelete && onDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Удалить день"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 active:scale-95"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="submit"
              className="min-h-[48px] flex-1 rounded-xl bg-btn-primary-bg text-sm font-semibold text-btn-primary-text active:scale-[0.99]"
            >
              Сохранить
            </button>
          </div>
        </form>
      </BottomSheet>

      <ConfirmSheet
        open={confirmDelete}
        title="Удалить день программы?"
        description={`«${initialDay?.name ?? ''}» будет удалён из программы.`}
        confirmLabel="Удалить"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          if (initialDay && onDelete) {
            onDelete(initialDay.id);
            onClose();
          }
        }}
      />
    </>
  );
}
