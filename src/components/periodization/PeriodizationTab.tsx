import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  FastForward,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { createId, db } from '../../db/database';
import { getTodayIsoDate } from '../../domain/analytics';
import {
  MAX_CYCLE_WEEKS,
  MIN_CYCLE_WEEKS,
  addWeekToCycle,
  advanceCycleWeek,
  createDefault3Plus1Cycle,
  createNewPeriodizationWeek,
  duplicateCycle,
  formatWeight,
  removeWeekFromCycle,
  reorderWeeksInCycle,
  startNewCycle,
} from '../../domain/periodization';
import type { AppDataState } from '../../hooks/useAppData';
import { useDebouncedCallback } from '../../hooks/useDebouncedCallback';
import {
  formatRir,
  getNonStaticExerciseTags,
  type Exercise,
  type ExercisePeriodizationOverride,
  type PeriodizationCycle,
  type PeriodizationWeek,
} from '../../types/domain';
import { BottomSheet } from '../common/BottomSheet';
import { ConfirmSheet } from '../common/ConfirmSheet';
import { ExerciseOverrideSheet } from './ExerciseOverrideSheet';
import { WeekEditorCard } from './WeekEditorCard';

interface PeriodizationTabProps {
  data: AppDataState;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

export function PeriodizationTab({ data, onNotify }: PeriodizationTabProps) {
  const [overrideExercise, setOverrideExercise] = useState<Exercise | null>(null);
  const [confirmPresetReset, setConfirmPresetReset] = useState(false);
  const [confirmDeleteCycle, setConfirmDeleteCycle] = useState(false);
  const [newModeSheetOpen, setNewModeSheetOpen] = useState(false);
  const [newModeName, setNewModeName] = useState('');
  const [showWeightsPreview, setShowWeightsPreview] = useState(true);
  const [showOverrides, setShowOverrides] = useState(false);

  const {
    cycles,
    activeCycle,
    exercises,
    snapshotsByExerciseId,
    prescriptionsByExerciseId,
    settings,
  } = data;

  const [localCycle, setLocalCycle] = useState<PeriodizationCycle | null>(activeCycle);
  const localCycleRef = useRef(localCycle);
  localCycleRef.current = localCycle;
  const localVersionRef = useRef(0);
  const persistedVersionRef = useRef(0);
  const inFlightWritesRef = useRef(0);

  const writeCycleToDb = async (next: PeriodizationCycle, version: number) => {
    inFlightWritesRef.current += 1;
    try {
      await db.cycles.put({ ...next, updatedAt: Date.now() });
      if (version > persistedVersionRef.current) {
        persistedVersionRef.current = version;
      }
    } catch {
      onNotify('Ошибка сохранения режима', 'error');
    } finally {
      inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1);
    }
  };

  const debouncedPersistCycle = useDebouncedCallback(
    async (next: PeriodizationCycle, version: number) => {
      await writeCycleToDb(next, version);
    },
    220,
  );
  const cancelDebouncedPersist = debouncedPersistCycle.cancel;

  useEffect(() => {
    if (!activeCycle) {
      setLocalCycle(null);
      return;
    }
    if (localCycleRef.current?.id !== activeCycle.id) {
      cancelDebouncedPersist();
      persistedVersionRef.current = localVersionRef.current;
      setLocalCycle(activeCycle);
      return;
    }
    if (
      localVersionRef.current > persistedVersionRef.current ||
      inFlightWritesRef.current > 0
    ) {
      return;
    }
    setLocalCycle(activeCycle);
  }, [activeCycle, cancelDebouncedPersist]);

  const scheduleCycleEdit = (next: PeriodizationCycle) => {
    const version = ++localVersionRef.current;
    setLocalCycle(next);
    debouncedPersistCycle.run(next, version);
  };

  const persistCycleImmediate = async (next: PeriodizationCycle) => {
    debouncedPersistCycle.cancel();
    const version = ++localVersionRef.current;
    setLocalCycle(next);
    await writeCycleToDb(next, version);
  };

