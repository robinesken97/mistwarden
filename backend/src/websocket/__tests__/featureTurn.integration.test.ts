// Added for Mistwarden on 2026-12-13.
/**
 * What a character's features do as the turn passes (services/featureTurn.ts),
 * over the initiative events: SRD 5.1 Survivor at the turn start, the rage
 * hint at its end, Thief's Reflexes where the combat starts, Superior
 * Inspiration and Perfect Self where initiative is rolled, and the Regenerate
 * spell effect. The campaign's `effectClock` setting `manual` only says it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charA: string;
let gm: ClientSocket;
let player: ClientSocket;
const open: ClientSocket[] = [];

type Hook = { text: string; characterId?: string };
let toGm: Hook[] = [];
let toOwner: Hook[] = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Polls `ok` until it holds (or `ms` pass): the hook and the sheet change come after the initiative event, so a fixed sleep races them on a slow runner. */
const until = async (ok: () => boolean | Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms;
  while (!(await ok()) && Date.now() < end) await sleep(50);
};
/** Both the DM and the owner hear a feature's line: wait for both, or a late one leaks into the next test. */
const heard = (n = 1) => until(() => toGm.length >= n && toOwner.length >= n);
const hpIs = (current: number) => async () => (await stored()).hp.current === current;
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<{ ok: boolean }>((resolve) => { socket.emit(event, payload, resolve); });
const combatant = (tokenId: string, characterId: string | null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: characterId ? 'player' : 'npc', disposition: null, characterId,
});
const sheet = (extra: Record<string, unknown>) => toJson({ characterName: 'Aria', hp: { current: 40, maximum: 100, temporary: 0 }, stats: { constitution: { score: 16 } }, ...extra });
const setSheet = (extra: Record<string, unknown>) => prisma.character.update({ where: { id: charA }, data: { data: sheet(extra) } });
const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: charA } })).data as {
  hp: { current: number }; featuresAndTraits: Array<{ uses?: { used: number }; pool?: { used: number } }>;
};
const setMode = (mode: 'manual' | 'suggest' | null) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: mode ? { effectClock: mode } : {} } });
/** The order: Aria's token, then the goblin. */
const order = () => setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('tokA', charA), combatant('gob', null)] });
const start = async () => { gm.emit('initiative.start'); await sleep(300); };
const next = async () => { gm.emit('initiative.next'); await sleep(300); };
const rollA = async () => { gm.emit('initiative.roll', { tokenId: 'tokA', mapId }); await sleep(400); };

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `ftu-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Ftu ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Ftu ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charA = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: sheet({}) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charA] },
  ] });
  const tok = (id: string, extra: Record<string, unknown> = {}) => ({
    id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
    conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
  });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([tok('tokA', { characterId: charA, controlledBy: playerId, type: 'player' }), tok('gob')]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  open.push(gm, player);
  gm.on('effect.hook', (h: Hook) => toGm.push(h));
  player.on('effect.hook', (h: Hook) => toOwner.push(h));
});

beforeEach(async () => {
  toGm = [];
  toOwner = [];
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await setMode(null);
  await setSheet({});
  clearState(campaignId);
  order();
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('a healing with dice, at the start of the turn', () => {
  const vigor = (current: number, when?: string[]) => ({ featuresAndTraits: [{ name: 'Test Vigor', effects: [{ name: 'Test Vigor', source: { kind: 'feature', name: 'Test Vigor' }, modifiers: [{ kind: 'turn', hook: { at: 'turnStart', do: 'heal', dice: { count: 2, sides: 4 }, amount: 10 }, ...(when && { when }) }] }] }], hp: { current, maximum: 100, temporary: 0 } });
  it('rolls the dice in the log and gives what they come to', async () => {
    await setSheet(vigor(70));
    await start();
    await heard();
    const healed = (await stored()).hp.current - 70;
    expect(healed).toBeGreaterThanOrEqual(12);
    expect(healed).toBeLessThanOrEqual(18);
    expect(toOwner[0].text).toBe(`Test Vigor: heals ${healed}`);
    expect(await prisma.diceRoll.findFirst({ where: { campaignId, label: 'Test Vigor' } })).toMatchObject({ expression: '2d4+10', result: healed });
  });
  it('by hand it is said with its dice; at 0 hit points, and without its state, there is none', async () => {
    await setMode('manual');
    await setSheet(vigor(70));
    await start();
    await heard();
    expect([toOwner[0].text, (await stored()).hp.current]).toEqual(['Test Vigor: heals 2d4 + 10 (apply it by hand)', 70]);
    await setMode(null);
    for (const data of [vigor(0), vigor(70, ['state:test-stance'])]) {
      clearState(campaignId);
      order();
      toOwner = [];
      await setSheet(data);
      await start();
      await sleep(200);
      expect([toOwner.filter((h) => h.text.startsWith('Test Vigor')), (await stored()).hp.current]).toEqual([[], data.hp.current]);
    }
  });
});

describe('Survivor, at the start of the turn', () => {
  const champion = (current: number) => ({ classes: [{ name: 'Fighter', level: 18 }], featuresAndTraits: [{ name: 'Survivor' }], hp: { current, maximum: 100, temporary: 0 } });

  it('heals 5 + Constitution modifier at half hit points or less, and tells the DM and the owner', async () => {
    await setSheet(champion(40));
    await start();
    await heard();
    expect((await stored()).hp.current).toBe(48);
    expect(toGm.map((h) => h.text)).toEqual(['Survivor: heals 8']);
    expect(toOwner.map((h) => h.text)).toEqual(['Survivor: heals 8']);
  });

  it('does nothing above half or at 0 hit points', async () => {
    await setSheet(champion(60));
    await start();
    expect((await stored()).hp.current).toBe(60);
    await next(); await next(); // the goblin, then Aria again at 0
    await setSheet(champion(0));
    await next(); await next();
    expect((await stored()).hp.current).toBe(0);
    expect(toGm).toEqual([]);
  });

  it('only says it where the campaign keeps the clock by hand', async () => {
    await setMode('manual');
    await setSheet(champion(40));
    await start();
    await heard();
    expect((await stored()).hp.current).toBe(40);
    expect(toGm.map((h) => h.text)).toEqual(['Survivor: heals 8 (apply it by hand)']);
  });
});

describe('a rage at the end of the turn', () => {
  const barbarian = (level: number) => ({ classes: [{ name: 'Barbarian', level }], activeEffects: [{ name: 'Rage' }] });

  it('ends where the clock is on auto and nothing kept it up, one kept by hand too', async () => {
    await setSheet(barbarian(5));
    await start();
    setState(campaignId, { ...getState(campaignId), dice: { tokA: 'screen' } });
    expect(await player.timeout(5000).emitWithAck('initiative.endTurn', { tokenId: 'tokA', turnId: getState(campaignId).turnId })).toMatchObject({ ok: true });
    await heard();
    expect(toGm.map((h) => h.text)).toEqual([expect.stringMatching(/^Rage: is over: no attack on an enemy and no damage taken/)]);
    expect((await stored() as { activeEffects?: unknown[] }).activeEffects).toEqual([]);
  });

  it('is said to end unless it was kept up, and not with Persistent Rage', async () => {
    await setMode('suggest');
    await setSheet(barbarian(5));
    await start();
    await next(); // Aria's turn ends
    await heard();
    expect(toGm.map((h) => h.text)).toEqual([expect.stringMatching(/^Rage: ends now unless you attacked a hostile creature or took damage/)]);
    toGm = [];
    await setSheet(barbarian(15));
    await next(); await next(); // the goblin, then Aria's turn ends again
    expect(toGm).toEqual([]);
  });
});

describe('Thief\'s Reflexes, where the combat starts', () => {
  it('says the second turn', async () => {
    await setSheet({ classes: [{ name: 'Rogue', level: 17 }], featuresAndTraits: [{ name: "Thief's Reflexes" }] });
    await start();
    await heard();
    expect(toOwner.map((h) => h.text)).toEqual([expect.stringMatching(/^Thief's Reflexes: take a second turn in the first round, at your initiative minus 10/)]);
  });
});

describe('initiative, rolled', () => {
  const bard = (used: number) => ({ classes: [{ name: 'Bard', level: 20 }], featuresAndTraits: [{ name: 'Bardic Inspiration', uses: { max: 4, used, recharge: 'long' } }] });
  const monk = (used: number) => ({ classes: [{ name: 'Monk', level: 20 }], featuresAndTraits: [{ name: 'Ki', pool: { max: { class: 'monk' }, used, recharge: 'short' } }] });

  it('Superior Inspiration gives a use back when none is left, and not otherwise', async () => {
    await setSheet(bard(4));
    await rollA();
    await heard();
    expect((await stored()).featuresAndTraits[0].uses?.used).toBe(3);
    expect(toOwner.map((h) => h.text)).toEqual(['Superior Inspiration: gives back 1 to Bardic Inspiration']);
    await rollA();
    expect((await stored()).featuresAndTraits[0].uses?.used).toBe(3);
    expect(toOwner).toHaveLength(1);
  });

  it('Perfect Self gives 4 ki points back at 0, into the pool', async () => {
    await setSheet(monk(20));
    await rollA();
    await heard();
    expect((await stored()).featuresAndTraits[0].pool?.used).toBe(16);
    expect(toGm.map((h) => h.text)).toEqual(['Perfect Self: gives back 4 to Ki']);
  });

  it('only says it where the campaign keeps the clock by hand', async () => {
    await setMode('manual');
    await setSheet(monk(20));
    await rollA();
    await heard();
    expect((await stored()).featuresAndTraits[0].pool?.used).toBe(20);
    expect(toGm.map((h) => h.text)).toEqual(['Perfect Self: gives back 4 to Ki (apply it by hand)']);
  });
});

describe('the Regenerate spell effect', () => {
  it('heals 1 hit point at the start of each of the target\'s turns', async () => {
    await setSheet({});
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: srdSpellEffect('Regenerate') })).toMatchObject({ ok: true });
    await start();
    await until(hpIs(41));
    expect((await stored()).hp.current).toBe(41);
    await next(); await next();
    await until(hpIs(42));
    expect((await stored()).hp.current).toBe(42);
    await heard(2);
  });

  it('only says it where the campaign keeps the clock by hand, and heals on suggest', async () => {
    await setMode('manual');
    await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: srdSpellEffect('Regenerate') });
    await start();
    await heard();
    expect((await stored()).hp.current).toBe(40);
    expect(toGm.map((h) => h.text)).toEqual(['Regenerate: heals 1 (apply it by hand)']);
    await setMode('suggest');
    await next(); await next();
    await until(hpIs(41));
    expect((await stored()).hp.current).toBe(41);
    await heard(2);
  });
});

describe('half a Flurry of Blows the sheet noted itself', () => {
  const marks = [{ id: 'f', name: 'Flurry of Blows' }, { id: 's', name: 'Stunning Strike' }];
  const left = async () => ((await stored()) as unknown as { riderUses?: unknown[] }).riderUses;

  it('ends where a fight begins and where it ends', async () => {
    await setSheet({ riderUses: marks });
    await start();
    await until(async () => (await left())?.length === 1);
    expect(await left()).toEqual([marks[1]]);
    await setSheet({ riderUses: marks });
    gm.emit('initiative.end');
    await until(async () => (await left())?.length === 1);
    expect(await left()).toEqual([marks[1]]);
  });

  it('ends with a rest the DM passes for the table, not with minutes', async () => {
    await setSheet({ riderUses: marks });
    expect(await call(gm, 'time.pass', { minutes: 10 })).toMatchObject({ ok: true });
    expect(await left()).toEqual(marks);
    expect(await call(gm, 'time.pass', { rest: 'short' })).toMatchObject({ ok: true });
    expect(await left()).toEqual([marks[1]]);
  });
});
