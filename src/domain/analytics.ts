import {
  formatRir,
  type Exercise,
  type Goal,
  type HandScope,
  type WeekPhase,
  type WorkoutSession,
  type WorkoutSet,
} from '../types/domain';
import {
  daysBetweenIsoDates,
  type E1RMHistoryPoint,
  type Exercise1RMSnapshot,
  getEffectiveWeight,
  getVariant1RMSnapshot,
  round2,
} from './e1rm';

export interface Delta30Days {
  deltaKg: number | null;
  deltaPercent: number | null;
  isStale: boolean;
}

export interface PreviousExerciseSessionResult {
  date: string;
  sessionId: string;
  weekName: string | null;
  sets: WorkoutSet[];
  topSetSummary: string;
}

export interface WeeklyVolumePoint {
  key: string;
  label: string;
  latestDate: string;
  weekPhase: WeekPhase | null;
  tonnageKg: number;
  staticSeconds: number;
  workingSets: number;
  sessionsCount: number;
}

export interface GoalProgressResult {
  goal: Goal;
  currentValue: number | null;
  progressPercent: number;
  remaining: number | null;
  isAchieved: boolean;
  isDecreasing: boolean;
}

export type ChartPeriod = '1m' | '3m' | '6m' | 'all';

/**
 * Counts effective working sets for a single exercise (excluding warmups).
 * - Bilateral sets (`both`): 1 set = 1 working set.
 * - Unilateral sets (`right` / `left`): a right+left pair counts as 1 working set,
 *   while single-hand work (e.g., when the other hand is resting/injured) still counts fully
 *   via `Math.max(rightCount, leftCount)`.
 */
export function countExerciseWorkingSets(sets: WorkoutSet[]): number {
  let bothCount = 0;
  let rightCount = 0;
  let leftCount = 0;

  for (const s of sets) {
    if (s.isWarmup) continue;
    if (s.hand === 'right') rightCount += 1;
    else if (s.hand === 'left') leftCount += 1;
    else bothCount += 1;
  }

  return bothCount + Math.max(rightCount, leftCount);
}

/**
 * Counts total effective working sets across all exercises in a workout session.
 */
export function countSessionWorkingSets(sets: WorkoutSet[]): number {
  const byExercise = new Map<string, WorkoutSet[]>();
  for (const s of sets) {
    if (s.isWarmup) continue;
    const list = byExercise.get(s.exerciseId);
    if (list) list.push(s);
    else byExercise.set(s.exerciseId, [s]);
  }

  let total = 0;
  for (const exSets of byExercise.values()) {
    total += countExerciseWorkingSets(exSets);
  }
  return total;
}

/**
 * Finds the most recently logged set's weight & reps in a session for a given exercise, hand, and tag.
 * Prefers matching tag & hand, falling back gracefully across hand and tag.
 */
export function getLastLoggedWeightAndReps(
  sets: WorkoutSet[],
  exerciseId: string,
  hand: HandScope,
  tagId: string | null = null,
): { weight: number; reps: number } | undefined {
  const targetTagId = tagId ?? null;
  let exactMatch: WorkoutSet | undefined;
  let sameTagAnyHand: WorkoutSet | undefined;
  let sameHandAnyTag: WorkoutSet | undefined;
  let anyMatch: WorkoutSet | undefined;

  for (const s of sets) {
    if (s.exerciseId !== exerciseId) continue;
    const sTagId = s.tagId ?? null;
    anyMatch = s;
    if (s.hand === hand) {
      sameHandAnyTag = s;
    }
    if (sTagId === targetTagId) {
      sameTagAnyHand = s;
      if (s.hand === hand) {
        exactMatch = s;
      }
    }
  }

  const chosen = exactMatch ?? sameTagAnyHand ?? sameHandAnyTag ?? anyMatch;
  return chosen ? { weight: chosen.weight, reps: chosen.reps } : undefined;
}

