import { describe, expect, it } from 'vitest';
import type { Exercise, Goal, WorkoutSession } from '../types/domain';
import {
  buildWeeklyVolumeSeries,
  compute30DayDelta,
  countExerciseWorkingSets,
  countSessionWorkingSets,
  evaluateGoalProgress,
  getLastLoggedWeightAndReps,
  getPreviousExerciseResult,
  isoDateToLocalTimestamp,
} from './analytics';
import { getExercise1RMSnapshot } from './e1rm';

const bench: Exercise = {
  id: 'ex-bench',
  name: 'Жим лёжа',
  laterality: 'bilateral',
  category: 'База',
  includeBodyweight: false,
  customRoundingStep: null,
  manualStart1RM: 90,
  manualStart1RMRight: null,
  manualStart1RMLeft: null,
  createdAt: 1,
};

const pullup: Exercise = {
  id: 'ex-pullup',
  name: 'Подтягивания',
  laterality: 'bilateral',
  category: 'Тяга',
  includeBodyweight: true,
  customRoundingStep: 1.25,
  manualStart1RM: 115,
  manualStart1RMRight: null,
  manualStart1RMLeft: null,
  createdAt: 1,
};

const wrist: Exercise = {
  id: 'ex-wrist',
  name: 'Сгибание кисти',
  laterality: 'unilateral',
  category: 'Армрестлинг',
  includeBodyweight: false,
  customRoundingStep: 1.25,
  manualStart1RM: null,
  manualStart1RMRight: 40,
  manualStart1RMLeft: 35,
  createdAt: 1,
};

