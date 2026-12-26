// Added for Mistwarden on 2026-12-05.
/**
 * The conditions a sheet records, read and written as a coupled token carries
 * them (utils/sheetConditions.ts), and the lists they are matched by, held to
 * the token editor's.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  FIFTH_EDITION_CONDITIONS,
  hiddenTokenConditions,
  sameConditions,
  sheetConditions,
  sheetKeepingHiddenConditions,
  sheetWithConditions,
  sheetWithHiddenConditions,
  sheetWithoutHiddenConditions,
  splitConditions,
  tokenConditionsFor,
} from '../sheetConditions';
import { HORROR_D100_CONDITION_LABELS } from '../../validators/game-systems/horrorD100Sheet.schema';

const FRONTEND = readFileSync(path.resolve(__dirname, '../../../..', 'frontend/src/utils/conditions.ts'), 'utf8');

describe('the lists the sheet and the token editor share', () => {
  it('5E: the token editor lists the same fifteen, in the same order', () => {
    const block = /export const FIFTH_EDITION_CONDITIONS[^=]*=\s*\[([^\]]*)\]/.exec(FRONTEND);
    if (!block) throw new Error('FIFTH_EDITION_CONDITIONS moved; update this test');
    expect([...block[1].matchAll(/'([^']*)'/g)].map((m) => m[1])).toEqual([...FIFTH_EDITION_CONDITIONS]);
  });

  it('Horror d100: the token editor lists the same keys under the same names, in the same order', () => {
    const block = /export const HORROR_D100_CONDITIONS[^=]*=\s*\[([\s\S]*?)\];/.exec(FRONTEND);
    if (!block) throw new Error('HORROR_D100_CONDITIONS moved; update this test');
    const listed = [...block[1].matchAll(/key: '([^']*)', label: '([^']*)'/g)].map((m) => ({ key: m[1], label: m[2] }));
    expect(listed).toEqual(HORROR_D100_CONDITION_LABELS.map(({ key, label }) => ({ key, label })));
  });
});

describe('a 5E sheet', () => {
  it('reads its ticked conditions and its exhaustion level as the token names them', () => {
    expect(sheetConditions('FIFTH_EDITION', { conditions: ['prone', 'poisoned', 'cursed'], exhaustionLevel: 2 }))
      .toEqual(['Exhausted', 'Poisoned', 'Prone']);
  });

  it("reads the 'exhausted' a sheet from before exhaustion levels still holds", () => {
    expect(sheetConditions('FIFTH_EDITION', { conditions: ['exhausted'] })).toEqual(['Exhausted']);
  });

  it('writes the listed conditions in lower case and keeps whatever else it holds', () => {
    const written = sheetWithConditions('FIFTH_EDITION', { conditions: ['prone', 'cursed'], hp: { maximum: 9 } }, ['Poisoned']);
    expect(written).toEqual({ conditions: ['cursed', 'poisoned'], hp: { maximum: 9 } });
  });

  it('marks Exhausted as level 1, keeps a level it has, and clears it when taken off', () => {
    expect(sheetWithConditions('FIFTH_EDITION', { exhaustionLevel: 0 }, ['Exhausted']).exhaustionLevel).toBe(1);
    expect(sheetWithConditions('FIFTH_EDITION', { exhaustionLevel: 3 }, ['Exhausted']).exhaustionLevel).toBe(3);
    // The levels hunger gave go with the level.
    expect(sheetWithConditions('FIFTH_EDITION', { exhaustionLevel: 3, needsExhaustion: 2 }, [])).toMatchObject({ exhaustionLevel: 0, needsExhaustion: 0 });
    const cleared = sheetWithConditions('FIFTH_EDITION', { conditions: ['exhausted'], exhaustionLevel: 3 }, []);
    expect(cleared).toEqual({ conditions: [], exhaustionLevel: 0 });
  });
});

describe('a Horror d100 sheet', () => {
  it('reads and writes its four ticks by the names the token editor lists', () => {
    expect(sheetConditions('HORROR_D100', { conditions: { dying: true, majorWound: false } })).toEqual(['Dying']);
    expect(sheetWithConditions('HORROR_D100', { conditions: { dying: true } }, ['Major Wound']).conditions)
      .toEqual({ dying: false, majorWound: true, unconscious: false, temporaryInsanity: false });
  });
});

describe("a 5E sheet's conditions only the DM sees", () => {
  const stored = { conditions: ['poisoned', 'prone'], hiddenConditions: ['poisoned'] };

  it('are left out, and not told of, for anyone else, and named for the token', () => {
    expect(sheetWithoutHiddenConditions(stored)).toEqual({ conditions: ['prone'] });
    expect(hiddenTokenConditions(stored)).toEqual(['Poisoned']);
  });

  it('are only ones it ticks, and go with the condition', () => {
    expect(sheetWithHiddenConditions({ conditions: ['prone'] }, ['poisoned'])).toEqual({ conditions: ['prone'] });
    expect(sheetWithConditions('FIFTH_EDITION', stored, ['Prone'])).toEqual({ conditions: ['prone'] });
  });

  it('stay through a player\'s save, who was not sent them; one they ticked is theirs to see', () => {
    expect(sheetKeepingHiddenConditions({ conditions: ['stunned'] }, stored, false)).toEqual({ conditions: ['stunned', 'poisoned'], hiddenConditions: ['poisoned'] });
    expect(sheetKeepingHiddenConditions({ conditions: ['poisoned'] }, stored, false)).toEqual({ conditions: ['poisoned'] });
  });

  it('are the server\'s to say: marks a save brings are dropped, the DM\'s untick takes the mark along', () => {
    expect(sheetKeepingHiddenConditions({ conditions: ['prone'], hiddenConditions: ['prone'] }, { conditions: ['prone'] }, false)).toEqual({ conditions: ['prone'] });
    expect(sheetKeepingHiddenConditions({ conditions: ['prone'] }, stored, true)).toEqual({ conditions: ['prone'] });
  });
});

describe("a token's conditions", () => {
  it('split into the listed ones, matched in any case and once each, and the rest as they are', () => {
    expect(splitConditions('FIFTH_EDITION', ['poisoned', ' Poisoned ', 'Blessed', 'Marked']))
      .toEqual({ known: ['Poisoned'], others: ['Blessed', 'Marked'] });
  });

  it('are the sheet\'s, then the token\'s others, for a coupled token', () => {
    expect(tokenConditionsFor('FIFTH_EDITION', { conditions: ['prone'] }, ['Poisoned', 'Blessed'])).toEqual(['Prone', 'Blessed']);
  });

  it('of a system with no listed conditions are all the token\'s own', () => {
    expect(splitConditions('FANTASY_D20', ['Frightened 2'])).toEqual({ known: [], others: ['Frightened 2'] });
    expect(sheetConditions('FANTASY_D20', { conditions: ['frightened'] })).toEqual([]);
  });

  it('are compared whatever their order', () => {
    expect(sameConditions(['Prone', 'Blessed'], ['Blessed', 'Prone'])).toBe(true);
    expect(sameConditions(['Prone'], ['Prone', 'Blessed'])).toBe(false);
  });
});
