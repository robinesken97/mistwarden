// Added for Mistwarden on 2026-12-18.
/**
 * The generic aura on the map without a database (services/areaZones.ts):
 * the area it makes on its holder's token, whom it reaches inside and out of
 * its radius, the row it gives (its heal prompt on the holder's alone), none
 * while its holder is unconscious, and what a player is sent of a row whose
 * holder they are not sent (services/effects.ts projectEffects).
 */

import type { ActiveEffect } from '@prisma/client';
import { featureAuraAreas, featureAuraId, tokenHolderConscious, zoneEffect, zoneTargets, type AuraArea, auraHolderConscious } from '../areaZones';
import { sideOf } from '../../utils/rules/effects/aura';
import { projectEffects, type Seen } from '../effects';
import type { Effect } from '../../utils/rules/effects/model';
import type { AreaFrame } from '../../utils/areaGeometry';
import type { Token } from '../../websocket/shared';

const frame: AreaFrame = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };
const tok = (id: string, x: number, y: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  rotation: 0, conditions: [], metadata: {}, type: 'npc', ...extra,
});
const spell = (reach: 'allies' | 'enemies' | 'all', grants: Record<string, unknown> = { resist: ['fire'] }): Effect => ({
  name: 'Warding Ring', source: { kind: 'spell', name: 'Warding Ring' }, concentration: true,
  modifiers: [{ kind: 'aura', feet: 10, reach, grants } as Effect['modifiers'][number]],
});

// A priest (no sheet) at (2,2); a friend 5 feet away, a friend 40 feet away, a foe 5 feet away.
const priest = tok('priest', 2, 2, { disposition: 'friendly' });
const near = tok('near', 3, 2, { disposition: 'friendly' });
const far = tok('far', 10, 2, { disposition: 'friendly' });
const foe = tok('foe', 2, 3, { disposition: 'hostile' });
const tokens = [priest, near, far, foe];
const applied = (effect: Effect) => new Map([['t:priest', [effect]]]);
const sidesOf = (all: typeof tokens) => new Map(all.flatMap((t) => { const side = sideOf(t, { played: !!t.controlledBy, npc: false }); return side ? [[t.id, side] as const] : []; }));
const reached = (areas: AuraArea[]) => zoneTargets(areas, tokens, frame, new Set(), sidesOf(tokens)).map((t) => t.tokenId).sort();

describe('a generic aura on its holder\'s token', () => {
  it('is a sphere of its reach on the token, following it, with its grants', () => {
    const [area] = featureAuraAreas('m', tokens, new Map(), frame, applied(spell('allies')));
    expect(area).toMatchObject({ id: featureAuraId('m', 'priest', 'g-warding-ring'), effect: 'aura', sizeFt: 10, followTokenId: 'priest', label: 'Warding Ring', reach: 'allies' });
    expect(area.grant?.modifiers).toEqual([{ kind: 'resist', damage: ['fire'], level: 'resistance' }]);
  });

  it('reaches allies in its radius and its holder; not one out of it, nor a foe', () => {
    expect(reached(featureAuraAreas('m', tokens, new Map(), frame, applied(spell('allies'))))).toEqual(['near', 'priest']);
  });
  it('reaches enemies in its radius alone with reach enemies', () => {
    expect(reached(featureAuraAreas('m', tokens, new Map(), frame, applied(spell('enemies'))))).toEqual(['foe']);
  });
  it('reaches every creature in its radius with reach all, never one out of it nor an object', () => {
    const crate = tok('crate', 2, 1, { type: 'object' });
    const areas = featureAuraAreas('m', [...tokens, crate], new Map(), frame, applied(spell('all')));
    expect(zoneTargets(areas, [...tokens, crate], frame, new Set(), sidesOf([...tokens, crate])).map((t) => t.tokenId).sort()).toEqual(['foe', 'near', 'priest']);
  });

  it('is none while its holder is unconscious (0 hit points, or the condition), or with no effect giving it', () => {
    expect(featureAuraAreas('m', [{ ...priest, hp: { current: 0, max: 10, temp: 0 } }, near], new Map(), frame, applied(spell('allies')))).toEqual([]);
    expect(featureAuraAreas('m', [{ ...priest, conditions: ['Unconscious'] }, near], new Map(), frame, applied(spell('allies')))).toEqual([]);
    expect(featureAuraAreas('m', tokens, new Map(), frame, new Map())).toEqual([]);
    expect(tokenHolderConscious({ hp: { current: 1, max: 10, temp: 0 }, conditions: [] })).toBe(true);
  });

  it('comes from a character\'s sheet with the effects in force on it, and none at 0 hit points', () => {
    const hero = tok('hero', 2, 2, { characterId: 'c1', type: 'player' });
    const sheet = { hp: { current: 10, maximum: 10 } };
    expect(featureAuraAreas('m', [hero, near], new Map([['c1', sheet]]), frame, new Map([['c1', []], ['c:c1', [spell('allies')]]]))).toHaveLength(1);
    expect(featureAuraAreas('m', [hero, near], new Map([['c1', { hp: { current: 0, maximum: 10 } }]]), frame, new Map([['c:c1', [spell('allies')]]]))).toEqual([]);
  });

  it('holds while a form stands over its holder\'s own hit points at 0: the form\'s are the ones in play', () => {
    expect(auraHolderConscious({ hp: { current: 0, maximum: 10, form: { current: 9, maximum: 11 } } })).toBe(true);
    expect(auraHolderConscious({ hp: { current: 0, maximum: 10 } })).toBe(false);
  });
});

