// Added for Mistwarden on 2026-12-25.
/** The areas of casts beside the placed ones (map/castAreas.ts): what bursts, what stands, what is drawn once. */
import { describe, it, expect } from 'vitest';
import { castAreas, elementByName, liesUnderFog, shownInPreview } from '../castAreas';
import type { MapArea } from '@/types/areas';
import type { CombatAreaMoment, CombatEventSent } from '@/utils/rules/effects/combatEvent';

const NOW = Date.parse('2026-12-25T12:00:00.000Z');
const at = { mapId: 'm', gridSize: 50, round: 3, now: NOW };
const shape = { mapId: 'm', shape: 'sphere' as const, anchorX: 325, anchorY: 325, sizeFt: 20, damageType: 'fire' as const };
const event = (over: Partial<CombatEventSent> = {}) => ({
  id: 'e1', kind: 'save', stage: 'resolved', secret: false, round: 3, createdAt: '2026-12-25T11:59:00.000Z', spell: { name: 'Fireball' }, area: shape, ...over,
}) as CombatEventSent;
/** When it came to this page, minutes before now (the store's `at`). */
const came = (minutes: number) => ({ at: NOW - minutes * 60_000 });
const moment = (over: Partial<CombatAreaMoment> = {}) => ({ eventId: 'e1', area: shape, spell: { name: 'Fireball' }, secret: false, at: NOW - 100, ...over }) as CombatAreaMoment & { at: number };
const library = [{ name: 'Fireball', element: 'fire', duration: 'Instantaneous' }, { name: 'Web', element: 'none', duration: 'Concentration, up to 1 hour' }] as never[];
const template = (over: Partial<MapArea> = {}) => ({ id: 'a1', kind: 'area', label: 'Fireball', spellId: null, anchorX: 325, anchorY: 325, ...over }) as MapArea;
const cast = (events: CombatEventSent[], moments: Array<ReturnType<typeof moment>> = [], placed: MapArea[] = [], here = at) =>
  castAreas({ events: Object.fromEntries(events.map((e) => [e.id, e])), moments: Object.fromEntries(moments.map((m) => [m.eventId, m])) }, here, placed, library);

describe('castAreas', () => {
  it('stands as an outline with its event, and bursts only with the moment itself', () => {
    const [outline] = cast([event()]).areas;
    expect(outline).toMatchObject({ id: 'cast:e1', label: 'Fireball', element: 'fire', audience: 'ALL', anchorX: 325, sizeFt: 20, widthFt: null, exact: false, effect: 'none' });
    expect(Date.parse(outline.createdAt)).toBe(0);
    const { areas, spells } = cast([event()], [moment()]);
    expect(areas).toHaveLength(1);
    expect(Date.parse(areas[0].createdAt)).toBe(NOW - 100);
    expect(spells.get(areas[0].spellId!)).toEqual({ name: 'Fireball', instant: true });
  });

  it('is drawn for the moment alone where no event follows it, and not at all once its event has no area', () => {
    expect(cast([], [moment()]).areas).toHaveLength(1);
    expect(cast([event({ area: undefined })]).areas).toEqual([]);
  });

  it('keeps to its map, and a secret one to the DM', () => {
    expect(cast([event()], [], [], { ...at, mapId: 'other' }).areas).toEqual([]);
    expect(cast([event({ secret: true })]).areas[0].audience).toBe('GM');
  });

  it('leaves by itself two rounds on, or after ten minutes, where nobody ended it', () => {
    expect(cast([event({ round: 2 })]).areas).toHaveLength(1);
    expect(cast([event({ round: 1 })]).areas).toEqual([]);
    expect(cast([event({ round: null, ...came(11) })]).areas).toEqual([]);
    expect(cast([event({ round: null, ...came(9) })]).areas).toHaveLength(1);
  });

  it('stands where this device\'s clock is an hour from the server\'s, either way', () => {
    for (const createdAt of ['2026-12-25T11:00:00.000Z', '2026-12-25T13:00:00.000Z']) expect(cast([event({ createdAt, ...came(1) })]).areas).toHaveLength(1);
    // Ahead of it, and too long here: gone all the same.
    expect(cast([event({ createdAt: '2026-12-25T13:00:00.000Z', ...came(11) })]).areas).toEqual([]);
  });

  it('is left out of the DM\'s preview where the previewed player is not drawn its caster, by its event or by the moment alone', () => {
    const shown = (from: ReturnType<typeof cast>, ...drawn: string[]) => shownInPreview([template(), ...from.areas], from.casters, drawn.map((id) => ({ id }))).map((a) => a.id);
    const actor = { tokenId: 'orc', mapId: 'm', name: 'Orc' };
    for (const from of [cast([event({ actor })]), cast([], [moment({ actorTokenId: 'orc' })])]) {
      expect(shown(from, 'pc')).toEqual(['a1']);
      expect(shown(from, 'pc', 'orc')).toEqual(['a1', 'cast:e1']);
    }
    // An area placed round a creature goes with that creature.
    const round = [template({ followTokenId: 'orc' })];
    expect(shownInPreview(round, new Map(), [{ id: 'pc' }])).toEqual([]);
    expect(shownInPreview(round, new Map(), [{ id: 'orc' }])).toEqual(round);
    // No creature behind it: nothing to go by.
    expect(shown(cast([event({ actor: null })]), 'pc')).toEqual(['a1', 'cast:e1']);
  });

  it('gives way to the area placed there for the same spell, except for an instant spell\'s burst', () => {
    expect(cast([event()], [], [template()]).areas).toEqual([]);
    expect(cast([event()], [moment()], [template()]).areas).toHaveLength(1);
    const web = { spell: { id: null, name: 'Web' } };
    expect(cast([event(web)], [moment(web)], [template({ label: 'Web' })]).areas).toEqual([]);
    // Another spell's, one somewhere else, a trigger: each stays its own.
    for (const other of [template({ label: 'Web' }), template({ anchorX: 625 }), template({ kind: 'trigger' })]) expect(cast([event()], [], [other]).areas).toHaveLength(1);
  });

  it('takes its colour from the library, the preset, then what it deals', () => {
    expect(elementByName('Fireball', library)).toBe('fire');
    expect(elementByName('Spirit Guardians', [], 'cold')).toBe('radiant');
    expect(elementByName('Winter Breath', [], 'cold')).toBe('cold');
    expect(elementByName('Winter Breath', [])).toBe('none');
  });
});

describe('liesUnderFog', () => {
  const own = (id: string) => id === 'pc';
  it('is true of a cast and of another\'s area, not of the viewer\'s own or one that follows their token', () => {
    const [outline] = cast([event()]).areas;
    expect(liesUnderFog(outline, 'me', own)).toBe(true);
    expect(liesUnderFog(template({ authorId: 'gm', followTokenId: null }), 'me', own)).toBe(true);
    expect(liesUnderFog(template({ authorId: 'me', followTokenId: null }), 'me', own)).toBe(false);
    expect(liesUnderFog(template({ authorId: 'gm', followTokenId: 'pc' }), 'me', own)).toBe(false);
    // A preview of one token or the party has no member behind it: nobody\'s area is "their own" by its author.
    expect(liesUnderFog(template({ authorId: null, followTokenId: null }), null, own)).toBe(true);
  });
});
