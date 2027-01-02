// Added for Mistwarden on 2027-01-02.
/**
 * Mounted combat (SRD 5.1) over real sockets and the token route: what getting on and off costs, a mount its rider leads and
 * one that acts alone, staying in the saddle, and opportunity attacks on rider or mount (services/riding.ts, services/unseating.ts, reactions.ts).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma } from '../../config/database';
import { backgroundWork } from '../../utils/backgroundWork';
import { readTokens, toJson } from '../../utils/prisma-json';
import type { CombatEventSent, CombatSavePrompt } from '../../utils/rules/effects/combatEvent';
import { clearFalls } from '../../services/landing';
import { clearUnseated } from '../../services/unseating';
import { resendInitiative } from '../../services/initiative';
import { clearOffers, opportunityOf, type ReactionOffer } from '../../services/reactions';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
type Told = { effect: string; text: string; tokenId?: string; ride?: { id?: string; undo?: string } };
type Reply = { ok: boolean; error?: string; undo?: string; eventId?: string; warning?: string };
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, heroId: string;
const sockets = {} as Record<Who, ClientSocket>;
const agents = {} as Record<'gm' | 'alice', ReturnType<typeof request.agent>>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (more: object = {}) => ({
  characterName: 'Aldra', level: 5, race: 'Human', proficiencyBonus: 3, baseSpeed: 30, speedMode: 'computed', acMode: 'manual', armorClass: 14, conditions: [], inventory: [],
  stats: { strength: stat(10), dexterity: stat(10), constitution: stat(12), intelligence: stat(10), wisdom: stat(10), charisma: stat(10) },
  hp: { maximum: 100, current: 100, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, classes: [{ name: 'Fighter', level: 5 }], ...more,
});
type Tok = ReturnType<typeof tok>;
const tok = (id: string, x: number, more: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 5 }, size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], controlledBy: null, characterId: null, type: 'npc',
  disposition: 'hostile', hp: { current: 100, max: 100, temp: 0 }, statBlock: { ac: 12, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }, ...more,
});
const hero = (x: number, more: Record<string, unknown> = {}) => tok('hero', x, { characterId: heroId, controlledBy: ids.alice, type: 'player', disposition: null, hp: null, statBlock: null, ...more });
const horse = (x: number, more: Record<string, unknown> = {}) => tok('horse', x, {
  controlledBy: ids.alice, disposition: 'friendly', size: { width: 2, height: 2 }, statBlock: { ac: 11, creatureType: 'Large beast', speed: '60 ft.', abilities: { str: 18, dex: 12, con: 13, int: 2, wis: 12, cha: 7 } }, ...more,
});
const riding = (more: Record<string, unknown> = {}) => hero(5, { mountedOn: 'horse', mountActs: 'withRider', ...more });
const orc = (x: number, more: Record<string, unknown> = {}) => tok('orc', x, more);

const tokenOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const order = () => getState(campaignId).combatants.map((c) => c.tokenId);
const economy = (id: string) => getState(campaignId).combatants.find((c) => c.tokenId === id)?.economy;
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Reply>;
const put = (who: 'gm' | 'alice', id: string, body: object) => agents[who].put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`).send(body);
const quiet = async () => { await backgroundWork.finished(); await new Promise((resolve) => setTimeout(resolve, 250)); await backgroundWork.finished(); };
const system = (gameSystem: 'FIFTH_EDITION' | 'FANTASY_D20') => prisma.campaign.update({ where: { id: campaignId }, data: { gameSystem } });
const all = <T>(who: Who, event: string) => heard[who].filter(([e]) => e === event).map(([, p]) => p as T);
const lines = () => all<Told>('gm', 'effect.hook').filter((h) => h.effect === 'Mount');
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const beside = (at: { x: number; y: number }, under = { x: 5, y: 5 }) => at.x >= under.x - 1 && at.x <= under.x + 2 && at.y >= under.y - 1 && at.y <= under.y + 2 && !(at.x >= under.x && at.x < under.x + 2 && at.y >= under.y && at.y < under.y + 2);

async function stage(list: Tok[], acting: string | null = list[0].id, inFight = list.map((t) => t.id)): Promise<void> {
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  if (acting) setState(campaignId, {
    active: true, round: 1, currentTokenId: acting, turnId: randomUUID(),
    combatants: list.filter((t) => inFight.includes(t.id)).map((t, i): CombatantEntry => ({ tokenId: t.id, mapId, name: t.id, imageUrl: '', initiative: 20 - i, hp: null, type: t.type as 'npc', disposition: null, characterId: t.characterId as string | null })),
  });
  await resendInitiative(campaignId);
  await quiet();
  for (const who of WHO) heard[who] = [];
}
const drop = async (who: 'gm' | 'alice', tokenId: string, x: number, y = 5): Promise<string | null> => {
  const before = heard[who].length;
  sockets[who].emit('token.move.end', { tokenId, mapId, x, y });
  await quiet();
  const no = heard[who].slice(before).find(([e]) => e === 'error' || e === 'token.move.refused');
  return no ? (no[1] as { message?: string; reason?: string }).message ?? (no[1] as { reason: string }).reason : null;
};

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `riding-${who}-${runId}@test.mistwarden.local`, displayName: `Riding ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Riding ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  heroId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [heroId] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Meadow', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 40, height: 20, gridSize: 50, annotations: [], tokens: toJson([]), fogEnabled: false } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const app = createTestApp();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
  for (const who of ['gm', 'alice'] as const) {
    agents[who] = request.agent(app);
    await agents[who].post('/api/auth/login').send({ email: `riding-${who}-${runId}@test.mistwarden.local`, password: TEST_PASSWORD });
  }
});

beforeEach(async () => {
  clearOffers();
  clearFalls();
  clearUnseated();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet()) } });
  await automation({ effects: 'auto', opportunityAttacks: 'auto' });
  await system('FIFTH_EDITION');
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('getting on and off', () => {
  it('costs half the speed, once a turn, for a mount within 5 feet', async () => {
    await stage([hero(4), horse(5), orc(20)]);
    expect((await put('alice', 'hero', { mountedOn: 'horse' })).status).toBe(200);
    expect(economy('hero')).toMatchObject({ movementFt: 15 });
    const off = await put('alice', 'hero', { mountedOn: null });
    expect([off.status, off.body.message]).toEqual([409, 'It got on or off a mount this turn already']);
    await stage([hero(2), horse(5)]);
    const far = await put('alice', 'hero', { mountedOn: 'horse' });
    expect([far.status, far.body.message]).toEqual([409, 'A mount must stand within 5 feet']);
  });

  it('is refused with too little movement left, and never for the DM', async () => {
    await stage([hero(4), horse(5)]);
    getState(campaignId).combatants[0].economy = { action: false, bonus: false, reaction: false, movementFt: 20 };
    const short = await put('alice', 'hero', { mountedOn: 'horse' });
    expect([short.status, short.body.message]).toEqual([409, 'Getting on or off a mount takes 15 ft of movement: 10 ft left this turn']);
    expect((await put('gm', 'hero', { mountedOn: 'horse' })).status).toBe(200);
    expect(economy('hero')?.movementFt).toBe(30);
  });

  it('a mount is one size larger than its rider, for a player', async () => {
    await stage([hero(4), horse(5, { size: { width: 1, height: 1 }, statBlock: { creatureType: 'Medium beast', speed: '40 ft.' } })], null);
    const small = await put('alice', 'hero', { mountedOn: 'horse' });
    expect([small.status, small.body.message]).toEqual([400, 'A mount must be at least one size larger than its rider']);
    expect((await put('gm', 'hero', { mountedOn: 'horse' })).status).toBe(200);
  });

  it('who gets off in a fight stands beside the mount, and can take it back with the feet', async () => {
    await stage([riding(), horse(5)]);
    expect((await put('alice', 'hero', { mountedOn: null })).status).toBe(200);
    expect(beside((await tokenOf('hero')).position)).toBe(true);
    expect(economy('hero')?.movementFt).toBe(15);
    expect(await ask('alice', 'economy.set', { tokenId: 'hero', patch: { undo: { ride: true } } })).toMatchObject({ ok: true });
    expect([economy('hero')?.movementFt, await tokenOf('hero')]).toEqual([0, expect.objectContaining({ mountedOn: 'horse', position: { x: 5, y: 5 } })]);
    expect(await ask('alice', 'economy.set', { tokenId: 'hero', patch: { undo: { ride: true } } })).toMatchObject({ ok: false });
  });

  it('only its player and the DM are told what the riding took', async () => {
    await stage([hero(4), horse(5)]);
    await put('alice', 'hero', { mountedOn: 'horse' });
    await quiet();
    const sent = (who: Who) => all<{ combatants: Array<{ tokenId: string; economy: object }> }>(who, 'initiative.state').at(-1)!.combatants.find((c) => c.tokenId === 'hero')!.economy;
    expect([sent('gm'), sent('alice')]).toEqual([expect.objectContaining({ rode: expect.anything() }), expect.objectContaining({ rode: expect.objectContaining({ from: null }) })]);
    expect(sent('bob')).not.toHaveProperty('rode');
  });
});

describe('a mount its rider leads', () => {
  it('takes the rider\'s initiative, right before it, and joins the order where it is not in it', async () => {
    await stage([orc(20), hero(4), horse(5)], 'hero', ['orc', 'hero']);
    await put('alice', 'hero', { mountedOn: 'horse' });
    expect(order()).toEqual(['orc', 'horse', 'hero']);
    expect(getState(campaignId).combatants[1].initiative).toBe(getState(campaignId).combatants[2].initiative);
    expect((await tokenOf('hero')).mountActs).toBe('withRider');
  });

  it('has no turn of its own: next goes on to the rider, and back over it', async () => {
    await stage([orc(20), horse(5), riding()]);
    await ask('gm', 'initiative.next', {});
    await quiet();
    expect(getState(campaignId).currentTokenId).toBe('hero');
    expect(all<{ currentTokenId: string }>('bob', 'initiative.state').some((s) => s.currentTokenId === 'horse')).toBe(false);
    await ask('gm', 'initiative.next', {});
    await quiet();
    expect([getState(campaignId).currentTokenId, getState(campaignId).round]).toEqual(['orc', 2]);
  });

  it('is passed over again after Previous, though its turn had begun', async () => {
    await stage([orc(20), horse(5), riding()]);
    const press = async (event: string) => { await ask('gm', event, {}); await quiet(); return getState(campaignId).currentTokenId; };
    expect([await press('initiative.next'), await press('initiative.previous'), await press('initiative.next')]).toEqual(['hero', 'orc', 'hero']);
  });

  it('moves on the rider\'s turn by its own speed, and Dash is its own', async () => {
    await stage([riding(), horse(5)], 'hero');
    expect(await drop('alice', 'hero', 15)).toBeNull();
    expect([economy('horse')?.movementFt, economy('hero')?.movementFt ?? 0]).toEqual([50, 0]);
    expect(await drop('alice', 'hero', 19)).toMatch(/20 ft, 10 ft left/);
    expect(await ask('alice', 'economy.use', { tokenId: 'horse', action: 'dash' })).toMatchObject({ ok: true });
    expect(await drop('alice', 'hero', 19)).toBeNull();
    expect((await tokenOf('horse')).position).toEqual({ x: 19, y: 5 });
  });

  it('can only Dash, Disengage and Dodge: a player is refused more, the DM is told', async () => {
    await stage([riding(), horse(5), orc(7)], 'hero');
    expect(await ask('alice', 'economy.use', { tokenId: 'horse', action: 'help' })).toMatchObject({ ok: false, error: 'A controlled mount can only Dash, Disengage or Dodge' });
    expect(await ask('alice', 'economy.use', { tokenId: 'horse', action: 'dodge' })).toMatchObject({ ok: true });
    const attack = { kind: 'attack', mapId, actorTokenId: 'horse', targetTokenId: 'orc', roll: { expression: '1d20+4' }, damage: { expression: '1d4' } };
    expect(await ask('alice', 'combat.request', attack)).toMatchObject({ ok: false, error: 'A controlled mount can only Dash, Disengage or Dodge' });
    expect(await ask('gm', 'combat.request', attack)).toMatchObject({ ok: true, warning: expect.stringContaining('A controlled mount') });
  });
});

describe('a mount that acts alone', () => {
  it('is an intelligent one by itself, keeps its place and its turn, and its rider can change that', async () => {
    await stage([hero(4), orc(20), horse(5, { statBlock: { creatureType: 'Large celestial', speed: '60 ft.', abilities: { int: 10 } } })], 'hero');
    await put('alice', 'hero', { mountedOn: 'horse' });
    expect([(await tokenOf('hero')).mountActs, order()]).toEqual(['alone', ['hero', 'orc', 'horse']]);
    // Dragged on the rider's turn it counts nothing of anyone's.
    await drop('alice', 'hero', 15);
    expect([economy('horse')?.movementFt ?? 0, economy('hero')?.movementFt]).toEqual([0, 15]);
    expect((await put('alice', 'hero', { mountActs: 'withRider' })).status).toBe(200);
    expect(order()).toEqual(['horse', 'hero', 'orc']);
  });
});

describe('a pair stored without how the mount acts', () => {
  const stored = (more: Record<string, unknown> = {}) => hero(5, { mountedOn: 'horse', ...more });
  const sage = (more: Record<string, unknown> = {}) => horse(5, { statBlock: { creatureType: 'Large celestial', speed: '60 ft.', abilities: { int: 10 } }, ...more });

  it('goes by the mount\'s nature: an intelligent one, or one with a sheet, keeps its turn, a beast is led', async () => {
    for (const [under, next] of [[sage(), 'horse'], [horse(5, { characterId: heroId }), 'horse'], [horse(5), 'hero']] as const) {
      await stage([orc(20), under, stored(under.characterId ? { characterId: null } : {})]);
      await ask('gm', 'initiative.next', {});
      await quiet();
      expect(getState(campaignId).currentTokenId).toBe(next);
    }
  });
});

describe('who says how the mount acts', () => {
  const NO = 'Only the DM or who controls the mount can change how it acts';

  it('is the DM, and a player who controls the mount, not one who only rides it', async () => {
    await stage([riding(), horse(5, { controlledBy: null }), orc(20)]);
    const no = await put('alice', 'hero', { mountActs: 'alone' });
    expect([no.status, no.body.message, (await tokenOf('hero')).mountActs]).toEqual([403, NO, 'withRider']);
    expect((await put('gm', 'hero', { mountActs: 'alone' })).status).toBe(200);
    await stage([hero(5), horse(5), orc(20)]);
    expect((await put('alice', 'hero', { mountActs: 'alone' })).status).toBe(403);
    expect((await put('alice', 'hero', { mountedOn: 'horse', mountActs: 'alone' })).status).toBe(200);
    expect((await put('alice', 'hero', { mountActs: 'withRider' })).status).toBe(200);
  });
});

describe('in another game system', () => {
  it('a mount keeps its turn and its place, and nobody is asked to stay on', async () => {
    await system('FANTASY_D20');
    await stage([orc(20), horse(5), riding()]);
    await ask('gm', 'initiative.next', {});
    await quiet();
    expect(getState(campaignId).currentTokenId).toBe('horse');
    await put('gm', 'hero', { conditions: ['Prone'] });
    await put('gm', 'horse', { conditions: ['Prone'] });
    await quiet();
    expect([lines(), all('alice', 'reaction.offer'), all('alice', 'combat.save.prompt'), (await tokenOf('hero')).mountedOn]).toEqual([[], [], [], 'horse']);
    await stage([hero(4), orc(20), horse(5)]);
    expect((await put('gm', 'hero', { mountedOn: 'horse' })).status).toBe(200);
    expect([order(), (await tokenOf('hero')).mountActs]).toEqual([['hero', 'orc', 'horse'], undefined]);
  });
});

describe('the height of a pair', () => {
  const flying = { statBlock: { creatureType: 'Large beast', speed: '30 ft., fly 60 ft.', abilities: { int: 2 } } };
  const heights = async () => [(await tokenOf('hero')).elevation ?? 0, (await tokenOf('horse')).elevation ?? 0];

  it('a player who only rides a led mount takes it up by its own speed, as along the ground', async () => {
    await stage([horse(5, { controlledBy: null, ...flying }), riding()], 'hero');
    expect((await put('alice', 'hero', { elevation: 40 })).status).toBe(200);
    expect([await heights(), economy('horse')?.movementFt]).toEqual([[40, 40], 40]);
    expect((await put('alice', 'hero', { elevation: 70 })).status).toBe(409);
    expect(await heights()).toEqual([40, 40]);
  });

  it('not one that acts alone, unless they control it', async () => {
    await stage([horse(5, { controlledBy: null, ...flying }), riding({ mountActs: 'alone' })], 'hero');
    const refused = await put('alice', 'hero', { elevation: 20 });
    // As any move that something only the DM knows stops: the mount may be one they are not sent.
    expect([refused.status, refused.body.message, await heights()]).toEqual([409, 'It cannot move there now', [0, 0]]);
    expect((await put('gm', 'hero', { elevation: 20 })).status).toBe(200);
    await stage([horse(5, flying), riding({ mountActs: 'alone' })], 'hero');
    expect([(await put('alice', 'hero', { elevation: 20 })).status, await heights()]).toEqual([200, [20, 20]]);
  });

  it('in another game system each token has its own', async () => {
    await system('FANTASY_D20');
    await stage([horse(5, { controlledBy: null, ...flying }), hero(5, { mountedOn: 'horse' })], null);
    expect([(await put('alice', 'hero', { elevation: 20 })).status, await heights()]).toEqual([200, [20, 0]]);
    await stage([horse(5, { elevation: 30 }), hero(4)], null);
    expect([(await put('gm', 'hero', { mountedOn: 'horse' })).status, await heights()]).toEqual([200, [0, 30]]);
  });
});

describe('staying in the saddle', () => {
  const push = (tokenId = 'horse') => ask('gm', 'token.push', { mapId, tokenId, from: { x: 0, y: 300 }, feet: 10, direction: 'away' });
  const prompt = () => all<CombatSavePrompt>('alice', 'combat.save.prompt')[0];
  const save = (total: number) => ask('alice', 'combat.save', { eventId: prompt().eventId, tokenId: 'hero', choice: 'typed', total } as never);

  it('a push of the mount carries the rider, who makes a DC 10 Dexterity save or falls off prone', async () => {
    await stage([riding(), horse(5)], 'hero');
    expect(await push()).toMatchObject({ ok: true });
    await quiet();
    const mount = await tokenOf('horse');
    expect([mount.position.x, (await tokenOf('hero')).position]).toEqual([7, mount.position]);
    expect(prompt()).toMatchObject({ ability: 'dex', feature: 'Stay mounted' });
    expect(await save(9)).toMatchObject({ ok: true });
    await quiet();
    const rider = await tokenOf('hero');
    expect([rider.mountedOn ?? null, rider.conditions?.map((c) => c.toLowerCase()), beside(rider.position, mount.position)]).toEqual([null, ['prone'], true]);
    // And back again.
    const { undo } = lines().at(-1)!.ride!;
    expect(await ask('alice', 'token.unseat', { undo })).toMatchObject({ ok: false });
    expect(await ask('gm', 'token.unseat', { undo })).toMatchObject({ ok: true });
    expect(await tokenOf('hero')).toMatchObject({ mountedOn: 'horse', conditions: [], position: mount.position });
  });

  it('a success keeps the seat', async () => {
    await stage([riding(), horse(5)], 'hero');
    await push();
    await quiet();
    await save(10);
    await quiet();
    expect(await tokenOf('hero')).toMatchObject({ mountedOn: 'horse', conditions: [] });
  });

  it('a military saddle gives advantage', async () => {
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet({ inventory: [{ name: 'Saddle, Military', quantity: 1, equipped: true }] })) } });
    await stage([riding(), horse(5)], 'hero');
    await push();
    await quiet();
    expect(prompt().d20).toEqual({ dex: expect.objectContaining({ mode: 'advantage' }) });
  });

  it('a rider knocked prone makes the same save, asked once', async () => {
    await stage([riding(), horse(5)], 'hero');
    await put('gm', 'hero', { conditions: ['Prone'] });
    await quiet();
    await resendInitiative(campaignId);
    await quiet();
    expect(all('alice', 'combat.save.prompt')).toHaveLength(1);
    await save(3);
    await quiet();
    expect((await tokenOf('hero')).mountedOn ?? null).toBeNull();
    expect(all<CombatEventSent>('gm', 'combat.event').map((e) => e.id).filter((id, i, list) => list.indexOf(id) === i)).toHaveLength(1);
  });

  it('a mount knocked prone: a reaction lands the rider on its feet, let pass it falls prone', async () => {
    for (const choice of ['use', 'skip'] as const) {
      clearUnseated();
      await stage([riding(), horse(5)], 'hero');
      await put('gm', 'horse', { conditions: ['Prone'] });
      await quiet();
      const [card] = all<ReactionOffer>('alice', 'reaction.offer');
      expect(card).toMatchObject({ kind: 'event', text: 'horse is knocked prone.', options: [{ name: 'Dismount and land on your feet' }] });
      expect(await ask('alice', 'reaction.resolve', { id: card.id, choice })).toMatchObject({ ok: true });
      await quiet();
      const rider = await tokenOf('hero');
      expect([rider.mountedOn ?? null, rider.conditions?.length, economy('hero')?.reaction ?? false, beside(rider.position)]).toEqual([null, choice === 'use' ? 0 : 1, choice === 'use', true]);
    }
  });

  it('suggest leaves it to the DM with one press, manual only says it', async () => {
    await automation({ effects: 'suggest', reactions: 'manual' });
    await stage([riding(), horse(5)], 'hero');
    await put('gm', 'horse', { conditions: ['Prone'] });
    await quiet();
    expect((await tokenOf('hero')).mountedOn).toBe('horse');
    const { id } = lines()[0].ride!;
    expect(await ask('gm', 'token.unseat', { id })).toMatchObject({ ok: true });
    expect((await tokenOf('hero')).mountedOn ?? null).toBeNull();
    expect(await ask('gm', 'token.unseat', { id })).toMatchObject({ ok: false });
    await automation({ effects: 'manual' });
    clearUnseated();
    await stage([riding(), horse(5)], 'hero');
    await push();
    await quiet();
    expect(lines()).toEqual([{ effect: 'Mount', tokenId: 'hero', text: expect.stringContaining('Dexterity save, DC 10') }]);
    expect([(await tokenOf('hero')).mountedOn, all('alice', 'combat.save.prompt')]).toEqual(['horse', []]);
  });

  it('a mount brought to 0 hit points goes down as one knocked prone does', async () => {
    await stage([riding(), horse(5)], 'hero');
    expect(await ask('gm', 'token.damage', { mapId, tokenId: 'horse', parts: [{ amount: 100 }] })).toMatchObject({ ok: true });
    await quiet();
    expect(all<ReactionOffer>('alice', 'reaction.offer').map((o) => o.text)).toEqual(['horse goes down.']);
  });

  it('comes off where the players see room: a hidden creature there is the DM\'s to know', async () => {
    const at = async (...others: Tok[]) => {
      await stage([riding(), horse(5), ...others], 'hero');
      expect((await put('alice', 'hero', { mountedOn: null })).status).toBe(200);
      await quiet();
      return (await tokenOf('hero')).position;
    };
    const free = await at();
    const inTheWay = (more: object) => tok('shade', free.x, { position: free, ...more });
    expect(await at(inTheWay({ visible: false }))).toEqual(free);
    expect(all<Told>('gm', 'effect.hook').map((h) => h.text)).toEqual([expect.stringMatching(/^hero .*space of shade/)]);
    expect(JSON.stringify([heard.alice, heard.bob])).not.toContain('shade');
    expect(await at(inTheWay({}))).not.toEqual(free);
    await stage([riding(), horse(5), inTheWay({ visible: false })], 'hero');
    await ask('gm', 'token.unseat', { mapId, tokenId: 'hero' });
    await quiet();
    expect((await tokenOf('hero')).position).toEqual(free);
    expect(all<Told>('gm', 'effect.hook').some((h) => /space of shade/.test(h.text))).toBe(true);
  });

  it('the DM asks for the save or brings a rider down by hand, and one that comes off in the air falls', async () => {
    await stage([riding({ elevation: 30 }), horse(5, { elevation: 30, statBlock: { creatureType: 'Large beast', speed: '30 ft., fly 60 ft.' } })], 'hero');
    expect(await ask('alice', 'token.unseat', { mapId, tokenId: 'hero' })).toMatchObject({ ok: false });
    expect(await ask('gm', 'token.unseat', { mapId, tokenId: 'hero', save: true })).toMatchObject({ ok: true });
    await quiet();
    expect(all('alice', 'combat.save.prompt')).toHaveLength(1);
    expect(await ask('gm', 'token.unseat', { mapId, tokenId: 'hero', prone: false })).toMatchObject({ ok: true });
    await quiet();
    expect([(await tokenOf('hero')).elevation, (await tokenOf('horse')).elevation]).toEqual([0, 30]);
    expect(((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as ReturnType<typeof sheet>).hp.current).toBeLessThan(100);
  });
});

describe('what a feature gives a rider', () => {
  const gift = (modifiers: object[]) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet({ featuresAndTraits: [{ name: 'Test Lancer', effects: [{ name: 'Test Lancer', source: { kind: 'feature', name: 'Test Lancer' }, modifiers }] }] })) } });
  const attack = () => ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'horse', roll: { expression: '1d1+29' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] } });
  const targetNow = () => all<CombatEventSent>('gm', 'combat.event').at(-1)!.targets[0] as { creature: { tokenId: string } };

  it('turns an attack on the mount to the rider, though the reaction is used', async () => {
    await gift([{ kind: 'reaction', reaction: { on: 'allyAttacked', do: 'divert', to: 'holder', free: true } }]);
    await stage([orc(4), riding(), horse(5)]);
    getState(campaignId).combatants.find((c) => c.tokenId === 'hero')!.economy = { action: false, bonus: false, reaction: true, movementFt: 0 };
    expect(await attack()).toMatchObject({ ok: true });
    await quiet();
    const [card] = all<ReactionOffer>('alice', 'reaction.offer');
    expect(card.options?.map((o) => o.name)).toEqual(['Test Lancer']);
    expect(await ask('alice', 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: true });
    await quiet();
    expect([targetNow().creature.tokenId, (await tokenOf('horse')).hp!.current]).toEqual(['hero', 100]);
  });

  it('is not asked about a mount it does not ride, nor without the feature', async () => {
    await gift([{ kind: 'reaction', reaction: { on: 'allyAttacked', do: 'divert', to: 'holder', free: true } }]);
    await stage([orc(4), hero(8), horse(5)]);
    await attack();
    await quiet();
    expect([all('alice', 'reaction.offer'), targetNow().creature.tokenId]).toEqual([[], 'horse']);
  });

  it('spares the mount on a Dexterity save for half: none passed, half failed', async () => {
    const fire = (dc: number) => ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['horse'], ability: 'dex', dc, onSuccess: 'half', damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] } });
    const lost = async (dc: number) => {
      await stage([orc(4), riding(), horse(5, { controlledBy: null })]);
      await fire(dc);
      await quiet();
      return 100 - (await tokenOf('horse')).hp!.current;
    };
    expect([await lost(1), await lost(40)]).toEqual([10, 20]);
    await gift([{ kind: 'knack', does: 'mountEvades' }]);
    expect([await lost(1), await lost(40)]).toEqual([0, 10]);
  });
});

describe('opportunity attacks', () => {
  it('one card for mount and rider, which lets the foe pick either', async () => {
    await stage([riding(), horse(5), orc(4)], 'hero');
    expect(await drop('alice', 'hero', 9)).toBeNull();
    const cards = all<ReactionOffer>('gm', 'reaction.offer');
    expect(cards.map((c) => [c.reactorTokenId, c.triggerTokenId, c.options?.map((o) => o.name)])).toEqual([['orc', 'horse', ['Attack horse', 'Attack hero']]]);
    expect(await ask('gm', 'reaction.resolve', { id: cards[0].id, choice: 'use', option: 'attack>hero' })).toMatchObject({ ok: true });
    expect(opportunityOf(campaignId, 'orc')).toMatchObject({ moverId: 'hero', from: { x: 5, y: 5 } });
    expect(await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'hero', roll: { expression: '1d20+5' }, damage: { expression: '1d6' } })).toMatchObject({ ok: true });
    expect(opportunityOf(campaignId, 'orc')).toBeNull();
  });

  it('none where the mount disengaged, and a rider the foe\'s player does not see is no choice', async () => {
    await stage([riding(), horse(5), orc(4)], 'hero');
    await ask('alice', 'economy.use', { tokenId: 'horse', action: 'disengage' });
    await drop('alice', 'hero', 9);
    expect(all('gm', 'reaction.offer')).toEqual([]);
    await stage([horse(5, { controlledBy: null, disposition: 'hostile' }), tok('shade', 5, { mountedOn: 'horse', visible: false }), tok('guard', 4, { controlledBy: ids.bob, disposition: 'friendly' })], 'horse');
    expect(await drop('gm', 'horse', 9)).toBeNull();
    const [card] = all<ReactionOffer>('bob', 'reaction.offer');
    expect(card).toMatchObject({ reactorTokenId: 'guard', triggerTokenId: 'horse' });
    expect(JSON.stringify(heard.bob)).not.toContain('shade');
  });
});
