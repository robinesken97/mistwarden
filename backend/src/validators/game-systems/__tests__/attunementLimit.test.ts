// Added for Mistwarden on 2026-12-12.
/**
 * A sheet with more than three attuned items parses: one stored so stays,
 * and the DM may attune more. A player's save that adds the fourth is refused
 * by the route (websocket/__tests__/itemCurses.integration.test.ts).
 */

import { GameSystem } from '../../../game-systems';
import { getBlankCharacterTemplate } from '../index';
import { fifthEditionCharacterDataSchema } from '../fifthEdition.schema';

const item = (name: string, attuned: boolean) => ({ name, requiresAttunement: true, attuned });
const sheet = (attuned: number, plain = 1) => ({
  ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>),
  inventory: [...Array.from({ length: attuned }, (_, i) => item(`Ring ${i}`, true)), ...Array.from({ length: plain }, (_, i) => item(`Rod ${i}`, false))],
});

describe('attunement on a 5E save', () => {
  it('parses a sheet past three attuned items', () => {
    expect(fifthEditionCharacterDataSchema.safeParse(sheet(4)).success).toBe(true);
    expect(fifthEditionCharacterDataSchema.safeParse(sheet(5)).success).toBe(true);
  });
});
