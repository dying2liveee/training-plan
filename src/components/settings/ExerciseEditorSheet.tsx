import { useEffect, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { createId } from '../../db/database';
import {
  EXERCISE_CATEGORIES,
  getExerciseTags,
  normalizeExerciseCategory,
  ROUNDING_STEPS,
  type Exercise,
  type ExerciseCategory,
  type ExerciseTag,
  type Laterality,
} from '../../types/domain';
import { BottomSheet } from '../common/BottomSheet';
import { ConfirmSheet } from '../common/ConfirmSheet';

interface TagDraft {
  id: string;
  name: string;
  isStatic: boolean;
  startBoth: string;
  startRight: string;
  startLeft: string;
}

interface ExerciseEditorSheetProps {
  open: boolean;
  initialExercise: Exercise | null;
  globalRoundingStep: number;
  historicalSetsCount?: number;
  linkedGoalsCount?: number;
  onClose: () => void;
  onSave: (
    data: Omit<Exercise, 'id' | 'createdAt'> & { id?: string },
    options: { convertLateralityHistory: boolean },
  ) => void;
  onDelete?: (id: string) => void;
}

function parseOptionalPositive(raw: string): number | null {
  const cleaned = raw.replace(',', '.').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? Number(num.toFixed(2)) : null;
}

function toTagDraft(tag: ExerciseTag): TagDraft {
  return {
    id: tag.id,
    name: tag.name,
    isStatic: tag.isStatic,
    startBoth: tag.manualStart1RM != null ? String(tag.manualStart1RM) : '',
    startRight: tag.manualStart1RMRight != null ? String(tag.manualStart1RMRight) : '',
    startLeft: tag.manualStart1RMLeft != null ? String(tag.manualStart1RMLeft) : '',
  };
}

export function ExerciseEditorSheet({
  open,
  initialExercise,
  globalRoundingStep,
  historicalSetsCount = 0,
  linkedGoalsCount = 0,
  onClose,
  onSave,
  onDelete,
}: ExerciseEditorSheetProps) {
  const [name, setName] = useState('');
  const [laterality, setLaterality] = useState<Laterality>('bilateral');
  const [category, setCategory] = useState<ExerciseCategory>('База');
  const [includeBodyweight, setIncludeBodyweight] = useState(false);
  const [customStep, setCustomStep] = useState<number | null>(null);
  const [startBoth, setStartBoth] = useState('');
  const [startRight, setStartRight] = useState('');
  const [startLeft, setStartLeft] = useState('');
  const [tagDrafts, setTagDrafts] = useState<TagDraft[]>([]);
  const [newTagName, setNewTagName] = useState('');
  const [newTagStatic, setNewTagStatic] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [convertLateralityHistory, setConvertLateralityHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTagError(null);
    setNewTagName('');
    setNewTagStatic(false);
    setConfirmDelete(false);
    setConvertLateralityHistory(true);
    if (initialExercise) {
      setName(initialExercise.name);
      setLaterality(initialExercise.laterality);
      setCategory(normalizeExerciseCategory(initialExercise.category));
      setIncludeBodyweight(initialExercise.includeBodyweight);
      setCustomStep(initialExercise.customRoundingStep);
      setStartBoth(
        initialExercise.manualStart1RM != null
          ? String(initialExercise.manualStart1RM)
          : '',
      );
      setStartRight(
        initialExercise.manualStart1RMRight != null
          ? String(initialExercise.manualStart1RMRight)
          : '',
      );
      setStartLeft(
        initialExercise.manualStart1RMLeft != null
          ? String(initialExercise.manualStart1RMLeft)
          : '',
      );
      setTagDrafts(getExerciseTags(initialExercise).map(toTagDraft));
      setNotes(initialExercise.notes ?? '');
    } else {
      setName('');
      setLaterality('unilateral');
      setCategory('Армрестлинг');
      setIncludeBodyweight(false);
      setCustomStep(null);
      setStartBoth('');
      setStartRight('');
      setStartLeft('');
      setTagDrafts([]);
      setNotes('');
    }
  }, [open, initialExercise]);

  const lateralityChangedWithHistory =
    Boolean(initialExercise) &&
    initialExercise!.laterality !== laterality &&
    historicalSetsCount > 0;

  const handleAddTag = () => {
    const trimmed = newTagName.trim();
    if (!trimmed) {
      setTagError('Введите название тега');
      return;
    }
    const lower = trimmed.toLowerCase();
    if (tagDrafts.some((t) => t.name.trim().toLowerCase() === lower)) {
      setTagError('Тег с таким названием уже есть');
      return;
    }
    setTagDrafts((prev) => [
      ...prev,
      {
        id: createId('tag'),
        name: trimmed,
        isStatic: newTagStatic,
        startBoth: '',
        startRight: '',
        startLeft: '',
      },
    ]);
    setNewTagName('');
    setNewTagStatic(false);
    setTagError(null);
  };

  const updateTagDraft = (tagId: string, patch: Partial<TagDraft>) => {
    setTagDrafts((prev) =>
      prev.map((t) => (t.id === tagId ? { ...t, ...patch } : t)),
    );
    setTagError(null);
    setError(null);
  };

  const removeTagDraft = (tagId: string) => {
    setTagDrafts((prev) => prev.filter((t) => t.id !== tagId));
    setTagError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Введите название упражнения');
      return;
    }

    const seenNames = new Set<string>();
    const normalizedTags: ExerciseTag[] = [];
    for (const td of tagDrafts) {
      const tName = td.name.trim();
      if (!tName) {
        setError('У каждого тега должно быть название');
        return;
      }
      const lower = tName.toLowerCase();
      if (seenNames.has(lower)) {
        setError(`Дублируется название тега «${tName}»`);
        return;
      }
      seenNames.add(lower);
      normalizedTags.push({
        id: td.id,
        name: tName,
        isStatic: td.isStatic,
        manualStart1RM:
          !td.isStatic && laterality === 'bilateral'
            ? parseOptionalPositive(td.startBoth)
            : null,
        manualStart1RMRight:
          !td.isStatic && laterality === 'unilateral'
            ? parseOptionalPositive(td.startRight)
            : null,
        manualStart1RMLeft:
          !td.isStatic && laterality === 'unilateral'
            ? parseOptionalPositive(td.startLeft)
            : null,
      });
    }

    setError(null);
    onSave(
      {
        id: initialExercise?.id,
        name: trimmed,
        laterality,
        category,
        includeBodyweight,
        customRoundingStep: customStep,
        manualStart1RM:
          laterality === 'bilateral' ? parseOptionalPositive(startBoth) : null,
        manualStart1RMRight:
          laterality === 'unilateral' ? parseOptionalPositive(startRight) : null,
        manualStart1RMLeft:
          laterality === 'unilateral' ? parseOptionalPositive(startLeft) : null,
        tags: normalizedTags,
        notes: notes.trim() || undefined,
      },
      {
        convertLateralityHistory:
          lateralityChangedWithHistory && convertLateralityHistory,
      },
    );
    onClose();
  };

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title={initialExercise ? 'Редактировать упражнение' : 'Новое упражнение'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Название
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="Например: Пронация с ремнём"
              className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary placeholder:text-text-faint"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Тип учёта рук
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'bilateral', title: 'Двустороннее', desc: 'Общий 1ПМ' },
                  { id: 'unilateral', title: 'Раздельно П + Л', desc: 'Свой 1ПМ на руку' },
                ] as const
              ).map(({ id, title, desc }) => {
                const active = laterality === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setLaterality(id)}
                    className={`flex min-h-[54px] flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-sky-500/60 bg-sky-500/15 text-sky-400'
                        : 'border-border-subtle bg-bg-elevated text-text-muted'
                    }`}
                  >
                    <span className="text-xs font-semibold">{title}</span>
                    <span className="text-[10px] opacity-80">{desc}</span>
                  </button>
                );
              })}
            </div>

            {lateralityChangedWithHistory && (
              <div className="mt-2 space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-400">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    В истории есть {historicalSetsCount} подх. Без конвертации они
                    перестанут учитываться в 1ПМ.
                  </span>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-text-primary">
                  <input
                    type="checkbox"
                    checked={convertLateralityHistory}
                    onChange={(e) => setConvertLateralityHistory(e.target.checked)}
                    className="h-4 w-4 accent-amber-400"
                  />
                  <span>Конвертировать прошлые подходы</span>
                </label>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Категория
            </label>
            <div className="grid grid-cols-2 gap-2">
              {EXERCISE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    category === cat
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-elevated px-3 py-2">
            <div>
              <div className="text-xs font-medium text-text-primary">
                Учитывать собственный вес
              </div>
              <div className="text-[11px] text-text-muted">
                Для подтягиваний / брусьев с доп. весом
              </div>
            </div>
            <input
              type="checkbox"
              checked={includeBodyweight}
              onChange={(e) => setIncludeBodyweight(e.target.checked)}
              className="h-5 w-5 accent-sky-400"
            />
          </label>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Шаг округления веса (кг)
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCustomStep(null)}
                className={`min-h-[44px] rounded-xl border px-3 text-xs font-medium ${
                  customStep === null
                    ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                    : 'border-border-subtle bg-bg-elevated text-text-muted'
                }`}
              >
                Общий ({globalRoundingStep})
              </button>
              {ROUNDING_STEPS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setCustomStep(s)}
                  className={`min-h-[44px] min-w-[46px] rounded-xl border px-2 font-mono text-xs font-medium ${
                    customStep === s
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border-muted bg-bg-elevated p-3">
            <div className="mb-2 text-xs font-medium text-text-primary">
              Стартовый 1ПМ вручную (без тега, до первой тренировки)
            </div>
            {laterality === 'bilateral' ? (
              <input
                type="text"
                inputMode="decimal"
                value={startBoth}
                onChange={(e) => setStartBoth(e.target.value)}
                placeholder={includeBodyweight ? 'Общий 1ПМ (тело + вес)' : 'Например: 95'}
                className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 font-mono text-sm text-text-primary"
              />
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-sky-400">Правая (кг)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={startRight}
                    onChange={(e) => setStartRight(e.target.value)}
                    placeholder="44"
                    className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 font-mono text-sm text-text-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-emerald-400">Левая (кг)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={startLeft}
                    onChange={(e) => setStartLeft(e.target.value)}
                    placeholder="40"
                    className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 font-mono text-sm text-text-primary"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Custom Exercise Tags (each non-static tag has its own independent 1RM) */}
          <div className="space-y-3 rounded-xl border border-border-muted bg-bg-elevated p-3">
            <div>
              <div className="text-xs font-medium text-text-primary">
                Теги упражнения ({tagDrafts.length})
              </div>
              <div className="text-[11px] text-text-muted">
                У каждого тега считается свой 1ПМ (кроме режима «Статика»)
              </div>
            </div>

            {tagDrafts.length > 0 && (
              <div className="space-y-2.5">
                {tagDrafts.map((td) => (
                  <div
                    key={td.id}
                    className="space-y-2 rounded-xl border border-border-subtle bg-surface p-2.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={td.name}
                        onChange={(e) => updateTagDraft(td.id, { name: e.target.value })}
                        aria-label="Название тега"
                        placeholder="Название тега"
                        className="h-10 min-w-0 flex-1 rounded-lg border border-border-subtle bg-bg-input px-2.5 text-sm text-text-primary"
                      />
                      <button
                        type="button"
                        onClick={() => removeTagDraft(td.id)}
                        aria-label={`Удалить тег ${td.name}`}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 active:scale-95"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <label className="flex min-h-[36px] cursor-pointer items-center justify-between gap-2 px-0.5 text-xs text-text-muted">
                      <span>Статика (секунды, без расчёта 1ПМ)</span>
                      <input
                        type="checkbox"
                        checked={td.isStatic}
                        onChange={(e) =>
                          updateTagDraft(td.id, { isStatic: e.target.checked })
                        }
                        className="h-4 w-4 shrink-0 accent-violet-400"
                      />
                    </label>

                    {!td.isStatic && (
                      <div>
                        <div className="mb-1 text-[11px] text-text-faint">
                          Стартовый 1ПМ для тега (опционально)
                        </div>
                        {laterality === 'bilateral' ? (
                          <input
                            type="text"
                            inputMode="decimal"
                            value={td.startBoth}
                            onChange={(e) =>
                              updateTagDraft(td.id, { startBoth: e.target.value })
                            }
                            aria-label={`Стартовый 1ПМ для тега ${td.name}`}
                            placeholder={
                              includeBodyweight
                                ? 'Общий 1ПМ (тело + вес)'
                                : 'Например: 100'
                            }
                            className="h-10 w-full rounded-lg border border-border-subtle bg-bg-input px-2.5 font-mono text-sm text-text-primary"
                          />
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="mb-0.5 block text-[10px] text-sky-400">
                                Правая (кг)
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={td.startRight}
                                onChange={(e) =>
                                  updateTagDraft(td.id, { startRight: e.target.value })
                                }
                                aria-label={`Стартовый 1ПМ правая для тега ${td.name}`}
                                placeholder="50"
                                className="h-10 w-full rounded-lg border border-border-subtle bg-bg-input px-2.5 font-mono text-sm text-text-primary"
                              />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[10px] text-emerald-400">
                                Левая (кг)
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={td.startLeft}
                                onChange={(e) =>
                                  updateTagDraft(td.id, { startLeft: e.target.value })
                                }
                                aria-label={`Стартовый 1ПМ левая для тега ${td.name}`}
                                placeholder="46"
                                className="h-10 w-full rounded-lg border border-border-subtle bg-bg-input px-2.5 font-mono text-sm text-text-primary"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 border-t border-border-muted pt-2.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => {
                    setNewTagName(e.target.value);
                    setTagError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder="Новый тег (напр. Лямка)"
                  aria-label="Новый тег упражнения"
                  className="h-11 min-w-0 flex-1 rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary placeholder:text-text-faint"
                />
                <button
                  type="button"
                  onClick={handleAddTag}
                  className="flex h-11 shrink-0 items-center gap-1 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 text-xs font-semibold text-sky-400 active:scale-95"
                >
                  <Plus className="h-4 w-4" />
                  Добавить
                </button>
              </div>
              <label className="flex min-h-[36px] cursor-pointer items-center justify-between gap-2 px-0.5 text-xs text-text-muted">
                <span>Создать как статику (секунды, без 1ПМ)</span>
                <input
                  type="checkbox"
                  checked={newTagStatic}
                  onChange={(e) => setNewTagStatic(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-violet-400"
                />
              </label>
              {tagError && (
                <p className="text-xs text-rose-400" role="alert">
                  {tagError}
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Короткая заметка по технике
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Хват, угол, положение локтя..."
              className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary placeholder:text-text-faint"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
            >
              {error}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            {initialExercise && onDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Удалить упражнение"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 active:scale-95"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="submit"
              className="min-h-[48px] flex-1 rounded-xl bg-btn-primary-bg text-sm font-semibold text-btn-primary-text active:scale-[0.99]"
            >
              {initialExercise ? 'Сохранить' : 'Создать'}
            </button>
          </div>
        </form>
      </BottomSheet>

      <ConfirmSheet
        open={confirmDelete}
        title="Удалить упражнение?"
        description={`«${initialExercise?.name ?? ''}» будет убрано из программы${
          linkedGoalsCount > 0 ? ` (${linkedGoalsCount} целей станут ручными)` : ''
        }. Прошлые записи в истории сохранят название.`}
        confirmLabel="Удалить"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          if (initialExercise && onDelete) {
            onDelete(initialExercise.id);
            onClose();
          }
        }}
      />
    </>
  );
}