  if (!localCycle || !settings) return null;

  const handleUpdateWeek = (idx: number, updatedWeek: PeriodizationWeek) => {
    const next: PeriodizationCycle = {
      ...localCycle,
      weeks: localCycle.weeks.map((w, i) => (i === idx ? updatedWeek : w)),
    };
    scheduleCycleEdit(next);
  };

  const handleSelectWeek = (idx: number) => {
    void persistCycleImmediate({
      ...localCycle,
      activeWeekIndex: idx,
      weekStartedAt: getTodayIsoDate(),
    });
    onNotify(`Активна неделя ${idx + 1}: ${localCycle.weeks[idx].name}`, 'info');
  };

  const handleAddWeek = () => {
    if (localCycle.weeks.length >= MAX_CYCLE_WEEKS) {
      onNotify(`Максимум ${MAX_CYCLE_WEEKS} недель в режиме`, 'error');
      return;
    }
    const newWeek = createNewPeriodizationWeek(localCycle.weeks.length, 'load');
    void persistCycleImmediate(addWeekToCycle(localCycle, newWeek));
    onNotify('Неделя добавлена', 'success');
  };

  const handleRemoveWeek = (idx: number) => {
    if (localCycle.weeks.length <= MIN_CYCLE_WEEKS) return;
    void persistCycleImmediate(removeWeekFromCycle(localCycle, idx));
    onNotify('Неделя удалена', 'info');
  };

  const handleMoveWeek = (from: number, to: number) => {
    void persistCycleImmediate(reorderWeeksInCycle(localCycle, from, to));
  };

  const handleAdvanceWeek = () => {
    const next = advanceCycleWeek(localCycle, getTodayIsoDate());
    void persistCycleImmediate(next);
    onNotify(
      `Цикл #${next.cycleNumber}, Неделя ${next.activeWeekIndex + 1}`,
      'success',
    );
  };

  const handleStartNewCycle = () => {
    const next = startNewCycle(localCycle, getTodayIsoDate());
    void persistCycleImmediate(next);
    onNotify(`Начат цикл #${next.cycleNumber}`, 'success');
  };

  const handleApply3Plus1Preset = () => {
    const preset = createDefault3Plus1Cycle(
      getTodayIsoDate(),
      localCycle.id,
      localCycle.name,
    );
    void persistCycleImmediate({
      ...localCycle,
      weeks: preset.weeks,
      activeWeekIndex: 0,
      exerciseOverrides: {},
      weekStartedAt: getTodayIsoDate(),
    });
    onNotify('Применён пресет 3+1', 'success');
  };

  const handleSwitchCycle = async (cycleId: string) => {
    debouncedPersistCycle.flush();
    try {
      await db.settings.put({ ...settings, activeCycleId: cycleId });
      onNotify('Режим периодизации переключён', 'info');
    } catch {
      onNotify('Не удалось переключить режим', 'error');
    }
  };

  const handleCreateMode = async (e: React.FormEvent) => {
    e.preventDefault();
    debouncedPersistCycle.flush();
    const title = newModeName.trim() || `Режим ${cycles.length + 1}`;
    const newId = createId('cycle');
    const created = createDefault3Plus1Cycle(getTodayIsoDate(), newId, title);
    try {
      await db.cycles.add(created);
      await db.settings.put({ ...settings, activeCycleId: newId });
      setNewModeSheetOpen(false);
      setNewModeName('');
      onNotify(`Создан режим «${title}»`, 'success');
    } catch {
      onNotify('Не удалось создать режим', 'error');
    }
  };

  const handleDuplicateCycle = async () => {
    debouncedPersistCycle.flush();
    const newId = createId('cycle');
    const copy = duplicateCycle(localCycle, newId, getTodayIsoDate());
    try {
      await db.cycles.add(copy);
      await db.settings.put({ ...settings, activeCycleId: newId });
      onNotify('Режим продублирован', 'success');
    } catch {
      onNotify('Не удалось скопировать режим', 'error');
    }
  };

