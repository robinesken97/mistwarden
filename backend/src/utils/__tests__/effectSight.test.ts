// Added for Mistwarden on 2026-12-13.
/**
 * Sight from effects: a Darkvision spell on a creature gives its token sight in
 * the dark while it lasts (utils/sheetConditions.ts tokensWithEffectSight), the
 * server sends by the farther of the token's own sight and its effects'
 * (spirit-layer.ts, visibilityRule.ts sightSquares), and the controller is sent
 * that sight as `sightRadius` (tokenMask.ts). Plus the hit points an ended
 * `hpMax` effect caps (services/effectFollow.ts).
 */
import { effectSightSquares, effectTargets, tokensWithEffectSight } from '../sheetConditions';
import { filterTokensByLighting } from '../spirit-layer';
import { sightSquares } from '../visibilityRule';
import { tokenSentTo } from '../tokenMask';
import { srdSpellEffect } from '../rules/effects/srdSpells';
import type { Effect } from '../rules/effects/model';
import { cappedCurrentHitPoints } from '../../services/effectFollow';

jest.mock('../../config/database', () => ({ prisma: {} }));

const darkvision = srdSpellEffect('Darkvision')!;
const aid = srdSpellEffect('Aid')!;
const FRAME = { width: 10, height: 10, gridSize: 100, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };

type TestToken = {
  id: string; name: string; imageUrl: string; position: { x: number; y: number }; size: { width: number; height: number }; layer: 'token'; visible: boolean;
  controlledBy: string | null; rotation: number; conditions: string[]; metadata: Record<string, unknown>;
  characterId?: string | null; sightRadius?: number; effectSightRadius?: number;
};
const token = (id: string, x: number, y: number, more: Partial<TestToken> = {}): TestToken => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...more,
});

describe('effectSightSquares', () => {
  it('Darkvision is 60 feet: 12 squares of 5 feet, 6 of 10', () => {
    expect(effectSightSquares([darkvision], 5)).toBe(12);
    expect(effectSightSquares([darkvision], 10)).toBe(6);
    expect(effectSightSquares([darkvision], 0)).toBe(12);
  });

  it('nothing without a sense', () => {
    expect(effectSightSquares([aid], 5)).toBe(0);
    expect(effectSightSquares([], 5)).toBe(0);
  });
});

describe('a sense that waits for a state', () => {
  const eyes: Effect = { name: 'Test Eyes', source: { kind: 'spell', name: 'Test Eyes' }, modifiers: [{ kind: 'sense', sense: 'darkvision', feet: 60, when: ['state:test-eyes'] }] };
  const on: Effect = { name: 'Test Glow', source: { kind: 'manual', name: 'Test Glow' }, modifiers: [], inState: { key: 'test-eyes', ends: ['unconscious'] } };

  it('gives sight only while another effect carries the state and its bearer is up', () => {
    expect(effectSightSquares([eyes], 5)).toBe(0);
    expect(effectSightSquares([eyes, on], 5)).toBe(12);
    expect(effectSightSquares([eyes, { ...on, off: true }], 5)).toBe(0);
    expect(effectSightSquares([eyes, on], 5, { conditions: ['Unconscious'] })).toBe(0);
    expect(effectSightSquares([eyes, on], 5, { hp: { current: 0, maximum: 9 } })).toBe(0);
    expect(effectSightSquares([eyes, on, darkvision], 10, { conditions: ['Unconscious'] })).toBe(6);
  });

  it('the token follows: on, run out, unconscious by its condition or its hit points', () => {
    const rows = (...effects: Effect[]) => effectTargets(effects.map((effect) => ({ targetCharacterId: 'char-1', effect })));
    const sight = (targets: ReturnType<typeof rows>, more: object = {}) => tokensWithEffectSight([{ ...token('pc', 1, 1, { characterId: 'char-1', effectSightRadius: 12 }), ...more }], targets, 5).tokens[0].effectSightRadius;
    expect(sight(rows(eyes, on))).toBe(12);
    expect(sight(rows(eyes))).toBeUndefined();
    expect(sight(rows(eyes, on), { conditions: ['Unconscious'] })).toBeUndefined();
    expect(sight(rows(eyes, on), { hp: { current: 0, max: 9, temp: 0 } })).toBeUndefined();
  });
});

