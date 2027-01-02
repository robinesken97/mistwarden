// Added for Mistwarden on 2027-01-01.
/**
 * Sneaking as a group over the socket, with two players at the table (services/partyStealth.ts, stealth.ts, rollRequests.ts): a Stealth
 * check the DM asks for is kept as `stealth.roll` keeps one and is as secret, the DM rolls for creatures, and every sheet learns of its
 * own total alone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { TEST_PASSWORD, createTestUser } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearRollRequests, type CheckState } from '../../services/rollRequests';
import { clearStealth, type HiddenAgainst } from '../../services/stealth';
import { holdStandIns } from '../../utils/standIns';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { RateLimiter } from '../shared';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
const email = (who: string) => `party-stealth-${who}-${runId}@test.mistwarden.local`;
/** `carol` plays Cade and is not at the table. */
type Who = 'gm' | 'alice' | 'bob' | 'spec';
const WHO: Who[] = ['gm', 'alice', 'bob', 'spec'];
const ids = {} as Record<Who | 'carol', string>;
const sockets = {} as Record<Who, ClientSocket>;
type Heard = Array<[string, Record<string, unknown>]>;
const heard: Record<Who, Heard> = { gm: [], alice: [], bob: [], spec: [] };
const extra: ClientSocket[] = [];
let server: WsTestServer;
let campaignId: string, mapId: string, otherMapId: string, aldraId: string, brannocId: string, cadeId: string;

type Answer = {
  ok: boolean; error?: string; request?: CheckState; total?: number | null; rollId?: string; hidden?: HiddenAgainst[];
  rolls?: Array<{ tokenId: string; total: number; rollId: string }>; failed?: Array<{ tokenId: string; error: string }>;
};
const on = (socket: ClientSocket, event: string, payload: unknown = {}) => socket.timeout(8000).emitWithAck(event, payload) as Promise<Answer>;
const call = (who: Who, event: string, payload: unknown = {}) => on(sockets[who], event, payload);
/** What a socket has heard, once everything sent before this has arrived. */
const told = async (who: Who, prefix = '') => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await call(who, 'check.close', {});
  return heard[who].filter(([e]) => e.startsWith(prefix));
};
const STEALTH = { kind: 'skill', skill: 'stealth' };
const ask = async (targets: object[], more: object = {}) => (await call('gm', 'check.request', { targets, check: STEALTH, ...more })).request!;
const answer = (who: Who, r: CheckState, creatureId: string, more: object = {}) => call(who, 'check.answer', { requestId: r.requestId, creatureId, ...more });
const typed = (total: number) => ({ typed: { total } });
/** Token id → total, as the DM compares them. */
const kept = async () => Object.fromEntries((await call('gm', 'stealth.compare')).hidden!.map((h) => [h.tokenId, h.total]));
const rowOf = (a: { rollId?: string }) => prisma.diceRoll.findUniqueOrThrow({ where: { id: a.rollId } });

const data = () => ({
  level: 5, proficiencyBonus: 3, hp: { current: 30, maximum: 30, temporary: 0 }, conditions: [],
  stats: { dexterity: { score: 14 }, wisdom: { score: 10 } }, skills: { stealth: { bonus: 5 } },
});
const tok = (id: string, more: object = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...more,
});
const pc = (id: string, characterId: string, who: 'alice' | 'bob' | 'carol', more: object = {}) => tok(id, { characterId, controlledBy: ids[who], type: 'player', disposition: null, ...more });
const party = () => [pc('aldra', aldraId, 'alice'), pc('brannoc', brannocId, 'bob'), pc('cade', cadeId, 'carol')];
const creatures = () => [
  tok('goblin', { statBlock: { senses: 'passive Perception 9', skills: { stealth: 6 } } }),
  tok('ghoul', { visible: false, statBlock: { senses: 'passive Perception 10', abilities: { dex: 15 } } }),
  tok('ooze', { statBlock: { senses: 'blindsight 60 ft.' } }),
  tok('crate', { type: 'object' }),
];
const place = (list: object[], id = mapId) => prisma.map.update({ where: { id }, data: { tokens: toJson(list) } });
/** Another page of somebody's, as it comes to the table: what it is sent once it asks for what is open. */
async function page(who: Who): Promise<Heard> {
  const socket = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
  extra.push(socket);
  const list: Heard = [];
  socket.onAny((event: string, payload: Record<string, unknown>) => { list.push([event, payload]); });
  socket.emit('reactions.request_state');
  await new Promise((resolve) => setTimeout(resolve, 300));
  return list;
}
const sheets = (list: Heard) => list.filter(([e]) => e.startsWith('stealth.') && e !== 'stealth.hiding');

