import type {
  AppSettings,
  Exercise,
  Goal,
  PeriodizationCycle,
  ProgramDay,
  SparringSession,
  WorkoutSession,
} from '../types/domain';
import { createDefault3Plus1Cycle } from '../domain/periodization';
import { db } from './database';

export const CURRENT_SEED_VERSION = 3;

function offsetIsoDate(daysOffset: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isoToTimestamp(iso: string, hour = 18): number {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0, 0).getTime();
}

export function buildStarterTemplateData(): {
  exercises: Exercise[];
  programDays: ProgramDay[];
  cycle: PeriodizationCycle;
  goals: Goal[];
  settings: AppSettings;
} {
  const now = Date.now();
  const exercises: Exercise[] = [
    {
      id: 'ex-bench',
      name: 'Жим лёжа',
      laterality: 'bilateral',
      category: 'База',
      includeBodyweight: false,
      customRoundingStep: 2.5,
      manualStart1RM: 92.5,
      manualStart1RMRight: null,
      manualStart1RMLeft: null,
      tags: [],
      notes: 'Базовый жим с паузой на груди',
      createdAt: now - 6000,
    },
    {
      id: 'ex-pullup',
      name: 'Подтягивания с доп. весом',
      laterality: 'bilateral',
      category: 'База',
      includeBodyweight: true,
      customRoundingStep: 1.25,
      manualStart1RM: 118,
      manualStart1RMRight: null,
      manualStart1RMLeft: null,
      tags: [],
      notes: 'Строгая техника, подбородок выше перекладины',
      createdAt: now - 5000,
    },
    {
      id: 'ex-pronation',
      name: 'Пронация с ремнём',
      laterality: 'unilateral',
      category: 'Армрестлинг',
      includeBodyweight: false,
      customRoundingStep: 1.25,
      manualStart1RM: null,
      manualStart1RMRight: 44,
      manualStart1RMLeft: 40,
      tags: [],
      notes: 'Угол 90°, контроль большого пальца',
      createdAt: now - 4000,
    },
    {
      id: 'ex-wrist-curl',
      name: 'Сгибание кисти (верх)',
      laterality: 'unilateral',
      category: 'Армрестлинг',
      includeBodyweight: false,
      customRoundingStep: 1.25,
      manualStart1RM: null,
      manualStart1RMRight: 48,
      manualStart1RMLeft: 45,
      tags: [
        {
          id: 'tag-wrist-strap',
          name: 'Лямка',
          isStatic: false,
          manualStart1RM: null,
          manualStart1RMRight: 54,
          manualStart1RMLeft: 50,
        },
      ],
      notes: 'На блоке или со свободным весом через роллер',
      createdAt: now - 3000,
    },
    {
      id: 'ex-side-pressure',
      name: 'Боковое давление на блоке',
      laterality: 'unilateral',
      category: 'Армрестлинг',
      includeBodyweight: false,
      customRoundingStep: 1.25,
      manualStart1RM: null,
      manualStart1RMRight: 38,
      manualStart1RMLeft: 34,
      tags: [],
      notes: 'Локоть стабилен, корпус зафиксирован',
      createdAt: now - 2000,
    },
    {
      id: 'ex-hammer-curl',
      name: 'Подъём на бицепс молотом',
      laterality: 'unilateral',
      category: 'Армрестлинг',
      includeBodyweight: false,
      customRoundingStep: 1.25,
      manualStart1RM: null,
      manualStart1RMRight: 30,
      manualStart1RMLeft: 28,
      tags: [],
      notes: 'Брахиорадиалис + стабильный угол в локте',
      createdAt: now - 1000,
    },
  ];

  const programDays: ProgramDay[] = [
    {
      id: 'day-1',
      shortLabel: 'День 1',
      name: 'День 1 · Жим + Верх / Пронация',
      description: 'Базовый жим лёжа, пронация и сгибание кисти',
      exerciseIds: ['ex-bench', 'ex-pronation', 'ex-wrist-curl'],
      order: 0,
    },
    {
      id: 'day-2',
      shortLabel: 'День 2',
      name: 'День 2 · Подтягивания + Бок / Молот',
      description: 'Силовая тяга, боковое давление и предплечье',
      exerciseIds: ['ex-pullup', 'ex-side-pressure', 'ex-hammer-curl'],
      order: 1,
    },
    {
      id: 'day-3',
      shortLabel: 'День 3',
      name: 'День 3 · Спец. сила + База',
      description: 'Закрепление жима, кисти и пронации перед спаррингом',
      exerciseIds: ['ex-bench', 'ex-wrist-curl', 'ex-pronation', 'ex-hammer-curl'],
      order: 2,
    },
  ];

  const cycle = createDefault3Plus1Cycle(offsetIsoDate(0));

  const goals: Goal[] = [
    {
      id: 'goal-bench-100',
      title: 'Жим лёжа — 100 кг',
      exerciseId: 'ex-bench',
      tagId: null,
      hand: 'both',
      targetValue: 100,
      startValue: 80,
      metricMode: 'e1rm',
      unit: 'кг',
      createdAt: now - 3000,
    },
    {
      id: 'goal-pullup-40',
      title: 'Подтягивания +40 кг',
      exerciseId: 'ex-pullup',
      tagId: null,
      hand: 'both',
      targetValue: 40,
      startValue: 15,
      metricMode: 'added_e1rm',
      unit: 'кг',
      createdAt: now - 2000,
    },
    {
      id: 'goal-pronation-50',
      title: 'Пронация (Правая) — 50 кг',
      exerciseId: 'ex-pronation',
      tagId: null,
      hand: 'right',
      targetValue: 50,
      startValue: 35,
      metricMode: 'e1rm',
      unit: 'кг',
      createdAt: now - 1000,
    },
  ];

  const settings: AppSettings = {
    id: 'singleton',
    globalRoundingStep: 2.5,
    bodyweightKg: 85,
    defaultRestSeconds: 120,
    autoStartRestTimer: true,
    theme: 'dark',
    dismissedOnboarding: false,
    activeCycleId: cycle.id,
    seededVersion: CURRENT_SEED_VERSION,
  };

  return { exercises, programDays, cycle, goals, settings };
}

