/**
 * The save a spell asks for, over every SRD 5.1 spell whose text names a
 * saving throw: a save it only gives advantage on is not one it asks for.
 */
import { parseSpellMechanics } from '../spellMechanics';
import fixture from './fixtures/srdSpellSaves.json';

const SAVES = fixture.saves as [string, string | null, string][];

test.each(SAVES)('%s asks for %s', (_name, save, text) => {
  expect(parseSpellMechanics(text).saveAbility?.slice(0, 3) ?? null).toBe(save);
});