beforeAll(async () => {
  for (const who of [...WHO, 'carol'] as const) ids[who] = (await createTestUser({ email: email(who), displayName: `Party ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Party ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const character = async (who: 'alice' | 'bob' | 'carol', name: string) => (await prisma.character.create({ data: { userId: ids[who], campaignId, name, npc: false, gameSystem: 'FIFTH_EDITION', data: toJson(data()) } })).id;
  [aldraId, brannocId, cadeId] = [await character('alice', 'Aldra'), await character('bob', 'Brannoc'), await character('carol', 'Cade')];
  const role = { gm: 'GM', spec: 'SPECTATOR', alice: 'PLAYER', bob: 'PLAYER', carol: 'PLAYER' } as const;
  await prisma.campaignMembership.createMany({ data: ([...WHO, 'carol'] as const).map((who) => ({ userId: ids[who], campaignId, role: role[who], characterIds: [] })) });
  const map = (name: string) => prisma.map.create({ data: { campaignId, name, lightingEnabled: false, fogEnabled: false, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) } });
  [mapId, otherMapId] = [(await map('Crypt')).id, (await map('Road')).id];
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: Record<string, unknown>) => heard[who].push([event, payload]));
  }
});

beforeEach(async () => {
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
  clearRollRequests();
  clearStealth(campaignId);
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, rules: {}, automation: {} } });
  await place([...party(), ...creatures()]);
  await place([], otherMapId);
  for (const who of WHO) { await told(who); heard[who] = []; }
});

afterEach(() => { for (const s of extra.splice(0)) s.disconnect(); });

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

describe('a Stealth check the DM asks for', () => {
  it('is kept for the character\'s token on the map shown, by its sheet or its token, typed or rolled', async () => {
    const r = await ask([{ characterId: aldraId }, { tokenId: 'brannoc' }, { tokenId: 'goblin' }]);
    expect(await answer('alice', r, aldraId, typed(17))).toMatchObject({ ok: true, total: 17 });
    const bob = await answer('bob', r, brannocId);
    const goblin = await answer('gm', r, 'goblin');
    expect(await kept()).toEqual({ aldra: 17, brannoc: bob.total, goblin: goblin.total });
    expect(await rowOf(bob)).toMatchObject({ expression: '1d20+5', secret: true, purpose: 'Dexterity (Stealth) Check' });
    const last = (await told('gm', 'check.state')).at(-1)![1] as unknown as CheckState;
    expect(last.creatures.map((c) => c.result!.kept)).toEqual(['aldra', 'brannoc', 'goblin']);
  });

  it('keeps nothing of another check, which stays public, and nothing without a token on the map shown', async () => {
    const other = (await call('gm', 'check.request', { targets: [{ characterId: aldraId }], check: { kind: 'skill', skill: 'acrobatics' } })).request!;
    expect(await rowOf(await answer('alice', other, aldraId))).toMatchObject({ secret: false });
    await place([pc('brannoc', brannocId, 'bob'), ...creatures()]);
    await place([pc('aldra', aldraId, 'alice')], otherMapId);
    const r = await ask([{ tokenId: 'aldra' }]);
    expect((await answer('alice', r, aldraId, typed(20))).ok).toBe(true);
    expect(await kept()).toEqual({});
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: otherMapId } });
    expect(await kept()).toEqual({});
  });

  it('is read by its roller and the DM alone, live and in the history, whoever shares the character', async () => {
    holdStandIns(campaignId, [{ characterId: aldraId, campaignId, ownerId: ids.alice, userId: ids.bob, sessionId: null }]);
    try {
      const r = await ask([{ tokenId: 'aldra' }], { dc: 10, showDc: true });
      const mine = await answer('alice', r, aldraId, typed(23));
      expect(mine).toMatchObject({ ok: true, total: 23, success: true });
      // Bob stands in for Alice: his card ends, and says nothing of how it went.
      expect((await told('bob', 'check.')).slice(1)).toEqual([['check.answered', { requestId: r.requestId, creatureId: aldraId }], ['check.over', { requestId: r.requestId }]]);
      expect((await told('alice', 'check.answered'))[0][1]).toMatchObject({ total: 23 });
      for (const who of ['bob', 'spec'] as const) {
        expect((await told(who)).filter(([e]) => e.startsWith('dice.') || e.startsWith('stealth.'))).toEqual([]);
        const agent = request.agent(createTestApp());
        expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
        const { rolls } = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Array<{ id: string }> };
        expect(rolls.map((roll) => roll.id)).not.toContain(mine.rollId);
      }
      expect((await told('gm', 'dice.rolled')).map(([, p]) => p.id)).toContain(mine.rollId);
    } finally { holdStandIns(campaignId, []); }
  });

  it('rolled by the DM for a player\'s character tells that player only that their part is over', async () => {
    const r = await ask([{ tokenId: 'aldra' }], { dc: 10, showDc: true });
    expect((await answer('gm', r, aldraId, typed(19))).ok).toBe(true);
    expect((await told('alice')).map(([e, p]) => [e, Object.keys(p).sort()])).toEqual([
      ['check.prompt', expect.any(Array)], ['check.answered', ['creatureId', 'requestId']], ['check.over', ['requestId']],
    ]);
    expect(await kept()).toEqual({ aldra: 19 });
    expect(sheets(await page('alice'))).toEqual([]);
  });

  it('is rolled though the optional rule would pass it without dice, so that there is a total', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { autoSuccess: true } } });
    const r = await ask([{ tokenId: 'aldra' }], { dc: 2, showDc: true });
    const { total } = await answer('alice', r, aldraId);
    expect(total).toEqual(expect.any(Number));
    expect(await kept()).toEqual({ aldra: total });
  });

  it('tells the DM alone who sees the character clearly, as Hide does', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true, wallSegments: toJson([]) } });
    try {
      await answer('alice', await ask([{ tokenId: 'aldra' }]), aldraId, typed(17));
      const end = Date.now() + 5000;
      while (!heard.gm.some(([e, p]) => e === 'effect.hook' && /aldra hides in clear view of/.test(String(p.text)))) {
        if (Date.now() > end) throw new Error('the DM is not told');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      for (const who of ['alice', 'bob', 'spec'] as const) expect(await told(who, 'effect.hook')).toEqual([]);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false } });
    }
  });

  it('counts for surprise, and goes as any other total does: by an attack, and with the map', async () => {
    const entry = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: ['aldra', 'goblin'].map(entry) });
    const sneak = async () => answer('alice', await ask([{ tokenId: 'aldra' }]), aldraId, typed(20));
    await sneak();
    expect(await call('gm', 'surprise.suggest')).toEqual({ ok: true, surprised: ['goblin'], unknown: [] });
    clearState(campaignId);
    expect(await call('alice', 'combat.request', { mapId, kind: 'attack', actorTokenId: 'aldra', targetTokenId: 'goblin', roll: { expression: '1d20-30' } })).toEqual({ ok: true, eventId: expect.any(String), groupId: null });
    expect(await kept()).toEqual({});
    await sneak();
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: otherMapId } });
    expect(await kept()).toEqual({});
  });
});

describe('the party sneaks', () => {
  it('asks every player\'s character on the map shown in one step, and names those without a player at the table', async () => {
    const { request: r } = await call('gm', 'stealth.ask.party');
    expect(r).toMatchObject({ status: 'open', check: { kind: 'skill', skill: 'stealth', ability: 'dex' }, dc: null, verdict: null, missing: [aldraId, brannocId, cadeId], unasked: [cadeId] });
    for (const [who, creatureId] of [['alice', aldraId], ['bob', brannocId]] as const) {
      expect((await told(who, 'check.')).map(([e, p]) => [e, p.creatureId])).toEqual([['check.prompt', creatureId]]);
    }
    expect(await told('spec')).toEqual([]);
    await answer('alice', r!, aldraId, typed(12));
    await answer('bob', r!, brannocId, typed(8));
    await answer('gm', r!, cadeId, typed(15));
    expect(await kept()).toEqual({ aldra: 12, brannoc: 8, cade: 15 });
    const last = (await told('gm', 'check.state')).at(-1)![1];
    expect(last).toMatchObject({ status: 'done', verdict: null, unasked: [] });
    // Nobody reads another's.
    expect(JSON.stringify(await told('alice'))).not.toMatch(/"total":(8|15)\b/);
    expect(JSON.stringify(await told('bob'))).not.toMatch(/"total":(12|15)\b/);
  });

  it('leaves out the dead, an NPC with a sheet and another system\'s character; with nobody left it is refused', async () => {
    const npc = await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Baron', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(data()) } });
    const alien = await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Investigator', npc: false, gameSystem: 'HORROR_D100', data: {} } });
    await prisma.character.update({ where: { id: cadeId }, data: { data: toJson({ ...data(), hp: { current: 0, maximum: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 3 } }) } });
    try {
      const rest = [pc('cade', cadeId, 'carol'), tok('baron', { characterId: npc.id }), pc('alien', alien.id, 'bob'), ...creatures()];
      await place([pc('aldra', aldraId, 'alice'), ...rest]);
      expect((await call('gm', 'stealth.ask.party')).request!.missing).toEqual([aldraId]);
      clearRollRequests();
      await place(rest);
      expect(await call('gm', 'stealth.ask.party')).toEqual({ ok: false, error: 'No player\'s character is on the map the table is on' });
    } finally {
      await prisma.character.update({ where: { id: cadeId }, data: { data: toJson(data()) } });
      await prisma.character.deleteMany({ where: { id: { in: [npc.id, alien.id] } } });
    }
  });

  it('gives back the request that is open at a second press, also one made at the same moment', async () => {
    const [first, same] = await Promise.all([call('gm', 'stealth.ask.party'), call('gm', 'stealth.ask.party')]);
    await answer('alice', first.request!, aldraId, typed(12));
    const again = await call('gm', 'stealth.ask.party');
    expect([same, again].map((a) => a.request!.requestId)).toEqual([first.request!.requestId, first.request!.requestId]);
    expect(again.request!.missing).toEqual([brannocId, cadeId]);
    expect(await told('bob', 'check.')).toHaveLength(1);
    await call('gm', 'check.close', { requestId: first.request!.requestId });
    expect((await call('gm', 'stealth.ask.party')).request!.requestId).not.toBe(first.request!.requestId);
  });

  it('is the DM\'s alone', async () => {
    for (const who of ['alice', 'spec'] as const) expect((await call(who, 'stealth.ask.party')).ok).toBe(false);
    expect((await told('bob', 'check.'))).toEqual([]);
  });
});

describe('creatures hide', () => {
  it('rolls each its own in secret, keeps them, and names those it could not roll for', async () => {
    const made = await call('gm', 'stealth.roll.group', { tokenIds: ['goblin', 'ghoul', 'ooze', 'crate', 'gone', 'goblin'] });
    expect(made.rolls!.map((r) => r.tokenId)).toEqual(['goblin', 'ghoul']);
    expect(made.failed!.map((f) => f.tokenId)).toEqual(['ooze', 'crate', 'gone']);
    expect(await kept()).toEqual(Object.fromEntries(made.rolls!.map((r) => [r.tokenId, r.total])));
    expect((await Promise.all(made.rolls!.map(rowOf))).map((row) => [row.expression, row.secret])).toEqual([['1d20+6', true], ['1d20+2', true]]);
    expect((await call('gm', 'stealth.roll.group', { tokenIds: ['ooze', 'goblin'], bonus: 1, mode: 'advantage' })).failed).toEqual([]);
    for (const who of ['alice', 'bob', 'spec'] as const) expect(await told(who)).toEqual([]);
  });

  it('tells nobody of a roll for a player\'s token, and is the DM\'s alone', async () => {
    await call('gm', 'stealth.roll.group', { tokenIds: ['aldra'] });
    expect(await told('alice')).toEqual([]);
    for (const who of ['alice', 'spec'] as const) expect((await call(who, 'stealth.roll.group', { tokenIds: ['aldra'] })).ok).toBe(false);
  });

  it('rolls for a hundred within the time a page waits', async () => {
    const many = Array.from({ length: 100 }, (_, i) => tok(`g${i}`, { statBlock: { skills: { stealth: 1 } } }));
    await place([...party(), ...many]);
    expect((await call('gm', 'stealth.roll.group', { tokenIds: many.map((t) => t.id) })).rolls).toHaveLength(100);
  });
});

describe('what a sheet knows of its own total', () => {
  it('is told to every page of its roller alone, now and as one is opened', async () => {
    const second = await page('alice');
    await call('alice', 'stealth.roll', { tokenId: 'aldra', ...typed(16) });
    await answer('bob', await ask([{ tokenId: 'brannoc' }]), brannocId, typed(9));
    await call('gm', 'stealth.roll', { tokenId: 'ghoul', ...typed(21) });
    const [aldra, brannoc, ghoul] = [['aldra', 16], ['brannoc', 9], ['ghoul', 21]].map(([tokenId, total]) => ['stealth.kept', { tokenId, mapId, total }]);
    expect(await told('alice', 'stealth.')).toEqual([aldra]);
    expect(await told('bob', 'stealth.')).toEqual([brannoc]);
    expect(await told('spec', 'stealth.')).toEqual([]);
    expect(sheets(await told('gm', 'stealth.'))).toEqual([ghoul]);
    expect(sheets(second)).toEqual([aldra]);
    expect(sheets(await page('alice'))).toEqual([aldra]);
    expect(sheets(await page('bob'))).toEqual([brannoc]);
    expect(sheets(await page('spec'))).toEqual([]);
    expect(sheets(await page('gm'))).toEqual([ghoul]);
  });

  it('is its own after a reload too, where the DM rolled that token anew', async () => {
    await call('alice', 'stealth.roll', { tokenId: 'aldra', ...typed(16) });
    await call('gm', 'stealth.roll', { tokenId: 'aldra', ...typed(5) });
    expect(sheets(await page('alice'))).toEqual([['stealth.kept', { tokenId: 'aldra', mapId, total: 16 }]]);
    expect(await kept()).toEqual({ aldra: 5 });
    await call('alice', 'stealth.roll', { tokenId: 'aldra', ...typed(11) });
    expect(sheets(await page('alice'))).toEqual([['stealth.kept', { tokenId: 'aldra', mapId, total: 11 }]]);
  });

  it('the DM is told of every total that stands, whoever rolled it, and nobody else', async () => {
    heard.gm = []; heard.alice = [];
    await call('alice', 'stealth.roll', { tokenId: 'aldra', ...typed(16) });
    expect((await told('gm', 'stealth.hiding')).at(-1)).toEqual(['stealth.hiding', { mapId, hidden: [{ tokenId: 'aldra', total: 16 }] }]);
    expect((await page('gm')).filter(([e]) => e === 'stealth.hiding')).toEqual([['stealth.hiding', { mapId, hidden: [{ tokenId: 'aldra', total: 16 }] }]]);
    await call('alice', 'stealth.clear', { tokenId: 'aldra' });
    expect((await told('gm', 'stealth.hiding')).at(-1)).toEqual(['stealth.hiding', { mapId, hidden: [] }]);
    expect(await told('alice', 'stealth.hiding')).toEqual([]);
  });

  it('is not told of a token hidden from its player since', async () => {
    await call('alice', 'stealth.roll', { tokenId: 'aldra' });
    await place([pc('aldra', aldraId, 'alice', { visible: false }), pc('brannoc', brannocId, 'bob'), ...creatures()]);
    heard.alice = [];
    expect(sheets(await page('alice'))).toEqual([]);
    await call('gm', 'stealth.clear', { party: true });
    expect(await told('alice', 'stealth.')).toEqual([]);
  });

  it('ends as the DM clears it, and as the table goes to another map', async () => {
    await call('alice', 'stealth.roll', { tokenId: 'aldra' });
    await call('gm', 'stealth.clear', { tokenId: 'aldra' });
    expect((await told('alice', 'stealth.')).at(-1)).toEqual(['stealth.ended', { tokenId: 'aldra' }]);
    await call('alice', 'stealth.roll', { tokenId: 'aldra' });
    heard.alice = []; heard.bob = [];
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    await agent.put(`/api/campaigns/${campaignId}/maps/${otherMapId}/set-current`).expect(200);
    expect(await told('alice', 'stealth.')).toEqual([['stealth.ended', { tokenId: 'aldra' }]]);
    expect(await told('bob', 'stealth.')).toEqual([]);
  });

  it('ends with a fight that ran; an order emptied before its start keeps it and says nothing', async () => {
    await call('alice', 'stealth.roll', { tokenId: 'aldra', ...typed(16) });
    const order = (active: boolean) => setState(campaignId, {
      active, round: active ? 1 : 0, currentTokenId: active ? 'aldra' : null,
      combatants: [{ tokenId: 'aldra', mapId, name: 'aldra', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: null, characterId: null }],
    });
    const end = async () => {
      heard.gm = []; heard.alice = [];
      sockets.gm.emit('initiative.end');
      while (!heard.gm.some(([e]) => e === 'initiative.state')) await new Promise((resolve) => setTimeout(resolve, 10));
    };
    order(false);
    await end();
    expect(await told('alice', 'stealth.')).toEqual([]);
    expect(await kept()).toEqual({ aldra: 16 });
    order(true);
    await end();
    expect(await told('alice', 'stealth.')).toEqual([['stealth.ended', { tokenId: 'aldra' }]]);
    expect(await kept()).toEqual({});
  });
});

describe('the party stops sneaking', () => {
  it('in one step, each sheet told of its own token, the creatures still hidden', async () => {
    await call('alice', 'stealth.roll', { tokenId: 'aldra' });
    await call('bob', 'stealth.roll', { tokenId: 'brannoc' });
    await call('gm', 'stealth.roll.group', { tokenIds: ['cade', 'goblin'] });
    for (const who of WHO) { await told(who); heard[who] = []; }
    expect(await call('gm', 'stealth.clear', { party: true })).toEqual({ ok: true });
    expect(Object.keys(await kept())).toEqual(['goblin']);
    expect(await told('alice')).toEqual([['stealth.ended', { tokenId: 'aldra' }]]);
    expect(await told('bob')).toEqual([['stealth.ended', { tokenId: 'brannoc' }]]);
    expect(await told('spec')).toEqual([]);
    expect(sheets(await told('gm', 'stealth.')).map(([, p]) => p.tokenId)).toEqual(['cade']);
  });

  it('also where the DM rolled in place of a player\'s own total, which that player\'s sheet still shows', async () => {
    await call('alice', 'stealth.roll', { tokenId: 'aldra' });
    await call('gm', 'stealth.roll', { tokenId: 'aldra' });
    heard.alice = [];
    await call('gm', 'stealth.clear', { party: true });
    expect(await told('alice')).toEqual([['stealth.ended', { tokenId: 'aldra' }]]);
  });

  it('is the DM\'s alone, and names no single token', async () => {
    expect((await call('alice', 'stealth.clear', { party: true })).ok).toBe(false);
    expect((await call('gm', 'stealth.clear', { party: true, tokenId: 'aldra' })).ok).toBe(false);
  });
});
