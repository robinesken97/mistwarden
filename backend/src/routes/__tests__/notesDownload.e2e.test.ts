// Added for Mistwarden on 2027-01-01.
/**
 * The notes downloads for a campaign the person is in: every member's own
 * notes, and for the GM the campaign's (the GM's lore and the recaps). Neither
 * holds a note its reader may not read: a personal note is its author's alone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
type Agent = ReturnType<typeof request.agent>;
const ids: Record<string, string> = {};
const agents: Record<string, Agent> = {};
let campaignId: string;

const own = () => `/api/campaigns/${campaignId}/notes/download`;
const campaigns = () => `${own()}/campaign`;
const titles = (body: { notes: Array<{ title: string }> }) => body.notes.map((n) => n.title);

beforeAll(async () => {
  for (const who of ['gm', 'player', 'other', 'spectator', 'stranger']) {
    const user = await createTestUser({ displayName: `Download ${who}` });
    ids[who] = user.id;
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  }
  campaignId = (await createTestCampaign(ids.gm, { name: 'Notes to keep' })).id;
  await prisma.campaignMembership.createMany({
    data: (['gm', 'player', 'other', 'spectator'] as const).map((who) => ({
      campaignId, userId: ids[who], role: who === 'gm' ? 'GM' as const : who === 'spectator' ? 'SPECTATOR' as const : 'PLAYER' as const, characterIds: [],
    })),
  });
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));
  await prisma.personalNote.createMany({
    data: [
      { campaignId, userId: ids.player, title: 'Suspects', content: 'The baron "lied".\n', updatedAt: at(1) },
      { campaignId, userId: ids.player, title: 'Player lore', kind: 'lore', content: 'My village.', updatedAt: at(2) },
      { campaignId, userId: ids.other, title: 'Other secret', content: 'I am the traitor.', updatedAt: at(3) },
      // As a seat handed over leaves it: lore whose author is no longer the GM, shared and never shared.
      { campaignId, userId: ids.other, title: 'Former secret lore', kind: 'lore', content: 'Kept to myself.', updatedAt: at(4) },
      { campaignId, userId: ids.other, title: 'Former lore', kind: 'lore', shared: true, content: 'From when I ran it.', updatedAt: at(4) },
      { campaignId, userId: ids.gm, title: 'GM plan', content: 'The bridge falls.', updatedAt: at(5) },
      { campaignId, userId: ids.gm, title: 'Shared lore', kind: 'lore', shared: true, content: 'The old king.', updatedAt: at(6) },
      { campaignId, userId: ids.gm, title: 'Hidden lore', kind: 'lore', content: 'He lives.', updatedAt: at(7) },
    ],
  });
  await prisma.diceMacro.create({ data: { campaignId, userId: ids.player, name: 'Sneak Attack', expression: '3d6' } });
  await prisma.session.createMany({
    data: [
      { campaignId, sessionNumber: 2, startedAt: at(20), endedAt: at(25), notes: 'They fled.', savedState: { secret: 'state' } },
      { campaignId, sessionNumber: 1, startedAt: at(10), endedAt: at(15), notes: 'They met.' },
      { campaignId, sessionNumber: 3, startedAt: at(30), endedAt: at(35), notes: null },
    ],
  });
});

afterAll(async () => {
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(Object.values(ids));
  await prisma.$disconnect();
});

describe('a member\'s own notes', () => {
  it('come whole, newest edit first, with the saved rolls, and nobody else\'s', async () => {
    const res = await agents.player.get(own());
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(titles(res.body)).toEqual(['Player lore', 'Suspects']);
    expect(res.body.notes[1].content).toBe('The baron "lied".\n');
    expect(res.body.macros).toEqual([expect.objectContaining({ name: 'Sneak Attack', expression: '3d6' })]);
    expect(res.text).not.toMatch(/traitor|bridge falls|old king|He lives|when I ran it/);
  });

  it('for the GM are the GM\'s own alone', async () => {
    const res = await agents.gm.get(own());
    expect(titles(res.body)).toEqual(['Hidden lore', 'Shared lore', 'GM plan']);
    expect(res.text).not.toMatch(/baron|traitor|My village|when I ran it/);
  });

  it('are an empty list for a member who wrote none', async () => {
    const res = await agents.spectator.get(own());
    expect([res.status, res.body]).toEqual([200, { notes: [], macros: [] }]);
  });

  it('are refused to a stranger and to somebody signed out', async () => {
    expect((await agents.stranger.get(own())).status).toBe(403);
    expect((await request(app).get(own())).status).toBe(401);
  });
});

describe('the campaign\'s notes', () => {
  it('are the GM\'s lore, what a former GM shared, each with its author, and every recap, oldest first; no note of a player', async () => {
    const res = await agents.gm.get(campaigns());
    expect(res.status).toBe(200);
    expect(res.body.notes.map((n: { title: string; author: string }) => [n.title, n.author])).toEqual([
      ['Hidden lore', 'Download gm'], ['Shared lore', 'Download gm'], ['Former lore', 'Download other'],
    ]);
    expect(res.body.sessions.map((s: { sessionNumber: number; notes: string }) => [s.sessionNumber, s.notes])).toEqual([[1, 'They met.'], [2, 'They fled.']]);
    expect(res.text).not.toMatch(/baron|traitor|My village|Kept to myself|bridge falls|savedState/);
  });

  it.each(['player', 'other', 'spectator', 'stranger'])('are refused to the %s', async (who) => {
    const res = await agents[who].get(campaigns());
    expect(res.status).toBe(403);
    expect(res.text).not.toMatch(/old king|He lives|They met/);
  });
});