export function buildDemoHistory(cycleId: string): {
  workouts: WorkoutSession[];
  sparrings: SparringSession[];
  activeWeekIndex: number;
  cycleNumber: number;
} {
  const bw = 85;
  const baseSet = {
    isWarmup: false,
    tagId: null as string | null,
    tagNameSnapshot: null as string | null,
    isStatic: false,
  };
  const warmupSet = {
    isWarmup: true,
    tagId: null as string | null,
    tagNameSnapshot: null as string | null,
    isStatic: false,
  };
  const wristStrapSet = {
    isWarmup: false,
    tagId: 'tag-wrist-strap',
    tagNameSnapshot: 'Лямка',
    isStatic: false,
  };

  const makeW = (
    id: string,
    daysAgo: number,
    dayId: string,
    dayName: string,
    exerciseIds: string[],
    cycleNumber: number,
    weekIndex: number,
    weekName: string,
    weekPhase: WorkoutSession['weekPhase'],
    sets: WorkoutSession['sets'],
    notes = '',
    durationMin = 55,
  ): WorkoutSession => {
    const date = offsetIsoDate(-daysAgo);
    const start = isoToTimestamp(date, 18);
    return {
      id,
      date,
      startedAt: start,
      finishedAt: start + durationMin * 60 * 1000,
      programDayId: dayId,
      programDayName: dayName,
      exerciseIds,
      sets,
      cycleId,
      cycleNumber,
      weekIndex,
      weekName,
      weekPhase,
      bodyweightKg: bw,
      notes,
      isDemo: true,
    };
  };

  const workouts: WorkoutSession[] = [
    makeW(
      'demo-w1-d1',
      27,
      'day-1',
      'День 1 · Жим + Верх / Пронация',
      ['ex-bench', 'ex-pronation', 'ex-wrist-curl'],
      1,
      0,
      'Нагрузка',
      'load',
      [
        { id: 'ds-1', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 50, reps: 10, rir: null, ...warmupSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 1000 },
        { id: 'ds-2', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 70, reps: 8, rir: 2.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 2000 },
        { id: 'ds-3', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 70, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 3000 },
        { id: 'ds-4', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 70, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 4000 },
        { id: 'ds-5', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'right', weight: 32.5, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 5000 },
        { id: 'ds-6', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'right', weight: 32.5, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 6000 },
        { id: 'ds-7', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'left', weight: 30, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 7000 },
        { id: 'ds-8', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'left', weight: 30, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 8000 },
        { id: 'ds-9', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'right', weight: 35, reps: 9, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 9000 },
        { id: 'ds-10', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'left', weight: 32.5, reps: 9, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 10000 },
        { id: 'ds-10s', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'right', weight: 40, reps: 8, rir: 2, ...wristStrapSet, loggedAt: isoToTimestamp(offsetIsoDate(-27)) + 11000 },
      ],
      'Втягивающая неделя цикла',
      52,
    ),
    makeW(
      'demo-w1-d2',
      25,
      'day-2',
      'День 2 · Подтягивания + Бок / Молот',
      ['ex-pullup', 'ex-side-pressure', 'ex-hammer-curl'],
      1,
      0,
      'Нагрузка',
      'load',
      [
        { id: 'ds-11', exerciseId: 'ex-pullup', exerciseNameSnapshot: 'Подтягивания с доп. весом', hand: 'both', weight: 5, reps: 8, rir: 2, ...baseSet, bodyweightKg: bw, loggedAt: isoToTimestamp(offsetIsoDate(-25)) + 1000 },
        { id: 'ds-12', exerciseId: 'ex-pullup', exerciseNameSnapshot: 'Подтягивания с доп. весом', hand: 'both', weight: 5, reps: 8, rir: 2, ...baseSet, bodyweightKg: bw, loggedAt: isoToTimestamp(offsetIsoDate(-25)) + 2000 },
        { id: 'ds-13', exerciseId: 'ex-pullup', exerciseNameSnapshot: 'Подтягивания с доп. весом', hand: 'both', weight: 5, reps: 8, rir: 1.5, ...baseSet, bodyweightKg: bw, loggedAt: isoToTimestamp(offsetIsoDate(-25)) + 3000 },
        { id: 'ds-14', exerciseId: 'ex-side-pressure', exerciseNameSnapshot: 'Боковое давление на блоке', hand: 'right', weight: 27.5, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-25)) + 4000 },
        { id: 'ds-15', exerciseId: 'ex-side-pressure', exerciseNameSnapshot: 'Боковое давление на блоке', hand: 'left', weight: 25, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-25)) + 5000 },
        { id: 'ds-16', exerciseId: 'ex-hammer-curl', exerciseNameSnapshot: 'Подъём на бицепс молотом', hand: 'right', weight: 22.5, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-25)) + 6000 },
        { id: 'ds-17', exerciseId: 'ex-hammer-curl', exerciseNameSnapshot: 'Подъём на бицепс молотом', hand: 'left', weight: 20, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-25)) + 7000 },
      ],
      '',
      48,
    ),
    makeW(
      'demo-w2-d1',
      20,
      'day-1',
      'День 1 · Жим + Верх / Пронация',
      ['ex-bench', 'ex-pronation', 'ex-wrist-curl'],
      1,
      1,
      'Прогрессия',
      'load',
      [
        { id: 'ds-21', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 75, reps: 6, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 1000 },
        { id: 'ds-22', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 75, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 2000 },
        { id: 'ds-23', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 75, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 3000 },
        { id: 'ds-24', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 75, reps: 6, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 4000 },
        { id: 'ds-25', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'right', weight: 36.25, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 5000 },
        { id: 'ds-26', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'right', weight: 36.25, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 6000 },
        { id: 'ds-27', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'left', weight: 32.5, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 7000 },
        { id: 'ds-28', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'left', weight: 32.5, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 8000 },
        { id: 'ds-29', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'right', weight: 38.75, reps: 7, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 9000 },
        { id: 'ds-30', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'left', weight: 36.25, reps: 7, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-20)) + 10000 },
      ],
      '',
      58,
    ),
    makeW(
      'demo-w2-d2',
      18,
      'day-2',
      'День 2 · Подтягивания + Бок / Молот',
      ['ex-pullup', 'ex-side-pressure', 'ex-hammer-curl'],
      1,
      1,
      'Прогрессия',
      'load',
      [
        { id: 'ds-31', exerciseId: 'ex-pullup', exerciseNameSnapshot: 'Подтягивания с доп. весом', hand: 'both', weight: 12.5, reps: 6, rir: 1.5, ...baseSet, bodyweightKg: bw, loggedAt: isoToTimestamp(offsetIsoDate(-18)) + 1000 },
        { id: 'ds-32', exerciseId: 'ex-pullup', exerciseNameSnapshot: 'Подтягивания с доп. весом', hand: 'both', weight: 12.5, reps: 6, rir: 1.5, ...baseSet, bodyweightKg: bw, loggedAt: isoToTimestamp(offsetIsoDate(-18)) + 2000 },
        { id: 'ds-33', exerciseId: 'ex-pullup', exerciseNameSnapshot: 'Подтягивания с доп. весом', hand: 'both', weight: 12.5, reps: 6, rir: 1, ...baseSet, bodyweightKg: bw, loggedAt: isoToTimestamp(offsetIsoDate(-18)) + 3000 },
        { id: 'ds-34', exerciseId: 'ex-side-pressure', exerciseNameSnapshot: 'Боковое давление на блоке', hand: 'right', weight: 31.25, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-18)) + 4000 },
        { id: 'ds-35', exerciseId: 'ex-side-pressure', exerciseNameSnapshot: 'Боковое давление на блоке', hand: 'left', weight: 27.5, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-18)) + 5000 },
        { id: 'ds-36', exerciseId: 'ex-hammer-curl', exerciseNameSnapshot: 'Подъём на бицепс молотом', hand: 'right', weight: 25, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-18)) + 6000 },
        { id: 'ds-37', exerciseId: 'ex-hammer-curl', exerciseNameSnapshot: 'Подъём на бицепс молотом', hand: 'left', weight: 22.5, reps: 6, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-18)) + 7000 },
      ],
      '',
      50,
    ),
    makeW(
      'demo-w3-d1',
      13,
      'day-1',
      'День 1 · Жим + Верх / Пронация',
      ['ex-bench', 'ex-pronation', 'ex-wrist-curl'],
      1,
      2,
      'Пиковая неделя',
      'peak',
      [
        { id: 'ds-40', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 60, reps: 6, rir: null, ...warmupSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 500 },
        { id: 'ds-41', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 82.5, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 1000 },
        { id: 'ds-42', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 82.5, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 2000 },
        { id: 'ds-43', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 85, reps: 3, rir: 0.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 3000 },
        { id: 'ds-44', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 85, reps: 3, rir: 0.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 4000 },
        { id: 'ds-45', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 82.5, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 5000 },
        { id: 'ds-46', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'right', weight: 40, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 6000 },
        { id: 'ds-47', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'right', weight: 40, reps: 4, rir: 0.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 7000 },
        { id: 'ds-49', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'left', weight: 36.25, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 8000 },
        { id: 'ds-50', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'left', weight: 36.25, reps: 4, rir: 0.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 9000 },
        { id: 'ds-51', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'right', weight: 42.5, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 10000 },
        { id: 'ds-51s', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'right', weight: 47.5, reps: 4, rir: 1, ...wristStrapSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 10500 },
        { id: 'ds-52', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'left', weight: 40, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 11000 },
        { id: 'ds-52s', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'left', weight: 45, reps: 4, rir: 1, ...wristStrapSet, loggedAt: isoToTimestamp(offsetIsoDate(-13)) + 11500 },
      ],
      'Отличный пик, на кисть добавили рабочие подходы с лямкой',
      68,
    ),
    makeW(
      'demo-w3-d2',
      11,
      'day-2',
      'День 2 · Подтягивания + Бок / Молот',
      ['ex-pullup', 'ex-side-pressure', 'ex-hammer-curl'],
      1,
      2,
      'Пиковая неделя',
      'peak',
      [
        { id: 'ds-53', exerciseId: 'ex-pullup', exerciseNameSnapshot: 'Подтягивания с доп. весом', hand: 'both', weight: 20, reps: 4, rir: 1, ...baseSet, bodyweightKg: bw, loggedAt: isoToTimestamp(offsetIsoDate(-11)) + 1000 },
        { id: 'ds-54', exerciseId: 'ex-pullup', exerciseNameSnapshot: 'Подтягивания с доп. весом', hand: 'both', weight: 20, reps: 4, rir: 0.5, ...baseSet, bodyweightKg: bw, loggedAt: isoToTimestamp(offsetIsoDate(-11)) + 2000 },
        { id: 'ds-55', exerciseId: 'ex-pullup', exerciseNameSnapshot: 'Подтягивания с доп. весом', hand: 'both', weight: 20, reps: 4, rir: 0.5, ...baseSet, bodyweightKg: bw, loggedAt: isoToTimestamp(offsetIsoDate(-11)) + 3000 },
        { id: 'ds-56', exerciseId: 'ex-side-pressure', exerciseNameSnapshot: 'Боковое давление на блоке', hand: 'right', weight: 33.75, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-11)) + 4000 },
        { id: 'ds-57', exerciseId: 'ex-side-pressure', exerciseNameSnapshot: 'Боковое давление на блоке', hand: 'left', weight: 30, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-11)) + 5000 },
        { id: 'ds-58', exerciseId: 'ex-hammer-curl', exerciseNameSnapshot: 'Подъём на бицепс молотом', hand: 'right', weight: 27.5, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-11)) + 6000 },
        { id: 'ds-59', exerciseId: 'ex-hammer-curl', exerciseNameSnapshot: 'Подъём на бицепс молотом', hand: 'left', weight: 25, reps: 4, rir: 1, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-11)) + 7000 },
      ],
      '',
      60,
    ),
    makeW(
      'demo-w4-d1',
      6,
      'day-1',
      'День 1 · Жим + Верх / Пронация',
      ['ex-bench', 'ex-pronation', 'ex-wrist-curl'],
      1,
      3,
      'Разгрузка (Deload)',
      'deload',
      [
        { id: 'ds-61', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 60, reps: 7, rir: null, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-6)) + 1000 },
        { id: 'ds-62', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 60, reps: 7, rir: null, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-6)) + 2000 },
        { id: 'ds-63', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'right', weight: 27.5, reps: 8, rir: null, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-6)) + 3000 },
        { id: 'ds-64', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'left', weight: 25, reps: 8, rir: null, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-6)) + 4000 },
        { id: 'ds-65', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'right', weight: 30, reps: 8, rir: null, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-6)) + 5000 },
        { id: 'ds-66', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'left', weight: 27.5, reps: 8, rir: null, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-6)) + 6000 },
      ],
      'Лёгкая восстановительная работа без закисления',
      35,
    ),
    makeW(
      'demo-c2-w1-d1',
      2,
      'day-1',
      'День 1 · Жим + Верх / Пронация',
      ['ex-bench', 'ex-pronation', 'ex-wrist-curl'],
      2,
      0,
      'Нагрузка',
      'load',
      [
        { id: 'ds-71', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 72.5, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 1000 },
        { id: 'ds-72', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 72.5, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 2000 },
        { id: 'ds-73', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 72.5, reps: 8, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 3000 },
        { id: 'ds-74', exerciseId: 'ex-bench', exerciseNameSnapshot: 'Жим лёжа', hand: 'both', weight: 72.5, reps: 8, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 4000 },
        { id: 'ds-75', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'right', weight: 35, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 5000 },
        { id: 'ds-76', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'right', weight: 35, reps: 8, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 6000 },
        { id: 'ds-77', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'left', weight: 31.25, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 7000 },
        { id: 'ds-78', exerciseId: 'ex-pronation', exerciseNameSnapshot: 'Пронация с ремнём', hand: 'left', weight: 31.25, reps: 8, rir: 1.5, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 8000 },
        { id: 'ds-79', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'right', weight: 37.5, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 9000 },
        { id: 'ds-79s', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'right', weight: 42.5, reps: 8, rir: 2, ...wristStrapSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 9500 },
        { id: 'ds-80', exerciseId: 'ex-wrist-curl', exerciseNameSnapshot: 'Сгибание кисти (верх)', hand: 'left', weight: 35, reps: 8, rir: 2, ...baseSet, loggedAt: isoToTimestamp(offsetIsoDate(-2)) + 10000 },
      ],
      'Старт 2-го цикла, веса пошли заметно увереннее',
      54,
    ),
  ];

  return {
    workouts,
    sparrings: [] as SparringSession[],
    activeWeekIndex: 0,
    cycleNumber: 2,
  };
}

