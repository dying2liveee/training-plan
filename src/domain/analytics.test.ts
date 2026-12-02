import { describe, expect, it } from 'vitest';
import type { Exercise, Goal, WorkoutSession } from '../types/domain';
import {
  buildDeletedExercisesFromHistory,
  buildExerciseSetHistory,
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
  tags: [],
  createdAt: 1,
};

const pullup: Exercise = {
  id: 'ex-pullup',
  name: 'Подтягивания',
  laterality: 'bilateral',
  category: 'База',
  includeBodyweight: true,
  customRoundingStep: 1.25,
  manualStart1RM: 115,
  manualStart1RMRight: null,
  manualStart1RMLeft: null,
  tags: [],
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
  tags: [
    {
      id: 'tag-strap',
      name: 'Лямка',
      isStatic: false,
      manualStart1RM: null,
      manualStart1RMRight: 50,
      manualStart1RMLeft: 46,
    },
  ],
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

  it('finds previous workout result independently per hand and per custom tag', () => {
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
            isWarmup: false,
            tagId: null,
            tagNameSnapshot: null,
            isStatic: false,
            loggedAt: 1100,
          },
          {
            id: 'set-r-strap',
            exerciseId: 'ex-wrist',
            hand: 'right',
            weight: 42.5,
            reps: 6,
            rir: 1,
            isWarmup: false,
            tagId: 'tag-strap',
            tagNameSnapshot: 'Лямка',
            isStatic: false,
            loggedAt: 1150,
          },
          {
            id: 'set-l',
            exerciseId: 'ex-wrist',
            hand: 'left',
            weight: 30,
            reps: 8,
            rir: 2,
            isWarmup: false,
            tagId: null,
            tagNameSnapshot: null,
            isStatic: false,
            loggedAt: 1200,
          },
        ],
      },
    ];

    expect(getPreviousExerciseResult(wrist, 'right', sessions, undefined, null)?.topSetSummary).toContain('35 кг');
    expect(getPreviousExerciseResult(wrist, 'right', sessions, undefined, 'tag-strap')?.topSetSummary).toContain('42.5 кг');
    expect(getPreviousExerciseResult(wrist, 'left', sessions, undefined, null)?.topSetSummary).toContain('30 кг');
    expect(getPreviousExerciseResult(wrist, 'left', sessions, undefined, 'tag-strap')).toBeNull();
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
          isWarmup: false,
          tagId: null,
          tagNameSnapshot: null,
          isStatic: false,
          loggedAt: 1002,
        },
        {
          id: `${id}-static`,
          exerciseId: 'ex-bench',
          hand: 'both',
          weight: 60,
          reps: 25, // 25 seconds hold
          rir: null,
          isWarmup: false,
          tagId: 'tag-hold',
          tagNameSnapshot: 'Удержание',
          isStatic: true,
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
          isWarmup: false,
          tagId: null,
          tagNameSnapshot: null,
          isStatic: false,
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
      tagId: null,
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
      tagId: null,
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

    // Per-tag goal tracks the custom tag's own 1RM (wrist tag-strap Right manualStart1RM = 50 kg)
    const tagGoal: Goal = {
      id: 'g-wrist-strap',
      title: 'Кисть (Лямка) — 60 кг',
      exerciseId: 'ex-wrist',
      tagId: 'tag-strap',
      hand: 'right',
      startValue: 40,
      targetValue: 60,
      metricMode: 'e1rm',
      unit: 'кг',
      createdAt: 3,
    };
    const tagRes = evaluateGoalProgress(tagGoal, snaps, 85);
    expect(tagRes.currentValue).toBe(50);
    expect(tagRes.progressPercent).toBe(50);
  });

  it('recalculates timestamp cleanly when editing an ISO date', () => {
    const oldTs = isoDateToLocalTimestamp('2026-11-10', null, 19);
    const movedTs = isoDateToLocalTimestamp('2026-11-20', oldTs, 19);
    expect(movedTs).toBeGreaterThan(oldTs);
    expect(new Date(movedTs).getDate()).toBe(20);
    expect(new Date(movedTs).getHours()).toBe(19);
  });

  it('counts unilateral R+L pairs across tags as combined working sets and excludes warmups (even tagged warmups)', () => {
    const makeUniSet = (
      hand: 'right' | 'left',
      isWarmup = false,
      tagId: string | null = null,
    ) => ({
      id: `s-${Math.random()}`,
      exerciseId: 'ex-wrist',
      hand,
      weight: 30,
      reps: 8,
      rir: isWarmup ? null : 2,
      isWarmup,
      tagId,
      tagNameSnapshot: tagId ? 'Лямка' : null,
      isStatic: false,
      loggedAt: 1000,
    });

    // 1 pair with tag-strap + 1 pair untagged + tagged warmups -> 2 working sets total
    expect(
      countExerciseWorkingSets([
        makeUniSet('right', false, 'tag-strap'),
        makeUniSet('left', false, 'tag-strap'),
        makeUniSet('right', false, null),
        makeUniSet('left', false, null),
        makeUniSet('right', true, 'tag-strap'),
        makeUniSet('left', true, null),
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
          isWarmup: false,
          tagId: null,
          tagNameSnapshot: null,
          isStatic: false,
          loggedAt: 1000,
        },
        {
          id: 'b2',
          exerciseId: 'ex-bench',
          hand: 'both',
          weight: 80,
          reps: 5,
          rir: 2,
          isWarmup: false,
          tagId: null,
          tagNameSnapshot: null,
          isStatic: false,
          loggedAt: 1001,
        },
        makeUniSet('right'),
        makeUniSet('left'),
        makeUniSet('right'),
        makeUniSet('left'),
      ]),
    ).toBe(4);
  });

  it('prefills last logged weight and reps matching tag & hand with graceful fallback', () => {
    const sets = [
      {
        id: 'u1',
        exerciseId: 'ex-wrist',
        hand: 'right' as const,
        weight: 32.5,
        reps: 8,
        rir: 2,
        isWarmup: false,
        tagId: null,
        tagNameSnapshot: null,
        isStatic: false,
        loggedAt: 1000,
      },
      {
        id: 'u2',
        exerciseId: 'ex-wrist',
        hand: 'right' as const,
        weight: 42.5,
        reps: 6,
        rir: 1,
        isWarmup: false,
        tagId: 'tag-strap',
        tagNameSnapshot: 'Лямка',
        isStatic: false,
        loggedAt: 1001,
      },
    ];

    expect(getLastLoggedWeightAndReps(sets, 'ex-wrist', 'right', null)).toEqual({
      weight: 32.5,
      reps: 8,
    });
    expect(getLastLoggedWeightAndReps(sets, 'ex-wrist', 'right', 'tag-strap')).toEqual({
      weight: 42.5,
      reps: 6,
    });
    // Left with tag-strap falls back to right hand's tag-strap set
    expect(getLastLoggedWeightAndReps(sets, 'ex-wrist', 'left', 'tag-strap')).toEqual({
      weight: 42.5,
      reps: 6,
    });
    expect(getLastLoggedWeightAndReps(sets, 'ex-bench', 'both', null)).toBeUndefined();
  });

  it('orders weekly volume buckets chronologically and separates ISO week-year boundary dates', () => {
    const makeSession = (
      id: string,
      date: string,
      cycleNumber: number | null,
      weekIndex: number | null,
    ): WorkoutSession => ({
      id,
      date,
      startedAt: Date.parse(`${date}T18:00:00Z`),
      finishedAt: Date.parse(`${date}T19:00:00Z`),
      programDayId: 'd1',
      programDayName: 'День 1',
      exerciseIds: ['ex-bench'],
      cycleId: cycleNumber !== null ? 'c1' : null,
      cycleNumber,
      weekIndex,
      weekName: null,
      weekPhase: null,
      bodyweightKg: 85,
      notes: '',
      sets: [
        {
          id: `${id}-s1`,
          exerciseId: 'ex-bench',
          hand: 'both',
          weight: 80,
          reps: 5,
          rir: 1,
          isWarmup: false,
          tagId: null,
          tagNameSnapshot: null,
          isStatic: false,
          loggedAt: Date.parse(`${date}T18:10:00Z`),
        },
      ],
    });

    // ISO week-year boundary: 2025-01-01 (ISO 2025-W01) vs 2025-12-29 (ISO 2026-W01) must NOT merge!
    const boundarySeries = buildWeeklyVolumeSeries(
      [
        makeSession('jan', '2025-01-01', null, null),
        makeSession('dec', '2025-12-29', null, null),
      ],
      new Map([[bench.id, bench]]),
      85,
    );
    expect(boundarySeries).toHaveLength(2);
    expect(boundarySeries[0].latestDate).toBe('2025-01-01');
    expect(boundarySeries[1].latestDate).toBe('2025-12-29');

    // Even if a historical session was stamped with C2W1, C2W1 stays sorted after C1W1 by latestDate
    const orderedSeries = buildWeeklyVolumeSeries(
      [
        makeSession('old-retro', '2026-10-01', 2, 0),
        makeSession('c1-w1', '2026-11-01', 1, 0),
        makeSession('c2-w1', '2026-11-28', 2, 0),
      ],
      new Map([[bench.id, bench]]),
      85,
    );
    expect(orderedSeries.map((p) => p.label)).toEqual(['Ц1·Н1', 'Ц2·Н1']);
  });

  it('builds per-exercise set history with hand, tag (including static & archived), warmup, and period filters', () => {
    const wristWithStatic: Exercise = {
      ...wrist,
      tags: [
        ...wrist.tags,
        {
          id: 'tag-hold',
          name: 'Удержание',
          isStatic: true,
          manualStart1RM: null,
          manualStart1RMRight: null,
          manualStart1RMLeft: null,
        },
      ],
    };

    const sessions: WorkoutSession[] = [
      {
        id: 's-old',
        date: '2026-10-01',
        startedAt: Date.parse('2026-10-01T18:00:00Z'),
        finishedAt: Date.parse('2026-10-01T19:00:00Z'),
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
            id: 'old-w',
            exerciseId: 'ex-wrist',
            hand: 'right',
            weight: 20,
            reps: 12,
            rir: null,
            isWarmup: true,
            tagId: null,
            tagNameSnapshot: null,
            isStatic: false,
            loggedAt: 1000,
          },
          {
            id: 'old-r',
            exerciseId: 'ex-wrist',
            hand: 'right',
            weight: 35,
            reps: 8,
            rir: 2,
            isWarmup: false,
            tagId: null,
            tagNameSnapshot: null,
            isStatic: false,
            loggedAt: 1001,
          },
          {
            id: 'old-arch',
            exerciseId: 'ex-wrist',
            hand: 'left',
            weight: 37.5,
            reps: 6,
            rir: 1,
            isWarmup: false,
            tagId: 'tag-deleted',
            tagNameSnapshot: 'Старый ремень',
            isStatic: false,
            loggedAt: 1002,
          },
        ],
      },
      {
        id: 's-new',
        date: '2026-11-20',
        startedAt: Date.parse('2026-11-20T18:00:00Z'),
        finishedAt: Date.parse('2026-11-20T19:00:00Z'),
        programDayId: 'd1',
        programDayName: 'День 1',
        exerciseIds: ['ex-wrist'],
        cycleId: 'c1',
        cycleNumber: 1,
        weekIndex: 2,
        weekName: 'Пик',
        weekPhase: 'peak',
        bodyweightKg: 85,
        notes: '',
        sets: [
          {
            id: 'new-r-strap',
            exerciseId: 'ex-wrist',
            hand: 'right',
            weight: 47.5,
            reps: 4,
            rir: 1,
            isWarmup: false,
            tagId: 'tag-strap',
            tagNameSnapshot: 'Лямка',
            isStatic: false,
            loggedAt: 2000,
          },
          {
            id: 'new-l-hold',
            exerciseId: 'ex-wrist',
            hand: 'left',
            weight: 40,
            reps: 22,
            rir: null,
            isWarmup: false,
            tagId: 'tag-hold',
            tagNameSnapshot: 'Удержание',
            isStatic: true,
            loggedAt: 2001,
          },
        ],
      },
      {
        id: 's-active',
        date: '2026-11-25',
        startedAt: Date.parse('2026-11-25T18:00:00Z'),
        finishedAt: null, // active workout must be excluded
        programDayId: 'd1',
        programDayName: 'День 1',
        exerciseIds: ['ex-wrist'],
        cycleId: 'c1',
        cycleNumber: 1,
        weekIndex: 2,
        weekName: 'Пик',
        weekPhase: 'peak',
        bodyweightKg: 85,
        notes: '',
        sets: [
          {
            id: 'active-r',
            exerciseId: 'ex-wrist',
            hand: 'right',
            weight: 99,
            reps: 1,
            rir: 0,
            isWarmup: false,
            tagId: null,
            tagNameSnapshot: null,
            isStatic: false,
            loggedAt: 3000,
          },
        ],
      },
    ];

    const full = buildExerciseSetHistory(wristWithStatic, sessions, 85);
    expect(full.totalSessions).toBe(2);
    expect(full.entries[0].sessionId).toBe('s-new');
    expect(full.entries[1].sessionId).toBe('s-old');
    expect(full.hasWarmupSets).toBe(true);
    expect(full.bestWeight).toBe(47.5);
    expect(full.bestStaticSeconds).toBe(22);
    expect(full.availableTags.map((t) => t.id)).toEqual([
      'tag-strap',
      'tag-hold',
      'tag-deleted',
    ]);
    expect(full.availableTags[2].archived).toBe(true);

    // Filter by left hand only
    const leftOnly = buildExerciseSetHistory(wristWithStatic, sessions, 85, {
      hand: 'left',
    });
    expect(leftOnly.totalSessions).toBe(2);
    expect(leftOnly.entries[0].sets).toHaveLength(1);
    expect(leftOnly.entries[0].sets[0].set.id).toBe('new-l-hold');

    // Filter by static tag
    const staticOnly = buildExerciseSetHistory(wristWithStatic, sessions, 85, {
      tag: 'tag-hold',
    });
    expect(staticOnly.totalSessions).toBe(1);
    expect(staticOnly.bestE1RM).toBeNull();
    expect(staticOnly.bestStaticSeconds).toBe(22);

    // Filter excluding warmups and filtering by cutoff date
    const noWarmups = buildExerciseSetHistory(wristWithStatic, sessions, 85, {
      includeWarmups: false,
      tag: 'base',
    });
    expect(noWarmups.totalSessions).toBe(1);
    expect(noWarmups.entries[0].sets).toHaveLength(1);
    expect(noWarmups.entries[0].sets[0].set.id).toBe('old-r');
    // hasWarmupSets stays true so UI toggle remains available
    expect(noWarmups.hasWarmupSets).toBe(true);

    // Deleted exercises fallback discovery
    const deletedList = buildDeletedExercisesFromHistory(
      sessions,
      new Map([[bench.id, bench]]),
    );
    expect(deletedList).toHaveLength(1);
    expect(deletedList[0].id).toBe('ex-wrist');
    expect(deletedList[0].laterality).toBe('unilateral');
  });
});
