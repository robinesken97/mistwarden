// Added for Mistwarden on 2026-12-13.
/**
 * Players' writing help (a backstory, a session summary): only members of a
 * campaign whose DM turned it on may ask, a day's drafts are limited, a failed
 * call is not counted, every draft is kept for the DM and for no other player,
 * and a summary holds only what its asker could see.
 *
 * A local stand-in answers as Anthropic's Messages API; nothing leaves the machine.
 * Requires PostgreSQL at DATABASE_URL.
 */

// The per-minute limiter reads its limit when the router loads; this suite makes far more requests than a person would.
process.env.AI_RATE_LIMIT = '1000';

import http from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();

interface Seen { body: Record<string, unknown> }
let seen: Seen[] = [];
let answer: () => { status: number; body: unknown };
let providerDelayMs = 0;
let provider: http.Server;

const reply = (text: string) => ({
  status: 200,
  body: {
    id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
    content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 },
  },
});
/** What the provider was sent for its latest call, system prompt and request together. */
const lastSent = () => JSON.stringify(seen[seen.length - 1].body);

let campaignId: string;
const userIds: string[] = [];
type Agent = ReturnType<typeof request.agent>;
let gm: Agent;
let player: Agent;
let other: Agent;
let outsider: Agent;
let spectator: Agent;
let playerId: string;
let otherId: string;

const url = (path: string) => `/api/campaigns/${campaignId}/ai/${path}`;
const FACTS = { name: 'Mira Voss', species: 'Hill Dwarf', className: 'Wizard', background: 'Sage', alignment: 'Neutral Good' };
const backstory = (agent: Agent, extra: object = {}) => agent.post(url('backstory')).send({ ...FACTS, keywords: 'lost her brother', ...extra });
const setLimit = (n: number) => prisma.campaign.update({ where: { id: campaignId }, data: { aiDraftsPerDay: n } });
const drafts = (userId?: string) => prisma.aiDraft.count({ where: { campaignId, ...(userId ? { userId } : {}) } });

async function login(email: string): Promise<Agent> {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

beforeAll(async () => {
  provider = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      seen.push({ body: raw ? JSON.parse(raw) : {} });
      const { status, body } = answer();
      setTimeout(() => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      }, providerDelayMs);
    });
  });
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  process.env.AI_PROVIDER = 'anthropic';
  process.env.AI_API_KEY = 'sk-test-not-a-real-key-0123456789';
  process.env.AI_BASE_URL = base;

  const stamp = Date.now();
  const make = async (label: string, displayName: string) => {
    const user = await createTestUser({ email: `aip-${label}-${stamp}@test.mistwarden.local`, displayName });
    userIds.push(user.id);
    return user;
  };
  const gmUser = await make('gm', 'Dungeon Master Dora');
  const playerUser = await make('player', 'Pia Player');
  const otherUser = await make('other', 'Olli Other');
  const outsiderUser = await make('outsider', 'Ola Outsider');
  const spectatorUser = await make('spectator', 'Sam Spectator');
  playerId = playerUser.id;
  otherId = otherUser.id;
  campaignId = (await createTestCampaign(gmUser.id, { name: `Mistvale ${stamp}`, showOlderMessages: true })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmUser.id, campaignId, role: 'GM', characterIds: [] },
      { userId: playerUser.id, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: otherUser.id, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: spectatorUser.id, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  gm = await login(gmUser.email);
  player = await login(playerUser.email);
  other = await login(otherUser.email);
  outsider = await login(outsiderUser.email);
  spectator = await login(spectatorUser.email);
});

afterAll(async () => {
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(userIds);
  await prisma.$disconnect();
  await new Promise((resolve) => provider.close(resolve));
  for (const name of ['AI_PROVIDER', 'AI_API_KEY', 'AI_BASE_URL']) delete process.env[name];
});

beforeEach(async () => {
  seen = [];
  providerDelayMs = 0;
  answer = () => reply('Mira grew up in Karrow Deep.');
  await prisma.aiDraft.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayUseAi: true, aiDraftsPerDay: 10 } });
});