describe('analytics helpers', () => {
  it('computes 30-day delta accurately and returns stale when latest is >30 days old', () => {
    const pts = [
      {
        date: '2026-10-10',
        sessionId: 's0',
        e1rm: 90,
        addedE1RM: null,
        bestWeight: 80,
        bestEffectiveWeight: 80,
        bestBodyweightKg: 85,
        bestReps: 4,
        bestRir: 0,
        isHighRepEstimate: false,
      },
      {
        date: '2026-11-20',
        sessionId: 's2',
        e1rm: 100,
        addedE1RM: null,
        bestWeight: 87.5,
        bestEffectiveWeight: 87.5,
        bestBodyweightKg: 85,
        bestReps: 4,
        bestRir: 1,
        isHighRepEstimate: false,
      },
    ];

    const fresh = compute30DayDelta(pts, '2026-11-22');
    expect(fresh.isStale).toBe(false);
    expect(fresh.deltaKg).toBe(10);

    const stale = compute30DayDelta(pts, '2027-02-01');
    expect(stale.isStale).toBe(true);
    expect(stale.deltaKg).toBeNull();
  });

  it('finds previous workout result independently per hand', () => {
    const sessions: WorkoutSession[] = [
      {
        id: 's1',
        date: '2026-11-10',
        startedAt: 1000,
        finishedAt: 2000,
        programDayId: 'd1',
        programDayName: 'День 1',
        exerciseIds: ['ex-wrist'],
        cycleId: 'c1',
        cycleNumber: 1,
        weekIndex: 0,
        weekName: 'Нагрузка',
        weekPhase: 'load',
        bodyweightKg: 85,
        notes: '',
        sets: [
          {
            id: 'set-r',
            exerciseId: 'ex-wrist',
            hand: 'right',
            weight: 35,
            reps: 8,
            rir: 2,
            tags: { strap: false, static: false, warmup: false },
            loggedAt: 1100,
          },
          {
            id: 'set-l',
            exerciseId: 'ex-wrist',
            hand: 'left',
            weight: 30,
            reps: 8,
            rir: 2,
            tags: { strap: false, static: false, warmup: false },
            loggedAt: 1200,
          },
        ],
      },
    ];

    expect(getPreviousExerciseResult(wrist, 'right', sessions)?.topSetSummary).toContain('35 кг');
    expect(getPreviousExerciseResult(wrist, 'left', sessions)?.topSetSummary).toContain('30 кг');
  });

  it('separates cycles by cycleId and tracks staticSeconds separately from dynamic tonnage', () => {
    const makeWk = (id: string, cycleId: string, date: string): WorkoutSession => ({
      id,
      date,
      startedAt: Date.parse(`${date}T10:00:00Z`),
      finishedAt: Date.parse(`${date}T11:00:00Z`),
      programDayId: 'd1',
      programDayName: 'День 1',
      exerciseIds: ['ex-bench'],
      cycleId,
      cycleNumber: 1,
      weekIndex: 0,
      weekName: 'Нагрузка',
      weekPhase: 'load',
      bodyweightKg: 85,
      notes: '',
      sets: [
        {
          id: `${id}-1`,
          exerciseId: 'ex-bench',
          hand: 'both',
          weight: 80,
          reps: 5,
          rir: 1,
          tags: { strap: false, static: false, warmup: false },
          loggedAt: 1002,
        },
        {
          id: `${id}-static`,
          exerciseId: 'ex-bench',
          hand: 'both',
          weight: 60,
          reps: 25, // 25 seconds hold
          rir: null,
          tags: { strap: false, static: true, warmup: false },
          loggedAt: 1003,
        },
      ],
    });

    const series = buildWeeklyVolumeSeries(
      [makeWk('s1', 'cycle-A', '2026-11-01'), makeWk('s2', 'cycle-B', '2026-11-10')],
      new Map([[bench.id, bench]]),
      85,
    );

    expect(series).toHaveLength(2);
    expect(series[0].tonnageKg).toBe(400); // dynamic only: 80 * 5
    expect(series[0].staticSeconds).toBe(25);
    expect(series[0].workingSets).toBe(2);
  });

  it('evaluates increasing, decreasing, asymmetry, and historical-bodyweight added_e1rm goals', () => {
    const pullupSession: WorkoutSession = {
      id: 'ps1',
      date: '2026-11-20',
      startedAt: Date.parse('2026-11-20T18:00:00Z'),
      finishedAt: Date.parse('2026-11-20T19:00:00Z'),
      programDayId: 'd2',
      programDayName: 'День 2',
      exerciseIds: ['ex-pullup'],
      cycleId: 'c1',
      cycleNumber: 1,
      weekIndex: 0,
      weekName: 'Нагрузка',
      weekPhase: 'load',
      bodyweightKg: 80, // BW at workout time was 80 kg
      notes: '',
      sets: [
        {
          id: 'p1',
          exerciseId: 'ex-pullup',
          hand: 'both',
          weight: 20,
          reps: 1,
          rir: 0, // Total 1RM = 100 kg, added 1RM = +20 kg
          tags: { strap: false, static: false, warmup: false },
          bodyweightKg: 80,
          loggedAt: 1000,
        },
      ],
    };

    const snaps = new Map([
      [pullup.id, getExercise1RMSnapshot(pullup, [pullupSession], 80, { referenceDateIso: '2026-11-22' })],
      [wrist.id, getExercise1RMSnapshot(wrist, [], 85, { referenceDateIso: '2026-11-22' })],
    ]);

    // Even if user's current settings bodyweight changed to 95 kg, added_e1rm goal still reads +20 kg from historical set!
    const addedGoal: Goal = {
      id: 'g-pull',
      title: 'Подтягивания +40',
      exerciseId: 'ex-pullup',
      hand: 'both',
      startValue: 0,
      targetValue: 40,
      metricMode: 'added_e1rm',
      unit: 'кг',
      createdAt: 1,
    };
    const addedRes = evaluateGoalProgress(addedGoal, snaps, 95);
    expect(addedRes.currentValue).toBe(20);
    expect(addedRes.progressPercent).toBe(50);

    // Decreasing goal (reduce asymmetry from 20% down to 5%; current wrist 40 vs 35 = 12.5%)
    const asymGoal: Goal = {
      id: 'g-asym',
      title: 'Снизить асимметрию кисти до 5%',
      exerciseId: 'ex-wrist',
      hand: 'both',
      startValue: 20,
      targetValue: 5,
      metricMode: 'asymmetry',
      unit: '%',
      createdAt: 2,
    };
    const asymRes = evaluateGoalProgress(asymGoal, snaps, 85);
    expect(asymRes.isDecreasing).toBe(true);
    expect(asymRes.currentValue).toBe(12.5);
    expect(asymRes.progressPercent).toBe(50);
    expect(asymRes.remaining).toBe(7.5);
  });

  it('recalculates timestamp cleanly when editing an ISO date', () => {
    const oldTs = isoDateToLocalTimestamp('2026-11-10', null, 19);
    const movedTs = isoDateToLocalTimestamp('2026-11-20', oldTs, 19);
    expect(movedTs).toBeGreaterThan(oldTs);
    expect(new Date(movedTs).getDate()).toBe(20);
    expect(new Date(movedTs).getHours()).toBe(19);
  });

  it('counts unilateral R+L pairs as 1 working set while counting single-hand work fully and excluding warmups', () => {
    const makeUniSet = (hand: 'right' | 'left', warmup = false) => ({
      id: `s-${Math.random()}`,
      exerciseId: 'ex-wrist',
      hand,
      weight: 30,
      reps: 8,
      rir: warmup ? null : 2,
      tags: { strap: false, static: false, warmup },
      loggedAt: 1000,
    });

    // R, L, R, L -> 2 working sets (not 4)
    expect(
      countExerciseWorkingSets([
        makeUniSet('right'),
        makeUniSet('left'),
        makeUniSet('right'),
        makeUniSet('left'),
        makeUniSet('right', true),
        makeUniSet('left', true),
      ]),
    ).toBe(2);

    // Injured left hand: 3 sets on right only -> 3 full working sets
    expect(
      countExerciseWorkingSets([
        makeUniSet('right'),
        makeUniSet('right'),
        makeUniSet('right'),
      ]),
    ).toBe(3);

    // Session total across 1 bilateral (2 sets) + 1 unilateral (2R + 2L = 2 sets) = 4
    expect(
      countSessionWorkingSets([
        {
          id: 'b1',
          exerciseId: 'ex-bench',
          hand: 'both',
          weight: 80,
          reps: 5,
          rir: 2,
          tags: { strap: false, static: false, warmup: false },
          loggedAt: 1000,
        },
        {
          id: 'b2',
          exerciseId: 'ex-bench',
          hand: 'both',
          weight: 80,
          reps: 5,
          rir: 2,
          tags: { strap: false, static: false, warmup: false },
          loggedAt: 1001,
        },
        makeUniSet('right'),
        makeUniSet('left'),
        makeUniSet('right'),
        makeUniSet('left'),
      ]),
    ).toBe(4);
  });

  it('prefills last logged weight and reps for matching hand or falls back to opposite hand', () => {
    const sets = [
      {
        id: 'u1',
        exerciseId: 'ex-wrist',
        hand: 'right' as const,
        weight: 32.5,
        reps: 8,
        rir: 2,
        tags: { strap: false, static: false, warmup: false },
        loggedAt: 1000,
      },
    ];

    expect(getLastLoggedWeightAndReps(sets, 'ex-wrist', 'right')).toEqual({
      weight: 32.5,
      reps: 8,
    });
    // Left has no sets yet -> falls back to right hand's last set
    expect(getLastLoggedWeightAndReps(sets, 'ex-wrist', 'left')).toEqual({
      weight: 32.5,
      reps: 8,
    });
    expect(getLastLoggedWeightAndReps(sets, 'ex-bench', 'both')).toBeUndefined();
  });
});
