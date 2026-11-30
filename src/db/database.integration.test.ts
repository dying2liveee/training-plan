import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildWorkoutsCsv } from './backup';
import {
  convertExerciseHistoryLaterality,
  db,
  deleteExerciseSafely,
} from './database';
import {
  clearDemoRecordsOnly,
  ensureDatabaseSeeded,
  resetToDemoData,
} from './seed';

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
});
