import { describe, expect, it } from 'vitest';
import type { AppSettings, Exercise, PeriodizationCycle } from '../types/domain';
import type { Exercise1RMSnapshot } from './e1rm';
import {
  addWeekToCycle,
  advanceCycleWeek,
  calculateExercisePrescription,
  computeAutoAdvancedCycle,
  createDefault3Plus1Cycle,
  duplicateCycle,
  removeWeekFromCycle,
  reorderWeeksInCycle,
  roundWeightToStep,
} from './periodization';

const baseSettings: Pick<AppSettings, 'globalRoundingStep' | 'bodyweightKg'> = {
  globalRoundingStep: 2.5,
  bodyweightKg: 85,
};

const benchExercise: Exercise = {
  id: 'ex-bench',
  name: 'Жим лёжа',
  laterality: 'bilateral',
  category: 'База',
  includeBodyweight: false,
  customRoundingStep: null,
  manualStart1RM: 100,
  manualStart1RMRight: null,
  manualStart1RMLeft: null,
  tags: [],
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
  manualStart1RMRight: 48,
  manualStart1RMLeft: 40,
  tags: [
    {
      id: 'tag-strap',
      name: 'Лямка',
      isStatic: false,
      manualStart1RM: null,
      manualStart1RMRight: 60,
      manualStart1RMLeft: 52,
    },
  ],
  createdAt: 1,
};

const pullupExercise: Exercise = {
  id: 'ex-pullup',
  name: 'Подтягивания с весом',
  laterality: 'bilateral',
  category: 'База',
  includeBodyweight: true,
  customRoundingStep: 1.25,
  manualStart1RM: 118,
  manualStart1RMRight: null,
  manualStart1RMLeft: null,
  tags: [],
  createdAt: 1,
};

function mockBilateralSnapshot(exId: string, current: number | null): Exercise1RMSnapshot {
  return {
    exerciseId: exId,
    laterality: 'bilateral',
    both: {
      current,
      currentAdded: null,
      latest: current,
      bestAllTime: current,
      source: current != null ? 'calculated' : 'none',
      latestDate: current != null ? '2026-11-20' : null,
      isStale: false,
      daysSinceLastValid: 2,
      history: [],
    },
    right: null,
    left: null,
    asymmetryPercent: null,
    byTagId: {},
  };
}

function mockUnilateralSnapshot(
  exId: string,
  right: number | null,
  left: number | null,
  byTagId: Exercise1RMSnapshot['byTagId'] = {},
): Exercise1RMSnapshot {
  return {
    exerciseId: exId,
    laterality: 'unilateral',
    both: null,
    right: {
      current: right,
      currentAdded: null,
      latest: right,
      bestAllTime: right,
      source: right != null ? 'calculated' : 'none',
      latestDate: right != null ? '2026-11-20' : null,
      isStale: false,
      daysSinceLastValid: 2,
      history: [],
    },
    left: {
      current: left,
      currentAdded: null,
      latest: left,
      bestAllTime: left,
      source: left != null ? 'calculated' : 'none',
      latestDate: left != null ? '2026-11-20' : null,
      isStale: false,
      daysSinceLastValid: 2,
      history: [],
    },
    asymmetryPercent: null,
    byTagId,
  };
}

describe('weight rounding', () => {
  it('rounds cleanly to 2.5 kg and 1.25 kg increments without float drift', () => {
    expect(roundWeightToStep(73.8, 2.5)).toBe(75);
    expect(roundWeightToStep(73.7, 2.5)).toBe(72.5);
    expect(roundWeightToStep(31.9, 1.25)).toBe(32.5);
    expect(roundWeightToStep(31.8, 1.25)).toBe(31.25);
    expect(roundWeightToStep(0, 2.5)).toBe(0);
    expect(roundWeightToStep(-0.1, 2.5)).toBe(0);
  });
});

