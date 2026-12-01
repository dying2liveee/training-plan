import {
  formatRir,
  type AppSettings,
  type Exercise,
  type Goal,
  type PeriodizationCycle,
  type ProgramDay,
  type SparringSession,
  type WorkoutSession,
} from '../types/domain';
import { calculateSetE1RM } from '../domain/e1rm';
import { db } from './database';

export interface BackupPayload {
  schemaVersion: 1;
  app: 'training-plan-2.0';
  exportedAt: string;
  data: {
    exercises: Exercise[];
    programDays: ProgramDay[];
    cycles: PeriodizationCycle[];
    workouts: WorkoutSession[];
    sparrings?: SparringSession[];
    goals: Goal[];
    settings: AppSettings;
  };
}

export interface BackupValidationResult {
  valid: boolean;
  error?: string;
  payload?: BackupPayload;
  summary?: {
    exercises: number;
    programDays: number;
    cycles: number;
    workouts: number;
    goals: number;
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function checkUniqueStringIds(items: unknown[], label: string): string | null {
  const seen = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!isObject(item) || typeof item.id !== 'string' || item.id.trim() === '') {
      return `Некорректный id в ${label}[${i}].`;
    }
    if (seen.has(item.id)) {
      return `Обнаружен дубликат id "${item.id}" в ${label}.`;
    }
    seen.add(item.id);
  }
  return null;
}

export async function createFullBackupPayload(): Promise<BackupPayload> {
  const [exercises, programDays, cycles, workouts, goals, settings] =
    await Promise.all([
      db.exercises.toArray(),
      db.programDays.toArray(),
      db.cycles.toArray(),
      db.workouts.toArray(),
      db.goals.toArray(),
      db.settings.get('singleton'),
    ]);

  if (!settings) {
    throw new Error('Настройки приложения не найдены в базе данных.');
  }

  return {
    schemaVersion: 1,
    app: 'training-plan-2.0',
    exportedAt: new Date().toISOString(),
    data: {
      exercises,
      programDays,
      cycles,
      workouts,
      sparrings: [],
      goals,
      settings,
    },
  };
}

/**
 * Strictly validates JSON backup structure, entity fields, duplicate IDs, and foreign references.
 */
export function validateBackupJson(rawText: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, error: 'Файл не является корректным JSON.' };
  }

  if (!isObject(parsed)) {
    return { valid: false, error: 'Неверная структура файла резервной копии.' };
  }

  if (parsed.app !== 'training-plan-2.0' || parsed.schemaVersion !== 1) {
    return {
      valid: false,
      error: 'Файл не совместим с «Тренировочный план 2.0» (schemaVersion 1).',
    };
  }

  if (!isObject(parsed.data)) {
    return { valid: false, error: 'Отсутствует секция data.' };
  }

  const data = parsed.data;
  const requiredArrays = [
    'exercises',
    'programDays',
    'cycles',
    'workouts',
    'goals',
  ] as const;

  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      return { valid: false, error: `Поле data.${key} должно быть массивом.` };
    }
    const idErr = checkUniqueStringIds(data[key] as unknown[], `data.${key}`);
    if (idErr) return { valid: false, error: idErr };
  }

  // Validate exercises
  for (let i = 0; i < (data.exercises as unknown[]).length; i++) {
    const ex = (data.exercises as unknown[])[i] as Record<string, unknown>;
    if (
      typeof ex.name !== 'string' ||
      (ex.laterality !== 'bilateral' && ex.laterality !== 'unilateral') ||
      typeof ex.includeBodyweight !== 'boolean'
    ) {
      return { valid: false, error: `Некорректное упражнение в exercises[${i}].` };
    }
  }

  // Validate programDays
  for (let i = 0; i < (data.programDays as unknown[]).length; i++) {
    const day = (data.programDays as unknown[])[i] as Record<string, unknown>;
    if (typeof day.name !== 'string' || !Array.isArray(day.exerciseIds)) {
      return { valid: false, error: `Некорректный день программы в programDays[${i}].` };
    }
  }

  // Validate cycles
  const cyclesArr = data.cycles as Record<string, unknown>[];
  if (cyclesArr.length === 0) {
    return {
      valid: false,
      error: 'В резервной копии должен быть хотя бы один цикл периодизации.',
    };
  }
  const cycleIds = new Set<string>();
  for (let i = 0; i < cyclesArr.length; i++) {
    const c = cyclesArr[i];
    cycleIds.add(c.id as string);
    if (
      typeof c.name !== 'string' ||
      !Array.isArray(c.weeks) ||
      c.weeks.length < 2 ||
      typeof c.activeWeekIndex !== 'number'
    ) {
      return {
        valid: false,
        error: `Некорректный цикл периодизации в cycles[${i}] (нужно минимум 2 недели).`,
      };
    }
    for (let j = 0; j < c.weeks.length; j++) {
      const w = c.weeks[j];
      if (
        !isObject(w) ||
        typeof w.name !== 'string' ||
        typeof w.targetPercentMin !== 'number' ||
        typeof w.targetSets !== 'number'
      ) {
        return { valid: false, error: `Некорректная неделя в cycles[${i}].weeks[${j}].` };
      }
    }
  }

  // Validate workouts
  for (let i = 0; i < (data.workouts as unknown[]).length; i++) {
    const w = (data.workouts as unknown[])[i] as Record<string, unknown>;
    if (
      typeof w.date !== 'string' ||
      typeof w.startedAt !== 'number' ||
      !Array.isArray(w.sets) ||
      !Array.isArray(w.exerciseIds)
    ) {
      return { valid: false, error: `Некорректная тренировка в workouts[${i}].` };
    }
  }

  // Validate goals
  for (let i = 0; i < (data.goals as unknown[]).length; i++) {
    const g = (data.goals as unknown[])[i] as Record<string, unknown>;
    if (typeof g.title !== 'string' || typeof g.targetValue !== 'number') {
      return { valid: false, error: `Некорректная цель в goals[${i}].` };
    }
  }

  // Validate settings & activeCycleId reference
  const settings = data.settings;
  if (
    !isObject(settings) ||
    settings.id !== 'singleton' ||
    typeof settings.globalRoundingStep !== 'number' ||
    settings.globalRoundingStep <= 0 ||
    typeof settings.bodyweightKg !== 'number' ||
    typeof settings.activeCycleId !== 'string' ||
    !cycleIds.has(settings.activeCycleId)
  ) {
    return {
      valid: false,
      error: 'Некорректная секция data.settings или activeCycleId не найден в cycles.',
    };
  }

  const payload = parsed as unknown as BackupPayload;
  return {
    valid: true,
    payload,
    summary: {
      exercises: payload.data.exercises.length,
      programDays: payload.data.programDays.length,
      cycles: payload.data.cycles.length,
      workouts: payload.data.workouts.length,
      goals: payload.data.goals.length,
    },
  };
}