describe('the row a generic aura gives', () => {
  const grants = { hpMaxKept: true, healPrompt: { dice: { count: 2, sides: 6 }, action: 'bonus' }, zeroHpRegain: 1 };
  const [area] = featureAuraAreas('m', tokens, new Map(), frame, applied(spell('allies', grants)));

  it('is beneficial, named after the aura, its source the area; the heal prompt on the holder\'s row alone', () => {
    const other = zoneEffect(area, 0, area.grant);
    expect(other).toEqual({
      name: 'Warding Ring', source: { kind: 'area', name: 'Warding Ring', id: area.id }, tone: 'beneficial',
      modifiers: [{ kind: 'hpMaxKept' }], hooks: [{ at: 'turnStart', of: 'target', action: { heal: 1 }, atZeroHp: true }],
    });
    expect(zoneEffect(area, 0, area.grant, true)?.hooks).toEqual([
      { at: 'turnStart', of: 'target', action: { heal: 1 }, atZeroHp: true },
      { at: 'turnStart', of: 'target', action: { prompt: 'As a bonus action, one creature in the aura can regain 2d6 hit points.' } },
    ]);
  });
  it('is none for an aura area without grants', () => {
    expect(zoneEffect({ ...area, effect: 'aura' }, 0, undefined)).toBeNull();
  });
});

