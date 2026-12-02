import type {
  ChartPeriod,
  ExerciseHistoryHandFilter,
  ExerciseHistoryTagFilter,
} from '../../domain/analytics';
import type { Exercise, WorkoutSession } from '../../types/domain';
import { BottomSheet } from '../common/BottomSheet';
import { ExerciseHistoryView } from './ExerciseHistoryView';

interface ExerciseHistorySheetProps {
  open: boolean;
  exercise: Exercise | null;
  sessions: WorkoutSession[];
  fallbackBodyweightKg: number;
  initialHand?: ExerciseHistoryHandFilter;
  initialTag?: ExerciseHistoryTagFilter;
  initialPeriod?: ChartPeriod;
  excludeSessionId?: string;
  onClose: () => void;
  onOpenSession?: (sessionId: string) => void;
}

export function ExerciseHistorySheet({
  open,
  exercise,
  sessions,
  fallbackBodyweightKg,
  initialHand = 'all',
  initialTag = 'all',
  initialPeriod = 'all',
  excludeSessionId,
  onClose,
  onOpenSession,
}: ExerciseHistorySheetProps) {
  if (!exercise) return null;

  const subtitleParts = [exercise.name];
  if (exercise.laterality === 'unilateral') subtitleParts.push('П + Л');
  if (exercise.includeBodyweight) subtitleParts.push('+ вес тела');

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      size="lg"
      title="История подходов"
      subtitle={subtitleParts.join(' · ')}
    >
      <ExerciseHistoryView
        key={`${exercise.id}-${initialHand}-${initialTag}-${initialPeriod}`}
        exercise={exercise}
        sessions={sessions}
        fallbackBodyweightKg={fallbackBodyweightKg}
        initialHand={initialHand}
        initialTag={initialTag}
        initialPeriod={initialPeriod}
        excludeSessionId={excludeSessionId}
        onOpenSession={
          onOpenSession
            ? (sessionId) => {
                onClose();
                onOpenSession(sessionId);
              }
            : undefined
        }
      />
    </BottomSheet>
  );
}
