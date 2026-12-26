// Added for Mistwarden on 2026-12-26.
/**
 * A `spell` modifier mapped before it kept a `level` (#236): the row takes the
 * level of the library spell of that name, never the cantrips' 0.
 */
import { describe, it, expect } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { SpellSummary } from '@/types/spells';
import { levelGroups, levelOf, linkRows, spellsRows } from '../model';

const sheet = (spell: string, extra: object = {}) => ({
  level: 5,
  featuresAndTraits: [{ name: 'Old Legacy', effects: [{ name: 'Old Legacy', source: { kind: 'feature', name: 'Old Legacy' }, modifiers: [{ kind: 'spell', spell, noSlot: true }] }] }],
  spellcasting: {},
  ...extra,
}) as unknown as FifthEditionCharacterData;

const read = (data: FifthEditionCharacterData, library: Record<string, number> = {}) => spellsRows(data, linkRows(data).map((row) => {
  const name = (row as { byName?: string; name?: string }).byName ?? (row as { name: string }).name;
  return name in library ? ({ id: name, name, level: library[name] } as unknown as SpellSummary) : null;
}));
const titles = (rows: ReturnType<typeof read>) => levelGroups({}, rows, 'all').map((group) => group.title);

describe('an innate spell mapped without a level', () => {
  it('takes the level of the library spell of that name', () => {
    const rows = read(sheet('Hellish Rebuke'), { 'Hellish Rebuke': 1 });
    expect(rows[0]!.innate!.level).toBe(1);
    expect(levelOf(rows[0]!)).toBe(1);
    expect(titles(rows)).toEqual(['1st level']);
  });
  it('stands without a level where nothing knows the name, not under Cantrips', () => {
    const rows = read(sheet('Old Rite'));
    expect(rows[0]!.innate!.level).toBeUndefined();
    expect(titles(rows)).toEqual(['Other spells']);
  });
  it('is not hidden beside the sheet\'s own levelled spell of that name, and is beside its own cantrip', () => {
    const own = (name: string, level: number) => ({ spellcasting: { spells: [{ name, level, prepared: true, ritual: false, concentration: false }] } });
    expect(read(sheet('Mage Armor', own('Mage Armor', 1))).filter((row) => row.innate)).toHaveLength(1);
    expect(read(sheet('Mage Hand', own('Mage Hand', 0))).filter((row) => row.innate)).toHaveLength(0);
  });
});
