import {
  RIR_FIVE_PLUS,
  type Exercise,
  type HandScope,
  type WorkoutSession,
  type WorkoutSet,
} from '../types/domain';

export interface E1RMHistoryPoint {
  date: string;
  sessionId: string;
  e1rm: number;
  addedE1RM: number | null;
  bestWeight: number;
  bestEffectiveWeight: number;
  bestBodyweightKg: number | null;
  bestReps: number;
  bestRir: number;
  isHighRepEstimate: boolean;
}

export interface Resolved1RM {
  current: number | null;
  currentAdded: number | null;
  latest: number | null;
  bestAllTime: number | null;
  source: 'calculated' | 'manual' | 'none';
  latestDate: string | null;
  isStale: boolean;
  daysSinceLastValid: number | null;
  history: E1RMHistoryPoint[];
}

export interface Exercise1RMSnapshot {
  exerciseId: string;
  laterality: Exercise['laterality'];
  both: Resolved1RM | null;
  right: Resolved1RM | null;
  left: Resolved1RM | null;
  /**
   * Percentage asymmetry between hands for unilateral exercises:
   * positive = right is stronger, negative = left is stronger, 0 = equal.
   */
  asymmetryPercent: number | null;
}

export interface Resolve1RMOptions {
  recentWindowDays?: number;
  referenceDateIso?: string;
}

export const DEFAULT_RECENT_WINDOW_DAYS = 35;
/** Sets above 10 reps or 12 effective reps have lower 1RM estimation precision (show warning). */
export const HIGH_REP_WARNING_REPS = 10;
export const HIGH_REP_WARNING_REFF = 12;
/** Sets above 20 effective reps are endurance sets and excluded from automatic 1RM updates. */
export const MAX_ELIGIBLE_REFF = 20;

export function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isHighRepEstimate(reps: number, rir: number | null): boolean {
  if (rir === null || !Number.isFinite(reps) || !Number.isFinite(rir) || rir >= RIR_FIVE_PLUS) {
    return false;
  }
  return reps > HIGH_REP_WARNING_REPS || reps + rir > HIGH_REP_WARNING_REFF;
}

/**
 * Computes total effective weight lifted (adds user bodyweight when exercise.includeBodyweight is enabled).
 */
export function getEffectiveWeight(
  externalWeight: number,
  includeBodyweight: boolean,
  bodyweightKg?: number | null,
): number {
  if (!Number.isFinite(externalWeight)) return 0;
  if (!includeBodyweight) return externalWeight;
  const bw = bodyweightKg != null && Number.isFinite(bodyweightKg) ? bodyweightKg : 0;
  return externalWeight + bw;
}

/**
 * Built-in, non-configurable multi-formula 1RM engine.
 * Effective reps R_eff = reps + rir.
 * - If R_eff <= 1: e1RM = effectiveWeight
 * - For 1 < R_eff <= 15: exact arithmetic mean of Epley, Brzycki, and O'Conner
 * - For 15 < R_eff < 20: smooth linear taper of Brzycki weight from 1 -> 0
 *   (prevents Brzycki blow-up as R_eff -> 36 and eliminates any discontinuity jump!)
 * - For R_eff >= 20: arithmetic mean of Epley and O'Conner
 */
export function calculateFormulaE1RM(
  effectiveWeight: number,
  reps: number,
  rir: number,
): number | null {
  if (
    !Number.isFinite(effectiveWeight) ||
    !Number.isFinite(reps) ||
    !Number.isFinite(rir)
  ) {
    return null;
  }
  if (effectiveWeight <= 0 || reps <= 0 || rir < 0) {
    return null;
  }

  const rEff = reps + rir;
  if (rEff <= 1) {
    return round2(effectiveWeight);
  }

  const epley = effectiveWeight * (1 + rEff / 30);
  const oconner = effectiveWeight * (1 + 0.025 * rEff);

  if (rEff <= 15) {
    const brzycki = effectiveWeight * (36 / (37 - rEff));
    return round2((epley + brzycki + oconner) / 3);
  }

  if (rEff < 20) {
    const brzycki = effectiveWeight * (36 / (37 - rEff));
    const brzyckiWeight = (20 - rEff) / 5; // 1 at rEff=15, 0 at rEff=20
    return round2((epley + oconner + brzycki * brzyckiWeight) / (2 + brzyckiWeight));
  }

  return round2((epley + oconner) / 2);
}

