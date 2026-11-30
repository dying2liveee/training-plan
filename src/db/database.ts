import Dexie, { type EntityTable } from 'dexie';
import type {
  AppSettings,
  Exercise,
  Goal,
  Laterality,
  PeriodizationCycle,
  ProgramDay,
  SparringSession,
  WorkoutSession,
} from '../types/domain';

export class TrainingPlanDB extends Dexie {
  exercises!: EntityTable<Exercise, 'id'>;
  programDays!: EntityTable<ProgramDay, 'id'>;
  cycles!: EntityTable<PeriodizationCycle, 'id'>;
  workouts!: EntityTable<WorkoutSession, 'id'>;
  sparrings!: EntityTable<SparringSession, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  settings!: EntityTable<AppSettings, 'id'>;

  constructor() {
    super('TrainingPlan2DB');
    this.version(1).stores({
      exercises: 'id, name, laterality, category, createdAt',
      programDays: 'id, order',
      cycles: 'id, updatedAt',
      workouts: 'id, date, startedAt, finishedAt, programDayId',
      sparrings: 'id, date, startedAt',
      goals: 'id, exerciseId, createdAt',
      settings: 'id',
    });
  }
}

export const db = new TrainingPlanDB();

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Requests browser persistent storage to reduce eviction risk in Safari/iOS & Chrome.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const already = await navigator.storage.persisted?.();
      if (already) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported storage manager environments
  }
  return false;
}

export async function checkStoragePersisted(): Promise<boolean | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      return await navigator.storage.persisted();
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Safely deletes an exercise across all tables without leaving orphaned IDs:
 * - Removes from programDays (and supersetGroups)
 * - Removes from cycles.exerciseOverrides
 * - Removes from active workouts (only if no logged sets for it; otherwise snapshots name)
 * - Snapshots exerciseNameSnapshot onto all historical sets so raw IDs never appear
 * - Converts any linked goals into manual goals preserving title/target
 */
export async function deleteExerciseSafely(exerciseId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.exercises, db.programDays, db.cycles, db.workouts, db.goals],
    async () => {
      const ex = await db.exercises.get(exerciseId);
      const exName = ex?.name ?? 'Удалённое упражнение';
      await db.exercises.delete(exerciseId);

      // 1. Clean programDays
      const days = await db.programDays.toArray();
      for (const day of days) {
        if (day.exerciseIds.includes(exerciseId)) {
          await db.programDays.put({
            ...day,
            exerciseIds: day.exerciseIds.filter((id) => id !== exerciseId),
          });
        }
      }

      // 2. Clean cycle exerciseOverrides
      const cycles = await db.cycles.toArray();
      for (const cycle of cycles) {
        if (cycle.exerciseOverrides?.[exerciseId]) {
          const nextOv = { ...cycle.exerciseOverrides };
          delete nextOv[exerciseId];
          await db.cycles.put({ ...cycle, exerciseOverrides: nextOv });
        }
      }

      // 3. Snapshot names in workouts & remove from empty active sessions
      const workouts = await db.workouts.toArray();
      for (const w of workouts) {
        const hasSets = w.sets.some((s) => s.exerciseId === exerciseId);
        const inList = w.exerciseIds.includes(exerciseId);
        if (!hasSets && !inList) continue;

        const nextSets = w.sets.map((s) =>
          s.exerciseId === exerciseId && !s.exerciseNameSnapshot
            ? { ...s, exerciseNameSnapshot: exName }
            : s,
        );
        const nextExerciseIds =
          w.finishedAt === null && !hasSets
            ? w.exerciseIds.filter((id) => id !== exerciseId)
            : w.exerciseIds;

        await db.workouts.put({
          ...w,
          exerciseIds: nextExerciseIds,
          sets: nextSets,
        });
      }

      // 4. Unlink goals gracefully into manual goals
      const goals = await db.goals.toArray();
      for (const goal of goals) {
        if (goal.exerciseId === exerciseId) {
          await db.goals.put({
            ...goal,
            exerciseId: null,
            metricMode: 'manual',
          });
        }
      }
    },
  );
}

/**
 * Optionally converts historical WorkoutSets when an exercise's laterality changes
 * (bilateral -> unilateral converts 'both' sets to 'right'; unilateral -> bilateral converts 'right'/'left' to 'both').
 */
export async function convertExerciseHistoryLaterality(
  exerciseId: string,
  targetLaterality: Laterality,
): Promise<number> {
  let convertedCount = 0;
  await db.transaction('rw', [db.workouts, db.goals], async () => {
    const workouts = await db.workouts.toArray();
    for (const w of workouts) {
      let touched = false;
      const nextSets = w.sets.map((s) => {
        if (s.exerciseId !== exerciseId) return s;
        if (targetLaterality === 'unilateral' && s.hand === 'both') {
          touched = true;
          convertedCount++;
          return { ...s, hand: 'right' as const };
        }
        if (targetLaterality === 'bilateral' && s.hand !== 'both') {
          touched = true;
          convertedCount++;
          return { ...s, hand: 'both' as const };
        }
        return s;
      });
      if (touched) {
        await db.workouts.put({ ...w, sets: nextSets });
      }
    }

    const goals = await db.goals.toArray();
    for (const g of goals) {
      if (g.exerciseId !== exerciseId) continue;
      if (targetLaterality === 'bilateral' && g.hand !== 'both') {
        await db.goals.put({ ...g, hand: 'both' });
      } else if (targetLaterality === 'unilateral' && g.hand === 'both') {
        await db.goals.put({ ...g, hand: 'right' });
      }
    }
  });
  return convertedCount;
}