describe('who may ask', () => {
  it('refuses a stranger and a spectator, without calling the provider', async () => {
    for (const agent of [outsider, spectator]) {
      expect((await backstory(agent)).status).toBe(403);
      expect((await agent.get(url('player-help'))).status).toBe(403);
    }
    expect((await outsider.get(url('drafts'))).status).toBe(403);
    expect(seen).toEqual([]);
  });

  it('refuses a player while the DM has it off, and says so in the status', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayUseAi: false } });
    const res = await backstory(player);
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/DM has not turned on/);
    expect(seen).toEqual([]);
    expect((await player.get(url('player-help'))).body).toMatchObject({ serverEnabled: true, allowed: false });
  });

  it('is refused with 503 when the server has no AI', async () => {
    const saved = process.env.AI_PROVIDER;
    delete process.env.AI_PROVIDER;
    try {
      expect((await backstory(player)).status).toBe(503);
      expect((await player.get(url('player-help'))).body.serverEnabled).toBe(false);
    } finally {
      process.env.AI_PROVIDER = saved;
    }
  });

  it('lets only the DM change the two settings, and checks them', async () => {
    expect((await player.put(`/api/campaigns/${campaignId}`).send({ playersMayUseAi: true })).status).toBe(403);
    expect((await gm.put(`/api/campaigns/${campaignId}`).send({ aiDraftsPerDay: 0 })).status).toBe(400);
    expect((await gm.put(`/api/campaigns/${campaignId}`).send({ aiDraftsPerDay: 101 })).status).toBe(400);
    const ok = await gm.put(`/api/campaigns/${campaignId}`).send({ playersMayUseAi: false, aiDraftsPerDay: 3 });
    expect(ok.status).toBe(200);
    expect(await prisma.campaign.findUnique({ where: { id: campaignId }, select: { playersMayUseAi: true, aiDraftsPerDay: true } })).toEqual({ playersMayUseAi: false, aiDraftsPerDay: 3 });
  });
});

describe('a backstory', () => {
  it('sends only the character facts and the keywords, and keeps the draft', async () => {
    const res = await backstory(player, { length: 'short' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ text: 'Mira grew up in Karrow Deep.', left: 9, limit: 10 });
    const sent = lastSent();
    for (const fact of ['Mira Voss', 'Hill Dwarf', 'Wizard', 'Sage', 'Neutral Good', 'lost her brother', 'about 80 words']) expect(sent).toContain(fact);
    expect(sent).not.toMatch(/Pia Player|Dungeon Master Dora|sk-test/);
    expect(JSON.stringify(res.body)).not.toContain('sk-test');
    const kept = await prisma.aiDraft.findMany({ where: { campaignId } });
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ userId: playerId, kind: 'backstory', text: 'Mira grew up in Karrow Deep.', label: 'Mira Voss' });
  });

  it('checks every size', async () => {
    expect((await backstory(player, { keywords: 'x'.repeat(501) })).status).toBe(400);
    expect((await backstory(player, { name: 'x'.repeat(101) })).status).toBe(400);
    expect((await backstory(player, { length: 'epic' })).status).toBe(400);
    expect((await backstory(player, { model: 'other' })).status).toBe(400);
    expect(seen).toEqual([]);
  });

  it('lets only the character\'s owner or the DM write for it', async () => {
    const mine = await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Mira', data: {} } });
    expect((await backstory(other, { characterId: mine.id })).status).toBe(403);
    expect((await backstory(player, { characterId: mine.id })).status).toBe(200);
    expect((await backstory(gm, { characterId: mine.id })).status).toBe(200);
    expect(seen).toHaveLength(2);
  });
});