/**
 * Strict eligibility rules for 1RM calculation:
 * 1. RIR must be explicitly provided and < 5 (null/undefined or 5+ -> excluded).
 * 2. Sets tagged with strap (Лямка), static (Статика), or warmup (Разминка) are excluded.
 * 3. Hand scope must match exercise laterality.
 * 4. Effective weight and reps must be positive, 0 <= RIR < 5.
 * 5. Effective reps (reps + rir) <= MAX_ELIGIBLE_REFF (20) so high-rep endurance sets do not distort 1RM.
 */
export function isSetEligibleFor1RM(
  set: WorkoutSet,
  exercise: Pick<Exercise, 'laterality' | 'includeBodyweight'>,
  fallbackBodyweightKg?: number | null,
): boolean {
  if (set.rir === null || set.rir === undefined || !Number.isFinite(set.rir)) {
    return false;
  }
  if (set.rir < 0 || set.rir >= RIR_FIVE_PLUS) {
    return false;
  }
  if (set.tags.strap || set.tags.static || set.tags.warmup) {
    return false;
  }
  if (!Number.isFinite(set.reps) || set.reps <= 0) {
    return false;
  }
  if (set.reps + set.rir > MAX_ELIGIBLE_REFF) {
    return false;
  }
  if (exercise.laterality === 'unilateral') {
    if (set.hand !== 'right' && set.hand !== 'left') return false;
  } else {
    if (set.hand !== 'both') return false;
  }

  const effectiveWeight = getEffectiveWeight(
    set.weight,
    exercise.includeBodyweight,
    set.bodyweightKg ?? fallbackBodyweightKg,
  );
  return Number.isFinite(effectiveWeight) && effectiveWeight > 0;
}

/**
 * Computes e1RM for a single logged WorkoutSet, enforcing all strict filter rules.
 */
export function calculateSetE1RM(
  set: WorkoutSet,
  exercise: Pick<Exercise, 'laterality' | 'includeBodyweight'>,
  fallbackBodyweightKg?: number | null,
): number | null {
  if (!isSetEligibleFor1RM(set, exercise, fallbackBodyweightKg)) {
    return null;
  }
  const effectiveWeight = getEffectiveWeight(
    set.weight,
    exercise.includeBodyweight,
    set.bodyweightKg ?? fallbackBodyweightKg,
  );
  return calculateFormulaE1RM(effectiveWeight, set.reps, set.rir as number);
}

export function daysBetweenIsoDates(earlierIso: string, laterIso: string): number {
  const t1 = Date.parse(`${earlierIso}T00:00:00Z`);
  const t2 = Date.parse(`${laterIso}T00:00:00Z`);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 0;
  return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
}

/**
 * Builds chronological e1RM history by date for a specific exercise and hand scope.
 */
