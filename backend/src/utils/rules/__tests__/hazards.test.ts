// Added for Mistwarden on 2027-01-02.
/** The ready hazards as area:add takes them (utils/rules/hazards.ts). */

import { NewAreaSchema } from '../../../validators/areas';
import { HAZARDS } from '../hazards';

describe('the hazards', () => {
  it.each(HAZARDS.map((h) => [h.name, h] as const))('%s is taken as it is, no field lost', (name, { area, note }) => {
    const parsed = NewAreaSchema.safeParse({ ...area, anchorX: 100, anchorY: 100 });
    expect(parsed.error?.issues).toBeUndefined();
    expect(parsed.data).toMatchObject({ ...area, label: name });
    expect(note).not.toBe('');
  });

  it('cover what the DM asks for, each under an id of its own', () => {
    expect(HAZARDS.map((h) => h.id)).toEqual(['dripping-slime', 'frost-mould', 'choking-mould', 'quicksand', 'thin-ice', 'thick-webs', 'razor-growth']);
  });

  it('keep what nobody sees coming from the players, with a DC to find it, and nothing else', () => {
    for (const { id, area } of HAZARDS) expect([id, area.hiddenFromPlayers === true, area.detectDc !== undefined]).toEqual([id, area.kind === 'trigger', area.kind === 'trigger']);
  });
});
