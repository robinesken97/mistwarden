// Added for Mistwarden on 2026-12-25.
/**
 * The traits of a stat block in the rolls the server makes (utils/rules/creatureTraits.ts), end to end over real sockets:
 * Magic Resistance in a combat event's save, Pack Tactics in its attack, Undead Fortitude where damage lands. The save
 * bonuses are out of any die's reach, so a save here always passes or always fails.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { clearState, getState, setState, type CombatState } from '../initiativeState';
import { healToken } from '../handlers/damage';
import { onCreatureTurn, restCreatures } from '../../services/creatureCombat';
import { recklessEffect } from '../../utils/rules/effects/attacks';
import { bestSaveAbility, saveRoller, saveTags } from '../../services/effectClock';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, aliceId: string, campaignId: string, mapId: string, druidId: string, creatureId: string;
let gm: ClientSocket, alice: ClientSocket;
const heard = { gm: [] as Array<[string, unknown]>, alice: [] as Array<[string, unknown]> };

const traits = (...names: string[]) => names.map((name) => ({ name, description: 'SRD 5.1' }));
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null as string | null };
const hp = (current: number, max = current) => ({ current, max, temp: 0 });
const tokens = () => [
  { ...base, id: 'mage', name: 'Mage', position: { x: 8, y: 8 }, hp: hp(500), statBlock: { ac: 10, savingThrows: { dex: 0, wis: 1 }, traits: traits('Magic Resistance') } },
  { ...base, id: 'wolf', name: 'Wolf', position: { x: 1, y: 1 }, hp: hp(11), statBlock: { ac: 13, traits: traits('Pack Tactics') } },
  { ...base, id: 'packmate', name: 'Packmate', position: { x: 3, y: 1 }, hp: hp(11), statBlock: { ac: 13 } },
  { ...base, id: 'prey', name: 'Prey', position: { x: 2, y: 1 }, disposition: 'friendly', hp: hp(500), statBlock: { ac: 10 } },
  { ...base, id: 'zombie', name: 'Zombie', position: { x: 8, y: 1 }, hp: hp(10, 22), statBlock: { ac: 8, savingThrows: { con: 200, dex: -50 }, traits: traits('Undead Fortitude') } },
];
const place = (changes: Record<string, object> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...changes[t.id] }))) } });
const automation = (rules: object) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', ...rules } } });

type Answer = { ok: boolean; error?: string; eventId?: string; hp?: { current: number }; amount?: number };
const ask = async (event: string, payload: unknown, who = gm): Promise<Answer> => {
  const answer = await who.timeout(10000).emitWithAck(event, payload) as Answer;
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
const eventAt = (id: string, stage: string) => until(() => heard.gm.flatMap(([e, p]) => (e === 'combat.event' && (p as CombatEvent).id === id && (p as CombatEvent).stage === stage ? [p as CombatEvent] : [])).at(-1), `${stage} of ${id}`);
const hpOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.hp!.current;
const rolls = (eventId: string, kind: string) => prisma.diceRoll.findMany({ where: { campaignId, combatEventId: eventId, kind } });
const notices = () => heard.gm.flatMap(([e, p]) => (e === 'effect.hook' ? [(p as { text: string }).text] : []));
const d20Of = async (eventId: string, kind: string) => (await rolls(eventId, kind))[0].expression.replace(/\s/g, '').slice(0, 7);

const wildShaped = () => ({
  characterName: 'Dru', class: 'Druid', classes: [{ name: 'Druid', level: 5 }], level: 5, proficiencyBonus: 3, stats: { constitution: { score: 10, modifier: 0 } },
  hp: { maximum: 30, current: 30, temporary: 0, form: { creatureId, name: 'Shape', current: 11, maximum: 11, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', looks: [] } },
});

beforeAll(async () => {
  gmId = (await createTestUser({ email: `traits-gm-${runId}@test.mistwarden.local`, displayName: 'Traits gm' })).id;
  aliceId = (await createTestUser({ email: `traits-alice-${runId}@test.mistwarden.local`, displayName: 'Traits alice' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Traits ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  creatureId = (await prisma.creatureTemplate.create({
    data: { campaignId, name: `Shape ${runId}`, creatureType: 'Medium beast', challengeRating: '1/4', statBlock: toJson({ ac: 13, hpMax: 11, abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, traits: traits('Pack Tactics', 'Magic Resistance') }) },
  })).id;
  druidId = (await prisma.character.create({ data: { userId: aliceId, campaignId, name: 'Dru', gameSystem: 'FIFTH_EDITION', data: toJson(wildShaped()) } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: aliceId, campaignId, role: 'PLAYER', characterIds: [druidId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  alice = await server.connectAndAuth(await server.loginAs(aliceId), campaignId);
  gm.onAny((event: string, payload: unknown) => { heard.gm.push([event, payload]); });
  alice.onAny((event: string, payload: unknown) => { heard.alice.push([event, payload]); });
});

afterAll(async () => {
  gm?.disconnect();
  alice?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, aliceId] } } });
});

beforeEach(async () => {
  await place();
  await automation({});
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  heard.gm = [];
  heard.alice = [];
});

describe('Magic Resistance', () => {
  const { x: anchorX, y: anchorY } = tokenCentre({ position: { x: 8, y: 8 }, size: base.size }, { width: 10, height: 10, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 });
  const area = { shape: 'sphere', anchorX, anchorY, sizeFt: 5 };
  const saveOf = async (extra: object) => {
    const { eventId } = await ask('combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: [], area, ability: 'dex', dc: 15, damage: { expression: '1d1' }, onSuccess: 'half', ...extra });
    return eventAt(eventId!, 'applied');
  };

  it('gives advantage on the save against a spell\'s area, named to the GM', async () => {
    const event = await saveOf({ spell: { name: 'Fireball', slotLevel: 3 } });
    expect(event.targets.map((t) => [t.creature.tokenId, t.byTraits])).toEqual([['mage', ['Magic Resistance']]]);
    expect(await d20Of(event.id, 'save')).toBe('2d20kh1');
  });

  it('gives none against a mundane trap', async () => {
    const event = await saveOf({});
    expect(event.targets.map((t) => [t.creature.tokenId, t.byTraits])).toEqual([['mage', undefined]]);
    expect(await d20Of(event.id, 'save')).toMatch(/^1d20/);
  });

  it('is said not to have been rolled where the player enters a d20 from the table, to the GM alone', async () => {
    await automation({ dice: 'table' });
    await place({ mage: { controlledBy: aliceId } });
    const { eventId } = await ask('combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['mage'], ability: 'dex', dc: 15, spell: { name: 'Fireball', slotLevel: 3 } });
    expect(await ask('combat.save', { eventId, tokenId: 'mage', choice: 'face', face: 9 }, alice)).toMatchObject({ ok: true });
    const [target] = (await eventAt(eventId!, 'applied')).targets;
    expect(target).toMatchObject({ roll: { total: 9 }, traitsNotRolled: ['Magic Resistance'] });
    expect(target.byTraits).toBeUndefined();
    await until(() => heard.alice.some(([e, p]) => e === 'combat.event' && (p as CombatEvent).id === eventId && (p as CombatEvent).stage === 'applied'), 'the player\'s copy');
    expect(JSON.stringify(heard.alice)).not.toMatch(/traitsNotRolled|Magic Resistance/);
  });

  it('counts once beside an effect of its name, and weighs in the best ability', async () => {
    const row = { targetCharacterId: null, targetTokenId: 'mage' };
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'mage', appliedById: gmId, effect: toJson({ name: 'Magic Resistance', source: { kind: 'manual', name: 'Magic Resistance' }, modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsMagic'] }] }) } });
    const roller = await saveRoller(campaignId, row, 'dex', [], true, { vsMagic: true });
    expect(roller!.mode.reasons).toEqual([{ label: 'Magic Resistance', effect: 'adv' }]);
    // Gnome Cunning leaves Dexterity alone: Wisdom at +1 with advantage beats Dexterity at +3.
    await place({ mage: { statBlock: { savingThrows: { dex: 3, wis: 1 }, traits: traits('Gnome Cunning') } } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    expect(await bestSaveAbility(campaignId, row, ['dex', 'wis'], undefined, { vsMagic: true })).toBe('wis');
    expect(await bestSaveAbility(campaignId, row, ['dex', 'wis'])).toBe('dex');
  });

  it('is a character\'s while it wears the form of a stat block with it', async () => {
    const row = { targetCharacterId: druidId, targetTokenId: null };
    expect((await saveRoller(campaignId, row, 'dex', [], true, { vsMagic: true }))).toMatchObject({ mode: { mode: 'advantage' }, traits: ['Magic Resistance'] });
    expect((await saveRoller(campaignId, row, 'dex'))!.mode.mode).toBe('normal');
  });
});

describe('Pack Tactics', () => {
  const bite = async (expression = '1d20+4', extra: { actor?: string; settled?: true; who?: ClientSocket } = {}) => {
    const reply = await ask('combat.request', { kind: 'attack', mapId, actorTokenId: extra.actor ?? 'wolf', targetTokenId: 'prey', roll: { expression, ...(extra.settled && { settled: true }) } }, extra.who);
    expect(reply).toMatchObject({ ok: true });
    return { id: reply.eventId!, d20: (await d20Of(reply.eventId!, 'attack')).replace(/\+.*/, '') };
  };

  it('gives advantage with an able ally beside the target, named to the GM', async () => {
    const { id, d20 } = await bite();
    expect(d20).toBe('2d20kh1');
    expect((await until(() => heard.gm.find(([e, p]) => e === 'combat.event' && (p as CombatEvent).id === id), 'the event'))[1]).toMatchObject({ roll: { mode: 'advantage' }, targets: [{ byTraits: ['Pack Tactics'] }] });
  });

  it.each([
    ['too far off', { position: { x: 5, y: 1 } }], ['incapacitated', { conditions: ['Stunned'] }], ['incapacitated by a condition only the DM sees', { conditions: ['Stunned'], hiddenConditions: ['Stunned'] }],
    ['at 0 hit points', { hp: hp(0, 11) }], ['of the other side', { disposition: 'friendly' }], ['hidden', { visible: false }],
  ])('gives none with the ally %s', async (_name, packmate) => {
    await place({ packmate });
    expect((await bite()).d20).toBe('1d20');
  });

  it('gives none against a creature whose guard waits for a state, only while the state is on; hidden, it counts for the DM\'s attack', async () => {
    const put = (effect: object, hidden = false) => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'prey', appliedById: gmId, hidden, effect: toJson({ source: { kind: 'manual', name: 'Test' }, modifiers: [], ...effect }) } });
    await put({ name: 'Test Guard', modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'noAdv', when: ['state:test-guard'] }] });
    expect((await bite()).d20).toBe('2d20kh1');
    const shown = await put({ name: 'Test Stance', inState: { key: 'test-guard' } });
    expect((await bite()).d20).toBe('1d20');
    await prisma.activeEffect.delete({ where: { id: shown.id } });
    await put({ name: 'Test Stance', inState: { key: 'test-guard' } }, true);
    expect((await bite()).d20).toBe('1d20');
  });

  it('a hidden state changes nothing in a player\'s own attack, and a shown one does', async () => {
    const wolf = { controlledBy: aliceId };
    await place({ wolf, packmate: { controlledBy: aliceId } });
    const put = (effect: object, hidden = false) => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'prey', appliedById: gmId, hidden, effect: toJson({ source: { kind: 'manual', name: 'Test' }, modifiers: [], ...effect }) } });
    await put({ name: 'Test Guard', modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'noAdv', when: ['state:test-guard'] }] });
    const off = (await bite(undefined, { who: alice })).d20;
    expect(off).toBe('2d20kh1');
    const row = await put({ name: 'Test Stance', inState: { key: 'test-guard' } }, true);
    expect((await bite(undefined, { who: alice })).d20).toBe(off);
    await prisma.activeEffect.update({ where: { id: row.id }, data: { hidden: false } });
    expect((await bite(undefined, { who: alice })).d20).toBe('1d20');
  });

  describe('on a player\'s creature, by the DM', () => {
    const lit = (globalIllumination: boolean) => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination } });
    afterEach(() => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, globalIllumination: false } }));

    it('does not count an ally obscured to that player', async () => {
      await place({ prey: { controlledBy: aliceId } });
      expect((await bite()).d20).toBe('2d20kh1');
      await place({ prey: { controlledBy: aliceId }, packmate: { obscured: true } });
      expect((await bite()).d20).toBe('1d20');
      // Nor between the DM's own creatures: the player reads that roll too.
      await place({ packmate: { obscured: true } });
      expect((await bite()).d20).toBe('1d20');
    });

    it('does not count an ally that player does not see in the dark', async () => {
      await place({ prey: { controlledBy: aliceId } });
      await lit(true);
      expect((await bite()).d20).toBe('2d20kh1');
      await lit(false);
      expect((await bite()).d20).toBe('1d20');
    });
  });

  it('does not count an ally that another player who reads the roll is not sent, and tells the DM', async () => {
    const bobId = (await createTestUser({ email: `traits-bob-${runId}@test.mistwarden.local`, displayName: 'Traits bob' })).id;
    await prisma.campaignMembership.create({ data: { userId: bobId, campaignId, role: 'PLAYER', characterIds: [] } });
    await place({ wolf: { controlledBy: aliceId }, packmate: { controlledBy: aliceId }, prey: { controlledBy: bobId } });
    // Between the prey and the packmate.
    const wall = (on: boolean) => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: on, globalIllumination: on, wallSegments: toJson(on ? [{ id: 'w1', x1: 150, y1: 0, x2: 150, y2: 500, type: 'wall' }] : []) } });
    try {
      expect((await bite(undefined, { who: alice })).d20).toBe('2d20kh1');
      await wall(true);
      expect((await bite(undefined, { who: alice })).d20).toBe('1d20');
      await until(() => notices().some((t) => t.startsWith('Pack Tactics: Wolf would have advantage on this attack')), 'the notice');
    } finally {
      await wall(false);
      await prisma.user.delete({ where: { id: bobId } });
    }
  });

  it('cancels a disadvantage, and leaves an advantage and a settled roll as sent', async () => {
    expect((await bite('2d20kl1+4')).d20).toBe('1d20');
    expect((await bite('2d20kh1+4')).d20).toBe('2d20kh1');
    expect((await bite('1d20+4', { settled: true })).d20).toBe('1d20');
  });

  it('is left to the table where conditions on rolls are not automatic', async () => {
    await automation({ conditionsOnRolls: 'suggest' });
    expect((await bite()).d20).toBe('1d20');
  });

  it('is a character\'s in the form of a stat block with it, and not counted for an ally its player is not sent', async () => {
    const druid = { characterId: druidId, controlledBy: aliceId, type: 'player', hp: null, statBlock: undefined };
    // Alice's druid is the party's, so its ally is too.
    await place({ wolf: druid, packmate: { disposition: 'friendly' } });
    expect((await bite('1d20+4', { who: alice })).d20).toBe('2d20kh1');
    await place({ wolf: druid, packmate: { disposition: 'friendly', visible: false } });
    expect((await bite('1d20+4', { who: alice })).d20).toBe('1d20');
  });

  it('does not count an ally whose sheet is at 0 hit points', async () => {
    await place({ packmate: { characterId: druidId, hp: null, statBlock: undefined } });
    expect((await bite()).d20).toBe('2d20kh1');
    await prisma.character.update({ where: { id: druidId }, data: { data: toJson({ ...wildShaped(), hp: { maximum: 30, current: 0, temporary: 0 } }) } });
    expect((await bite()).d20).toBe('1d20');
    await prisma.character.update({ where: { id: druidId }, data: { data: toJson(wildShaped()) } });
  });
});

