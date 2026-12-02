// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Exercise, WorkoutSession } from '../../types/domain';
import { ExerciseHistoryView } from './ExerciseHistoryView';

const wrist: Exercise = {
  id: 'ex-wrist',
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
      id: 'tag-strap',
      name: 'Лямка',
      isStatic: false,
      manualStart1RM: null,
      manualStart1RMRight: 54,
      manualStart1RMLeft: 50,
    },
    {
      id: 'tag-hold',
      name: 'Удержание',
      isStatic: true,
      manualStart1RM: null,
      manualStart1RMRight: null,
      manualStart1RMLeft: null,
    },
  ],
  createdAt: 1,
};

const sampleSessions: WorkoutSession[] = [
  {
    id: 'wk-1',
    date: '2026-11-18',
    startedAt: Date.parse('2026-11-18T18:00:00Z'),
    finishedAt: Date.parse('2026-11-18T19:00:00Z'),
    programDayId: 'day-1',
    programDayName: 'День 1 · Жим + Верх',
    exerciseIds: ['ex-wrist'],
    cycleId: 'c1',
    cycleNumber: 1,
    weekIndex: 1,
    weekName: 'Прогрессия',
    weekPhase: 'load',
    bodyweightKg: 85,
    notes: '',
    sets: [
      {
        id: 's-w',
        exerciseId: 'ex-wrist',
        hand: 'right',
        weight: 20,
        reps: 12,
        rir: null,
        isWarmup: true,
        tagId: null,
        tagNameSnapshot: null,
        isStatic: false,
        loggedAt: 1000,
      },
      {
        id: 's-r-base',
        exerciseId: 'ex-wrist',
        hand: 'right',
        weight: 38.75,
        reps: 7,
        rir: 1.5,
        isWarmup: false,
        tagId: null,
        tagNameSnapshot: null,
        isStatic: false,
        loggedAt: 1001,
      },
      {
        id: 's-l-strap',
        exerciseId: 'ex-wrist',
        hand: 'left',
        weight: 45,
        reps: 6,
        rir: 1,
        isWarmup: false,
        tagId: 'tag-strap',
        tagNameSnapshot: 'Лямка',
        isStatic: false,
        loggedAt: 1002,
      },
      {
        id: 's-r-hold',
        exerciseId: 'ex-wrist',
        hand: 'right',
        weight: 42.5,
        reps: 25,
        rir: null,
        isWarmup: false,
        tagId: 'tag-hold',
        tagNameSnapshot: 'Удержание',
        isStatic: true,
        loggedAt: 1003,
      },
    ],
  },
];

describe('ExerciseHistoryView UI', () => {
  it('renders sets, filters by hand / tag / warmup, and triggers onOpenSession', async () => {
    const user = userEvent.setup();
    const onOpenSession = vi.fn();

    render(
      <ExerciseHistoryView
        exercise={wrist}
        sessions={sampleSessions}
        fallbackBodyweightKg={85}
        onOpenSession={onOpenSession}
      />,
    );

    // All 4 sets visible initially (45 кг appears in both KPI max-weight tile and set row)
    expect(screen.getByText('20 кг')).toBeInTheDocument();
    expect(screen.getByText('38.75 кг')).toBeInTheDocument();
    expect(screen.getAllByText('45 кг').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('25с').length).toBeGreaterThanOrEqual(1);

    // Hide warmups
    await user.click(screen.getByRole('button', { name: 'С разминкой' }));
    expect(screen.queryByText('20 кг')).not.toBeInTheDocument();
    expect(screen.getByText('38.75 кг')).toBeInTheDocument();

    // Filter to Left hand -> only s-l-strap remains
    await user.click(screen.getByRole('button', { name: 'Левая' }));
    expect(screen.getAllByText('45 кг').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('38.75 кг')).not.toBeInTheDocument();

    // Switch back to Both hands and filter to Static tag -> shows static KPI
    await user.click(screen.getByRole('button', { name: 'Обе руки' }));
    await user.click(screen.getByRole('button', { name: /Удержание/i }));
    expect(screen.getByText('Макс. статика')).toBeInTheDocument();
    expect(screen.getAllByText('42.5 кг').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('45 кг')).not.toBeInTheDocument();

    // Clicking session header calls onOpenSession with sessionId
    await user.click(screen.getByRole('button', { name: /18 ноя 2026/i }));
    expect(onOpenSession).toHaveBeenCalledWith('wk-1');
  });

  it('offers one-tap filter reset when current filters yield no matching sets', async () => {
    const user = userEvent.setup();
    render(
      <ExerciseHistoryView
        exercise={wrist}
        sessions={sampleSessions}
        fallbackBodyweightKg={85}
        initialHand="left"
        initialTag="tag-hold"
      />,
    );

    expect(
      screen.getByText(/Нет подходов по выбранным фильтрам/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    expect(screen.getByText('38.75 кг')).toBeInTheDocument();
  });
});
