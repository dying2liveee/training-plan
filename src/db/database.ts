import Dexie, { type EntityTable } from 'dexie';
import {
  normalizeExerciseCategory,
  type AppSettings,
  type Exercise,
  type ExerciseTag,
  type Goal,
  type Laterality,
  type PeriodizationCycle,
  type ProgramDay,
  type SparringSession,
  type WorkoutSession,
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

    this.version(2)
      .stores({
        exercises: 'id, name, laterality, category, createdAt',
        programDays: 'id, order',
        cycles: 'id, updatedAt',
        workouts: 'id, date, startedAt, finishedAt, programDayId',
        sparrings: 'id, date, startedAt',
        goals: 'id, exerciseId, createdAt',
        settings: 'id',
      })
      .upgrade(async (tx) => {
        // 1. Migrate sets first: preserve warmup -> isWarmup, static -> static custom tag (seconds, excluded from 1RM/tonnage),
        //    and non-static strap -> custom "Лямка" tag (isolated in its own 1RM stream so base 1RM is never polluted).
        const neededTagsByExercise = new Map<
          string,
          { needStatic: boolean; needStrap: boolean }
        >();

        await tx
          .table('workouts')
          .toCollection()
          .modify((w: Record<string, unknown>) => {
            if (!Array.isArray(w.sets)) return;
            w.sets = (w.sets as Record<string, unknown>[]).map((s) => {
              const oldTags =
                s.tags && typeof s.tags === 'object'
                  ? (s.tags as Record<string, unknown>)
                  : null;
              const isWarmup =
                typeof s.isWarmup === 'boolean'
                  ? s.isWarmup
                  : Boolean(oldTags?.warmup);
              const legacyStatic = Boolean(oldTags?.static);
              const legacyStrap = Boolean(oldTags?.strap);
              const isStatic =
                typeof s.isStatic === 'boolean' ? s.isStatic : legacyStatic;
              const exId = typeof s.exerciseId === 'string' ? s.exerciseId : '';

              let tagId: string | null = typeof s.tagId === 'string' ? s.tagId : null;
              let tagNameSnapshot: string | null =
                typeof s.tagNameSnapshot === 'string' ? s.tagNameSnapshot : null;

              if (!tagId && exId) {
                if (legacyStatic) {
                  tagId = getLegacyStaticTagId(exId);
                  tagNameSnapshot = 'Статика';
                  const entry = neededTagsByExercise.get(exId) ?? {
                    needStatic: false,
                    needStrap: false,
                  };
                  entry.needStatic = true;
                  neededTagsByExercise.set(exId, entry);
                } else if (legacyStrap) {
                  tagId = getLegacyStrapTagId(exId);
                  tagNameSnapshot = 'Лямка';
                  const entry = neededTagsByExercise.get(exId) ?? {
                    needStatic: false,
                    needStrap: false,
                  };
                  entry.needStrap = true;
                  neededTagsByExercise.set(exId, entry);
                }
              }

              const next: Record<string, unknown> = {
                ...s,
                isWarmup,
                rir: isWarmup ? null : (s.rir ?? null),
                tagId,
                tagNameSnapshot,
                isStatic,
              };
              delete next.tags;
              return next;
            });
          });

        // 2. Consolidate legacy categories (Жим / Тяга / Подсобка -> База) & attach auto-migrated tags[]
        await tx
          .table('exercises')
          .toCollection()
          .modify((ex: Record<string, unknown>) => {
            ex.category = normalizeExerciseCategory(ex.category);
            const tags: ExerciseTag[] = Array.isArray(ex.tags)
              ? (ex.tags as ExerciseTag[])
              : [];
            const exId = typeof ex.id === 'string' ? ex.id : '';
            const needed = exId ? neededTagsByExercise.get(exId) : undefined;
            if (needed?.needStatic) {
              const staticId = getLegacyStaticTagId(exId);
              if (!tags.some((t) => t.id === staticId)) {
                tags.push(buildLegacyExerciseTag(exId, 'static'));
              }
            }
            if (needed?.needStrap) {
              const strapId = getLegacyStrapTagId(exId);
              if (!tags.some((t) => t.id === strapId)) {
                tags.push(buildLegacyExerciseTag(exId, 'strap'));
              }
            }
            ex.tags = tags;
          });

        // 3. Ensure goals have tagId initialized
        await tx
          .table('goals')
          .toCollection()
          .modify((g: Record<string, unknown>) => {
            if (g.tagId === undefined) {
              g.tagId = null;
            }
          });
      });
  }
}

export const db = new TrainingPlanDB();

export function getLegacyStaticTagId(exerciseId: string): string {
  return `tag-legacy-static-${exerciseId}`;
}

export function getLegacyStrapTagId(exerciseId: string): string {
  return `tag-legacy-strap-${exerciseId}`;
}

export function buildLegacyExerciseTag(
  exerciseId: string,
  kind: 'static' | 'strap',
): ExerciseTag {
  return {
    id:
      kind === 'static'
        ? getLegacyStaticTagId(exerciseId)
        : getLegacyStrapTagId(exerciseId),
    name: kind === 'static' ? 'Статика' : 'Лямка',
    isStatic: kind === 'static',
    manualStart1RM: null,
    manualStart1RMRight: null,
    manualStart1RMLeft: null,
  };
}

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

      // 3. Snapshot names in workouts & remove from sessions where no sets were logged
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
        const nextExerciseIds = !hasSets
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
            tagId: null,
            metricMode: 'manual',
          });
        }
      }
    },
  );
}