describe('traits read from their text', () => {
  const SHARK = { name: 'Blood Frenzy', description: "The shark has advantage on melee attack rolls against any creature that doesn't have all its hit points." };
  const ASSASSIN = { name: 'Assassinate', description: "During its first turn, the assassin has advantage on attack rolls against any creature that hasn't taken a turn. Any hit the assassin scores against a surprised creature is a critical hit." };
  const WILD = { name: 'Reckless', description: 'At the start of its turn, the berserker can gain advantage on all melee weapon attack rolls during that turn, but attack rolls against it have advantage until the start of its next turn.' };
  const attacker = (trait: object, more: object = {}) => ({ wolf: { name: 'Wolf Shark Eel Assassin Mimic', statBlock: { ac: 13, traits: [trait], actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 1 piercing damage.' }, { name: 'Bow', description: 'Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 1 piercing damage.' }] }, ...more } });
  const strike = async (weapon = 'Bite', expression = '1d20+4', extra: object = {}) => {
    const reply = await ask('combat.request', { kind: 'attack', mapId, actorTokenId: 'wolf', targetTokenId: 'prey', weapon: { name: weapon }, roll: { expression }, ...extra });
    expect(reply).toMatchObject({ ok: true });
    return { id: reply.eventId!, d20: (await d20Of(reply.eventId!, 'attack')).replace(/\+.*/, '') };
  };
  const fight = (round: number, currentTokenId: string, surprised = false) => setState(campaignId, {
    ...getState(campaignId), active: true, round, currentTokenId,
    combatants: ['wolf', 'prey'].map((tokenId, i) => ({ tokenId, mapId, characterId: null, initiative: 20 - i, ...(surprised && tokenId === 'prey' && { surprised: true }) })),
  } as unknown as CombatState);
  afterEach(() => clearState(campaignId));

  it('Blood Frenzy counts for a melee attack on a hurt creature, and not for a shot', async () => {
    const hurt = { prey: { hp: hp(400, 500), controlledBy: aliceId } };
    await place({ ...attacker(SHARK), prey: { controlledBy: aliceId } });
    expect((await strike()).d20).toBe('1d20');
    await place({ ...attacker(SHARK), ...hurt });
    const { id, d20 } = await strike();
    expect(d20).toBe('2d20kh1');
    expect((await strike('Bow')).d20).toBe('1d20');
    await until(() => heard.gm.some(([e, p]) => e === 'combat.event' && (p as CombatEvent).id === id && (p as CombatEvent).targets[0].byTraits?.includes('Blood Frenzy')), 'the trait, for the DM');
    expect(JSON.stringify(heard.alice)).not.toContain('Blood Frenzy');
  });

  it('a wound the players are not shown stays out of the d20, and the DM is told', async () => {
    await place({ ...attacker(SHARK), prey: { disposition: 'neutral', hp: hp(400, 500) } });
    expect((await strike()).d20).toBe('1d20');
    await until(() => notices().some((t) => /^Blood Frenzy: Wolf Shark Eel Assassin Mimic would have advantage on this attack, which is left out: what gives it is hidden/.test(t)), 'the notice');
    expect(JSON.stringify(heard.alice)).not.toContain('Blood Frenzy');
  });

  it('Assassinate: advantage before the target has acted, on its own first turn alone, and a critical hit on a surprised one', async () => {
    await place(attacker(ASSASSIN));
    fight(1, 'wolf');
    expect((await strike()).d20).toBe('2d20kh1');
    fight(2, 'wolf');
    expect((await strike()).d20).toBe('1d20');
    fight(1, 'wolf', true);
    const { id } = await strike('Bite', '1d1+50', { damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'piercing' }] } });
    expect((await eventAt(id, 'applied')).targets[0]).toMatchObject({ critical: true });
    await automation({ conditionsOnRolls: 'manual' });
    const byHand = await strike('Bite', '1d1+50', { damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'piercing' }] } });
    expect((await eventAt(byHand.id, 'applied')).targets[0].critical).toBeUndefined();
  });

  it('Grappler: against the creature it holds, and a hold only the DM knows of stays out of the roll', async () => {
    await place(attacker({ name: 'Grappler', description: 'The mimic has advantage on attack rolls against any creature grappled by it.' }));
    const hold = (hidden: boolean) => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'prey', sourceTokenId: 'wolf', appliedById: gmId, hidden, effect: toJson({ name: 'Grappled', source: { kind: 'condition', name: 'Grappled' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] }) } });
    const { id } = await hold(true);
    expect((await strike()).d20).toBe('1d20');
    await prisma.activeEffect.update({ where: { id }, data: { hidden: false } });
    expect((await strike()).d20).toBe('2d20kh1');
  });

  it('a trait that hangs on a condition of its own counts nothing, and the DM alone is told while the rest of it holds', async () => {
    const eel = { ...SHARK, description: SHARK.description.replace('The shark', 'While it is in water, the eel') };
    await place({ ...attacker(eel), prey: { controlledBy: aliceId } });
    expect((await strike()).d20).toBe('1d20');
    expect(notices()).toEqual([]);
    await place({ ...attacker(eel), prey: { hp: hp(400, 500), controlledBy: aliceId } });
    expect((await strike()).d20).toBe('1d20');
    await until(() => notices().some((t) => t === `Blood Frenzy: not counted on this attack of Wolf Shark Eel Assassin Mimic, as its text says more than the app can judge. Judge it by hand: "${eel.description}"`), 'the note');
    expect(JSON.stringify(heard.alice)).not.toMatch(/Blood Frenzy|in water/);
  });

  it('Reckless counts once the DM switched it on, for a melee attack on its own turn', async () => {
    await place(attacker(WILD));
    expect((await strike()).d20).toBe('1d20');
    expect(await ask('effect.apply', { targets: [{ tokenId: 'wolf' }], clockTokenId: 'wolf', effect: recklessEffect('Reckless') })).toMatchObject({ ok: true });
    expect((await strike()).d20).toBe('2d20kh1');
    expect((await strike('Bow')).d20).toBe('1d20');
    fight(1, 'prey');
    expect((await strike()).d20).toBe('1d20');
  });

  it('Reckless is told to the DM alone as its turn starts', async () => {
    await place(attacker(WILD));
    await onCreatureTurn(server.io, campaignId, { next: 'wolf' });
    await until(() => notices().some((t) => t.startsWith('Reckless: it can take advantage on its melee weapon attacks this turn.')), 'the notice');
    expect(heard.alice.filter(([e]) => e === 'effect.hook')).toEqual([]);
  });

  it('Sure-Footed helps against being knocked prone', async () => {
    await place({ mage: { name: 'Mule', statBlock: { savingThrows: { dex: 0 }, traits: [{ name: 'Sure-Footed', description: 'The mule has advantage on Strength and Dexterity saving throws made against effects that would knock it prone.' }] } } });
    const prone = saveTags({ effect: { modifiers: [{ kind: 'condition', condition: 'prone' }] } });
    const row = { targetCharacterId: null, targetTokenId: 'mage' };
    expect((await saveRoller(campaignId, row, 'dex', [], true, prone))!.mode.mode).toBe('advantage');
    expect((await saveRoller(campaignId, row, 'dex'))!.mode.mode).toBe('normal');
  });
});

