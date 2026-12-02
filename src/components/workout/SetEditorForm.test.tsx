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
  category: 'База',
  includeBodyweight: false,
  customRoundingStep: 5,
  manualStart1RM: 100,
  manualStart1RMRight: null,
  manualStart1RMLeft: null,
  tags: [],
  createdAt: 1,
};

const wristWithTags: Exercise = {
  id: 'ex-wrist',
  name: 'Сгибание кисти',
  laterality: 'unilateral',
  category: 'Армрестлинг',
  includeBodyweight: false,
  customRoundingStep: 1.25,
  manualStart1RM: null,
  manualStart1RMRight: 48,
  manualStart1RMLeft: 45,
  tags: [
    {
      id: 'tag-strap',
      name: 'Лямка',
      isStatic: false,
      manualStart1RM: null,
      manualStart1RMRight: 54,
      manualStart1RMLeft: 50,
    },
    {
      id: 'tag-static',
      name: 'Удержание',
      isStatic: true,
      manualStart1RM: null,
      manualStart1RMRight: null,
      manualStart1RMLeft: null,
    },
  ],
  createdAt: 2,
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
      isWarmup: false,
      tagId: null,
      tagNameSnapshot: null,
      isStatic: false,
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

  it('keeps RIR section visible with Warmup option and allows combining Warmup with a custom exercise tag', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <SetEditorForm
        exercise={wristWithTags}
        hand="right"
        roundingStep={1.25}
        bodyweightKg={85}
        onSubmit={onSubmit}
      />,
    );

    // No "Без тега" button should exist
    expect(screen.queryByRole('button', { name: /Без тега/i })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Вес'), '30');
    await user.type(screen.getByLabelText('Повторения'), '10');
    // Select Warmup in RIR section AND custom tag "Лямка" at the same time
    await user.click(screen.getByRole('button', { name: 'Разминка' }));
    await user.click(screen.getByRole('button', { name: 'Лямка' }));

    // RIR section stays visible so switching back to numeric RIR is 1 tap
    expect(screen.getByText(/RIR \(в запасе\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/1ПМ ≈/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).toHaveBeenCalledWith({
      weight: 30,
      reps: 10,
      rir: null,
      isWarmup: true,
      tagId: 'tag-strap',
      tagNameSnapshot: 'Лямка',
      isStatic: false,
    });

    // Switch back from Warmup to RIR 2 -> keeps "Лямка" active and computes 1RM preview
    await user.click(screen.getByRole('button', { name: '2' }));
    expect(screen.getByText(/1ПМ ≈/i)).toBeInTheDocument();

    // Tap "Лямка" again to deselect it (untagged)
    await user.click(screen.getByRole('button', { name: 'Лямка' }));
    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).toHaveBeenLastCalledWith({
      weight: 30,
      reps: 10,
      rir: 2,
      isWarmup: false,
      tagId: null,
      tagNameSnapshot: null,
      isStatic: false,
    });
  });

  it('switches reps label to Секунды and suppresses 1RM when a static custom tag is selected', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <SetEditorForm
        exercise={wristWithTags}
        hand="right"
        roundingStep={1.25}
        bodyweightKg={85}
        onSubmit={onSubmit}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Удержание/i }));
    expect(screen.getByLabelText('Секунды')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Вес'), '35');
    await user.type(screen.getByLabelText('Секунды'), '20');
    await user.click(screen.getByRole('button', { name: '1' }));

    expect(screen.queryByText(/1ПМ ≈/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).toHaveBeenCalledWith({
      weight: 35,
      reps: 20,
      rir: 1,
      isWarmup: false,
      tagId: 'tag-static',
      tagNameSnapshot: 'Удержание',
      isStatic: true,
    });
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
      isWarmup: false,
      tagId: null,
      tagNameSnapshot: null,
      isStatic: false,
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
      category: 'Армрестлинг',
      manualStart1RM: null,
      manualStart1RMRight: 40,
      manualStart1RMLeft: 38,
      tags: [],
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
        isWarmup: false,
        tagId: null,
        tagNameSnapshot: null,
        isStatic: false,
      },
      { applyToBothHands: true },
    );
  });

  it('preserves user edits when parent rerenders with a new inline initialValues object of equal values', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    const { rerender } = render(
      <SetEditorForm
        exercise={bench}
        hand="both"
        roundingStep={2.5}
        bodyweightKg={85}
        initialValues={{
          weight: 70,
          reps: 8,
          rir: 2,
          isWarmup: false,
          tagId: null,
          tagNameSnapshot: null,
          isStatic: false,
        }}
        onSubmit={onSubmit}
      />,
    );

    const weightInput = screen.getByLabelText('Вес') as HTMLInputElement;
    await user.clear(weightInput);
    await user.type(weightInput, '82.5');
    expect(weightInput.value).toBe('82.5');

    // Simulate parent rerender (e.g., Toast auto-dismiss) creating a fresh inline initialValues object
    rerender(
      <SetEditorForm
        exercise={bench}
        hand="both"
        roundingStep={2.5}
        bodyweightKg={85}
        initialValues={{
          weight: 70,
          reps: 8,
          rir: 2,
          isWarmup: false,
          tagId: null,
          tagNameSnapshot: null,
          isStatic: false,
        }}
        onSubmit={onSubmit}
      />,
    );

    expect(weightInput.value).toBe('82.5');
  });

  it('rejects malformed or empty weight on non-bodyweight exercises instead of silently logging 0 kg', async () => {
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

    const weightInput = screen.getByLabelText('Вес');
    const repsInput = screen.getByLabelText('Повторения');
    await user.type(repsInput, '8');

    // Empty weight on non-bodyweight exercise must fail validation
    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/корректный вес/i);

    // Malformed weight like "70..5" must fail validation (not log 0 kg)
    await user.type(weightInput, '70..5');
    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/корректный вес/i);

    // Valid comma-decimal weight passes
    await user.clear(weightInput);
    await user.type(weightInput, '72,5');
    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ weight: 72.5, reps: 8 }),
    );
  });

  it('allows empty added weight (+0 kg) on includeBodyweight exercises while rejecting malformed input', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const pullup: Exercise = {
      ...bench,
      id: 'ex-pullup',
      name: 'Подтягивания',
      includeBodyweight: true,
    };

    render(
      <SetEditorForm
        exercise={pullup}
        hand="both"
        roundingStep={1.25}
        bodyweightKg={85}
        onSubmit={onSubmit}
      />,
    );

    const weightInput = screen.getByLabelText('Вес');
    await user.type(screen.getByLabelText('Повторения'), '8');

    // Empty added weight -> bodyweight-only (+0 kg)
    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ weight: 0, reps: 8 }));

    onSubmit.mockClear();
    await user.type(weightInput, '10..5');
    await user.click(screen.getByRole('button', { name: /Записать подход/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/корректный вес/i);
  });
});
