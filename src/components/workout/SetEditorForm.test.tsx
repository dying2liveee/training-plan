// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Exercise } from '../../types/domain';
import { SetEditorForm } from './SetEditorForm';

const bench: Exercise = {
  id: 'ex-bench',
  name: 'Жим лёжа',
  laterality: 'bilateral',
  category: 'Жим',
  includeBodyweight: false,
  customRoundingStep: 5,
  manualStart1RM: 100,
  manualStart1RMRight: null,
  manualStart1RMLeft: null,
  createdAt: 1,
};

describe('SetEditorForm UI behavior', () => {
  it('steps weight using exercise roundingStep=5 and submits valid set', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <SetEditorForm
        exercise={bench}
        hand="both"
        roundingStep={5}
        bodyweightKg={85}
        onSubmit={onSubmit}
      />,
    );

    const plusBtn = screen.getByRole('button', { name: /Увеличить вес на 5 кг/i });
    await user.click(plusBtn);
    await user.click(plusBtn); // 0 -> 5 -> 10

    const repsInput = screen.getByLabelText('Повторения');
    await user.type(repsInput, '6');
    await user.click(screen.getByRole('button', { name: '2' })); // RIR 2
    await user.click(screen.getByRole('button', { name: /Записать подход/i }));

    expect(onSubmit).toHaveBeenCalledWith({
      weight: 10,
      reps: 6,
      rir: 2,
      tags: { strap: false, static: false, warmup: false },
    });
  });

  it('shows precision warning for high-rep sets (>10 reps)', async () => {
    const user = userEvent.setup();
    render(
      <SetEditorForm
        exercise={bench}
        hand="both"
        roundingStep={2.5}
        bodyweightKg={85}
        onSubmit={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText('Вес'), '50');
    await user.type(screen.getByLabelText('Повторения'), '14');
    await user.click(screen.getByRole('button', { name: '1' }));

    expect(screen.getByText(/приближённая/i)).toBeInTheDocument();
  });

  it('hides RIR selector and clears RIR to null when Warmup tag is enabled', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <SetEditorForm
        exercise={bench}
        hand="both"
        roundingStep={2.5}
        bodyweightKg={85}
        onSubmit={onSubmit}
      />,
    );

    await user.type(screen.getByLabelText('Вес'), '60');
    await user.type(screen.getByLabelText('Повторения'), '10');
    await user.click(screen.getByRole('button', { name: '2' }));
    expect(screen.getByText(/RIR \(в запасе\)/i)).toBeInTheDocument();

    // Enable Warmup -> RIR selector disappears
    await user.click(screen.getByRole('button', { name: 'Разминка' }));
    expect(screen.queryByText(/RIR \(в запасе\)/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).toHaveBeenCalledWith({
      weight: 60,
      reps: 10,
      rir: null,
      tags: { strap: false, static: false, warmup: true },
    });

    // Disabling Warmup brings RIR selector back (with cleared RIR)
    await user.click(screen.getByRole('button', { name: 'Разминка' }));
    expect(screen.getByText(/RIR \(в запасе\)/i)).toBeInTheDocument();
  });

  it('supports RIR 5+ without 1RM preview and submits rir=5', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <SetEditorForm
        exercise={bench}
        hand="both"
        roundingStep={2.5}
        bodyweightKg={85}
        onSubmit={onSubmit}
      />,
    );

    await user.type(screen.getByLabelText('Вес'), '60');
    await user.type(screen.getByLabelText('Повторения'), '8');
    await user.click(screen.getByRole('button', { name: '5+' }));

    expect(screen.getByText(/без расчёта 1ПМ/i)).toBeInTheDocument();
    expect(screen.queryByText(/1ПМ ≈/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).toHaveBeenCalledWith({
      weight: 60,
      reps: 8,
      rir: 5,
      tags: { strap: false, static: false, warmup: false },
    });
  });

  it('prefills defaultValues and submits applyToBothHands when dual-hand checkbox is checked', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const uniExercise: Exercise = {
      ...bench,
      id: 'ex-pronation',
      name: 'Пронация с ремнём',
      laterality: 'unilateral',
      manualStart1RM: null,
      manualStart1RMRight: 40,
      manualStart1RMLeft: 38,
    };

    render(
      <SetEditorForm
        exercise={uniExercise}
        hand="right"
        roundingStep={1.25}
        bodyweightKg={85}
        defaultValues={{ weight: 32.5, reps: 8 }}
        allowDuplicateToOtherHand
        onSubmit={onSubmit}
      />,
    );

    expect((screen.getByLabelText('Вес') as HTMLInputElement).value).toBe('32.5');
    expect((screen.getByLabelText('Повторения') as HTMLInputElement).value).toBe('8');

    const checkbox = screen.getByRole('checkbox');
    await user.click(checkbox);
    await user.click(screen.getByRole('button', { name: /Записать на обе руки/i }));

    expect(onSubmit).toHaveBeenCalledWith(
      {
        weight: 32.5,
        reps: 8,
        rir: null,
        tags: { strap: false, static: false, warmup: false },
      },
      { applyToBothHands: true },
    );
  });
});
