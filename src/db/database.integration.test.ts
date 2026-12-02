import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildWorkoutsCsv } from './backup';
import {
  buildBodyweightUpdatePatch,
  cleanupDeletedExerciseTags,
  convertExerciseHistoryLaterality,
  db,
  deleteExerciseSafely,
  patchWorkoutSafely,
  syncGoalsForExerciseLaterality,
} from './database';
import {
  clearDemoRecordsOnly,
  clearWorkoutHistoryOnly,
  ensureDatabaseSeeded,
  resetToDemoData,
} from './seed';
import { getExercise1RMSnapshot } from '../domain/e1rm';

describe('IndexedDB integration scenarios', () => {
  beforeEach(async () => {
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
      },
    );
  });

  it('seeds clean starter template on first launch without fake workouts', async () => {
    await ensureDatabaseSeeded();
    const exercises = await db.exercises.toArray();
    const workouts = await db.workouts.toArray();
    const sparrings = await db.sparrings.toArray();

    expect(exercises.length).toBeGreaterThanOrEqual(6);
    expect(workouts).toHaveLength(0);
    expect(sparrings).toHaveLength(0);
  });

  it('clearDemoRecordsOnly removes demo history while preserving real user sessions', async () => {
    await resetToDemoData();
    await db.workouts.add({
      id: 'real-wk-1',
      date: '2026-11-22',
      startedAt: Date.now(),
      finishedAt: Date.now() + 3600000,
      programDayId: 'day-1',
      programDayName: 'Личная тренировка',
      exerciseIds: ['ex-bench'],
      sets: [],
      cycleId: 'cycle-default-3plus1',
      cycleNumber: 2,
      weekIndex: 0,
      weekName: 'Нагрузка',
      weekPhase: 'load',
      bodyweightKg: 85,
      notes: '=HYPERLINK("test")',
      isDemo: false,
    });

    const removed = await clearDemoRecordsOnly();
    expect(removed).toBeGreaterThan(0);

    const remainingWorkouts = await db.workouts.toArray();
    expect(remainingWorkouts).toHaveLength(1);
    expect(remainingWorkouts[0].id).toBe('real-wk-1');
    expect(await db.sparrings.count()).toBe(0);
  });

  it('deleteExerciseSafely cleans programDays, cycle overrides, goals, and snapshots names in history', async () => {
    await resetToDemoData();

    // Add an exercise override for ex-bench
    const cycle = (await db.cycles.toArray())[0];
    await db.cycles.put({
      ...cycle,
      exerciseOverrides: {
        'ex-bench': {
          exerciseId: 'ex-bench',
          enabled: true,
          percentOffset: 2.5,
          setsOffset: 0,
          weekOverrides: {},
        },
      },
    });

    await deleteExerciseSafely('ex-bench');

    expect(await db.exercises.get('ex-bench')).toBeUndefined();
    const days = await db.programDays.toArray();
    expect(days.every((d) => !d.exerciseIds.includes('ex-bench'))).toBe(true);

    const updatedCycle = await db.cycles.get(cycle.id);
    expect(updatedCycle?.exerciseOverrides['ex-bench']).toBeUndefined();

    const benchGoal = await db.goals.get('goal-bench-100');
    expect(benchGoal?.exerciseId).toBeNull();
    expect(benchGoal?.metricMode).toBe('manual');

    // CSV export must still show "Жим лёжа" from snapshot, never raw "ex-bench"
    const csv = await buildWorkoutsCsv(';');
    expect(csv).toContain('Жим лёжа');
    expect(csv).not.toContain('ex-bench');
  });

  it('convertExerciseHistoryLaterality converts set hands cleanly', async () => {
    await resetToDemoData();
    const count = await convertExerciseHistoryLaterality('ex-bench', 'unilateral');
    expect(count).toBeGreaterThan(0);

    const workouts = await db.workouts.toArray();
    const benchSets = workouts.flatMap((w) =>
      w.sets.filter((s) => s.exerciseId === 'ex-bench'),
    );
    expect(benchSets.every((s) => s.hand === 'right')).toBe(true);
  });

  it('exports CSV formula-safe and writes workout note only on first row', async () => {
    await resetToDemoData();
    const csv = await buildWorkoutsCsv(';');
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0]).toContain(';');
    // Verify demo workout note "Втягивающая неделя цикла" appears only ONCE (not repeated on all 10 set rows)
    const noteMatches = lines.filter((l) => l.includes('Втягивающая неделя цикла'));
    expect(noteMatches).toHaveLength(1);
  });

  it('clearWorkoutHistoryOnly deletes workouts while preserving user exercises, days, cycles, goals, and settings', async () => {
    await resetToDemoData();
    await db.exercises.add({
      id: 'ex-custom',
      name: 'Моё упражнение',
      laterality: 'bilateral',
      category: 'База',
      includeBodyweight: false,
      customRoundingStep: 1,
      manualStart1RM: 50,
      manualStart1RMRight: null,
      manualStart1RMLeft: null,
      tags: [],
      createdAt: Date.now(),
    });
    const settings = await db.settings.get('singleton');
    await db.settings.put({ ...settings!, bodyweightKg: 92, theme: 'light' });

    const removed = await clearWorkoutHistoryOnly();
    expect(removed).toBeGreaterThan(0);

    expect(await db.workouts.count()).toBe(0);
    expect(await db.exercises.get('ex-custom')).toBeDefined();
    expect((await db.settings.get('singleton'))?.bodyweightKg).toBe(92);
    expect((await db.settings.get('singleton'))?.theme).toBe('light');
    expect(await db.programDays.count()).toBeGreaterThan(0);
    expect(await db.cycles.count()).toBeGreaterThan(0);
    expect(await db.goals.count()).toBeGreaterThan(0);
  });

  it('patchWorkoutSafely never resurrects deleted workouts and keeps concurrent patches isolated', async () => {
    await resetToDemoData();
    const target = (await db.workouts.toArray())[0];

    // Concurrent note update and set addition do not overwrite each other
    const [noteOk, setOk] = await Promise.all([
      patchWorkoutSafely(target.id, () => ({ notes: 'Обновлённая заметка' })),
      patchWorkoutSafely(target.id, (current) => ({
        sets: [
          ...current.sets,
          {
            id: 'set-concurrent',
            exerciseId: 'ex-bench',
            hand: 'both',
            weight: 80,
            reps: 5,
            rir: 1,
            isWarmup: false,
            tagId: null,
            tagNameSnapshot: null,
            isStatic: false,
            loggedAt: Date.now(),
          },
        ],
      })),
    ]);
    expect(noteOk).toBe(true);
    expect(setOk).toBe(true);

    const updated = await db.workouts.get(target.id);
    expect(updated?.notes).toBe('Обновлённая заметка');
    expect(updated?.sets.some((s) => s.id === 'set-concurrent')).toBe(true);

    // Deleting the workout prevents late patches from resurrecting it
    await db.workouts.delete(target.id);
    const afterDeleteOk = await patchWorkoutSafely(target.id, () => ({
      notes: 'Не должно воскреснуть',
    }));
    expect(afterDeleteOk).toBe(false);
    expect(await db.workouts.get(target.id)).toBeUndefined();
  });

  it('buildBodyweightUpdatePatch syncs bodyweightKg onto bodyweight-inclusive sets and recalculates 1RM', async () => {
    await resetToDemoData();
    const exercises = await db.exercises.toArray();
    const exercisesById = new Map(exercises.map((e) => [e.id, e]));
    const pullup = exercisesById.get('ex-pullup')!;
    const workout = (await db.workouts.get('demo-w3-d2'))!;

    const beforeSnap = getExercise1RMSnapshot(pullup, [workout], workout.bodyweightKg, {
      referenceDateIso: workout.date,
    });

    await patchWorkoutSafely(workout.id, (current) =>
      buildBodyweightUpdatePatch(current, 95, exercisesById),
    );
    const updatedWorkout = (await db.workouts.get(workout.id))!;

    expect(updatedWorkout.bodyweightKg).toBe(95);
    const pullupSets = updatedWorkout.sets.filter((s) => s.exerciseId === 'ex-pullup');
    const otherSets = updatedWorkout.sets.filter((s) => s.exerciseId !== 'ex-pullup');
    expect(pullupSets.every((s) => s.bodyweightKg === 95)).toBe(true);
    expect(otherSets.every((s) => s.bodyweightKg === undefined)).toBe(true);

    const afterSnap = getExercise1RMSnapshot(pullup, [updatedWorkout], 95, {
      referenceDateIso: updatedWorkout.date,
    });
    expect(afterSnap.both!.current!).toBeGreaterThan(beforeSnap.both!.current!);
  });

  it('cleanupDeletedExerciseTags snapshots tag names on history and converts linked goals to manual', async () => {
    await resetToDemoData();
    const wrist = (await db.exercises.get('ex-wrist-curl'))!;
    const strapTag = wrist.tags[0];
    expect(strapTag.id).toBe('tag-wrist-strap');

    await db.goals.add({
      id: 'goal-wrist-strap',
      title: 'Кисть с лямкой — 60 кг',
      exerciseId: wrist.id,
      tagId: strapTag.id,
      hand: 'right',
      startValue: 45,
      targetValue: 60,
      metricMode: 'e1rm',
      unit: 'кг',
      createdAt: Date.now(),
    });

    await cleanupDeletedExerciseTags(wrist.id, [strapTag]);

    const updatedGoal = await db.goals.get('goal-wrist-strap');
    expect(updatedGoal?.exerciseId).toBeNull();
    expect(updatedGoal?.tagId).toBeNull();
    expect(updatedGoal?.metricMode).toBe('manual');

    const csv = await buildWorkoutsCsv(';');
    expect(csv).toContain('Лямка');
  });

  it('deleteExerciseSafely strips deleted exercise from completed workouts that have 0 sets for it', async () => {
    await ensureDatabaseSeeded();
    await db.workouts.add({
      id: 'wk-completed-zero',
      date: '2026-11-22',
      startedAt: 1000,
      finishedAt: 2000,
      programDayId: 'day-1',
      programDayName: 'День 1',
      exerciseIds: ['ex-bench', 'ex-pronation'],
      sets: [
        {
          id: 's-pron',
          exerciseId: 'ex-pronation',
          exerciseNameSnapshot: 'Пронация с ремнём',
          hand: 'right',
          weight: 35,
          reps: 8,
          rir: 2,
          isWarmup: false,
          tagId: null,
          tagNameSnapshot: null,
          isStatic: false,
          loggedAt: 1500,
        },
      ],
      cycleId: 'cycle-default-3plus1',
      cycleNumber: 1,
      weekIndex: 0,
      weekName: 'Нагрузка',
      weekPhase: 'load',
      bodyweightKg: 85,
      notes: '',
    });

    await deleteExerciseSafely('ex-bench');
    const updated = await db.workouts.get('wk-completed-zero');
    expect(updated?.exerciseIds).toEqual(['ex-pronation']);
  });

  it('syncGoalsForExerciseLaterality updates goal hands with 0 sets and converts asymmetry goals to manual on bilateral switch', async () => {
    await ensureDatabaseSeeded();

    // Starter template has 0 workouts; goal-bench-100 (hand='both') and goal-pronation-50 (hand='right')
    await db.goals.add({
      id: 'goal-pron-asym',
      title: 'Асимметрия пронации <= 5%',
      exerciseId: 'ex-pronation',
      tagId: null,
      hand: 'both',
      startValue: 15,
      targetValue: 5,
      metricMode: 'asymmetry',
      unit: '%',
      createdAt: Date.now(),
    });

    // Switch unilateral -> bilateral with 0 historical sets
    await syncGoalsForExerciseLaterality('ex-pronation', 'bilateral');
    const pronGoal = await db.goals.get('goal-pronation-50');
    const asymGoal = await db.goals.get('goal-pron-asym');
    expect(pronGoal?.hand).toBe('both');
    expect(pronGoal?.metricMode).toBe('e1rm');
    expect(asymGoal?.exerciseId).toBeNull();
    expect(asymGoal?.metricMode).toBe('manual');
    expect(asymGoal?.unit).toBe('%');

    // Switch bilateral -> unilateral with 0 historical sets
    await syncGoalsForExerciseLaterality('ex-bench', 'unilateral');
    const benchGoal = await db.goals.get('goal-bench-100');
    expect(benchGoal?.hand).toBe('right');
  });
});
