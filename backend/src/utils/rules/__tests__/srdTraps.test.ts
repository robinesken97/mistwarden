// Added for Mistwarden on 2026-12-25.
/** The sample traps of SRD 5.1 as area:add takes them (utils/rules/srdTraps.ts). */

import { NewAreaSchema } from '../../../validators/areas';
import { SRD_TRAPS } from '../srdTraps';

const placed = (id: string) => NewAreaSchema.parse({ ...SRD_TRAPS.find((t) => t.id === id)!.area, anchorX: 100, anchorY: 100 });

describe('the sample traps', () => {
  it.each(SRD_TRAPS.map((t) => [t.name, t] as const))('%s is taken as it is, no field lost', (name, { area }) => {
    const parsed = NewAreaSchema.safeParse({ ...area, anchorX: 100, anchorY: 100 });
    expect(parsed.error?.issues).toBeUndefined();
    expect(parsed.data).toMatchObject({ ...area, label: name, kind: 'trigger', hiddenFromPlayers: true });
  });

  it('are ten, each with an id of its own, and only the statue is magical', () => {
    expect(new Set(SRD_TRAPS.map((t) => t.id)).size).toBe(10);
    expect(SRD_TRAPS).toHaveLength(10);
    expect(SRD_TRAPS.filter((t) => t.area.magical).map((t) => t.id)).toEqual(['fire-breathing-statue']);
  });

  it('hold the numbers of the SRD', () => {
    expect(SRD_TRAPS.map((t) => [t.id, t.area.detectDc ?? null, t.area.disableDc ?? null, t.area.dispelDc ?? null, t.area.saveDc ?? null])).toEqual([
      ['collapsing-roof', 10, 15, null, 15], ['falling-net', 10, 15, null, 10], ['fire-breathing-statue', 15, null, 13, 13], ['simple-pit', 10, null, null, null], ['hidden-pit', 15, null, null, null],
      ['locking-pit', 15, null, null, null], ['spiked-pit', 15, null, null, null], ['spiked-pit-poisoned', 15, null, null, 13], ['poison-darts', 15, null, null, 15], ['poison-needle', null, 15, null, 15],
    ]);
    expect(placed('spiked-pit-poisoned')).toMatchObject({ fallFt: 10, damage: '2d10', damageOnSave: 'full', extraDamage: '4d10', extraDamageOnSave: 'half' });
    expect(placed('falling-net')).toMatchObject({ conditionAlways: 'restrained', condition: 'prone', escapeAbility: 'str', escapeDc: 10, damage: null });
    expect(placed('poison-needle')).toMatchObject({ damage: '1', extraDamage: '2d10', condition: 'poisoned', conditionRounds: 600, triggerOn: 'manual' });
  });
});
