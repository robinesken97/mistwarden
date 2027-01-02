// Added for Mistwarden on 2026-12-25.
/**
 * What a hit or a failed save causes besides (services/hitFollowUps.ts), end to end over real sockets: SRD creatures'
 * attacks on creatures and characters, a feature's trigger, in the three settings of `automation.effects`; and a rage that
 * ends as its bearer drops (services/unconsciousStates.ts). The save bonuses are out of any die's reach, so a save here
 * always passes or always fails.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { refuseEventWrites } from '../../__tests__/helpers/refuseEventWrites';
import { readTokens, toJson } from '../../utils/prisma-json';
import { getState, clearState, setState, type CombatantEntry } from '../initiativeState';
import { clearOffers, grapplesAfterMove } from '../../services/reactions';
import { onTurnChange } from '../../services/effectClock';
import { getSocketInstance } from '../utils';
import * as characterHp from '../handlers/characters';
import * as featureSpend from '../../utils/featureSpend';
import type { CombatEvent, CombatFollowUp } from '../../utils/rules/effects/combatEvent';
import type { Effect, Trigger } from '../../utils/rules/effects/model';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
let campaignId: string, mapId: string, heroId: string, bobId: string;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };

// SRD 5.1.
const action = (name: string, description: string) => ({ name, description });
const WOLF = [action('Bite', 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.')];
const GHOUL = [
  action('Bite', 'Melee Weapon Attack: +2 to hit, reach 5 ft., one creature. Hit: 9 (2d6 + 2) piercing damage.'),
  action('Claws', 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage. If the target is a creature other than an elf or undead, it must succeed on a DC 10 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.'),
];
const SPIDER = [action('Bite', 'Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one. If the poison damage reduces the target to 0 hit points, the target is stable but poisoned for 1 hour, even after regaining hit points, and is paralyzed while poisoned in this way.')];
const MUMMY = [
  action('Rotting Fist', 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) bludgeoning damage plus 10 (3d6) necrotic damage. If the target is a creature, it must succeed on a DC 12 Constitution saving throw or be cursed with mummy rot. The cursed target can\'t regain hit points, and its hit point maximum decreases by 10 (3d6) for every 24 hours that elapse. If the curse reduces the target\'s hit point maximum to 0, the target dies, and its body turns to dust. The curse lasts until removed by the remove curse spell or other magic.'),
  action('Dreadful Glare', 'The mummy targets one creature it can see within 60 ft. of it. If the target can see the mummy, it must succeed on a DC 11 Wisdom saving throw against this magic or become frightened until the end of the mummy\'s next turn. If the target fails the saving throw by 5 or more, it is also paralyzed for the same duration.'),
];
const WIGHT = [action('Life Drain', 'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 5 (1d6 + 2) necrotic damage. The target must succeed on a DC 13 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken. This reduction lasts until the target finishes a long rest. The target dies if this effect reduces its hit point maximum to 0.')];
const VAMPIRE = [action('Bite', 'Melee Weapon Attack: +9 to hit, reach 5 ft., one willing creature, or a creature that is grappled by the vampire, incapacitated, or restrained. Hit: 7 (1d6 + 4) piercing damage plus 10 (3d6) necrotic damage. The target\'s hit point maximum is reduced by an amount equal to the necrotic damage taken, and the vampire regains hit points equal to that amount. The reduction lasts until the target finishes a long rest. The target dies if this effect reduces its hit point maximum to 0.')];
const SHADOW = [action('Strength Drain', 'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 9 (2d6 + 2) necrotic damage, and the target\'s Strength score is reduced by 1d4. The target dies if this reduces its Strength to 0. Otherwise, the reduction lasts until the target finishes a short or long rest.')];
const WEREWOLF = [action('Bite', 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage. If the target is a humanoid, it must succeed on a DC 12 Constitution saving throw or be cursed with werewolf lycanthropy.')];
const SNAKE = [action('Constrict', 'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 6 (1d8 + 2) bludgeoning damage, and the target is grappled (escape DC 14). Until this grapple ends, the creature is restrained, and the snake can\'t constrict another target.')];

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null as string | null };
const hp = (current: number, max = current) => ({ current, max, temp: 0 });
const saves = (bonus: number) => ({ str: bonus, dex: bonus, con: bonus, wis: bonus });
const WEAK = { ac: 10, creatureType: 'Medium humanoid (any race)', savingThrows: saves(-50) };
const monster = (id: string, x: number, actions: object[]) => ({ ...base, id, name: id, position: { x, y: 1 }, hp: hp(50), statBlock: { ac: 12, creatureType: 'Medium beast', actions } });
const tokens = () => [
  monster('wolf', 1, WOLF), monster('ghoul', 1, GHOUL), monster('spider', 1, SPIDER), monster('mummy', 1, MUMMY), monster('snake', 1, SNAKE),
  { ...base, id: 'guard', name: 'Guard', position: { x: 2, y: 1 }, disposition: 'friendly', hp: hp(100), statBlock: WEAK },
  { ...base, id: 'hero', name: 'Hero', position: { x: 2, y: 2 }, type: 'player', disposition: 'friendly', characterId: heroId, controlledBy: ids.alice, hp: null },
  { ...base, id: 'bobs', name: 'Brannoc', position: { x: 5, y: 5 }, type: 'player', disposition: 'friendly', characterId: bobId, controlledBy: ids.bob, hp: null },
];
const place = (changes: Record<string, object> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...changes[t.id] }))) } });
const hero = (more: object = {}) => ({
  characterName: 'Hero', classes: [{ name: 'Barbarian', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 10,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 10, modifier: 0 }])),
  hp: { maximum: 60, current: 60, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, conditions: [], ...more,
});
const sheet = (more: object = {}) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(hero(more)) } });
const heroNow = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { hp: { current: number }; conditions: string[]; activeEffects?: unknown[] };
const automation = (rules: object) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', reactions: 'manual', ...rules } } });
const combatant = (tokenId: string, characterId: string | null = null): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId });

type Answer = { ok: boolean; error?: string; eventId?: string };
const ask = async (event: string, payload: unknown, who: Who = 'gm'): Promise<Answer> => {
  const answer = await sockets[who].timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return ask(event, payload, who);
};
const until = async <T>(read: () => T | undefined | false, what: string): Promise<T> => {
  for (let i = 0; i < 100; i++) {
    const got = read();
    if (got) return got;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
};
const last = (id: string, who: Who = 'gm') => heard[who].flatMap(([e, p]) => (e === 'combat.event' && (p as CombatEvent).id === id ? [p as CombatEvent] : [])).at(-1);
const eventAt = (id: string, stage: string) => until(() => { const e = last(id); return e?.stage === stage && e; }, `${stage} of ${id}`);
/** An attack that hits with 1 damage of the entry's own type and the name of the entry. */
const strike = async (actor: string, entry: string, over: Record<string, unknown> = {}, who: Who = 'gm') => {
  const answer = await ask('combat.request', {
    kind: 'attack', mapId, actorTokenId: actor, targetTokenId: 'guard', roll: { expression: '1d1+29', settled: true }, weapon: { name: entry },
    damage: { expression: '1', parts: [{ expression: '1', type: 'slashing' }] }, ...over,
  }, who);
  expect(answer).toMatchObject({ ok: true });
  return answer.eventId!;
};
const rows = async () => (await prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } })).map((r) => ({ ...r, effect: r.effect as unknown as Effect }));
const tokenNow = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const followUps = (event: CombatEvent): CombatFollowUp[] => event.targets[0].followUps ?? [];
const saveRolls = () => prisma.diceRoll.findMany({ where: { campaignId, kind: 'save' } });
const quiet = () => new Promise((r) => setTimeout(r, 300));

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `follow-${who}-${runId}@test.mistwarden.local`, displayName: `Follow ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Follow ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  heroId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION', data: toJson(hero()) } })).id;
  bobId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(hero()) } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [heroId] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

afterAll(async () => {
  for (const who of WHO) sockets[who]?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearState(campaignId);
  clearOffers();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await place();
  await sheet();
  await automation({});
  for (const who of WHO) heard[who] = [];
});

describe('a creature whose stat block makes its attacks magical', () => {
  const MAGIC = { name: 'Magic Weapons', description: 'The wolf\'s weapon attacks are magical.' };
  const hit = { damage: { expression: '10', parts: [{ expression: '10', type: 'piercing' }] } };
  const took = async (block: object, over: object = {}, who: Who = 'alice') => {
    await place({ wolf: { controlledBy: ids.alice, statBlock: { ac: 12, actions: WOLF, ...block } }, guard: { statBlock: { ...WEAK, damageResistances: 'bludgeoning, piercing, and slashing from nonmagical attacks' } } });
    await automation({ playerResults: 'apply' });
    return (await eventAt(await strike('wolf', 'Bite', { ...hit, ...over }, who), 'applied')).targets[0].damage!.amount;
  };

  it('hits with them as its player sends the attack, who is not sent the stat block', async () => {
    expect(await took({})).toBe(5);
    expect(await took({ traits: [MAGIC] })).toBe(10);
    expect(await took({ growth: { boons: [{ name: 'Test Warden', magical: true }] } })).toBe(10);
    expect(await took({ traits: [MAGIC] }, {}, 'gm')).toBe(10);
  });
});

describe('a stat block action that hits', () => {
  it('knocks prone on a failed save (wolf), and not on a passed one', async () => {
    const event = await eventAt(await strike('wolf', 'Bite'), 'applied');
    const [row] = await rows();
    expect(row).toMatchObject({ targetTokenId: 'guard', sourceTokenId: 'wolf', pending: false, hidden: false, effect: { name: 'Prone' } });
    expect(followUps(event)).toMatchObject([{ name: 'Bite', result: 'takes', save: { ability: 'str', dc: 11, roll: { face: expect.any(Number) } } }]);
    expect(event.targets[0].consequences).toEqual([{ kind: 'condition', condition: 'prone', status: 'applied', effectId: row.id, followUp: 0 }]);
    expect((await tokenNow('guard')).conditions).toEqual(['Prone']);
    expect(event.targets[0].damage).toMatchObject({ amount: 1, applied: true });

    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await place({ guard: { statBlock: { ...WEAK, savingThrows: saves(50) } } });
    const held = await eventAt(await strike('wolf', 'Bite'), 'applied');
    expect(followUps(held)).toMatchObject([{ result: 'saved' }]);
    expect(await rows()).toEqual([]);
  });

  it('paralyzes with the repeat save in the effect (ghoul), but no elf, no undead and none immune', async () => {
    const event = await eventAt(await strike('ghoul', 'Claws'), 'applied');
    expect(followUps(event)[0].result).toBe('takes');
    expect(await rows()).toMatchObject([{ remainingRounds: 10, clockTokenId: 'ghoul', effect: { name: 'Paralyzed', hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'con', dc: 10 }, onSuccess: 'end' } }] } }]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    for (const [statBlock, result] of [
      [{ ...WEAK, creatureType: 'Medium humanoid (elf)' }, 'notFor'], [{ ...WEAK, creatureType: 'Medium undead' }, 'notFor'],
      [{ ...WEAK, conditionImmunities: 'charmed, paralyzed' }, 'immune'], [{ ac: 10, savingThrows: saves(-50) }, 'byHand'],
    ] as const) {
      await place({ guard: { statBlock } });
      const spared = await eventAt(await strike('ghoul', 'Claws'), 'applied');
      expect([followUps(spared)[0].result, spared.targets[0].consequences]).toEqual([result, undefined]);
    }
    expect(await rows()).toEqual([]);
    // Nobody was asked for a save that could do nothing.
    expect(await saveRolls()).toEqual([]);
  });

  it('leaves out what hangs on a condition the target is immune to (couatl against a skeleton)', async () => {
    const bite = 'Melee Weapon Attack: +8 to hit, reach 5 ft., one creature. Hit: 8 (1d6 + 5) piercing damage, and the target must succeed on a DC 13 Constitution saving throw or be poisoned for 24 hours. Until this poison ends, the target is unconscious. Another creature can use an action to shake the target awake.';
    const couatl = { ghoul: { statBlock: { ac: 19, creatureType: 'Medium celestial', actions: [action('Bite', bite)] } } };
    await place({ ...couatl, guard: { statBlock: { ...WEAK, creatureType: 'Medium undead', conditionImmunities: 'exhaustion, poisoned' } } });
    const event = await eventAt(await strike('ghoul', 'Bite'), 'applied');
    expect([followUps(event)[0].result, event.targets[0].consequences, await rows(), await saveRolls()]).toEqual(['immune', undefined, [], []]);
    await place(couatl);
    await eventAt(await strike('ghoul', 'Bite'), 'applied');
    expect((await tokenNow('guard')).conditions).toEqual(['Poisoned', 'Unconscious']);
    // Immune to the hanging one alone: still poisoned.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await place({ ...couatl, guard: { statBlock: { ...WEAK, conditionImmunities: 'unconscious' } } });
    await eventAt(await strike('ghoul', 'Bite'), 'applied');
    expect((await tokenNow('guard')).conditions).toEqual(['Poisoned']);
  });

  it('says to the DM what no rider holds', async () => {
    await place({ ghoul: { statBlock: { ac: 12, actions: [action('Strength Drain', 'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 9 (2d6 + 2) necrotic damage, and the target\'s shadow is torn away.')] } } });
    const event = await eventAt(await strike('ghoul', 'Strength Drain'), 'applied');
    expect(followUps(event)).toEqual([{ name: 'Strength Drain', from: 'action', result: 'byHand', does: '', notes: ['the target\'s shadow is torn away.'] }]);
    expect(event.targets[0].consequences).toBeUndefined();
  });

  it('spares an elf by the sheet\'s race, and no half-elf', async () => {
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: ids.gm, effect: toJson({ name: 'Weak', source: { kind: 'manual', name: 'Weak' }, modifiers: [{ kind: 'bonus', target: 'save.all', amount: -50 }] }) } });
    for (const [race, result] of [['High Elf', 'notFor'], ['Half-Elf', 'takes']]) {
      await sheet({ race });
      expect(followUps(await eventAt(await strike('ghoul', 'Claws', { targetTokenId: 'hero' }), 'applied'))[0].result).toBe(result);
    }
    expect((await heroNow()).conditions.map((c) => c.toLowerCase())).toEqual(['paralyzed']);
  });

  it('deals the poison behind the save with the bite, as one hit (giant spider)', async () => {
    const event = await eventAt(await strike('spider', 'Bite'), 'applied');
    const [poison] = followUps(event);
    const dealt = poison.damage!.parts[0].amount;
    expect(dealt).toBeGreaterThanOrEqual(2);
    expect(event.damage).toMatchObject({ total: 1 + dealt, parts: [{ amount: 1, type: 'slashing' }, { amount: dealt, type: 'poison' }] });
    expect((await tokenNow('guard')).hp!.current).toBe(99 - dealt);
    expect(poison.notes).toEqual([expect.stringMatching(/stable but poisoned for 1 hour/)]);

    // Half on a success, nothing of it against an immunity.
    await place({ guard: { statBlock: { ...WEAK, savingThrows: saves(50), damageImmunities: 'poison' } } });
    const half = await eventAt(await strike('spider', 'Bite'), 'applied');
    const [saved] = followUps(half);
    const roll = await prisma.diceRoll.findUniqueOrThrow({ where: { id: saved.damage!.rollId! } });
    expect(roll).toMatchObject({ secret: true });
    expect([saved.result, saved.damage!.parts[0].amount]).toEqual(['saved', Math.floor(roll.result / 2)]);
    expect((await tokenNow('guard')).hp!.current).toBe(99);
  });

  it('does not roll twice what the attack\'s roll holds, and rolls what it leaves out (mummy)', async () => {
    const parts = [{ expression: '1', type: 'bludgeoning' }, { expression: '2', type: 'necrotic' }];
    const whole = await eventAt(await strike('mummy', 'Rotting Fist', { damage: { expression: '1+2', parts } }), 'applied');
    expect(whole.damage).toMatchObject({ total: 3 });
    expect(followUps(whole)).toMatchObject([{ name: 'Rotting Fist' }]);
    const lacking = await eventAt(await strike('mummy', 'Rotting Fist', { damage: { expression: '1', parts: [parts[0]] } }), 'applied');
    expect(lacking.damage!.parts.map((p) => p.type)).toEqual(['bludgeoning', 'necrotic']);
    expect(lacking.damage!.total).toBeGreaterThanOrEqual(4);
    expect(await rows()).toEqual([]);
  });

  it('grapples with its escape DC until the target is out of reach (constrictor snake)', async () => {
    await strike('snake', 'Constrict', { targetTokenId: 'hero' }).then((id) => eventAt(id, 'applied'));
    const [row] = await rows();
    expect(row).toMatchObject({ targetCharacterId: heroId, sourceTokenId: 'snake', effect: { name: 'Grappled', escape: { dc: 14 } } });
    expect((await heroNow()).conditions.map((c) => c.toLowerCase()).sort()).toEqual(['grappled', 'restrained']);
    // Again from the same snake: one grapple, the newer, once the repeat window is over.
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { createdAt: new Date(Date.now() - 60_000) } });
    await strike('snake', 'Constrict', { targetTokenId: 'hero' }).then((id) => eventAt(id, 'applied'));
    const again = await rows();
    expect([again.length, again[0].id === row.id]).toEqual([1, false]);
    await quiet();
    expect((await heroNow()).conditions.map((c) => c.toLowerCase()).sort()).toEqual(['grappled', 'restrained']);

    await place({ hero: { position: { x: 6, y: 6 } } });
    expect(await grapplesAfterMove(getSocketInstance(), { campaignId, mapId, tokenId: 'hero', from: { x: 2, y: 2 }, to: { x: 6, y: 6 }, kind: 'move' } as never)).toBe(1);
    expect(await rows()).toEqual([]);
    expect((await heroNow()).conditions).toEqual([]);
    // The DC of the escape: to the creature's own player, not to another.
    const escapes = (who: Who) => heard[who].some(([e, p]) => e === 'effects.state' && JSON.stringify(p).includes('"escape"'));
    expect([escapes('alice'), escapes('bob')]).toEqual([true, false]);
  });

  it('follows once the damage of a hit that waited for it is asked, however often it is', async () => {
    const id = await strike('mummy', 'Rotting Fist', { stopAfterHit: true });
    expect((await eventAt(id, 'rolled')).targets[0].followUps).toBeUndefined();
    const answers = await Promise.all([1, 2].map(() => ask('combat.damage', { eventId: id, additions: [] })));
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    const event = await eventAt(id, 'applied');
    expect(event.damage!.parts.map((p) => p.type)).toEqual(['slashing', 'necrotic']);
    const bite = await strike('wolf', 'Bite', { stopAfterHit: true });
    expect(await rows()).toEqual([]);
    await Promise.all([1, 2].map(() => ask('combat.damage', { eventId: bite, additions: [] })));
    await eventAt(bite, 'applied');
    expect([(await rows()).length, (await saveRolls()).length]).toEqual([1, 2]); // one save each: the curse's, the bite's
  });

  it('changes nothing where the entry has no rider, or none is named', async () => {
    for (const over of [{}, { weapon: undefined }]) {
      const event = await eventAt(await strike('ghoul', 'Bite', over), 'applied');
      expect(event.targets[0]).not.toHaveProperty('followUps');
      expect(event.targets[0]).not.toHaveProperty('consequences');
      expect(event.damage).toMatchObject({ total: 1 });
    }
    expect([await rows(), await saveRolls()]).toEqual([[], []]);
  });

  it('causes nothing on a miss, on a creature it killed, nor on one dead already', async () => {
    const missed = await eventAt(await strike('wolf', 'Bite', { roll: { expression: '1d1-20', settled: true } }), 'applied');
    expect(missed.targets[0]).toMatchObject({ outcome: 'miss' });
    await place({ guard: { hp: hp(1, 20) } });
    const killed = await eventAt(await strike('wolf', 'Bite'), 'applied');
    expect(killed.targets[0].consequences).toEqual([{ kind: 'killed', status: 'applied' }]);
    const corpse = await eventAt(await strike('wolf', 'Bite'), 'applied');
    for (const event of [missed, killed, corpse]) expect(event.targets[0].followUps).toBeUndefined();
    // Killed by the poison behind the save: nothing else goes on it.
    await place({ guard: { hp: hp(3, 20) } });
    expect((await eventAt(await strike('spider', 'Bite'), 'applied')).targets[0].consequences).toEqual([{ kind: 'killed', status: 'applied' }]);
    expect(await rows()).toEqual([]);
  });
});

describe('a save a stat block action asks for', () => {
  const glare = (over: object = {}) => ask('combat.request', { kind: 'save', mapId, actorTokenId: 'mummy', targetTokenIds: ['guard'], ability: 'wis', dc: 11, action: { name: 'Dreadful Glare' }, ...over });

  it('frightens who fails it until the end of the mummy\'s next turn, with no second save', async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: 'mummy', combatants: [combatant('mummy'), combatant('guard')] });
    const event = await eventAt((await glare()).eventId!, 'applied');
    expect(event).toMatchObject({ action: { name: 'Dreadful Glare' }, targets: [{ outcome: 'fail', followUps: [{ result: 'takes' }] }] });
    expect(await saveRolls()).toHaveLength(1);
    expect((await tokenNow('guard')).conditions).toEqual(['Frightened']);
    const io = getSocketInstance();
    const turn = (prev: string, next: string, roundWrapped = false) => onTurnChange(io, campaignId, { prev, next, roundWrapped });
    // The turn it was used in, the guard's, the mummy's next one as it starts: still on.
    await turn('mummy', 'guard');
    await turn('guard', 'mummy', true);
    expect(await rows()).toMatchObject([{ remainingRounds: 1 }]);
    await turn('mummy', 'guard');
    expect(await rows()).toEqual([]);
    expect((await tokenNow('guard')).conditions).toEqual([]);
  });

  it('does nothing to who passes, nor where no entry is named', async () => {
    const plain = await eventAt((await glare({ action: undefined })).eventId!, 'applied');
    expect(plain.targets[0].followUps).toBeUndefined();
    await place({ guard: { statBlock: { ...WEAK, savingThrows: saves(50) } } });
    const passed = await eventAt((await glare()).eventId!, 'applied');
    expect(passed.targets[0].followUps).toBeUndefined();
    expect(await rows()).toEqual([]);
  });

  it('waits for a player\'s answer, and counts a second answer for nothing', async () => {
    const { eventId } = await glare({ targetTokenIds: ['hero'] });
    expect(await rows()).toEqual([]);
    const answers = await Promise.all([1, 2].map(() => ask('combat.save', { eventId, tokenId: 'hero', choice: 'fail' }, 'alice')));
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    await eventAt(eventId!, 'applied');
    expect(await rows()).toHaveLength(1);
    expect((await heroNow()).conditions).toEqual(['frightened']);
  });
});

describe('the automation settings', () => {
  it('suggest: one event with what would happen, put on once by the DM\'s apply', async () => {
    await automation({ effects: 'suggest' });
    const id = await strike('ghoul', 'Claws');
    const event = await eventAt(id, 'resolved');
    expect(followUps(event)).toMatchObject([{ result: 'takes', does: expect.stringContaining('paralyzed') }]);
    expect(event.targets[0].consequences).toEqual([{ kind: 'condition', condition: 'paralyzed', status: 'proposed', followUp: 0 }]);
    expect(await rows()).toEqual([]);
    const answers = await Promise.all([1, 2].map(() => ask('combat.apply', { eventId: id })));
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    expect(await rows()).toHaveLength(1);
    expect((await tokenNow('guard')).hp!.current).toBe(99);
  });

  it('suggest: nothing goes on a target that died or left, or from an attacker that left, while the event waited', async () => {
    await automation({ effects: 'suggest' });
    for (const gone of ['dead', 'guard', 'ghoul']) {
      await place();
      const id = await strike('ghoul', 'Claws');
      await eventAt(id, 'resolved');
      if (gone === 'dead') await place({ guard: { hp: hp(0, 100) } });
      else await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().filter((t) => t.id !== gone)) } });
      expect(await ask('combat.apply', { eventId: id })).toMatchObject({ ok: true });
      expect(await rows()).toEqual([]);
    }
  });

  it('manual: rolls and puts on nothing, and says it in the event', async () => {
    await automation({ effects: 'manual' });
    const event = await eventAt(await strike('spider', 'Bite'), 'resolved');
    expect(followUps(event)).toMatchObject([{ result: 'byHand', does: 'Constitution saving throw, DC 11: 2d8 poison damage, half on a success', save: { dc: 11 } }]);
    expect(event.targets[0].consequences).toBeUndefined();
    expect(event.damage).toMatchObject({ total: 1 });
    const fist = await eventAt(await strike('mummy', 'Rotting Fist'), 'resolved');
    expect(fist.damage).toMatchObject({ total: 1 });
    expect([await rows(), await saveRolls()]).toEqual([[], []]);
  });

  it('leaves the damage behind a save to the table where attack damage is rolled by hand', async () => {
    await automation({ attackDamage: 'manual' });
    const event = await eventAt(await strike('spider', 'Bite'), 'applied');
    expect(event.damage).toBeUndefined();
    expect(followUps(event)[0]).toMatchObject({ result: 'byHand', notes: ['Roll its damage by hand', expect.any(String)] });
  });

  it('names a fixed damage there, which has nothing to roll', async () => {
    await automation({ attackDamage: 'manual' });
    const flat = [{ ...SPIDER[0], description: SPIDER[0].description.replace('9 (2d8) poison', '3 poison') }];
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'spider' ? { ...t, statBlock: { ...(t as { statBlock?: object }).statBlock, actions: flat } } : t))) } });
    const event = await eventAt(await strike('spider', 'Bite'), 'applied');
    expect(followUps(event)[0].notes![0]).toMatch(/^Deal its 3 poison damage by hand/);
  });

  it('a damage that could not be stored takes the follow-up back with it, and the next apply lands both once', async () => {
    const lift = await refuseEventWrites(campaignId, `NEW.data->'targets'->0->'damage'->>'applied' = 'true'`);
    let id: string;
    try {
      id = await strike('wolf', 'Bite');
      expect(last(id) ?? await eventAt(id, 'resolved')).toMatchObject({ stage: 'resolved', targets: [{ damage: { applied: false }, consequences: [{ status: 'proposed' }] }] });
      expect([await rows(), (await tokenNow('guard')).hp!.current]).toEqual([[], 100]);
    } finally {
      await lift();
    }
    expect(await ask('combat.apply', { eventId: id })).toMatchObject({ ok: true });
    expect([(await rows()).length, (await tokenNow('guard')).hp!.current, (await saveRolls()).length]).toEqual([1, 99, 1]);
  });
});

describe('what lasts beyond the fight goes on the character\'s sheet', () => {
  type Entry = { id: string; name: string; source: string; lasting: { ends: string } };
  const lasting = async () => ((await heroNow()).activeEffects ?? []) as Entry[];
  const maximum = async () => (await heroNow() as unknown as { hp: { maximum: number } }).hp.maximum;
  const hooks = (who: Who) => heard[who].flatMap(([e, p]) => (e === 'effect.hook' ? [(p as { text: string }).text] : []));
  /** The hero fails its saves by -50, as the save of another block above does. */
  const give = (modifier: object) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: ids.gm, effect: toJson({ name: 'Test', source: { kind: 'manual', name: 'Test' }, modifiers: [modifier] }) } });
  const weaken = () => give({ kind: 'bonus', target: 'save.all', amount: -50 });
  const armed = (actions: object[], more: object = {}) => place({ ghoul: { statBlock: { ac: 12, creatureType: 'Medium undead', actions }, ...more } });
  const drain = (entry: string, parts: Array<{ expression: string; type: string | null }>, over: object = {}) =>
    strike('ghoul', entry, { targetTokenId: 'hero', damage: { expression: parts.map((p) => p.expression).join('+'), parts }, ...over });
  const necrotic = (amount: number) => [{ expression: String(amount), type: 'necrotic' }];
  const consequence = (event: CombatEvent) => event.targets[0].consequences;

  it('auto: Life Drain lowers the maximum by the damage taken, once, until a long rest', async () => {
    await armed(WIGHT);
    await weaken();
    const event = await eventAt(await drain('Life Drain', necrotic(7)), 'applied');
    expect(followUps(event)).toMatchObject([{ result: 'takes', lasting: { kind: 'hpMax', ends: 'longRest' }, save: { dc: 13 } }]);
    const [entry, ...more] = await lasting();
    expect(more).toEqual([]);
    expect(entry).toMatchObject({ source: 'Life Drain', lasting: { ends: 'longRest' } });
    expect(consequence(event)).toEqual([{ kind: 'effect', name: 'Hit point maximum reduced', status: 'applied', effectId: entry.id, followUp: 0 }]);
    expect((await heroNow()).hp.current).toBe(53);
    await ask('combat.apply', { eventId: event.id });
    expect(await lasting()).toHaveLength(1);
    // The player reads what the hit did, never the follow-up.
    const seen = await until(() => { const e = last(event.id, 'alice'); return e?.stage === 'applied' && e; }, 'the player\'s copy');
    expect(JSON.stringify(seen)).not.toMatch(/followUp|"lasting"|effectId/);
  });

  it('counts the necrotic part alone (vampire), what the target resists halved, and nothing against an immunity', async () => {
    await armed(VAMPIRE);
    const bite = [{ expression: '5', type: 'piercing' }, { expression: '8', type: 'necrotic' }];
    const by = async () => ((await lasting())[0] as unknown as { modifiers: Array<{ amount: number }> } | undefined)?.modifiers[0].amount;
    await eventAt(await drain('Bite', bite), 'applied');
    expect(await by()).toBe(-8);
    await sheet();
    await give({ kind: 'resist', damage: ['necrotic'], level: 'resistance' });
    await eventAt(await drain('Bite', bite), 'applied');
    expect(await by()).toBe(-4);
    await sheet();
    await give({ kind: 'resist', damage: ['necrotic'], level: 'immunity' });
    const spared = await eventAt(await drain('Bite', bite), 'applied');
    expect([await lasting(), consequence(spared) ?? []]).toEqual([[], []]);
  });

  it('counts what temporary hit points took, not what an Arcane Ward did', async () => {
    const bite = [{ expression: '5', type: 'piercing' }, { expression: '8', type: 'necrotic' }];
    const ward = (max: number) => ({ featuresAndTraits: [{ name: 'Arcane Ward', pool: { max, used: 0, recharge: 'long' }, effects: [{ name: 'Arcane Ward', source: { kind: 'feature', name: 'Arcane Ward' }, modifiers: [{ kind: 'absorb' }] }] }] });
    const temporary = { hp: { maximum: 60, current: 60, temporary: 20 } };
    await weaken();
    const loss = async (actions: object[], entry: string, parts: typeof bite, more: object) => {
      await armed(actions);
      await sheet(more);
      const event = await eventAt(await drain(entry, parts), 'applied');
      return [((await lasting())[0] as unknown as { modifiers: Array<{ amount: number }> } | undefined)?.modifiers[0].amount ?? 0, event.targets[0].damage?.warded];
    };
    expect(await loss(VAMPIRE, 'Bite', bite, temporary)).toEqual([-8, undefined]);
    expect(await loss(WIGHT, 'Life Drain', necrotic(7), temporary)).toEqual([-7, undefined]);
    expect(await loss(WIGHT, 'Life Drain', necrotic(7), ward(3))).toEqual([-4, 3]);
    expect(await loss(WIGHT, 'Life Drain', necrotic(7), ward(10))).toEqual([0, 7]);
    // The ward meets the parts in their order: 5 piercing, then 2 of the necrotic.
    expect(await loss(VAMPIRE, 'Bite', bite, ward(7))).toEqual([-6, 7]);
    await quiet();
    expect(JSON.stringify([heard.alice, heard.bob])).not.toContain('warded');
  });

  it('a sheet that holds as many effects as it can is told to the DM alone', async () => {
    await armed(WIGHT);
    await weaken();
    await sheet({ activeEffects: Array.from({ length: 50 }, (_, i) => ({ id: `e${i}`, name: `Effect ${i}` })) });
    const event = await eventAt(await drain('Life Drain', necrotic(7)), 'applied');
    await until(() => hooks('gm').length > 0, 'the DM\'s notice');
    expect(hooks('gm')).toEqual(['Life Drain: Hit point maximum reduced, not put on the sheet of Hero. A sheet keeps at most 50 effects. End one first.']);
    expect(consequence(event)).toMatchObject([{ status: 'proposed' }]);
    await quiet();
    expect([hooks('alice'), hooks('bob')]).toEqual([[], []]);
  });

  it('suggest: waits for the DM, then puts it on; manual: tells and rolls nothing', async () => {
    await armed(VAMPIRE);
    await automation({ effects: 'suggest' });
    const id = await drain('Bite', necrotic(9));
    expect(consequence(await eventAt(id, 'resolved'))).toMatchObject([{ status: 'proposed' }]);
    expect(await lasting()).toEqual([]);
    expect(await ask('combat.apply', { eventId: id })).toMatchObject({ ok: true });
    await eventAt(id, 'applied');
    expect(await lasting()).toHaveLength(1);

    await sheet();
    await armed(SHADOW);
    await automation({ effects: 'manual' });
    const told = await eventAt(await drain('Strength Drain', necrotic(1)), 'resolved');
    expect(followUps(told)).toMatchObject([{ result: 'byHand', does: expect.stringMatching(/^its Strength reduced by 1d4/) }]);
    expect([consequence(told), await lasting()]).toEqual([undefined, []]);
  });

  it('a maximum of 0 is told to the DM alone, and kills nobody by itself', async () => {
    await armed(VAMPIRE);
    await sheet({ hp: { maximum: 10, current: 10, temporary: 40 } });
    await eventAt(await drain('Bite', necrotic(12)), 'applied');
    await until(() => hooks('gm').length > 0, 'the DM\'s notice');
    expect(hooks('gm')).toEqual([expect.stringMatching(/is 0/)]);
    await quiet();
    expect([hooks('alice'), hooks('bob')]).toEqual([[], []]);
    expect((await heroNow() as unknown as { deathSaves: object }).deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(await maximum()).toBe(10);
  });

  it('Strength Drain rolls its 1d4 once, never doubled, and tells the DM alone of a Strength of 0', async () => {
    await armed(SHADOW);
    const event = await eventAt(await drain('Strength Drain', necrotic(1)), 'applied');
    const [{ lasting: change }] = followUps(event);
    expect(change).toMatchObject({ kind: 'score', ability: 'str', ends: 'shortRest', diesAtZero: true });
    expect((change as { reduceBy: number }).reduceBy).toBeLessThanOrEqual(4);
    expect(await prisma.diceRoll.findMany({ where: { campaignId, expression: '1d4' } })).toMatchObject([{ secret: true, result: (change as { reduceBy: number }).reduceBy }]);
    expect(hooks('gm')).toEqual([]);

    const stats = { ...hero().stats, strength: { score: 1, modifier: -5 } };
    await sheet({ stats });
    await eventAt(await drain('Strength Drain', necrotic(1)), 'applied');
    await until(() => hooks('gm').length > 0, 'the DM\'s notice');
    expect(hooks('gm')).toEqual(['The Strength of Hero is 0: Hero dies. That is yours to carry out.']);
    await quiet();
    expect([hooks('alice'), hooks('bob')]).toEqual([[], []]);
  });

  it('leaves the lost Strength to the table where damage is rolled by hand', async () => {
    await armed(SHADOW);
    await automation({ attackDamage: 'manual' });
    const event = await eventAt(await drain('Strength Drain', necrotic(1)), 'applied');
    expect(followUps(event)).toMatchObject([{ result: 'byHand', notes: ['Roll the Strength it loses by hand.'] }]);
    expect(await lasting()).toEqual([]);
  });

  it('mummy rot is one curse with its daily loss, until Remove Curse; what no field holds is said to the DM', async () => {
    await weaken();
    for (let i = 0; i < 2; i += 1) {
      const event = await eventAt(await strike('mummy', 'Rotting Fist', { targetTokenId: 'hero' }), 'applied');
      expect(followUps(event).flatMap((f) => f.notes ?? [])).toEqual(expect.arrayContaining(["can't regain hit points"]));
    }
    const curses = await lasting();
    expect(curses).toMatchObject([{ lasting: { ends: 'removeCurse', daily: { dice: '3d6' } } }]);
    expect(await ask('character.lasting.end', { characterId: heroId, by: 'removeCurse' })).toMatchObject({ ok: true });
    expect(await lasting()).toEqual([]);
  });

  it('a lycanthrope\'s bite curses a humanoid on a failed save and changes nothing else of its sheet', async () => {
    await armed(WEREWOLF);
    await weaken();
    const before = await heroNow();
    const event = await eventAt(await drain('Bite', [{ expression: '1', type: 'piercing' }]), 'applied');
    expect(consequence(event)).toMatchObject([{ name: 'Werewolf lycanthropy', status: 'applied' }]);
    const { activeEffects, ...after } = await heroNow();
    expect(activeEffects).toMatchObject([{ name: 'Werewolf lycanthropy', source: 'Bite', lasting: { ends: 'removeCurse' } }]);
    const { activeEffects: _none, ...was } = before;
    expect(after).toEqual({ ...was, hp: { ...was.hp, current: 59 } });
  });

  it('a creature without a sheet is the DM\'s to do', async () => {
    await armed(WIGHT);
    const event = await eventAt(await strike('ghoul', 'Life Drain'), 'applied');
    expect(followUps(event)).toMatchObject([{ result: 'byHand', notes: ['It has no character sheet: apply this by hand.'] }]);
    expect(consequence(event)).toBeUndefined();
  });

  it('so are a target in another form, and damage of no known type', async () => {
    await armed(VAMPIRE);
    const untyped = await eventAt(await drain('Bite', [{ expression: '6', type: null }]), 'applied');
    expect(followUps(untyped).flatMap((f) => f.notes ?? [])).toEqual(expect.arrayContaining([expect.stringMatching(/^The necrotic damage it took is not known/)]));
    // Somebody else's creature in the library: a form that names none takes nothing from it.
    const other = await prisma.creatureTemplate.create({ data: { name: `Other ${runId}`, createdById: ids.gm, statBlock: { ac: 99 } } });
    try {
      await sheet({ hp: { maximum: 60, current: 60, temporary: 0, form: { name: 'Wolf', current: 11, maximum: 11, creature: { statBlock: { ac: 10 } } } } });
      const formed = await eventAt(await drain('Bite', necrotic(3)), 'applied');
      expect(followUps(formed).flatMap((f) => f.notes ?? [])).toEqual(expect.arrayContaining(['It is in another form: apply this by hand.']));
      expect(await lasting()).toEqual([]);
    } finally {
      await prisma.creatureTemplate.delete({ where: { id: other.id } });
    }
  });

  it('names no source the players are not sent: an unseen attacker', async () => {
    await armed(VAMPIRE, { visible: false });
    await eventAt(await drain('Bite', necrotic(3)), 'applied');
    expect(await lasting()).toMatchObject([{ source: 'Unknown creature' }]);
    await quiet();
    for (const who of ['alice', 'bob'] as const) expect(JSON.stringify(heard[who].filter(([e]) => e !== 'combat.event'))).not.toContain('"Bite"');
  });
});

// SRD 5.1, Special Weapons: Large or smaller, not formless; no damage, so the request has none.
describe('a net that hits', () => {
  const gear = (...names: string[]) => sheet({ inventory: names.map((name) => ({ name, equipped: true })) });
  const cast = (over: Record<string, unknown> = {}) => strike('hero', 'Net', { damage: undefined, ...over });
  const sized = (line: string, more: object = {}) => place({ guard: { statBlock: { ...WEAK, creatureType: line, ...more } } });

  it('restrains a Large target until the DM ends it, with its escape and the way to cut it', async () => {
    await gear('Net', 'Longsword');
    await sized('Large giant');
    const event = await eventAt(await cast(), 'applied');
    expect(event.damage).toBeUndefined();
    expect(followUps(event)).toMatchObject([{ name: 'Net', result: 'takes', does: 'restrained (escape DC 10 Strength)', notes: [expect.stringMatching(/5 slashing damage to the net \(AC 10\)/)] }]);
    const [row, ...more] = await rows();
    expect(more).toEqual([]);
    expect(row).toMatchObject({ targetTokenId: 'guard', pending: false, remainingRounds: null, effect: { name: 'Restrained', escape: { dc: 10, ability: 'str' }, duration: { until: 'manual' } } });
    expect((await tokenNow('guard')).conditions).toEqual(['Restrained']);
    expect(await ask('effect.end', { id: row.id })).toMatchObject({ ok: true });
    await quiet();
    expect((await tokenNow('guard')).conditions).toEqual([]);
  });

  it('does nothing to a Huge or a formless creature, nor to an object', async () => {
    await gear('Net');
    for (const change of [() => sized('Huge giant'), () => sized('Medium ooze', { traits: [{ name: 'Amorphous', description: '' }] }), () => place({ guard: { type: 'object' } })]) {
      await change();
      expect(followUps(await eventAt(await cast(), 'applied'))).toMatchObject([{ name: 'Net', result: 'notFor' }]);
    }
    expect(await rows()).toEqual([]);
  });

  it('follows no other weapon, and a net the sheet does not hold in use', async () => {
    await gear('Net', 'Longsword');
    expect(followUps(await eventAt(await strike('hero', 'Longsword'), 'applied'))).toEqual([]);
    await sheet();
    expect(followUps(await eventAt(await cast({ weapon: { name: '+1 Net' } }), 'applied'))).toMatchObject([{ name: 'Net', result: 'takes' }]);
    await sheet({ inventory: [{ name: 'Net', equipped: true, effectsOff: true }] });
    expect(followUps(await eventAt(await cast(), 'applied'))).toEqual([]);
  });

  it('is offered to the DM in suggest, and only said in manual', async () => {
    await gear('Net');
    await automation({ effects: 'suggest' });
    const id = await cast();
    expect((await eventAt(id, 'resolved')).targets[0].consequences).toMatchObject([{ condition: 'restrained', status: 'proposed' }]);
    expect(await rows()).toEqual([]);
    expect(await ask('combat.apply', { eventId: id })).toMatchObject({ ok: true });
    expect(await rows()).toHaveLength(1);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await automation({ effects: 'manual' });
    expect(followUps(await eventAt(await cast(), 'resolved'))).toMatchObject([{ result: 'byHand', notes: [expect.stringMatching(/AC 10/)] }]);
    expect(await rows()).toEqual([]);
  });
});

describe('a feature with a trigger on a hit', () => {
  const strikes = (trigger: Partial<Trigger>): object => ({ featuresAndTraits: [{ name: 'Test Strike', effects: [{ name: 'Test Strike', source: { kind: 'feature', name: 'Test Strike' }, modifiers: [], trigger: { on: 'hit', action: { modifiers: [{ kind: 'condition', condition: 'poisoned' }] }, ...trigger } }] }] });

  it('goes the same way: saved against the sheet\'s DC, waiting for the DM in a player\'s attack', async () => {
    await sheet(strikes({ save: { ability: 'con', dc: { sum: [8, { proficiency: true }] } }, duration: { rounds: 10 } }));
    const id = await strike('hero', 'Club', {}, 'alice');
    const event = await eventAt(id, 'resolved');
    expect(followUps(event)).toMatchObject([{ name: 'Test Strike', from: 'feature', result: 'takes', save: { ability: 'con', dc: 11 } }]);
    expect(await rows()).toEqual([]);
    expect(await ask('combat.apply', { eventId: id })).toMatchObject({ ok: true });
    expect(await rows()).toMatchObject([{ sourceCharacterId: heroId, targetTokenId: 'guard', remainingRounds: 10, effect: { name: 'Poisoned' } }]);
    // The table reads the condition; the feature's name and the rest are the DM's.
    await until(() => last(id, 'bob')?.stage === 'applied', 'the other player\'s copy');
    expect(last(id, 'bob')!.targets[0].consequences).toEqual([{ kind: 'condition', condition: 'poisoned', status: 'applied' }]);
    expect(JSON.stringify([heard.alice, heard.bob].map((h) => h.filter(([e]) => e !== 'character:updated')))).not.toMatch(/followUp|saving throw, DC/);
  });

  it('adds its damage to the hit, and waits for a rage', async () => {
    const fire = strikes({ action: { damage: { count: 1, sides: 4 }, type: 'fire' }, when: ['state:rage'] });
    await sheet(fire);
    expect((await eventAt(await strike('hero', 'Club'), 'applied')).damage!.parts).toHaveLength(1);
    await sheet({ ...fire, activeEffects: [{ id: 'r', name: 'Rage' }] });
    expect((await eventAt(await strike('hero', 'Club'), 'applied')).damage!.parts.map((p) => p.type)).toEqual(['slashing', 'fire']);
  });
});

describe('a feature that heals its attacker on a hit', () => {
  const gives = (name: string, trigger: Partial<Trigger>): object => ({ name, effects: [{ name, source: { kind: 'feature', name }, modifiers: [], trigger: { on: 'hit', ...trigger } }] });
  const drain = (action: object, more: object = {}, over: object = {}) => sheet({ hp: { maximum: 60, current: 20, temporary: 3 }, featuresAndTraits: [gives('Test Drain', { action: action as Trigger['action'], ...more })], ...over });
  const hpNow = async () => (await heroNow()).hp as unknown as { current: number; temporary: number };
  const said = (who: Who) => heard[who].flatMap(([e, p]) => (e === 'effect.hook' ? [(p as { text: string }).text] : []));

  it('gives hit points with the event, once, also where the hit killed the target', async () => {
    await drain({ heal: 7 });
    await place({ guard: { hp: hp(1, 20) } });
    const event = await eventAt(await strike('hero', 'Club'), 'applied');
    expect(followUps(event)).toEqual([{ name: 'Test Drain', from: 'feature', result: 'takes', does: 'the attacker regains 7 hit points', gains: { amount: 7 }, gained: true }]);
    expect((await hpNow()).current).toBe(27);
    expect(said('alice')).toEqual(['Test Drain: regains 7 hit points']);
    expect(said('bob')).toEqual([]);
  });

  it('gives what the hit dealt, whole, half or of one type alone, after the target\'s defenses', async () => {
    const hit = { damage: { expression: '9+6', parts: [{ expression: '9', type: 'slashing' }, { expression: '6', type: 'necrotic' }] } };
    for (const [action, statBlock, gained] of [
      [{ healDealt: 'all' }, WEAK, 15], [{ healDealt: 'half' }, WEAK, 7], [{ healDealt: 'half', type: 'necrotic' }, WEAK, 3],
      [{ healDealt: 'all', type: 'necrotic' }, { ...WEAK, damageResistances: 'necrotic' }, 3], [{ healDealt: 'all', type: 'necrotic' }, { ...WEAK, damageImmunities: 'necrotic' }, 0],
    ] as const) {
      await place({ guard: { statBlock, hp: hp(50, 50) } });
      await drain(action);
      const event = await eventAt(await strike('hero', 'Club', hit), 'applied');
      expect((await hpNow()).current).toBe(20 + gained);
      expect(followUps(event)[0]).toMatchObject({ gains: { amount: gained }, gained: true });
    }
  });

  it('leaves what it dealt to the DM where only the DM knows why it was less', async () => {
    await place({ guard: { statBlock: WEAK, hp: hp(50, 50) } });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'guard', appliedById: ids.gm, hidden: true, effect: toJson({ name: 'Test Shell', source: { kind: 'manual', name: 'Test Shell' }, modifiers: [{ kind: 'resist', damage: ['slashing'], level: 'resistance' }] }) } });
    await drain({ healDealt: 'all' });
    await eventAt(await strike('hero', 'Club', { damage: { expression: '10', parts: [{ expression: '10', type: 'slashing' }] } }), 'applied');
    expect([(await hpNow()).current, said('alice'), said('gm')]).toEqual([20, [], ['Test Drain: regains 5 hit points (apply it by hand)']]);
  });

  it.each([['a plain one', undefined], ['one with a substance', { substance: 'wood', sturdiness: 'resilient' }]])('gives nothing for what an object took: %s', async (_, object) => {
    await place({ guard: { type: 'object', hp: hp(50, 50), ...(object && { object }) } });
    await drain({ healDealt: 'all' });
    await eventAt(await strike('hero', 'Club', { damage: { expression: '10', parts: [{ expression: '10', type: 'slashing' }] } }), 'applied');
    expect((await tokenNow('guard')).hp).toMatchObject({ current: 40 });
    expect([(await hpNow()).current, said('alice'), said('gm')]).toEqual([20, [], []]);
  });

  it('gives temporary hit points, the higher of the two, and rolls dice', async () => {
    await drain({ tempHp: 8 });
    await eventAt(await strike('hero', 'Club'), 'applied');
    expect(await hpNow()).toMatchObject({ current: 20, temporary: 8 });
    await drain({ tempHp: 2 });
    await eventAt(await strike('hero', 'Club'), 'applied');
    expect(await hpNow()).toMatchObject({ current: 20, temporary: 3 });
    expect(said('alice').at(-1)).toBe('Test Drain: would give 2 temporary hit points, 3 kept');
    await drain({ heal: { count: 2, sides: 4 } });
    const [f] = followUps(await eventAt(await strike('hero', 'Club'), 'applied'));
    expect(f.gains!.amount).toBeGreaterThanOrEqual(2);
    expect((await hpNow()).current).toBe(20 + f.gains!.amount);
  });

  it('waits for the DM in a player\'s attack, gives it once however often it is applied, and at once where results are', async () => {
    await drain({ heal: 7 });
    const id = await strike('hero', 'Club', {}, 'alice');
    expect(followUps(await eventAt(id, 'resolved'))[0]).toMatchObject({ gains: { amount: 7 } });
    expect((await hpNow()).current).toBe(20);
    await Promise.all([1, 2].map(() => ask('combat.apply', { eventId: id })));
    expect((await hpNow()).current).toBe(27);
    await automation({ playerResults: 'apply' });
    await eventAt(await strike('hero', 'Club', {}, 'alice'), 'applied');
    expect((await hpNow()).current).toBe(34);
  });

  it('is only said where effects are kept by hand, and to the DM alone for a secret attack', async () => {
    await drain({ heal: 7 });
    const secret = await eventAt(await strike('hero', 'Club', { secret: true }), 'applied');
    expect(followUps(secret)[0]).toMatchObject({ gained: true });
    expect([(await hpNow()).current, said('alice'), said('gm')]).toEqual([20, [], ['Test Drain: regains 7 hit points (apply it by hand)']]);
    await automation({ effects: 'manual' });
    expect(followUps(await eventAt(await strike('hero', 'Club'), 'resolved'))).toMatchObject([{ result: 'byHand', does: 'the attacker regains 7 hit points' }]);
    expect((await hpNow()).current).toBe(20);
  });

  it('gives nothing on a miss, and nothing twice a turn where it is once', async () => {
    await drain({ heal: 7 }, { oncePerTurn: true });
    setState(campaignId, { active: true, round: 1, turnId: 'h1', currentTokenId: 'hero', combatants: [combatant('hero', heroId), combatant('guard')] });
    await eventAt(await strike('hero', 'Club', { roll: { expression: '1d1+1', settled: true } }), 'applied');
    expect((await hpNow()).current).toBe(20);
    for (let i = 0; i < 2; i++) await eventAt(await strike('hero', 'Club'), 'applied');
    expect((await hpNow()).current).toBe(27);
  });

  it('of an effect on a creature without a sheet heals that creature', async () => {
    await place({ wolf: { hp: hp(10, 50) } });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'wolf', appliedById: ids.gm, effect: toJson({ name: 'Test Drain', source: { kind: 'manual', name: 'Test Drain' }, modifiers: [], trigger: { on: 'hit', action: { heal: 7 } } }) } });
    await eventAt(await strike('wolf', 'Slam'), 'applied');
    expect((await tokenNow('wolf')).hp).toMatchObject({ current: 17 });
    // The effect is not of a sheet: its name is the DM's.
    expect([said('gm'), said('alice')]).toEqual([['Test Drain: wolf regains 7 hit points'], []]);
  });

  it.each([['at 0 hit points', {}], ['dead', { deathSaves: { successes: 0, failures: 3 } }]])('leaves an attacker that is %s by then to the DM', async (_, state) => {
    for (const action of [{ heal: 7 }, { tempHp: 7 }]) {
      heard.gm = [];
      await drain(action);
      const id = await strike('hero', 'Club', {}, 'alice');
      await eventAt(id, 'resolved');
      await drain(action, {}, { hp: { maximum: 60, current: 0, temporary: 0 }, ...state });
      expect(await ask('combat.apply', { eventId: id })).toMatchObject({ ok: true });
      expect(await hpNow()).toMatchObject({ current: 0, temporary: 0 });
      expect([said('alice'), said('gm')]).toEqual([[], [expect.stringMatching(/^Test Drain: .* 7 .*\(apply it by hand\)$/)]]);
    }
  });

  it('leaves a creature without a sheet that is down, or struck in secret, to the DM', async () => {
    await automation({ effects: 'suggest' });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'wolf', appliedById: ids.gm, effect: toJson({ name: 'Test Drain', source: { kind: 'manual', name: 'Test Drain' }, modifiers: [], trigger: { on: 'hit', action: { heal: 7 } } }) } });
    for (const [secret, current] of [[false, 0], [true, 10]] as const) {
      await place({ wolf: { hp: hp(10, 50) } });
      heard.gm = [];
      const id = await strike('wolf', 'Slam', { secret });
      await eventAt(id, 'resolved');
      await place({ wolf: { hp: hp(current, 50) } });
      expect(await ask('combat.apply', { eventId: id })).toMatchObject({ ok: true });
      expect((await tokenNow('wolf')).hp).toMatchObject({ current });
      expect([said('gm'), said('alice')]).toEqual([['Test Drain: wolf regains 7 hit points (apply it by hand)'], []]);
    }
  });

  it('tells the DM where the hit points could not be written', async () => {
    await drain({ heal: 7 });
    const broken = jest.spyOn(characterHp, 'changeCharacterHitPoints').mockRejectedValueOnce(new Error('no connection'));
    try {
      await eventAt(await strike('hero', 'Club'), 'applied');
      expect([(await hpNow()).current, said('alice'), said('gm')]).toEqual([20, [], ['Test Drain: regains 7 hit points (apply it by hand)']]);
    } finally {
      broken.mockRestore();
    }
  });

  describe('that is an attack of its own, made as a bonus action', () => {
    const jaws = (used: number) => ({ hp: { maximum: 60, current: 20, temporary: 0 }, featuresAndTraits: [{ name: 'Test Jaws', uses: { max: 1, used, recharge: 'short' }, effects: [{ name: 'Test Jaws', source: { kind: 'feature', name: 'Test Jaws' },
      modifiers: [{ kind: 'attack', attack: { name: 'Test Jaws', abilities: ['str'], die: { count: 1, sides: 6 }, damageType: 'piercing', bonusAction: true } }],
      trigger: { on: 'hit', weapon: 'Test Jaws', action: { tempHp: 4 }, cost: { from: 'Test Jaws' } } }] }] });
    const used = async () => ((await heroNow()) as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
    const bite = (over: object = {}, who: Who = 'alice') => strike('hero', 'Test Jaws', { weaponAttack: { range: 5 }, ...over }, who);
    const fight = () => setState(campaignId, { active: true, round: 1, turnId: 'j1', currentTokenId: 'hero', combatants: [combatant('hero', heroId), combatant('guard')] });
    const offers = () => heard.alice.filter(([e]) => e === 'reaction.offer');
    const economy = () => getState(campaignId).combatants.find((c) => c.tokenId === 'hero')?.economy;

    it.each([true, false])('takes the use and gives on a hit, without asking again (in a fight: %s)', async (inFight) => {
      await automation({ playerResults: 'apply' });
      if (inFight) fight();
      await sheet(jaws(0));
      await place({ guard: { hp: hp(1, 20) } });
      const miss = await bite({ roll: { expression: '1d1+1', settled: true } });
      await eventAt(miss, 'applied');
      expect([await used(), (await hpNow()).temporary]).toEqual([0, 0]);
      if (inFight) {
        expect(economy()).toMatchObject({ bonus: true, action: false });
        fight();
      }
      await eventAt(await bite(), 'applied');
      expect([await used(), (await hpNow()).temporary, offers()]).toEqual([1, 4, []]);
    });

    it('is refused with no use left, and as a second bonus action', async () => {
      await automation({ standardActions: 'auto' });
      fight();
      await sheet(jaws(1));
      const ask1 = () => ask('combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'guard', roll: { expression: '1d1+1', settled: true }, weapon: { name: 'Test Jaws' }, weaponAttack: { range: 5 }, damage: { expression: '1' } }, 'alice');
      expect(await ask1()).toEqual({ ok: false, error: 'Test Jaws has no use left' });
      await sheet(jaws(0));
      expect(await ask1()).toMatchObject({ ok: true });
      expect((await ask1()).ok).toBe(false);
    });
  });
});

describe('a trigger that asks what the hit was', () => {
  const effect = (name: string, trigger: Partial<Trigger>, over: object = {}) => ({ name, effects: [{ name, source: { kind: 'feature', name }, modifiers: [], trigger: { on: 'hit', duration: { rounds: 1 }, ...trigger }, ...over }] });
  const slow = effect('Test Hobble', { dealing: 'slashing', oncePerTurn: true, action: { modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: -10 }] } });
  const crit = effect('Test Wound', { dealing: 'slashing', critical: true, action: { modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'dis' }] } });
  const bash = effect('Test Bash', { dealing: 'bludgeoning', action: { push: 5 } });
  const names = (e: CombatEvent) => (e.targets[0].followUps ?? []).map((f) => f.name);
  const fight = (turnId: string) => setState(campaignId, { active: true, round: 1, turnId, currentTokenId: 'hero', combatants: [combatant('hero', heroId), combatant('guard')] });

  it('follows the damage type alone, once a turn, and a critical hit alone', async () => {
    await sheet({ featuresAndTraits: [slow, crit, bash] });
    fight('t1');
    expect(names(await eventAt(await strike('hero', 'Club'), 'applied'))).toEqual(['Test Hobble']);
    expect(names(await eventAt(await strike('hero', 'Club'), 'applied'))).toEqual([]);
    fight('t2');
    await place({ guard: { conditions: ['Paralyzed'] } });
    expect(names(await eventAt(await strike('hero', 'Club', { autoCrit: true }), 'applied'))).toEqual(['Test Hobble', 'Test Wound']);
    // The slowness again takes the older one's place, the wound stands beside it.
    expect((await rows()).map((r) => r.effect.name).sort()).toEqual(['Attacks hindered', 'Slowed']);
  });

  it('rolls one low die of the hit again, once a turn, for its damage type', async () => {
    await sheet({ featuresAndTraits: [{ name: 'Test Pierce', effects: [{ name: 'Test Pierce', source: { kind: 'feature', name: 'Test Pierce' }, modifiers: [{ kind: 'weaponDiceTwice', oneOf: 'piercing' }] }] }] });
    // So many d4 and one of them is low.
    const rerolled = async (type: string, over: object = { weaponAttack: { range: 80 } }) => {
      const id = await strike('hero', 'Shortbow', { damage: { expression: '90d4+2d4', parts: [{ expression: '90d4', type }, { expression: '2d4', type: 'fire' }] }, ...over }, 'alice');
      await eventAt(id, 'resolved');
      const { breakdown } = await prisma.diceRoll.findFirstOrThrow({ where: { combatEventId: id, kind: 'damage' } });
      return (breakdown as unknown as { rolls: Array<{ type: string; rerolls?: unknown[] }> }).rolls.filter((t) => t.type === 'dice').map((t) => t.rerolls?.length ?? 0);
    };
    fight('p1');
    expect(await rerolled('slashing')).toEqual([0, 0]);
    expect(await rerolled('piercing')).toEqual([1, 0]);
    expect(await rerolled('piercing')).toEqual([0, 0]);
    fight('p2');
    expect(await rerolled('piercing')).toEqual([1, 0]);
    // A spell's attack is one too.
    fight('p3');
    const bolt = { weapon: undefined, weaponAttack: undefined, spell: { name: 'Test Thorn' } };
    expect(await rerolled('piercing', bolt)).toEqual([1, 0]);
    expect(await rerolled('piercing', bolt)).toEqual([0, 0]);
  });

  it('adds a die to any critical hit of its damage type, a ranged weapon\'s and a spell\'s too', async () => {
    await sheet({ featuresAndTraits: [{ name: 'Test Pierce', effects: [{ name: 'Test Pierce', source: { kind: 'feature', name: 'Test Pierce' }, modifiers: [{ kind: 'critDice', count: 1, on: 'any', damageType: 'piercing' }] }] }] });
    await place({ guard: { conditions: ['Paralyzed'] } });
    const dice = async (type: string, over: object) => {
      const id = await strike('hero', 'Shortbow', { damage: { expression: '1d6+2', parts: [{ expression: '1d6+2', type }] }, autoCrit: true, ...over });
      await eventAt(id, 'applied');
      const { breakdown } = await prisma.diceRoll.findFirstOrThrow({ where: { combatEventId: id, kind: 'damage' } });
      return (breakdown as unknown as { rolls: Array<{ results?: number[] }> }).rolls.flatMap((t) => t.results ?? []).length;
    };
    const bolt = { weapon: undefined, spell: { name: 'Test Thorn' } };
    expect([await dice('piercing', { weaponAttack: { range: 80 } }), await dice('piercing', bolt)]).toEqual([3, 3]);
    expect([await dice('slashing', { weaponAttack: { range: 80 } }), await dice('fire', bolt)]).toEqual([2, 2]);
  });

  it('is not used up by a creature it was not for', async () => {
    await sheet({ featuresAndTraits: [effect('Test Bash', { maxSize: 'oneLarger', oncePerTurn: true, action: { push: 5 } })] });
    fight('s1');
    await place({ guard: { statBlock: { ...WEAK, creatureType: 'Huge giant' } } });
    expect(followUps(await eventAt(await strike('hero', 'Club'), 'applied'))).toMatchObject([{ result: 'notFor' }]);
    await place();
    expect(followUps(await eventAt(await strike('hero', 'Club'), 'applied'))).toMatchObject([{ result: 'takes' }]);
    expect(names(await eventAt(await strike('hero', 'Club'), 'applied'))).toEqual([]);
  });

  it('follows a weapon attack alone where it says so, not a spell\'s', async () => {
    await sheet({ featuresAndTraits: [effect('Test Feint', { weaponAttack: true, action: { modifiers: [{ kind: 'condition', condition: 'poisoned' }] } })] });
    expect(names(await eventAt(await strike('hero', 'Shortbow', { weaponAttack: { range: 80 } }), 'applied'))).toEqual(['Test Feint']);
    expect(names(await eventAt(await strike('hero', 'Shortbow', { weapon: undefined, spell: { name: 'Test Thorn' } }), 'applied'))).toEqual([]);
  });

  it('pulls where its feature\'s mapping says so', async () => {
    const key = { kind: 'feat', owner: '*', name: 'test tug' };
    await prisma.featureMapping.create({ data: { ...key, mapping: { pulls: true } } });
    try {
      await sheet({ featuresAndTraits: [effect('Test Tug', { action: { push: 5 } })] });
      await place({ guard: { position: { x: 2, y: 0 } } });
      expect(followUps(await eventAt(await strike('hero', 'Club'), 'applied'))).toMatchObject([{ result: 'takes', push: 5, pull: true }]);
      await quiet();
      expect((await tokenNow('guard')).position).toEqual({ x: 2, y: 1 });
    } finally {
      await prisma.featureMapping.deleteMany({ where: key });
    }
  });

  it('spares a creature more than one size larger than its holder', async () => {
    const push = { featuresAndTraits: [effect('Test Bash', { maxSize: 'oneLarger', action: { push: 5 } })] };
    await sheet({ ...push, race: 'Human' });
    await place({ guard: { statBlock: { ...WEAK, creatureType: 'Large giant' } } });
    expect(followUps(await eventAt(await strike('hero', 'Club'), 'applied'))).toMatchObject([{ result: 'takes' }]);
    await sheet({ ...push, race: 'Lightfoot Halfling' });
    expect(followUps(await eventAt(await strike('hero', 'Club'), 'applied'))).toMatchObject([{ result: 'notFor' }]);
  });
});

describe('a follow-up that costs a use of another feature (Stunning Strike)', () => {
  type Offer = { id: string; eventId?: string; text: string; options?: Array<{ name: string }> };
  const monk = (used: number) => ({ classes: [{ name: 'Monk', level: 5 }], featuresAndTraits: [{ name: 'Ki', pool: { max: { class: 'monk', fromLevel: 2 }, used, recharge: 'short' } }] });
  const used = async () => ((await heroNow()) as unknown as { featuresAndTraits: Array<{ pool: { used: number } }> }).featuresAndTraits[0].pool.used;
  const fist = (over: object = {}) => strike('hero', 'Unarmed Strike', { weaponAttack: { range: 5 }, ...over }, 'alice');
  const cards = (who: Who, id: string) => heard[who].flatMap(([e, p]) => (e === 'reaction.offer' && (p as Offer).eventId === id ? [p as Offer] : []));
  const card = (id: string) => until(() => cards('alice', id)[0], 'the card');
  const answer = (offer: Offer, choice: 'use' | 'skip') => ask('reaction.resolve', { id: offer.id, choice }, 'alice');
  beforeEach(async () => {
    await sheet(monk(4));
    setState(campaignId, { active: true, round: 1, currentTokenId: 'hero', combatants: [combatant('hero', heroId), combatant('guard')] });
  });

  it('is offered to the attacker, pays once on a yes, however often it is said, and stuns until the end of the monk\'s next turn', async () => {
    const id = await fist();
    const offer = await card(id);
    expect(offer).toMatchObject({ text: 'You hit Guard: Stunning Strike for 1 Ki?', options: [{ name: 'Stunning Strike (1 Ki)' }] });
    expect(cards('bob', id)).toEqual([]);
    expect([await used(), await rows(), await saveRolls()]).toEqual([4, [], []]);
    const answers = await Promise.all([1, 2].map(() => answer(offer, 'use')));
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    const event = await eventAt(id, 'resolved');
    expect(event).toMatchObject({ offered: [{ name: 'Stunning Strike', spent: true }], targets: [{ followUps: [{ name: 'Stunning Strike', result: 'takes', save: { ability: 'con', dc: 11 } }] }] });
    expect(await used()).toBe(5);
    expect(await ask('combat.apply', { eventId: id })).toMatchObject({ ok: true });
    expect((await tokenNow('guard')).conditions).toEqual(['Stunned']);
    const turn = (prev: string, next: string, roundWrapped = false) => onTurnChange(getSocketInstance(), campaignId, { prev, next, roundWrapped });
    await turn('hero', 'guard');
    await turn('guard', 'hero', true);
    expect(await rows()).toHaveLength(1);
    await turn('hero', 'guard');
    expect([await rows(), (await tokenNow('guard')).conditions]).toEqual([[], []]);
    // The last point is spent: nothing to offer.
    const next = await fist();
    await eventAt(next, 'resolved');
    expect(cards('alice', next)).toEqual([]);
    expect(JSON.stringify(heard.bob)).not.toMatch(/Stunning|offered|followUp/);
  });

  it('opens a bonus action attack for a feature that waits for its points to be spent, on a yes alone', async () => {
    const plain = monk(0);
    await sheet({ ...plain, featuresAndTraits: [...plain.featuresAndTraits, { name: 'Test Flow', effects: [{ name: 'Test Flow', source: { kind: 'feature', name: 'Test Flow' }, modifiers: [{ kind: 'bonusAttack', hook: { on: 'spend', from: 'Ki', unlock: { do: 'attack', with: [{ kind: 'unarmed' }] } } }] }] }] });
    const opened = () => getState(campaignId).combatants.find((c) => c.tokenId === 'hero')?.economy?.events?.map((e) => e.on);
    const no = await fist();
    await answer(await card(no), 'skip');
    expect(opened()).toBeUndefined();
    const yes = await fist();
    expect(await answer(await card(yes), 'use')).toMatchObject({ ok: true });
    await until(() => opened(), 'what the points opened');
    expect(opened()).toEqual([['spend']]);
  });

  it('costs and does nothing on a no, or where the DM resolves the event at once', async () => {
    const no = await fist();
    expect(await answer(await card(no), 'skip')).toMatchObject({ ok: true });
    const resolved = await fist();
    await card(resolved);
    expect(await ask('combat.resolve', { eventId: resolved })).toMatchObject({ ok: true });
    for (const id of [no, resolved]) expect((await eventAt(id, 'resolved')).targets[0].followUps).toBeUndefined();
    expect([await used(), await saveRolls()]).toEqual([4, []]);
  });

  it('brings no event back that was deleted while its price was charged, and then costs nothing', async () => {
    const id = await fist();
    const offer = await card(id);
    const { takeNamedCost } = featureSpend;
    const paying = jest.spyOn(featureSpend, 'takeNamedCost').mockImplementationOnce(async (...args) => {
      await prisma.combatEvent.deleteMany({ where: { id } });
      return takeNamedCost(...args);
    });
    try {
      expect(await answer(offer, 'use')).toMatchObject({ ok: false });
      expect([await prisma.combatEvent.count({ where: { id } }), await used()]).toEqual([0, 4]);
    } finally {
      paying.mockRestore();
    }
  });

  it('costs nothing for a target the hit kills', async () => {
    await place({ guard: { hp: hp(1, 20) } });
    const id = await fist();
    expect(await answer(await card(id), 'use')).toMatchObject({ ok: true });
    expect((await eventAt(id, 'resolved')).targets[0].followUps).toBeUndefined();
    expect(await used()).toBe(4);
  });

  it.each(['auto', 'suggest'])('outside a fight is said to the DM, not offered, and costs nothing (%s)', async (effects) => {
    clearState(campaignId);
    await automation({ effects });
    const id = await fist();
    expect(followUps(await eventAt(id, 'resolved'))).toMatchObject([{ name: 'Stunning Strike', result: 'byHand', notes: ['Not offered: no fight is running. Ask the attacker, and spend 1 Ki by hand.', 'Costs 1 Ki'] }]);
    expect([cards('alice', id), await used(), await saveRolls()]).toEqual([[], 4, []]);
    await sheet(monk(5));
    expect((await eventAt(await fist(), 'resolved')).targets[0].followUps).toBeUndefined();
  });

  it('is offered on a melee weapon hit alone, and only said where effects are kept by hand', async () => {
    const shot = await fist({ weaponAttack: { range: 80 } });
    expect((await eventAt(shot, 'resolved')).targets[0].followUps).toBeUndefined();
    await automation({ effects: 'manual' });
    const byHand = await fist();
    expect(followUps(await eventAt(byHand, 'resolved'))).toMatchObject([{ name: 'Stunning Strike', result: 'byHand', notes: ['Costs 1 Ki'] }]);
    expect([cards('alice', shot), cards('alice', byHand), await used()]).toEqual([[], [], 4]);
  });
});

describe('a follow-up of which the attacker picks one (Open Hand Technique)', () => {
  type Offer = { id: string; eventId?: string; text: string; options?: Array<{ key: string; name: string }> };
  const OPTIONS = ['Prone', 'Push 15 ft', 'No reactions'];
  const cards = (who: Who, id: string) => heard[who].flatMap(([e, p]) => (e === 'reaction.offer' && (p as Offer).eventId === id ? [p as Offer] : []));
  /** The Attack action first, as Flurry of Blows comes after it. */
  const fight = () => setState(campaignId, {
    active: true, round: 1, currentTokenId: 'hero',
    combatants: [{ ...combatant('hero', heroId), economy: { action: true, bonus: false, reaction: false, movementFt: 0, counted: [{ id: 'first', took: 'attack', attack: true, monk: true }] } }, combatant('guard')],
  });
  const flurry = (over: object = {}) => strike('hero', 'Unarmed Strike', { weaponAttack: { range: 5 }, bonus: 'flurry', ...over }, 'alice');
  const pick = async (id: string, option?: string, choice: 'use' | 'skip' = 'use') => {
    const offer = await until(() => cards('alice', id)[0], 'the card');
    return { offer, answer: await ask('reaction.resolve', { id: offer.id, choice, ...(option && { option }) }, 'alice') };
  };
  /** Picked, resolved and applied by the DM. */
  const applied = async (option: string) => {
    const id = await flurry();
    expect((await pick(id, option)).answer).toMatchObject({ ok: true });
    await eventAt(id, 'resolved');
    expect(await ask('combat.apply', { eventId: id })).toMatchObject({ ok: true });
    return eventAt(id, 'applied');
  };
  beforeEach(async () => {
    await sheet({ classes: [{ name: 'Monk', level: 4, subclass: 'Way of the Open Hand' }], featuresAndTraits: [{ name: 'Open Hand Technique' }] });
    fight();
  });

  it('offers the three on one card, to the attacker alone, and does nothing before one is picked', async () => {
    const id = await flurry();
    const offer = await until(() => cards('alice', id)[0], 'the card');
    expect(offer).toMatchObject({ text: 'You hit Guard: Open Hand Technique?', options: OPTIONS.map((name) => ({ key: name, name })) });
    expect([cards('bob', id), await rows(), await saveRolls()]).toEqual([[], [], []]);
    // One of several, or none: not all, and nothing made up.
    for (const option of [undefined, 'Stunned']) expect(await ask('reaction.resolve', { id: offer.id, choice: 'use', ...(option && { option }) }, 'alice')).toMatchObject({ ok: false });
    expect(await ask('reaction.resolve', { id: offer.id, choice: 'use', option: 'Prone' }, 'alice')).toMatchObject({ ok: true });
    const event = await eventAt(id, 'resolved');
    expect(event.offered).toEqual([{ name: 'Open Hand Technique', spent: true, option: 'Prone' }]);
    // The ki save DC: 8 + 3 + 0.
    expect(followUps(event)).toMatchObject([{ name: 'Open Hand Technique', result: 'takes', save: { ability: 'dex', dc: 11 } }]);
    expect(cards('alice', id)).toHaveLength(1);
    await ask('combat.apply', { eventId: id });
    await eventAt(id, 'applied');
    expect((await tokenNow('guard')).conditions).toEqual(['Prone']);
    expect(JSON.stringify(heard.bob)).not.toMatch(/Open Hand|offered|followUp|bonusAttack/);
  });

  it('pushes 15 feet away, once, and tells the players no feature; a passed save moves nobody', async () => {
    await place({ hero: { position: { x: 1, y: 2 } }, guard: { position: { x: 2, y: 2 } } });
    const event = await applied('Push 15 ft');
    expect(followUps(event)).toMatchObject([{ result: 'takes', push: 15, save: { ability: 'str', dc: 11 } }]);
    expect(event.targets[0].consequences).toEqual([{ kind: 'moved', feet: 15, status: 'applied', followUp: 0 }]);
    expect((await tokenNow('guard')).position).toEqual({ x: 5, y: 2 });
    await ask('combat.apply', { eventId: event.id });
    expect((await tokenNow('guard')).position).toEqual({ x: 5, y: 2 });
    expect(JSON.stringify(heard.bob)).not.toContain('Open Hand');

    fight();
    await place({ hero: { position: { x: 1, y: 2 } }, guard: { position: { x: 2, y: 2 }, statBlock: { ...WEAK, savingThrows: saves(50) } } });
    expect(followUps(await applied('Push 15 ft'))).toMatchObject([{ result: 'saved' }]);
    expect((await tokenNow('guard')).position).toEqual({ x: 2, y: 2 });
  });

  it('says how far it went where something stops it', async () => {
    await place({ hero: { position: { x: 6, y: 2 } }, guard: { position: { x: 7, y: 2 } } });
    expect((await applied('Push 15 ft')).targets[0].consequences).toEqual([{ kind: 'moved', feet: 10, status: 'applied', followUp: 0 }]);
    expect((await tokenNow('guard')).position).toEqual({ x: 9, y: 2 });
  });

  it('takes the reactions without a save, until the end of the monk\'s next turn', async () => {
    await applied('No reactions');
    expect(await saveRolls()).toEqual([]);
    expect(await rows()).toMatchObject([{ targetTokenId: 'guard', effect: { name: 'No reactions', modifiers: [{ kind: 'noReactions' }] } }]);
    const turn = (prev: string, next: string, roundWrapped = false) => onTurnChange(getSocketInstance(), campaignId, { prev, next, roundWrapped });
    await turn('hero', 'guard');
    await turn('guard', 'hero', true);
    expect(await rows()).toHaveLength(1);
    await turn('hero', 'guard');
    expect(await rows()).toEqual([]);
  });

  it('is not offered on another hit, nor without the feature, and does nothing on a no', async () => {
    const plain = await strike('hero', 'Unarmed Strike', { weaponAttack: { range: 5 } }, 'alice');
    expect((await eventAt(plain, 'resolved')).targets[0].followUps).toBeUndefined();
    const no = await flurry();
    expect((await pick(no, undefined, 'skip')).answer).toMatchObject({ ok: true });
    expect((await eventAt(no, 'resolved')).targets[0].followUps).toBeUndefined();
    await sheet({ classes: [{ name: 'Monk', level: 4 }] });
    fight();
    const without = await flurry();
    expect((await eventAt(without, 'resolved')).targets[0].followUps).toBeUndefined();
    expect([cards('alice', plain), cards('alice', without)]).toEqual([[], []]);
  });

  it('is said to the DM where effects are kept by hand or no fight runs', async () => {
    await automation({ effects: 'manual' });
    expect(followUps(await eventAt(await flurry(), 'resolved')).map((f) => [f.result, f.does])).toEqual([
      ['byHand', 'Dexterity saving throw, DC 11: prone'], ['byHand', 'Strength saving throw, DC 11: pushed 15 feet away'], ['byHand', 'no reactions until the end of the attacker\'s next turn'],
    ]);
    await automation({});
    clearState(campaignId);
    expect(followUps(await eventAt(await flurry(), 'resolved'))).toMatchObject(OPTIONS.map(() => ({ result: 'byHand', notes: ['Not offered: no fight is running. Ask the attacker which one.'] })));
    expect(await rows()).toEqual([]);
  });
});

describe('an attacker that ignores a resistance', () => {
  it('deals its full damage to a creature and a character, by attack and by spell', async () => {
    const pierce = { name: 'Test Pierce', source: { kind: 'manual', name: 'Test Pierce' }, modifiers: [{ kind: 'defensePierce', damage: ['fire'], pierce: 'ignoreResistance' }] };
    await place({ guard: { statBlock: { ...WEAK, damageResistances: 'fire' } } });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: ids.gm, effect: toJson({ name: 'Ward', source: { kind: 'manual', name: 'Ward' }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] }) } });
    const damage = { expression: '10', parts: [{ expression: '10', type: 'fire' }] };
    const taken = async (over: object) => (await eventAt(await strike('ghoul', 'Bite', { damage, ...over }), 'applied')).targets[0].damage!.amount;
    const spell = async () => {
      const { eventId } = await ask('combat.request', { kind: 'save', mapId, actorTokenId: 'ghoul', targetTokenIds: ['guard'], ability: 'dex', dc: 15, damage, spell: { name: 'Burning Hands', slotLevel: 1 } });
      return (await eventAt(eventId!, 'applied')).targets[0].damage!.amount;
    };
    expect([await taken({}), await taken({ targetTokenId: 'hero' }), await spell()]).toEqual([5, 5, 5]);
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'ghoul', appliedById: ids.gm, effect: toJson(pierce) } });
    const before = (await tokenNow('guard')).hp!.current;
    expect([await taken({}), await taken({ targetTokenId: 'hero' }), await spell()]).toEqual([10, 10, 10]);
    expect((await tokenNow('guard')).hp!.current).toBe(before - 20);
  });

  it('for its spells alone, whose dice then count as at least so much', async () => {
    const pierce = { name: 'Test Pierce', source: { kind: 'manual', name: 'Test Pierce' }, modifiers: [{ kind: 'defensePierce', damage: ['fire'], pierce: 'ignoreResistance', spell: true, leastDie: 4 }] };
    await place({ guard: { statBlock: { ...WEAK, damageResistances: 'fire' } } });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'ghoul', appliedById: ids.gm, effect: toJson(pierce) } });
    expect((await eventAt(await strike('ghoul', 'Bite', { damage: { expression: '10', parts: [{ expression: '10', type: 'fire' }] } }), 'applied')).targets[0].damage!.amount).toBe(5);
    const { eventId } = await ask('combat.request', {
      kind: 'save', mapId, actorTokenId: 'ghoul', targetTokenIds: ['guard'], ability: 'dex', dc: 15, spell: { name: 'Burning Hands', slotLevel: 1 },
      damage: { expression: '10d4+1', parts: [{ expression: '10d4+1', type: 'fire' }] },
    });
    expect((await eventAt(eventId!, 'applied')).targets[0].damage!.amount).toBe(41);
  });
});

it('armor that takes a number off a weapon hit does so for an attack, not for a spell or a magic weapon', async () => {
  await place({ guard: { statBlock: WEAK } });
  await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'guard', appliedById: ids.gm, effect: toJson({ name: 'Test Armor', source: { kind: 'manual', name: 'Test Armor' }, modifiers: [{ kind: 'weaponHitReduce', amount: 3, damage: ['piercing'] }] }) } });
  const taken = async (over: object = {}) => (await eventAt(await strike('ghoul', 'Bite', { damage: { expression: '10', parts: [{ expression: '10', type: 'piercing' }] }, ...over }), 'applied')).targets[0].damage!.amount;
  expect([await taken(), await taken({ traits: { magical: true } }), await taken({ weapon: undefined, spell: { name: 'Test Thorns', slotLevel: 1 } })]).toEqual([7, 10, 10]);
});

it('a weapon whose dice are rolled twice does so once a turn, never its rider dice and never a spell', async () => {
  await place({ guard: { statBlock: { ...WEAK, hitPoints: 500 } } });
  await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'ghoul', appliedById: ids.gm, effect: toJson({ name: 'Test Fury', source: { kind: 'manual', name: 'Test Fury' }, modifiers: [{ kind: 'weaponDiceTwice' }] }) } });
  const turn = (turnId: string) => setState(campaignId, { active: true, round: 1, currentTokenId: 'ghoul', turnId, combatants: [combatant('ghoul'), combatant('guard')] });
  // Each die shows more than the one before it, so a second roll always counts.
  const again = async (over: object = {}) => {
    let n = 0;
    const spy = jest.spyOn(Math, 'random').mockImplementation(() => (n++ % 90) / 100);
    const event = await eventAt(await strike('ghoul', 'Bite', { damage: { expression: '1d100+1d100', parts: [{ expression: '1d100', type: 'piercing' }, { expression: '1d100', type: 'fire' }], weapon: true }, ...over }), 'applied');
    spy.mockRestore();
    const rolls = ((await prisma.diceRoll.findFirst({ where: { campaignId, id: event.damage!.rollId! } }))!.breakdown as { rolls: Array<{ rerolls?: unknown[] }> }).rolls.filter((r) => 'results' in r);
    return rolls.map((r) => r.rerolls?.length ?? 0);
  };
  turn('t1');
  expect([await again(), await again()]).toEqual([[1, 0], [0, 0]]);
  turn('t2');
  expect(await again({ weapon: undefined, spell: { name: 'Test Thorns', slotLevel: 1 } })).toEqual([0, 0]);
  expect(await again()).toEqual([1, 0]);
  // Damage thrown at the table: the app rolled nothing twice, so the use is still there for the turn's next hit.
  turn('t3');
  const typed = await strike('ghoul', 'Bite', { roll: { expression: '1d20+29', settled: true }, typed: [15], damage: { expression: '1d8', parts: [{ expression: '1d8', type: 'piercing' }], weapon: true } });
  await until(() => last(typed)?.awaitsDamage, 'the typed hit waiting for its damage');
  expect(await ask('combat.damage', { eventId: typed, additions: [], typed: [5] })).toEqual({ ok: true });
  expect((await eventAt(typed, 'applied')).damage).toMatchObject({ total: 5 });
  expect(await again()).toEqual([1, 0]);
});

describe('a rage whose bearer drops to 0 hit points', () => {
  const rage = (hidden = false) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: ids.gm, hidden, remainingRounds: 10, effect: toJson({ name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [{ kind: 'resist', damage: ['slashing'], level: 'resistance' }], duration: { rounds: 10 } }) } });
  const change = (delta: number) => sockets.gm.timeout(10000).emitWithAck('character.hp.update', { characterId: heroId, delta });
  const said = (who: Who) => heard[who].flatMap(([e, p]) => (e === 'effect.hook' ? [(p as { text: string }).text] : []));

  it('is over at that moment, on the table and on the sheet, and does not come back with healing', async () => {
    await sheet({ activeEffects: [{ id: 'r', name: 'Rage' }, { id: 'b', name: 'Bless' }] });
    await rage();
    await change(-20);
    expect(await rows()).toHaveLength(1);
    await change(-40);
    await change(5);
    await until(() => said('alice').includes('Rage: is over: its holder fell unconscious'), 'the notice');
    expect(await rows()).toEqual([]);
    expect(await heroNow()).toMatchObject({ hp: { current: 5 }, activeEffects: [{ id: 'b', name: 'Bless' }] });
    expect(said('alice')).toHaveLength(1);
    expect(said('bob')).toEqual([]);
  });

  it('that the player wrote with modifiers of its own stays on the sheet, and they are told to take it off', async () => {
    const own = { id: 'r', name: 'Rage', modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] };
    await sheet({ activeEffects: [own] });
    await change(-60);
    await until(() => said('alice').some((t) => /^Rage: is over.*take it off by hand$/.test(t)), 'the notice');
    expect((await heroNow()).activeEffects).toEqual([own]);
  });

  it('ends by a hit as well, and says nothing of one the DM hides', async () => {
    await sheet({ hp: { maximum: 60, current: 1, temporary: 0 } });
    await rage(true);
    await eventAt(await strike('ghoul', 'Bite', { targetTokenId: 'hero', damage: { expression: '5' } }), 'applied');
    await until(() => said('gm').some((t) => t.startsWith('Rage: is over')), 'the notice');
    expect((await rows()).filter((r) => (r.effect as { name: string }).name === 'Rage')).toEqual([]);
    expect(said('alice')).toEqual([]);
  });
});


describe('a creature marked by another', () => {
  const mark = (over: object = {}, modifiers: object[] = [{ kind: 'halfToOthers' }]) => prisma.activeEffect.create({ data: {
    campaignId, targetTokenId: 'ghoul', sourceTokenId: 'bobs', sourceCharacterId: bobId, appliedById: ids.gm, ...over,
    effect: toJson({ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers }),
  } });
  const ten = { damage: { expression: '10', parts: [{ expression: '10', type: 'slashing' }] } };
  const taken = async (over: object = {}, actor = 'ghoul') => (await eventAt(await strike(actor, 'Bite', { ...ten, ...over }), 'applied')).targets[0].damage!;

  it('deals half to others than who marked it, not to them, and only by an attack\'s hit', async () => {
    await mark();
    expect((await taken()).amount).toBe(5);
    expect((await taken({ targetTokenId: 'bobs' })).amount).toBe(10);
    // Another creature's hits are whole.
    expect((await taken({}, 'wolf')).amount).toBe(10);
    // A mark put on by hand names nobody: nothing is halved.
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { sourceTokenId: null, sourceCharacterId: null } });
    expect((await taken()).amount).toBe(10);
  });

  it('halves once beside another resistance', async () => {
    await mark();
    await place({ guard: { statBlock: { ...WEAK, damageResistances: 'slashing' } } });
    expect((await taken()).amount).toBe(5);
  });

  it('names a mark the DM hides, one on an unseen attacker and one from an unseen creature to the DM alone', async () => {
    const reads = (who: Who) => JSON.stringify(heard[who]).includes('Test Ward');
    for (const [over, places] of [[{ hidden: true }, {}], [{}, { ghoul: { visible: false } }], [{ sourceTokenId: 'wolf', sourceCharacterId: null }, { wolf: { visible: false } }]] as Array<[object, Record<string, object>]>) {
      for (const targetTokenId of ['hero', 'guard']) {
        await prisma.activeEffect.deleteMany({ where: { campaignId } });
        await place(places);
        await mark(over);
        for (const who of WHO) heard[who] = [];
        expect((await taken({ targetTokenId })).amount).toBe(5);
        await quiet();
        expect([reads('gm'), reads('alice'), reads('bob')]).toEqual([true, false, false]);
      }
    }
  });
});

describe('a mark that the next hit of an ally uses up', () => {
  const NEXT = [{ kind: 'nextHitTaken', damage: { count: 7, sides: 6 }, type: 'psychic' }];
  const curse = (over: object = {}) => prisma.activeEffect.create({ data: {
    campaignId, targetTokenId: 'ghoul', sourceTokenId: 'bobs', sourceCharacterId: bobId, appliedById: ids.gm, ...over,
    effect: toJson({ name: 'Test Doom', source: { kind: 'feature', name: 'Test Doom' }, modifiers: NEXT }),
  } });
  const psychic = (e: CombatEvent) => e.damage?.parts.find((p) => p.type === 'psychic')?.amount;
  const at = (over: object = {}, actor = 'guard') => strike(actor, 'Club', { targetTokenId: 'ghoul', ...over });
  const landed = async (over: object = {}, actor = 'guard') => eventAt(await at(over, actor), 'applied');
  beforeEach(() => place({ ghoul: { hp: hp(400) } }));

  it('adds its dice to that hit and is gone: not by a miss, who made it or the other side', async () => {
    await curse();
    expect(psychic(await landed({ roll: { expression: '1d1+1', settled: true } }))).toBeUndefined();
    expect(psychic(await landed({}, 'bobs'))).toBeUndefined();
    expect(psychic(await landed({}, 'wolf'))).toBeUndefined();
    expect(await rows()).toHaveLength(1);
    const event = await landed();
    expect(psychic(event)).toBeGreaterThanOrEqual(7);
    expect(followUps(event)).toMatchObject([{ name: 'Test Doom', result: 'takes' }]);
    expect(await rows()).toEqual([]);
    expect(psychic(await landed())).toBeUndefined();
  });

  it('is used by one of two hits at once', async () => {
    await curse();
    const both = await Promise.all((await Promise.all([at(), at({}, 'hero')])).map((id) => eventAt(id, 'applied')));
    expect(both.filter((e) => psychic(e) !== undefined)).toHaveLength(1);
  });

  it('doubles its dice on a critical hit', async () => {
    await curse();
    await place({ ghoul: { hp: hp(400), conditions: ['Paralyzed'] } });
    expect(psychic(await landed({ autoCrit: true }))).toBeGreaterThanOrEqual(14);
  });

  it('is said to the DM alone, and stays, where effects are by hand', async () => {
    await automation({ effects: 'manual' });
    await curse();
    const event = await eventAt(await at(), 'resolved');
    expect(followUps(event)).toMatchObject([{ name: 'Test Doom', result: 'byHand' }]);
    expect(psychic(event)).toBeUndefined();
    expect(await rows()).toHaveLength(1);
  });

  it('is not used on a creature the hit itself kills, nor by one whose maker is on no map', async () => {
    await curse({ sourceTokenId: 'gone', sourceCharacterId: null });
    expect(psychic(await landed())).toBeUndefined();
    expect(await rows()).toHaveLength(1);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await curse();
    await place({ ghoul: { hp: hp(1) } });
    expect(psychic(await landed())).toBeUndefined();
  });

  it.each([{ playerResults: 'apply' }, { playerResults: 'wait' }])('tells no player its name, damage type or share where the DM hides it (%o)', async (rules) => {
    await automation(rules);
    await curse({ hidden: true });
    for (const who of WHO) heard[who] = [];
    const id = await strike('hero', 'Club', { targetTokenId: 'ghoul' }, 'alice');
    await eventAt(id, rules.playerResults === 'apply' ? 'applied' : 'resolved');
    await quiet();
    const reads = (who: Who, what: string) => JSON.stringify(heard[who]).includes(what);
    for (const what of ['Test Doom', 'psychic']) expect([what, reads('gm', what), reads('alice', what), reads('bob', what)]).toEqual([what, true, false, false]);
    const whole = last(id)!.damage!;
    expect(whole.parts).toHaveLength(2);
    for (const who of ['alice', 'bob'] as const) expect(last(id, who)!.damage).toMatchObject({ total: whole.total, parts: [{ amount: whole.total, type: null }] });
  });
});

describe('a mark that doubles the next hit, whoever makes it', () => {
  const mark = (over: object = {}, effect: object = {}) => prisma.activeEffect.create({ data: {
    campaignId, targetTokenId: 'ghoul', sourceTokenId: 'bobs', sourceCharacterId: bobId, appliedById: ids.gm, ...over,
    effect: toJson({ name: 'Test Opening', source: { kind: 'feature', name: 'Test Opening' }, modifiers: [{ kind: 'nextHitDoubled' }], ...effect }),
  } });
  const ten = { targetTokenId: 'ghoul', damage: { expression: '10', parts: [{ expression: '10', type: 'slashing' }] } };
  const at = (actor: string, over: object = {}) => strike(actor, 'Club', { ...ten, ...over });
  const taken = async (actor: string, over: object = {}) => (await eventAt(await at(actor, over), 'applied')).targets[0].damage?.amount;
  beforeEach(() => place({ ghoul: { hp: hp(400) } }));

  it.each(['guard', 'bobs', 'wolf'])('doubles the hit of %s, and is gone with it, not with a miss', async (actor) => {
    await mark();
    expect(await taken(actor, { roll: { expression: '1d1+1', settled: true } })).toBeUndefined();
    expect(await rows()).toHaveLength(1);
    expect([await taken(actor), (await rows()).length, await taken(actor)]).toEqual([20, 0, 10]);
  });

  it('is a vulnerability: no more with one of its own, and half of it against a resistance', async () => {
    await mark();
    await place({ ghoul: { hp: hp(400), statBlock: { ...WEAK, damageVulnerabilities: 'slashing' } } });
    expect(await taken('guard')).toBe(20);
    await mark();
    await place({ ghoul: { hp: hp(400), statBlock: { ...WEAK, damageResistances: 'slashing' } } });
    expect(await taken('guard', { damage: { expression: '11', parts: [{ expression: '11', type: 'slashing' }] } })).toBe(10);
  });

  it('doubles a hit on a player character too', async () => {
    await mark({ targetTokenId: null, targetCharacterId: bobId, sourceTokenId: 'guard', sourceCharacterId: null });
    const four = { targetTokenId: 'bobs', damage: { expression: '2', parts: [{ expression: '2', type: 'slashing' }] } };
    expect([await taken('guard', four), (await rows()).length, await taken('guard', four)]).toEqual([4, 0, 2]);
  });

  it('counts for the first applied of two hits that wait for the DM, and a hit not applied leaves it', async () => {
    await mark();
    const mine = () => strike('hero', 'Club', ten, 'alice');
    const [one, two] = [await mine(), await mine()];
    expect([(await eventAt(one, 'resolved')).targets[0].damage?.amount, (await eventAt(two, 'resolved')).targets[0].damage?.amount, (await rows()).length]).toEqual([20, 20, 1]);
    for (const eventId of [two, one]) { await ask('combat.apply', { eventId }); await eventAt(eventId, 'applied'); }
    expect([(await eventAt(two, 'applied')).targets[0].damage?.amount, (await eventAt(one, 'applied')).targets[0].damage?.amount]).toEqual([20, 10]);
  });

  it('comes back with the hit taken back, for the next one, and goes again with it', async () => {
    await mark();
    const eventId = await at('guard');
    await eventAt(eventId, 'applied');
    const stands = async () => [(await tokenNow('ghoul')).hp!.current, (await rows()).length];
    expect(await stands()).toEqual([380, 0]);
    expect(await ask('combat.undo', { eventId })).toEqual({ ok: true });
    expect(await stands()).toEqual([400, 1]);
    expect(await ask('combat.undo', { eventId, again: true })).toEqual({ ok: true });
    expect(await stands()).toEqual([380, 0]);
    expect(await ask('combat.undo', { eventId })).toEqual({ ok: true });
    expect([await taken('bobs'), (await rows()).length]).toEqual([20, 0]);
  });

  it('is said to the DM alone, and stays, where effects are by hand', async () => {
    await automation({ effects: 'manual' });
    await mark();
    const event = await eventAt(await at('guard'), 'resolved');
    expect([followUps(event), event.targets[0].damage?.amount, (await rows()).length]).toMatchObject([[{ name: 'Test Opening', result: 'byHand' }], 10, 1]);
  });

  it('comes with a hit by a feature of the sheet, not for that hit itself', async () => {
    await sheet({ featuresAndTraits: [{ name: 'Test Opening', effects: [{ name: 'Test Opening', source: { kind: 'feature', name: 'Test Opening' }, modifiers: [],
      trigger: { on: 'hit', weaponAttack: true, duration: { rounds: 2 }, hooks: [{ at: 'turnEnd', of: 'source', action: { end: true } }], action: { modifiers: [{ kind: 'nextHitDoubled' }] } } }] }] });
    expect(await taken('hero')).toBe(10);
    expect((await rows()).map((r) => (r.effect as { name: string }).name)).toEqual(['Next hit doubled']);
    expect(await taken('guard')).toBe(20);
  });
});

describe('a trigger of one turn or of the first round', () => {
  const mark = (name: string, more: Partial<Trigger>) => ({ name, effects: [{ name, source: { kind: 'feature', name }, modifiers: [], trigger: { on: 'hit', duration: { rounds: 1 }, action: { modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' }] }, ...more } }] });
  const fight = (turnId: string, round = 1, currentTokenId = 'hero') => setState(campaignId, { active: true, round, turnId, currentTokenId, combatants: [combatant('hero', heroId), combatant('guard')],
    turns: [{ turnId: 'first', tokenId: 'guard', round: 1 }] });
  const names = async () => followUps(await eventAt(await strike('hero', 'Club'), 'applied')).map((f) => f.name);

  it('follows on the holder\'s own turn alone', async () => {
    await sheet({ featuresAndTraits: [mark('Test Own', { ownTurn: true })] });
    fight('o1');
    expect(await names()).toEqual(['Test Own']);
    fight('o2', 1, 'guard');
    expect(await names()).toEqual([]);
  });

  it('follows the first hit of the first round alone, once a fight', async () => {
    await sheet({ featuresAndTraits: [mark('Test Ambush', { firstRound: true })] });
    fight('r2', 2);
    expect(await names()).toEqual([]);
    fight('r1');
    expect(await names()).toEqual(['Test Ambush']);
    fight('r1b');
    expect(await names()).toEqual([]);
  });

  it('knows no first round outside a fight', async () => {
    await sheet({ featuresAndTraits: [mark('Test Ambush', { firstRound: true }), mark('Test Own', { ownTurn: true })] });
    expect(await names()).toEqual(['Test Own']);
  });
});
