// Added for Mistwarden on 2027-01-01.
/**
 * What an asked check is for (services/checkPurposes.ts) and what follows from it, with two players at the table: something
 * found, a contest of two skills, a trap disarmed with tools, a die another gave, Help outside a fight, and the Search action.
 * What a player hears of a search is the same whether there was something to find or not.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { backgroundWork } from '../../utils/backgroundWork';
import { toJson } from '../../utils/prisma-json';
import type { CheckOutcome } from '../../services/checkPurposes';
import { clearRollRequests, type CheckPrompt, type CheckState } from '../../services/rollRequests';
import { clearStealth } from '../../services/stealth';
import { holdStandIns } from '../../utils/standIns';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { RateLimiter } from '../shared';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
type Heard = Array<[string, Record<string, unknown>]>;
const heard: Record<Who, Heard> = { gm: [], alice: [], bob: [] };
let server: WsTestServer;
let campaignId: string, mapId: string, aliceId: string, bobId: string;

type Answer = { ok: boolean; error?: string; warning?: string; request?: CheckState; total?: number | null; success?: boolean; rollId?: string; die?: object; search?: { total: number; rollId: string }; economy?: { action?: boolean }; helped?: string };
const call = (who: Who, event: string, payload: unknown = {}) => sockets[who].timeout(5000).emitWithAck(event, payload) as Promise<Answer>;
const PERCEPTION = { kind: 'skill', skill: 'perception' };
const TOOLS = { kind: 'tool', tool: "Thieves' tools" };
const ask = async (targets: object[], check: object, extra: object = {}) => {
  const answer = await call('gm', 'check.request', { targets, check, ...extra });
  expect(answer).toMatchObject({ ok: true });
  return answer.request!;
};
const answer = (who: Who, request: CheckState, creatureId: string, extra: object = {}) => call(who, 'check.answer', { requestId: request.requestId, creatureId, ...extra });
/** Every socket has what was sent before this call. */
const settle = async () => { await backgroundWork.finished(); for (const who of WHO) await call(who, 'check.close', {}); };
const of = (who: Who, event: string) => heard[who].filter(([e]) => e === event).map(([, p]) => p);
/** The DM's last word on a request, and what it says of one creature. */
const last = async () => { await settle(); return of('gm', 'check.state').at(-1) as unknown as CheckState; };
const outcomeOf = async (creatureId: string) => (await last()).creatures.find((c) => c.creatureId === creatureId)?.outcome as CheckOutcome | undefined;
const hooks = async () => { await settle(); return of('gm', 'effect.hook') as Array<{ effect: string; text: string; tokenId?: string; outcome?: CheckOutcome; ask?: object }>; };
const expressionOf = async (a: { rollId?: string }) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: a.rollId } })).expression;
const automation = (value: object) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
/** The first d20 of these answers shows this value, and every other die its highest. */
const showing = async <T>(face: number, run: () => Promise<T>): Promise<T> => {
  const random = jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 20);
  try { return await run(); } finally { random.mockRestore(); }
};
const data = (extra: object = {}) => ({
  level: 5, proficiencyBonus: 3, hp: { current: 30, maximum: 30, temporary: 0 }, conditions: [],
  stats: { strength: { score: 10 }, dexterity: { score: 14 }, charisma: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 14 } },
  skills: { perception: { proficient: true }, insight: { proficient: true } }, inventory: [], ...extra,
});
const THIEF = { inventory: [{ name: "Thieves' Tools", quantity: 1 }], proficiencies: { tools: "Thieves' tools" } };
const sheet = (id: string, extra: object = {}) => prisma.character.update({ where: { id }, data: { data: toJson(data(extra)) } });
const heldBy = async (id: string) => (((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { grantedDice?: unknown[] }).grantedDice ?? []);
const tok = (id: string, x: number, extra: object = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const tokens = () => [
  tok('aldra', 1, { characterId: aliceId, controlledBy: ids.alice, type: 'player', disposition: null }),
  tok('brannoc', 2, { characterId: bobId, controlledBy: ids.bob, type: 'player', disposition: null }),
  tok('goblin', 6, { visible: false, statBlock: { abilities: { dex: 14 }, skills: { stealth: 6 } } }),
  tok('bandit', 7, { statBlock: { abilities: { cha: 10 }, skills: { deception: 2 } } }),
  tok('wisp', 8),
];
const DOOR = randomUUID();
const door = (extra: object = {}) => ({ id: DOOR, x1: 500, y1: 0, x2: 500, y2: 50, type: 'door-closed', secret: true, findDc: 15, ...extra });
const trap = (extra: object = {}) => prisma.mapArea.create({ data: {
  mapId, kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: 175, anchorY: 425, label: 'Dart trap', audience: 'GM', hiddenFromPlayers: true, detectDc: 15, disableDc: 15, ...extra,
} as never });
const armed = async (id: string) => !(await prisma.mapArea.findUniqueOrThrow({ where: { id } })).disabled;
const combatant = (tokenId: string, characterId: string | null = null): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId });
const fight = () => setState(campaignId, { active: true, round: 1, currentTokenId: 'aldra', combatants: [combatant('aldra', aliceId), combatant('bandit')] });

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await prisma.user.create({ data: { email: `asked-${who}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Asked ${who}` } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Asked ${runId}`, ownerId: ids.gm, vibeSettings: {} } })).id;
  const pc = async (who: Who, name: string) => (await prisma.character.create({ data: { userId: ids[who], campaignId, name, npc: false, gameSystem: 'FIFTH_EDITION', data: toJson(data()) } })).id;
  aliceId = await pc('alice', 'Aldra');
  bobId = await pc('bob', 'Brannoc');
  await prisma.campaignMembership.createMany({ data: WHO.map((who) => ({ userId: ids[who], campaignId, role: who === 'gm' ? 'GM' as const : 'PLAYER' as const, characterIds: who === 'gm' ? [] : [who === 'alice' ? aliceId : bobId] })) });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: Record<string, unknown>) => heard[who].push([event, payload]));
  }
});

beforeEach(async () => {
  // The cases together ask more than one user is allowed at once, and no limit is what this file is about.
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
  clearRollRequests();
  clearStealth(campaignId);
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), wallSegments: toJson([door()]), lightingEnabled: false } });
  await automation({ standardActions: 'auto' });
  await sheet(aliceId);
  await sheet(bobId);
  await settle();
  for (const who of WHO) heard[who] = [];
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearRollRequests();
  clearStealth(campaignId);
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('a check to find something', () => {
  it('takes the trap\'s own DC, and a success tells the DM what to show; nothing is shown by itself', async () => {
    const { id: areaId } = await trap();
    const purpose = { kind: 'trap', areaId };
    const request = await ask([{ tokenId: 'aldra' }, { tokenId: 'brannoc' }], PERCEPTION, { purpose });
    expect(request).toMatchObject({ dc: 15, showDc: false, purpose, verdict: null });
    await showing(10, () => answer('alice', request, aliceId));
    expect(await outcomeOf(aliceId)).toEqual({ kind: 'trap', found: true, areaId, mapId, name: 'Dart trap' });
    await showing(9, () => answer('bob', request, bobId));
    expect(await outcomeOf(bobId)).toEqual({ kind: 'trap', found: false });
    expect(await last()).toMatchObject({ status: 'done', successes: 1, verdict: null });
    expect((await hooks()).map((h) => h.text)).toEqual(['Aldra finds a trap: Dart trap.']);
    expect(await prisma.mapArea.findUniqueOrThrow({ where: { id: areaId } })).toMatchObject({ hiddenFromPlayers: true });
  });

  it('takes the secret door\'s own DC', async () => {
    const request = await ask([{ tokenId: 'aldra' }], PERCEPTION, { purpose: { kind: 'secretDoor', mapId, wallId: DOOR } });
    expect(request.dc).toBe(15);
    await showing(10, () => answer('alice', request, aliceId));
    expect(await outcomeOf(aliceId)).toEqual({ kind: 'secretDoor', found: true, mapId, wallId: DOOR });
  });

  it('compares with the Stealth a hidden creature keeps, a tie finding nothing', async () => {
    await showing(8, () => call('gm', 'stealth.roll', { tokenId: 'goblin' })); // 14
    const purpose = { kind: 'hidden', tokenId: 'goblin' };
    const tie = await ask([{ tokenId: 'aldra' }], PERCEPTION, { purpose });
    expect(tie.dc).toBeNull();
    await showing(9, () => answer('alice', tie, aliceId));
    expect(await outcomeOf(aliceId)).toEqual({ kind: 'hidden', found: false, creatures: [{ tokenId: 'goblin', name: 'goblin', stealth: 14, found: false }] });
    const over = await ask([{ tokenId: 'aldra' }], PERCEPTION, { purpose: { kind: 'hidden' } });
    await showing(10, () => answer('alice', over, aliceId));
    expect(await outcomeOf(aliceId)).toEqual({ kind: 'hidden', found: true, creatures: [{ tokenId: 'goblin', name: 'goblin', stealth: 14, found: true }] });
  });

  it('is compared with what hid, and where, as the DM asked', async () => {
    await showing(8, () => call('gm', 'stealth.roll', { tokenId: 'goblin' })); // 14
    const requests = [await ask([{ tokenId: 'aldra' }], PERCEPTION, { purpose: { kind: 'hidden', tokenId: 'goblin' } }), await ask([{ tokenId: 'aldra' }], PERCEPTION, { purpose: { kind: 'hidden' } })];
    // Since then it hides better, and the table looks at another map.
    await showing(20, () => call('gm', 'stealth.roll', { tokenId: 'goblin' }));
    const road = await prisma.map.create({ data: { campaignId, name: 'Road', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: road.id } });
    try {
      for (const request of requests) {
        await showing(10, () => answer('alice', request, aliceId));
        expect(await outcomeOf(aliceId)).toEqual({ kind: 'hidden', found: true, creatures: [{ tokenId: 'goblin', name: 'goblin', stealth: 14, found: true }] });
      }
    } finally { await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } }); }
  });

  it('lists a neutral creature that hides, and none of the searcher\'s own side', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), tok('deer', 9, { disposition: 'neutral', statBlock: { abilities: { dex: 14 } } })]) } });
    await showing(3, () => call('gm', 'stealth.roll', { tokenId: 'deer' })); // 5
    await showing(3, () => call('bob', 'stealth.roll', { tokenId: 'brannoc' }));
    const request = await ask([{ tokenId: 'aldra' }], PERCEPTION, { purpose: { kind: 'hidden' } });
    await showing(10, () => answer('alice', request, aliceId));
    expect(await outcomeOf(aliceId)).toEqual({ kind: 'hidden', found: true, creatures: [{ tokenId: 'deer', name: 'deer', stealth: 5, found: true }] });
    fight();
    await showing(10, () => call('alice', 'economy.use', { tokenId: 'aldra', action: 'search' }));
    expect((await hooks()).at(-1)!.text).toBe('aldra searches: 15. Finds deer (Stealth 5).');
  });

  it('is refused for what is not there, has no DC, or would tell the DC', async () => {
    const { id: bare } = await trap({ detectDc: null });
    const { id: areaId } = await trap();
    const refused = async (purpose: object, extra: object = {}, check: object = PERCEPTION) => (await call('gm', 'check.request', { targets: [{ tokenId: 'aldra' }], check, purpose, ...extra })).error;
    expect(await refused({ kind: 'trap', areaId: randomUUID() })).toBe('That trap is not on this map');
    expect(await refused({ kind: 'trap', areaId: bare })).toMatch(/no DC to find/);
    expect(await refused({ kind: 'secretDoor', mapId, wallId: randomUUID() })).toBe('That is no secret door on this map');
    expect(await refused({ kind: 'hidden', tokenId: 'goblin' })).toMatch(/no Stealth/);
    expect(await refused({ kind: 'trap', areaId }, { dc: 12 })).toMatch(/own DC/);
    expect(await refused({ kind: 'trap', areaId }, { showDc: true })).toMatch(/something to find/);
    expect(await refused({ kind: 'trap', areaId }, {}, { kind: 'save', ability: 'dex' })).toMatch(/saving throw/);
  });

  it('reads to both players as a check for nothing, whether it finds something or not', async () => {
    const { id: areaId } = await trap();
    await showing(8, () => call('gm', 'stealth.roll', { tokenId: 'goblin' }));
    const shape = (list: Heard) => list.map(([e, p]) => [e, JSON.stringify(p, (key, v: unknown) => (['requestId', 'id', 'timestamp', 'rollId'].includes(key) ? 0 : v))]);
    const listens: Array<Record<'alice' | 'bob', unknown>> = [];
    const answers: unknown[] = [];
    for (const purpose of [undefined, { kind: 'trap', areaId }, { kind: 'secretDoor', mapId, wallId: DOOR }, { kind: 'hidden', tokenId: 'goblin' }, { kind: 'hidden' }]) {
      for (const face of [3, 19]) {
        await settle();
        for (const who of WHO) heard[who] = [];
        const request = await ask([{ tokenId: 'aldra' }, { tokenId: 'brannoc' }], PERCEPTION, { ...(purpose && { purpose }) });
        const { rollId: _a, ...alice } = await showing(face, () => answer('alice', request, aliceId));
        const { rollId: _b, ...bob } = await showing(face, () => answer('bob', request, bobId));
        await settle();
        answers.push({ face, alice, bob });
        listens.push({ alice: shape(heard.alice), bob: shape(heard.bob) });
      }
    }
    for (let i = 2; i < listens.length; i++) {
      expect(answers[i]).toEqual(answers[i % 2]);
      expect(listens[i]).toEqual(listens[i % 2]);
    }
    const text = JSON.stringify(listens);
    for (const word of ['purpose', 'outcome', 'Dart trap', areaId, 'goblin', 'secret', 'found', 'dc']) expect(text).not.toContain(`"${word}"`);
    // Each player is asked of their own creature alone.
    expect(JSON.stringify(heard.bob.filter(([e]) => e.startsWith('check.')))).not.toContain(aliceId);
  });

  it('is sent again to a player who comes back as a check for nothing', async () => {
    const { id: areaId } = await trap();
    await ask([{ tokenId: 'aldra' }], PERCEPTION, { purpose: { kind: 'trap', areaId } });
    await settle();
    heard.alice = [];
    sockets.alice.emit('reactions.request_state');
    for (let i = 0; i < 50 && !of('alice', 'check.prompt').length; i++) await settle();
    expect(Object.keys(of('alice', 'check.prompt')[0]).sort()).toEqual(['characterId', 'check', 'creatureId', 'label', 'name', 'requestId', 'tokenId']);
  });
});

describe('a contest of two skills', () => {
  const against = (target: object) => ({ kind: 'contest', against: target, check: { kind: 'skill', skill: 'deception' } });

  it('rolls for the DM\'s creature by itself, and says who wins', async () => {
    const request = await showing(10, () => ask([{ tokenId: 'aldra' }], { kind: 'skill', skill: 'insight' }, { purpose: against({ tokenId: 'bandit' }) }));
    await settle();
    // 12 against what Aldra rolls: 1d20 + 5.
    await showing(8, () => answer('alice', request, aliceId));
    expect(await last()).toMatchObject({ status: 'done', verdict: null, dc: null });
    expect(await outcomeOf(aliceId)).toEqual({ kind: 'contest', result: 'won', against: { creatureId: 'bandit', name: 'bandit', total: 12 } });
    expect((await hooks()).at(-1)!.text).toBe('Aldra wins the contest: 13 against 12 for bandit.');
    // Nothing of the other side reaches the player but the roll's own line.
    expect(JSON.stringify(heard.alice.filter(([e]) => e.startsWith('check.')))).not.toMatch(/bandit|deception|contest/i);
  });

  it('changes nothing on a tie', async () => {
    const request = await showing(11, () => ask([{ tokenId: 'aldra' }], { kind: 'skill', skill: 'insight' }, { purpose: against({ tokenId: 'bandit' }) }));
    await showing(8, () => answer('alice', request, aliceId));
    expect(await outcomeOf(aliceId)).toMatchObject({ result: 'tie' });
  });

  it('asks the other side\'s player for their own skill, and waits for it', async () => {
    const request = await ask([{ tokenId: 'aldra' }], { kind: 'skill', skill: 'insight' }, { purpose: against({ tokenId: 'brannoc' }) });
    await settle();
    expect(of('bob', 'check.prompt')).toEqual([expect.objectContaining({ creatureId: bobId, label: 'Charisma (Deception) Check', check: { kind: 'skill', skill: 'deception', ability: 'cha' } })]);
    expect(of('alice', 'check.prompt')).toEqual([expect.objectContaining({ creatureId: aliceId, label: 'Wisdom (Insight) Check' })]);
    await showing(10, () => answer('alice', request, aliceId));
    expect(await outcomeOf(aliceId)).toBeUndefined();
    await showing(20, () => answer('bob', request, bobId));
    expect(await outcomeOf(aliceId)).toMatchObject({ result: 'lost', against: { total: 20 } });
  });

  it('keeps the total of the side that sneaks alone, whichever it is, and tells nobody else of it', async () => {
    const PERCEIVES = { kind: 'skill', skill: 'perception' };
    const SNEAKS = { kind: 'skill', skill: 'stealth' };
    const kept = async () => Object.fromEntries((await call('gm', 'stealth.compare') as Answer & { hidden: Array<{ tokenId: string; total: number }> }).hidden.map((h) => [h.tokenId, h.total]));
    // Alice plays Brannoc too, in Bob's place.
    holdStandIns(campaignId, [{ characterId: bobId, campaignId, ownerId: ids.bob, userId: ids.alice, sessionId: null }]);
    try {
      const sneaking = await ask([{ tokenId: 'aldra' }], SNEAKS, { purpose: { kind: 'contest', against: { tokenId: 'brannoc' }, check: PERCEIVES } });
      await answer('alice', sneaking, aliceId, { typed: { total: 15 } });
      await answer('bob', sneaking, bobId, { typed: { total: 12 } });
      expect(await outcomeOf(aliceId)).toMatchObject({ result: 'won', against: { total: 12 } });
      expect(await kept()).toEqual({ aldra: 15 });
      // What the guard made out is a check as any other: both who play him read it.
      expect(of('alice', 'check.answered').at(-1)).toMatchObject({ creatureId: bobId, total: 12 });
      expect(JSON.stringify(heard.bob)).not.toMatch(/"(total|result)":15\b/);

      clearStealth(campaignId);
      for (const who of WHO) heard[who] = [];
      const watching = await ask([{ tokenId: 'aldra' }], PERCEIVES, { purpose: { kind: 'contest', against: { tokenId: 'brannoc' }, check: SNEAKS } });
      await answer('bob', watching, bobId, { typed: { total: 19 } });
      await answer('alice', watching, aliceId, { typed: { total: 11 } });
      expect(await outcomeOf(aliceId)).toMatchObject({ result: 'lost', against: { total: 19 } });
      expect(await kept()).toEqual({ brannoc: 19 });
      expect(of('bob', 'stealth.kept')).toEqual([{ tokenId: 'brannoc', mapId, total: 19 }]);
      expect(of('alice', 'check.answered')[0]).toEqual({ requestId: watching.requestId, creatureId: bobId });
      expect(JSON.stringify(heard.alice)).not.toMatch(/"(total|result)":19\b/);
    } finally { holdStandIns(campaignId, []); }
  });

  it('leaves the DM\'s creature to the DM where Search and the like are not automatic', async () => {
    await automation({ standardActions: 'suggest' });
    const request = await ask([{ tokenId: 'aldra' }], { kind: 'skill', skill: 'insight' }, { purpose: against({ tokenId: 'bandit' }) });
    await settle();
    expect((await last()).missing).toEqual([aliceId, 'bandit']);
    expect(request.creatures.map((c) => [c.creatureId, c.against])).toEqual([[aliceId, undefined], ['bandit', true]]);
    expect((await call('gm', 'check.request', { targets: [{ tokenId: 'aldra' }], check: PERCEPTION, purpose: against({ characterId: aliceId }) })).error).toMatch(/two creatures/);
  });
});

describe('the Search action in a fight', () => {
  const search = (extra: object = {}) => call('alice', 'economy.use', { tokenId: 'aldra', action: 'search', ...extra });

  it('rolls Perception and compares it, the DM alone told', async () => {
    await showing(8, () => call('gm', 'stealth.roll', { tokenId: 'goblin' }));
    fight();
    const done = await showing(10, () => search());
    expect(done).toMatchObject({ ok: true, economy: { action: true }, search: { total: 15, rollId: expect.any(String) } });
    expect(Object.keys(done).sort()).toEqual(['economy', 'ok', 'search']);
    expect(await expressionOf(done.search!)).toBe('1d20+5');
    expect((await hooks()).filter((h) => h.effect === 'Search')).toEqual([{
      effect: 'Search', text: 'aldra searches: 15. Finds goblin (Stealth 14).', tokenId: 'aldra',
      outcome: { kind: 'hidden', found: true, creatures: [{ tokenId: 'goblin', name: 'goblin', stealth: 14, found: true }] },
    }]);
    for (const who of ['alice', 'bob'] as const) expect(JSON.stringify(heard[who])).not.toMatch(/goblin|"outcome"|Stealth/);
  });

  it('takes the total thrown by hand', async () => {
    fight();
    expect(await search({ typed: { total: 21 } })).toMatchObject({ ok: true, search: { total: 21 } });
    expect((await hooks()).at(-1)).toMatchObject({ text: 'aldra searches: 21. Nobody hides from it here.', outcome: { found: false, creatures: [] } });
    expect((await search({ typed: { total: 21 } })).ok).toBe(false); // the action is used
  });

  it('asks the DM with Suggest, a ready request with it, and only marks the action by hand', async () => {
    await automation({ standardActions: 'suggest' });
    fight();
    expect(await search()).toEqual({ ok: true, economy: expect.objectContaining({ action: true }) });
    const told = (await hooks()).at(-1)!;
    expect(told).toMatchObject({ effect: 'Search', tokenId: 'aldra', ask: { targets: [{ tokenId: 'aldra' }], check: PERCEPTION, purpose: { kind: 'hidden' } } });
    expect(await call('gm', 'check.request', told.ask)).toMatchObject({ ok: true });
    await automation({ standardActions: 'manual' });
    fight();
    for (const who of WHO) heard[who] = [];
    expect(await search()).toEqual({ ok: true, economy: expect.anything() });
    expect(await hooks()).toEqual([]);
  });
});

describe('disarming a trap with an asked check', () => {
  const disarm = (areaId: string, extra: object = {}) => ({ purpose: { kind: 'disarm', areaId, ...extra } });

  it('rolls thieves\' tools with the sheet\'s proficiency, and at the trap\'s DC disarms it', async () => {
    await sheet(aliceId, THIEF);
    const { id } = await trap();
    const request = await ask([{ tokenId: 'aldra' }], TOOLS, disarm(id));
    expect(request).toMatchObject({ dc: 15, label: "Dexterity (Thieves' tools) Check" });
    const rolled = await showing(10, () => answer('alice', request, aliceId));
    expect(await expressionOf(rolled)).toBe('1d20+5');
    expect(rolled).not.toHaveProperty('success');
    expect(await outcomeOf(aliceId)).toMatchObject({ kind: 'disarm', success: true, applied: true, areaId: id });
    expect(await armed(id)).toBe(false);
  });

  it('leaves it armed below the DC, or sets it off where the DM said so', async () => {
    await sheet(aliceId, THIEF);
    const { id } = await trap();
    for (const setsOff of [false, true]) {
      const request = await ask([{ tokenId: 'aldra' }], TOOLS, disarm(id, { setsOff }));
      await showing(2, () => answer('alice', request, aliceId));
      expect(await outcomeOf(aliceId)).toMatchObject({ success: false, applied: true, setOff: setsOff });
    }
    expect(of('gm', 'trigger.fired')).toHaveLength(1);
  });

  it('only proposes it with Suggest, with the body of trap.disarm', async () => {
    await automation({ standardActions: 'suggest' });
    await sheet(aliceId, THIEF);
    const { id } = await trap();
    const request = await ask([{ tokenId: 'aldra' }], TOOLS, disarm(id));
    await showing(10, () => answer('alice', request, aliceId));
    const outcome = await outcomeOf(aliceId) as Extract<CheckOutcome, { kind: 'disarm' }>;
    expect(outcome).toMatchObject({ success: true, applied: false, disarm: { areaId: id, tokenId: 'aldra', total: 15, how: 'tools', setsOff: false } });
    expect(await armed(id)).toBe(true);
    expect(await call('gm', 'trap.disarm', outcome.disarm)).toMatchObject({ ok: true, disabled: true });
  });

  it('stays with the DMs after a reload until it is sent or put away, and sent twice sets the trap off once', async () => {
    await automation({ standardActions: 'suggest' });
    await sheet(aliceId, THIEF);
    const { id } = await trap({ onceOnly: false });
    const waiting = async () => {
      await settle();
      heard.gm = [];
      sockets.gm.emit('reactions.request_state');
      await new Promise((resolve) => setTimeout(resolve, 300));
      return of('gm', 'check.state') as unknown as CheckState[];
    };
    const failed = async () => {
      const request = await ask([{ tokenId: 'aldra' }], TOOLS, disarm(id, { setsOff: true }));
      await showing(2, () => answer('alice', request, aliceId));
      await settle();
      return request.requestId;
    };
    const requestId = await failed();
    const [again] = await waiting();
    expect(again).toMatchObject({ requestId, status: 'done' });
    const body = (again.creatures[0].outcome as Extract<CheckOutcome, { kind: 'disarm' }>).disarm!;
    expect(body).toMatchObject({ requestId, setsOff: true });
    heard.gm = [];
    const answers = await Promise.all([call('gm', 'trap.disarm', body), call('gm', 'trap.disarm', body)]);
    expect(answers.map((a) => a.ok)).toEqual([true, true]);
    expect(await outcomeOf(aliceId)).toEqual({ kind: 'disarm', success: false, applied: true, areaId: id, setOff: true });
    expect(of('gm', 'trigger.fired')).toHaveLength(1);
    expect(await waiting()).toEqual([]);
    // Another one the DM only puts away.
    const second = await failed();
    expect(await call('gm', 'check.close', { requestId: second })).toMatchObject({ ok: true });
    expect(await waiting()).toEqual([]);
  });

  it('warns the DM of missing tools, rolls plain Dexterity without proficiency, and asks for other tools in general', async () => {
    const { id } = await trap();
    const bare = await call('gm', 'check.request', { targets: [{ tokenId: 'aldra' }], check: TOOLS, ...disarm(id) });
    expect(bare).toMatchObject({ ok: true, warning: "Aldra carries no thieves' tools" });
    expect(await expressionOf(await answer('alice', bare.request!, aliceId))).toBe('1d20+2');
    await sheet(aliceId, { proficiencies: { tools: "Smith's tools" } });
    const smith = await ask([{ tokenId: 'aldra' }, { tokenId: 'bandit' }], { kind: 'tool', tool: "Smith's tools", ability: 'int' }, { dc: 10 });
    expect(smith.label).toBe("Intelligence (Smith's tools) Check");
    expect(await expressionOf(await answer('alice', smith, aliceId))).toBe('1d20+3');
    expect((await call('gm', 'check.request', { targets: [{ tokenId: 'aldra' }], check: { kind: 'tool', tool: "Smith's tools" } })).error).toMatch(/ability/);
  });

  it('is for one creature, with tools or Arcana', async () => {
    const { id } = await trap();
    const refused = async (targets: object[], check: object) => (await call('gm', 'check.request', { targets, check, ...disarm(id) })).error;
    expect(await refused([{ tokenId: 'aldra' }, { tokenId: 'brannoc' }], TOOLS)).toMatch(/One creature/);
    expect(await refused([{ tokenId: 'aldra' }], PERCEPTION)).toMatch(/tools or Intelligence \(Arcana\)/);
    expect(await refused([{ tokenId: 'aldra' }], { kind: 'skill', skill: 'arcana' })).toMatch(/magic trap/);
  });
});

describe('dice others gave', () => {
  const INSPIRATION = { die: 8, from: 'Lia', featureName: 'Bardic Inspiration' };
  const GUIDANCE = { die: 4, from: 'Brannoc', featureName: 'Guidance' };

  it('Guidance cast through character.die.grant is rolled into the total and the verdict, and used up', async () => {
    await sheet(bobId, { spellcasting: { cantrips: ['Guidance'] } });
    expect(await call('bob', 'character.die.grant', { fromCharacterId: bobId, spell: 'Guidance', toCharacterId: aliceId })).toMatchObject({ ok: true, die: { ...GUIDANCE, on: ['check'] } });
    const request = await ask([{ characterId: aliceId }], PERCEPTION, { dc: 23, showDc: true });
    // 17 + 5 alone is 22: the d4 makes it.
    const rolled = await showing(17, () => answer('alice', request, aliceId, { die: { index: 0, ...GUIDANCE } }));
    expect(rolled).toMatchObject({ ok: true, success: true });
    expect(rolled.total).toBeGreaterThan(22);
    expect(await expressionOf(rolled)).toBe('1d20+5+1d4');
    expect(await heldBy(aliceId)).toEqual([]);
    const second = await ask([{ characterId: aliceId }], PERCEPTION);
    expect((await answer('alice', second, aliceId, { die: { index: 0, ...GUIDANCE } })).ok).toBe(false);
    expect(await answer('alice', second, aliceId)).toMatchObject({ ok: true }); // still to answer
  });

  it('is for the rolls it names: Resistance for a save, Bardic Inspiration for either', async () => {
    await sheet(aliceId, { grantedDice: [{ die: 4, from: 'Brannoc', featureName: 'Resistance', on: ['save'] }, INSPIRATION] });
    const check = await ask([{ characterId: aliceId }], PERCEPTION);
    const resistance = { index: 0, die: 4, from: 'Brannoc', featureName: 'Resistance' };
    expect((await answer('alice', check, aliceId, { die: resistance })).error).toMatch(/not for this roll/);
    expect(await expressionOf(await answer('alice', check, aliceId, { die: { index: 1, ...INSPIRATION } }))).toMatch(/\+1d8$/);
    const save = await ask([{ characterId: aliceId }], { kind: 'save', ability: 'wis' });
    expect(await expressionOf(await answer('alice', save, aliceId, { die: resistance }))).toMatch(/\+1d4$/);
    expect(await heldBy(aliceId)).toEqual([]);
  });

  it('is taken off with a typed total, which holds it already, and never by another or from a creature without a sheet', async () => {
    await sheet(aliceId, { grantedDice: [INSPIRATION] });
    const request = await ask([{ characterId: aliceId }, { tokenId: 'bandit' }], PERCEPTION);
    const die = { index: 0, ...INSPIRATION };
    expect((await answer('bob', request, aliceId, { die })).ok).toBe(false);
    expect((await answer('gm', request, 'bandit', { die, bonus: 0 })).error).toMatch(/character sheet/);
    expect(await heldBy(aliceId)).toHaveLength(1);
    expect(await answer('alice', request, aliceId, { die: { ...die, index: 1 }, typed: { total: 19 } })).toMatchObject({ ok: false });
    expect(await answer('alice', request, aliceId, { die, typed: { total: 19 } })).toMatchObject({ ok: true, total: 19 });
    expect(await heldBy(aliceId)).toEqual([]);
  });
});

describe('Help with an asked check', () => {
  it('outside a fight gives the next asked check advantage, once, and takes no turn', async () => {
    expect(await call('bob', 'economy.use', { tokenId: 'brannoc', action: 'help', help: 'check', targetTokenId: 'aldra' })).toEqual({ ok: true, helped: 'aldra' });
    for (const expression of ['2d20kh1+5', '1d20+5']) {
      const request = await ask([{ tokenId: 'aldra' }], PERCEPTION);
      await settle();
      expect((of('alice', 'check.prompt').at(-1) as unknown as CheckPrompt).d20).toEqual(expression.startsWith('2') ? { mode: 'advantage' } : undefined);
      expect(await expressionOf(await answer('alice', request, aliceId))).toBe(expression);
    }
    expect((await call('bob', 'economy.use', { tokenId: 'aldra', action: 'help', help: 'check', targetTokenId: 'brannoc' })).ok).toBe(false);
    expect((await call('bob', 'economy.use', { tokenId: 'brannoc', action: 'help', help: 'check', targetTokenId: 'goblin' })).error).toBe('Token not found');
  });

  it('is over with that check also where the table keeps standard actions by hand, and where the DM rolls for the player', async () => {
    const help = () => call('bob', 'economy.use', { tokenId: 'brannoc', action: 'help', help: 'check', targetTokenId: 'aldra' });
    const held = () => prisma.activeEffect.count({ where: { campaignId } });
    await automation({ standardActions: 'manual' });
    await help();
    await answer('alice', await ask([{ tokenId: 'aldra' }], PERCEPTION), aliceId);
    expect(await held()).toBe(0);
    await automation({ standardActions: 'auto' });
    for (const npc of [false, true]) {
      // A sheet not every member reads is rolled in secret, for its player to see.
      await prisma.character.update({ where: { id: aliceId }, data: { npc } });
      try {
        await help();
        expect(await held()).toBe(1);
        await answer('gm', await ask([{ tokenId: 'aldra' }], PERCEPTION), aliceId);
        expect({ npc, held: await held() }).toEqual({ npc, held: 0 });
      } finally { await prisma.character.update({ where: { id: aliceId }, data: { npc: false } }); }
    }
  });

  it('is set by the DM for each creature, whatever the table does with conditions, and told to that player alone', async () => {
    for (const conditionsOnRolls of ['auto', 'manual']) {
      await automation({ standardActions: 'auto', conditionsOnRolls });
      for (const who of WHO) heard[who] = [];
      const request = await ask([{ tokenId: 'aldra', helped: true }, { tokenId: 'brannoc' }], PERCEPTION);
      await settle();
      expect(of('alice', 'check.prompt')).toEqual([expect.objectContaining({ helped: true, d20: { mode: 'advantage' } })]);
      expect(JSON.stringify(of('bob', 'check.prompt'))).not.toMatch(/helped|advantage/);
      expect(await expressionOf(await answer('alice', request, aliceId))).toBe('2d20kh1+5');
      expect(await expressionOf(await answer('bob', request, bobId))).toBe('1d20+5');
    }
    const cancelled = await ask([{ tokenId: 'aldra', helped: true }], PERCEPTION);
    expect(await expressionOf(await answer('alice', cancelled, aliceId, { mode: 'disadvantage' }))).toBe('1d20+5');
    expect((await call('gm', 'check.request', { targets: [{ tokenId: 'aldra', helped: true }], check: { kind: 'save', ability: 'dex' } })).error).toMatch(/ability check/);
  });
});

describe('a switch for a situation the app cannot know, on an asked check', () => {
  const lore = (does: 'adv' | 'double', skill: string, ability: string) => ({ featuresAndTraits: [{ name: 'Test Lore', description: '', effects: [{
    name: 'Test Lore', source: { kind: 'feature', name: 'Test Lore' }, modifiers: [{ kind: 'situation', on: { kind: 'check', ability, skill }, does, text: 'about old stonework' }],
  }] }] });
  const KEY = 'Test Lore: about old stonework';
  const purposeOf = async (a: { rollId?: string }) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: a.rollId } })).purpose;

  it('in a contest goes by each side\'s own check, and the log names that one', async () => {
    // Both have it for Insight, which the other side alone is asked for.
    await sheet(aliceId, lore('double', 'insight', 'wis'));
    await sheet(bobId, lore('double', 'insight', 'wis'));
    const request = await ask([{ tokenId: 'aldra' }], PERCEPTION, { purpose: { kind: 'contest', against: { tokenId: 'brannoc' }, check: { kind: 'skill', skill: 'insight' } } });
    await settle();
    expect(of('alice', 'check.prompt')).toEqual([expect.not.objectContaining({ offers: expect.anything() })]);
    expect(of('bob', 'check.prompt')).toMatchObject([{ offers: [{ key: KEY, does: 'double', plus: 3 }] }]);
    const plain = await answer('alice', request, aliceId, { told: [KEY] });
    const doubled = await answer('bob', request, bobId, { told: [KEY] });
    expect([await expressionOf(plain), await expressionOf(doubled)]).toEqual(['1d20+5', '1d20+5+3']);
    expect(await purposeOf(plain)).toMatch(/Perception/);
    expect(await purposeOf(plain)).not.toMatch(/Insight|Test Lore/);
    expect(await purposeOf(doubled)).toMatch(/Insight.*Test Lore/);
    expect(await purposeOf(doubled)).not.toMatch(/Perception/);
  });

  it('with help too, and conditions kept by hand, throws two d20 and keeps one, once', async () => {
    await automation({ standardActions: 'auto', conditionsOnRolls: 'manual' });
    await sheet(aliceId, lore('adv', 'perception', 'wis'));
    const request = await ask([{ tokenId: 'aldra', helped: true }], PERCEPTION);
    await settle();
    expect(of('alice', 'check.prompt')).toMatchObject([{ helped: true, d20: { mode: 'advantage' }, d20Told: { mode: 'advantage' } }]);
    expect(await expressionOf(await answer('alice', request, aliceId, { told: [KEY] }))).toBe('2d20kh1+5');
  });
});