export function getPeriodCutoffIso(
  period: ChartPeriod,
  referenceIsoDate = getTodayIsoDate(),
): string | null {
  if (period === 'all') return null;
  const days = period === '1m' ? 31 : period === '3m' ? 92 : 184;
  const ms = Date.parse(`${referenceIsoDate}T12:00:00Z`);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms - days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

/**
 * Computes 30-day delta in 1RM relative to `referenceIsoDate` (defaults to today).
 * If the latest workout itself is older than 30 days from today, returns stale null delta
 * instead of misleadingly showing progress from months ago.
 */
export function compute30DayDelta(
  history: E1RMHistoryPoint[],
  referenceIsoDate = getTodayIsoDate(),
): Delta30Days {
  if (history.length === 0) {
    return { deltaKg: null, deltaPercent: null, isStale: false };
  }

  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const latest = sorted[sorted.length - 1];
  const daysSinceLatest = daysBetweenIsoDates(latest.date, referenceIsoDate);

  if (daysSinceLatest > 30) {
    return { deltaKg: null, deltaPercent: null, isStale: true };
  }

  if (sorted.length < 2) {
    return { deltaKg: null, deltaPercent: null, isStale: false };
  }

  const refMs = Date.parse(`${referenceIsoDate}T00:00:00Z`);
  if (Number.isNaN(refMs)) {
    return { deltaKg: null, deltaPercent: null, isStale: false };
  }

  const cutoffMs = refMs - 30 * 24 * 60 * 60 * 1000;
  let baseline = sorted[0];
  for (const pt of sorted) {
    const ptMs = Date.parse(`${pt.date}T00:00:00Z`);
    if (ptMs <= cutoffMs) {
      baseline = pt;
    } else {
      break;
    }
  }

  if (baseline.date === latest.date) {
    return { deltaKg: null, deltaPercent: null, isStale: false };
  }

  const deltaKg = round2(latest.e1rm - baseline.e1rm);
  const deltaPercent =
    baseline.e1rm > 0 ? round2((deltaKg / baseline.e1rm) * 100) : null;
  return { deltaKg, deltaPercent, isStale: false };
}

/**
 * Finds the most recent completed workout session containing sets
 * for the given exercise, hand, and tag variant (`tagId = null` = untagged base),
 * excluding `excludeSessionId`.
 */
export function getPreviousExerciseResult(
  exercise: Exercise,
  hand: HandScope,
  sessions: WorkoutSession[],
  excludeSessionId?: string,
  tagId: string | null = null,
): PreviousExerciseSessionResult | null {
  const targetTagId = tagId ?? null;
  const candidates = sessions
    .filter((s) => s.id !== excludeSessionId && s.finishedAt !== null)
    .sort((a, b) => b.startedAt - a.startedAt);

  for (const session of candidates) {
    const matchingSets = session.sets.filter(
      (set) =>
        set.exerciseId === exercise.id &&
        set.hand === hand &&
        (set.tagId ?? null) === targetTagId,
    );
    if (matchingSets.length === 0) continue;

    const working = matchingSets.filter((s) => !s.isWarmup);
    const pool = working.length > 0 ? working : matchingSets;

    const top = pool.reduce((best, cur) => {
      if (cur.weight > best.weight) return cur;
      if (cur.weight === best.weight && cur.reps > best.reps) return cur;
      return best;
    }, pool[0]);

    const rirPart = top.isWarmup
      ? ' · Разминка'
      : top.rir !== null
        ? ` · RIR ${formatRir(top.rir)}`
        : '';
    const weightLabel = exercise.includeBodyweight
      ? `${top.weight >= 0 ? '+' : ''}${top.weight}`
      : `${top.weight}`;
    const topSetSummary = top.isStatic
      ? `${weightLabel} кг · ${top.reps}с${rirPart}`
      : `${weightLabel} кг × ${top.reps}${rirPart}`;

    return {
      date: session.date,
      sessionId: session.id,
      weekName: session.weekName,
      sets: matchingSets,
      topSetSummary,
    };
  }

  return null;
}

/**
 * Aggregates weekly dynamic tonnage (kg), static hold time (sec), and working sets across completed workouts.
 * Includes `cycleId` in bucket keys so separate cycles with identical cycleNumber/weekIndex never collide.
 */
export function buildWeeklyVolumeSeries(
  sessions: WorkoutSession[],
  exercisesById: Map<string, Exercise>,
  fallbackBodyweightKg: number,
  cutoffIsoDate: string | null = null,
): WeeklyVolumePoint[] {
  const completed = sessions
    .filter(
      (s) =>
        s.finishedAt !== null &&
        (!cutoffIsoDate || s.date >= cutoffIsoDate),
    )
    .sort((a, b) => a.startedAt - b.startedAt);

  const buckets = new Map<string, WeeklyVolumePoint>();

  for (const session of completed) {
    const hasCycleMeta = session.cycleNumber !== null && session.weekIndex !== null;
    const isoWeek = getIsoWeekYearAndNumber(session.date);
    const key = hasCycleMeta
      ? `${session.cycleId ?? 'nocycle'}-c${session.cycleNumber}-w${session.weekIndex}`
      : `d-${isoWeek.year}-w${String(isoWeek.week).padStart(2, '0')}`;

    const label = hasCycleMeta
      ? `Ц${session.cycleNumber}·Н${(session.weekIndex as number) + 1}`
      : session.date.slice(5);

    const existing = buckets.get(key) ?? {
      key,
      label,
      latestDate: session.date,
      weekPhase: session.weekPhase,
      tonnageKg: 0,
      staticSeconds: 0,
      workingSets: 0,
      sessionsCount: 0,
    };

    if (session.date > existing.latestDate) {
      existing.latestDate = session.date;
    }
    existing.sessionsCount += 1;
    if (session.weekPhase && !existing.weekPhase) {
      existing.weekPhase = session.weekPhase;
    }

    existing.workingSets += countSessionWorkingSets(session.sets);

    for (const set of session.sets) {
      if (set.isWarmup) continue;

      if (set.isStatic) {
        existing.staticSeconds += Math.max(0, set.reps);
        continue;
      }

      const ex = exercisesById.get(set.exerciseId);
      const effectiveW = getEffectiveWeight(
        set.weight,
        ex?.includeBodyweight ?? false,
        set.bodyweightKg ?? session.bodyweightKg ?? fallbackBodyweightKg,
      );
      if (effectiveW > 0) {
        existing.tonnageKg += effectiveW * Math.max(0, set.reps);
      }
    }

    buckets.set(key, existing);
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.latestDate.localeCompare(b.latestDate))
    .map((pt) => ({
      ...pt,
      tonnageKg: Math.round(pt.tonnageKg),
    }));
}

function getIsoWeekYearAndNumber(isoDate: string): { year: number; week: number } {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) {
    return { year: Number(isoDate.slice(0, 4)) || 0, week: 1 };
  }
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const isoYear = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { year: isoYear, week };
}

