// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { getExercise1RMSnapshot } from '../../domain/e1rm';
import { createDefault3Plus1Cycle } from '../../domain/periodization';
import type { AppSettings, Exercise } from '../../types/domain';
import { ExerciseOverrideSheet } from './ExerciseOverrideSheet';

const bench: Exercise = {
  id: 'ex-bench',
  name: 'Жим лёжа',
  laterality: 'bilateral',
  category: 'База',
  includeBodyweight: false,
  customRoundingStep: 2.5,
  manualStart1RM: 100,
  manualStart1RMRight: null,
  manualStart1RMLeft: null,
  tags: [],
  createdAt: 1,
};

const settings: AppSettings = {
  id: 'singleton',
  globalRoundingStep: 2.5,
  bodyweightKg: 85,
  defaultRestSeconds: 120,
  autoStartRestTimer: true,
  theme: 'dark',
  activeCycleId: 'cycle-default-3plus1',
  seededVersion: 3,
};

describe('ExerciseOverrideSheet reps max editing', () => {
  it('typing a 2-digit max reps value (10 -> 12) preserves baseWeek targetRepsMin instead of corrupting it to 1', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const cycle = createDefault3Plus1Cycle('2026-11-01');
    // Week 1 default is 8-10 reps
    const snapshot = getExercise1RMSnapshot(bench, [], 85, {
      referenceDateIso: '2026-11-22',
    });

    render(
      <ExerciseOverrideSheet
        open
        exercise={bench}
        snapshot={snapshot}
        cycle={cycle}
        settings={settings}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    await user.click(screen.getByRole('checkbox'));

    const maxRepsInput = screen.getByLabelText(
      'Максимум повторений для недели 1',
    ) as HTMLInputElement;
    expect(maxRepsInput.value).toBe('10');

    // Clear "10" and type "12" — intermediate keystroke "1" must NOT permanently lower min reps to 1
    await user.clear(maxRepsInput);
    await user.type(maxRepsInput, '12');

    // Preview should show 4×8–12 повт., NOT 4×1–12 повт.
    expect(screen.getByText(/4×8–12 повт\./)).toBeInTheDocument();

    // Lowering below base min (8) -> 5 clamps min to 5 (5–5)
    await user.clear(maxRepsInput);
    await user.type(maxRepsInput, '5');
    expect(screen.getByText(/4×5 повт\./)).toBeInTheDocument();

    // Raising back to 12 restores base min 8 (8–12)
    await user.clear(maxRepsInput);
    await user.type(maxRepsInput, '12');
    expect(screen.getByText(/4×8–12 повт\./)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(onSave).toHaveBeenCalledWith(
      'ex-bench',
      expect.objectContaining({
        enabled: true,
        weekOverrides: {
          0: { targetRepsMax: 12 },
        },
      }),
    );
  });
});
