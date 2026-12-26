// Added for Mistwarden on 2026-12-19.
/**
 * An area's save DC is a target number (services/mapAreas.ts areaForReader): it reaches the GM, the player whose own area
 * it is, and everyone once the campaign's `playersSeeTargetNumbers` is on. Else it goes out as null, on every path that
 * sends an area: `area:added`, `areas:state` (on join and after a change) and GET .../areas.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { resendAreas } from '../../services/mapAreas';

jest.setTimeout(40000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `areadc-${name}-${runId}@test.mistwarden.local`;
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let campaignId: string, mapId: string;
const DC = 23;

type Reply = { ok: boolean; id?: string; error?: string };
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Reply>;
const sphere = { shape: 'sphere', sizeFt: 5, anchorX: 200, anchorY: 200, exact: true, element: 'fire', label: 'Sphere', damage: '2d6', damageType: 'fire', saveAbility: 'dex', saveDc: DC };
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}
/** The save DCs each payload of the event carried to this member. */
const dcsHeard = (who: Who, event: string): Array<number | null> => heard[who].filter(([e]) => e === event).flatMap(([, p]) => {
  const d = p as { area?: { saveDc: number | null }; areas?: Array<{ saveDc: number | null }> };
  return d.area ? [d.area.saveDc] : (d.areas ?? []).map((a) => a.saveDc);
});
const request_ = async (who: Who) => {
  heard[who] = heard[who].filter(([e]) => e !== 'areas:state');
  sockets[who].emit('areas:request', { mapId });
  await until(() => heard[who].some(([e]) => e === 'areas:state'), 'areas:state');
};
const got = async (who: Who) => ((await agents[who].get(`/api/campaigns/${campaignId}/maps/${mapId}/areas`).expect(200)).body as { areas: Array<{ saveDc: number | null }> }).areas.map((a) => a.saveDc);

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Area ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `AreaDc ${runId}`, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION', playersMayDraw: true } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM' }, { userId: ids.alice, campaignId, role: 'PLAYER' }, { userId: ids.bob, campaignId, role: 'PLAYER' },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
  }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false } });
  for (const who of WHO) heard[who] = [];
});

describe('an area\'s save DC', () => {
  it('goes to the GM, and to no player, live, on join and in the GET, while the numbers are hidden', async () => {
    const placed = await ask('gm', 'area:add', { mapId, area: sphere });
    expect(placed).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => dcsHeard(who, 'area:added').length === 1), 'area:added');
    expect(dcsHeard('gm', 'area:added')).toEqual([DC]);
    for (const who of ['alice', 'bob'] as const) {
      expect(dcsHeard(who, 'area:added')).toEqual([null]);
      await request_(who);
      expect(dcsHeard(who, 'areas:state')).toEqual([null]);
      expect(await got(who)).toEqual([null]);
    }
    await request_('gm');
    expect(dcsHeard('gm', 'areas:state')).toEqual([DC]);
    expect(await got('gm')).toEqual([DC]);
  });

  it('goes to every player once the campaign shows the target numbers', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    expect(await ask('gm', 'area:add', { mapId, area: sphere })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => dcsHeard(who, 'area:added').length === 1), 'area:added');
    for (const who of ['alice', 'bob'] as const) {
      expect(dcsHeard(who, 'area:added')).toEqual([DC]);
      expect(await got(who)).toEqual([DC]);
    }
  });

  it('stays with the player whose own area it is, and with no other', async () => {
    const placed = await ask('alice', 'area:add', { mapId, area: sphere });
    expect(placed).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => dcsHeard(who, 'area:added').length === 1), 'area:added');
    expect(dcsHeard('alice', 'area:added')).toEqual([DC]);
    expect(dcsHeard('gm', 'area:added')).toEqual([DC]);
    expect(dcsHeard('bob', 'area:added')).toEqual([null]);
    expect(await got('alice')).toEqual([DC]);
    expect(await got('bob')).toEqual([null]);
    await request_('alice');
    await request_('bob');
    expect(dcsHeard('alice', 'areas:state')).toEqual([DC]);
    expect(dcsHeard('bob', 'areas:state')).toEqual([null]);
  });

  it('goes out as null again on the push the server sends after a change (areas:state), and in full where the numbers are shown', async () => {
    expect(await ask('gm', 'area:add', { mapId, area: sphere })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => dcsHeard(who, 'area:added').length === 1), 'area:added');
    const pushed = async () => {
      for (const who of WHO) heard[who] = [];
      await resendAreas(campaignId, mapId);
      await until(() => WHO.every((who) => dcsHeard(who, 'areas:state').length === 1), 'the pushed areas:state');
    };
    await pushed();
    expect(dcsHeard('gm', 'areas:state')).toEqual([DC]);
    for (const who of ['alice', 'bob'] as const) expect(dcsHeard(who, 'areas:state')).toEqual([null]);
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    await pushed();
    for (const who of ['alice', 'bob'] as const) expect(dcsHeard(who, 'areas:state')).toEqual([DC]);
  });
});

// Added for Mistwarden on 2026-12-19: the campaign switch flipped during a session, and a concentration spell's area.
describe('an area\'s save DC as the table changes', () => {
  it('reaches every player when the GM turns the switch on during the session, and leaves when it is turned off', async () => {
    expect(await ask('gm', 'area:add', { mapId, area: sphere })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => dcsHeard(who, 'area:added').length === 1), 'area:added');
    const flip = async (on: boolean) => {
      for (const who of WHO) heard[who] = [];
      expect((await agents.gm.put(`/api/campaigns/${campaignId}`).send({ playersSeeTargetNumbers: on })).status).toBe(200);
      await until(() => WHO.every((who) => dcsHeard(who, 'areas:state').length > 0), 'areas:state after the switch');
    };
    await flip(true);
    for (const who of ['alice', 'bob'] as const) expect(dcsHeard(who, 'areas:state').at(-1)).toBe(DC);
    await flip(false);
    for (const who of ['alice', 'bob'] as const) expect(dcsHeard(who, 'areas:state').at(-1)).toBeNull();
  });

  it('goes to the player whose character holds the spell, on an area the GM placed for it, and to no other', async () => {
    const caster = await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Caster', gameSystem: 'FIFTH_EDITION', data: {} } });
    try {
      await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, ...sphere, concentrationOf: caster.id } });
      for (const who of WHO) heard[who] = [];
      await resendAreas(campaignId, mapId);
      await until(() => WHO.every((who) => dcsHeard(who, 'areas:state').length === 1), 'the pushed areas:state');
      expect(dcsHeard('gm', 'areas:state')).toEqual([DC]);
      expect(dcsHeard('alice', 'areas:state')).toEqual([DC]);
      expect(dcsHeard('bob', 'areas:state')).toEqual([null]);
      expect(await got('alice')).toEqual([DC]);
      expect(await got('bob')).toEqual([null]);
    } finally {
      await prisma.mapArea.deleteMany({ where: { mapId } });
      await prisma.character.delete({ where: { id: caster.id } });
    }
  });
});
