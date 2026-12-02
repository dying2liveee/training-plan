import {
  EXERCISE_CATEGORIES,
  formatRir,
  getExerciseTags,
  normalizeExerciseCategory,
  type AppSettings,
  type Exercise,
  type ExerciseCategory,
  type ExerciseTag,
  type Goal,
  type PeriodizationCycle,
  type ProgramDay,
  type SparringSession,
  type WorkoutSession,
  type WorkoutSet,
} from '../types/domain';
import { calculateSetE1RM } from '../domain/e1rm';
import {
  buildLegacyExerciseTag,
  db,
  getLegacyStaticTagId,
  getLegacyStrapTagId,
} from './database';

export interface BackupPayload {
  schemaVersion: 2;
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

const LEGACY_CATEGORIES = new Set([
  'База',
  'Армрестлинг',
  'Жим',
  'Тяга',
  'Подсобка',
]);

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

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidHand(v: unknown): boolean {
  return v === 'both' || v === 'right' || v === 'left';
}

const VALID_GOAL_MODES = new Set([
  'e1rm',
  'added_e1rm',
  'asymmetry',
  'bodyweight',
  'manual',
]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
    schemaVersion: 2,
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
 * Supports both schemaVersion 2 (current) and schemaVersion 1 (automatically migrated to v2).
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

  const schemaVersion = parsed.schemaVersion;
  if (
    parsed.app !== 'training-plan-2.0' ||
    (schemaVersion !== 1 && schemaVersion !== 2)
  ) {
    return {
      valid: false,
      error: 'Файл не совместим с «Тренировочный план 2.0» (schemaVersion 1 или 2).',
    };
  }
  const isLegacyV1 = schemaVersion === 1;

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

  // Validate and normalize exercises
  const exerciseIds = new Set<string>();
  const normalizedExercises: Exercise[] = [];
  for (let i = 0; i < (data.exercises as unknown[]).length; i++) {
    const ex = (data.exercises as unknown[])[i] as Record<string, unknown>;
    exerciseIds.add(ex.id as string);
    const validCat =
      typeof ex.category === 'string' &&
      (isLegacyV1
        ? LEGACY_CATEGORIES.has(ex.category)
        : EXERCISE_CATEGORIES.includes(ex.category as ExerciseCategory));
    if (
      typeof ex.name !== 'string' ||
      ex.name.trim() === '' ||
      (ex.laterality !== 'bilateral' && ex.laterality !== 'unilateral') ||
      !validCat ||
      typeof ex.includeBodyweight !== 'boolean' ||
      !isFiniteNumber(ex.createdAt) ||
      (ex.customRoundingStep !== null &&
        ex.customRoundingStep !== undefined &&
        (!isFiniteNumber(ex.customRoundingStep) || ex.customRoundingStep <= 0)) ||
      (ex.manualStart1RM !== null &&
        ex.manualStart1RM !== undefined &&
        !isFiniteNumber(ex.manualStart1RM)) ||
      (ex.manualStart1RMRight !== null &&
        ex.manualStart1RMRight !== undefined &&
        !isFiniteNumber(ex.manualStart1RMRight)) ||
      (ex.manualStart1RMLeft !== null &&
        ex.manualStart1RMLeft !== undefined &&
        !isFiniteNumber(ex.manualStart1RMLeft))
    ) {
      return { valid: false, error: `Некорректное упражнение в exercises[${i}].` };
    }

    const normalizedTags: ExerciseTag[] = [];
    if (!isLegacyV1) {
      if (!Array.isArray(ex.tags)) {
        return { valid: false, error: `Поле tags отсутствует в exercises[${i}].` };
      }
      const seenTagIds = new Set<string>();
      for (let tIdx = 0; tIdx < ex.tags.length; tIdx++) {
        const tag = ex.tags[tIdx];
        if (
          !isObject(tag) ||
          typeof tag.id !== 'string' ||
          tag.id.trim() === '' ||
          seenTagIds.has(tag.id) ||
          typeof tag.name !== 'string' ||
          tag.name.trim() === '' ||
          typeof tag.isStatic !== 'boolean' ||
          (tag.manualStart1RM !== null &&
            tag.manualStart1RM !== undefined &&
            !isFiniteNumber(tag.manualStart1RM)) ||
          (tag.manualStart1RMRight !== null &&
            tag.manualStart1RMRight !== undefined &&
            !isFiniteNumber(tag.manualStart1RMRight)) ||
          (tag.manualStart1RMLeft !== null &&
            tag.manualStart1RMLeft !== undefined &&
            !isFiniteNumber(tag.manualStart1RMLeft))
        ) {
          return {
            valid: false,
            error: `Некорректный тег в exercises[${i}].tags[${tIdx}].`,
          };
        }
        seenTagIds.add(tag.id);
        normalizedTags.push({
          id: tag.id,
          name: tag.name.trim(),
          isStatic: tag.isStatic,
          manualStart1RM:
            tag.manualStart1RM !== undefined ? (tag.manualStart1RM as number | null) : null,
          manualStart1RMRight:
            tag.manualStart1RMRight !== undefined
              ? (tag.manualStart1RMRight as number | null)
              : null,
          manualStart1RMLeft:
            tag.manualStart1RMLeft !== undefined
              ? (tag.manualStart1RMLeft as number | null)
              : null,
        });
      }
    }

    normalizedExercises.push({
      id: ex.id as string,
      name: ex.name,
      laterality: ex.laterality,
      category: normalizeExerciseCategory(ex.category),
      includeBodyweight: ex.includeBodyweight,
      customRoundingStep: (ex.customRoundingStep as number | null) ?? null,
      manualStart1RM: (ex.manualStart1RM as number | null) ?? null,
      manualStart1RMRight: (ex.manualStart1RMRight as number | null) ?? null,
      manualStart1RMLeft: (ex.manualStart1RMLeft as number | null) ?? null,
      tags: normalizedTags,
      notes: typeof ex.notes === 'string' ? ex.notes : undefined,
      createdAt: ex.createdAt,
    });
  }

  // Validate programDays
  for (let i = 0; i < (data.programDays as unknown[]).length; i++) {
    const day = (data.programDays as unknown[])[i] as Record<string, unknown>;
    if (
      typeof day.name !== 'string' ||
      typeof day.shortLabel !== 'string' ||
      !isFiniteNumber(day.order) ||
      !Array.isArray(day.exerciseIds) ||
      !day.exerciseIds.every(
        (exId) => typeof exId === 'string' && exerciseIds.has(exId),
      )
    ) {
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
      !isFiniteNumber(c.activeWeekIndex) ||
      !Number.isInteger(c.activeWeekIndex) ||
      c.activeWeekIndex < 0 ||
      c.activeWeekIndex >= c.weeks.length ||
      !isFiniteNumber(c.cycleNumber) ||
      c.cycleNumber < 1 ||
      typeof c.weekStartedAt !== 'string' ||
      typeof c.autoAdvanceWeekly !== 'boolean' ||
      !isFiniteNumber(c.updatedAt) ||
      (c.exerciseOverrides !== undefined && !isObject(c.exerciseOverrides))
    ) {
      return {
        valid: false,
        error: `Некорректный цикл периодизации в cycles[${i}] (нужно минимум 2 недели и корректный activeWeekIndex).`,
      };
    }
    const weekIds = new Set<string>();
    for (let j = 0; j < c.weeks.length; j++) {
      const w = c.weeks[j];
      if (
        !isObject(w) ||
        typeof w.id !== 'string' ||
        w.id.trim() === '' ||
        weekIds.has(w.id) ||
        typeof w.name !== 'string' ||
        (w.percentMode !== 'exact' && w.percentMode !== 'range') ||
        !isFiniteNumber(w.targetPercentMin) ||
        w.targetPercentMin <= 0 ||
        !isFiniteNumber(w.targetPercentMax) ||
        w.targetPercentMax <= 0 ||
        !isFiniteNumber(w.targetSets) ||
        w.targetSets < 1 ||
        !isFiniteNumber(w.targetRepsMin) ||
        w.targetRepsMin < 1 ||
        !isFiniteNumber(w.targetRepsMax) ||
        w.targetRepsMax < 1 ||
        (w.targetRir !== null && (!isFiniteNumber(w.targetRir) || w.targetRir < 0)) ||
        !isFiniteNumber(w.volumeMultiplier) ||
        w.volumeMultiplier <= 0 ||
        !isFiniteNumber(w.intensityMultiplier) ||
        w.intensityMultiplier <= 0
      ) {
        return { valid: false, error: `Некорректная неделя в cycles[${i}].weeks[${j}].` };
      }
      weekIds.add(w.id);
    }
  }

  // Validate and normalize workouts and nested sets
  const normalizedWorkouts: WorkoutSession[] = [];
  const legacyTagsNeededByExercise = new Map<
    string,
    { needStatic: boolean; needStrap: boolean }
  >();
  for (let i = 0; i < (data.workouts as unknown[]).length; i++) {
    const w = (data.workouts as unknown[])[i] as Record<string, unknown>;
    if (
      typeof w.date !== 'string' ||
      !ISO_DATE_RE.test(w.date) ||
      !isFiniteNumber(w.startedAt) ||
      (w.finishedAt !== null && !isFiniteNumber(w.finishedAt)) ||
      typeof w.programDayName !== 'string' ||
      !isFiniteNumber(w.bodyweightKg) ||
      w.bodyweightKg <= 0 ||
      typeof w.notes !== 'string' ||
      !Array.isArray(w.sets) ||
      !Array.isArray(w.exerciseIds) ||
      !w.exerciseIds.every((id) => typeof id === 'string')
    ) {
      return { valid: false, error: `Некорректная тренировка в workouts[${i}].` };
    }
    const seenSetIds = new Set<string>();
    const normalizedSets: WorkoutSet[] = [];
    for (let j = 0; j < w.sets.length; j++) {
      const s = w.sets[j];
      if (
        !isObject(s) ||
        typeof s.id !== 'string' ||
        s.id.trim() === '' ||
        seenSetIds.has(s.id) ||
        typeof s.exerciseId !== 'string' ||
        s.exerciseId.trim() === '' ||
        !isValidHand(s.hand) ||
        !isFiniteNumber(s.weight) ||
        !isFiniteNumber(s.reps) ||
        s.reps < 0 ||
        (s.rir !== null && !isFiniteNumber(s.rir)) ||
        (s.bodyweightKg !== null &&
          s.bodyweightKg !== undefined &&
          (!isFiniteNumber(s.bodyweightKg) || s.bodyweightKg <= 0)) ||
        !isFiniteNumber(s.loggedAt)
      ) {
        return {
          valid: false,
          error: `Некорректный подход в workouts[${i}].sets[${j}].`,
        };
      }

      let isWarmup: boolean;
      let tagId: string | null;
      let tagNameSnapshot: string | null;
      let isStatic: boolean;

      if (isLegacyV1) {
        if (
          !isObject(s.tags) ||
          typeof s.tags.strap !== 'boolean' ||
          typeof s.tags.static !== 'boolean' ||
          typeof s.tags.warmup !== 'boolean'
        ) {
          return {
            valid: false,
            error: `Некорректный подход в workouts[${i}].sets[${j}].`,
          };
        }
        isWarmup = s.tags.warmup;
        isStatic = s.tags.static;
        if (s.tags.static) {
          tagId = getLegacyStaticTagId(s.exerciseId);
          tagNameSnapshot = 'Статика';
          const entry = legacyTagsNeededByExercise.get(s.exerciseId) ?? {
            needStatic: false,
            needStrap: false,
          };
          entry.needStatic = true;
          legacyTagsNeededByExercise.set(s.exerciseId, entry);
        } else if (s.tags.strap) {
          tagId = getLegacyStrapTagId(s.exerciseId);
          tagNameSnapshot = 'Лямка';
          const entry = legacyTagsNeededByExercise.get(s.exerciseId) ?? {
            needStatic: false,
            needStrap: false,
          };
          entry.needStrap = true;
          legacyTagsNeededByExercise.set(s.exerciseId, entry);
        } else {
          tagId = null;
          tagNameSnapshot = null;
        }
      } else {
        if (
          typeof s.isWarmup !== 'boolean' ||
          (s.tagId !== null && (typeof s.tagId !== 'string' || s.tagId.trim() === '')) ||
          typeof s.isStatic !== 'boolean' ||
          (s.tagNameSnapshot !== undefined &&
            s.tagNameSnapshot !== null &&
            typeof s.tagNameSnapshot !== 'string')
        ) {
          return {
            valid: false,
            error: `Некорректный подход в workouts[${i}].sets[${j}].`,
          };
        }
        isWarmup = s.isWarmup;
        tagId = s.tagId;
        tagNameSnapshot = (s.tagNameSnapshot as string | null) ?? null;
        isStatic = s.isStatic;
      }

      seenSetIds.add(s.id);
      normalizedSets.push({
        id: s.id,
        exerciseId: s.exerciseId,
        exerciseNameSnapshot:
          typeof s.exerciseNameSnapshot === 'string'
            ? s.exerciseNameSnapshot
            : undefined,
        hand: s.hand as WorkoutSet['hand'],
        weight: s.weight,
        reps: s.reps,
        rir: isWarmup ? null : (s.rir as number | null),
        isWarmup,
        tagId,
        tagNameSnapshot,
        isStatic,
        bodyweightKg:
          s.bodyweightKg !== undefined ? (s.bodyweightKg as number | null) : undefined,
        loggedAt: s.loggedAt,
      });
    }

    normalizedWorkouts.push({
      ...(w as unknown as WorkoutSession),
      sets: normalizedSets,
    });
  }

  // Attach auto-migrated v1 custom tags ("Статика" / "Лямка") onto normalized exercises
  if (isLegacyV1 && legacyTagsNeededByExercise.size > 0) {
    for (const ex of normalizedExercises) {
      const needed = legacyTagsNeededByExercise.get(ex.id);
      if (!needed) continue;
      if (needed.needStatic && !ex.tags.some((t) => t.id === getLegacyStaticTagId(ex.id))) {
        ex.tags.push(buildLegacyExerciseTag(ex.id, 'static'));
      }
      if (needed.needStrap && !ex.tags.some((t) => t.id === getLegacyStrapTagId(ex.id))) {
        ex.tags.push(buildLegacyExerciseTag(ex.id, 'strap'));
      }
    }
  }

  // Validate and normalize goals
  const normalizedGoals: Goal[] = [];
  for (let i = 0; i < (data.goals as unknown[]).length; i++) {
    const g = (data.goals as unknown[])[i] as Record<string, unknown>;
    if (
      typeof g.title !== 'string' ||
      (g.exerciseId !== null && typeof g.exerciseId !== 'string') ||
      (g.tagId !== undefined && g.tagId !== null && typeof g.tagId !== 'string') ||
      !isValidHand(g.hand) ||
      !isFiniteNumber(g.targetValue) ||
      !isFiniteNumber(g.startValue) ||
      typeof g.metricMode !== 'string' ||
      !VALID_GOAL_MODES.has(g.metricMode) ||
      typeof g.unit !== 'string' ||
      !isFiniteNumber(g.createdAt)
    ) {
      return { valid: false, error: `Некорректная цель в goals[${i}].` };
    }
    normalizedGoals.push({
      ...(g as unknown as Goal),
      tagId: typeof g.tagId === 'string' ? g.tagId : null,
    });
  }

  // Validate settings & activeCycleId reference
  const settings = data.settings;
  if (
    !isObject(settings) ||
    settings.id !== 'singleton' ||
    !isFiniteNumber(settings.globalRoundingStep) ||
    settings.globalRoundingStep <= 0 ||
    !isFiniteNumber(settings.bodyweightKg) ||
    settings.bodyweightKg <= 0 ||
    typeof settings.activeCycleId !== 'string' ||
    !cycleIds.has(settings.activeCycleId) ||
    (settings.theme !== undefined &&
      settings.theme !== 'dark' &&
      settings.theme !== 'light')
  ) {
    return {
      valid: false,
      error: 'Некорректная секция data.settings или activeCycleId не найден в cycles.',
    };
  }

  const payload: BackupPayload = {
    schemaVersion: 2,
    app: 'training-plan-2.0',
    exportedAt:
      typeof parsed.exportedAt === 'string'
        ? parsed.exportedAt
        : new Date().toISOString(),
    data: {
      exercises: normalizedExercises,
      programDays: data.programDays as ProgramDay[],
      cycles: data.cycles as PeriodizationCycle[],
      workouts: normalizedWorkouts,
      sparrings: [],
      goals: normalizedGoals,
      settings: settings as unknown as AppSettings,
    },
  };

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
    'Тег',
    'Рука',
    'Вес (кг)',
    'Повт./Сек.',
    'RIR',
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
      const tagLabel = set.tagId
        ? (getExerciseTags(ex).find((t) => t.id === set.tagId)?.name ??
          set.tagNameSnapshot ??
          '')
        : '';
      const rirLabel = set.isWarmup
        ? 'Разминка'
        : set.rir !== null
          ? formatRir(set.rir)
          : '';

      rows.push(
        [
          cellText(w.date),
          cellText(w.programDayName),
          cellNum(w.cycleNumber),
          cellText(w.weekName),
          cellText(exLabel),
          cellText(tagLabel),
          cellText(handLabel),
          cellNum(set.weight),
          cellNum(set.reps),
          cellText(rirLabel),
          cellText(set.isStatic ? 'Да' : ''),
          cellText(set.isWarmup ? 'Да' : ''),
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