  const handleDeleteCycle = async () => {
    if (cycles.length <= 1) return;
    debouncedPersistCycle.cancel();
    const remaining = cycles.filter((c) => c.id !== localCycle.id);
    try {
      await db.cycles.delete(localCycle.id);
      await db.settings.put({ ...settings, activeCycleId: remaining[0].id });
      onNotify('Режим удалён', 'info');
    } catch {
      onNotify('Ошибка удаления режима', 'error');
    }
  };

  const handleSaveExerciseOverride = (
    exerciseId: string,
    override: ExercisePeriodizationOverride,
  ) => {
    void persistCycleImmediate({
      ...localCycle,
      exerciseOverrides: {
        ...localCycle.exerciseOverrides,
        [exerciseId]: override,
      },
    });
    onNotify('Схема упражнения обновлена', 'success');
  };

  const activeOverridesCount = Object.values(
    localCycle.exerciseOverrides ?? {},
  ).filter((o) => o.enabled).length;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
      {/* Left column on PC: Mode selector, visual wave & weeks editor */}
      <div className="space-y-4 lg:col-span-7">
        {/* Periodization Modes Switcher (create, rename, switch, duplicate, delete) */}
        <section className="space-y-2.5 rounded-2xl border border-border-subtle bg-surface p-3.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Режим периодизации
            </span>
            <span className="text-[11px] text-text-faint">Всего: {cycles.length}</span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <select
              value={localCycle.id}
              onChange={(e) => handleSwitchCycle(e.target.value)}
              aria-label="Выбор режима периодизации"
              className="h-11 w-full min-w-0 rounded-xl border border-border-subtle bg-bg-input px-3 text-sm font-medium text-text-primary sm:flex-1"
            >
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.weeks.length} нед.)
                </option>
              ))}
            </select>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setNewModeName('');
                  setNewModeSheetOpen(true);
                }}
                aria-label="Создать новый режим периодизации"
                className="flex h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-sky-400 hover:bg-surface-hover active:scale-95 sm:flex-none"
              >
                <Plus className="h-4 w-4" />
                Новый
              </button>

              <button
                type="button"
                onClick={handleDuplicateCycle}
                aria-label="Скопировать текущий режим"
                title="Скопировать режим"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-text-muted hover:bg-surface-hover hover:text-text-primary active:scale-95"
              >
                <Copy className="h-4 w-4" />
              </button>

              {cycles.length > 1 && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCycle(true)}
                  aria-label="Удалить текущий режим"
                  title="Удалить режим"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/15 active:scale-95"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Active Mode Name & Visual Wave */}
        <section className="space-y-3 rounded-2xl border border-border-subtle bg-surface p-3.5">
          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0 flex-1">
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-faint">
                Название режима
              </label>
              <input
                type="text"
                value={localCycle.name}
                onChange={(e) => {
                  scheduleCycleEdit({ ...localCycle, name: e.target.value });
                }}
                aria-label="Название режима периодизации"
                placeholder="Название режима"
                className="h-11 w-full rounded-xl border border-border-muted bg-bg-input/60 px-3 text-sm font-semibold text-text-primary focus:border-sky-500/60 focus:bg-bg-input focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setConfirmPresetReset(true)}
              title="Сбросить на пресет 3+1"
              className="flex h-11 shrink-0 items-center gap-1 rounded-xl border border-border-subtle bg-bg-elevated px-3 text-xs text-text-muted hover:bg-surface-hover hover:text-text-primary active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              3+1
            </button>
          </div>

          <div className="text-xs text-text-muted">
            Цикл #{localCycle.cycleNumber} · Неделя {localCycle.activeWeekIndex + 1} из{' '}
            {localCycle.weeks.length}
          </div>

        {/* Visual Wave Selector (no arbitrary phase color badges) */}
        <div
          className="grid gap-1.5"
          style={{
            gridTemplateColumns: `repeat(${localCycle.weeks.length}, minmax(0, 1fr))`,
          }}
        >
          {localCycle.weeks.map((week, idx) => {
            const avgPct = (week.targetPercentMin + week.targetPercentMax) / 2;
            const heightPct = Math.max(25, Math.min(100, ((avgPct - 45) / 55) * 100));
            const active = idx === localCycle.activeWeekIndex;
            return (
              <button
                key={week.id}
                type="button"
                onClick={() => handleSelectWeek(idx)}
                className={`flex flex-col items-center rounded-xl border px-1 py-2 transition-colors active:scale-95 ${
                  active
                    ? 'border-sky-400/60 bg-surface-hover'
                    : 'border-border-muted bg-bg-elevated'
                }`}
              >
                <div className="flex h-11 w-full items-end justify-center px-1">
                  <div
                    className="w-full max-w-[24px] rounded-t-md bg-sky-400 transition-all"
                    style={{
                      height: `${heightPct}%`,
                      opacity: active ? 1 : 0.35,
                    }}
                  />
                </div>
                <span className="mt-1 font-mono text-[10px] font-semibold text-text-primary">
                  Н{idx + 1}
                </span>
                <span className="font-mono text-[10px] text-text-muted">
                  {Math.round(avgPct)}%
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleAdvanceWeek}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-btn-primary-bg px-3 text-xs font-semibold text-btn-primary-text active:scale-[0.98]"
          >
            <FastForward className="h-4 w-4" />
            След. неделя
          </button>
          <button
            type="button"
            onClick={handleStartNewCycle}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-subtle bg-surface-hover px-3 text-xs font-semibold text-text-primary active:scale-[0.98]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Новый цикл
          </button>
        </div>

        <label className="flex min-h-[40px] cursor-pointer items-center justify-between px-0.5 text-xs text-text-muted">
          <span>Автопереход на след. неделю каждые 7 дней</span>
          <input
            type="checkbox"
            checked={localCycle.autoAdvanceWeekly}
            onChange={(e) => {
              const enabled = e.target.checked;
              void persistCycleImmediate({
                ...localCycle,
                autoAdvanceWeekly: enabled,
                ...(enabled ? { weekStartedAt: getTodayIsoDate() } : {}),
              });
            }}
            className="h-4 w-4 accent-sky-400"
          />
        </label>
      </section>

      {/* Weeks List */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Недели ({localCycle.weeks.length})
          </h2>
          {localCycle.weeks.length < MAX_CYCLE_WEEKS && (
            <button
              type="button"
              onClick={handleAddWeek}
              className="flex min-h-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-sky-400 hover:bg-sky-500/10"
            >
              <Plus className="h-4 w-4" />
              Неделя
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {localCycle.weeks.map((week, idx) => (
            <WeekEditorCard
              key={week.id}
              week={week}
              index={idx}
              totalWeeks={localCycle.weeks.length}
              isActive={idx === localCycle.activeWeekIndex}
              canDelete={localCycle.weeks.length > MIN_CYCLE_WEEKS}
              onSelectActive={() => handleSelectWeek(idx)}
              onChange={(w) => handleUpdateWeek(idx, w)}
              onMoveUp={() => handleMoveWeek(idx, idx - 1)}
              onMoveDown={() => handleMoveWeek(idx, idx + 1)}
              onDelete={() => handleRemoveWeek(idx)}
            />
          ))}
        </div>
      </section>
      </div>

      {/* Right sticky column on PC: Live working weights + overrides */}
      <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-5">
        {/* Clear Working Weights + Prominent Sets × Reps Preview */}
        <section className="overflow-hidden rounded-2xl border border-border-subtle bg-surface">
          <button
            type="button"
            onClick={() => setShowWeightsPreview((v) => !v)}
            className="flex min-h-[52px] w-full items-center justify-between px-3.5 py-2.5 text-left"
          >
            <div>
              <div className="text-sm font-semibold text-text-primary">
                Рабочие веса и повторения · Неделя {localCycle.activeWeekIndex + 1}
              </div>
              <div className="text-xs text-text-muted">
                {localCycle.weeks[localCycle.activeWeekIndex]?.name}
              </div>
            </div>
            {showWeightsPreview ? (
              <ChevronUp className="h-4 w-4 text-text-faint" />
            ) : (
              <ChevronDown className="h-4 w-4 text-text-faint" />
            )}
          </button>

          {showWeightsPreview && (
            <div className="divide-y divide-border-muted border-t border-border-muted px-3.5 py-1.5">
              {exercises.map((ex) => {
                const rx = prescriptionsByExerciseId.get(ex.id);
                if (!rx) return null;
                const nonStaticTags = getNonStaticExerciseTags(ex);
                const repsText =
                  rx.week.targetRepsMin === rx.week.targetRepsMax
                    ? `${rx.week.targetRepsMin}`
                    : `${rx.week.targetRepsMin}–${rx.week.targetRepsMax}`;
                const pctText =
                  rx.week.effectivePercentMin === rx.week.effectivePercentMax
                    ? `${rx.week.effectivePercentMin}%`
                    : `${rx.week.effectivePercentMin}–${rx.week.effectivePercentMax}%`;

                return (
                  <div key={ex.id} className="space-y-1.5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-text-primary">
                        {ex.name}
                      </span>
                      <span className="shrink-0 rounded-md bg-bg-elevated px-1.5 py-0.5 font-mono text-[11px] text-text-muted">
                        {pctText}
                      </span>
                    </div>

                    {/* Prominent Weight AND Sets × Reps cleanly aligned on 1 row */}
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 font-mono">
                      <div className="whitespace-nowrap text-[13px] font-bold text-text-primary sm:text-sm">
                        {ex.laterality === 'bilateral' ? (
                          <span>
                            {formatWeight(
                              rx.both?.recommendedWeight ?? null,
                              ex.includeBodyweight,
                            )}{' '}
                            кг
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="text-sky-400">
                              П {formatWeight(rx.right?.recommendedWeight ?? null)}
                            </span>
                            <span className="text-text-faint">/</span>
                            <span className="text-emerald-400">
                              Л {formatWeight(rx.left?.recommendedWeight ?? null)}
                            </span>
                            <span className="text-xs font-normal text-text-muted">кг</span>
                          </span>
                        )}
                      </div>

                      <div className="whitespace-nowrap text-[13px] font-semibold text-sky-400 sm:text-sm">
                        {rx.week.effectiveSets} × {repsText} повт.
                        {rx.week.targetRir !== null && (
                          <span className="ml-1 text-[11px] font-normal text-text-muted">
                            (RIR {formatRir(rx.week.targetRir)})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Per-tag working weights (using each tag's own 1RM) */}
                    {nonStaticTags.length > 0 && (
                      <div className="space-y-1 pt-0.5">
                        {nonStaticTags.map((tag) => {
                          const tagRx = rx.byTagId[tag.id];
                          if (!tagRx) return null;
                          return (
                            <div
                              key={tag.id}
                              className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-lg bg-bg-elevated/70 px-2 py-1 text-xs"
                            >
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-400">
                                {tag.name}
                              </span>
                              <div className="whitespace-nowrap font-mono text-xs font-semibold text-text-primary">
                                {ex.laterality === 'bilateral' ? (
                                  <span>
                                    {formatWeight(
                                      tagRx.both?.recommendedWeight ?? null,
                                      ex.includeBodyweight,
                                    )}{' '}
                                    кг
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className="text-sky-400">
                                      П {formatWeight(tagRx.right?.recommendedWeight ?? null)}
                                    </span>
                                    <span className="text-text-faint">/</span>
                                    <span className="text-emerald-400">
                                      Л {formatWeight(tagRx.left?.recommendedWeight ?? null)}
                                    </span>
                                    <span className="text-[11px] font-normal text-text-muted">
                                      кг
                                    </span>
                                  </span>
                                )}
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
          )}
        </section>

        {/* Collapsible Per-Exercise Overrides */}
        <section className="overflow-hidden rounded-2xl border border-border-subtle bg-surface">
          <button
            type="button"
            onClick={() => setShowOverrides((v) => !v)}
            className="flex min-h-[52px] w-full items-center justify-between px-3.5 py-2.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <SlidersHorizontal className="h-4 w-4 text-text-muted" />
              <div>
                <div className="text-sm font-semibold text-text-primary">
                  Свои % для отдельных упражнений
                </div>
                <div className="text-xs text-text-muted">
                  {activeOverridesCount > 0
                    ? `Настроено отдельно: ${activeOverridesCount}`
                    : 'Все упражнения идут по общему режиму'}
                </div>
              </div>
            </div>
            {showOverrides ? (
              <ChevronUp className="h-4 w-4 text-text-faint" />
            ) : (
              <ChevronDown className="h-4 w-4 text-text-faint" />
            )}
          </button>

          {showOverrides && (
            <div className="divide-y divide-border-muted border-t border-border-muted">
              {exercises.map((ex) => {
                const ov = localCycle.exerciseOverrides?.[ex.id];
                const enabled = Boolean(ov?.enabled);
                return (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => setOverrideExercise(ex)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left hover:bg-surface-hover"
                  >
                    <span className="truncate text-sm text-text-primary">{ex.name}</span>
                    <div className="flex shrink-0 items-center gap-1.5 text-xs">
                      <span className={enabled ? 'text-violet-400' : 'text-text-faint'}>
                        {enabled ? 'Своя схема' : 'Общий'}
                      </span>
                      <ChevronRight className="h-4 w-4 text-text-faint" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Create New Periodization Mode Sheet */}
      <BottomSheet
        open={newModeSheetOpen}
        onClose={() => setNewModeSheetOpen(false)}
        title="Новый режим периодизации"
        subtitle="Вы сможете задать любые недели и свободно переключаться между режимами"
      >
        <form onSubmit={handleCreateMode} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-muted">
              Название режима
            </label>
            <input
              type="text"
              value={newModeName}
              onChange={(e) => setNewModeName(e.target.value)}
              placeholder="Например: Силовой блок / Объёмный / Перед соревнованиями"
              className="h-11 w-full rounded-xl border border-border-subtle bg-bg-input px-3 text-sm text-text-primary placeholder:text-text-faint"
            />
          </div>

          <button
            type="submit"
            className="min-h-[48px] w-full rounded-xl bg-btn-primary-bg text-sm font-semibold text-btn-primary-text active:scale-[0.99]"
          >
            Создать режим
          </button>
        </form>
      </BottomSheet>

      <ExerciseOverrideSheet
        open={overrideExercise !== null}
        exercise={overrideExercise}
        snapshot={
          overrideExercise
            ? snapshotsByExerciseId.get(overrideExercise.id) ?? null
            : null
        }
        cycle={localCycle}
        settings={settings}
        onClose={() => setOverrideExercise(null)}
        onSave={handleSaveExerciseOverride}
      />

      <ConfirmSheet
        open={confirmPresetReset}
        title="Сбросить недели на пресет 3+1?"
        description="Все недели и индивидуальные настройки упражнений в этом режиме будут заменены схемой 3+1."
        confirmLabel="Сбросить"
        onCancel={() => setConfirmPresetReset(false)}
        onConfirm={() => {
          setConfirmPresetReset(false);
          handleApply3Plus1Preset();
        }}
      />

      <ConfirmSheet
        open={confirmDeleteCycle}
        title="Удалить этот режим?"
        description={`Режим «${localCycle.name}» будет удалён. История прошлых тренировок сохранится.`}
        confirmLabel="Удалить режим"
        onCancel={() => setConfirmDeleteCycle(false)}
        onConfirm={() => {
          setConfirmDeleteCycle(false);
          void handleDeleteCycle();
        }}
      />
    </div>
  );
}
