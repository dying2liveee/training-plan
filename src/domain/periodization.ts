import {
  getNonStaticExerciseTags,
  type AppSettings,
  type Exercise,
  type PeriodizationCycle,
  type PeriodizationWeek,
  type WeekPhase,
} from '../types/domain';
import type { Exercise1RMSnapshot, Variant1RMSnapshot } from './e1rm';

export const MIN_CYCLE_WEEKS = 2;
export const MAX_CYCLE_WEEKS = 12;

export interface EffectiveWeekConfig extends PeriodizationWeek {
  effectivePercentMin: number;
  effectivePercentMax: number;
  effectiveSets: number;
  hasExerciseOverride: boolean;
}

export interface HandPrescription {
  hasWeight: boolean;
  current1RM: number | null;
  source1RM: 'calculated' | 'manual' | 'none';
  isStale1RM: boolean;
  daysSinceLastValid: number | null;
  recommendedWeight: number | null;
  weightMin: number | null;
  weightMax: number | null;
  recommendedTotalWeight: number | null;
  /** True when includeBodyweight target is below user's bodyweight (requires assistance / band / gravitron). */
  isAssistedWeight: boolean;
  assistanceKg: number | null;
  assistanceHint: string | null;
  effectivePercentMin: number;
  effectivePercentMax: number;
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
  suggestedReps: number;
  targetRir: number | null;
  roundingStep: number;
  includeBodyweight: boolean;
  bodyweightKg: number;
}

export interface VariantPrescription {
  both: HandPrescription | null;
  right: HandPrescription | null;
  left: HandPrescription | null;
}

export interface ExercisePrescription extends VariantPrescription {
  exerciseId: string;
  laterality: Exercise['laterality'];
  week: EffectiveWeekConfig;
  weekIndex: number;
  /** Working weight prescriptions per non-static custom ExerciseTag.id */
  byTagId: Record<string, VariantPrescription>;
}

export function getVariantPrescription(
  prescription: ExercisePrescription | null | undefined,
  tagId?: string | null,
): VariantPrescription | null {
  if (!prescription) return null;
  if (!tagId) return prescription;
  return prescription.byTagId[tagId] ?? null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  const r = Math.round(value * 10) / 10;
  return r === 0 ? 0 : r;
}

/**
 * Rounds any weight value to the nearest valid plate/dumbbell step.
 */
export function roundWeightToStep(weight: number, step: number): number {
  if (!Number.isFinite(weight)) return 0;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const rounded = Math.round(weight / safeStep) * safeStep;
  const clean = Number(rounded.toFixed(4));
  return clean === 0 ? 0 : clean;
}

/**
 * Creates the default 3+1 periodization cycle preset.
 */
export function createDefault3Plus1Cycle(
  startDateIso: string,
  id = 'cycle-default-3plus1',
  name = 'Базовый цикл 3+1',
): PeriodizationCycle {
  return {
    id,
    name,
    activeWeekIndex: 0,
    cycleNumber: 1,
    weekStartedAt: startDateIso,
    autoAdvanceWeekly: false,
    exerciseOverrides: {},
    updatedAt: Date.now(),
    weeks: [
      {
        id: `${id}-w1`,
        name: 'Нагрузка',
        phase: 'load',
        percentMode: 'exact',
        targetPercentMin: 75,
        targetPercentMax: 75,
        targetSets: 4,
        targetRepsMin: 8,
        targetRepsMax: 10,
        targetRir: 2,
        volumeMultiplier: 1,
        intensityMultiplier: 1,
      },
      {
        id: `${id}-w2`,
        name: 'Прогрессия',
        phase: 'load',
        percentMode: 'range',
        targetPercentMin: 80,
        targetPercentMax: 82.5,
        targetSets: 4,
        targetRepsMin: 6,
        targetRepsMax: 8,
        targetRir: 1.5,
        volumeMultiplier: 1,
        intensityMultiplier: 1,
      },
      {
        id: `${id}-w3`,
        name: 'Пиковая неделя',
        phase: 'peak',
        percentMode: 'range',
        targetPercentMin: 85,
        targetPercentMax: 90,
        targetSets: 5,
        targetRepsMin: 3,
        targetRepsMax: 5,
        targetRir: 1,
        volumeMultiplier: 1,
        intensityMultiplier: 1,
      },
      {
        id: `${id}-w4`,
        name: 'Разгрузка (Deload)',
        phase: 'deload',
        percentMode: 'range',
        targetPercentMin: 60,
        targetPercentMax: 65,
        targetSets: 2,
        targetRepsMin: 6,
        targetRepsMax: 8,
        targetRir: 3,
        volumeMultiplier: 1,
        intensityMultiplier: 1,
      },
    ],
  };
}