describe('a swarm', () => {
  const BITES = { name: 'Bites', description: "Melee Weapon Attack: +4 to hit, reach 0 ft., one target in the swarm's space. Hit: 10 (4d4) piercing damage, or 5 (2d4) piercing damage if the swarm has half of its hit points or fewer." };
  const swarm = (current: number) => ({ wolf: { hp: hp(current, 22), statBlock: { ac: 12, actions: [BITES], traits: [{ name: 'Swarm', description: "The swarm can occupy another creature's space and vice versa. The swarm can't regain hit points or gain temporary hit points." }] } } });
  const bites = async () => {
    const { eventId } = await ask('combat.request', { kind: 'attack', mapId, actorTokenId: 'wolf', targetTokenId: 'prey', weapon: { name: 'Bites' }, roll: { expression: '1d1+50' }, damage: { expression: '4d4', parts: [{ expression: '4d4', type: 'piercing' }] } });
    const event = await eventAt(eventId!, 'applied');
    return { dice: (await rolls(eventId!, 'damage'))[0].expression.replace(/\s/g, ''), by: event.targets[0].byTraits };
  };

  it('deals the lower damage of its text at half its hit points, told to the DM alone', async () => {
    await place(swarm(12));
    expect(await bites()).toEqual({ dice: '4d4', by: undefined });
    await place(swarm(11));
    expect(await bites()).toEqual({ dice: '2d4', by: ['Half its hit points or fewer: 2d4 damage'] });
    expect(JSON.stringify(heard.alice)).not.toContain('Half its hit points');
  });

  it('takes the entry by its full name, then by its name without the brackets, and refuses where two are left', async () => {
    const entry = (name: string, low: string) => ({ name, description: `Melee Weapon Attack: +4 to hit, reach 0 ft., one target. Hit: 10 (4d4) piercing damage, or ${low} piercing damage if the swarm is bloodied.` });
    const some = (...actions: object[]) => ({ wolf: { hp: hp(11, 22), statBlock: { ac: 12, actions, traits: [] } } });
    const bite = (name: string) => ask('combat.request', { kind: 'attack', mapId, actorTokenId: 'wolf', targetTokenId: 'prey', weapon: { name }, roll: { expression: '1d1+50' }, damage: { expression: '4d4', parts: [{ expression: '4d4', type: 'piercing' }] } });
    const diceOf = async (name: string) => {
      const { eventId } = await bite(name);
      await eventAt(eventId!, 'applied');
      return (await rolls(eventId!, 'damage'))[0].expression.replace(/\s/g, '');
    };
    await place(some(entry('Bites (Beetles)', '5 (2d4)'), entry('Bites (Spiders)', '2 (1d4)')));
    expect([await diceOf('Bites (Beetles)'), await diceOf('bites (spiders)')]).toEqual(['2d4', '1d4']);
    expect(await bite('Bites')).toMatchObject({ ok: false, error: 'The stat block has several different entries "Bites". Attack with one by its full name' });
    expect(await bite('Bites (Rats)')).toMatchObject({ ok: false });
    await place(some(entry('Bites (Beetles)', '5 (2d4)')));
    expect(await diceOf('Bites')).toBe('2d4');
  });

  it('an action and a legendary one of the same full name: the attack works, and is lowered only where both say the same', async () => {
    const entry = (low: string) => ({ name: 'Bites', description: `Melee Weapon Attack: +4 to hit, reach 0 ft., one target. Hit: 10 (4d4) piercing damage${low}.` });
    const [fewer, least] = [', or 5 (2d4) piercing damage if the swarm is bloodied', ', or 2 (1d4) piercing damage if the swarm is bloodied'];
    const told = () => notices().filter((t) => t.startsWith('Bites: Wolf has several entries of this name')).length;
    const at = async (current: number, action: string, legendary: string) => {
      await place({ wolf: { hp: hp(current, 22), statBlock: { ac: 12, traits: [], actions: [entry(action)], legendaryActions: [entry(legendary)] } } });
      return (await bites()).dice;
    };
    expect([await at(22, fewer, ''), await at(22, fewer, least), told()]).toEqual(['4d4', '4d4', 0]);
    expect([await at(11, fewer, fewer), await at(11, fewer, `${fewer}. It may be used once`), told()]).toEqual(['2d4', '2d4', 0]);
    expect([await at(11, fewer, ''), await at(11, '', fewer), await at(11, fewer, least)]).toEqual(['4d4', '4d4', '4d4']);
    await until(() => told() === 3, 'the line to the DM');
    expect(JSON.stringify(heard.alice)).not.toContain('several entries');
  });

  it('lowers each part of a damage of several, in other words too', async () => {
    const some = swarm(11);
    some.wolf.statBlock.actions = [{ name: 'Bites', description: 'Melee Weapon Attack: +4 to hit, reach 0 ft., one target. Hit: 10 (4d4) piercing damage plus 7 (2d6) poison damage, or 2 piercing damage plus 3 (1d6) poison damage if the swarm is bloodied.' }];
    await place(some);
    const { eventId } = await ask('combat.request', { kind: 'attack', mapId, actorTokenId: 'wolf', targetTokenId: 'prey', weapon: { name: 'Bites' }, roll: { expression: '1d1+50' }, damage: { expression: '4d4+2d6', parts: [{ expression: '4d4', type: 'piercing' }, { expression: '2d6', type: 'poison' }] } });
    expect((await eventAt(eventId!, 'applied')).targets[0].byTraits).toEqual(['Half its hit points or fewer: 2+1d6 damage']);
    expect((await rolls(eventId!, 'damage')).map((r) => r.expression.replace(/\s/g, '')).join()).toMatch(/^2.*1d6$/);
  });

  it('regains no hit points, and the DM is told', async () => {
    await place(swarm(5));
    expect(await healToken(server.io, campaignId, 'wolf', 8)).toMatchObject({ gained: 0, hp: { current: 5 } });
    expect(await hpOf('wolf')).toBe(5);
    await until(() => notices().some((t) => t.startsWith('No healing:')), 'the notice');
    expect(heard.alice.filter(([e]) => e === 'effect.hook')).toEqual([]);
    expect(await healToken(server.io, campaignId, 'wolf', 8, undefined, true)).toMatchObject({ gained: 0, hp: { current: 5, temp: 0 } });
    expect(await healToken(server.io, campaignId, 'zombie', 8)).toMatchObject({ gained: 8 });
  });
});