describe('tokensWithEffectSight', () => {
  const rows = [{ targetCharacterId: 'char-1', targetTokenId: null, effect: darkvision }];

  it('a token bound to the character the effect is on gets its sight; others do not', () => {
    const tokens = [token('pc', 1, 1, { characterId: 'char-1' }), token('npc', 2, 2)];
    const { tokens: next, changed } = tokensWithEffectSight(tokens, effectTargets(rows), 5);
    expect(changed).toBe(true);
    expect(next[0].effectSightRadius).toBe(12);
    expect('effectSightRadius' in next[1]).toBe(false);
  });

  it('an effect on the token itself counts too', () => {
    const { tokens: next } = tokensWithEffectSight([token('npc', 2, 2)], effectTargets([{ targetTokenId: 'npc', effect: darkvision }]), 5);
    expect(next[0].effectSightRadius).toBe(12);
  });

  it('loses it when the effect ends, and leaves sightRadius as it was', () => {
    const lit = [token('pc', 1, 1, { characterId: 'char-1', sightRadius: 0, effectSightRadius: 12 })];
    const { tokens: next, changed } = tokensWithEffectSight(lit, effectTargets([]), 5);
    expect(changed).toBe(true);
    expect('effectSightRadius' in next[0]).toBe(false);
    expect(next[0].sightRadius).toBe(0);
  });

  it('changes nothing where nothing differs', () => {
    const already = [token('pc', 1, 1, { characterId: 'char-1', effectSightRadius: 12 })];
    expect(tokensWithEffectSight(already, effectTargets(rows), 5)).toEqual({ tokens: already, changed: false });
  });

  it('skips a row whose effect does not read', () => {
    expect(effectTargets([{ targetTokenId: 't', effect: { nonsense: true } }]).byToken.size).toBe(0);
  });
});

describe('sightSquares', () => {
  it('the farther of the token\'s own and its effects\', never the sum', () => {
    expect(sightSquares({ sightRadius: 6, effectSightRadius: 12 })).toBe(12);
    expect(sightSquares({ sightRadius: 24, effectSightRadius: 12 })).toBe(24);
    expect(sightSquares({})).toBe(0);
    expect(sightSquares({ sightRadius: 'x', effectSightRadius: Number.NaN })).toBe(0);
  });
});

describe('a token without darkvision, in the dark', () => {
  // The player's token at (2,2), a goblin 3 squares away; no lights, no walls.
  const goblin = token('goblin', 5, 2);
  const sees = (mine: TestToken) => filterTokensByLighting([mine, goblin], 'p1', [], FRAME, true).some((t) => t.id === 'goblin');

  it('sees nothing without the effect', () => {
    expect(sees(token('mine', 2, 2, { controlledBy: 'p1', sightRadius: 0 }))).toBe(false);
  });

  it('sees 60 feet while Darkvision is on it, and loses it when it ends', () => {
    const [on] = tokensWithEffectSight([token('mine', 2, 2, { controlledBy: 'p1', characterId: 'char-1', sightRadius: 0 })], effectTargets([{ targetCharacterId: 'char-1', effect: darkvision }]), 5).tokens;
    expect(sees(on)).toBe(true);
    const [off] = tokensWithEffectSight([on], effectTargets([]), 5).tokens;
    expect(sees(off)).toBe(false);
  });

  it('the controller is sent that sight as sightRadius, never the field itself; anyone else neither', () => {
    const on = token('mine', 2, 2, { controlledBy: 'p1', sightRadius: 0, effectSightRadius: 12 });
    const own = tokenSentTo(on, true);
    expect(own.sightRadius).toBe(12);
    expect('effectSightRadius' in own).toBe(false);
    const other = tokenSentTo(on, false);
    expect('sightRadius' in other).toBe(false);
    expect('effectSightRadius' in other).toBe(false);
    // Its own sight, where farther, is sent as it is.
    expect(tokenSentTo(token('mine', 2, 2, { sightRadius: 24, effectSightRadius: 12 }), true).sightRadius).toBe(24);
  });
});

describe('cappedCurrentHitPoints', () => {
  const sheet = (current: number) => ({ hp: { current, maximum: 12, temporary: 0 } });

  it('caps at the stored maximum once Aid is gone', () => {
    expect(cappedCurrentHitPoints(sheet(17), [])).toBe(12);
  });

  it('leaves hit points Aid still allows', () => {
    expect(cappedCurrentHitPoints(sheet(17), [aid])).toBeNull();
    expect(cappedCurrentHitPoints(sheet(20), [aid])).toBe(17);
  });

  it('leaves a sheet at or under its maximum, or with no hit points', () => {
    expect(cappedCurrentHitPoints(sheet(12), [])).toBeNull();
    expect(cappedCurrentHitPoints({}, [])).toBeNull();
  });
});
