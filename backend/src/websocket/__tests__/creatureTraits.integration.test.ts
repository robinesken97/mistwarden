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
import { clearState } from '../initiativeState';
import { bestSaveAbility, saveRoller } from '../../services/effectClock';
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