/**
 * Cleans up references when custom tags are removed from an exercise:
 * - Preserves `tagNameSnapshot` on all historical sets referencing a deleted tag
 * - Converts goals bound to deleted tags into manual goals gracefully
 */
export async function cleanupDeletedExerciseTags(
  exerciseId: string,
  removedTags: ExerciseTag[],
  newlyStaticTagIds: string[] = [],
): Promise<void> {
  if (removedTags.length === 0 && newlyStaticTagIds.length === 0) return;
  const removedById = new Map(removedTags.map((t) => [t.id, t]));
  const goalInvalidTagIds = new Set([
    ...removedTags.map((t) => t.id),
    ...newlyStaticTagIds,
  ]);

  await db.transaction('rw', [db.workouts, db.goals], async () => {
    if (removedById.size > 0) {
      const workouts = await db.workouts.toArray();
      for (const w of workouts) {
        let touched = false;
        const nextSets = w.sets.map((s) => {
          if (s.exerciseId !== exerciseId || !s.tagId) return s;
          const removed = removedById.get(s.tagId);
          if (!removed || s.tagNameSnapshot) return s;
          touched = true;
          return { ...s, tagNameSnapshot: removed.name };
        });
        if (touched) {
          await db.workouts.put({ ...w, sets: nextSets });
        }
      }
    }

    const goals = await db.goals.toArray();
    for (const g of goals) {
      if (g.exerciseId === exerciseId && g.tagId && goalInvalidTagIds.has(g.tagId)) {
        await db.goals.put({
          ...g,
          exerciseId: null,
          tagId: null,
          metricMode: 'manual',
        });
      }
    }
  });
}

async function syncGoalsLateralityInTx(
  exerciseId: string,
  targetLaterality: Laterality,
): Promise<number> {
  let updatedGoals = 0;
  const goals = await db.goals.toArray();
  for (const g of goals) {
    if (g.exerciseId !== exerciseId) continue;
    if (targetLaterality === 'bilateral') {
      if (g.metricMode === 'asymmetry') {
        await db.goals.put({
          ...g,
          exerciseId: null,
          tagId: null,
          metricMode: 'manual',
        });
        updatedGoals++;
      } else if (g.hand !== 'both') {
        await db.goals.put({ ...g, hand: 'both' });
        updatedGoals++;
      }
    } else if (
      targetLaterality === 'unilateral' &&
      g.metricMode !== 'asymmetry' &&
      g.hand === 'both'
    ) {
      await db.goals.put({ ...g, hand: 'right' });
      updatedGoals++;
    }
  }
  return updatedGoals;
}

/**
 * Synchronizes linked Goals whenever an exercise's laterality changes,
 * even when there are no historical sets or the user chose not to convert set history:
 * - unilateral -> bilateral: converts hand to 'both' and unlinks 'asymmetry' goals into manual goals
 * - bilateral -> unilateral: converts 'both' goals to 'right'
 */
export async function syncGoalsForExerciseLaterality(
  exerciseId: string,
  targetLaterality: Laterality,
): Promise<number> {
  return db.transaction('rw', db.goals, async () =>
    syncGoalsLateralityInTx(exerciseId, targetLaterality),
  );
}

/**
 * Optionally converts historical WorkoutSets when an exercise's laterality changes
 * (bilateral -> unilateral converts 'both' sets to 'right'; unilateral -> bilateral converts 'right'/'left' to 'both')
 * and always synchronizes linked Goals.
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

    await syncGoalsLateralityInTx(exerciseId, targetLaterality);
  });
  return convertedCount;
}

/**
 * Atomically patches an existing WorkoutSession in IndexedDB inside a rw transaction.
 * Never resurrects a deleted workout (returns false when missing) and avoids stale-closure overwrites.
 */
export async function patchWorkoutSafely(
  workoutId: string,
  updater: (current: WorkoutSession) => Partial<WorkoutSession> | null,
): Promise<boolean> {
  return db.transaction('rw', db.workouts, async () => {
    const current = await db.workouts.get(workoutId);
    if (!current) return false;
    const patch = updater(current);
    if (!patch) return false;
    const updated = await db.workouts.update(workoutId, patch);
    return updated > 0;
  });
}

/**
 * Updates a workout's bodyweightKg and synchronizes bodyweightKg on already-logged
 * bodyweight-inclusive sets so 1RM and tonnage reflect the correction.
 */
export function buildBodyweightUpdatePatch(
  current: WorkoutSession,
  nextBodyweightKg: number,
  exercisesById: Map<string, Exercise>,
): Pick<WorkoutSession, 'bodyweightKg' | 'sets'> {
  return {
    bodyweightKg: nextBodyweightKg,
    sets: current.sets.map((s) => {
      const ex = exercisesById.get(s.exerciseId);
      const usesBodyweight =
        s.bodyweightKg != null || Boolean(ex?.includeBodyweight);
      return usesBodyweight ? { ...s, bodyweightKg: nextBodyweightKg } : s;
    }),
  };
}
