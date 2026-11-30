import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, requestPersistentStorage } from '../db/database';
import { ensureDatabaseSeeded } from '../db/seed';
import { getExercise1RMSnapshot, type Exercise1RMSnapshot } from '../domain/e1rm';
import {
  calculateExercisePrescription,
  computeAutoAdvancedCycle,
  type ExercisePrescription,
} from '../domain/periodization';
import { getTodayIsoDate } from '../domain/analytics';
import type {
  AppSettings,
  Exercise,
  Goal,
  PeriodizationCycle,
  ProgramDay,
  WorkoutSession,
} from '../types/domain';

export interface AppDataState {
  ready: boolean;
  dbError: string | null;
  retryInit: () => void;
  exercises: Exercise[];
  exercisesById: Map<string, Exercise>;
  programDays: ProgramDay[];
  cycles: PeriodizationCycle[];
  activeCycle: PeriodizationCycle | null;
  workouts: WorkoutSession[];
  completedWorkouts: WorkoutSession[];
  activeWorkout: WorkoutSession | null;
  goals: Goal[];
  settings: AppSettings | null;
  hasDemoRecords: boolean;
  snapshotsByExerciseId: Map<string, Exercise1RMSnapshot>;
  prescriptionsByExerciseId: Map<string, ExercisePrescription>;
}

export function useAppData(): AppDataState {
  const [seeded, setSeeded] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [initAttempt, setInitAttempt] = useState(0);
  const [todayIso, setTodayIso] = useState(() => getTodayIsoDate());

  const retryInit = useCallback(() => {
    setDbError(null);
    setSeeded(false);
    setInitAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let mounted = true;
    ensureDatabaseSeeded()
      .then(() => {
        if (!mounted) return;
        setDbError(null);
        setSeeded(true);
        requestPersistentStorage().catch(() => {});
      })
      .catch((err) => {
        console.error('Ошибка инициализации IndexedDB:', err);
        if (!mounted) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Локальная база данных (IndexedDB) недоступна.';
        setDbError(msg);
      });
    return () => {
      mounted = false;
    };
  }, [initAttempt]);

  const exercises = useLiveQuery(
    () => db.exercises.orderBy('createdAt').toArray(),
    [initAttempt],
  );
  const programDays = useLiveQuery(
    () => db.programDays.orderBy('order').toArray(),
    [initAttempt],
  );
  const cycles = useLiveQuery(() => db.cycles.toArray(), [initAttempt]);
  const workouts = useLiveQuery(
    () => db.workouts.orderBy('startedAt').reverse().toArray(),
    [initAttempt],
  );
  const goals = useLiveQuery(() => db.goals.orderBy('createdAt').toArray(), [initAttempt]);
  const settings = useLiveQuery(() => db.settings.get('singleton'), [initAttempt]);

  const activeCycle = useMemo(() => {
    if (!cycles || cycles.length === 0) return null;
    if (settings?.activeCycleId) {
      const found = cycles.find((c) => c.id === settings.activeCycleId);
      if (found) return found;
    }
    return cycles[0];
  }, [cycles, settings?.activeCycleId]);

  useEffect(() => {
    const theme = settings?.theme ?? 'dark';
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#F4F4F6' : '#121214');
    }
  }, [settings?.theme]);

  const activeCycleRef = useRef(activeCycle);
  activeCycleRef.current = activeCycle;

  const checkAutoAdvance = useCallback(() => {
    const today = getTodayIsoDate();
    setTodayIso((prev) => (prev === today ? prev : today));
    const current = activeCycleRef.current;
    if (!current || !current.autoAdvanceWeekly) return;
    const { cycle: advanced, changed } = computeAutoAdvancedCycle(current, today);
    if (changed) {
      db.cycles.put(advanced).catch(console.error);
    }
  }, []);

  useEffect(() => {
    checkAutoAdvance();
  }, [activeCycle, checkAutoAdvance]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkAutoAdvance();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', checkAutoAdvance);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', checkAutoAdvance);
    };
  }, [checkAutoAdvance]);

  const exercisesById = useMemo(() => {
    const map = new Map<string, Exercise>();
    for (const ex of exercises ?? []) {
      map.set(ex.id, ex);
    }
    return map;
  }, [exercises]);

  const activeWorkout = useMemo(() => {
    if (!workouts) return null;
    return workouts.find((w) => w.finishedAt === null) ?? null;
  }, [workouts]);

  const completedCacheRef = useRef<{ sig: string; list: WorkoutSession[] }>({
    sig: '',
    list: [],
  });

  const completedWorkouts = useMemo(() => {
    const finished = (workouts ?? []).filter((w) => w.finishedAt !== null);
    const sig = finished
      .map(
        (w) =>
          `${w.id}:${w.date}:${w.finishedAt}:${w.bodyweightKg}:${w.sets.length}:${w.sets
            .map(
              (s) =>
                `${s.id}_${s.weight}_${s.reps}_${s.rir}_${s.hand}_${s.tags.strap}${s.tags.static}${s.tags.warmup}`,
            )
            .join(',')}`,
      )
      .join('|');
    if (sig === completedCacheRef.current.sig) {
      return completedCacheRef.current.list;
    }
    completedCacheRef.current = { sig, list: finished };
    return finished;
  }, [workouts]);

  const hasDemoRecords = useMemo(
    () => (workouts ?? []).some((w) => w.isDemo),
    [workouts],
  );

  const snapshotsByExerciseId = useMemo(() => {
    const map = new Map<string, Exercise1RMSnapshot>();
    const bw = settings?.bodyweightKg ?? 85;
    for (const ex of exercises ?? []) {
      map.set(
        ex.id,
        getExercise1RMSnapshot(ex, completedWorkouts, bw, {
          referenceDateIso: todayIso,
        }),
      );
    }
    return map;
  }, [exercises, completedWorkouts, settings?.bodyweightKg, todayIso]);

  const prescriptionsByExerciseId = useMemo(() => {
    const map = new Map<string, ExercisePrescription>();
    if (!activeCycle || !settings) return map;
    for (const ex of exercises ?? []) {
      const snap = snapshotsByExerciseId.get(ex.id);
      if (!snap) continue;
      map.set(ex.id, calculateExercisePrescription(ex, snap, activeCycle, settings));
    }
    return map;
  }, [exercises, snapshotsByExerciseId, activeCycle, settings]);

  const ready =
    seeded &&
    !dbError &&
    exercises !== undefined &&
    programDays !== undefined &&
    cycles !== undefined &&
    workouts !== undefined &&
    goals !== undefined &&
    settings !== undefined;

  return {
    ready,
    dbError,
    retryInit,
    exercises: exercises ?? [],
    exercisesById,
    programDays: programDays ?? [],
    cycles: cycles ?? [],
    activeCycle,
    workouts: workouts ?? [],
    completedWorkouts,
    activeWorkout,
    goals: goals ?? [],
    settings: settings ?? null,
    hasDemoRecords,
    snapshotsByExerciseId,
    prescriptionsByExerciseId,
  };
}