/**
 * Seeds clean starter template on first launch WITHOUT fake workouts so user's real history
 * never gets silently polluted. User can optionally load demo history in 1 tap from the welcome banner or Settings.
 */
export async function ensureDatabaseSeeded(): Promise<void> {
  const existingSettings = await db.settings.get('singleton');
  if (existingSettings) return;
  await resetToCleanTemplate();
}

/**
 * Replaces the entire DB with the full demo dataset (template + realistic 4-week history).
 */
export async function resetToDemoData(): Promise<void> {
  const { exercises, programDays, cycle, goals, settings } = buildStarterTemplateData();
  const demo = buildDemoHistory(cycle.id);
  const demoCycle: PeriodizationCycle = {
    ...cycle,
    activeWeekIndex: demo.activeWeekIndex,
    cycleNumber: demo.cycleNumber,
    weekStartedAt: offsetIsoDate(-2),
  };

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

      await db.exercises.bulkAdd(exercises);
      await db.programDays.bulkAdd(programDays);
      await db.cycles.add(demoCycle);
      await db.workouts.bulkAdd(demo.workouts);
      await db.sparrings.bulkAdd(demo.sparrings);
      await db.goals.bulkAdd(goals);
      await db.settings.add({ ...settings, dismissedOnboarding: true });
    },
  );
}

