/**
 * A forgotten session ends by itself once nothing has happened at the table
 * for the campaign's hours, at the time of the last activity, and the GM can
 * open the last ended session again. Time is injected: the check takes `now`.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';

jest.mock('../../websocket/utils', () => ({
  ...jest.requireActual('../../websocket/utils'),
  broadcastToCampaign: jest.fn(),
}));

import { createTestApp } from '../../__tests__/helpers/test-app';
import { endForgottenSessions } from '../../services/sessionEnd';
import { broadcastToCampaign } from '../../websocket/utils';
import {
  prisma,
  createTestUser,
  createTestCampaign,
  cleanupUsers,
  cleanupCampaigns,
  TEST_PASSWORD,
} from '../../__tests__/helpers/db';

const app = createTestApp();
const HOUR = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);

describe('a forgotten session', () => {
  let gmId: string;
  let playerId: string;
  let campaignId: string;
  let gm: ReturnType<typeof request.agent>;
  let player: ReturnType<typeof request.agent>;

  const sessions = (path = '') => `/api/campaigns/${campaignId}/sessions${path}`;
  const campaignRow = () => prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  const sessionRow = (id: string) => prisma.session.findUniqueOrThrow({ where: { id } });
  const check = (now?: Date) => endForgottenSessions(now, campaignId);
  const ownEndings = () => prisma.message.count({ where: { campaignId, content: { contains: 'ended by itself' } } });

  const start = async () => {
    const res = await gm.post(sessions()).send({});
    expect(res.status).toBe(201);
    return res.body.session.id as string;
  };

  beforeAll(async () => {
    const gmUser = await createTestUser({ displayName: 'Forgetful DM' });
    const playerUser = await createTestUser({ displayName: 'Forgetful player' });
    gmId = gmUser.id;
    playerId = playerUser.id;
    campaignId = (await createTestCampaign(gmId, { name: 'Forgotten' })).id;
    await prisma.campaignMembership.createMany({
      data: [
        { userId: gmId, campaignId, role: 'GM', characterIds: [] },
        { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
      ],
    });
    gm = request.agent(app);
    player = request.agent(app);
    await gm.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD });
    await player.post('/api/auth/login').send({ email: playerUser.email, password: TEST_PASSWORD });
  });

  beforeEach(async () => {
    await prisma.session.deleteMany({ where: { campaignId } });
    await prisma.message.deleteMany({ where: { campaignId } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    await prisma.combatEvent.deleteMany({ where: { campaignId } });
    await prisma.character.deleteMany({ where: { campaignId } });
    await prisma.map.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({
      where: { id: campaignId },
      data: { status: 'PREPARATION', endSessionAfterHours: 24, lastPlayedAt: null, combatChangedAt: null },
    });
  });

  afterAll(async () => {
    await prisma.session.deleteMany({ where: { campaignId } });
    await cleanupCampaigns([campaignId]);
    await cleanupUsers([gmId, playerId]);
    await prisma.$disconnect();
  });

  it('ends after 24 quiet hours, at the last activity, and tells the table', async () => {
    const id = await start();
    const [last] = await prisma.message.findMany({ where: { campaignId }, orderBy: { createdAt: 'desc' }, take: 1 });
    jest.mocked(broadcastToCampaign).mockClear();

    await check(later(23));
    expect((await sessionRow(id)).endedAt).toBeNull();

    await check(later(25));

    const row = await sessionRow(id);
    expect(row.endedAt).toEqual(last.createdAt);
    expect(row.savedState).not.toBeNull();
    expect((await campaignRow()).status).toBe('INACTIVE');
    const said = await prisma.message.findFirst({ where: { campaignId, content: { contains: 'by itself' } } });
    expect(said?.content).toBe('Session 1 ended by itself after 24 hours without play.');
    expect(broadcastToCampaign).toHaveBeenCalledWith(campaignId, 'session.ended', { sessionId: id, sessionNumber: 1 });
  });

  const activity: [string, (at: Date) => Promise<unknown>][] = [
    ['a chat message', (at) => prisma.message.create({ data: { campaignId, userId: playerId, type: 'PLAYER', content: 'hi', createdAt: at } })],
    ['a roll', (at) => prisma.diceRoll.create({ data: { campaignId, expression: '1d20', result: 3, breakdown: {}, rolledAt: at } })],
    ['an attack or its damage', (at) => prisma.combatEvent.create({ data: { campaignId, data: {}, updatedAt: at } })],
    ['a change on a sheet', (at) => prisma.character.create({ data: { campaignId, userId: playerId, name: 'Ana', data: {}, updatedAt: at } })],
    ['a token moved on the current map', async (at) => {
      const map = await prisma.map.create({
        data: { campaignId, name: 'Cave', imageUrl: 'a.png', baseLayerUrl: 'a.png', width: 10, height: 10, tokens: [], annotations: [], updatedAt: at },
      });
      await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });
    }],
    ['a turn', (at) => prisma.campaign.update({ where: { id: campaignId }, data: { combatChangedAt: at } })],
  ];

  it.each(activity)('stays open while %s is less than 24 hours old', async (_what, happen) => {
    const id = await start();
    const at = later(2);
    await happen(at);

    await check(later(25));
    expect((await sessionRow(id)).endedAt).toBeNull();

    await check(later(27));
    expect((await sessionRow(id)).endedAt).toEqual(at);
  });

  it('ends a paused session too', async () => {
    const id = await start();
    expect((await gm.put(sessions(`/${id}/pause`))).status).toBe(200);

    await check(later(25));

    expect((await sessionRow(id)).endedAt).not.toBeNull();
    expect((await campaignRow()).status).toBe('INACTIVE');
  });

  it('is left alone when the setting is off', async () => {
    const id = await start();
    expect((await gm.put(`/api/campaigns/${campaignId}`).send({ endSessionAfterHours: 0 })).status).toBe(200);

    await check(later(500));

    expect((await sessionRow(id)).endedAt).toBeNull();
  });

  it('takes 12, 48 or off as the setting and nothing else', async () => {
    const set = (endSessionAfterHours: unknown) => gm.put(`/api/campaigns/${campaignId}`).send({ endSessionAfterHours });
    expect((await set(12)).body.campaign.endSessionAfterHours).toBe(12);
    expect((await set(48)).status).toBe(200);
    expect((await set(5)).status).toBe(400);
    expect((await player.put(`/api/campaigns/${campaignId}`).send({ endSessionAfterHours: 12 })).status).toBe(403);
    expect((await campaignRow()).endSessionAfterHours).toBe(48);
  });

  it('ends on the start of a server that was off for two days, with the true last activity', async () => {
    const id = await start();
    const then = new Date(Date.now() - 48 * HOUR);
    await prisma.session.update({ where: { id }, data: { startedAt: then } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { lastPlayedAt: then } });
    await prisma.message.updateMany({ where: { campaignId }, data: { createdAt: then } });

    await check();

    expect((await sessionRow(id)).endedAt).toEqual(then);
  });

  it('ends once when two checks run at once', async () => {
    await start();

    await Promise.all([check(later(25)), check(later(25))]);

    expect(await ownEndings()).toBe(1);
  });

  describe('reopening', () => {
    const endOne = async () => {
      const id = await start();
      expect((await gm.put(sessions(`/${id}/end`)).send({ notes: 'The bridge fell.' })).status).toBe(200);
      return id;
    };
    const reopen = (id: string, agent = gm) => agent.post(sessions(`/${id}/reopen`));

    it('opens the last session again with its number and notes, and the check leaves it', async () => {
      const id = await start();
      await check(later(25));
      await prisma.session.update({ where: { id }, data: { notes: 'The bridge fell.' } });
      jest.mocked(broadcastToCampaign).mockClear();

      const res = await reopen(id);

      expect(res.status).toBe(200);
      expect(res.body.session).toMatchObject({ id, sessionNumber: 1, notes: 'The bridge fell.' });
      expect(await sessionRow(id)).toMatchObject({ endedAt: null, notes: 'The bridge fell.' });
      expect((await campaignRow()).status).toBe('ACTIVE');
      expect(broadcastToCampaign).toHaveBeenCalledWith(campaignId, 'session.resumed', expect.objectContaining({ sessionId: id }));
      await check(later(23));
      expect((await sessionRow(id)).endedAt).toBeNull();

      // The end dialog starts with the old notes, so what it sends replaces them.
      expect((await gm.put(sessions(`/${id}/end`)).send({ notes: 'The bridge fell. They swam.' })).status).toBe(200);
      expect((await sessionRow(id)).notes).toBe('The bridge fell. They swam.');
    });

    it.each([
      ['emptied', { notes: '' }, null],
      ['left blank', { notes: ' \n ' }, null],
      ['not sent', {}, 'The bridge fell.'],
    ])('takes the recap as the end sends it: %s', async (_how, body, kept) => {
      const id = await endOne();
      expect((await reopen(id)).status).toBe(200);

      expect((await gm.put(sessions(`/${id}/end`)).send(body)).status).toBe(200);

      expect((await sessionRow(id)).notes).toBe(kept);
    });

    it('leaves the gap before the reopening out of the length', async () => {
      const id = await start();
      const startedAt = new Date(Date.now() - 8 * 24 * HOUR);
      const lastPlay = new Date(startedAt.getTime() + 3 * HOUR);
      await prisma.session.update({ where: { id }, data: { startedAt } });
      await prisma.campaign.update({ where: { id: campaignId }, data: { lastPlayedAt: lastPlay } });
      await prisma.message.updateMany({ where: { campaignId }, data: { createdAt: startedAt } });
      await check();

      expect((await reopen(id)).body.session.closedMs).toBeGreaterThan(7 * 24 * HOUR);
      expect((await gm.put(sessions(`/${id}/end`)).send({})).status).toBe(200);

      const [sent] = (await gm.get(sessions())).body.sessions;
      const played = Date.parse(sent.endedAt) - Date.parse(sent.startedAt) - sent.closedMs;
      expect(Math.abs(played - 3 * HOUR)).toBeLessThan(60_000);
      expect(sent.startedAt).toBe(startedAt.toISOString());
    });

    it('is refused once a newer session was started', async () => {
      const first = await endOne();
      await endOne();

      const res = await reopen(first);

      expect(res.status).toBe(400);
      expect((await sessionRow(first)).endedAt).not.toBeNull();
    });

    it('is refused while a session is open', async () => {
      const id = await start();
      expect((await reopen(id)).status).toBe(400);
    });

    it('is the DM’s alone', async () => {
      const id = await endOne();
      expect((await reopen(id, player)).status).toBe(403);
      expect((await sessionRow(id)).endedAt).not.toBeNull();
    });
  });
});
