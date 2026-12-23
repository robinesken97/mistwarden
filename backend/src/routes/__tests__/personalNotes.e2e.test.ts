/**
 * Personal notes — End-to-End Tests
 *
 * Notes a player keeps for themselves, written in Markdown. Private is the
 * whole feature: unlike `Session.notes`, which the campaign reads together, and
 * unlike a secret dice roll, which the GM sees so disputes can be settled,
 * nothing about a personal note needs another pair of eyes.
 *
 * So the tests that matter most are the negative ones. Every route scopes its
 * query by the session's own user id — never by an id from the request — and a
 * note belonging to someone else answers **404 rather than 403**, deliberately:
 * a 403 would confirm that a note with that id exists, which is itself a
 * disclosure to someone who should not know.
 *
 * The list is checked for *not* containing note bodies. A campaign's notes can
 * run to tens of thousands of characters each, and a list that shipped them all
 * would move megabytes every time the panel opened.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import {
  prisma,
  createTestUser,
  createTestCampaign,
  cleanupUsers,
  cleanupCampaigns,
  TEST_PASSWORD,
} from '../../__tests__/helpers/db';
import {
  MAX_NOTE_CONTENT_LENGTH,
  MAX_NOTE_TITLE_LENGTH,
  MAX_NOTES_PER_CAMPAIGN,
} from '../../validators/personalNotes';

const app = createTestApp();

interface NoteSummary {
  id: string;
  title: string;
  updatedAt: string;
  content?: string;
}

describe('personal notes', () => {
  let gmId: string;
  let playerId: string;
  let strangerId: string;
  let campaignId: string;
  let otherCampaignId: string;

  let gm: ReturnType<typeof request.agent>;
  let player: ReturnType<typeof request.agent>;
  let stranger: ReturnType<typeof request.agent>;

  const login = async (email: string) => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    return agent;
  };

  beforeAll(async () => {
    const stamp = Date.now();
    const gmEmail = `pn_dm_${stamp}@test.invalid`;
    const playerEmail = `pn_pl_${stamp}@test.invalid`;
    const strangerEmail = `pn_st_${stamp}@test.invalid`;

    gmId = (await createTestUser({ email: gmEmail, isApproved: true })).id;
    playerId = (await createTestUser({ email: playerEmail, isApproved: true })).id;
    strangerId = (await createTestUser({ email: strangerEmail, isApproved: true })).id;

    campaignId = (await createTestCampaign(gmId, { name: `Notes ${stamp}` })).id;
    otherCampaignId = (await createTestCampaign(gmId, { name: `Other ${stamp}` })).id;

    await prisma.campaignMembership.createMany({
      data: [
        { campaignId, userId: gmId, role: 'GM', characterIds: [] },
        { campaignId, userId: playerId, role: 'PLAYER', characterIds: [] },
        { campaignId: otherCampaignId, userId: gmId, role: 'GM', characterIds: [] },
        { campaignId: otherCampaignId, userId: playerId, role: 'PLAYER', characterIds: [] },
      ],
    });

    gm = await login(gmEmail);
    player = await login(playerEmail);
    stranger = await login(strangerEmail);
  });

  afterEach(async () => {
    await prisma.personalNote.deleteMany({
      where: { campaignId: { in: [campaignId, otherCampaignId] } },
    });
  });

  afterAll(async () => {
    await prisma.personalNote.deleteMany({ where: { userId: { in: [gmId, playerId, strangerId] } } });
    await cleanupCampaigns([campaignId, otherCampaignId]);
    await cleanupUsers([gmId, playerId, strangerId]);
    await prisma.$disconnect();
  });

  const notesUrl = (campaign = campaignId) => `/api/campaigns/${campaign}/notes`;

  const create = (
    agent: ReturnType<typeof request.agent>,
    body: Record<string, unknown>,
    campaign = campaignId
  ) => agent.post(notesUrl(campaign)).send(body);

  describe('writing and reading your own', () => {
    it('creates a note', async () => {
      const res = await create(player, { title: 'Ravine plan', content: '# Plan\n\n- rope' });
      expect(res.status).toBe(201);
      expect(res.body.note.title).toBe('Ravine plan');
      expect(res.body.note.content).toBe('# Plan\n\n- rope');
    });

    it('creates a note with no body yet', async () => {
      const res = await create(player, { title: 'Empty for now' });
      expect(res.status).toBe(201);
      expect(res.body.note.content).toBe('');
    });

    it('reads one back in full', async () => {
      const made = await create(player, { title: 'Lore', content: 'The **tree** speaks.' });
      const res = await player.get(`${notesUrl()}/${made.body.note.id}`);
      expect(res.status).toBe(200);
      expect(res.body.note.content).toBe('The **tree** speaks.');
    });

    // Mistwarden, 2026-12-05: in the natural order of their titles until moved (folders.e2e.test.ts).
    it('lists them in the natural order of their titles', async () => {
      await create(player, { title: 'Second 10' });
      await create(player, { title: 'Second 2' });
      await create(player, { title: 'First' });
      const res = await player.get(notesUrl());
      expect(res.status).toBe(200);
      expect((res.body.notes as NoteSummary[]).map((n) => n.title)).toEqual(['First', 'Second 2', 'Second 10']);
    });

    // Bodies are fetched one at a time; a list that shipped them all would move
    // megabytes each time the panel opened.
    it('leaves note bodies out of the list', async () => {
      await create(player, { title: 'Long one', content: 'x'.repeat(5000) });
      const res = await player.get(notesUrl());
      for (const note of res.body.notes as NoteSummary[]) {
        expect(note).not.toHaveProperty('content');
      }
      expect(JSON.stringify(res.body)).not.toContain('xxxxx');
    });

    it('updates the body', async () => {
      const made = await create(player, { title: 'Draft', content: 'one' });
      const res = await player.put(`${notesUrl()}/${made.body.note.id}`).send({ content: 'two' });
      expect(res.status).toBe(200);
      expect(res.body.note.content).toBe('two');
    });

    it('renames without touching the body', async () => {
      const made = await create(player, { title: 'Old', content: 'kept' });
      const res = await player.put(`${notesUrl()}/${made.body.note.id}`).send({ title: 'New' });
      expect(res.status).toBe(200);
      expect(res.body.note.title).toBe('New');
      expect(res.body.note.content).toBe('kept');
    });

    it('deletes one', async () => {
      const made = await create(player, { title: 'Doomed' });
      expect((await player.delete(`${notesUrl()}/${made.body.note.id}`)).status).toBe(200);
      expect((await player.get(`${notesUrl()}/${made.body.note.id}`)).status).toBe(404);
    });
  });

  describe('nobody else can reach them', () => {
    let noteId: string;

    beforeEach(async () => {
      const made = await create(player, { title: 'Private', content: 'my secret plan' });
      noteId = made.body.note.id;
    });

    // The GM runs the campaign; that does not extend to reading a player's own
    // notes. A secret roll is GM-visible because disputes need settling —
    // nothing here does.
    it('the DM of the campaign cannot read a player\'s note', async () => {
      const res = await gm.get(`${notesUrl()}/${noteId}`);
      expect(res.status).toBe(404);
      expect(JSON.stringify(res.body)).not.toContain('secret plan');
    });

    it('the DM cannot update it', async () => {
      expect((await gm.put(`${notesUrl()}/${noteId}`).send({ content: 'tampered' })).status).toBe(404);
      const still = await prisma.personalNote.findUnique({ where: { id: noteId } });
      expect(still?.content).toBe('my secret plan');
    });

    it('the DM cannot delete it', async () => {
      expect((await gm.delete(`${notesUrl()}/${noteId}`)).status).toBe(404);
      expect(await prisma.personalNote.findUnique({ where: { id: noteId } })).not.toBeNull();
    });

    it("the DM's own list does not include it", async () => {
      const res = await gm.get(notesUrl());
      expect((res.body.notes as NoteSummary[]).some((n) => n.id === noteId)).toBe(false);
    });

    // 404 rather than 403 on purpose: a 403 would confirm the id exists.
    it('answers 404 rather than 403, so existence is not confirmed', async () => {
      expect((await gm.get(`${notesUrl()}/${noteId}`)).status).toBe(404);
    });

    it('someone outside the campaign is refused outright', async () => {
      expect((await stranger.get(notesUrl())).status).toBe(403);
      expect((await stranger.get(`${notesUrl()}/${noteId}`)).status).toBe(403);
    });

    it('a signed-out request is refused', async () => {
      expect((await request(app).get(notesUrl())).status).toBe(401);
    });
  });

  describe('notes belong to one campaign', () => {
    it('does not show a note from another campaign', async () => {
      const made = await create(player, { title: 'Elsewhere' }, otherCampaignId);
      const res = await player.get(notesUrl());
      expect((res.body.notes as NoteSummary[]).some((n) => n.id === made.body.note.id)).toBe(false);
    });

    // The id is real and the reader owns it — but not here.
    it('will not fetch it through the wrong campaign', async () => {
      const made = await create(player, { title: 'Elsewhere' }, otherCampaignId);
      expect((await player.get(`${notesUrl()}/${made.body.note.id}`)).status).toBe(404);
    });
  });

  describe('limits', () => {
    it('accepts a note at the maximum length', async () => {
      const res = await create(player, { title: 'Long', content: 'x'.repeat(MAX_NOTE_CONTENT_LENGTH) });
      expect(res.status).toBe(201);
    });

    /**
     * Characters are not bytes.
     *
     * The cap is expressed in characters, but the body parser counts bytes, and
     * its default 100kb is smaller than 100,000 characters of anything but
     * plain ASCII. A note of accented text was refused at about 70,000
     * characters — well inside its own limit — and the writer was told "An
     * unexpected error occurred" while autosave silently stopped.
     *
     * These pin the two limits together at their worst realistic ratio, so
     * lowering the parser's limit again fails here rather than in a game.
     */
    it('accepts a full-length note of accented text, not just ASCII', async () => {
      const line = 'Père Lachaise — the “tomb” was sealed. ';
      const content = line.repeat(Math.ceil(MAX_NOTE_CONTENT_LENGTH / line.length))
        .slice(0, MAX_NOTE_CONTENT_LENGTH);
      expect(content.length).toBe(MAX_NOTE_CONTENT_LENGTH);
      // Comfortably past the parser's old 100kb ceiling.
      expect(Buffer.byteLength(content, 'utf8')).toBeGreaterThan(100 * 1024);

      const res = await create(player, { title: 'Accented', content });
      expect(res.status).toBe(201);
      expect(res.body.note.content).toBe(content);
    });

    it('accepts a full-length note of markdown prose with many line breaks', async () => {
      const line = '- the party moved on\n';
      const content = line.repeat(Math.ceil(MAX_NOTE_CONTENT_LENGTH / line.length))
        .slice(0, MAX_NOTE_CONTENT_LENGTH);
      const res = await create(player, { title: 'Prose', content });
      expect(res.status).toBe(201);
    });

    // Over the parser's limit is a 413 the caller can act on, not a 500 that
    // blames the server for something they can fix.
    it('answers 413 rather than 500 when the body itself is too big', async () => {
      const res = await create(player, { title: 'Enormous', content: 'x'.repeat(2_000_000) });
      expect(res.status).toBe(413);
      expect(res.body.message).toMatch(/too large/i);
    });

    it('refuses one over it', async () => {
      const res = await create(player, { title: 'Too long', content: 'x'.repeat(MAX_NOTE_CONTENT_LENGTH + 1) });
      expect(res.status).toBe(400);
    });

    it('refuses a title over the limit', async () => {
      expect((await create(player, { title: 'x'.repeat(MAX_NOTE_TITLE_LENGTH + 1) })).status).toBe(400);
    });

    it.each([['missing', undefined], ['blank', '   ']])('refuses a %s title', async (_label, title) => {
      expect((await create(player, { title })).status).toBe(400);
    });

    it('refuses an update that changes nothing', async () => {
      const made = await create(player, { title: 'Something' });
      expect((await player.put(`${notesUrl()}/${made.body.note.id}`).send({})).status).toBe(400);
    });

    it('refuses more than the per-campaign cap', async () => {
      await prisma.personalNote.createMany({
        data: Array.from({ length: MAX_NOTES_PER_CAMPAIGN }, (_, i) => ({
          userId: playerId,
          campaignId,
          title: `Note ${i}`,
          content: '',
        })),
      });
      const res = await create(player, { title: 'One too many' });
      expect(res.status).toBe(400);
    });
  });

  // Mistwarden, 2026-12-11: kinds (Notes, Lore, Sessions) and the GM's shared lore.
  describe('kinds', () => {
    it('are "note" unless said, and the list returns them', async () => {
      const plain = await create(player, { title: 'Plain' });
      expect(plain.body.note.kind).toBe('note');
      await create(player, { title: 'Old friend', kind: 'lore' });
      const res = await player.get(notesUrl());
      expect((res.body.notes as Array<{ title: string; kind: string }>).map((n) => [n.title, n.kind]).sort()).toEqual([
        ['Old friend', 'lore'],
        ['Plain', 'note'],
      ]);
    });

    it('refuse a kind that is not one', async () => {
      expect((await create(player, { title: 'Odd', kind: 'secret' })).status).toBe(400);
      const made = await create(player, { title: 'Fine' });
      expect((await player.put(`${notesUrl()}/${made.body.note.id}`).send({ kind: 'secret' })).status).toBe(400);
    });

    it('a note moves to another kind, and keeps its text', async () => {
      const made = await create(player, { title: 'Moves', content: 'kept' });
      const res = await player.put(`${notesUrl()}/${made.body.note.id}`).send({ kind: 'session' });
      expect(res.status).toBe(200);
      expect(res.body.note).toMatchObject({ kind: 'session', content: 'kept' });
    });

    it('places are per kind: a position counts only notes of the same kind', async () => {
      await create(player, { title: 'A lore', kind: 'lore' });
      await create(player, { title: 'B lore', kind: 'lore' });
      const note = await create(player, { title: 'Only note' });
      const res = await player.put(`${notesUrl()}/${note.body.note.id}`).send({ position: 5 });
      expect(res.body.note.sortIndex).toBe(0);
    });

    it('stay private to their author', async () => {
      const made = await create(player, { title: 'Mine', kind: 'lore' });
      expect((await gm.get(`${notesUrl()}/${made.body.note.id}`)).status).toBe(404);
      expect((await gm.put(`${notesUrl()}/${made.body.note.id}`).send({ kind: 'note' })).status).toBe(404);
    });

    it('a migrated row defaults to "note", unshared', async () => {
      const row = await prisma.personalNote.create({ data: { userId: playerId, campaignId, title: 'Old row', content: '' } });
      expect(row).toMatchObject({ kind: 'note', shared: false });
    });
  });

  describe('shared lore', () => {
    const lore = async (title = 'The Mist', extra: Record<string, unknown> = {}) =>
      (await create(gm, { title, kind: 'lore', content: 'secret history', ...extra })).body.note.id as string;
    const share = (id: string, shared = true) => gm.put(`${notesUrl()}/${id}`).send({ shared });
    const titles = async (agent: ReturnType<typeof request.agent>) =>
      ((await agent.get(notesUrl())).body.notes as Array<{ title: string }>).map((n) => n.title);

    it('is not shown to players until the DM shares it', async () => {
      const id = await lore();
      expect(await titles(player)).toEqual([]);
      expect((await player.get(`${notesUrl()}/${id}`)).status).toBe(404);
    });

    it('is listed and readable, read-only, once shared, marked fromGm', async () => {
      const id = await lore('Shared tale', { folder: 'Act I' });
      expect((await share(id)).body.note.shared).toBe(true);
      const list = (await player.get(notesUrl())).body;
      expect(list.notes).toEqual([expect.objectContaining({ title: 'Shared tale', fromGm: true, folder: 'Act I', kind: 'lore' })]);
      expect(list.folders).toEqual(['Act I']);
      expect(JSON.stringify(list)).not.toContain(gmId);
      const one = await player.get(`${notesUrl()}/${id}`);
      expect(one.body.note).toMatchObject({ content: 'secret history', fromGm: true });
      expect(one.body.note).not.toHaveProperty('userId');
    });

    it('a player cannot edit, move or delete it', async () => {
      const id = await lore();
      await share(id);
      expect((await player.put(`${notesUrl()}/${id}`).send({ content: 'tampered' })).status).toBe(404);
      expect((await player.put(`${notesUrl()}/${id}`).send({ shared: false })).status).toBe(404);
      expect((await player.delete(`${notesUrl()}/${id}`)).status).toBe(404);
      expect((await prisma.personalNote.findUnique({ where: { id } }))).toMatchObject({ content: 'secret history', shared: true });
    });

    it('a player cannot share their own lore, on create or update', async () => {
      expect((await create(player, { title: 'Mine', kind: 'lore', shared: true })).status).toBe(403);
      const made = await create(player, { title: 'Mine', kind: 'lore' });
      expect((await player.put(`${notesUrl()}/${made.body.note.id}`).send({ shared: true })).status).toBe(403);
      expect(await titles(gm)).toEqual([]);
    });

    it('only lore can be shared', async () => {
      const made = await create(gm, { title: 'Plain' });
      expect((await share(made.body.note.id)).status).toBe(400);
      expect((await create(gm, { title: 'Plain', shared: true })).status).toBe(400);
    });

    it('moving a shared note off lore stops sharing it', async () => {
      const id = await lore();
      await share(id);
      await gm.put(`${notesUrl()}/${id}`).send({ kind: 'note' });
      expect(await titles(player)).toEqual([]);
    });

    it('unsharing hides it again', async () => {
      const id = await lore();
      await share(id);
      await share(id, false);
      expect(await titles(player)).toEqual([]);
      expect((await player.get(`${notesUrl()}/${id}`)).status).toBe(404);
    });

    it("other kinds of the DM's are never sent, shared flag or not", async () => {
      const made = await create(gm, { title: 'Session 1', kind: 'session' });
      await prisma.personalNote.update({ where: { id: made.body.note.id }, data: { shared: true } });
      expect(await titles(player)).toEqual([]);
      expect((await player.get(`${notesUrl()}/${made.body.note.id}`)).status).toBe(404);
    });

    it("a player's list names no DM folder unless a shared note sits in it (or below it)", async () => {
      await lore('Hidden', { folder: 'GM Secrets' });
      await create(gm, { title: 'Plot', folder: 'Villains' });
      await create(gm, { title: 'Recap', kind: 'session', folder: 'Sessions' });
      const open = await lore('Open', { folder: 'Act I/Intro' });
      await share(open);
      const list = (await player.get(notesUrl())).body;
      expect(list.folders).toEqual(['Act I', 'Act I/Intro']);
      expect(JSON.stringify(list)).not.toMatch(/GM Secrets|Villains|Sessions/);
      await share(open, false);
      expect((await player.get(notesUrl())).body.folders).toEqual([]);
    });

    describe('since when it is shared', () => {
      const EARLIER = '2026-02-01T10:00:00.000Z';
      const LATER = '2026-02-02T10:00:00.000Z';
      const joined = (at: string) => prisma.campaignMembership.updateMany({ where: { campaignId, userId: playerId }, data: { joinedAt: new Date(at) } });
      const dated = (id: string, sharedAt: string | null) => prisma.personalNote.update({ where: { id }, data: { sharedAt: sharedAt && new Date(sharedAt) } });
      /** The note as the player reads it, in the list and opened: one date, sent under both names. */
      const dateOf = async (id: string): Promise<string | null> => {
        const listed = (await player.get(notesUrl())).body.notes.find((n: { id: string }) => n.id === id);
        const opened = (await player.get(`${notesUrl()}/${id}`)).body.note;
        for (const note of [listed, opened]) {
          expect(note).toMatchObject({ shownAt: listed.shownAt, updatedAt: listed.shownAt });
          for (const key of ['createdAt', 'sharedAt', 'userId']) expect(note).not.toHaveProperty(key);
        }
        return listed.shownAt;
      };
      beforeEach(() => joined('2026-01-01T00:00:00Z'));

      it('a new text, a new title, another folder or sharing it once more leaves the date', async () => {
        const id = await lore();
        const started = new Date().toISOString();
        await share(id);
        expect((await dateOf(id))! >= started).toBe(true);
        await dated(id, EARLIER);
        const before = (await player.get(notesUrl())).body.notes[0];
        for (const body of [{ content: 'more' }, { folder: 'Act I' }, { folder: null }, { shared: true, content: 'and more' }]) {
          expect((await gm.put(`${notesUrl()}/${id}`).send(body)).status).toBe(200);
        }
        expect((await player.get(notesUrl())).body.notes[0]).toEqual(before);
        await gm.put(`${notesUrl()}/${id}`).send({ title: 'The Fog' });
        expect(await dateOf(id)).toBe(EARLIER);
      });

      it('shared anew, after hiding it or after it was another kind, it has a new date', async () => {
        const id = await lore('The Mist', { shared: true });
        for (const hide of [{ shared: false }, { kind: 'note' }]) {
          await dated(id, EARLIER);
          await gm.put(`${notesUrl()}/${id}`).send(hide);
          await gm.put(`${notesUrl()}/${id}`).send({ kind: 'lore', shared: true });
          expect((await dateOf(id))! > EARLIER).toBe(true);
        }
      });

      it('shared before the date was kept it has none, and one who joined later sees it since then', async () => {
        const id = await lore('The Mist', { shared: true });
        await dated(id, null);
        expect(await dateOf(id)).toBeNull();
        await dated(id, EARLIER);
        await joined(LATER);
        expect(await dateOf(id)).toBe(LATER);
      });

      it('two of one name stand in the order they were shown, whichever was edited last', async () => {
        const [first, second] = [await lore('Twin', { shared: true }), await lore('Twin', { shared: true })];
        await dated(second, LATER);
        await prisma.personalNote.update({ where: { id: first }, data: { sharedAt: new Date(EARLIER), updatedAt: new Date(Date.now() + 60_000) } });
        expect((await player.get(notesUrl())).body.notes.map((n: { id: string }) => n.id)).toEqual([second, first]);
      });
    });

    it("shared lore does not count against a player's note limit", async () => {
      await share(await lore());
      await prisma.personalNote.createMany({
        data: Array.from({ length: MAX_NOTES_PER_CAMPAIGN - 1 }, (_, i) => ({ campaignId, userId: playerId, title: `n${i}`, content: '' })),
      });
      expect((await create(player, { title: 'last' })).status).toBe(201);
      expect((await create(player, { title: 'over' })).status).toBe(400);
    });

    it('stays inside its campaign and away from non-members', async () => {
      const id = await lore();
      await share(id);
      expect((await player.get(`${notesUrl(otherCampaignId)}/${id}`)).status).toBe(404);
      expect((await stranger.get(`${notesUrl()}/${id}`)).status).toBe(403);
      expect((await stranger.get(notesUrl())).status).toBe(403);
    });

    it('a removed member loses access', async () => {
      const id = await lore();
      await share(id);
      const membership = await prisma.campaignMembership.findUniqueOrThrow({ where: { userId_campaignId: { userId: playerId, campaignId } } });
      await prisma.campaignMembership.delete({ where: { id: membership.id } });
      try {
        expect((await player.get(`${notesUrl()}/${id}`)).status).toBe(403);
        expect((await player.get(notesUrl())).status).toBe(403);
      } finally {
        await prisma.campaignMembership.create({ data: { campaignId, userId: playerId, role: 'PLAYER', characterIds: [] } });
      }
    });

    it('is no longer served once its writer is not the DM', async () => {
      const id = await lore();
      await share(id);
      await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: gmId, campaignId } }, data: { role: 'PLAYER' } });
      try {
        expect(await titles(player)).toEqual([]);
        expect((await player.get(`${notesUrl()}/${id}`)).status).toBe(404);
      } finally {
        await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: gmId, campaignId } }, data: { role: 'GM' } });
      }
    });
  });

  // Markdown is stored exactly as typed and rendered on the client with raw
  // HTML disabled, so a note is never a script-injection route.
  it('stores markdown source verbatim, including things that look like HTML', async () => {
    const content = '# Heading\n\n<script>alert(1)</script>\n\n[link](https://example.invalid)';
    const made = await create(player, { title: 'Markdown', content });
    const res = await player.get(`${notesUrl()}/${made.body.note.id}`);
    expect(res.body.note.content).toBe(content);
  });
});