describe('the daily limit', () => {
  it('refuses at the limit with a clear error, and counts only drafts that were written', async () => {
    await setLimit(2);
    answer = () => ({ status: 500, body: { type: 'error', error: { type: 'api_error', message: 'boom' } } });
    const failed = await backstory(player);
    expect(failed.status).toBe(502);
    expect(await drafts(playerId)).toBe(0);

    answer = () => reply('First.');
    expect((await backstory(player)).body.left).toBe(1);
    expect((await backstory(player)).body.left).toBe(0);
    const calls = seen.length;
    const refused = await backstory(player);
    expect(refused.status).toBe(429);
    expect(refused.body.message).toMatch(/Daily limit reached: you used 2 of 2/);
    expect(seen).toHaveLength(calls);
    expect((await player.get(url('player-help'))).body).toMatchObject({ limit: 2, used: 2, left: 0 });
    // Per player: the next one still has theirs.
    expect((await backstory(other)).status).toBe(200);
  });

  it('counts per UTC day: yesterday\'s drafts do not count', async () => {
    await setLimit(1);
    await prisma.aiDraft.create({ data: { campaignId, userId: playerId, kind: 'backstory', text: 'old', createdAt: new Date(Date.now() - 36 * 3_600_000) } });
    expect((await backstory(player)).status).toBe(200);
    expect((await backstory(player)).status).toBe(429);
  });
});

describe('parallel requests', () => {
  it('lets one draft per player be written at a time, so the limit cannot be passed in parallel', async () => {
    await setLimit(1);
    providerDelayMs = 300;
    const [a, b] = await Promise.all([backstory(player), backstory(player)]);
    expect([a.status, b.status].sort()).toEqual([200, 429]);
    expect(await drafts(playerId)).toBe(1);
  });
});

describe('who sees the drafts', () => {
  it('shows the DM every draft and a player only their own', async () => {
    await backstory(player);
    await backstory(other);
    const dm = (await gm.get(url('drafts'))).body.drafts as Array<{ user: { id: string; displayName: string }; kind: string }>;
    expect(dm.map((d) => d.user.id).sort()).toEqual([playerId, otherId].sort());
    expect(dm[0]).toMatchObject({ kind: 'backstory' });
    const mine = (await player.get(url('drafts'))).body.drafts as Array<{ user: { id: string } }>;
    expect(mine.map((d) => d.user.id)).toEqual([playerId]);
    const theirs = (await other.get(url('drafts'))).body.drafts as Array<{ user: { id: string } }>;
    expect(theirs.map((d) => d.user.id)).toEqual([otherId]);
  });
});

