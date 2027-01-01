/**
 * Over the socket: rules a fight applies by itself (Help over after a check, gear that takes the action) and the optional
 * combat actions a campaign may switch on (utils/rules/tableRules.ts).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { readEffects } from '../../utils/rules/effects/model';
import { noteOutcome } from '../../services/turnEvents';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { afterTokenMoved } from '../../services/tokenMoved';
import { clearOffers, openFor } from '../../services/reactions';
import { CLIMBING, clearContests, HELPED, MARKED, type Contest } from '../../services/turnEconomy';
import { clearState, getState, setState, type CombatantEntry, type TurnEconomy } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;

type Answer = { ok: boolean; done?: boolean; spent?: boolean; error?: string; economy?: TurnEconomy; contest?: Contest; warning?: string };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
const effects = () => prisma.activeEffect.findMany({ where: { campaignId } });
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const sheet = (extra: Record<string, unknown> = {}) => ({ characterName: 'Brann', race: 'Human', hp: { current: 10, maximum: 10, temporary: 0 }, ...extra });
const setRules = (value: Record<string, unknown>) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(value) } });
const setSheet = (extra: Record<string, unknown>) => prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet(extra)) } });

type Extra = Record<string, unknown>;
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
/** Brann at x 1, the cultist next to him at x 2, Mira (friendly) at x 3. */
const placeTokens = (changes: Record<string, Extra> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, ...changes.brann }),
  tok('cultist', 2, changes.cultist),
  tok('mira', 3, { disposition: 'friendly', ...changes.mira }),
]) } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `auto-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Actions ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Auto ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Loft', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation({});
  await setRules({});
  await setSheet({});
  await placeTokens();
  clearOffers();
  clearContests();
  clearState(campaignId);
  setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', 'player'), combatant('cultist', 'npc'), combatant('mira', 'npc')] });
  gm.emit('initiative.start');
  await sleep(250);
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

const roll = (socket: ClientSocket, data: Extra) => new Promise<void>((resolve) => {
  socket.once('dice.rolled', () => resolve());
  socket.emit('dice.roll', data);
});

describe('Help with a task', () => {
  const helped = () => call(gm, 'economy.use', { tokenId: 'mira', action: 'help', help: 'check', targetTokenId: 'brann' });
  const names = async () => (await effects()).map((row) => readEffects([row.effect])![0].name);

  it('is over once the helped creature has rolled one ability check, not after another roll', async () => {
    expect((await helped()).ok).toBe(true);
    await roll(player, { expression: '1d20', kind: 'save', characterId: charId });
    await sleep(150);
    expect(await names()).toEqual([HELPED]);
    await roll(player, { expression: '2d20kh1+2', kind: 'check', characterId: charId });
    await sleep(150);
    expect(await names()).toEqual([]);
  });

  it('is over once the helped creature has tried a door', async () => {
    await setSheet({ stats: { strength: { score: 10 } } });
    const door = { id: 'c1a5e7f0-0000-4000-8000-000000000001', x1: 50, y1: 400, x2: 50, y2: 450, type: 'door-locked', breakDc: 1 };
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([door]) } });
    expect((await helped()).ok).toBe(true);
    expect(await call(player, 'door.try', { doorId: door.id, how: 'force' })).toMatchObject({ ok: true, opened: true });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([]) } });
    expect(await names()).toEqual([]);
  });

  it('stays while standard actions are kept by hand', async () => {
    await helped();
    await automation({ standardActions: 'manual' });
    await roll(player, { expression: '1d20', kind: 'check', characterId: charId });
    await sleep(150);
    expect(await names()).toEqual([HELPED]);
  });
});

describe('gear used in a fight', () => {
  const drink = () => call(player, 'item.use', { characterId: charId, itemIndex: 0, itemName: 'Antitoxin' });

  it('takes the action, and is refused once it is used where the campaign marks by itself', async () => {
    await setSheet({ inventory: [{ name: 'Antitoxin', quantity: 3 }] });
    const state = getState(campaignId);
    state.combatants.find((c) => c.tokenId === 'brann')!.characterId = charId;
    setState(campaignId, state);
    await automation({ standardActions: 'auto' });
    expect(await drink()).toMatchObject({ ok: true, done: true });
    expect(economy('brann')).toMatchObject({ action: true });
    expect((await drink()).error).toContain('action is used');
  });

  it.each<[string, Extra, Extra]>([
    ['Hunting Trap', {}, { targetTokenId: 'cultist' }],
    ['Manacles', { targetTokenId: 'cultist' }, { targetTokenId: 'mira' }],
    ['Rope, hempen (50 feet)', { targetTokenId: 'cultist' }, { targetTokenId: 'mira' }],
    ['Chain (10 feet)', { targetTokenId: 'cultist' }, { targetTokenId: 'mira' }],
    ["Climber's Kit", {}, { targetTokenId: 'cultist' }],
    ['Lantern, hooded', { light: 'lit' }, {}],
  ])('takes one action for %s, and gives it back where the use is refused', async (itemName, good, refused) => {
    await setSheet({ inventory: [{ name: itemName, quantity: 2 }] });
    await placeTokens({ cultist: { conditions: ['stunned'] }, mira: { conditions: ['stunned'] } });
    const state = getState(campaignId);
    state.combatants.find((c) => c.tokenId === 'brann')!.characterId = charId;
    setState(campaignId, state);
    await automation({ standardActions: 'auto' });
    const use = (extra: Extra) => call(player, 'item.use', { characterId: charId, itemIndex: 0, itemName, ...extra });

    const no = await use(refused);
    expect(no.ok).toBe(false);
    expect(no.error).not.toContain('action is used');
    expect(economy('brann')?.action ?? false).toBe(false);
    expect(await use(good)).toMatchObject({ ok: true, done: true });
    expect(economy('brann')).toMatchObject({ action: true, bonus: false });
    expect((await use(good)).error).toContain('action is used');
    await prisma.mapArea.deleteMany({ where: { mapId } });
  });
});

describe('optional combat actions', () => {
  const contest = (extra: Extra) => call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, ...extra });
  const total = (n: number) => ({ typed: { total: n } });
  const decide = async (extra: Extra, attacker: string, target: string) => {
    const started = await contest(extra);
    expect(started.error).toBeUndefined();
    const contestId = started.contest!.id;
    expect((await call(player, 'contest.roll', { contestId, side: 'attacker', skill: attacker, ...total(20) })).error).toBeUndefined();
    return (await call(gm, 'contest.roll', { contestId, side: 'target', skill: target, ...total(2) })).contest!;
  };

  it('are refused while their rule is off, which is the default', async () => {
    for (const extra of [{ kind: 'disarm' }, { kind: 'overrun' }, { kind: 'climb' }, { kind: 'shove', shove: 'aside' }]) {
      expect((await contest(extra)).error).toBe('The campaign does not use this optional action');
    }
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'mark', targetTokenId: 'cultist' })).error).toBe('The campaign does not use this optional action');
    expect(economy('brann')).toMatchObject({ action: false });
  });

  it('disarms with an attack roll', async () => {
    await setRules({ disarm: true });
    const result = (await decide({ kind: 'disarm' }, 'attack', 'athletics')).result!;
    expect(result.text).toBe('brann disarms cultist: the item it held drops to the ground.');
    expect(economy('brann')).toMatchObject({ action: true });
  });

  it('opens the space of the target to an overrun, as a bonus action too', async () => {
    await setRules({ overrun: true });
    await decide({ kind: 'overrun', slot: 'bonus' }, 'athletics', 'athletics');
    expect(economy('brann')).toMatchObject({ bonus: true, action: false, passes: ['cultist'] });
  });

  it('takes the whole action for an overrun and a climb, not one attack, and gives it back where Sanctuary holds', async () => {
    await setRules({ overrun: true, climbOnto: true });
    await setSheet({ classes: [{ name: 'Fighter', level: 5 }], features: [] });
    await placeTokens({ cultist: { size: { width: 2, height: 2 } } });
    await automation({ standardActions: 'auto', effects: 'auto' });
    const ward = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'cultist', appliedById: gmId, effect: toJson({
      name: 'Sanctuary', source: { kind: 'spell', name: 'Sanctuary' }, modifiers: [{ kind: 'ward', ability: 'wis', dc: 40 }], duration: { until: 'manual' },
    }) } });
    for (const kind of ['overrun', 'climb']) {
      expect((await contest({ kind })).error).toContain('failed the save');
      expect(economy('brann')).toMatchObject({ action: false });
      expect(economy('brann')!.counted ?? []).toEqual([]);
    }
    await prisma.activeEffect.delete({ where: { id: ward.id } });
    expect((await contest({ kind: 'climb' })).error).toBeUndefined();
    expect(economy('brann')).toMatchObject({ action: true });
    expect(economy('brann')!.attacks).toBeUndefined();
    expect((await contest({ kind: 'overrun' })).error).toContain('action is used');
  });

  it('lets no player pose an effect as a mark', async () => {
    const answer = await call(player, 'effect.apply', {
      targets: [{ characterId: charId }], effect: { name: MARKED, source: { kind: 'feature', name: 'Mark', id: 'brann' }, modifiers: [], duration: { rounds: 1 } },
    });
    expect(answer.error).toBe('Only a won contest or the DM can put that on a creature');
    expect(await effects()).toHaveLength(0);
  });

  it('climbs only onto a bigger creature', async () => {
    await setRules({ climbOnto: true });
    expect((await contest({ kind: 'climb' })).error).toBe('The target is not big enough to climb onto');
    await placeTokens({ cultist: { size: { width: 2, height: 2 } } });
    await decide({ kind: 'climb' }, 'acrobatics', 'acrobatics');
    const [row] = await effects();
    expect(row.targetTokenId ?? row.targetCharacterId).toBe(charId);
    expect(readEffects([row.effect])![0]).toMatchObject({ name: CLIMBING, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv' }] });
  });

  it('shoves the target to the side', async () => {
    await setRules({ shoveAside: true });
    await decide({ kind: 'shove', shove: 'aside' }, 'athletics', 'athletics');
    const cultist = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'cultist')!;
    expect(cultist.position.x).toBe(2);
    expect(cultist.position.y).not.toBe(1);
  });

  it('marks a foe after an attack: the opportunity attack on it costs no reaction', async () => {
    await setRules({ markFoe: true });
    const state = getState(campaignId);
    const brann = state.combatants.find((c) => c.tokenId === 'brann')!;
    brann.economy = { ...brann.economy!, counted: [{ id: 'a', took: 'attack', attack: true }], reaction: true };
    setState(campaignId, state);
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'mark', targetTokenId: 'cultist' })).error).toBeUndefined();
    expect(readEffects([(await effects())[0].effect])![0]).toMatchObject({ name: MARKED, source: { id: 'brann' } });

    // The foe leaves on its own turn.
    gm.emit('initiative.next');
    await sleep(250);
    expect(getState(campaignId).currentTokenId).toBe('cultist');
    const from = { x: 2, y: 1 };
    const to = { x: 8, y: 1 };
    await placeTokens({ cultist: { position: to } });
    await afterTokenMoved({ campaignId, mapId, tokenId: 'cultist', from, to, kind: 'move' });
    const offer = openFor(campaignId, 'PLAYER', playerId).offers.find((o) => o.reactorTokenId === 'brann')!;
    expect(offer.text).toContain('It is marked');
    expect((await call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })).error).toBeUndefined();
    expect(economy('brann')).toMatchObject({ reaction: true, markStruck: getState(campaignId).turnId });

    // The attack the card gives is rolled, though the reaction was used already.
    const attack = await call(player, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'brann', targetTokenId: 'cultist', roll: { expression: '1d20+1' } });
    expect(attack.error).toBeUndefined();
    expect(economy('brann')).toMatchObject({ reaction: true });
    expect(economy('brann')!.counted).toHaveLength(1);
  });

  it('opens no mark after a grapple or a shove', async () => {
    await setRules({ markFoe: true });
    expect((await contest({ kind: 'shove' })).error).toBeUndefined();
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'mark', targetTokenId: 'cultist' })).error).toBe('A foe is marked as it is attacked: make the attack first');
  });

  it('tells the DM alone what a cleaving blow may carry over', async () => {
    await setRules({ cleave: true });
    await placeTokens({ cultist: { hp: { current: 0, max: 7, temp: 0 } } });
    const told: string[] = [];
    const heard: string[] = [];
    const onGm = (e: { text: string }) => told.push(e.text);
    const onPlayer = (e: { text: string }) => heard.push(e.text);
    gm.on('effect.hook', onGm);
    player.on('effect.hook', onPlayer);
    const event = {
      id: randomUUID(), stage: 'applied', attackKind: 'melee', actor: { tokenId: 'brann', mapId },
      targets: [{ creature: { tokenId: 'cultist' }, outcome: 'hit', damage: { amount: 12, applied: true, defenses: [] }, consequences: [{ kind: 'killed', status: 'applied' }] }],
    } as unknown as CombatEvent;
    await noteOutcome(server.io, campaignId, event, new Map());
    await noteOutcome(server.io, campaignId, event, new Map());
    await sleep(150);
    gm.off('effect.hook', onGm);
    player.off('effect.hook', onPlayer);
    expect(told).toEqual([expect.stringContaining('5 damage may carry over')]);
    expect(heard).toEqual([]);
  });
});
