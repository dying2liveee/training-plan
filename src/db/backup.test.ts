import { describe, expect, it } from 'vitest';
import { sanitizeAndEscapeCsvCell, validateBackupJson } from './backup';
import { buildStarterTemplateData } from './seed';

function buildValidBackupObj() {
  const starter = buildStarterTemplateData();
  return {
    schemaVersion: 1,
    app: 'training-plan-2.0',
    exportedAt: '2026-11-22T20:00:00.000Z',
    data: {
      exercises: starter.exercises,
      programDays: starter.programDays,
      cycles: [starter.cycle],
      workouts: [],
      sparrings: [],
      goals: starter.goals,
      settings: starter.settings,
    },
  };
}

describe('backup JSON deep validation', () => {
  it('accepts a valid schemaVersion 1 backup payload and computes summary counts', () => {
    const payload = buildValidBackupObj();
    const result = validateBackupJson(JSON.stringify(payload));
    expect(result.valid).toBe(true);
    expect(result.summary?.exercises).toBe(payload.data.exercises.length);
    expect(result.summary?.cycles).toBe(1);
  });

  it('rejects malformed JSON, duplicate IDs, and broken activeCycleId reference', () => {
    expect(validateBackupJson('{broken').valid).toBe(false);
    expect(validateBackupJson('{}').valid).toBe(false);

    // Duplicate exercise ID
    const dupPayload = buildValidBackupObj();
    dupPayload.data.exercises.push({ ...dupPayload.data.exercises[0] });
    const dupRes = validateBackupJson(JSON.stringify(dupPayload));
    expect(dupRes.valid).toBe(false);
    expect(dupRes.error).toContain('дубликат');

    // Invalid activeCycleId not matching any cycle
    const badCycleRef = buildValidBackupObj();
    badCycleRef.data.settings.activeCycleId = 'non-existent-cycle';
    const refRes = validateBackupJson(JSON.stringify(badCycleRef));
    expect(refRes.valid).toBe(false);
    expect(refRes.error).toContain('activeCycleId');

    // Cycle with <2 weeks
    const shortCycle = buildValidBackupObj();
    shortCycle.data.cycles[0].weeks = shortCycle.data.cycles[0].weeks.slice(0, 1);
    expect(validateBackupJson(JSON.stringify(shortCycle)).valid).toBe(false);
  });
});

describe('CSV formula injection sanitization', () => {
  it('prefixes leading =, +, -, @ with single quote on text fields', () => {
    expect(sanitizeAndEscapeCsvCell('=SUM(A1:A5)', true, ';')).toBe("'=SUM(A1:A5)");
    expect(sanitizeAndEscapeCsvCell('+cmd', true, ';')).toBe("'+cmd");
    expect(sanitizeAndEscapeCsvCell('-1+1', true, ';')).toBe("'-1+1");
    expect(sanitizeAndEscapeCsvCell('@evil', true, ';')).toBe("'@evil");
  });

  it('does not quote negative numbers on numeric fields', () => {
    expect(sanitizeAndEscapeCsvCell(-15, false, ';')).toBe('-15');
  });
});