export async function restoreFromBackupPayload(payload: BackupPayload): Promise<void> {
  const { exercises, programDays, cycles, workouts, goals, settings } =
    payload.data;

  await db.transaction(
    'rw',
    [db.exercises, db.programDays, db.cycles, db.workouts, db.sparrings, db.goals, db.settings],
    async () => {
      await Promise.all([
        db.exercises.clear(),
        db.programDays.clear(),
        db.cycles.clear(),
        db.workouts.clear(),
        db.sparrings.clear(),
        db.goals.clear(),
        db.settings.clear(),
      ]);

      if (exercises.length > 0) await db.exercises.bulkAdd(exercises);
      if (programDays.length > 0) await db.programDays.bulkAdd(programDays);
      if (cycles.length > 0) await db.cycles.bulkAdd(cycles);
      if (workouts.length > 0) await db.workouts.bulkAdd(workouts);
      if (goals.length > 0) await db.goals.bulkAdd(goals);
      await db.settings.add(settings);
    },
  );
}

/**
 * Prevents CSV Formula Injection (=, +, -, @, tab, CR) on text cells and properly quotes delimiters.
 */
export function sanitizeAndEscapeCsvCell(
  value: string | number | null | undefined,
  isTextField = true,
  delimiter = ';',
): string {
  if (value == null || value === '') return '';
  let str = String(value);

  if (isTextField && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  const needsQuote =
    str.includes(delimiter) ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r') ||
    str.includes(',');

  if (needsQuote) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function buildWorkoutsCsv(delimiter: ';' | ',' = ';'): Promise<string> {
  const [exercises, workouts, settings] = await Promise.all([
    db.exercises.toArray(),
    db.workouts.orderBy('startedAt').reverse().toArray(),
    db.settings.get('singleton'),
  ]);

  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const defaultBw = settings?.bodyweightKg ?? 85;

  const headers = [
    'Дата',
    'День / Сессия',
    'Цикл',
    'Неделя',
    'Упражнение',
    'Рука',
    'Вес (кг)',
    'Повт./Сек.',
    'RIR',
    'Лямка',
    'Статика',
    'Разминка',
    'Оценочный 1ПМ (кг)',
    'Заметки',
  ];

  const cellText = (v: string | null | undefined) =>
    sanitizeAndEscapeCsvCell(v, true, delimiter);
  const cellNum = (v: number | null | undefined) =>
    sanitizeAndEscapeCsvCell(v, false, delimiter);

  const rows: string[] = [headers.map((h) => cellText(h)).join(delimiter)];

  for (const w of workouts) {
    if (w.sets.length === 0) {
      rows.push(
        [
          cellText(w.date),
          cellText(w.programDayName),
          cellNum(w.cycleNumber),
          cellText(w.weekName),
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          cellText(w.notes),
        ].join(delimiter),
      );
      continue;
    }

    w.sets.forEach((set, idx) => {
      const ex = exMap.get(set.exerciseId);
      const e1rm = ex ? calculateSetE1RM(set, ex, w.bodyweightKg ?? defaultBw) : null;
      const handLabel =
        set.hand === 'right' ? 'Правая' : set.hand === 'left' ? 'Левая' : 'Общее';
      const exLabel =
        ex?.name ?? set.exerciseNameSnapshot ?? 'Удалённое упражнение';

      rows.push(
        [
          cellText(w.date),
          cellText(w.programDayName),
          cellNum(w.cycleNumber),
          cellText(w.weekName),
          cellText(exLabel),
          cellText(handLabel),
          cellNum(set.weight),
          cellNum(set.reps),
          cellText(set.rir !== null ? formatRir(set.rir) : ''),
          cellText(set.tags.strap ? 'Да' : ''),
          cellText(set.tags.static ? 'Да' : ''),
          cellText(set.tags.warmup ? 'Да' : ''),
          cellNum(e1rm),
          idx === 0 ? cellText(w.notes) : '',
        ].join(delimiter),
      );
    });
  }

  return `\uFEFF${rows.join('\r\n')}`;
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