export function duplicateCycle(
  source: PeriodizationCycle,
  newId: string,
  todayIso: string,
): PeriodizationCycle {
  return {
    ...source,
    id: newId,
    name: `${source.name} (копия)`,
    activeWeekIndex: 0,
    cycleNumber: 1,
    weekStartedAt: todayIso,
    weeks: source.weeks.map((w, idx) => ({
      ...w,
      id: `${newId}-w${idx + 1}`,
    })),
    exerciseOverrides: JSON.parse(JSON.stringify(source.exerciseOverrides ?? {})),
    updatedAt: Date.now(),
  };
}

/**
 * Creates a sensible template week when adding a new week to a cycle.
 */
export function createNewPeriodizationWeek(
  index: number,
  phase: WeekPhase = 'load',
): PeriodizationWeek {
  const presets: Record<WeekPhase, Omit<PeriodizationWeek, 'id'>> = {
    load: {
      name: `Нагрузка ${index + 1}`,
      phase: 'load',
      percentMode: 'exact',
      targetPercentMin: 77.5,
      targetPercentMax: 77.5,
      targetSets: 4,
      targetRepsMin: 6,
      targetRepsMax: 8,
      targetRir: 2,
      volumeMultiplier: 1,
      intensityMultiplier: 1,
    },
    peak: {
      name: `Пик ${index + 1}`,
      phase: 'peak',
      percentMode: 'range',
      targetPercentMin: 85,
      targetPercentMax: 90,
      targetSets: 4,
      targetRepsMin: 3,
      targetRepsMax: 5,
      targetRir: 1,
      volumeMultiplier: 1,
      intensityMultiplier: 1,
    },
    deload: {
      name: 'Разгрузка',
      phase: 'deload',
      percentMode: 'range',
      targetPercentMin: 60,
      targetPercentMax: 65,
      targetSets: 2,
      targetRepsMin: 6,
      targetRepsMax: 8,
      targetRir: 3,
      volumeMultiplier: 1,
      intensityMultiplier: 1,
    },
    taper: {
      name: 'Подводка',
      phase: 'taper',
      percentMode: 'exact',
      targetPercentMin: 82.5,
      targetPercentMax: 82.5,
      targetSets: 3,
      targetRepsMin: 2,
      targetRepsMax: 3,
      targetRir: 2,
      volumeMultiplier: 1,
      intensityMultiplier: 1,
    },
  };

  return {
    id: `week-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ...presets[phase],
  };
}

/**
 * Resolves effective week parameters for an exercise, applying any per-exercise override
 * as well as volumeMultiplier and intensityMultiplier.
 */
export function resolveEffectiveWeekForExercise(
  cycle: PeriodizationCycle,
  weekIndex: number,
  exerciseId?: string,
): EffectiveWeekConfig {
  const clampedIndex = clamp(weekIndex, 0, Math.max(0, cycle.weeks.length - 1));
  const base = cycle.weeks[clampedIndex];
  const override = exerciseId ? cycle.exerciseOverrides?.[exerciseId] : undefined;
  const hasOverride = Boolean(override && override.enabled);

  const weekPatch = hasOverride ? override?.weekOverrides?.[clampedIndex] : undefined;
  const merged: PeriodizationWeek = {
    ...base,
    ...(weekPatch ?? {}),
  };

  const percentOffset = hasOverride ? (override?.percentOffset ?? 0) : 0;
  const setsOffset = hasOverride ? (override?.setsOffset ?? 0) : 0;

  const rawMin = merged.targetPercentMin + percentOffset;
  const rawMax =
    merged.percentMode === 'exact'
      ? rawMin
      : Math.max(rawMin, merged.targetPercentMax + percentOffset);

  const intensityMult =
    Number.isFinite(merged.intensityMultiplier) && merged.intensityMultiplier > 0
      ? merged.intensityMultiplier
      : 1;
  const volumeMult =
    Number.isFinite(merged.volumeMultiplier) && merged.volumeMultiplier > 0
      ? merged.volumeMultiplier
      : 1;

  const effectivePercentMin = round1(clamp(rawMin * intensityMult, 20, 120));
  const effectivePercentMax = round1(
    clamp(rawMax * intensityMult, effectivePercentMin, 120),
  );
  const effectiveSets = Math.max(
    1,
    Math.round((merged.targetSets + setsOffset) * volumeMult),
  );

  const targetRepsMin = Math.max(1, Math.round(merged.targetRepsMin));
  const targetRepsMax = Math.max(targetRepsMin, Math.round(merged.targetRepsMax));

  return {
    ...merged,
    targetPercentMin: round1(clamp(rawMin, 20, 120)),
    targetPercentMax: round1(clamp(rawMax, 20, 120)),
    targetRepsMin,
    targetRepsMax,
    effectivePercentMin,
    effectivePercentMax,
    effectiveSets,
    hasExerciseOverride: hasOverride,
  };
}

/**
 * Calculates working weight prescription for one hand (or bilateral exercise).
 */
export function calculateHandPrescription(params: {
  current1RM: number | null;
  source1RM: 'calculated' | 'manual' | 'none';
  isStale1RM?: boolean;
  daysSinceLastValid?: number | null;
  week: EffectiveWeekConfig;
  roundingStep: number;
  includeBodyweight: boolean;
  bodyweightKg: number;
}): HandPrescription {
  const {
    current1RM,
    source1RM,
    isStale1RM = false,
    daysSinceLastValid = null,
    week,
    roundingStep,
    includeBodyweight,
    bodyweightKg,
  } = params;

  const suggestedReps = Math.round((week.targetRepsMin + week.targetRepsMax) / 2);

  if (current1RM === null || !Number.isFinite(current1RM) || current1RM <= 0) {
    return {
      hasWeight: false,
      current1RM: null,
      source1RM: 'none',
      isStale1RM: false,
      daysSinceLastValid: null,
      recommendedWeight: null,
      weightMin: null,
      weightMax: null,
      recommendedTotalWeight: null,
      isAssistedWeight: false,
      assistanceKg: null,
      assistanceHint: null,
      effectivePercentMin: week.effectivePercentMin,
      effectivePercentMax: week.effectivePercentMax,
      targetSets: week.effectiveSets,
      targetRepsMin: week.targetRepsMin,
      targetRepsMax: week.targetRepsMax,
      suggestedReps,
      targetRir: week.targetRir,
      roundingStep,
      includeBodyweight,
      bodyweightKg,
    };
  }

  const rawTotalMin = current1RM * (week.effectivePercentMin / 100);
  const rawTotalMax = current1RM * (week.effectivePercentMax / 100);
  const rawTotalMid = (rawTotalMin + rawTotalMax) / 2;

  const bwOffset = includeBodyweight ? bodyweightKg : 0;

  const weightMin = roundWeightToStep(rawTotalMin - bwOffset, roundingStep);
  const weightMax = roundWeightToStep(rawTotalMax - bwOffset, roundingStep);
  const recommendedWeight = roundWeightToStep(rawTotalMid - bwOffset, roundingStep);
  const recommendedTotalWeight = roundWeightToStep(rawTotalMid, roundingStep);

  const isAssistedWeight = includeBodyweight && recommendedWeight < 0;
  const assistanceKg = isAssistedWeight ? Math.abs(recommendedWeight) : null;
  const assistanceHint = isAssistedWeight
    ? `Облегчение ${formatWeight(assistanceKg)} кг (резина / гравитрон) или работа со своим весом`
    : null;

  return {
    hasWeight: true,
    current1RM,
    source1RM,
    isStale1RM,
    daysSinceLastValid,
    recommendedWeight,
    weightMin,
    weightMax,
    recommendedTotalWeight,
    isAssistedWeight,
    assistanceKg,
    assistanceHint,
    effectivePercentMin: week.effectivePercentMin,
    effectivePercentMax: week.effectivePercentMax,
    targetSets: week.effectiveSets,
    targetRepsMin: week.targetRepsMin,
    targetRepsMax: week.targetRepsMax,
    suggestedReps,
    targetRir: week.targetRir,
    roundingStep,
    includeBodyweight,
    bodyweightKg,
  };
}

function calculateVariantPrescription(
  exercise: Exercise,
  variant: Variant1RMSnapshot | null | undefined,
  week: EffectiveWeekConfig,
  roundingStep: number,
  bodyweightKg: number,
): VariantPrescription {
  if (exercise.laterality === 'bilateral') {
    return {
      both: calculateHandPrescription({
        current1RM: variant?.both?.current ?? null,
        source1RM: variant?.both?.source ?? 'none',
        isStale1RM: variant?.both?.isStale ?? false,
        daysSinceLastValid: variant?.both?.daysSinceLastValid ?? null,
        week,
        roundingStep,
        includeBodyweight: exercise.includeBodyweight,
        bodyweightKg,
      }),
      right: null,
      left: null,
    };
  }

  return {
    both: null,
    right: calculateHandPrescription({
      current1RM: variant?.right?.current ?? null,
      source1RM: variant?.right?.source ?? 'none',
      isStale1RM: variant?.right?.isStale ?? false,
      daysSinceLastValid: variant?.right?.daysSinceLastValid ?? null,
      week,
      roundingStep,
      includeBodyweight: exercise.includeBodyweight,
      bodyweightKg,
    }),
    left: calculateHandPrescription({
      current1RM: variant?.left?.current ?? null,
      source1RM: variant?.left?.source ?? 'none',
      isStale1RM: variant?.left?.isStale ?? false,
      daysSinceLastValid: variant?.left?.daysSinceLastValid ?? null,
      week,
      roundingStep,
      includeBodyweight: exercise.includeBodyweight,
      bodyweightKg,
    }),
  };
}

/**
 * Calculates reactive working weight prescriptions for an exercise
 * (separately for Right and Left hands when unilateral, and independently for each non-static custom tag).
 */
export function calculateExercisePrescription(
  exercise: Exercise,
  snapshot: Exercise1RMSnapshot,
  cycle: PeriodizationCycle,
  settings: Pick<AppSettings, 'globalRoundingStep' | 'bodyweightKg'>,
  weekIndex = cycle.activeWeekIndex,
): ExercisePrescription {
  const clampedIndex = clamp(weekIndex, 0, Math.max(0, cycle.weeks.length - 1));
  const week = resolveEffectiveWeekForExercise(cycle, clampedIndex, exercise.id);
  const roundingStep =
    exercise.customRoundingStep != null && exercise.customRoundingStep > 0
      ? exercise.customRoundingStep
      : settings.globalRoundingStep;

  const base = calculateVariantPrescription(
    exercise,
    snapshot,
    week,
    roundingStep,
    settings.bodyweightKg,
  );

  const byTagId: Record<string, VariantPrescription> = {};
  for (const tag of getNonStaticExerciseTags(exercise)) {
    byTagId[tag.id] = calculateVariantPrescription(
      exercise,
      snapshot.byTagId?.[tag.id],
      week,
      roundingStep,
      settings.bodyweightKg,
    );
  }

  return {
    exerciseId: exercise.id,
    laterality: exercise.laterality,
    week,
    weekIndex: clampedIndex,
    ...base,
    byTagId,
  };
}

export function addWeekToCycle(
  cycle: PeriodizationCycle,
  week?: PeriodizationWeek,
): PeriodizationCycle {
  if (cycle.weeks.length >= MAX_CYCLE_WEEKS) {
    return cycle;
  }
  const newWeek = week ?? createNewPeriodizationWeek(cycle.weeks.length, 'load');
  return {
    ...cycle,
    weeks: [...cycle.weeks, newWeek],
    updatedAt: Date.now(),
  };
}

export function removeWeekFromCycle(
  cycle: PeriodizationCycle,
  removeIndex: number,
): PeriodizationCycle {
  if (cycle.weeks.length <= MIN_CYCLE_WEEKS) {
    return cycle;
  }
  if (removeIndex < 0 || removeIndex >= cycle.weeks.length) {
    return cycle;
  }

  const nextWeeks = cycle.weeks.filter((_, idx) => idx !== removeIndex);
  let nextActive = cycle.activeWeekIndex;
  if (removeIndex < cycle.activeWeekIndex) {
    nextActive = cycle.activeWeekIndex - 1;
  } else if (nextActive >= nextWeeks.length) {
    nextActive = nextWeeks.length - 1;
  }

  const nextOverrides: PeriodizationCycle['exerciseOverrides'] = {};
  for (const [exId, ov] of Object.entries(cycle.exerciseOverrides ?? {})) {
    const remapped: typeof ov.weekOverrides = {};
    for (const [kStr, patch] of Object.entries(ov.weekOverrides ?? {})) {
      const idx = Number(kStr);
      if (idx === removeIndex) continue;
      const newIdx = idx > removeIndex ? idx - 1 : idx;
      remapped[newIdx] = patch;
    }
    nextOverrides[exId] = { ...ov, weekOverrides: remapped };
  }

  return {
    ...cycle,
    weeks: nextWeeks,
    activeWeekIndex: clamp(nextActive, 0, nextWeeks.length - 1),
    exerciseOverrides: nextOverrides,
    updatedAt: Date.now(),
  };
}

export function reorderWeeksInCycle(
  cycle: PeriodizationCycle,
  fromIndex: number,
  toIndex: number,
): PeriodizationCycle {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= cycle.weeks.length ||
    toIndex >= cycle.weeks.length
  ) {
    return cycle;
  }

  const indexOrder = cycle.weeks.map((_, idx) => idx);
  const [movedIdx] = indexOrder.splice(fromIndex, 1);
  indexOrder.splice(toIndex, 0, movedIdx);

  const oldToNew = new Map<number, number>();
  indexOrder.forEach((oldIdx, newIdx) => oldToNew.set(oldIdx, newIdx));

  const nextWeeks = indexOrder.map((oldIdx) => cycle.weeks[oldIdx]);
  const nextActive = oldToNew.get(cycle.activeWeekIndex) ?? 0;

  const nextOverrides: PeriodizationCycle['exerciseOverrides'] = {};
  for (const [exId, ov] of Object.entries(cycle.exerciseOverrides ?? {})) {
    const remapped: typeof ov.weekOverrides = {};
    for (const [kStr, patch] of Object.entries(ov.weekOverrides ?? {})) {
      const newIdx = oldToNew.get(Number(kStr));
      if (newIdx !== undefined) {
        remapped[newIdx] = patch;
      }
    }
    nextOverrides[exId] = { ...ov, weekOverrides: remapped };
  }

  return {
    ...cycle,
    weeks: nextWeeks,
    activeWeekIndex: nextActive,
    exerciseOverrides: nextOverrides,
    updatedAt: Date.now(),
  };
}

export function advanceCycleWeek(
  cycle: PeriodizationCycle,
  todayDateIso: string,
): PeriodizationCycle {
  const isLastWeek = cycle.activeWeekIndex >= cycle.weeks.length - 1;
  return {
    ...cycle,
    activeWeekIndex: isLastWeek ? 0 : cycle.activeWeekIndex + 1,
    cycleNumber: isLastWeek ? cycle.cycleNumber + 1 : cycle.cycleNumber,
    weekStartedAt: todayDateIso,
    updatedAt: Date.now(),
  };
}

export function startNewCycle(
  cycle: PeriodizationCycle,
  todayDateIso: string,
): PeriodizationCycle {
  return {
    ...cycle,
    activeWeekIndex: 0,
    cycleNumber: cycle.cycleNumber + 1,
    weekStartedAt: todayDateIso,
    updatedAt: Date.now(),
  };
}

export function computeAutoAdvancedCycle(
  cycle: PeriodizationCycle,
  todayDateIso: string,
): { cycle: PeriodizationCycle; changed: boolean } {
  if (!cycle.autoAdvanceWeekly || !cycle.weekStartedAt || cycle.weeks.length === 0) {
    return { cycle, changed: false };
  }
  const startMs = Date.parse(`${cycle.weekStartedAt}T00:00:00Z`);
  const todayMs = Date.parse(`${todayDateIso}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(todayMs)) {
    return { cycle, changed: false };
  }
  const diffDays = Math.floor((todayMs - startMs) / (1000 * 60 * 60 * 24));
  const weeksElapsed = Math.floor(diffDays / 7);
  if (weeksElapsed <= 0) {
    return { cycle, changed: false };
  }

  const totalIndex = cycle.activeWeekIndex + weeksElapsed;
  const cyclesAdded = Math.floor(totalIndex / cycle.weeks.length);
  const nextWeekIndex = totalIndex % cycle.weeks.length;
  const newStartDate = new Date(startMs + weeksElapsed * 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  return {
    changed: true,
    cycle: {
      ...cycle,
      activeWeekIndex: nextWeekIndex,
      cycleNumber: cycle.cycleNumber + cyclesAdded,
      weekStartedAt: newStartDate,
      updatedAt: Date.now(),
    },
  };
}

export function formatWeight(weight: number | null, includePlus = false): string {
  if (weight === null || !Number.isFinite(weight)) return '—';
  const formatted = Number.isInteger(weight) ? String(weight) : String(Number(weight.toFixed(2)));
  if (includePlus && weight >= 0) {
    return `+${formatted}`;
  }
  return formatted;
}
