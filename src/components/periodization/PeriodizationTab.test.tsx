// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/database';
import { buildStarterTemplateData } from '../../db/seed';
import { getTodayIsoDate } from '../../domain/analytics';
import { getExercise1RMSnapshot } from '../../domain/e1rm';
import { calculateExercisePrescription } from '../../domain/periodization';
import type { AppDataState } from '../../hooks/useAppData';
import { PeriodizationTab } from './PeriodizationTab';

function buildAppData(
  overrides: Partial<AppDataState> = {},
): AppDataState {
  const starter = buildStarterTemplateData();
  const cycle = {
    ...starter.cycle,
    weekStartedAt: '2026-10-01', // > 30 days ago
    autoAdvanceWeekly: false,
    activeWeekIndex: 0,
    cycleNumber: 1,
  };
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
        cycle,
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
    cycles: [cycle],
    activeCycle: cycle,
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

describe('PeriodizationTab state sync and autoAdvanceWeekly', () => {
  beforeEach(async () => {
    await db.cycles.clear();
  });

  it('resets weekStartedAt to today and cancels pending debounced write when enabling autoAdvanceWeekly', async () => {
    const user = userEvent.setup();
    const data = buildAppData();
    await db.cycles.put(data.activeCycle!);

    render(<PeriodizationTab data={data} onNotify={vi.fn()} />);

    // Edit cycle name (starts 220ms debounced write with autoAdvanceWeekly=false)
    const nameInput = screen.getByLabelText('Название режима периодизации');
    await user.type(nameInput, ' X');

    // Immediately toggle autoAdvanceWeekly ON before debounce fires
    const autoCheckbox = screen.getByRole('checkbox');
    await user.click(autoCheckbox);

    // Wait past the 220ms debounce window to ensure no stale debounced write reverts the checkbox
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });

    await waitFor(async () => {
      const saved = await db.cycles.get(data.activeCycle!.id);
      expect(saved?.autoAdvanceWeekly).toBe(true);
      expect(saved?.weekStartedAt).toBe(getTodayIsoDate());
      expect(saved?.activeWeekIndex).toBe(0);
      expect(saved?.name).toContain(' X');
    });
  });
});
