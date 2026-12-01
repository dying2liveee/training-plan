import { describe, expect, it } from 'vitest';
import type { Exercise, WorkoutSession, WorkoutSet } from '../types/domain';
import {
  buildExercise1RMHistory,
  calculateAsymmetryPercent,
  calculateFormulaE1RM,
  calculateSetE1RM,
  getExercise1RMSnapshot,
  isHighRepEstimate,
  isSetEligibleFor1RM,
  resolveCurrent1RM,
} from './e1rm';

const benchExercise: Exercise = {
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

const pullupExercise: Exercise = {
  id: 'ex-pullup',
  name: 'Подтягивания с весом',
  laterality: 'bilateral',
  category: 'Тяга',
  includeBodyweight: true,
  customRoundingStep: 1.25,
  manualStart1RM: 115,
  manualStart1RMRight: null,
  manualStart1RMLeft: null,
  createdAt: 1,
};

const pronationExercise: Exercise = {
  id: 'ex-pronation',
  name: 'Пронация с ремнём',
  laterality: 'unilateral',
  category: 'Армрестлинг',
  includeBodyweight: false,
  customRoundingStep: 1.25,
  manualStart1RM: null,
  manualStart1RMRight: 42,
  manualStart1RMLeft: 38,
  createdAt: 1,
};

function makeSet(overrides: Partial<WorkoutSet> = {}): WorkoutSet {
  return {
    id: `set-${Math.random()}`,
    exerciseId: 'ex-bench',
    hand: 'both',
    weight: 80,
    reps: 5,
    rir: 1,
    tags: { strap: false, static: false, warmup: false },
    loggedAt: 1000,
    ...overrides,
  };
}

function makeSession(
  id: string,
  date: string,
  sets: WorkoutSet[],
  bodyweightKg = 85,
): WorkoutSession {
  return {
    id,
    date,
    startedAt: Date.parse(`${date}T10:00:00Z`),
    finishedAt: Date.parse(`${date}T11:00:00Z`),
    programDayId: 'day-1',
    programDayName: 'День 1',
    exerciseIds: ['ex-bench', 'ex-pronation', 'ex-pullup'],
    sets,
    cycleId: 'cycle-1',
    cycleNumber: 1,
    weekIndex: 0,
    weekName: 'Нагрузка',
    weekPhase: 'load',
    bodyweightKg,
    notes: '',
  };
}

describe('e1rm multi-formula engine', () => {
  it('returns weight directly when R_eff <= 1', () => {
    expect(calculateFormulaE1RM(100, 1, 0)).toBe(100);
    expect(calculateFormulaE1RM(82.5, 1, 0)).toBe(82.5);
  });

  it('computes exact arithmetic mean of Epley, Brzycki, and OConner for R_eff <= 15', () => {
    expect(calculateFormulaE1RM(80, 6, 2)).toBe(98.88);
  });

  it('supports fractional RIR values (0.5, 1.5)', () => {
    const epley = 100 * (1 + 4.5 / 30);
    const brzycki = 100 * (36 / (37 - 4.5));
    const oconner = 100 * (1 + 0.025 * 4.5);
    const expected = Math.round(((epley + brzycki + oconner) / 3) * 100) / 100;
    expect(calculateFormulaE1RM(100, 4, 0.5)).toBe(expected);
  });

  it('blends Brzycki smoothly out between R_eff 15 and 20 with no explosion or jump', () => {
    const at15 = calculateFormulaE1RM(50, 15, 0)!;
    const at17 = calculateFormulaE1RM(50, 17, 0)!;
    const at20 = calculateFormulaE1RM(50, 20, 0)!;
    const at35 = calculateFormulaE1RM(50, 35, 0)!;
    const at37 = calculateFormulaE1RM(50, 37, 0)!;

    // Monotonic, smooth, no 18x Brzycki blowup at 35
    expect(at17).toBeGreaterThan(at15);
    expect(at20).toBeGreaterThan(at17);
    expect(at35).toBeLessThan(120); // ~101 instead of 900!
    expect(at37).toBeGreaterThan(at35);
    expect(at37 - at35).toBeLessThan(5);
  });

  it('flags high-rep estimates (>10 reps or >12 R_eff) and excludes >20 R_eff sets', () => {
    expect(isHighRepEstimate(8, 2)).toBe(false);
    expect(isHighRepEstimate(11, 0)).toBe(true);
    expect(isHighRepEstimate(10, 3)).toBe(true);

    const enduranceSet = makeSet({ weight: 40, reps: 22, rir: 1 });
    expect(isSetEligibleFor1RM(enduranceSet, benchExercise)).toBe(false);
    expect(calculateSetE1RM(enduranceSet, benchExercise)).toBeNull();
  });

  it('returns null for invalid inputs (weight <= 0, reps <= 0, rir < 0)', () => {
    expect(calculateFormulaE1RM(0, 5, 1)).toBeNull();
    expect(calculateFormulaE1RM(-10, 5, 1)).toBeNull();
    expect(calculateFormulaE1RM(80, 0, 1)).toBeNull();
    expect(calculateFormulaE1RM(80, 5, -1)).toBeNull();
  });
});

describe('strict 1RM filtering rules', () => {
  it('excludes sets where RIR is null (not specified) or 5+ (light set)', () => {
    const noRirSet = makeSet({ rir: null });
    const lightSet = makeSet({ rir: 5, weight: 60, reps: 10 });
    expect(isSetEligibleFor1RM(noRirSet, benchExercise)).toBe(false);
    expect(calculateSetE1RM(noRirSet, benchExercise)).toBeNull();
    expect(isSetEligibleFor1RM(lightSet, benchExercise)).toBe(false);
    expect(calculateSetE1RM(lightSet, benchExercise)).toBeNull();
    expect(isHighRepEstimate(12, 5)).toBe(false);
  });

  it('excludes sets with strap (Лямка), static (Статика), or warmup (Разминка) tags', () => {
    const strapSet = makeSet({ tags: { strap: true, static: false, warmup: false } });
    const staticSet = makeSet({ tags: { strap: false, static: true, warmup: false } });
    const warmupSet = makeSet({ tags: { strap: false, static: false, warmup: true } });

    expect(calculateSetE1RM(strapSet, benchExercise)).toBeNull();
    expect(calculateSetE1RM(staticSet, benchExercise)).toBeNull();
    expect(calculateSetE1RM(warmupSet, benchExercise)).toBeNull();
  });

  it('adds user bodyweight when includeBodyweight is enabled and records addedE1RM with set bodyweight', () => {
    const sessions = [
      makeSession(
        's1',
        '2026-11-18',
        [
          makeSet({
            exerciseId: 'ex-pullup',
            weight: 20,
            reps: 5,
            rir: 1,
            bodyweightKg: 80,
          }),
        ],
        80,
      ),
    ];

    const history = buildExercise1RMHistory(pullupExercise, sessions, 'both', 90);
    expect(history).toHaveLength(1);
    expect(history[0].bestBodyweightKg).toBe(80);
    expect(history[0].e1rm).toBe(calculateFormulaE1RM(100, 5, 1));
    expect(history[0].addedE1RM).toBe(
      Number((history[0].e1rm - 80).toFixed(2)),
    );
  });
});

describe('independent hand calculation for unilateral exercises', () => {
  it('tracks Right and Left hands strictly separately and ignores excluded sets', () => {
    const sessions: WorkoutSession[] = [
      makeSession('s1', '2026-11-20', [
        makeSet({ exerciseId: 'ex-pronation', hand: 'right', weight: 40, reps: 5, rir: 1 }),
        makeSet({ exerciseId: 'ex-pronation', hand: 'left', weight: 32, reps: 5, rir: 1 }),
        makeSet({
          exerciseId: 'ex-pronation',
          hand: 'left',
          weight: 50,
          reps: 5,
          rir: 0,
          tags: { strap: true, static: false, warmup: false },
        }),
        makeSet({ exerciseId: 'ex-pronation', hand: 'right', weight: 55, reps: 8, rir: null }),
      ]),
    ];

    const snapshot = getExercise1RMSnapshot(pronationExercise, sessions, 85, {
      referenceDateIso: '2026-11-22',
    });
    expect(snapshot.both).toBeNull();
    expect(snapshot.right?.current).toBe(calculateFormulaE1RM(40, 5, 1));
    expect(snapshot.left?.current).toBe(calculateFormulaE1RM(32, 5, 1));
    expect(snapshot.asymmetryPercent).toBe(
      calculateAsymmetryPercent(snapshot.right!.current, snapshot.left!.current),
    );
  });
});

describe('1RM history, referenceDate staleness, and deload protection', () => {
  it('preserves recent peak across a deload week within 35-day window relative to today', () => {
    const sessions: WorkoutSession[] = [
      makeSession('s1', '2026-11-01', [makeSet({ weight: 85, reps: 5, rir: 1 })]),
      makeSession('s2', '2026-11-08', [makeSet({ weight: 90, reps: 4, rir: 0.5 })]),
      makeSession('s3', '2026-11-15', [makeSet({ weight: 65, reps: 6, rir: 3 })]),
    ];

    const history = buildExercise1RMHistory(benchExercise, sessions, 'both');
    const resolved = resolveCurrent1RM(history, benchExercise.manualStart1RM, {
      recentWindowDays: 35,
      referenceDateIso: '2026-11-22',
    });
    expect(resolved.isStale).toBe(false);
    expect(resolved.latest).toBe(history[2].e1rm);
    expect(resolved.current).toBe(history[1].e1rm);
  });

  it('marks 1RM as stale relative to today after multi-month layoff and uses latest (not ancient peak)', () => {
    const sessions: WorkoutSession[] = [
      makeSession('s1', '2026-04-01', [makeSet({ weight: 105, reps: 3, rir: 0 })]),
      makeSession('s2', '2026-05-01', [makeSet({ weight: 85, reps: 4, rir: 1 })]),
    ];

    const history = buildExercise1RMHistory(benchExercise, sessions, 'both');
    const resolved = resolveCurrent1RM(history, benchExercise.manualStart1RM, {
      recentWindowDays: 35,
      referenceDateIso: '2026-11-22',
    });
    expect(resolved.isStale).toBe(true);
    expect(resolved.daysSinceLastValid).toBeGreaterThan(180);
    expect(resolved.current).toBe(history[1].e1rm);
    expect(resolved.bestAllTime).toBe(history[0].e1rm);
  });
});
