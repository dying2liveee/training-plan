import { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Database,
  Download,
  FileSpreadsheet,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildWorkoutsCsv,
  createFullBackupPayload,
  restoreFromBackupPayload,
  triggerFileDownload,
  validateBackupJson,
  type BackupValidationResult,
} from '../../db/backup';
import {
  cleanupDeletedExerciseTags,
  convertExerciseHistoryLaterality,
  createId,
  db,
  deleteExerciseSafely,
  syncGoalsForExerciseLaterality,
} from '../../db/database';
import {
  clearDemoRecordsOnly,
  clearWorkoutHistoryOnly,
  resetToDemoData,
} from '../../db/seed';
import { getTodayIsoDate } from '../../domain/analytics';
import type { AppDataState } from '../../hooks/useAppData';
import {
  getExerciseTags,
  ROUNDING_STEPS,
  type AppSettings,
  type Exercise,
  type ProgramDay,
} from '../../types/domain';
import { BottomSheet } from '../common/BottomSheet';
import { ConfirmSheet } from '../common/ConfirmSheet';
import { NumericInput } from '../common/NumericInput';
import { ExerciseEditorSheet } from './ExerciseEditorSheet';
import { ProgramDayEditorSheet } from './ProgramDayEditorSheet';

interface SettingsTabProps {
  data: AppDataState;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error') => void;
  updateAvailable?: boolean;
  checkingUpdate?: boolean;
  onCheckAndUpdate?: () => Promise<void> | void;
  onForceHardRefresh?: () => Promise<void> | void;
}

function getCleanDayTitle(day: ProgramDay): string {
  const label = day.shortLabel.trim();
  const name = day.name.trim();
  if (!label) return name;
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = name.replace(new RegExp(`^${escaped}\\s*[·:\\-–—]?\\s*`, 'i'), '').trim();
  return stripped || name;
}