it('healing that only may be barred goes through, and the DM alone reads the sentence', async () => {
  const description = "The ghast strikes a knight. It can't regain hit points.";
  await place({ wolf: { hp: hp(5, 11), statBlock: { ac: 12, traits: [{ name: 'Grave Touch', description }] } } });
  expect(await healToken(server.io, campaignId, 'wolf', 4)).toMatchObject({ gained: 4, hp: { current: 9 } });
  await until(() => notices().some((t) => t === `Grave Touch: it was healed, though its text may bar that. Judge it by hand: "${description}"`), 'the note');
  expect(JSON.stringify(heard.alice)).not.toContain('Grave Touch');
});

describe('Relentless', () => {
  const boar = { zombie: { name: 'Boar', hp: hp(5, 11), statBlock: { ac: 11, traits: [{ name: 'Relentless (Recharges after a Short or Long Rest)', description: 'If the boar takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.' }] } } };
  const hurt = (amount: number) => ask('token.damage', { mapId, tokenId: 'zombie', parts: [{ amount }] });

  it('leaves 1 hit point once, and again after a rest', async () => {
    await place(boar);
    expect(await hurt(7)).toMatchObject({ hp: { current: 1 } });
    await until(() => notices().some((t) => t === 'Relentless: it stays at 1 hit point.'), 'the notice');
    expect(await hurt(1)).toMatchObject({ hp: { current: 0 } });
    await restCreatures(server.io, campaignId, 'short');
    const token = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'zombie')!;
    expect(token.creatureState ?? {}).not.toHaveProperty('spent');
    expect(JSON.stringify(heard.alice)).not.toContain('Relentless');
  });

  const KEEPS = 'If the boar takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.';
  const hog = (name: string, more = '') => ({ zombie: { name: 'Boar 2', hp: hp(5, 11), statBlock: { ac: 11, traits: [{ name, description: `${KEEPS}${more}` }] } } });
  const again = async () => [(await hurt(7)).hp!.current, (await hurt(1)).hp!.current];
  const healed = async (rest: 'short' | 'long') => {
    await restCreatures(server.io, campaignId, rest);
    await healToken(server.io, campaignId, 'zombie', 5);
    return (await hurt(7)).hp!.current;
  };

  it.each([
    ['Relentless (1/Day)', '', 'long'], ['Relentless (1 per Day)', '', 'long'], ['Relentless (Once a Day)', '', 'long'],
    ['Relentless (Recharges after a Short Rest or Long Rest)', '', 'short'], ['Relentless (Recharge after a Long Rest)', '', 'long'], ['Relentless (1/Short Rest)', '', 'short'],
    ['Relentless', " Once it has used this trait, it can't use it again until it finishes a short or long rest.", 'short'],
    ['Relentless', " The boar can't do so again until it finishes a long rest.", 'long'],
    ['Stubborn', ' The boar can use this trait once per day.', 'long'],
  ] as const)('%s%s: once, and again after a %s rest', async (name, more, rest) => {
    await place(hog(name, more));
    expect(await again()).toEqual([1, 0]);
    if (rest === 'long') expect(await healed('short')).toBe(0);
    expect(await healed(rest)).toBe(1);
  });

  it('twice a day is twice', async () => {
    await place(hog('Relentless (2/Day)'));
    expect([...await again()]).toEqual([1, 1]);
    expect((await hurt(1)).hp!.current).toBe(0);
  });

  it.each([['no limit', 'Relentless', ''], ['a limit nobody can count', 'Relentless', ' It can do so once.'], ['a condition', 'Relentless (1/Day)', ' It must be angry.']])('with %s is only said to the DM', async (what, name, more) => {
    const own = hog(name, more);
    if (what === 'a condition') own.zombie.statBlock.traits[0].description = `While it is enraged, if${KEEPS.slice(2)}`;
    await place(own);
    expect((await hurt(7)).hp!.current).toBe(0);
    await until(() => notices().some((t) => /^Relentless: it may stay at 1 hit point\. .*by hand/.test(t)), 'the notice');
    expect(JSON.stringify(heard.alice)).not.toContain('Relentless');
  });

  it('of a token that goes by another name is only said to the DM', async () => {
    const own = hog('Relentless (1/Day)');
    await place({ zombie: { ...own.zombie, name: 'Gruntle' } });
    expect((await hurt(7)).hp!.current).toBe(0);
    await until(() => notices().some((t) => t.startsWith('Relentless: it may stay at 1 hit point.')), 'the notice');
  });

  it('does nothing against more than its number', async () => {
    await place(boar);
    expect(await hurt(8)).toMatchObject({ hp: { current: 0 } });
  });

  it('is only said where effects are not automatic', async () => {
    await place(boar);
    await automation({ effects: 'manual' });
    expect(await hurt(6)).toMatchObject({ hp: { current: 0 } });
    await until(() => notices().some((t) => t.startsWith('Relentless: this damage leaves it at 1 hit point: set it')), 'the notice');
  });
});

