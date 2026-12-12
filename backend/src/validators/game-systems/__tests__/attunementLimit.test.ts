// Added for Mistwarden on 2026-12-12.
/**
 * A 5E save may not raise the attuned items past three (SRD 5.1,
 * "Attunement"), as the sheet's own Attune pill refuses a fourth. A sheet
 * already past it, from before the limit was checked, still saves.
 */

import { GameSystem } from '../../../game-systems';
import { getBlankCharacterTemplate } from '../index';
import { attunedCount, attunementRefusal, fifthEditionCharacterDataSchema } from '../fifthEdition.schema';

const item = (name: string, attuned: boolean) => ({ name, requiresAttunement: true, attuned });
const sheet = (attuned: number, plain = 1) => ({
  ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>),
  inventory: [...Array.from({ length: attuned }, (_, i) => item(`Ring ${i}`, true)), ...Array.from({ length: plain }, (_, i) => item(`Rod ${i}`, false))],
});

describe('attunement on a 5E save', () => {
  it('counts the attuned items', () => {
    expect(attunedCount(sheet(2, 3))).toBe(2);
    expect(attunedCount(null)).toBe(0);
  });

  it('takes three, and refuses a save that makes it four', () => {
    expect(attunementRefusal(sheet(2), sheet(3))).toBeNull();
    expect(attunementRefusal(sheet(3), sheet(4))).toMatch(/^At most 3 items can be attuned at once/);
    expect(attunementRefusal(null, sheet(4))).toMatch(/^At most 3/);
  });

  it('lets a sheet already past it save while it adds none, or ends one', () => {
    expect(attunementRefusal(sheet(5), sheet(5))).toBeNull();
    expect(attunementRefusal(sheet(5), sheet(4))).toBeNull();
    expect(attunementRefusal(sheet(4), sheet(5))).toMatch(/^At most 3/);
  });

  it('is not the schema\'s to refuse, so a stored sheet past it still parses', () => {
    expect(fifthEditionCharacterDataSchema.safeParse(sheet(5)).success).toBe(true);
  });
});
