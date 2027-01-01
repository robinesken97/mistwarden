/**
 * `showOlderMessages` (Mistwarden, 2027-01-01): a member who is not the DM reads chat and rolls from when
 * they joined on, by every route that reads them back and in what an AI summary is made of. The DM reads everything, and
 * the setting, off at first, opens the older ones to all. Combat events: campaignLog.e2e.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { visibleLog } from '../../services/playerAi';

const app = createTestApp();
const WHO = ['dm', 'early', 'late', 'spectator'] as const;
type Who = (typeof WHO)[number];
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, request.Agent>;
let campaignId: string;
const hour = (n: number) => new Date(Date.UTC(2026, 11, 1, n));

beforeAll(async () => {
  for (const who of WHO) {
    const user = await createTestUser({ displayName: `Older ${who}` });
    ids[who] = user.id;
    agents[who] = request.agent(app);
    await agents[who].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(200);
  }
  campaignId = (await createTestCampaign(ids.dm)).id;
  await prisma.campaignMembership.createMany({
    data: WHO.map((who) => ({
      userId: ids[who], campaignId, characterIds: [],
      role: who === 'dm' ? 'GM' as const : who === 'spectator' ? 'SPECTATOR' as const : 'PLAYER' as const,
      // The DM too joined late: a campaign handed on.
      joinedAt: hour(who === 'early' ? 0 : 10),
    })),
  });
  for (const [word, at] of [['before', hour(5)], ['after', hour(15)]] as const) {
    await prisma.message.create({ data: { campaignId, userId: ids.dm, type: 'PLAYER', content: `said ${word}`, createdAt: at } });
    await prisma.diceRoll.create({ data: { campaignId, userId: ids.dm, expression: '1d20', result: 7, breakdown: {}, secret: false, purpose: `rolled ${word}`, rolledAt: at } });
  }
});

afterAll(async () => {
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(Object.values(ids));
  await prisma.$disconnect();
});

/** What each way of reading back tells this member, as the words said and rolled. */
const reads = async (who: Who) => {
  const words = (body: unknown) => [...new Set(JSON.stringify(body).match(/(said|rolled) (before|after)/g))].sort();
  const get = async (path: string) => (await agents[who].get(`/api/campaigns/${campaignId}/${path}`).expect(200)).body;
  const rolls = await get('dice-rolls');
  return {
    messages: words(await get('messages')),
    rolls: [words(rolls), rolls.pagination.total],
    log: words(await get('log')),
    summary: words(await visibleLog(campaignId, ids[who], who === 'dm', hour(0), hour(23))),
  };
};
const ALL = ['rolled after', 'rolled before', 'said after', 'said before'];
const everything = { messages: ['said after', 'said before'], rolls: [['rolled after', 'rolled before'], 2], log: ALL, summary: ALL };
const sinceJoining = { messages: ['said after'], rolls: [['rolled after'], 1], log: ['rolled after', 'said after'], summary: ['rolled after', 'said after'] };

it('gives a member what was said and rolled since they joined, and the DM everything', async () => {
  expect(await reads('early')).toEqual(everything);
  expect(await reads('dm')).toEqual(everything);
  expect(await reads('late')).toEqual(sinceJoining);
  expect(await reads('spectator')).toEqual(sinceJoining);
});

it('keeps what was rolled before the history was cleared out, for whoever joined before that', async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { rollHistoryClearedAt: hour(12) } });
  expect((await reads('early')).rolls).toEqual([['rolled after'], 1]);
  expect((await reads('late')).rolls).toEqual([['rolled after'], 1]);
  await prisma.campaign.update({ where: { id: campaignId }, data: { rollHistoryClearedAt: null } });
});

it('gives whoever left and came back what they wrote, rolled and were whispered before, and no other', async () => {
  const say = (content: string, data: object) => prisma.message.create({ data: { campaignId, content, type: 'PLAYER', createdAt: hour(4), ...data } });
  const made = await Promise.all([
    say('said before: mine', { userId: ids.late }),
    say('said before: whispered to me', { userId: ids.dm, type: 'WHISPER', recipientId: ids.late }),
    say('said before: whispered by me', { userId: ids.late, type: 'WHISPER', recipientId: ids.early }),
    say('said before: whispered to another', { userId: ids.dm, type: 'WHISPER', recipientId: ids.early }),
  ]);
  const roll = await prisma.diceRoll.create({ data: { campaignId, userId: ids.late, expression: '1d20', result: 9, breakdown: {}, secret: false, purpose: 'my old roll', rolledAt: hour(4) } });
  try {
    for (const path of ['messages', 'log']) {
      const text = JSON.stringify((await agents.late.get(`/api/campaigns/${campaignId}/${path}`).expect(200)).body);
      for (const mine of ['before: mine', 'whispered to me', 'whispered by me']) expect(text).toContain(mine);
      expect(text).not.toContain('whispered to another');
      expect(text).not.toMatch(/"said before"|rolled before/);
    }
    for (const path of ['dice-rolls', 'log']) expect(JSON.stringify((await agents.late.get(`/api/campaigns/${campaignId}/${path}`)).body)).toContain('my old roll');
    const summary = await visibleLog(campaignId, ids.late, false, hour(0), hour(23));
    expect(summary).toContain('before: mine');
    expect(summary).toContain('my old roll');
    expect(summary).not.toContain('rolled before');
    // A history the DM cleared stays cleared.
    await prisma.campaign.update({ where: { id: campaignId }, data: { rollHistoryClearedAt: hour(12) } });
    expect(JSON.stringify((await agents.late.get(`/api/campaigns/${campaignId}/dice-rolls`)).body)).not.toContain('my old roll');
  } finally {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rollHistoryClearedAt: null } });
    await prisma.message.deleteMany({ where: { id: { in: made.map((m) => m.id) } } });
    await prisma.diceRoll.delete({ where: { id: roll.id } });
  }
});

it('is switched by the DM alone, and opens the older ones to everybody', async () => {
  const put = (who: Who, showOlderMessages: unknown) => agents[who].put(`/api/campaigns/${campaignId}`).send({ showOlderMessages });
  expect((await put('late', true)).status).toBe(403);
  expect((await put('dm', 'yes')).status).toBe(400);
  expect((await agents.dm.get(`/api/campaigns/${campaignId}`)).body.campaign.showOlderMessages).toBe(false);
  await put('dm', true).expect(200);
  for (const who of ['late', 'spectator', 'dm'] as const) expect(await reads(who)).toEqual(everything);
  await put('dm', false).expect(200);
  expect(await reads('late')).toEqual(sinceJoining);
});