describe('what a player is sent of a feature aura\'s row', () => {
  const effect = { name: 'Warding Ring', source: { kind: 'area', name: 'Warding Ring', id: featureAuraId('m', 'priest', 'g-warding-ring') }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }], hooks: [{ at: 'turnStart', of: 'target', action: { heal: 1 }, atZeroHp: true }] };
  const row = { id: 'r1', campaignId: 'c', targetTokenId: 'near', targetCharacterId: null, sourceTokenId: 'priest', sourceCharacterId: null, appliedById: null, hidden: false, pending: false, concentrationOf: null, clockTokenId: null, remainingRounds: null, effect, control: null, controlRounds: null, setConditions: [], createdAt: new Date(0) } as unknown as ActiveEffect;
  const seen = (ids: string[]): Seen => ({ tokenIds: new Set(ids), sent: new Set(ids), characterIds: new Set(), controlled: new Set(), raw: new Map() });
  const viewer = { isGm: false, userId: 'u1', role: 'PLAYER' };

  it('names the aura and its holder where they are sent the holder\'s token; never its hooks', () => {
    const [view] = projectEffects([row], viewer, seen(['near', 'priest']), new Map());
    expect(view.effect).toMatchObject({ name: 'Warding Ring', source: { name: 'Warding Ring' } });
    expect(view.sourceTokenId).toBe('priest');
    expect(view.effect.hooks).toBeUndefined();
    expect(view.canEnd).toBe(false);
  });
  it('names neither where they are not: the modifiers alone, as "Aura" from "Unknown"', () => {
    const [view] = projectEffects([row], viewer, seen(['near']), new Map());
    expect(view.effect).toEqual({ name: 'Aura', source: { kind: 'area', name: 'Unknown' }, modifiers: effect.modifiers });
    expect(view.sourceTokenId).toBeUndefined();
  });
  it('leaves out what a roll against them would say, and an aura that does nothing else, where they are not sent the holder', () => {
    const dread = (modifiers: Effect['modifiers'], more: object = {}) => ({ ...row, effect: { ...effect, name: 'Test Dread', source: { ...effect.source, name: 'Test Dread' }, tone: 'harmful', modifiers, ...more } }) as unknown as ActiveEffect;
    const slow: Effect['modifiers'][number] = { kind: 'speedScale', factor: 0 };
    const rolls: Effect['modifiers'] = [{ kind: 'roll', on: { kind: 'save' }, mode: 'dis' }, { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv', when: ['fromAuraSide'] }];
    expect(projectEffects([dread([slow, ...rolls])], viewer, seen(['near']), new Map()).map((v) => v.effect)).toEqual([{ name: 'Aura', source: { kind: 'area', name: 'Unknown' }, tone: 'harmful', modifiers: [slow] }]);
    expect(projectEffects([dread(rolls), dread([])], viewer, seen(['near']), new Map())).toEqual([]);
    // Sent its holder, or the DM: all of it.
    expect(projectEffects([dread(rolls)], viewer, seen(['near', 'priest']), new Map())[0].effect).toMatchObject({ name: 'Test Dread', modifiers: rolls });
    expect(projectEffects([dread(rolls)], { isGm: true, userId: 'gm', role: 'GM' }, null, new Map())[0].effect).toMatchObject({ name: 'Test Dread', modifiers: rolls });
  });
  it('is harmful where its grants are, and its source has no name of its own while its holder is hidden', () => {
    const [area] = featureAuraAreas('m', tokens, new Map(), frame, applied(spell('enemies', { speed: 0 })));
    expect(zoneEffect(area, 0, area.grant)).toMatchObject({ tone: 'harmful', name: 'Warding Ring', source: { name: 'Warding Ring' } });
    expect(zoneEffect(area, 0, area.grant, false, true)).toMatchObject({ name: 'Warding Ring', source: { name: 'Aura' } });
  });
});

describe('one area on a creature is one effect', () => {
  const row = (id: string, sourceId: string, over: Partial<ActiveEffect> = {}, modifiers: Effect['modifiers'] = []) => ({
    id, campaignId: 'c', targetTokenId: 'near', targetCharacterId: null, sourceTokenId: null, sourceCharacterId: null, appliedById: null, hidden: false, pending: false,
    concentrationOf: null, clockTokenId: null, remainingRounds: null, control: null, controlRounds: null, setConditions: [], createdAt: new Date(0),
    effect: { name: 'Web', source: { kind: 'area', name: 'Web', id: sourceId }, modifiers, tone: 'harmful' }, ...over,
  }) as unknown as ActiveEffect;
  const restrained: Effect['modifiers'] = [{ kind: 'condition', condition: 'restrained' }];
  const gm = { isGm: true, userId: 'gm', role: 'GM' };
  const player = { isGm: false, userId: 'u1', role: 'PLAYER' };
  const seen: Seen = { tokenIds: new Set(['near']), sent: new Set(['near']), characterIds: new Set(), controlled: new Set(), raw: new Map() };
  const ids = (rows: ActiveEffect[], viewer: typeof gm) => projectEffects(rows, viewer, viewer.isGm ? null : seen, new Map()).map((v) => v.id);

  it('leaves out the mark of the area whose condition the creature holds', () => {
    const rows = [row('mark', 'a1'), row('held', 'cond:bound:a1', {}, restrained)];
    expect(ids(rows, gm)).toEqual(['held']);
    expect(ids(rows, player)).toEqual(['held']);
  });

  it('keeps it beside another area\'s condition, a proposal, and a condition the viewer is not sent', () => {
    expect(ids([row('mark', 'a1'), row('held', 'cond:bound:a2', {}, restrained)], gm)).toEqual(['mark', 'held']);
    expect(ids([row('mark', 'a1'), row('held', 'cond:bound:a1', { pending: true }, restrained)], gm)).toEqual(['mark', 'held']);
    expect(ids([row('mark', 'a1'), row('held', 'cond:bound:a1', { hidden: true }, restrained)], player)).toEqual(['mark']);
  });
});