describe('Undead Fortitude', () => {
  const hurt = (amount: number, type: string | undefined = 'fire') => ask('token.damage', { mapId, tokenId: 'zombie', parts: [{ amount, ...(type && { type }) }] });
  const weak = { zombie: { statBlock: { savingThrows: { con: -50 }, traits: traits('Undead Fortitude') } } };
  const saves = () => prisma.diceRoll.findMany({ where: { campaignId, label: { startsWith: 'Undead Fortitude' } }, orderBy: { rolledAt: 'desc' } });
  beforeEach(() => prisma.diceRoll.deleteMany({ where: { campaignId } }));

  it('leaves 1 hit point on a success, however far the blow goes past its maximum', async () => {
    expect(await hurt(150)).toMatchObject({ ok: true, hp: { current: 1 }, amount: 150 });
    expect(await hpOf('zombie')).toBe(1);
    expect(await saves()).toMatchObject([{ secret: true, label: 'Undead Fortitude · DC 155' }]);
    await until(() => notices().some((t) => /DC 155: \d+, a success\. It stays at 1 hit point\./.test(t)), 'the notice');
  });

  it('dies on a failure', async () => {
    await place(weak);
    expect(await hurt(10)).toMatchObject({ hp: { current: 0 } });
    await until(() => notices().some((t) => /DC 15: -?\d+, a failure\./.test(t)), 'the notice');
  });

  it('asks nothing of radiant damage, of damage it stands, or at 0 hit points already', async () => {
    expect(await hurt(9)).toMatchObject({ hp: { current: 1 } });
    expect(await hurt(10, 'radiant')).toMatchObject({ hp: { current: 0 } });
    expect(await hurt(10)).toMatchObject({ hp: { current: 0 } });
    expect(await saves()).toEqual([]);
  });

  it('counts the damage after the defenses', async () => {
    await place({ zombie: { statBlock: { savingThrows: { con: 200 }, damageResistances: 'fire', traits: traits('Undead Fortitude') } } });
    expect(await hurt(30)).toMatchObject({ hp: { current: 1 }, amount: 15 });
    expect(await saves()).toMatchObject([{ label: 'Undead Fortitude · DC 20' }]);
  });

  it('is rolled under suggest and left to the DM, and only said under manual', async () => {
    await automation({ effects: 'suggest' });
    expect(await hurt(10)).toMatchObject({ hp: { current: 0 } });
    await until(() => notices().some((t) => /a success: set it to 1 hit point\./.test(t)), 'the suggestion');
    expect(await saves()).toHaveLength(1);
    await place();
    await automation({ effects: 'manual' });
    expect(await hurt(10)).toMatchObject({ hp: { current: 0 } });
    await until(() => notices().some((t) => /make a Constitution saving throw, DC 15\. A success leaves it at 1 hit point\.$/.test(t)), 'the save owed');
    expect(await saves()).toHaveLength(1);
  });

  it.each([['an ordinary hit keeps it at 1 and is no kill', false, 1], ['a critical hit asks for no save', true, 0]])('in a combat event: %s', async (_name, critical, left) => {
    // Unconscious and next to the attacker: a hit is a critical one where the request says so.
    await place({ zombie: { conditions: ['Unconscious'], position: { x: 2, y: 2 } } });
    const { eventId } = await ask('combat.request', { kind: 'attack', mapId, actorTokenId: 'wolf', targetTokenId: 'zombie', roll: { expression: '1d1+50' }, damage: { expression: '1d1+29', parts: [{ expression: '1d1+29', type: 'piercing' }] }, ...(critical && { autoCrit: true }) });
    const [target] = (await eventAt(eventId!, 'applied')).targets;
    expect(await hpOf('zombie')).toBe(left);
    expect(target.critical).toBe(critical || undefined);
    expect(target.consequences).toEqual(critical ? [{ kind: 'killed', status: 'applied' }] : undefined);
    expect(target.byTraits).toEqual(critical ? undefined : ['Undead Fortitude']);
  });

  it('is told to the GM alone, not to the player who controls the creature', async () => {
    await place({ zombie: { controlledBy: aliceId } });
    await hurt(10);
    await until(() => notices().length > 0, 'the notice');
    await ask('dice.roll', { expression: '1d1', label: 'after' });
    await until(() => heard.alice.some(([, p]) => (p as { label?: string }).label === 'after'), 'the roll after it');
    expect(JSON.stringify(heard.alice)).not.toMatch(/Fortitude/);
  });
});
