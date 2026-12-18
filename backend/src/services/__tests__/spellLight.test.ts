// Added for Mistwarden on 2026-12-18.
/**
 * Light from spells (services/spellLight.ts), worked out without a database:
 * which areas a placed spell area dispels, which dispel it, and whether a
 * sheet concentrates on a spell. SRD 5.1 text: Daylight ends darkness of a
 * spell of 3rd level or lower; Darkness ends light of 2nd level or lower.
 */
import { areaDispelOf, dispelPlan, dispelledRefusal, holdsSpell, SRD_AREA_DISPELS, type AreaSpell } from '../spellLight';
import type { AreaFrame } from '../../utils/areaGeometry';

const frame: AreaFrame = { width: 40, height: 40, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };

const SPELLS: Record<string, AreaSpell> = {
  daylight: { id: 'daylight', name: 'Daylight', level: 3, concentration: false },
  darkness: { id: 'darkness', name: 'Darkness', level: 2, concentration: true },
  light: { id: 'light', name: 'Light', level: 0, concentration: false },
  moonbeam: { id: 'moonbeam', name: 'Moonbeam', level: 2, concentration: true },
  // A campaign's own darkness of a higher level, which neither SRD spell ends.
  deeper: { id: 'deeper', name: 'Shadow Veil', level: 4, concentration: true },
};
const spellOf = (id: string | null) => (id ? SPELLS[id] ?? null : null);

let next = 0;
/** A sphere at (x, y) map pixels, of `sizeFt` radius (10 px a foot), cast from `spellId`. */
const sphere = (spellId: string | null, effect: string, x: number, y: number, sizeFt: number, over: Record<string, unknown> = {}) => ({
  id: `a${++next}`, shape: 'sphere', anchorX: x, anchorY: y, angle: 0, sizeFt, widthFt: null, exact: true,
  effect, kind: 'area', spellId, label: spellId ? SPELLS[spellId]?.name ?? null : null, ...over,
});

describe('the SRD dispel table', () => {
  it('names Daylight and Darkness only, by name in any case', () => {
    expect(Object.keys(SRD_AREA_DISPELS).sort()).toEqual(['darkness', 'daylight']);
    expect(areaDispelOf({ name: ' DAYLIGHT ' })).toEqual({ ends: ['magicalDarkness'], upToLevel: 3 });
    expect(areaDispelOf({ name: 'Darkness' })).toEqual({ ends: ['light', 'dimLight'], upToLevel: 2 });
    expect(areaDispelOf({ name: 'Light' })).toBeNull();
    expect(areaDispelOf(null)).toBeNull();
  });
});

describe('dispelPlan', () => {
  const darkness = sphere('darkness', 'magicalDarkness', 500, 500, 15);

  it('ends the magical darkness a Daylight overlaps, of a spell of 3rd level or lower', () => {
    const far = sphere('darkness', 'magicalDarkness', 1900, 1900, 15);
    const deeper = sphere('deeper', 'magicalDarkness', 600, 500, 15);
    const plan = dispelPlan(sphere('daylight', 'light', 900, 500, 60), SPELLS.daylight, [darkness, far, deeper], spellOf, frame);
    expect(plan).toEqual({ ends: [darkness] });
  });

  it('ends the light of a spell of 2nd level or lower that a Darkness overlaps', () => {
    const light = sphere('light', 'light', 600, 500, 20);
    const moonbeam = sphere('moonbeam', 'dimLight', 500, 650, 5, { shape: 'cylinder' });
    const farLight = sphere('light', 'light', 1900, 1900, 20);
    expect(dispelPlan(darkness, SPELLS.darkness, [light, moonbeam, farLight], spellOf, frame)).toEqual({ ends: [light, moonbeam] });
  });

  it('refuses an area that one already there dispels: Darkness cast into Daylight, Light into Darkness', () => {
    const daylight = sphere('daylight', 'light', 700, 500, 60);
    expect(dispelPlan(darkness, SPELLS.darkness, [daylight], spellOf, frame)).toEqual({ dispelledBy: daylight });
    expect(dispelPlan(sphere('light', 'light', 550, 500, 20), SPELLS.light, [darkness], spellOf, frame)).toEqual({ dispelledBy: darkness });
    expect(dispelledRefusal(daylight)).toBe('Daylight dispels it where their areas overlap');
  });

  it('leaves alone an area placed by hand, a trigger, and areas that do not overlap', () => {
    const byHand = sphere(null, 'magicalDarkness', 500, 500, 15);
    const trigger = sphere('darkness', 'magicalDarkness', 500, 500, 15, { kind: 'trigger' });
    expect(dispelPlan(sphere('daylight', 'light', 500, 500, 60), SPELLS.daylight, [byHand, trigger], spellOf, frame)).toEqual({ ends: [] });
    expect(dispelPlan(sphere(null, 'light', 500, 500, 20), null, [darkness], spellOf, frame)).toEqual({ ends: [] });
    expect(dispelPlan(sphere('light', 'light', 1900, 1900, 20), SPELLS.light, [darkness], spellOf, frame)).toEqual({ ends: [] });
  });
});

describe('holdsSpell', () => {
  const moonbeam = { id: 'moonbeam', name: 'Moonbeam' };

  it('matches a sheet\'s concentration by library id, else by name in any case', () => {
    expect(holdsSpell({ concentration: { spell: 'Something else', librarySpellId: 'moonbeam' } }, moonbeam)).toBe(true);
    expect(holdsSpell({ concentration: { spell: ' moonbeam ' } }, moonbeam)).toBe(true);
  });

  it('is false with no concentration, or one on another spell', () => {
    expect(holdsSpell({}, moonbeam)).toBe(false);
    expect(holdsSpell({ concentration: null }, moonbeam)).toBe(false);
    expect(holdsSpell(null, moonbeam)).toBe(false);
    expect(holdsSpell({ concentration: { spell: 'Faerie Fire', librarySpellId: 'faerie' } }, moonbeam)).toBe(false);
  });
});