export function buildExercise1RMHistory(
  exercise: Pick<Exercise, 'id' | 'laterality' | 'includeBodyweight'>,
  sessions: WorkoutSession[],
  hand: HandScope,
  fallbackBodyweightKg?: number | null,
): E1RMHistoryPoint[] {
  const byDate = new Map<string, E1RMHistoryPoint>();

  for (const session of sessions) {
    const sessionBw = session.bodyweightKg ?? fallbackBodyweightKg ?? null;
    for (const set of session.sets) {
      if (set.exerciseId !== exercise.id || set.hand !== hand) continue;
      const e1rm = calculateSetE1RM(set, exercise, sessionBw);
      if (e1rm === null) continue;

      const usedBw = set.bodyweightKg ?? sessionBw;
      const effectiveWeight = getEffectiveWeight(
        set.weight,
        exercise.includeBodyweight,
        usedBw,
      );
      const addedE1RM =
        exercise.includeBodyweight && usedBw != null
          ? round2(e1rm - usedBw)
          : null;

      const existing = byDate.get(session.date);
      if (!existing || e1rm > existing.e1rm) {
        byDate.set(session.date, {
          date: session.date,
          sessionId: session.id,
          e1rm,
          addedE1RM,
          bestWeight: set.weight,
          bestEffectiveWeight: round2(effectiveWeight),
          bestBodyweightKg: usedBw,
          bestReps: set.reps,
          bestRir: set.rir as number,
          isHighRepEstimate: isHighRepEstimate(set.reps, set.rir),
        });
      }
    }
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Resolves the active (current) 1RM from history with fallback to manualStart1RM.
 * Measures `recentWindowDays` (default 35 days) relative to `referenceDateIso` (defaults to today):
 * - If at least one valid session exists within `recentWindowDays` of today: takes the max e1RM in that window
 *   (protects against artificial drops during a deload week).
 * - If ALL sessions are older than `recentWindowDays` (e.g. a multi-month layoff): marks `isStale: true`
 *   and falls back to the latest valid session (not an ancient peak) so the UI warns the user.
 */
export function resolveCurrent1RM(
  history: E1RMHistoryPoint[],
  manualStart1RM: number | null,
  options: Resolve1RMOptions | number = {},
): Resolved1RM {
  const resolvedOpts: Resolve1RMOptions =
    typeof options === 'number' ? { recentWindowDays: options } : options;

  const recentWindowDays =
    resolvedOpts.recentWindowDays ?? DEFAULT_RECENT_WINDOW_DAYS;
  const referenceDateIso = resolvedOpts.referenceDateIso ?? getLocalTodayIso();

  const validManual =
    manualStart1RM != null && Number.isFinite(manualStart1RM) && manualStart1RM > 0
      ? round2(manualStart1RM)
      : null;

  if (history.length === 0) {
    return {
      current: validManual,
      currentAdded: null,
      latest: null,
      bestAllTime: null,
      source: validManual !== null ? 'manual' : 'none',
      latestDate: null,
      isStale: false,
      daysSinceLastValid: null,
      history: [],
    };
  }

  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const latestPoint = sorted[sorted.length - 1];
  const daysSinceLastValid = Math.max(
    0,
    daysBetweenIsoDates(latestPoint.date, referenceDateIso),
  );

  let bestAllTime = sorted[0].e1rm;
  let bestRecentPoint: E1RMHistoryPoint | null = null;

  for (const point of sorted) {
    if (point.e1rm > bestAllTime) bestAllTime = point.e1rm;
    const ageFromToday = daysBetweenIsoDates(point.date, referenceDateIso);
    // Include points up to `recentWindowDays` before referenceDateIso (also allow future-dated points)
    if (ageFromToday <= recentWindowDays) {
      if (!bestRecentPoint || point.e1rm > bestRecentPoint.e1rm) {
        bestRecentPoint = point;
      }
    }
  }

  const isStale = bestRecentPoint === null;
  const chosenPoint = bestRecentPoint ?? latestPoint;

  return {
    current: round2(chosenPoint.e1rm),
    currentAdded: chosenPoint.addedE1RM,
    latest: round2(latestPoint.e1rm),
    bestAllTime: round2(bestAllTime),
    source: 'calculated',
    latestDate: latestPoint.date,
    isStale,
    daysSinceLastValid,
    history: sorted,
  };
}

/**
 * Computes hand asymmetry percentage for unilateral exercises.
 * Positive => right hand stronger; Negative => left hand stronger.
 */
export function calculateAsymmetryPercent(
  right1RM: number | null,
  left1RM: number | null,
): number | null {
  if (right1RM === null || left1RM === null || right1RM <= 0 || left1RM <= 0) {
    return null;
  }
  const maxVal = Math.max(right1RM, left1RM);
  const diff = right1RM - left1RM;
  return round2((diff / maxVal) * 100);
}

/**
 * Produces complete 1RM snapshot for any exercise (bilateral or unilateral).
 */
export function getExercise1RMSnapshot(
  exercise: Exercise,
  sessions: WorkoutSession[],
  fallbackBodyweightKg?: number | null,
  options?: Resolve1RMOptions | number,
): Exercise1RMSnapshot {
  if (exercise.laterality === 'bilateral') {
    const history = buildExercise1RMHistory(
      exercise,
      sessions,
      'both',
      fallbackBodyweightKg,
    );
    const both = resolveCurrent1RM(history, exercise.manualStart1RM, options);
    return {
      exerciseId: exercise.id,
      laterality: 'bilateral',
      both,
      right: null,
      left: null,
      asymmetryPercent: null,
    };
  }

  const rightHistory = buildExercise1RMHistory(
    exercise,
    sessions,
    'right',
    fallbackBodyweightKg,
  );
  const leftHistory = buildExercise1RMHistory(
    exercise,
    sessions,
    'left',
    fallbackBodyweightKg,
  );

  const right = resolveCurrent1RM(
    rightHistory,
    exercise.manualStart1RMRight,
    options,
  );
  const left = resolveCurrent1RM(
    leftHistory,
    exercise.manualStart1RMLeft,
    options,
  );

  return {
    exerciseId: exercise.id,
    laterality: 'unilateral',
    both: null,
    right,
    left,
    asymmetryPercent: calculateAsymmetryPercent(right.current, left.current),
  };
}
