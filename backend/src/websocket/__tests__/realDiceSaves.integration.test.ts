// Added for Mistwarden on 2027-01-02.
/**
 * With real dice no save is rolled for a player without asking: on the sheet's own switch (`dice.hand`) or where the campaign
 * rolls at the table (`automation.dice`). The save in a creature's hit waits with its event (services/hitFollowUps.ts), every
 * other one on the card of a check asked for (services/rollRequests.ts askSave). Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { clearState, setState } from '../initiativeState';
import { clearOffers } from '../../services/reactions';
import { clearRollRequests } from '../../services/rollRequests';
import { onAreaTurn, syncZones } from '../../services/areaZones';
import { throwsRealDice } from '../../services/realDice';
import { passSceneTime } from '../../services/sceneSaves';
import { applyTravel } from '../../services/travelDay';
import { applyDowntime } from '../../services/downtime';
import { contestMind, controlOwner, setLore } from '../../services/itemLore';
import { changeCharacterHitPoints } from '../handlers/characters';
import { getSocketInstance } from '../utils';
import type { CombatEvent, CombatSavePrompt } from '../../utils/rules/effects/combatEvent';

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
const SPIDER = [action('Bite', 'Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one. If the poison damage reduces the target to 0 hit points, the target is stable but poisoned for 1 hour, even after regaining hit points, and is paralyzed while poisoned in this way.')];

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null as string | null };
const hp = (current: number, max = current) => ({ current, max, temp: 0 });
const monster = (id: string, x: number, actions: object[]) => ({ ...base, id, name: id, position: { x, y: 1 }, hp: hp(50), statBlock: { ac: 12, creatureType: 'Medium beast', actions } });
const tokens = () => [
  monster('wolf', 1, WOLF), monster('spider', 1, SPIDER),
  { ...base, id: 'guard', name: 'Guard', position: { x: 2, y: 1 }, disposition: 'friendly', hp: hp(100), statBlock: { ac: 10, creatureType: 'Medium humanoid', savingThrows: { str: -50, con: -50 } } },
  { ...base, id: 'hero', name: 'Hero', position: { x: 2, y: 2 }, type: 'player', disposition: 'friendly', characterId: heroId, controlledBy: ids.alice, hp: null },
  { ...base, id: 'bobs', name: 'Brannoc', position: { x: 5, y: 5 }, type: 'player', disposition: 'friendly', characterId: bobId, controlledBy: ids.bob, hp: null },
];
const hero = (more: object = {}) => ({
  characterName: 'Hero', classes: [{ name: 'Barbarian', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 10,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 10, modifier: 0 }])),
  hp: { maximum: 60, current: 60, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, conditions: [], ...more,
});
const sheet = (more: object = {}) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(hero(more)) } });
const heroNow = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { hp: { current: number }; conditions: string[]; exhaustionLevel?: number };
const automation = (rules: object = {}) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto', reactions: 'manual', effectClock: 'auto', ...rules } } });

type Answer = { ok: boolean; error?: string; eventId?: string; total?: number };
const ask = async (event: string, payload: unknown, who: Who = 'gm'): Promise<Answer> => {
  const answer = await sockets[who].timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return ask(event, payload, who);
};
const until = async <T>(read: () => T | undefined | false | null | Promise<T | undefined | false | null>, what: string): Promise<T> => {
  for (let i = 0; i < 100; i++) {
    const got = await read();
    if (got) return got;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
};
const quiet = () => new Promise((r) => setTimeout(r, 300));
const of = <T>(who: Who, event: string) => heard[who].flatMap(([e, p]) => (e === event ? [p as T] : []));
const last = (id: string, who: Who = 'gm') => of<CombatEvent>(who, 'combat.event').filter((e) => e.id === id).at(-1);
const eventAt = (id: string, stage: string) => until(() => { const e = last(id); return e?.stage === stage && e; }, `${stage} of ${id}`);
const saveRolls = () => prisma.diceRoll.findMany({ where: { campaignId, kind: 'save' } });
/** The player's own switch, as their page says it. */
const realDice = (on: boolean, who: Who = 'alice', id = heroId) => ask('dice.hand', { characterIds: on ? [id] : [] }, who);
/** An attack that hits the hero for 1. */
const bite = async (actor = 'spider', over: Record<string, unknown> = {}) => {
  const answer = await ask('combat.request', {
    kind: 'attack', mapId, actorTokenId: actor, targetTokenId: 'hero', roll: { expression: '1d1+29', settled: true }, weapon: { name: 'Bite' },
    damage: { expression: '1', parts: [{ expression: '1', type: 'piercing' }] }, ...over,
  });
  expect(answer).toMatchObject({ ok: true });
  return answer.eventId!;
};

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `hand-${who}-${runId}@test.mistwarden.local`, displayName: `Hand ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Hand ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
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
  clearRollRequests();
  for (const table of ['activeEffect', 'diceRoll', 'combatEvent', 'map', 'character'] as const) await (prisma[table] as unknown as { deleteMany: (q: object) => Promise<unknown> }).deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearState(campaignId);
  clearOffers();
  clearRollRequests();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await sheet();
  await automation();
  await realDice(false);
  for (const who of WHO) heard[who].length = 0;
});

describe('the save in a creature\'s hit', () => {
  const prompts = (who: Who) => of<CombatSavePrompt>(who, 'combat.save.prompt');

  it.each([['the player\'s own switch', {}, true], ['a campaign that rolls at the table', { dice: 'table' }, false]])('with %s it waits for the number, and the poison with it', async (_how, rules, own) => {
    await automation(rules);
    if (own) await realDice(true);
    const id = await bite();
    const waiting = await until(() => { const e = last(id); return e?.targets[0].pending && e; }, 'the save to wait');
    expect(waiting).toMatchObject({ stage: 'rolled', targets: [{ outcome: 'hit', pending: true }] });
    expect(prompts('alice')).toEqual([expect.objectContaining({ eventId: id, tokenId: 'hero', ability: 'con', dc: null, by: 'spider', action: 'Bite' })]);
    expect(prompts('gm')).toEqual([expect.objectContaining({ dc: 11 })]);
    await quiet();
    expect(await saveRolls()).toEqual([]);
    expect((await heroNow()).hp.current).toBe(60);
    expect(await ask('combat.save', { eventId: id, tokenId: 'hero', choice: 'typed', total: 4 }, 'bob')).toMatchObject({ ok: false });
    expect(await ask('combat.save', { eventId: id, tokenId: 'hero', choice: 'typed', total: 4 }, 'alice')).toMatchObject({ ok: true });
    const done = await eventAt(id, 'applied');
    expect(done.targets[0].pending).toBeUndefined();
    expect(done.targets[0].followUps).toEqual([expect.objectContaining({ result: 'takes', save: expect.objectContaining({ roll: expect.objectContaining({ total: 4 }) }) })]);
    expect((await saveRolls())[0].purpose).toContain('typed');
    expect((await heroNow()).hp.current).toBeLessThan(59);
  });

  it('the player reads the DC where the campaign shows target numbers, in the prompt again after a reload too', async () => {
    await realDice(true);
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    try {
      await bite();
      await until(() => prompts('alice').length === 1, 'the prompt');
      sockets.alice.emit('reactions.request_state');
      await until(() => prompts('alice').length === 2, 'the prompt again');
      expect(prompts('alice').map((p) => p.dc)).toEqual([11, 11]);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false } });
    }
  });

  it('a total that beats the DC halves it', async () => {
    await realDice(true);
    const id = await bite();
    await until(() => last(id)?.targets[0].pending, 'the save to wait');
    await ask('combat.save', { eventId: id, tokenId: 'hero', choice: 'typed', total: 18 }, 'alice');
    expect((await eventAt(id, 'applied')).targets[0].followUps).toEqual([expect.objectContaining({ result: 'saved' })]);
  });

  it('without real dice it is rolled at once, and for a creature of the DM\'s always', async () => {
    const id = await bite();
    await eventAt(id, 'applied');
    await realDice(true);
    await eventAt(await bite('spider', { targetTokenId: 'guard' }), 'applied');
    expect(prompts('alice').concat(prompts('gm'))).toEqual([]);
    expect(await saveRolls()).toHaveLength(2);
  });

  it('the DM rolls it for the player, or has the app roll all that waits', async () => {
    await realDice(true);
    for (const how of ['answer', 'resolve'] as const) {
      const id = await bite();
      await until(() => last(id)?.targets[0].pending, 'the save to wait');
      expect(await (how === 'answer' ? ask('combat.save', { eventId: id, tokenId: 'hero', choice: 'roll' }) : ask('combat.resolve', { eventId: id }))).toMatchObject({ ok: true });
      expect((await eventAt(id, 'applied')).targets[0].followUps![0].save!.roll).toBeDefined();
    }
    expect(await saveRolls()).toHaveLength(2);
  });

  it('the DM skips it: the hit lands and nothing follows; a player cannot', async () => {
    await realDice(true);
    const id = await bite();
    await until(() => last(id)?.targets[0].pending, 'the save to wait');
    expect(await ask('combat.save', { eventId: id, tokenId: 'hero', choice: 'pass' }, 'alice')).toMatchObject({ ok: false });
    expect(await ask('combat.save', { eventId: id, tokenId: 'hero', choice: 'pass' })).toMatchObject({ ok: true });
    expect((await eventAt(id, 'applied')).targets[0].followUps).toEqual([expect.objectContaining({ result: 'notFor' })]);
    expect((await heroNow()).hp.current).toBe(59);
    expect(await saveRolls()).toEqual([]);
  });

  it('let fail, the wolf knocks it prone; the prompt is there again after a reload', async () => {
    await realDice(true);
    const id = await bite('wolf');
    await until(() => last(id)?.targets[0].pending, 'the save to wait');
    heard.alice.length = 0;
    sockets.alice.emit('reactions.request_state');
    await until(() => prompts('alice').length > 0, 'the prompt again');
    await ask('combat.save', { eventId: id, tokenId: 'hero', choice: 'fail' }, 'alice');
    await eventAt(id, 'applied');
    await until(async () => (await heroNow()).conditions.some((c) => /prone/i.test(c)), 'prone');
  });

  it('a save a condition decides is not asked', async () => {
    await realDice(true);
    await sheet({ conditions: ['paralyzed'] });
    const id = await bite('wolf');
    await eventAt(id, 'applied');
    expect(prompts('alice')).toEqual([]);
  });

  it('a secret attack asks nobody', async () => {
    await realDice(true);
    const id = await bite('spider', { secret: true });
    await until(() => last(id)?.stage !== 'rolled' && last(id), 'the event');
    expect(prompts('alice')).toEqual([]);
  });
});

/** What the DMs are told of a request, and the player's prompt of it. */
interface State { requestId: string; label: string; byApp?: true; status: string; creatures: Array<{ creatureId: string; result: { total: number | null } | null }> }
interface Prompt { requestId: string; creatureId: string; label: string; check: { kind: string; ability: string } }
const asks = (who: Who = 'alice') => of<Prompt>(who, 'check.prompt');
const asked = (label: RegExp, n = 1) => until(() => asks().filter((p) => label.test(p.label)).length >= n && asks().filter((p) => label.test(p.label)).at(-1), `the prompt ${label}`);
const answer = (p: Prompt, total: number, who: Who = 'alice') => ask('check.answer', { requestId: p.requestId, creatureId: p.creatureId, typed: { total } }, who);
const lines = (who: Who = 'gm') => of<{ text: string }>(who, 'effect.hook').map((h) => h.text);
const effect = (over: object) => ({ name: 'Snare', source: { kind: 'feature', name: 'Snare' }, modifiers: [], ...over });
const hold = (e: object, target = 'hero') => ask('effect.apply', { targets: [{ tokenId: target }], effect: e }) as Promise<Answer & { applied: string[] }>;
const combatant = (tokenId: string, characterId: string | null = null) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId });
const fight = (current: string) => setState(campaignId, { active: true, round: 1, currentTokenId: current, turnId: 'turn-1', combatants: [combatant('hero', heroId), combatant('bobs', bobId)] });
const saveEnds = effect({ modifiers: [{ kind: 'condition', condition: 'poisoned' }], hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'con', dc: 15 }, onSuccess: 'end' } }] });
const rows = () => prisma.activeEffect.count({ where: { campaignId } });

describe('every other save the app rolled', () => {
  it('at the end of a turn is asked, the turn passes meanwhile, and the answer ends the effect', async () => {
    await realDice(true);
    expect(await hold(saveEnds)).toMatchObject({ ok: true });
    fight('hero');
    expect(await ask('initiative.next', {})).toMatchObject({ ok: true });
    const prompt = await asked(/Constitution Save/);
    expect(prompt).toMatchObject({ check: { kind: 'save', ability: 'con' } });
    expect(await saveRolls()).toEqual([]);
    expect(asks('bob')).toEqual([]);
    expect(of<State>('gm', 'check.state').at(-1)).toMatchObject({ byApp: true, status: 'open' });
    expect(await answer(prompt, 19, 'bob')).toMatchObject({ ok: false });
    expect(await answer(prompt, 19)).toMatchObject({ ok: true, total: 19 });
    await until(async () => (await rows()) === 0, 'the effect to end');
    expect((await saveRolls()).map((r) => r.purpose)).toEqual([expect.stringContaining('typed')]);
  });

  it('without real dice it is rolled at once', async () => {
    await hold(saveEnds);
    fight('hero');
    await ask('initiative.next', {});
    await until(async () => (await saveRolls()).length === 1, 'the roll');
    expect(asks()).toEqual([]);
  });

  it('a DM rolls it for the player, or ends the request: then it is theirs by hand', async () => {
    await realDice(true);
    await hold(saveEnds);
    fight('hero');
    await ask('initiative.next', {});
    const first = await asked(/Constitution Save/);
    expect(await ask('check.answer', { requestId: first.requestId, creatureId: first.creatureId })).toMatchObject({ ok: true });
    expect(await saveRolls()).toHaveLength(1);
    await ask('effect.apply', { targets: [{ tokenId: 'hero' }], effect: saveEnds });
    fight('hero');
    heard.alice.length = 0;
    await ask('initiative.next', {});
    const second = await asked(/Constitution Save/);
    expect(await ask('check.close', { requestId: second.requestId, withdraw: true })).toMatchObject({ ok: true });
    await until(() => lines().some((t) => /roll it by hand/.test(t)), 'the line');
    expect(await ask('check.answer', { requestId: second.requestId, creatureId: second.creatureId, typed: { total: 3 } }, 'alice')).toMatchObject({ ok: false });
  });

  it('a zone asks who starts a turn in it, and deals nothing before the number is in', async () => {
    await realDice(true);
    // The square 2, 2: rows count from the bottom.
    await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, shape: 'sphere', anchorX: 125, anchorY: 375, sizeFt: 5, label: 'Vapors', effect: 'damage', damage: '10', damageType: 'poison', saveAbility: 'con', saveDc: 12 } });
    fight('bobs');
    await syncZones(getSocketInstance(), campaignId, mapId);
    await onAreaTurn(getSocketInstance(), campaignId, { prev: 'bobs', next: 'hero', roundWrapped: false });
    const prompt = await asked(/Constitution Save \(Vapors\)/);
    expect((await heroNow()).hp.current).toBe(60);
    await answer(prompt, 3);
    await until(async () => (await heroNow()).hp.current === 50, 'the damage');
  });

  it('a zone deals nothing to a creature that died before its save was answered', async () => {
    await automation({ dice: 'table' });
    const spiked = (hp: number, tempHp = 0) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'guard' ? { ...t, position: { x: 2, y: 2 }, controlledBy: ids.alice, hp: { current: hp, max: 50, temp: tempHp } } : t))) } });
    await spiked(50);
    await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, shape: 'sphere', anchorX: 125, anchorY: 375, sizeFt: 5, label: 'Vapors', effect: 'damage', damage: '10', damageType: 'poison', saveAbility: 'con', saveDc: 12 } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'bobs', turnId: 'turn-1', combatants: [combatant('guard'), combatant('bobs', bobId)] });
    await syncZones(getSocketInstance(), campaignId, mapId);
    await onAreaTurn(getSocketInstance(), campaignId, { prev: 'bobs', next: 'guard', roundWrapped: false });
    const prompt = await asked(/Constitution Save \(Vapors\)/);
    // Dead by something else meanwhile; the temporary hit points would show any damage taken.
    await spiked(0, 30);
    heard.gm.length = 0;
    await answer(prompt, 3);
    await quiet();
    const now = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; hp: object }>;
    expect(now.find((t) => t.id === 'guard')!.hp).toMatchObject({ current: 0, temp: 30 });
    expect(of('gm', 'area.damage')).toEqual([]);
  });

  it('extreme cold asks hour by hour, and the time passes meanwhile', async () => {
    await realDice(true);
    await prisma.map.update({ where: { id: mapId }, data: { sceneConditions: toJson([{ id: 'cold', label: 'Extreme cold', shown: true, effects: ['extremeCold'] }]) } });
    await passSceneTime(campaignId, 120);
    await answer(await asked(/Constitution Save/), 1);
    await answer(await asked(/Constitution Save/, 2), 30);
    await until(async () => (await heroNow()).exhaustionLevel === 1, 'one level');
    await quiet();
    expect(asks()).toHaveLength(2);
    await prisma.map.update({ where: { id: mapId }, data: { sceneConditions: toJson([]) } });
  });

  it('a save that keeps it from 0 hit points: it falls, and the answer brings it to 1', async () => {
    await realDice(true);
    await sheet({ hp: { maximum: 60, current: 5, temporary: 0 }, activeEffects: [{ name: 'Stand', source: { kind: 'feature', name: 'Stand' }, modifiers: [{ kind: 'zeroHpSave', ability: 'con', dc: 10, dcStep: 5 }] }] });
    await hold(effect({ name: 'Stand', source: { kind: 'feature', name: 'Stand' }, modifiers: [{ kind: 'zeroHpSave', ability: 'con', dc: 10, dcStep: 5 }] }));
    await changeCharacterHitPoints(getSocketInstance(), campaignId, heroId, -12);
    const prompt = await asked(/Constitution Save \(Stand\)/);
    expect((await heroNow()).hp.current).toBe(0);
    await answer(prompt, 15);
    await until(async () => (await heroNow()).hp.current === 1, '1 hit point');
    expect((await heroNow() as { zeroHpSaves?: object }).zeroHpSaves).toEqual({ Stand: 1 });
  });

  it('a ward asks who attacks before the attack: it is refused until the number is in', async () => {
    await realDice(true);
    await hold(effect({ name: 'Sanctuary', source: { kind: 'feature', name: 'Sanctuary' }, modifiers: [{ kind: 'ward', ability: 'wis', dc: 13 }] }), 'wolf');
    const attack = () => ask('combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'wolf', roll: { expression: '1d20' }, weapon: { name: 'Club' } }, 'alice');
    expect(await attack()).toMatchObject({ ok: false, error: expect.stringContaining('first you make a Wisdom save') });
    const prompt = await asked(/Wisdom Save/);
    expect(await attack()).toMatchObject({ ok: false });
    expect(asks()).toHaveLength(1);
    await answer(prompt, 20);
    await quiet();
    expect(await attack()).toMatchObject({ ok: true });
  });

  it('a forced march asks for its saves, and the day goes on the sheet with them', async () => {
    await realDice(true);
    const day = { dayId: randomUUID(), characterIds: [heroId, bobId], pace: 'normal', hours: 9, perCharacter: { pounds: 1, gallons: 1 }, hotWeather: false } as unknown as Parameters<typeof applyTravel>[2];
    const sent = await applyTravel(campaignId, ids.gm, day);
    expect(sent!.characters.map((c) => c.status)).toEqual(['by-hand', 'applied']);
    await answer(await asked(/Constitution Save \(Forced march\)/), 2);
    await until(async () => (await heroNow()).exhaustionLevel === 1, 'the level');
    expect((await applyTravel(campaignId, ids.gm, day))!.characters.map((c) => c.status)).toEqual(['already-applied', 'already-applied']);
  });

  it('the days between adventures: each check and the save are asked, and the DM is told what came of them', async () => {
    await realDice(true);
    const downtime = (activity: object) => applyDowntime(campaignId, ids.gm, { downtimeId: randomUUID(), days: 5, characters: [{ characterId: heroId, lifestyle: 'none', activity }] } as unknown as Parameters<typeof applyDowntime>[2]);
    const sent = await downtime({ kind: 'work', checks: [{ skill: 'athletics', dc: 15 }, { skill: 'insight', dc: 15 }], costCp: 0, daysNeeded: 5, gainCp: 1200, complication: 0 });
    expect(sent.characters[0]).toMatchObject({ status: 'applied', asked: true });
    expect(sent.characters[0]).not.toHaveProperty('ventured');
    expect(await answer(await asked(/Athletics/), 18)).toMatchObject({ ok: true, total: 18 });
    await answer(await asked(/Insight/), 4);
    const line = await until(() => lines().find((t) => t.startsWith('Hero: Strength (Athletics)') || /Athletics.*18, passed/.test(t)), 'the line');
    expect(line).toMatch(/18, passed.*4, failed/);
    expect(lines('alice').some((t) => /passed/.test(t))).toBe(false);
  });

  it('a sentient item: the owner is asked for the check and the save, and the DM is told', async () => {
    await realDice(true);
    await sheet({ inventory: [{ name: 'Ford sword', quantity: 1 }] });
    const kept = await setLore(campaignId, heroId, { inventoryIndex: 0, expectedName: 'Ford sword', mind: { scores: { int: 12, wis: 10, cha: 16 }, voice: 'speech', senses: { hearing: 60 }, languages: ['Common'], purpose: 'Guard the ford' } }) as { body: { lore: { id: string } } };
    const secretId = kept.body.lore.id;
    // Its owner does not know of the mind: nothing may tell them, so the app rolls.
    expect((await contestMind(campaignId, heroId, { secretId })).body).toMatchObject({ rolled: true });
    expect(asks()).toEqual([]);
    const rowsNow = ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { inventory: object[] }).inventory;
    await sheet({ inventory: rowsNow.map((r) => ({ ...r, mind: { voice: 'speech' } })) });
    expect((await contestMind(campaignId, heroId, { secretId })).body).toMatchObject({ rolled: false, asked: true });
    await answer(await asked(/Charisma Check/), 2);
    await until(() => lines().some((t) => /Hero 2: /.test(t)), 'who wins');
    expect((await controlOwner(campaignId, heroId, { secretId })).body).toMatchObject({ rolled: false, asked: true });
    await answer(await asked(/Charisma Save/), 1);
    await until(() => lines().some((t) => /is charmed for/.test(t)), 'the charm');
    expect(await rows()).toBe(1);
  });

  it('a save the player must not know of is rolled by the app, and nobody is asked', async () => {
    await realDice(true);
    const held = await ask('effect.apply', { targets: [{ tokenId: 'hero' }], effect: saveEnds, hidden: true });
    expect(held).toMatchObject({ ok: true });
    fight('hero');
    await ask('initiative.next', {});
    await until(async () => (await saveRolls()).length === 1, 'the roll');
    expect(asks()).toEqual([]);
  });

  it('counts only for a character its sender plays, and ends with the connection', async () => {
    await realDice(true, 'bob', heroId);
    await hold(saveEnds);
    fight('hero');
    await ask('initiative.next', {});
    await until(async () => (await saveRolls()).length === 1, 'the roll');
    await realDice(false, 'bob', heroId);
    const other = await server.connectAndAuth(await server.loginAs(ids.alice), campaignId);
    await other.timeout(5000).emitWithAck('dice.hand', { characterIds: [heroId] });
    expect(await throwsRealDice(campaignId, { targetCharacterId: heroId })).toBe(true);
    other.disconnect();
    await until(async () => !(await throwsRealDice(campaignId, { targetCharacterId: heroId })), 'the switch to go');
  });
});
