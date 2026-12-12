// Added for Mistwarden on 2026-12-12.
/** The server refuses a 5E sheet with more than three attuned items, as the sheet's own Attune pill does. */

import { GameSystem } from '../../../game-systems';
import { getBlankCharacterTemplate } from '../index';
import { fifthEditionCharacterDataSchema } from '../fifthEdition.schema';
import { FIFTH_EDITION_ATTUNEMENT_MAX } from '../sheetLimits';

const item = (name: string, attuned: boolean) => ({ name, requiresAttunement: true, attuned });
const sheet = (inventory: unknown[]) => ({ ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>), inventory });

describe('attunement on a 5E sheet', () => {
  it('takes three attuned items, and any number not attuned', () => {
    const three = [item('Ring', true), item('Cloak', true), item('Wand', true), item('Staff', false), item('Rod', false)];
    expect(fifthEditionCharacterDataSchema.safeParse(sheet(three)).success).toBe(true);
    expect(FIFTH_EDITION_ATTUNEMENT_MAX).toBe(3);
  });

  it('refuses a fourth, saying why', () => {
    const four = [item('Ring', true), item('Cloak', true), item('Wand', true), item('Staff', true)];
    const parsed = fifthEditionCharacterDataSchema.safeParse(sheet(four));
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({ path: ['inventory'], message: expect.stringMatching(/^At most 3 items can be attuned at once/) });
  });
});
