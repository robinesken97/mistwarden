// Added for Mistwarden on 2026-12-18.
/**
 * The combat event contract (rules/effects/combatEvent.ts): what a client may
 * ask for, and what a stored event reads back as. Fixtures use SRD 5.1 names.
 */

import { CombatDamageAnswerSchema, CombatEventSchema, CombatRequestSchema, CombatSaveAnswerSchema } from '../combatEvent';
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
};

describe('CombatRequestSchema', () => {
  it('takes an attack on one target and saves of several', () => {
    expect(CombatRequestSchema.safeParse(attackRequest).success).toBe(true);
    expect(CombatRequestSchema.safeParse({
      kind: 'save', mapId: 'm1', actorTokenId: 't-wizard', targetTokenIds: ['t-goblin', 't-fighter'], ability: 'dex',
      damage: { expression: '8d6', parts: [{ expression: '8d6', type: 'fire' }] }, spell: { name: 'Fireball', slotLevel: 3 },
    }).success).toBe(true);
  });

  it('takes healing, an effect and a cast only told: a caster always, a target for the first two, a spell for the last two', () => {
    const plain = { mapId: 'm1', actorTokenId: 't-wizard', targetTokenIds: ['t-goblin', 't-fighter'] };
    const spell = { name: 'Bless', slotLevel: 1 };
    const heal = { kind: 'heal', ...plain, heal: { expression: '1d4+3' } };
    const takes = (request: object) => CombatRequestSchema.safeParse(request).success;
    expect(takes(heal)).toBe(true);
    expect(takes({ ...heal, spell: { name: 'Healing Word', slotLevel: 1 }, casting: { metamagic: ['Twinned Spell'] } })).toBe(true);
    expect(takes({ kind: 'effect', ...plain, spell })).toBe(true);
    expect(takes({ kind: 'cast', ...plain, targetTokenIds: [], spell })).toBe(true);
    expect(takes({ ...heal, targetTokenIds: [] })).toBe(false);
    expect(takes({ kind: 'effect', ...plain, targetTokenIds: [], spell })).toBe(false);
    expect(takes({ kind: 'effect', ...plain })).toBe(false);
    expect(takes({ kind: 'cast', ...plain })).toBe(false);
    expect(takes({ ...heal, actorTokenId: null })).toBe(false);
    // What was healed is the server's to say, and damage is an attack's or a save's.
    expect(takes({ ...heal, heal: { expression: '1d4+3', total: 7 } })).toBe(false);
    expect(takes({ ...heal, damage: { expression: '1d6' } })).toBe(false);
  });

  it('takes the client\'s cover, automatic critical and the group of an earlier ray', () => {
    expect(CombatRequestSchema.safeParse({ ...attackRequest, cover: 'half', autoCrit: true, groupId: 'g1' }).success).toBe(true);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, cover: 'total' }).success).toBe(false);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, targetTokenIds: ['t-goblin', 't-orc'] }).success).toBe(false);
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

  it('takes a save with a choice of abilities that holds its ability, each once, and an answer\'s pick', () => {
    const save = { kind: 'save', mapId: 'm1', actorTokenId: null, targetTokenIds: ['t-goblin'], ability: 'str', dc: 13 };
    expect(CombatRequestSchema.safeParse({ ...save, abilities: ['str', 'dex'] }).success).toBe(true);
    expect(CombatRequestSchema.safeParse({ ...save, abilities: ['dex', 'con'] }).success).toBe(false);
    expect(CombatRequestSchema.safeParse({ ...save, abilities: ['str', 'str'] }).success).toBe(false);
    expect(CombatRequestSchema.safeParse({ ...save, abilities: ['str'] }).success).toBe(false);
    expect(CombatRequestSchema.safeParse({ ...save, abilities: ['str', 'luck'] }).success).toBe(false);
    expect(CombatSaveAnswerSchema.safeParse({ eventId: 'e', tokenId: 't', choice: 'roll', ability: 'dex' }).success).toBe(true);
    expect(CombatSaveAnswerSchema.safeParse({ eventId: 'e', tokenId: 't', choice: 'face', face: 12, ability: 'str' }).success).toBe(true);
    expect(CombatSaveAnswerSchema.safeParse({ eventId: 'e', tokenId: 't', choice: 'fail', ability: 'str' }).success).toBe(false);
    // A stored save reads its choice and each target's pick back.
    expect(CombatEventSchema.safeParse({
      ...base, kind: 'save', actor: null, against: { kind: 'dc', dc: 13, ability: 'str', abilities: ['str', 'dex'] },
      targets: [{ creature: goblin, ability: 'dex', roll: { rollId: 'r1', total: 14, face: 12 }, outcome: 'success' }],
    }).success).toBe(true);
  });

  it('takes the weapon\'s name, an opportunity attack taken by hand and the two-handed grip; nothing else in their place', () => {
    const longsword = { ...attackRequest, weapon: { name: 'Longsword' }, reaction: true, weaponAttack: { range: 5, properties: ['versatile (1d10)'], ability: 'str', twoHanded: true } };
    expect(CombatRequestSchema.safeParse(longsword).success).toBe(true);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, weapon: { name: '' } }).success).toBe(false);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, weapon: { name: ' \t ' } }).success).toBe(false);
    const padded = CombatRequestSchema.parse({ ...attackRequest, weapon: { name: '  Longsword ' } });
    expect(padded.kind === 'attack' && padded.weapon).toEqual({ name: 'Longsword' });
    expect(CombatRequestSchema.safeParse({ ...attackRequest, weapon: { name: 'Longsword', damage: '1d8' } }).success).toBe(false);
    // Only `true`: a request never says it is no reaction.
    expect(CombatRequestSchema.safeParse({ ...attackRequest, reaction: false }).success).toBe(false);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, weaponAttack: { range: 5, twoHanded: 'yes' } }).success).toBe(false);
  });

  it('takes the stop between hit and damage, and the answer with what is added; no roll or outcome of the client\'s', () => {
    expect(CombatRequestSchema.safeParse({ ...attackRequest, stopAfterHit: true }).success).toBe(true);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, stopAfterHit: false }).success).toBe(false);
    const smite = { name: 'Divine Smite', expression: '2d8', type: 'radiant', versus: { types: ['undead', 'fiend'], answer: true } };
    const answer = (...additions: object[]) => CombatDamageAnswerSchema.safeParse({ eventId: 'e1', additions }).success;
    expect(answer()).toBe(true);
    expect(answer(smite, { name: 'Sneak Attack', expression: '3d6', type: null })).toBe(true);
    expect(answer({ ...smite, expression: '+2d8' })).toBe(false);
    expect(answer({ ...smite, expression: '-2d8' })).toBe(false);
    expect(answer({ ...smite, total: 12 })).toBe(false);
    expect(answer(...Array.from({ length: 8 }, () => smite))).toBe(false);
    expect(CombatDamageAnswerSchema.safeParse({ eventId: 'e1', additions: [], damage: { expression: '9d9' } }).success).toBe(false);
  });

  it('bounds the display-only breakdown', () => {
    expect(CombatRequestSchema.safeParse({ ...attackRequest, breakdown: [{ kind: 'toHit', total: '+5', terms: [] }] }).success).toBe(true);
    expect(CombatRequestSchema.safeParse({ ...attackRequest, breakdown: [{ text: 'x'.repeat(9000) }] }).success).toBe(false);
  });
});