/**
 * Evaluates current progress of a Goal against live 1RM snapshots.
 * Supports:
 * - Increasing goals (targetValue > startValue) AND decreasing goals (targetValue < startValue, e.g. weight loss or reducing asymmetry).
 * - `added_e1rm` uses the historical bodyweight recorded with the set (falling back to settings bodyweight only for manual start 1RM).
 * - `asymmetry` tracks |asymmetryPercent| of a unilateral exercise.
 * - `bodyweight` tracks settings.bodyweightKg.
 */
export function evaluateGoalProgress(
  goal: Goal,
  snapshotsByExerciseId: Map<string, Exercise1RMSnapshot>,
  bodyweightKg: number,
): GoalProgressResult {
  const isDecreasing = goal.targetValue < goal.startValue;
  let currentValue: number | null = null;

  if (goal.metricMode === 'bodyweight') {
    currentValue = round2(bodyweightKg);
  } else if (goal.metricMode === 'manual' || !goal.exerciseId) {
    currentValue = goal.manualCurrentValue ?? null;
  } else {
    const snap = snapshotsByExerciseId.get(goal.exerciseId);
    const variant = getVariant1RMSnapshot(snap, goal.tagId ?? null);
    if (variant) {
      if (goal.metricMode === 'asymmetry') {
        currentValue =
          variant.asymmetryPercent != null
            ? round2(Math.abs(variant.asymmetryPercent))
            : null;
      } else {
        const resolved =
          goal.hand === 'right'
            ? variant.right
            : goal.hand === 'left'
              ? variant.left
              : variant.both;
        if (resolved?.current != null) {
          if (goal.metricMode === 'added_e1rm') {
            currentValue =
              resolved.currentAdded != null
                ? resolved.currentAdded
                : round2(resolved.current - bodyweightKg);
          } else {
            currentValue = resolved.current;
          }
        }
      }
    }
  }

  if (currentValue === null) {
    return {
      goal,
      currentValue: null,
      progressPercent: 0,
      remaining: round2(Math.abs(goal.targetValue - goal.startValue)),
      isAchieved: false,
      isDecreasing,
    };
  }

  if (isDecreasing) {
    const span = goal.startValue - goal.targetValue;
    const rawPct =
      span > 0
        ? ((goal.startValue - currentValue) / span) * 100
        : currentValue <= goal.targetValue
          ? 100
          : 0;
    const progressPercent = Math.max(0, Math.min(100, Math.round(rawPct)));
    const remaining = round2(Math.max(0, currentValue - goal.targetValue));
    return {
      goal,
      currentValue,
      progressPercent,
      remaining,
      isAchieved: currentValue <= goal.targetValue,
      isDecreasing: true,
    };
  }

  const span = goal.targetValue - goal.startValue;
  const rawPct =
    span > 0
      ? ((currentValue - goal.startValue) / span) * 100
      : currentValue >= goal.targetValue
        ? 100
        : 0;
  const progressPercent = Math.max(0, Math.min(100, Math.round(rawPct)));
  const remaining = round2(Math.max(0, goal.targetValue - currentValue));

  return {
    goal,
    currentValue,
    progressPercent,
    remaining,
    isAchieved: currentValue >= goal.targetValue,
    isDecreasing: false,
  };
}

