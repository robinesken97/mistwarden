// Added for Mistwarden on 2026-12-18.
/**
 * The combat event contract (rules/effects/combatEvent.ts): what a client may
 * ask for, and what a stored event reads back as. Fixtures use SRD 5.1 names.
 */

import { CombatEventSchema, CombatRequestSchema } from '../combatEvent';
import type { CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';

const goblin = { tokenId: 't-goblin', mapId: 'm1', name: 'Goblin' };
const fighter = { tokenId: 't-fighter', mapId: 'm1', characterId: 'c-fighter', name: 'Brann' };
const wizard = { tokenId: 't-wizard', mapId: 'm1', characterId: 'c-wizard', name: 'Mira' };

const attackRequest = {
  kind: 'attack',
  mapId: 'm1',
  actorTokenId: 't-fighter',
  targetTokenId: 't-goblin',
  roll: { expression: '1d20+5' },
  damage: { expression: '1d8+3', parts: [{ expression: '1d8+3', type: 'slashing' }], weapon: true },
  melee: true,
};

describe('CombatRequestSchema', () => {
  it('takes an attack on one target and saves of several', () => {
    expect(CombatRequestSchema.safeParse(attackRequest).success).toBe(true);
    expect(CombatRequestSchema.safeParse({
      kind: 'save', mapId: 'm1', actorTokenId: 't-wizard', targetTokenIds: ['t-goblin', 't-fighter'], ability: 'dex',
      damage: { expression: '8d6', parts: [{ expression: '8d6', type: 'fire' }] }, spell: { name: 'Fireball', slotLevel: 3 },
    }).success).toBe(true);
  });

  it('refuses a request that brings its own Armor Class, outcome or turn', () => {
    expect(CombatRequestSchema.safeParse({ ...attackRequest, ac: 12 }).success).toBe(false);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, outcome: 'hit' }).success).toBe(false);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, round: 3 }).success).toBe(false);
  });

  it('refuses a target named twice, and more targets than an effect takes', () => {
    const save = { kind: 'save', mapId: 'm1', actorTokenId: null, ability: 'con' };
    expect(CombatRequestSchema.safeParse({ ...save, targetTokenIds: ['a', 'a'] }).success).toBe(false);
    expect(CombatRequestSchema.safeParse({ ...save, targetTokenIds: Array.from({ length: 21 }, (_, i) => `t${i}`) }).success).toBe(false);
  });

  it('bounds the display-only breakdown', () => {
    expect(CombatRequestSchema.safeParse({ ...attackRequest, breakdown: [{ kind: 'toHit', total: '+5', terms: [] }] }).success).toBe(true);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, breakdown: [{ text: 'x'.repeat(9000) }] }).success).toBe(false);
  });
});

const base = { id: 'e1', round: 2, turn: fighter, secret: false, createdAt: '2026-12-18T10:00:00.000Z' };

describe('CombatEventSchema', () => {
  it('reads a critical hit with its damage after the defenses', () => {
    const event = {
      ...base, kind: 'attack', actor: fighter, against: { kind: 'ac' },
      roll: { rollId: 'r1', total: 25, face: 20 },
      damage: { rollId: 'r2', parts: [{ amount: 14, type: 'slashing' }], total: 14 },
      targets: [{
        creature: goblin, ac: 15, outcome: 'hit', critical: true,
        damage: { amount: 14, applied: true, defenses: [], parts: [{ amount: 14, level: null, sources: [], from: 14, type: 'slashing' }] },
      }],
    };
    const parsed = CombatEventSchema.parse(event);
    expect(parsed.targets[0].critical).toBe(true);
    expect(parsed.targets[0].damage?.amount).toBe(14);
  });

  it('reads a save for half that a resistance halves again, and a condition on a fail', () => {
    const event = {
      ...base, kind: 'cast', actor: wizard, against: { kind: 'dc', dc: 15, ability: 'dex' },
      spell: { id: 's-fireball', name: 'Fireball', slotLevel: 3 }, onSuccess: { damage: 'half', from: 'spell' },
      damage: { rollId: 'r3', parts: [{ amount: 28, type: 'fire' }], total: 28 },
      targets: [
        { creature: goblin, roll: { rollId: 'r4', total: 17, face: 15 }, outcome: 'success', damage: { amount: 7, applied: true, half: true, defenses: ['resistance'] } },
        { creature: fighter, roll: { rollId: 'r5', total: 6, face: 4 }, outcome: 'fail', damage: { amount: 28, applied: false, defenses: [] }, consequences: [{ kind: 'condition', condition: 'prone', status: 'proposed' }] },
      ],
    };
    const parsed = CombatEventSchema.parse(event);
    expect(parsed.targets[0].damage).toMatchObject({ amount: 7, half: true, defenses: ['resistance'] });
    expect(parsed.targets[1].consequences).toEqual([{ kind: 'condition', condition: 'prone', status: 'proposed' }]);
  });

  it('drops a consequence of a kind it does not know, and reads a part stored without a type as of no known type', () => {
    const event = {
      ...base, kind: 'damage', actor: null, against: null, round: null, turn: null,
      targets: [{
        creature: goblin,
        damage: { amount: 5, applied: true, defenses: [], parts: [{ amount: 5, level: null, sources: [], from: 5 }] },
        consequences: [{ kind: 'swallowed', status: 'applied' }, { kind: 'banished', status: 'applied' }],
      }],
    };
    const parsed = CombatEventSchema.parse(event);
    expect(parsed.targets[0].consequences).toEqual([{ kind: 'banished', status: 'applied' }]);
    expect(parsed.targets[0].damage?.parts?.[0].type).toBeNull();
  });

  it('refuses hit points in an event', () => {
    const event = { ...base, kind: 'damage', actor: null, against: null, targets: [{ creature: goblin, hp: { current: 3, max: 7, temp: 0 } }] };
    expect(CombatEventSchema.safeParse(event).success).toBe(false);
  });
});

describe('CombatEventSent', () => {
  it('lets a player copy leave out the Armor Class, the DC, the damage and healing taken and the defenses', () => {
    const sent: CombatEventSent = {
      ...base, kind: 'cast', actor: wizard, against: { kind: 'dc', ability: 'wis' },
      spell: { id: null, name: 'Hold Person', slotLevel: 2 },
      targets: [
        { creature: fighter, outcome: 'fail', damage: { applied: true }, consequences: [{ kind: 'condition', condition: 'paralyzed', status: 'applied' }] },
        { creature: goblin, heal: { applied: true } },
      ],
    };
    // A stored event is also a valid sent one (the GM's copy is the whole event).
    const whole: CombatEventSent = CombatEventSchema.parse({ ...base, kind: 'effect', actor: null, against: null, targets: [] }) as CombatEvent;
    expect(sent.targets[0].damage?.amount).toBeUndefined();
    expect(whole.targets).toEqual([]);
  });
});
