export type Laterality = 'bilateral' | 'unilateral';
export type Hand = 'right' | 'left';
export type HandScope = 'both' | 'right' | 'left';
export type AppTheme = 'dark' | 'light';

export type ExerciseCategory = 'Армрестлинг' | 'База';

export const EXERCISE_CATEGORIES: ExerciseCategory[] = [
  'Армрестлинг',
  'База',
];

export function normalizeExerciseCategory(raw: unknown): ExerciseCategory {
  return raw === 'Армрестлинг' ? 'Армрестлинг' : 'База';
}

export interface ExerciseTag {
  id: string;
  name: string;
  /** True for isometric/static hold tags measured in seconds (excluded from 1RM & dynamic tonnage). */
  isStatic: boolean;
  manualStart1RM: number | null;
  manualStart1RMRight: number | null;
  manualStart1RMLeft: number | null;
}

export interface Exercise {
  id: string;
  name: string;
  laterality: Laterality;
  category: ExerciseCategory;
  includeBodyweight: boolean;
  customRoundingStep: number | null;
  manualStart1RM: number | null;
  manualStart1RMRight: number | null;
  manualStart1RMLeft: number | null;
  tags: ExerciseTag[];
  notes?: string;
  createdAt: number;
}

export function getExerciseTags(
  exercise: Pick<Exercise, 'tags'> | null | undefined,
): ExerciseTag[] {
  return Array.isArray(exercise?.tags) ? exercise.tags : [];
}

export function getNonStaticExerciseTags(
  exercise: Pick<Exercise, 'tags'> | null | undefined,
): ExerciseTag[] {
  return getExerciseTags(exercise).filter((t) => !t.isStatic);
}

export interface ProgramDay {
  id: string;
  name: string;
  shortLabel: string;
  description?: string;
  exerciseIds: string[];
  order: number;
}

export interface WorkoutSet {
  id: string;
  exerciseId: string;
  exerciseNameSnapshot?: string;
  hand: HandScope;
  weight: number;
  reps: number;                 // Повторения или секунды (при isStatic === true)
  rir: number | null;           // null = «Не указывать» или разминочный подход
  isWarmup: boolean;            // Системный вариант «Разминка» в разделе RIR
  tagId: string | null;         // null = без пользовательского тега; иначе id из Exercise.tags
  tagNameSnapshot?: string | null;
  isStatic: boolean;            // true = статическое удержание (секунды, без расчёта 1ПМ)
  bodyweightKg?: number | null;
  loggedAt: number;
}

export type WeekPhase = 'load' | 'peak' | 'deload' | 'taper';

export interface WorkoutSession {
  id: string;
  date: string; // YYYY-MM-DD
  startedAt: number;
  finishedAt: number | null;
  programDayId: string | null;
  programDayName: string;
  exerciseIds: string[];
  sets: WorkoutSet[];
  cycleId: string | null;
  cycleNumber: number | null;
  weekIndex: number | null;
  weekName: string | null;
  weekPhase: WeekPhase | null;
  bodyweightKg: number;
  notes: string;
  isDemo?: boolean;
}

export interface SparringSession {
  id: string;
  date: string;
  startedAt: number;
  durationMin: number;
  rpe: number;
  notes: string;
  isDemo?: boolean;
}

export interface PeriodizationWeek {
  id: string;
  name: string;
  phase: WeekPhase;
  percentMode: 'exact' | 'range';
  targetPercentMin: number;
  targetPercentMax: number;
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
  targetRir: number | null;
  volumeMultiplier: number;
  intensityMultiplier: number;
}

export type PeriodizationWeekPatch = Partial<Omit<PeriodizationWeek, 'id'>>;

export interface ExercisePeriodizationOverride {
  exerciseId: string;
  enabled: boolean;
  percentOffset: number;
  setsOffset: number;
  weekOverrides: Record<number, PeriodizationWeekPatch>;
}

export interface PeriodizationCycle {
  id: string;
  name: string;
  weeks: PeriodizationWeek[];
  activeWeekIndex: number;
  cycleNumber: number;
  weekStartedAt: string; // YYYY-MM-DD
  autoAdvanceWeekly: boolean;
  exerciseOverrides: Record<string, ExercisePeriodizationOverride>;
  updatedAt: number;
}

export type GoalMetricMode = 'e1rm' | 'added_e1rm' | 'asymmetry' | 'bodyweight' | 'manual';

export interface Goal {
  id: string;
  title: string;
  exerciseId: string | null;
  /** null/undefined = base untagged 1RM; string = specific non-static ExerciseTag.id */
  tagId?: string | null;
  hand: HandScope;
  targetValue: number;
  startValue: number;
  metricMode: GoalMetricMode;
  manualCurrentValue?: number;
  unit: string;
  createdAt: number;
}

export interface AppSettings {
  id: 'singleton';
  globalRoundingStep: number;
  bodyweightKg: number;
  defaultRestSeconds: number;
  autoStartRestTimer: boolean;
  theme?: AppTheme;
  dismissedOnboarding?: boolean;
  activeCycleId: string;
  seededVersion: number;
}

/** Sentinel numeric value representing "RIR 5+" (light working set, excluded from 1RM calculations). */
export const RIR_FIVE_PLUS = 5;

export const RIR_OPTIONS: Array<number | null> = [
  null,
  0,
  0.5,
  1,
  1.5,
  2,
  3,
  4,
  RIR_FIVE_PLUS,
];

export function isRirExcludedFrom1RM(rir: number | null | undefined): boolean {
  return rir === null || rir === undefined || !Number.isFinite(rir) || rir >= RIR_FIVE_PLUS;
}

export function formatRir(rir: number | null | undefined): string {
  if (rir === null || rir === undefined || !Number.isFinite(rir)) return 'Нет';
  if (rir >= RIR_FIVE_PLUS) return '5+';
  return String(rir);
}

export const ROUNDING_STEPS = [0.5, 1, 1.25, 2.5, 5];
