import { describe, expect, it } from 'vitest';
import { calculateSetE1RM } from '../domain/e1rm';
import { sanitizeAndEscapeCsvCell, validateBackupJson } from './backup';
import { getLegacyStaticTagId, getLegacyStrapTagId } from './database';
import { buildDemoHistory, buildStarterTemplateData } from './seed';

function buildValidBackupObj() {
  const starter = buildStarterTemplateData();
  const demo = buildDemoHistory(starter.cycle.id);
  return {
    schemaVersion: 2,
    app: 'training-plan-2.0',
    exportedAt: '2026-11-22T20:00:00.000Z',
    data: {
      exercises: starter.exercises,
      programDays: starter.programDays,
      cycles: [starter.cycle],
      workouts: demo.workouts,
      sparrings: [],
      goals: starter.goals,
      settings: starter.settings,
    },
  };
}

describe('backup JSON deep validation', () => {
  it('accepts a valid schemaVersion 2 backup payload and computes summary counts', () => {
    const payload = buildValidBackupObj();
    const result = validateBackupJson(JSON.stringify(payload));
    expect(result.valid).toBe(true);
    expect(result.payload?.schemaVersion).toBe(2);
    expect(result.summary?.exercises).toBe(payload.data.exercises.length);
    expect(result.summary?.cycles).toBe(1);
  });

  it('migrates legacy schemaVersion 1 backups preserving warmup, static holds (isStatic=true), and strap sets in isolated custom tags', () => {
    const starter = buildStarterTemplateData();
    const legacy = {
      schemaVersion: 1,
      app: 'training-plan-2.0',
      exportedAt: '2026-10-01T10:00:00.000Z',
      data: {
        exercises: [
          {
            id: 'ex-old-bench',
            name: 'Жим лёжа',
            laterality: 'bilateral',
            category: 'Жим',
            includeBodyweight: false,
            customRoundingStep: 2.5,
            manualStart1RM: 100,
            manualStart1RMRight: null,
            manualStart1RMLeft: null,
            createdAt: 1,
          },
          {
            id: 'ex-old-arm',
            name: 'Пронация',
            laterality: 'unilateral',
            category: 'Армрестлинг',
            includeBodyweight: false,
            customRoundingStep: 1.25,
            manualStart1RM: null,
            manualStart1RMRight: 44,
            manualStart1RMLeft: 40,
            createdAt: 2,
          },
        ],
        programDays: [
          {
            id: 'd1',
            name: 'День 1',
            shortLabel: 'День 1',
            exerciseIds: ['ex-old-bench', 'ex-old-arm'],
            order: 0,
          },
        ],
        cycles: [starter.cycle],
        workouts: [
          {
            id: 'wk-1',
            date: '2026-10-01',
            startedAt: 1000,
            finishedAt: 2000,
            programDayId: 'd1',
            programDayName: 'День 1',
            exerciseIds: ['ex-old-bench', 'ex-old-arm'],
            cycleId: starter.cycle.id,
            cycleNumber: 1,
            weekIndex: 0,
            weekName: 'Нагрузка',
            weekPhase: 'load',
            bodyweightKg: 85,
            notes: '',
            sets: [
              {
                id: 's1',
                exerciseId: 'ex-old-bench',
                hand: 'both',
                weight: 50,
                reps: 10,
                rir: 3,
                tags: { strap: false, static: false, warmup: true },
                loggedAt: 1100,
              },
              {
                id: 's2',
                exerciseId: 'ex-old-arm',
                hand: 'right',
                weight: 40,
                reps: 15, // 15 seconds static hold
                rir: 1,
                tags: { strap: true, static: true, warmup: false },
                loggedAt: 1200,
              },
              {
                id: 's3',
                exerciseId: 'ex-old-arm',
                hand: 'right',
                weight: 52,
                reps: 5,
                rir: 1,
                tags: { strap: true, static: false, warmup: false },
                loggedAt: 1300,
              },
            ],
          },
        ],
        sparrings: [],
        goals: [],
        settings: starter.settings,
      },
    };

    const res = validateBackupJson(JSON.stringify(legacy));
    expect(res.valid).toBe(true);
    expect(res.payload?.schemaVersion).toBe(2);
    expect(res.payload?.data.exercises[0].category).toBe('База');
    expect(res.payload?.data.exercises[0].tags).toEqual([]);

    const armEx = res.payload!.data.exercises[1];
    expect(armEx.category).toBe('Армрестлинг');
    expect(armEx.tags).toHaveLength(2);
    expect(armEx.tags.find((t) => t.id === getLegacyStaticTagId('ex-old-arm'))).toMatchObject({
      name: 'Статика',
      isStatic: true,
    });
    expect(armEx.tags.find((t) => t.id === getLegacyStrapTagId('ex-old-arm'))).toMatchObject({
      name: 'Лямка',
      isStatic: false,
    });

    const sets = res.payload!.data.workouts[0].sets;
    expect(sets[0].isWarmup).toBe(true);
    expect(sets[0].rir).toBeNull();
    expect(sets[0].tagId).toBeNull();

    // Static hold keeps isStatic=true and MUST stay excluded from 1RM
    expect(sets[1].isWarmup).toBe(false);
    expect(sets[1].isStatic).toBe(true);
    expect(sets[1].tagId).toBe(getLegacyStaticTagId('ex-old-arm'));
    expect(sets[1].tagNameSnapshot).toBe('Статика');
    expect(calculateSetE1RM(sets[1], armEx)).toBeNull();

    // Non-static strap set is isolated into its own custom "Лямка" tag instead of polluting base 1RM
    expect(sets[2].isWarmup).toBe(false);
    expect(sets[2].isStatic).toBe(false);
    expect(sets[2].tagId).toBe(getLegacyStrapTagId('ex-old-arm'));
    expect(sets[2].tagNameSnapshot).toBe('Лямка');

    // Migrated payload must itself pass strict v2 validation cleanly
    expect(validateBackupJson(JSON.stringify(res.payload)).valid).toBe(true);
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

  it('rejects malformed nested sets, removed categories in v2, out-of-bounds activeWeekIndex, missing multipliers, and missing Dexie index fields', () => {
    // Missing isWarmup on a v2 workout set
    const brokenSet = buildValidBackupObj();
    (brokenSet.data.workouts[0].sets[0] as unknown as Record<string, unknown>).isWarmup = undefined;
    expect(validateBackupJson(JSON.stringify(brokenSet)).valid).toBe(false);

    // Removed category "Жим" rejected in schemaVersion 2
    const oldCatV2 = buildValidBackupObj();
    (oldCatV2.data.exercises[0] as unknown as Record<string, unknown>).category = 'Жим';
    expect(validateBackupJson(JSON.stringify(oldCatV2)).valid).toBe(false);

    // Out-of-bounds activeWeekIndex
    const badWeekIdx = buildValidBackupObj();
    badWeekIdx.data.cycles[0].activeWeekIndex = 99;
    expect(validateBackupJson(JSON.stringify(badWeekIdx)).valid).toBe(false);

    // Missing volumeMultiplier on a week (would crash WeekEditorCard)
    const missingMult = buildValidBackupObj();
    (
      missingMult.data.cycles[0].weeks[0] as unknown as Record<string, unknown>
    ).volumeMultiplier = undefined;
    expect(validateBackupJson(JSON.stringify(missingMult)).valid).toBe(false);

    // Missing Dexie indexed field `createdAt` on exercise
    const missingCreatedAt = buildValidBackupObj();
    (
      missingCreatedAt.data.exercises[0] as unknown as Record<string, unknown>
    ).createdAt = undefined;
    expect(validateBackupJson(JSON.stringify(missingCreatedAt)).valid).toBe(false);

    // Missing Dexie indexed field `order` on programDay
    const missingOrder = buildValidBackupObj();
    (
      missingOrder.data.programDays[0] as unknown as Record<string, unknown>
    ).order = undefined;
    expect(validateBackupJson(JSON.stringify(missingOrder)).valid).toBe(false);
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
