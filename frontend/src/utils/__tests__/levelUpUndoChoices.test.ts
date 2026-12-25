// Added for Mistwarden on 2026-12-25.
/** Undo of a level-up whose picks the server added to its entry (rules/sheetChanges.ts), with play between the two. */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { StaleLevelUpError, applyLevelUp, undoLastLevelUp } from '@/utils/levelUp';
import { changeChoices, type ChoiceStep } from '@/utils/rules/effects';
import { sheetChanges } from '@/utils/rules/sheetChanges';

const INVOCATIONS = 'class:warlock:eldritch invocations';
const pool = (name: string, used: number) => ({ name, description: '', uses: { max: 2, used, reset: 'long' } });
const invocation = (name: string) => ({ name, description: '', origin: { kind: 'class', owner: 'warlock', level: 2 } });
const pick = (option: string) => ({ feature: INVOCATIONS, option, level: 2 });
const sheet = (): FifthEditionCharacterData => ({
  classes: [{ name: 'Warlock', level: 4 }], level: 4,
  featuresAndTraits: [invocation('Beast Speech'), pool('Lucky Coin', 0), invocation("Devil's Sight"), pool('Old Map', 1)],
  choices: [pick('beast speech'), pick("devil's sight")],
}) as unknown as FifthEditionCharacterData;

/** As the server gives it back: no part of it shared with another. */
const asStored = <X,>(value: X): X => JSON.parse(JSON.stringify(value)) as X;

/** The level taken with the choice steps, as the save stores it. */
function levelled(...steps: [ChoiceStep, ...ChoiceStep[]]) {
  const before = sheet();
  const { levelUps, ...was } = applyLevelUp(before, { at: '2026-01-01', className: 'Warlock', classLevel: 5, level: 5, hpGain: 0, changes: [{ path: 'level', before: 4, after: 5 }, { path: 'classes.0.level', before: 4, after: 5 }] } as never);
  const made = changeChoices(was, [], steps);
  if (!made.ok) throw new Error(made.error);
  const last = levelUps![0];
  return { before, after: { ...made.sheet, levelUps: [{ ...last, changes: [...last.changes, ...sheetChanges(was, made.sheet)] }] } as unknown as FifthEditionCharacterData };
}
const feature = (data: FifthEditionCharacterData, name: string) => (data.featuresAndTraits as Array<{ name: string; uses?: { used: number } }>).find((f) => f.name === name)!;
const spend = (data: FifthEditionCharacterData, name: string): FifthEditionCharacterData => {
  const copy = asStored(data);
  feature(copy, name).uses!.used += 1;
  return copy;
};
const swap = { action: 'swap' as const, feature: INVOCATIONS, out: 'Beast Speech', option: 'Mask of Many Faces' };

describe('Undo after an exchange', () => {
  it('gives the sheet back as it was', () => {
    const { before, after } = levelled(swap);
    expect(undoLastLevelUp(after)).toEqual({ sheet: before, kept: [] });
  });

  it('leaves the uses spent since on their own rows', () => {
    const { before, after } = levelled(swap, { action: 'pick', feature: INVOCATIONS, option: 'Mire the Mind' });
    const undone = undoLastLevelUp(spend(spend(after, 'Lucky Coin'), 'Old Map'))!;
    expect(undone).toEqual({ sheet: spend(spend(before, 'Lucky Coin'), 'Old Map'), kept: [] });
  });

  it('keeps a feature added by hand since', () => {
    const { before, after } = levelled(swap);
    const own = { name: 'A scar', description: '' };
    expect(undoLastLevelUp({ ...after, featuresAndTraits: [own, ...after.featuresAndTraits!] } as FifthEditionCharacterData)!.sheet.featuresAndTraits).toEqual(expect.arrayContaining([own, ...before.featuresAndTraits!]));
  });
});

describe('a feature row a level-up changed', () => {
  const raised = (): FifthEditionCharacterData => {
    const data = asStored(sheet()) as unknown as { featuresAndTraits: Array<{ uses?: { max: number } }> };
    data.featuresAndTraits[1].uses!.max = 3;
    return data as unknown as FifthEditionCharacterData;
  };
  const entry = { at: '2026-01-01', className: 'Warlock', classLevel: 5, level: 5, hpGain: 0, changes: sheetChanges(sheet(), raised()) } as never;

  it('is found after the list moved, on applying and on Undo, its spent uses kept', () => {
    const moved = spend({ ...sheet(), featuresAndTraits: [...sheet().featuresAndTraits!].reverse() } as FifthEditionCharacterData, 'Lucky Coin');
    const applied = applyLevelUp(moved, entry);
    expect(feature(applied, 'Lucky Coin').uses).toMatchObject({ max: 3, used: 1 });
    const again = spend(spend(applied, 'Lucky Coin'), 'Lucky Coin');
    // Three of three spent: two of two after Undo.
    expect(feature(undoLastLevelUp(again)!.sheet, 'Lucky Coin').uses).toMatchObject({ max: 2, used: 2 });
  });

  it('loses its raise on Undo though its text was edited, and refuses to apply over a count changed by hand', () => {
    const applied = asStored(applyLevelUp(sheet(), entry)) as unknown as { featuresAndTraits: Array<Record<string, unknown>> };
    applied.featuresAndTraits[1].description = 'From the harbour.';
    expect(undoLastLevelUp(applied as never)).toMatchObject({ kept: [], sheet: { featuresAndTraits: [{}, { description: 'From the harbour.', uses: { max: 2 } }, {}, {}] } });
    const byHand = asStored(sheet()) as unknown as { featuresAndTraits: Array<{ uses: { max: number } }> };
    byHand.featuresAndTraits[1].uses.max = 5;
    expect(() => applyLevelUp(byHand as never, entry)).toThrow(StaleLevelUpError);
  });

  it('is still undone from an entry recorded by field', () => {
    const old = { ...raised(), levelUps: [{ ...(entry as object), changes: [{ path: 'featuresAndTraits.1.uses.max', before: 2, after: 3 }] }] } as never;
    expect(undoLastLevelUp(old)).toEqual({ sheet: sheet(), kept: [] });
  });
});
