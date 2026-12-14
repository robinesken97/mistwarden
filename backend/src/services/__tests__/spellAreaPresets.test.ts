// Added for Mistwarden on 2026-12-14.
/**
 * The Spell area card's presets (frontend/src/utils/spellAreaPresets.ts) name
 * SRD 5.1 spells only: every name in its table is one the seed's source
 * served (fixtures/open5eSrdSpells.json). And what the presets place, the
 * server takes: a light area, and Wall of Fire's burning side as a trigger.
 */

import { readFileSync } from 'fs';
import path from 'path';
import fixture from './fixtures/open5eSrdSpells.json';
import { NewAreaSchema } from '../../validators/areas';

const source = readFileSync(path.resolve(__dirname, '../../../../frontend/src/utils/spellAreaPresets.ts'), 'utf8');
const table = source.slice(source.indexOf('export const SRD_AREA_PRESETS'), source.indexOf('\n};', source.indexOf('export const SRD_AREA_PRESETS')));
// Each entry starts a line: `  'wall of fire': {` or `  web: {`.
const names = [...table.matchAll(/^ {2}(?:'([a-z' ]+)'|([a-z]+)): \{/gm)].map((m) => m[1] ?? m[2]);
const srd = new Set(fixture.names.map((n) => n.toLowerCase()));

describe('the Spell area presets', () => {
  it('read a table of some size', () => {
    expect(names.length).toBeGreaterThan(30);
  });

  it.each(names)('%s is an SRD 5.1 spell', (name) => {
    expect(srd.has(name)).toBe(true);
  });
});

describe('what the presets place, the server takes', () => {
  const base = { anchorX: 500, anchorY: 500, angle: 0, exact: true };

  it('a Light area: a sphere that sheds light, for anyone', () => {
    expect(NewAreaSchema.parse({ ...base, shape: 'sphere', sizeFt: 20, effect: 'light' }).effect).toBe('light');
    expect(NewAreaSchema.parse({ ...base, shape: 'sphere', sizeFt: 10, effect: 'dimLight' }).effect).toBe('dimLight');
  });

  it("Wall of Fire's burning side: a line trigger with dice, a save and no DC", () => {
    const side = NewAreaSchema.parse({
      ...base, kind: 'trigger', shape: 'line', sizeFt: 60, widthFt: 10, element: 'none', label: 'Wall of Fire (burning side)', audience: 'ALL',
      followTokenId: null, effect: 'none', remainingRounds: 10, damage: '5d8', damageType: 'fire', saveAbility: 'dex', saveDc: null,
      triggerFiresOn: 'any', triggerCreatureType: null, onceOnly: false, hiddenFromPlayers: false,
    });
    expect(side).toMatchObject({ kind: 'trigger', onceOnly: false, damage: '5d8' });
  });

  it('a wall that blocks sight and movement is a line', () => {
    expect(NewAreaSchema.parse({ ...base, shape: 'line', sizeFt: 100, widthFt: 5, blocksSight: true, blocksMovement: true })).toMatchObject({ blocksSight: true });
  });
});
