// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/database';
import { buildStarterTemplateData, ensureDatabaseSeeded } from '../../db/seed';
import { getExercise1RMSnapshot } from '../../domain/e1rm';
import { calculateExercisePrescription } from '../../domain/periodization';
import type { AppDataState } from '../../hooks/useAppData';
import type { WorkoutSession } from '../../types/domain';
import { WorkoutDetailSheet } from './WorkoutDetailSheet';
import { WorkoutTab } from './WorkoutTab';

function makeAppData(overrides: Partial<AppDataState> = {}): AppDataState {
  const starter = buildStarterTemplateData();
  const exercisesById = new Map(starter.exercises.map((e) => [e.id, e]));
  const snapshotsByExerciseId = new Map(
    starter.exercises.map((e) => [
      e.id,
      getExercise1RMSnapshot(e, [], starter.settings.bodyweightKg),
    ]),
  );
  const prescriptionsByExerciseId = new Map(
    starter.exercises.map((e) => [
      e.id,
      calculateExercisePrescription(
        e,
        snapshotsByExerciseId.get(e.id)!,
        starter.cycle,
        starter.settings,
      ),
    ]),
  );

  return {
    ready: true,
    dbError: null,
    retryInit: vi.fn(),
    exercises: starter.exercises,
    exercisesById,
    programDays: starter.programDays,
    cycles: [starter.cycle],
    activeCycle: starter.cycle,
    workouts: [],
    completedWorkouts: [],
    activeWorkout: null,
    goals: starter.goals,
    settings: starter.settings,
    hasDemoRecords: false,
    snapshotsByExerciseId,
    prescriptionsByExerciseId,
    ...overrides,
  };
}

describe('WorkoutTab & WorkoutDetailSheet regression checks', () => {
  beforeEach(async () => {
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
      },
    );
  });

  it('requires confirmation before replacing user data via onboarding demo button', async () => {
    const user = userEvent.setup();
    await ensureDatabaseSeeded();
    await db.exercises.add({
      id: 'ex-user-custom',
      name: 'Моё личное упражнение',
      laterality: 'bilateral',
      category: 'База',
      includeBodyweight: false,
      customRoundingStep: null,
      manualStart1RM: 70,
      manualStart1RMRight: null,
      manualStart1RMLeft: null,
      tags: [],
      createdAt: Date.now(),
    });

    const data = makeAppData();
    render(<WorkoutTab data={data} onNotify={vi.fn()} />);

    // First click opens confirmation sheet — must NOT wipe DB yet
    await user.click(screen.getByRole('button', { name: 'Загрузить демо' }));
    expect(screen.getByText('Заменить данные на демо?')).toBeInTheDocument();
    expect(await db.exercises.get('ex-user-custom')).toBeDefined();

    // Cancelling preserves custom user exercise
    await user.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(await db.exercises.get('ex-user-custom')).toBeDefined();

    // Confirming loads demo data
    await user.click(screen.getByRole('button', { name: 'Загрузить демо' }));
    const confirmButtons = screen.getAllByRole('button', { name: 'Загрузить демо' });
    await user.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(async () => {
      expect(await db.workouts.count()).toBeGreaterThan(0);
    });
  });

  it('recalculates bodyweight exercise prescription using activeWorkout.bodyweightKg instead of settings.bodyweightKg', () => {
    const baseData = makeAppData();
    // Pullup manual 1RM = 118 kg, Week 1 = 75% => 88.5 kg total.
    // With settings BW=85 -> +3.75 kg. With activeWorkout BW=95 -> -6.25 kg (assisted)!
    const activeWorkout: WorkoutSession = {
      id: 'wk-active-bw',
      date: '2026-12-01',
      startedAt: Date.now(),
      finishedAt: null,
      programDayId: 'day-2',
      programDayName: 'День 2',
      exerciseIds: ['ex-pullup'],
      sets: [],
      cycleId: baseData.activeCycle!.id,
      cycleNumber: 1,
      weekIndex: 0,
      weekName: 'Нагрузка',
      weekPhase: 'load',
      bodyweightKg: 95,
      notes: '',
    };

    render(
      <WorkoutTab
        data={{ ...baseData, activeWorkout, workouts: [activeWorkout] }}
        onNotify={vi.fn()}
      />,
    );

    expect(screen.getByText('-6.25 кг')).toBeInTheDocument();
    expect(screen.getByText(/Облегчение 6\.25 кг/)).toBeInTheDocument();
  });

  it('keeps deleted exercise with logged sets visible in active workout with contiguous numbering', () => {
    const baseData = makeAppData();
    const activeWorkout: WorkoutSession = {
      id: 'wk-active-del',
      date: '2026-12-01',
      startedAt: Date.now(),
      finishedAt: null,
      programDayId: 'day-1',
      programDayName: 'День 1',
      exerciseIds: ['ex-deleted-id', 'ex-bench'],
      sets: [
        {
          id: 's-del-1',
          exerciseId: 'ex-deleted-id',
          exerciseNameSnapshot: 'Удалённая тяга',
          hand: 'both',
          weight: 60,
          reps: 8,
          rir: 2,
          isWarmup: false,
          tagId: null,
          tagNameSnapshot: null,
          isStatic: false,
          loggedAt: 1000,
        },
      ],
      cycleId: baseData.activeCycle!.id,
      cycleNumber: 1,
      weekIndex: 0,
      weekName: 'Нагрузка',
      weekPhase: 'load',
      bodyweightKg: 85,
      notes: '',
    };

    render(
      <WorkoutTab
        data={{ ...baseData, activeWorkout, workouts: [activeWorkout] }}
        onNotify={vi.fn()}
      />,
    );

    expect(screen.getByText('Удалённая тяга')).toBeInTheDocument();
    expect(screen.getByText('60 кг')).toBeInTheDocument();
    expect(screen.getByText('1.')).toBeInTheDocument();
    expect(screen.getByText('2.')).toBeInTheDocument();
  });

  it('WorkoutDetailSheet ignores orphan 0-set deleted IDs for numbering and keeps add-exercise selector available', () => {
    const baseData = makeAppData();
    const twoExercises = baseData.exercises.slice(0, 2);
    const twoMap = new Map(twoExercises.map((e) => [e.id, e]));

    const session: WorkoutSession = {
      id: 'wk-hist-del',
      date: '2026-11-20',
      startedAt: 1000,
      finishedAt: 2000,
      programDayId: 'day-1',
      programDayName: 'День 1',
      // Contains 1 orphan 0-set deleted ID + 1 existing exercise (total length 2 === allExercises.length!)
      exerciseIds: ['ex-deleted-zero', twoExercises[0].id],
      sets: [],
      cycleId: null,
      cycleNumber: null,
      weekIndex: null,
      weekName: null,
      weekPhase: null,
      bodyweightKg: 85,
      notes: '',
    };

    render(
      <WorkoutDetailSheet
        session={session}
        exercisesById={twoMap}
        allExercises={twoExercises}
        globalRoundingStep={2.5}
        onClose={vi.fn()}
        onPatchSession={vi.fn()}
        onDeleteSession={vi.fn()}
      />,
    );

    // Numbering starts cleanly at 1. (not 2.)
    expect(screen.getByText('1.')).toBeInTheDocument();
    expect(screen.queryByText('2.')).not.toBeInTheDocument();
    // Second catalog exercise must still be selectable to add!
    const addSelect = screen.getByLabelText('Добавить упражнение в запись');
    expect(addSelect).toBeInTheDocument();
    expect(screen.getByRole('option', { name: twoExercises[1].name })).toBeInTheDocument();
  });
});
