import { describe, it, expect } from 'vitest';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';
import { takeRest, type RestKind } from '../featureUses';
import { restNotes, restRows, type RestRow } from '../restRows';

const tired = {
  class: 'Paladin', level: 5, classes: [{ name: 'Paladin', level: 5 }],
  hp: { current: 38, maximum: 44, temporary: 5 },
  concentration: { spell: 'Bless', level: 1 },
  hitDice: [{ class: 'Paladin', die: 'd10', maximum: 5, remaining: 3 }],
  spellcasting: { slots: { 1: { total: 4, expended: 1 } } },
  exhaustionLevel: 2,
  featuresAndTraits: [
    { name: 'Lay on Hands', description: '', pool: { max: 25, used: 15, recharge: 'long' } },
    { name: 'Channel Divinity', description: '', uses: { max: 1, used: 1, recharge: 'short' } },
  ],
  inventory: [{ name: 'Wand', quantity: 1, charges: { max: 7, used: 3, recharge: 'dawn', rechargeRoll: '1d6+1' } }, { name: 'Ring', quantity: 1, charges: { max: 3, used: 2, recharge: 'dawn' } }],
  activeEffects: [{ id: 'a', name: 'Heroism', source: 'From Maren', until: 'long' }, { id: 'b', name: 'Hex', until: 'concentration' }],
} as unknown as Sheet;

const said = (rows: RestRow[]) => rows.map((r) => [r.title, r.from, r.to]);
const rest = (kind: RestKind) => {
  const { sheet: after, changes } = takeRest(tired, kind);
  const { back, ends } = restRows(tired, after, kind);
  return { back: said(back), ends: said(ends), notes: restNotes(changes) };
};

describe('the rows of a rest', () => {
  it('lists what a long rest brings back and ends, and leaves only the rolls as words', () => {
    const long = rest('long');
    expect(long.back).toEqual([['Hit points', 38, 44], ['1st-level slots', 3, 4], ['Hit Dice', 3, 5], ['Lay on Hands', 10, 25], ['Channel Divinity', 0, 1], ['Ring', 1, 3]]);
    expect(long.ends).toEqual([['Temporary hit points', 5, 0], ['Bless', undefined, undefined], ['Heroism', undefined, undefined], ['Exhaustion', 2, 1]]);
    expect(long.notes).toEqual(['Roll for charges regained: Wand (1d6+1)']);
  });

  it('a short rest keeps concentration and temporary hit points', () => {
    expect(rest('short')).toEqual({ back: [['Channel Divinity', 0, 1]], ends: [], notes: [] });
  });

  it('gives a feature with a pool and spent uses a row for each, and old Ki uses one', () => {
    const sheet = { featuresAndTraits: [
      { name: 'Both', description: '', pool: { max: 10, used: 4, recharge: 'long' }, uses: { max: 2, used: 1, recharge: 'long' } },
      { name: 'Ki', description: '', pool: { max: 5, used: 0, recharge: 'short' }, uses: { max: 5, used: 2, recharge: 'short' } },
    ] } as unknown as Sheet;
    expect(said(restRows(sheet, takeRest(sheet, 'long').sheet, 'long').back)).toEqual([['Both', 6, 10], ['Ki', 3, 5], ['Both', 1, 2]]);
  });

  it('a form heals in its own row, and a sheet with nothing spent has none', () => {
    const fresh = { hp: { current: 10, maximum: 10, temporary: 0 } } as unknown as Sheet;
    expect(restRows(fresh, takeRest(fresh, 'long').sheet, 'long')).toEqual({ back: [], ends: [] });
    expect(restRows(fresh, fresh, 'long', { name: 'Wolf', current: 5, maximum: 11 }).back).toMatchObject([{ title: 'Wolf hit points', from: 5, to: 11 }]);
    expect(restNotes(['Wolf hit points 5 → 11', 'Hit points stay as they are: Hit Dice heal'])).toEqual(['Hit points stay as they are: Hit Dice heal']);
  });
});