/**
 * Converts an ISO YYYY-MM-DD string to a local timestamp, preserving time-of-day from `preserveFromMs`
 * if provided (or defaulting to defaultHour:00 local time). Ensures chronological sorting updates when dates are edited.
 */
export function isoDateToLocalTimestamp(
  isoDate: string,
  preserveFromMs?: number | null,
  defaultHour = 19,
): number {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return preserveFromMs ?? Date.now();
  }
  const [y, m, d] = parts;
  if (preserveFromMs != null && Number.isFinite(preserveFromMs)) {
    const prev = new Date(preserveFromMs);
    return new Date(
      y,
      m - 1,
      d,
      prev.getHours(),
      prev.getMinutes(),
      prev.getSeconds(),
      prev.getMilliseconds(),
    ).getTime();
  }
  return new Date(y, m - 1, d, defaultHour, 0, 0, 0).getTime();
}

export function getSessionDurationMinutes(
  startedAt: number,
  finishedAt: number | null,
): number | null {
  if (finishedAt === null || finishedAt <= startedAt) return null;
  return Math.max(1, Math.round((finishedAt - startedAt) / 60000));
}

export function formatElapsedClock(startedAtMs: number, nowMs: number): string {
  const sec = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatRuDate(isoDate: string, includeYear = false): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  const months = [
    'янв',
    'фев',
    'мар',
    'апр',
    'май',
    'июн',
    'июл',
    'авг',
    'сен',
    'окт',
    'ноя',
    'дек',
  ];
  const monthIdx = Number(m) - 1;
  const dayNum = Number(d);
  if (monthIdx < 0 || monthIdx > 11 || Number.isNaN(dayNum)) return isoDate;
  return includeYear ? `${dayNum} ${months[monthIdx]} ${y}` : `${dayNum} ${months[monthIdx]}`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