/**
 * Removes ONLY demo-flagged workouts and sparrings without touching real user sessions.
 */
export async function clearDemoRecordsOnly(): Promise<number> {
  let removed = 0;
  await db.transaction('rw', [db.workouts, db.sparrings], async () => {
    const workouts = await db.workouts.toArray();
    const demoWorkoutIds = workouts.filter((w) => w.isDemo).map((w) => w.id);
    if (demoWorkoutIds.length > 0) {
      await db.workouts.bulkDelete(demoWorkoutIds);
      removed += demoWorkoutIds.length;
    }
    const sparrings = await db.sparrings.toArray();
    const demoSparIds = sparrings.filter((s) => s.isDemo).map((s) => s.id);
    if (demoSparIds.length > 0) {
      await db.sparrings.bulkDelete(demoSparIds);
      removed += demoSparIds.length;
    }
  });
  return removed;
}

/**
 * Clears ONLY workout & sparring history while preserving all user-created exercises,
 * program days, periodization cycles, goals, and settings.
 */
export async function clearWorkoutHistoryOnly(): Promise<number> {
  let removed = 0;
  await db.transaction('rw', [db.workouts, db.sparrings], async () => {
    const [workoutsCount, sparringsCount] = await Promise.all([
      db.workouts.count(),
      db.sparrings.count(),
    ]);
    removed = workoutsCount + sparringsCount;
    await Promise.all([db.workouts.clear(), db.sparrings.clear()]);
  });
  return removed;
}

/**
 * Replaces the entire DB with the clean starter template (used on first launch).
 */
export async function resetToCleanTemplate(): Promise<void> {
  const { exercises, programDays, cycle, goals, settings } = buildStarterTemplateData();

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

      await db.exercises.bulkAdd(exercises);
      await db.programDays.bulkAdd(programDays);
      await db.cycles.add(cycle);
      await db.goals.bulkAdd(goals);
      await db.settings.add(settings);
    },
  );
}