export function SettingsTab({
  data,
  onNotify,
  updateAvailable = false,
  checkingUpdate = false,
  onCheckAndUpdate,
  onForceHardRefresh,
}: SettingsTabProps) {
  const { settings, exercises, programDays, workouts, goals, hasDemoRecords } = data;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [exerciseSheetOpen, setExerciseSheetOpen] = useState(false);
  const [editingExercise, setEditingExercise] = useState<Exercise | null>(null);
  const [daySheetOpen, setDaySheetOpen] = useState(false);
  const [editingDay, setEditingDay] = useState<ProgramDay | null>(null);

  const [pendingImport, setPendingImport] = useState<BackupValidationResult | null>(null);
  const [confirmAction, setConfirmAction] = useState<'demo' | 'clean' | null>(null);

  const editingExerciseImpact = useMemo(() => {
    if (!editingExercise) return { sets: 0, goals: 0 };
    let sets = 0;
    for (const w of workouts) {
      for (const s of w.sets) {
        if (s.exerciseId === editingExercise.id) sets++;
      }
    }
    const gCount = goals.filter((g) => g.exerciseId === editingExercise.id).length;
    return { sets, goals: gCount };
  }, [editingExercise, workouts, goals]);

  if (!settings) return null;

  const updateSettings = async (patch: Partial<AppSettings>) => {
    try {
      await db.settings.put({ ...settings, ...patch });
    } catch {
      onNotify('Ошибка сохранения настроек', 'error');
    }
  };

  const handleSaveExercise = async (
    payload: Omit<Exercise, 'id' | 'createdAt'> & { id?: string },
    options: { convertLateralityHistory: boolean },
  ) => {
    const prevTags = editingExercise ? getExerciseTags(editingExercise) : [];
    const nextTags = payload.tags ?? [];
    const nextTagsById = new Map(nextTags.map((t) => [t.id, t]));
    const removedTags = prevTags.filter((t) => !nextTagsById.has(t.id));
    const newlyStaticTagIds = prevTags
      .filter((t) => !t.isStatic && nextTagsById.get(t.id)?.isStatic)
      .map((t) => t.id);

    const record: Exercise = {
      id: payload.id ?? createId('ex'),
      name: payload.name,
      laterality: payload.laterality,
      category: payload.category,
      includeBodyweight: payload.includeBodyweight,
      customRoundingStep: payload.customRoundingStep,
      manualStart1RM: payload.manualStart1RM,
      manualStart1RMRight: payload.manualStart1RMRight,
      manualStart1RMLeft: payload.manualStart1RMLeft,
      tags: nextTags,
      notes: payload.notes,
      createdAt: editingExercise?.createdAt ?? Date.now(),
    };
    const lateralityChanged =
      Boolean(editingExercise) && editingExercise!.laterality !== payload.laterality;

    try {
      await db.exercises.put(record);
      if (payload.id && (removedTags.length > 0 || newlyStaticTagIds.length > 0)) {
        await cleanupDeletedExerciseTags(payload.id, removedTags, newlyStaticTagIds);
      }
      if (options.convertLateralityHistory && payload.id) {
        const converted = await convertExerciseHistoryLaterality(
          payload.id,
          payload.laterality,
        );
        onNotify(`Сохранено (конвертировано подходов: ${converted})`, 'success');
      } else {
        if (lateralityChanged && payload.id) {
          await syncGoalsForExerciseLaterality(payload.id, payload.laterality);
        }
        onNotify(payload.id ? 'Упражнение обновлено' : 'Упражнение добавлено', 'success');
      }
      setEditingExercise(null);
    } catch {
      onNotify('Ошибка сохранения упражнения', 'error');
    }
  };

  const handleDeleteExercise = async (id: string) => {
    try {
      await deleteExerciseSafely(id);
      setEditingExercise(null);
      onNotify('Упражнение удалено', 'info');
    } catch {
      onNotify('Ошибка удаления упражнения', 'error');
    }
  };

  const handleSaveDay = async (
    payload: Omit<ProgramDay, 'id' | 'order'> & { id?: string },
  ) => {
    const record: ProgramDay = {
      id: payload.id ?? createId('day'),
      name: payload.name,
      shortLabel: payload.shortLabel,
      description: payload.description,
      exerciseIds: payload.exerciseIds,
      order: editingDay?.order ?? programDays.length,
    };
    try {
      await db.programDays.put(record);
      setEditingDay(null);
      onNotify('День программы сохранён', 'success');
    } catch {
      onNotify('Ошибка сохранения дня', 'error');
    }
  };

  const handleDeleteDay = async (id: string) => {
    try {
      await db.programDays.delete(id);
      setEditingDay(null);
      onNotify('День программы удалён', 'info');
    } catch {
      onNotify('Ошибка удаления дня', 'error');
    }
  };

  const handleMoveProgramDay = async (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= programDays.length) return;
    const reordered = [...programDays];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    try {
      await db.transaction('rw', db.programDays, async () => {
        for (let i = 0; i < reordered.length; i++) {
          await db.programDays.put({ ...reordered[i], order: i });
        }
      });
    } catch {
      onNotify('Ошибка изменения порядка', 'error');
    }
  };

  const handleExportJson = async () => {
    try {
      const payload = await createFullBackupPayload();
      triggerFileDownload(
        JSON.stringify(payload, null, 2),
        `training-plan-backup-${getTodayIsoDate()}.json`,
        'application/json;charset=utf-8',
      );
      onNotify('Бэкап JSON сохранён', 'success');
    } catch {
      onNotify('Не удалось создать JSON', 'error');
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await buildWorkoutsCsv(';');
      triggerFileDownload(
        csv,
        `training-plan-history-${getTodayIsoDate()}.csv`,
        'text/csv;charset=utf-8',
      );
      onNotify('История сохранена в CSV', 'success');
    } catch {
      onNotify('Ошибка экспорта CSV', 'error');
    }
  };

  const handleFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const validation = validateBackupJson(text);
      if (!validation.valid) {
        onNotify(validation.error ?? 'Ошибка формата JSON', 'error');
        return;
      }
      setPendingImport(validation);
    } catch {
      onNotify('Не удалось прочитать файл', 'error');
    }
  };

  const confirmRestoreJson = async () => {
    if (!pendingImport?.payload) return;
    try {
      await restoreFromBackupPayload(pendingImport.payload);
      setPendingImport(null);
      onNotify('База восстановлена из бэкапа', 'success');
    } catch {
      onNotify('Ошибка восстановления базы', 'error');
    }
  };

  const runDataReset = async () => {
    try {
      if (confirmAction === 'demo') {
        await resetToDemoData();
        onNotify('Загружены демо-данные', 'success');
      } else if (confirmAction === 'clean') {
        await clearWorkoutHistoryOnly();
        onNotify('История очищена', 'info');
      }
    } catch {
      onNotify('Ошибка сброса данных', 'error');
    }
    setConfirmAction(null);
  };

  const currentTheme = settings.theme ?? 'dark';

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start lg:gap-6">
      {/* Left Column on PC: Core Parameters + Backups */}
      <div className="space-y-4">
        {/* 1. Core Parameters */}
        <section className="space-y-3.5 rounded-2xl border border-border-subtle bg-surface p-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Основные параметры
            </h2>
            <button
              type="button"
              onClick={() =>
                updateSettings({ theme: currentTheme === 'dark' ? 'light' : 'dark' })
              }
              aria-label="Переключить тему"
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-text-muted hover:bg-surface-hover hover:text-text-primary active:scale-95"
            >
              {currentTheme === 'dark' ? (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  Тёмная
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  Светлая
                </>
              )}
            </button>
          </div>

          {/* Global Rounding Step */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-text-secondary">Шаг округления весов (кг)</span>
              <span className="font-mono font-semibold text-sky-400">
                {settings.globalRoundingStep} кг
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {ROUNDING_STEPS.map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => updateSettings({ globalRoundingStep: step })}
                  className={`min-h-[44px] rounded-xl border font-mono text-xs font-semibold transition-colors active:scale-95 ${
                    settings.globalRoundingStep === step
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-400'
                      : 'border-border-subtle bg-bg-elevated text-text-muted hover:bg-surface-hover'
                  }`}
                >
                  {step}
                </button>
              ))}
            </div>
          </div>

          {/* Bodyweight */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border-muted bg-bg-elevated px-3 py-2">
            <div>
              <div className="text-xs font-medium text-text-primary">
                Собственный вес (кг)
              </div>
              <div className="text-[11px] text-text-muted">
                Для подтягиваний с доп. весом
              </div>
            </div>
            <NumericInput
              value={settings.bodyweightKg}
              min={25}
              max={250}
              onCommit={(bw) => updateSettings({ bodyweightKg: bw })}
              ariaLabel="Собственный вес"
              className="h-11 w-20 rounded-xl border border-border-subtle bg-bg-input px-2 text-center font-mono text-sm font-semibold text-text-primary"
            />
          </div>
        </section>

        {/* 4. Data & Backups */}
        <section className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3.5">
          <div className="flex items-center gap-2 pb-1">
            <Database className="h-4 w-4 text-sky-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Бэкапы и данные
            </h2>
          </div>

          <button
            type="button"
            onClick={handleExportJson}
            className="flex min-h-[46px] w-full items-center justify-between rounded-xl border border-border-subtle bg-bg-elevated px-3.5 text-sm font-medium text-text-primary hover:bg-surface-hover active:scale-[0.99]"
          >
            <span className="flex items-center gap-2.5">
              <Download className="h-4 w-4 text-sky-400" />
              Экспорт базы (JSON)
            </span>
            <span className="text-xs text-text-faint">Бэкап</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[46px] w-full items-center justify-between rounded-xl border border-border-subtle bg-bg-elevated px-3.5 text-sm font-medium text-text-primary hover:bg-surface-hover active:scale-[0.99]"
          >
            <span className="flex items-center gap-2.5">
              <Upload className="h-4 w-4 text-emerald-400" />
              Импорт из JSON
            </span>
            <span className="text-xs text-text-faint">Восстановить</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChosen}
            className="hidden"
          />

          <button
            type="button"
            onClick={handleExportCsv}
            className="flex min-h-[46px] w-full items-center justify-between rounded-xl border border-border-subtle bg-bg-elevated px-3.5 text-sm font-medium text-text-primary hover:bg-surface-hover active:scale-[0.99]"
          >
            <span className="flex items-center gap-2.5">
              <FileSpreadsheet className="h-4 w-4 text-amber-400" />
              Экспорт истории (CSV)
            </span>
            <span className="text-xs text-text-faint">Excel / Sheets</span>
          </button>

          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConfirmAction('demo')}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-subtle bg-surface-hover px-2 text-xs font-medium text-text-primary active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5 text-sky-400" />
              Демо-данные
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction('clean')}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 text-xs font-medium text-rose-400 active:scale-95"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Очистить историю
            </button>
          </div>

          {hasDemoRecords && (
            <button
              type="button"
              onClick={async () => {
                const count = await clearDemoRecordsOnly();
                onNotify(`Удалено демо-записей: ${count}`, 'info');
              }}
              className="min-h-[44px] w-full rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs font-medium text-amber-400 active:scale-95"
            >
              Убрать только демо-записи (оставить личные)
            </button>
          )}
        </section>

        {/* 5. PWA App Updates (iOS / GitHub Pages) */}
        {(onCheckAndUpdate || onForceHardRefresh) && (
          <section className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3.5">
            <div className="flex items-center justify-between gap-2 pb-1">
              <div className="flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-sky-400" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Обновление приложения
                </h2>
              </div>
              {updateAvailable && (
                <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-400">
                  Новая версия
                </span>
              )}
            </div>

            {onCheckAndUpdate && (
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => {
                  void onCheckAndUpdate();
                }}
                className={`flex min-h-[46px] w-full items-center justify-between rounded-xl border px-3.5 text-sm font-medium active:scale-[0.99] disabled:opacity-60 ${
                  updateAvailable
                    ? 'border-sky-500/50 bg-sky-500/15 text-sky-400'
                    : 'border-border-subtle bg-bg-elevated text-text-primary hover:bg-surface-hover'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <RefreshCw
                    className={`h-4 w-4 text-sky-400 ${checkingUpdate ? 'animate-spin' : ''}`}
                  />
                  {updateAvailable ? 'Установить обновление' : 'Проверить обновления'}
                </span>
                <span className="text-xs text-text-faint">
                  {checkingUpdate ? 'Проверка...' : 'PWA'}
                </span>
              </button>
            )}

            {onForceHardRefresh && (
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => {
                  void onForceHardRefresh();
                }}
                className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-border-muted bg-bg-elevated/60 px-3.5 text-xs font-medium text-text-muted hover:bg-surface-hover hover:text-text-primary active:scale-[0.99] disabled:opacity-60"
              >
                <span>Сбросить кэш и перезагрузить</span>
                <span className="text-[11px] text-text-faint">данные сохранятся</span>
              </button>
            )}
          </section>
        )}
      </div>

      {/* Right Column on PC: Program Days + Exercise Directory */}
      <div className="space-y-4">
        {/* 2. Pinned Program Days */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Тренировочные дни ({programDays.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setEditingDay(null);
                setDaySheetOpen(true);
              }}
              className="flex min-h-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-sky-400 hover:bg-sky-500/10"
            >
              <Plus className="h-3.5 w-3.5" />
              День
            </button>
          </div>

          <div className="space-y-1.5">
            {programDays.map((day, idx) => (
              <div
                key={day.id}
                className="flex min-h-[54px] items-center justify-between gap-1 rounded-2xl border border-border-muted bg-surface px-2.5 py-1.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setEditingDay(day);
                    setDaySheetOpen(true);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-1 text-left"
                >
                  <span className="shrink-0 whitespace-nowrap rounded-md bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-400">
                    {day.shortLabel}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-text-primary">
                      {getCleanDayTitle(day)}
                    </div>
                    <div className="text-xs text-text-muted">
                      Упражнений: {day.exerciseIds.length}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveProgramDay(idx, idx - 1)}
                    aria-label="Выше"
                    className="flex h-11 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover disabled:opacity-30"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === programDays.length - 1}
                    onClick={() => handleMoveProgramDay(idx, idx + 1)}
                    aria-label="Ниже"
                    className="flex h-11 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover disabled:opacity-30"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDay(day);
                      setDaySheetOpen(true);
                    }}
                    aria-label="Редактировать день"
                    className="flex h-11 w-9 items-center justify-center rounded-lg text-text-faint hover:bg-surface-hover"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Exercise Directory */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Упражнения ({exercises.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setEditingExercise(null);
                setExerciseSheetOpen(true);
              }}
              className="flex min-h-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-sky-400 hover:bg-sky-500/10"
            >
              <Plus className="h-3.5 w-3.5" />
              Упражнение
            </button>
          </div>

          <div className="space-y-1.5">
            {exercises.map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => {
                  setEditingExercise(ex);
                  setExerciseSheetOpen(true);
                }}
                className="flex min-h-[54px] w-full items-center justify-between gap-2 rounded-2xl border border-border-muted bg-surface px-3.5 py-2 text-left hover:bg-surface-hover active:scale-[0.99]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-text-primary">
                      {ex.name}
                    </span>
                    {ex.laterality === 'unilateral' && (
                      <span className="shrink-0 whitespace-nowrap rounded bg-surface-hover px-1.5 py-0.5 text-[10px] font-semibold text-sky-400">
                        П+Л
                      </span>
                    )}
                  </div>
                  <div className="truncate text-xs text-text-muted">
                    {ex.category}
                    {ex.includeBodyweight ? ' · +тело' : ''}
                    {ex.customRoundingStep ? ` · шаг ${ex.customRoundingStep} кг` : ''}
                    {getExerciseTags(ex).length > 0
                      ? ` · теги: ${getExerciseTags(ex)
                          .map((t) => t.name)
                          .join(', ')}`
                      : ''}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-text-faint" />
              </button>
            ))}
          </div>
        </section>
      </div>

      <ExerciseEditorSheet
        open={exerciseSheetOpen}
        initialExercise={editingExercise}
        globalRoundingStep={settings.globalRoundingStep}
        historicalSetsCount={editingExerciseImpact.sets}
        linkedGoalsCount={editingExerciseImpact.goals}
        onClose={() => {
          setExerciseSheetOpen(false);
          setEditingExercise(null);
        }}
        onSave={handleSaveExercise}
        onDelete={handleDeleteExercise}
      />

      <ProgramDayEditorSheet
        open={daySheetOpen}
        initialDay={editingDay}
        allExercises={exercises}
        canDelete={programDays.length > 1}
        onClose={() => {
          setDaySheetOpen(false);
          setEditingDay(null);
        }}
        onSave={handleSaveDay}
        onDelete={handleDeleteDay}
      />

      <BottomSheet
        open={pendingImport !== null}
        onClose={() => setPendingImport(null)}
        title="Подтвердить импорт JSON"
        subtitle="Текущая база будет заменена данными из файла"
      >
        {pendingImport?.summary && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-border-muted bg-bg-elevated p-3 text-xs">
              <div>
                Упражнения:{' '}
                <strong className="font-mono text-text-primary">
                  {pendingImport.summary.exercises}
                </strong>
              </div>
              <div>
                Дни:{' '}
                <strong className="font-mono text-text-primary">
                  {pendingImport.summary.programDays}
                </strong>
              </div>
              <div>
                Тренировки:{' '}
                <strong className="font-mono text-text-primary">
                  {pendingImport.summary.workouts}
                </strong>
              </div>
              <div>
                Режимы:{' '}
                <strong className="font-mono text-text-primary">
                  {pendingImport.summary.cycles}
                </strong>
              </div>
              <div>
                Цели:{' '}
                <strong className="font-mono text-text-primary">
                  {pendingImport.summary.goals}
                </strong>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="min-h-[46px] flex-1 rounded-xl border border-border-subtle bg-surface-hover text-sm font-medium text-text-primary"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={confirmRestoreJson}
                className="min-h-[46px] flex-1 rounded-xl bg-emerald-500 text-sm font-semibold text-[#0B140F]"
              >
                Восстановить
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      <ConfirmSheet
        open={confirmAction !== null}
        title={
          confirmAction === 'demo'
            ? 'Загрузить демо-данные?'
            : 'Очистить всю историю?'
        }
        description={
          confirmAction === 'demo'
            ? 'Текущие данные заменятся шаблоном 3+1 и демо-историей.'
            : 'Упражнения, дни, режимы и цели останутся; записи тренировок будут удалены.'
        }
        confirmLabel="Подтвердить"
        destructive={confirmAction === 'clean'}
        onCancel={() => setConfirmAction(null)}
        onConfirm={runDataReset}
      />
    </div>
  );
}