describe('reactive working weight prescription', () => {
  it('computes bilateral working weight from default 3+1 cycle and reacts to week changes', () => {
    const cycle = createDefault3Plus1Cycle('2026-11-01');
    const snap = mockBilateralSnapshot('ex-bench', 100);

    const w1 = calculateExercisePrescription(benchExercise, snap, cycle, baseSettings, 0);
    expect(w1.both?.recommendedWeight).toBe(75);
    expect(w1.both?.targetSets).toBe(4);

    const w3 = calculateExercisePrescription(benchExercise, snap, cycle, baseSettings, 2);
    expect(w3.both?.weightMin).toBe(85);
    expect(w3.both?.weightMax).toBe(90);
    expect(w3.both?.recommendedWeight).toBe(87.5);
    expect(w3.both?.targetSets).toBe(5);
  });

  it('computes independent prescriptions for Right and Left hands and per-tag 1RMs using custom rounding step', () => {
    const cycle = createDefault3Plus1Cycle('2026-11-01');
    const strapVariant = mockUnilateralSnapshot('ex-pronation', 60, 52);
    const snap = mockUnilateralSnapshot('ex-pronation', 48, 40, {
      'tag-strap': {
        both: null,
        right: strapVariant.right,
        left: strapVariant.left,
        asymmetryPercent: null,
      },
    });

    const p1 = calculateExercisePrescription(pronationExercise, snap, cycle, baseSettings, 0);
    expect(p1.right?.recommendedWeight).toBe(36.25);
    expect(p1.left?.recommendedWeight).toBe(30);
    expect(p1.right?.roundingStep).toBe(1.25);

    // 75% of 60 = 45, 75% of 52 = 39 -> rounded to 1.25 = 38.75
    expect(p1.byTagId['tag-strap']?.right?.recommendedWeight).toBe(45);
    expect(p1.byTagId['tag-strap']?.left?.recommendedWeight).toBe(38.75);
  });

  it('flags assisted bodyweight prescription on deload with explicit assistanceKg and hint', () => {
    const cycle = createDefault3Plus1Cycle('2026-11-01');
    // Pull-up total 1RM = 118 kg, BW = 85 kg. Deload week 4: 60-65% (mid 62.5%) => 73.75 kg total => -11.25 kg added
    const snap = mockBilateralSnapshot('ex-pullup', 118);
    const deloadRx = calculateExercisePrescription(pullupExercise, snap, cycle, baseSettings, 3);

    expect(deloadRx.both?.recommendedWeight).toBeLessThan(0);
    expect(deloadRx.both?.isAssistedWeight).toBe(true);
    expect(deloadRx.both?.assistanceKg).toBe(Math.abs(deloadRx.both!.recommendedWeight!));
    expect(deloadRx.both?.assistanceHint).toContain('резина / гравитрон');
  });

  it('applies per-exercise periodization overrides independently of global cycle', () => {
    const baseCycle = createDefault3Plus1Cycle('2026-11-01');
    const cycleWithOverride: PeriodizationCycle = {
      ...baseCycle,
      exerciseOverrides: {
        'ex-pronation': {
          exerciseId: 'ex-pronation',
          enabled: true,
          percentOffset: -5,
          setsOffset: 1,
          weekOverrides: {
            0: { targetRepsMin: 10, targetRepsMax: 12 },
          },
        },
      },
    };

    const snapPronation = mockUnilateralSnapshot('ex-pronation', 50, 40);
    const snapBench = mockBilateralSnapshot('ex-bench', 100);

    const pronationRx = calculateExercisePrescription(
      pronationExercise,
      snapPronation,
      cycleWithOverride,
      baseSettings,
      0,
    );
    const benchRx = calculateExercisePrescription(
      benchExercise,
      snapBench,
      cycleWithOverride,
      baseSettings,
      0,
    );

    expect(pronationRx.right?.effectivePercentMin).toBe(70);
    expect(pronationRx.right?.recommendedWeight).toBe(35);
    expect(pronationRx.right?.targetSets).toBe(5);
    expect(benchRx.both?.effectivePercentMin).toBe(75);
  });
});

describe('cycle editing, duplication, and week transitions', () => {
  it('adds, reorders, removes, and duplicates cycles preserving overrides', () => {
    let cycle = createDefault3Plus1Cycle('2026-11-01');
    cycle = {
      ...cycle,
      activeWeekIndex: 2,
      exerciseOverrides: {
        'ex-bench': {
          exerciseId: 'ex-bench',
          enabled: true,
          percentOffset: 0,
          setsOffset: 0,
          weekOverrides: { 2: { targetPercentMin: 92.5, targetPercentMax: 92.5 } },
        },
      },
    };

    cycle = addWeekToCycle(cycle);
    expect(cycle.weeks).toHaveLength(5);

    cycle = reorderWeeksInCycle(cycle, 2, 1);
    expect(cycle.activeWeekIndex).toBe(1);
    expect(cycle.exerciseOverrides['ex-bench'].weekOverrides[1]?.targetPercentMin).toBe(92.5);

    cycle = removeWeekFromCycle(cycle, 0);
    expect(cycle.activeWeekIndex).toBe(0);

    const copy = duplicateCycle(cycle, 'cycle-copy', '2026-11-22');
    expect(copy.id).toBe('cycle-copy');
    expect(copy.weeks).toHaveLength(cycle.weeks.length);
    expect(copy.exerciseOverrides['ex-bench'].weekOverrides[0]?.targetPercentMin).toBe(92.5);
  });

  it('advances week manually and auto-advances across cycle boundary', () => {
    const cycle = {
      ...createDefault3Plus1Cycle('2026-11-01'),
      activeWeekIndex: 3,
      cycleNumber: 1,
      autoAdvanceWeekly: true,
    };

    const manualNext = advanceCycleWeek(cycle, '2026-11-08');
    expect(manualNext.activeWeekIndex).toBe(0);
    expect(manualNext.cycleNumber).toBe(2);

    const autoNext = computeAutoAdvancedCycle(cycle, '2026-11-16');
    expect(autoNext.changed).toBe(true);
    expect(autoNext.cycle.activeWeekIndex).toBe(1);
    expect(autoNext.cycle.cycleNumber).toBe(2);
  });
});