const base = { id: 'e1', stage: 'resolved' as const, groupId: null, round: 2, turn: fighter, secret: false, createdAt: '2026-12-18T10:00:00.000Z' };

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

  it('reads a heal back, the creature it is withheld from included, and a cast with no targets', () => {
    const heal = {
      ...base, kind: 'heal', actor: wizard, against: null, heal: { rollId: 'r1', total: 9 }, spell: { id: null, name: 'Mass Healing Word', slotLevel: 3 },
      targets: [{ creature: fighter, heal: { amount: 4, applied: true } }, { creature: goblin, heal: { amount: 9, applied: false, withheld: 'undead' } }],
    };
    expect(CombatEventSchema.parse(heal)).toEqual(heal);
    expect(CombatEventSchema.safeParse({ ...heal, heal: { ...heal.heal, dice: 2 } }).success).toBe(false);
    const cast = { ...base, kind: 'cast', actor: wizard, against: null, spell: { id: null, name: 'Misty Step', slotLevel: 2 }, targets: [] };
    expect(CombatEventSchema.parse(cast)).toEqual(cast);
  });

  it('reads the weapon an attack was made with, and an event stored before events named one', () => {
    const event = {
      ...base, kind: 'attack', actor: fighter, against: { kind: 'ac' }, roll: { rollId: 'r1', total: 12, face: 7 },
      targets: [{ creature: goblin, ac: 15, outcome: 'miss' }],
    };
    expect(CombatEventSchema.parse({ ...event, weapon: { name: 'Longsword' } }).weapon).toEqual({ name: 'Longsword' });
    const old = CombatEventSchema.safeParse(event);
    expect(old.success && old.data.weapon).toBeUndefined();
    expect(CombatEventSchema.safeParse({ ...event, weapon: { name: 'Longsword', bonus: 1 } }).success).toBe(false);
  });

  it('reads a save for half that a resistance halves again, and a condition on a fail', () => {
    const event = {
      ...base, kind: 'cast', actor: wizard, against: { kind: 'dc', dc: 15, ability: 'dex' },
      spell: { id: 's-fireball', name: 'Fireball', slotLevel: 3 }, onSuccess: { damage: 'half', from: 'spell' },
      damage: { rollId: 'r3', parts: [{ amount: 28, type: 'fire' }], total: 28 },
      targets: [
        { creature: goblin, roll: { rollId: 'r4', total: 17, face: 15 }, outcome: 'success', damage: { amount: 7, told: 3, applied: true, half: true, defenses: ['resistance'] } },
        { creature: fighter, roll: { rollId: 'r5', total: 6, face: 4 }, outcome: 'fail', damage: { amount: 28, applied: false, defenses: [] }, consequences: [{ kind: 'condition', condition: 'prone', status: 'proposed' }] },
      ],
    };
    const parsed = CombatEventSchema.parse(event);
    expect(parsed.targets[0].damage).toMatchObject({ amount: 7, told: 3, half: true, defenses: ['resistance'] });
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

  it('holds one target per attack and many per save', () => {
    const attack = { ...base, kind: 'attack', actor: fighter, against: { kind: 'ac' }, roll: { rollId: 'r1', total: 12, face: 7 } };
    expect(CombatEventSchema.safeParse({ ...attack, targets: [{ creature: goblin, ac: 15, outcome: 'miss' }] }).success).toBe(true);
    expect(CombatEventSchema.safeParse({ ...attack, targets: [{ creature: goblin }, { creature: wizard }] }).success).toBe(false);
    expect(CombatEventSchema.safeParse({ ...attack, targets: [] }).success).toBe(false);
    expect(CombatEventSchema.safeParse({ ...attack, against: { kind: 'dc', dc: 13, ability: 'dex' }, targets: [{ creature: goblin }] }).success).toBe(false);
    const save = { ...base, kind: 'save', actor: wizard, against: { kind: 'dc', dc: 13, ability: 'con' } };
    expect(CombatEventSchema.safeParse({ ...save, targets: [{ creature: goblin }, { creature: fighter }] }).success).toBe(true);
    expect(CombatEventSchema.safeParse({ ...save, targets: [] }).success).toBe(false);
  });

  it('reads three rays of one cast as three attack events of one group', () => {
    const ray = (id: string, rollId: string) => ({
      ...base, id, groupId: 'g1', kind: 'cast', actor: wizard, against: { kind: 'ac' }, spell: { id: null, name: 'Scorching Ray', slotLevel: 2 },
      roll: { rollId, total: 14, face: 9 }, targets: [{ creature: goblin, ac: 15, outcome: 'miss' }],
    });
    const rays = ['e1', 'e2', 'e3'].map((id, i) => CombatEventSchema.parse(ray(id, `r${i}`)));
    expect(new Set(rays.map((e) => e.groupId))).toEqual(new Set(['g1']));
  });

  it('reads a hit a reaction turned into a miss, and a halved hit, waiting and then resolved', () => {
    const shield = {
      ...base, stage: 'awaitingReaction', kind: 'attack', actor: goblin, against: { kind: 'ac' }, roll: { rollId: 'r1', total: 17, face: 13 },
      targets: [{ creature: wizard, ac: 15, outcome: 'hit' }],
    };
    expect(CombatEventSchema.safeParse(shield).success).toBe(true);
    const after = CombatEventSchema.parse({
      ...shield, stage: 'resolved',
      targets: [{ creature: wizard, ac: 20, outcome: 'miss', reactions: [{ name: 'Shield', by: wizard, ac: 20 }] }],
    });
    expect(after.targets[0].outcome).toBe('miss');
    const halved = CombatEventSchema.parse({
      ...shield, stage: 'applied', actor: goblin,
      damage: { rollId: 'r2', parts: [{ amount: 9, type: 'piercing' }], total: 9 },
      targets: [{ creature: fighter, ac: 16, outcome: 'hit', damage: { amount: 4, applied: true, defenses: [] }, reactions: [{ name: 'Uncanny Dodge', by: fighter, damage: 'half' }] }],
    });
    expect(halved.targets[0].reactions?.[0].damage).toBe('half');
  });

  it('reads a hit that waits for its damage back whole, so the roll holds after a restart, and what was added to it', () => {
    const event: CombatEvent = {
      ...base, kind: 'attack', stage: 'rolled', actor: fighter, against: { kind: 'ac' }, awaitsDamage: true,
      targets: [{ creature: goblin, ac: 15, outcome: 'hit', critical: true }],
      hit: {
        damage: { expression: '1d8+3', parts: [{ expression: '1d8+3', type: 'slashing' }], weapon: true }, traits: { magical: false, silvered: true },
        weaponAttack: { range: 5, twoHanded: true }, knockOut: true, empowered: 2, overchannel: true, critDice: 1, turnId: 't1', turnsBegun: 3,
      },
    };
    expect(CombatEventSchema.parse(event)).toEqual(event);
    const answered = { ...event, awaitsDamage: undefined, hit: undefined, additions: [{ name: 'Divine Smite', versus: { types: ['undead'], answer: true }, known: 'humanoid', differs: true }] };
    expect(CombatEventSchema.parse(answered).additions).toEqual(answered.additions);
  });

  it('reads the new consequence kinds and a GM-only one', () => {
    const event = {
      ...base, kind: 'damage', actor: fighter, against: null,
      targets: [
        { creature: goblin, damage: { amount: 9, applied: true, defenses: [] }, consequences: [{ kind: 'killed', status: 'applied' }] },
        { creature: wizard, damage: { amount: 9, applied: true, defenses: [] }, consequences: [
          { kind: 'down', status: 'applied' },
          { kind: 'concentrationBroken', spell: 'Hold Person', status: 'applied' },
          { kind: 'condition', condition: 'poisoned', status: 'applied', hidden: true },
        ] },
      ],
    };
    const parsed = CombatEventSchema.parse(event);
    expect(parsed.targets[1].consequences?.map((c) => c.kind)).toEqual(['down', 'concentrationBroken', 'condition']);
    expect(parsed.targets[1].consequences?.[2].hidden).toBe(true);
  });

  it('reads what decided a result automatically, a target stored before that was kept without it, and refuses any other', () => {
    const event = (automatic?: unknown) => ({
      ...base, kind: 'save', actor: null, against: { kind: 'dc', dc: 13, ability: 'dex' },
      targets: [{ creature: goblin, outcome: 'fail', ...(automatic !== undefined && { automatic }) }],
    });
    const reasons = [{ result: 'fail', reason: 'Paralyzed' }, { result: 'critical', reason: 'Unconscious', hidden: true }];
    expect(CombatEventSchema.parse(event(reasons)).targets[0].automatic).toEqual(reasons);
    expect(CombatEventSchema.parse(event()).targets[0]).not.toHaveProperty('automatic');
    for (const wrong of [[{ result: 'success', reason: 'Paralyzed' }], [{ result: 'fail' }], [{ result: 'fail', reason: 'Paralyzed', hidden: false }], [{ result: 'fail', reason: 'Paralyzed', by: 'orc' }]]) {
      expect(CombatEventSchema.safeParse(event(wrong)).success).toBe(false);
    }
    // A client never names a reason: the request has no such field.
    expect(CombatRequestSchema.safeParse({ ...attackRequest, automatic: reasons }).success).toBe(false);
  });

  it('refuses hit points in an event', () => {
    const event = { ...base, kind: 'damage', actor: null, against: null, targets: [{ creature: goblin, hp: { current: 3, max: 7, temp: 0 } }] };
    expect(CombatEventSchema.safeParse(event).success).toBe(false);
  });
});

describe('CombatEventSent', () => {
  it('gives the actor\'s controller their own attack on a creature they cannot see, with the target masked', () => {
    const own: CombatEventSent = {
      ...base, kind: 'attack', actor: fighter, against: { kind: 'ac' }, roll: { rollId: 'r1', total: 18, face: 13 },
      targets: [{ creature: { masked: true, name: 'Unseen creature' }, outcome: 'hit', damage: { applied: true } }],
    };
    const target = own.targets[0];
    expect('tokenId' in target.creature).toBe(false);
    expect(target.outcome).toBe('hit');
    expect(target.ac).toBeUndefined();
    expect(target.damage?.amount).toBeUndefined();
  });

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