describe('a session summary', () => {
  let noteId: string;
  let otherNoteId: string;
  const summary = (agent: Agent, body: object) => agent.post(url('session-summary')).send(body);

  beforeEach(async () => {
    await prisma.message.deleteMany({ where: { campaignId } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    await prisma.personalNote.deleteMany({ where: { campaignId } });
    const msg = (type: 'PLAYER' | 'WHISPER', userId: string, content: string, recipientId?: string) =>
      prisma.message.create({ data: { campaignId, userId, type, content, recipientId } });
    await msg('PLAYER', otherId, 'PUBLIC-CHAT we cross the bridge');
    await msg('WHISPER', otherId, 'WHISPER-TO-PLAYER meet me at dusk', playerId);
    await msg('WHISPER', otherId, 'WHISPER-TO-GM the player is a traitor', (await prisma.campaignMembership.findFirstOrThrow({ where: { campaignId, role: 'GM' } })).userId);
    await msg('WHISPER', (await prisma.campaignMembership.findFirstOrThrow({ where: { campaignId, role: 'GM' } })).userId, 'GM-SECRET-WHISPER trap under the rug', otherId);
    await prisma.diceRoll.create({ data: { campaignId, userId: playerId, expression: '1d20', result: 14, breakdown: {}, secret: false, purpose: 'PUBLIC-ROLL' } });
    await prisma.diceRoll.create({ data: { campaignId, userId: playerId, expression: '1d20', result: 3, breakdown: {}, secret: true, purpose: 'OWN-SECRET-ROLL' } });
    await prisma.diceRoll.create({ data: { campaignId, userId: otherId, expression: '1d20', result: 9, breakdown: {}, secret: true, purpose: 'OTHERS-SECRET-ROLL' } });
    // The notes come last: a note's session ends at its last edit.
    noteId = (await prisma.personalNote.create({ data: { userId: playerId, campaignId, kind: 'session', title: 'Session 12', content: 'MY-NOTES the troll bridge' } })).id;
    otherNoteId = (await prisma.personalNote.create({ data: { userId: otherId, campaignId, kind: 'session', title: 'Session 12', content: 'OTHERS-PRIVATE-NOTES hidden plan' } })).id;
    answer = () => reply('The party crossed the bridge.');
  });

  it('holds the asker\'s notes and the log lines they could see, and nothing hidden', async () => {
    const res = await summary(player, { noteId, useNotes: true, useLog: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ text: 'The party crossed the bridge.', left: 9 });
    const sent = lastSent();
    for (const shown of ['MY-NOTES', 'PUBLIC-CHAT', 'WHISPER-TO-PLAYER', 'PUBLIC-ROLL', 'OWN-SECRET-ROLL']) expect(sent).toContain(shown);
    for (const hidden of ['WHISPER-TO-GM', 'GM-SECRET-WHISPER', 'OTHERS-SECRET-ROLL', 'OTHERS-PRIVATE-NOTES']) expect(sent).not.toContain(hidden);
    expect(await prisma.aiDraft.findFirst({ where: { campaignId, userId: playerId, kind: 'session-summary' } })).toMatchObject({ label: 'Session 12' });
  });

  it('reads the log of the campaign session the note belongs to and nothing outside it', async () => {
    const hour = 3_600_000;
    const note = await prisma.personalNote.findUniqueOrThrow({ where: { id: noteId } });
    // A session that ended before this note began, and the one the note was written in.
    await prisma.session.create({ data: { campaignId, sessionNumber: 1, startedAt: new Date(note.createdAt.getTime() - 30 * hour), endedAt: new Date(note.createdAt.getTime() - 20 * hour) } });
    await prisma.session.create({ data: { campaignId, sessionNumber: 2, startedAt: new Date(note.createdAt.getTime() - 5 * hour), endedAt: null } });
    const at = (hoursAgo: number) => new Date(note.createdAt.getTime() - hoursAgo * hour);
    await prisma.message.create({ data: { campaignId, userId: otherId, type: 'PLAYER', content: 'EARLIER-SESSION-CHAT', createdAt: at(25) } });
    await prisma.message.create({ data: { campaignId, userId: otherId, type: 'PLAYER', content: 'THIS-SESSION-CHAT', createdAt: at(2) } });
    try {
      expect((await summary(player, { noteId, useNotes: false, useLog: true })).status).toBe(200);
      expect(lastSent()).toContain('THIS-SESSION-CHAT');
      expect(lastSent()).not.toContain('EARLIER-SESSION-CHAT');
    } finally {
      await prisma.session.deleteMany({ where: { campaignId } });
    }
  });

  it('leaves out what is switched off', async () => {
    await summary(player, { noteId, useNotes: true, useLog: false });
    expect(lastSent()).toContain('MY-NOTES');
    expect(lastSent()).not.toMatch(/PUBLIC-CHAT|PUBLIC-ROLL/);
    await summary(player, { noteId, useNotes: false, useLog: true });
    expect(lastSent()).toContain('PUBLIC-CHAT');
    expect(lastSent()).not.toContain('MY-NOTES');
    expect((await summary(player, { noteId, useNotes: false, useLog: false })).status).toBe(400);
  });

  it('refuses a note that is not the asker\'s', async () => {
    expect((await summary(player, { noteId: otherNoteId, useNotes: true, useLog: true })).status).toBe(404);
    expect((await summary(player, { noteId: 'not-an-id', useNotes: true, useLog: true })).status).toBe(400);
    expect(seen).toEqual([]);
    expect((await summary(other, { noteId, useNotes: true, useLog: false })).status).toBe(404);
  });

  it('keeps the limit and the setting for summaries too', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayUseAi: false } });
    expect((await summary(player, { noteId, useNotes: true, useLog: false })).status).toBe(403);
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayUseAi: true, aiDraftsPerDay: 1 } });
    expect((await summary(player, { noteId, useNotes: true, useLog: false })).status).toBe(200);
    expect((await summary(player, { noteId, useNotes: true, useLog: false })).status).toBe(429);
  });
});
