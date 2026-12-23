/**
 * The Documents tab: folders, and a document or a lore note the GM keeps hidden.
 *
 * The rule under test: what is Hidden never reaches a player, by the list, by
 * its id, by the file, by the asset list, and not as a count. Only the GM can
 * hide, show or file a document, and moving between folders keeps working.
 * A document shown to some players by name reaches those alone, who cannot
 * tell it from one shown to everyone; `documents.changed` goes to the GM and
 * to whoever's own list changed, and names no document. Notes send no event.
 * The folders' names are the GM's alone: roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-docstab-test-'));
process.env.UPLOAD_DIR = UPLOAD_DIR;

jest.mock('../../websocket/utils', () => ({
  ...jest.requireActual('../../websocket/utils'),
  broadcastToUser: jest.fn(),
}));

import { randomUUID } from 'crypto';
import { broadcastToUser } from '../../websocket/utils';
import { documentsSeenBy, maySeeDocument } from '../../utils/documentViewers';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
type Agent = ReturnType<typeof request.agent>;

describe('Documents tab', () => {
  let gmId: string;
  let playerId: string;
  let campaignId: string;
  const assetIds: string[] = [];
  let gm: Agent;
  let player: Agent;

  const login = async (email: string) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  const url = (suffix = '') => `/api/campaigns/${campaignId}/documents${suffix}`;
  /** A document written inside the campaign (CAMPAIGN scope, the campaign's own). */
  const written = async (name: string) => {
    const res = await gm.post('/api/assets/documents').send({ name, format: 'md', content: `# ${name}`, scope: 'CAMPAIGN', campaignId });
    expect(res.status).toBe(201);
    assetIds.push(res.body.asset.id);
    return res.body.asset.id as string;
  };
  const listNames = async (agent: Agent) => (await agent.get(url())).body.documents.map((d: { name: string }) => d.name).sort();

  beforeAll(async () => {
    const stamp = Date.now();
    const [g, p] = await Promise.all([
      createTestUser({ email: `docstab-gm-${stamp}@test.mistwarden.local`, displayName: 'Tab DM' }),
      createTestUser({ email: `docstab-player-${stamp}@test.mistwarden.local`, displayName: 'Tab Player' }),
    ]);
    gmId = g.id; playerId = p.id;
    campaignId = (await createTestCampaign(gmId, { name: `Docs tab ${stamp}` })).id;
    await prisma.campaignMembership.createMany({
      data: [
        { userId: gmId, campaignId, role: 'GM', characterIds: [] },
        { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
      ],
    });
    gm = await login(g.email);
    player = await login(p.email);
  });

  afterAll(async () => {
    await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
    await cleanupCampaigns([campaignId]);
    await cleanupUsers([gmId, playerId]);
    await prisma.$disconnect();
    fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await prisma.campaignDocument.deleteMany({ where: { campaignId } });
    await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
    assetIds.length = 0;
    await prisma.personalNote.deleteMany({ where: { campaignId } });
  });

  describe('a document the campaign wrote', () => {
    it('lists in Handouts, shown, for the DM and a player', async () => {
      await written('Town map');
      for (const agent of [gm, player]) {
        const [doc] = (await agent.get(url())).body.documents;
        expect(doc).toMatchObject({ name: 'Town map', hidden: false, shared: false });
        expect(doc.folder).toBe(agent === gm ? 'Handouts' : undefined);
      }
    });

    it('hidden: the DM still lists it, a player gets no row, no count, no file and no asset-list entry', async () => {
      const id = await written('Secret plan');
      await written('Open map');
      expect((await gm.patch(url(`/${id}`)).send({ hidden: true })).status).toBe(200);

      expect(await listNames(gm)).toEqual(['Open map', 'Secret plan']);
      expect(await listNames(player)).toEqual(['Open map']);
      expect((await player.get(url())).body).not.toHaveProperty('hidden');
      expect((await player.get(`/api/assets/documents/${id}`)).status).toBe(404);
      expect((await gm.get(`/api/assets/documents/${id}`)).status).toBe(200);

      const assets = await player.get(`/api/assets?campaignId=${campaignId}&type=DOCUMENT`);
      expect(assets.body.assets.map((a: { name: string }) => a.name)).toEqual(['Open map']);

      // Shown again, it is back.
      expect((await gm.patch(url(`/${id}`)).send({ hidden: false })).status).toBe(200);
      expect(await listNames(player)).toEqual(['Open map', 'Secret plan']);
      expect((await player.get(`/api/assets/documents/${id}`)).status).toBe(200);
    });
  });

  describe("stopping a share", () => {
    it("never takes the folder and the flag off a campaign's own document: that has no share to remove", async () => {
      const id = await written('Plan');
      await gm.patch(url(`/${id}`)).send({ hidden: true, folder: 'Rules' });
      jest.mocked(broadcastToUser).mockClear();
      expect((await gm.delete(url(`/${id}`))).status).toBe(404);
      expect((await gm.get(url())).body.documents[0]).toMatchObject({ hidden: true, folder: 'Rules', shared: false });
      expect(broadcastToUser).not.toHaveBeenCalled();
      expect((await player.get(url())).body.documents).toEqual([]);
    });
  });

  describe('a document linked from elsewhere', () => {
    const mine = async (scope: 'USER' | 'GLOBAL', name: string) => {
      const asset = await prisma.asset.create({
        data: {
          type: 'DOCUMENT', scope, uploadedById: gmId, filename: 'x.md', originalName: 'x.md',
          mimeType: 'text/markdown', fileSize: 1, filePath: '/nonexistent/x.md', name,
        },
      });
      assetIds.push(asset.id);
      return asset.id;
    };

    it('a personal one files under Handouts, a global one under Rules, unless the DM says where', async () => {
      const personal = await mine('USER', 'Handout');
      const global = await mine('GLOBAL', 'Rules handbook');
      expect((await gm.post(url()).send({ assetId: personal })).status).toBe(201);
      expect((await gm.post(url()).send({ assetId: global })).status).toBe(201);
      const byName = Object.fromEntries((await gm.get(url())).body.documents.map((d: { name: string; folder: string }) => [d.name, d.folder]));
      expect(byName).toEqual({ Handout: 'Handouts', 'Rules handbook': 'Rules' });
      expect((await gm.delete(url(`/${global}`))).status).toBe(200);
      expect((await gm.post(url()).send({ assetId: global, folder: ' Rules / Extra ' })).status).toBe(201);
      expect((await gm.get(url())).body.documents.find((d: { name: string }) => d.name === 'Rules handbook').folder).toBe('Rules/Extra');
    });

    it('hidden: a player gets no row and cannot read a personal one, and the DM can', async () => {
      const personal = await mine('USER', 'Private handout');
      await gm.post(url()).send({ assetId: personal, hidden: true });
      expect((await gm.get(url())).body.documents).toEqual([expect.objectContaining({ name: 'Private handout', hidden: true, shared: true })]);
      expect((await player.get(url())).body.documents).toEqual([]);
      expect((await player.get(`/api/assets/documents/${personal}`)).status).toBe(404);
    });
  });

  describe('a document shown to some players', () => {
    let otherId: string;
    let watcherId: string;
    let strangerId: string;
    let other: Agent;
    let watcher: Agent;
    let stranger: Agent;
    const extraCampaigns: string[] = [];

    beforeAll(async () => {
      const stamp = `${Date.now()}-${randomUUID().slice(0, 6)}`;
      const [o, w, s] = await Promise.all(['other', 'watcher', 'stranger'].map((name) =>
        createTestUser({ email: `docstab-${name}-${stamp}@test.mistwarden.local`, displayName: `Tab ${name}` })));
      otherId = o.id; watcherId = w.id; strangerId = s.id;
      // One at a time: one address may have only two sign-ins checked at once.
      other = await login(o.email);
      watcher = await login(w.email);
      stranger = await login(s.email);
    });
    beforeEach(async () => {
      for (const [userId, role] of [[playerId, 'PLAYER'], [otherId, 'PLAYER'], [watcherId, 'SPECTATOR']] as const) {
        await prisma.campaignMembership.upsert({
          where: { userId_campaignId: { userId, campaignId } },
          create: { userId, campaignId, role, characterIds: [] },
          update: { role },
        });
      }
      jest.mocked(broadcastToUser).mockClear();
    });
    afterAll(async () => {
      await cleanupCampaigns(extraCampaigns);
      await cleanupUsers([otherId, watcherId, strangerId]);
    });

    const stored = async (assetId: string) => {
      const row = await prisma.campaignDocument.findUnique({ where: { campaignId_assetId: { campaignId, assetId } } });
      return row && { hidden: row.hidden, shownTo: row.shownTo };
    };
    const change = (id: string, body: object) => gm.patch(url(`/${id}`)).send(body);
    const read = async (agent: Agent, id: string) => (await agent.get(`/api/assets/documents/${id}`)).status;
    /** Who has been told since the last call, by id, sorted; every event's name and whole payload checked. */
    const told = () => {
      const calls = jest.mocked(broadcastToUser).mock.calls.filter(([, event]) => event === 'documents.changed');
      for (const call of calls) expect(call).toEqual([expect.any(String), 'documents.changed', { campaignId }]);
      jest.mocked(broadcastToUser).mockClear();
      return calls.map(([userId]) => userId).sort();
    };
    const someoneElses = async (scope: 'USER' | 'GLOBAL') => {
      const asset = await prisma.asset.create({
        data: {
          type: 'DOCUMENT', scope, uploadedById: gmId, filename: 'z.md', originalName: 'z.md',
          mimeType: 'text/markdown', fileSize: 1, filePath: '/nonexistent/z.md', name: 'Linked',
        },
      });
      assetIds.push(asset.id);
      return asset.id;
    };

    it('stores what each request asks for, and an older client that sends hidden alone works as before', async () => {
      const id = await written('Letter');
      const cases: Array<[object, { hidden: boolean; shownTo: string[] }]> = [
        [{ hidden: true, shownTo: [playerId, playerId] }, { hidden: true, shownTo: [playerId] }],
        [{ folder: 'Letters' }, { hidden: true, shownTo: [playerId] }],
        [{ hidden: true }, { hidden: true, shownTo: [] }],
        [{ shownTo: [playerId, watcherId] }, { hidden: true, shownTo: [playerId, watcherId] }],
        [{ hidden: false }, { hidden: false, shownTo: [] }],
        [{ shownTo: [playerId] }, { hidden: true, shownTo: [playerId] }],
        [{ shownTo: [] }, { hidden: true, shownTo: [] }],
        [{ hidden: false, shownTo: [] }, { hidden: false, shownTo: [] }],
      ];
      for (const [body, expected] of cases) {
        const res = await change(id, body);
        expect({ body, status: res.status, link: res.body.link }).toMatchObject({ body, status: 200, link: expected });
        expect(await stored(id)).toEqual(expected);
        expect((await gm.get(url())).body.documents[0]).toMatchObject(expected);
      }
    });

    it('refuses everyone with a list, an id that is no player here, and one that is no id, and stores nothing', async () => {
      const id = await written('Letter');
      const linked = await someoneElses('USER');
      for (const body of [
        { hidden: false, shownTo: [playerId] }, { shownTo: [strangerId] }, { shownTo: [playerId, gmId] },
        { hidden: true, shownTo: ['everyone'] }, { shownTo: Array.from({ length: 101 }, () => randomUUID()) },
      ]) {
        expect({ body, status: (await change(id, body)).status }).toEqual({ body, status: 400 });
        expect({ body, status: (await gm.post(url()).send({ assetId: linked, ...body })).status }).toEqual({ body, status: 400 });
      }
      expect((await player.patch(url(`/${id}`)).send({ shownTo: [playerId] })).status).toBe(403);
      expect(await prisma.campaignDocument.count({ where: { campaignId } })).toBe(0);
      expect(told()).toEqual([]);
    });

    it.each([
      ['written in the campaign', () => written('Letter')],
      ['shared with it by link', async () => { const id = await someoneElses('USER'); await gm.post(url()).send({ assetId: id }); return id; }],
    ])('%s: only the listed read it and find it in a list or a count', async (_, make) => {
      const id = await make();
      expect((await change(id, { hidden: true, shownTo: [playerId, watcherId] })).status).toBe(200);
      const own = (await prisma.asset.findUniqueOrThrow({ where: { id } })).scope === 'CAMPAIGN';
      // The linked one has no file on disk, so a read let through answers 404 from the file: canReadAsset is asked through the details.
      const details = async (agent: Agent) => (await agent.get(`/api/assets/${id}`)).status;
      for (const [agent, sees] of [[gm, true], [player, true], [watcher, true], [other, false]] as const) {
        expect((await agent.get(url())).body.documents.map((d: { id: string }) => d.id)).toEqual(sees ? [id] : []);
        expect(await details(agent)).toBe(sees ? 200 : 404);
        if (!own) continue;
        expect(await read(agent, id)).toBe(sees ? 200 : 404);
        const assets = (await agent.get(`/api/assets?campaignId=${campaignId}&type=DOCUMENT&search=Letter`)).body;
        expect(assets.assets.map((a: { id: string }) => a.id)).toEqual(sees ? [id] : []);
        expect(assets.pagination.total).toBe(sees ? 1 : 0);
      }
      expect((await stranger.get(url())).status).toBe(403);
      expect(await details(stranger)).toBe(404);
    });

    it('reads to a listed player exactly as one shown to everyone', async () => {
      const elsewhere = await prisma.asset.findUniqueOrThrow({ where: { id: await someoneElses('USER') } });
      await gm.post(url()).send({ assetId: elsewhere.id });
      // Uploaded by a player, so the DM who changes it is not its uploader; and the oldest is changed, not the newest.
      const id = await written('Letter');
      await prisma.asset.update({ where: { id }, data: { uploadedById: otherId, createdAt: new Date('2026-01-01T00:00:00Z') } });
      await written('Open letter');
      const list = async () => (await player.get(url())).body;
      const before = await list();
      expect(before.documents.map((d: { name: string }) => d.name)).toEqual(['Open letter', 'Linked', 'Letter']);

      await change(id, { hidden: true, shownTo: [playerId, watcherId] });
      await change(elsewhere.id, { hidden: true, shownTo: [playerId, watcherId] });
      // Every value and the order: nothing in it says who sees it, that it was changed, when or by whom.
      expect(await list()).toEqual(before);
      const all = JSON.stringify([await list(), (await player.get(`/api/assets/documents/${id}`)).body, (await player.get(`/api/assets/${id}`)).body]);
      expect(all).not.toContain('shownTo');
      expect(all).not.toContain(watcherId);
    });

    describe('since when they see it', () => {
      const EARLIER = '2026-02-01T10:00:00.000Z';
      const LATER = '2026-02-02T10:00:00.000Z';
      let started: string;
      beforeEach(async () => {
        await prisma.campaignMembership.updateMany({ where: { campaignId }, data: { joinedAt: new Date('2026-01-01T00:00:00Z') } });
        started = new Date().toISOString();
      });
      /** The campaign's own, uploaded then; made in the database, as an account may write only so many documents in a while. */
      const uploaded = async (name: string, at: string) => {
        const asset = await prisma.asset.create({ data: {
          type: 'DOCUMENT', scope: 'CAMPAIGN', campaignId, uploadedById: gmId, filename: 'o.md', originalName: 'o.md',
          mimeType: 'text/markdown', fileSize: 1, filePath: '/nonexistent/o.md', name, createdAt: new Date(at),
        } });
        assetIds.push(asset.id);
        return asset.id;
      };
      const docs = async (agent: Agent) => (await agent.get(url())).body.documents;
      const dateOf = async (agent: Agent): Promise<string | null> => (await docs(agent))[0].shownAt;
      const isNew = (date: string | null) => expect(date! >= started).toBe(true);

      it("the campaign's own is seen since its upload, and filing it makes it no newer", async () => {
        const id = await uploaded('Letter', EARLIER);
        expect(await dateOf(player)).toBe(EARLIER);
        await change(id, { folder: 'Letters' });
        expect(await dateOf(player)).toBe(EARLIER);
        await change(id, { hidden: true, shownTo: [playerId] });
        const before = await docs(player);
        expect(before[0].shownAt).toBe(EARLIER);
        await change(id, { hidden: true, shownTo: [playerId, otherId] });
        expect(await docs(player)).toEqual(before);
        isNew(await dateOf(other));
        await change(id, { hidden: false });
        expect(await docs(player)).toEqual(before);
        await change(id, { hidden: true });
        await change(id, { hidden: false });
        isNew(await dateOf(player));
      });

      it('one shared from elsewhere is seen since then, to those it is shared with', async () => {
        const id = await someoneElses('USER');
        await gm.post(url()).send({ assetId: id, hidden: true, shownTo: [playerId] });
        isNew(await dateOf(player));
        const [first] = await docs(player);
        await change(id, { hidden: false });
        expect(await docs(player)).toEqual([first]);
        expect((await dateOf(other))! >= first.shownAt).toBe(true);
      });

      it('one shared before the dates were kept has none, until it is shown again', async () => {
        const id = await someoneElses('USER');
        await prisma.campaignDocument.create({ data: { campaignId, assetId: id, linkedById: gmId, hidden: true, shownTo: [playerId] } });
        expect(await dateOf(player)).toBeNull();
        await change(id, { hidden: false });
        expect(await dateOf(player)).toBeNull();
        isNew(await dateOf(other));
        await change(id, { hidden: true, shownTo: [playerId] });
        expect(await dateOf(player)).toBeNull();
      });

      it("lists the newest first, whatever was changed last; the DM's list stays by when each was added", async () => {
        const old = await uploaded('Old', EARLIER);
        await uploaded('Recent', LATER);
        const undated = await uploaded('Undated', '2026-02-03T10:00:00.000Z');
        await prisma.campaignDocument.create({ data: { campaignId, assetId: undated, linkedById: gmId } });
        await change(old, { folder: 'Letters' });
        const names = async (agent: Agent) => (await docs(agent)).map((d: { name: string }) => d.name);
        expect(await names(player)).toEqual(['Recent', 'Old', 'Undated']);
        expect(await names(gm)).toEqual(['Old', 'Recent', 'Undated']);
      });

      it('a player is told that one date and no reader, the DM no map', async () => {
        const id = await uploaded('Letter', EARLIER);
        const made = await gm.post(url()).send({ assetId: id, hidden: true, shownTo: [playerId, otherId] });
        expect(JSON.stringify(made.body)).not.toContain('shownAt');
        for (const agent of [player, other]) {
          const all = JSON.stringify(await docs(agent));
          expect(all).not.toMatch(new RegExp(`${playerId}|${otherId}|createdAt|linkedAt|updatedAt`));
          expect((await docs(agent))[0].shownAt).toEqual(expect.any(String));
        }
        expect(JSON.stringify(await docs(gm))).not.toContain('shownAt');
      });

      it('a player who leaves takes their date along', async () => {
        const id = await uploaded('Letter', EARLIER);
        await change(id, { hidden: true, shownTo: [playerId, otherId] });
        await player.post(`/api/campaigns/${campaignId}/leave`);
        const row = await prisma.campaignDocument.findFirstOrThrow({ where: { assetId: id }, omit: { shownAt: false } });
        expect(Object.keys(row.shownAt as object)).toEqual([otherId]);
      });
    });

    it('lends its pictures to the listed alone', async () => {
      const picture = await prisma.asset.create({
        data: {
          type: 'MAP', scope: 'CAMPAIGN', campaignId, uploadedById: gmId, filename: 'm.png', originalName: 'm.png',
          mimeType: 'image/png', fileSize: 1, filePath: '/nonexistent/m.png', name: 'Vault',
        },
      });
      assetIds.push(picture.id);
      const made = await gm.post('/api/assets/documents').send({ name: 'Letter', format: 'md', content: `![](/api/assets/maps/${picture.id})`, scope: 'CAMPAIGN', campaignId });
      assetIds.push(made.body.asset.id);
      await change(made.body.asset.id, { shownTo: [playerId] });
      for (const [agent, sees] of [[player, true], [other, false], [watcher, false], [gm, true]] as const) {
        expect((await agent.get(`/api/assets/${picture.id}`)).status).toBe(sees ? 200 : 404);
        const maps = (await agent.get(`/api/assets?campaignId=${campaignId}&type=MAP`)).body.assets;
        expect(maps.map((a: { id: string }) => a.id)).toEqual(sees ? [picture.id] : []);
      }
    });

    it("a server Library document leaves the unlisted's list, and stays readable to every account", async () => {
      const id = await someoneElses('GLOBAL');
      expect((await gm.post(url()).send({ assetId: id, hidden: true, shownTo: [playerId] })).status).toBe(201);
      expect(await stored(id)).toEqual({ hidden: true, shownTo: [playerId] });
      expect(await listNames(player)).toEqual(['Linked']);
      expect(await listNames(other)).toEqual([]);
      expect((await other.get(`/api/assets/${id}`)).status).toBe(200);
      // Sharing it again changes nothing, whatever it asks for.
      expect((await gm.post(url()).send({ assetId: id, hidden: false })).status).toBe(201);
      expect(await stored(id)).toEqual({ hidden: true, shownTo: [playerId] });
    });

    it("hidden at another table it is shared with, it stays in the asset list of its own campaign's players", async () => {
      const id = await written('Letter');
      const elsewhere = (await createTestCampaign(gmId, { name: 'Docs tab elsewhere' })).id;
      extraCampaigns.push(elsewhere);
      await prisma.campaignMembership.createMany({
        data: [{ userId: gmId, campaignId: elsewhere, role: 'GM', characterIds: [] }, { userId: playerId, campaignId: elsewhere, role: 'PLAYER', characterIds: [] }],
      });
      expect((await gm.post(`/api/campaigns/${elsewhere}/documents`).send({ assetId: id, hidden: true })).status).toBe(201);
      expect((await player.get('/api/assets?type=DOCUMENT')).body.assets.map((a: { id: string }) => a.id)).toContain(id);
      expect((await player.get(`/api/campaigns/${elsewhere}/documents`)).body.documents).toEqual([]);
      // Kept from the player in its own campaign, a list at the other table does not open it.
      await prisma.campaignDocument.updateMany({ where: { campaignId: elsewhere, assetId: id }, data: { shownTo: [playerId] } });
      await change(id, { hidden: true });
      expect(await read(player, id)).toBe(404);
      expect((await player.get('/api/assets?type=DOCUMENT')).body.assets.map((a: { id: string }) => a.id)).not.toContain(id);
    });

    it('kept from a player in its own campaign, it is not named to them at another table either', async () => {
      const id = await written('Letter');
      const elsewhere = (await createTestCampaign(gmId, { name: 'Docs tab second table' })).id;
      extraCampaigns.push(elsewhere);
      await prisma.campaignMembership.createMany({
        data: ([[gmId, 'GM'], [playerId, 'PLAYER'], [otherId, 'PLAYER'], [strangerId, 'PLAYER']] as const)
          .map(([userId, role]) => ({ userId, campaignId: elsewhere, role, characterIds: [] })),
      });
      await change(id, { hidden: true, shownTo: [otherId] });
      jest.mocked(broadcastToUser).mockClear();
      const there = `/api/campaigns/${elsewhere}/documents`;
      const toldThere = () => {
        const ids = jest.mocked(broadcastToUser).mock.calls.filter(([, event]) => event === 'documents.changed').map(([userId]) => userId).sort();
        jest.mocked(broadcastToUser).mockClear();
        return ids;
      };

      // The stranger is no member of its own campaign, so nothing there keeps it from them.
      const seeing = [gmId, otherId, strangerId].sort();
      expect((await gm.post(there).send({ assetId: id })).status).toBe(201);
      expect(toldThere()).toEqual(seeing);
      for (const [agent, sees] of [[gm, true], [other, true], [stranger, true], [player, false]] as const) {
        expect((await agent.get(there)).body.documents.map((d: { id: string }) => d.id)).toEqual(sees ? [id] : []);
        expect((await agent.get(`/api/assets/${id}`)).status).toBe(sees ? 200 : 404);
      }
      expect((await gm.patch(`${there}/${id}`).send({ folder: 'Letters' })).status).toBe(200);
      expect(toldThere()).toEqual([gmId]);
      expect((await gm.delete(`${there}/${id}`)).status).toBe(200);
      expect(toldThere()).toEqual(seeing);
    });

    it('tells the DM and those whose own list changed, and nobody else', async () => {
      const id = await written('Letter');
      const everyone = [gmId, playerId, otherId, watcherId];
      const steps: Array<[object, string[]]> = [
        [{ hidden: true, shownTo: [playerId] }, [gmId, otherId, watcherId]],
        [{ hidden: true, shownTo: [playerId, otherId] }, [gmId, otherId]],
        [{ folder: 'Letters' }, [gmId]],
        [{ hidden: true }, [gmId, playerId, otherId]],
        [{ folder: 'Rules' }, [gmId]],
        [{ hidden: false }, everyone],
      ];
      for (const [body, expected] of steps) {
        await change(id, body);
        expect({ body, told: told() }).toEqual({ body, told: [...expected].sort() });
      }

      const linked = await someoneElses('USER');
      await gm.post(url()).send({ assetId: linked, shownTo: [otherId] });
      expect(told()).toEqual([gmId, otherId].sort());
      await gm.post(url()).send({ assetId: linked });
      expect(told()).toEqual([]);
      await gm.delete(url(`/${linked}`));
      expect(told()).toEqual([gmId, otherId].sort());
    });

    it('a player who leaves is off the list for good, and the document stays hidden', async () => {
      const id = await written('Letter');
      await change(id, { hidden: true, shownTo: [playerId, otherId] });
      expect((await player.post(`/api/campaigns/${campaignId}/leave`)).status).toBe(200);
      expect(await stored(id)).toEqual({ hidden: true, shownTo: [otherId] });
      expect(await read(player, id)).toBe(404);

      await prisma.campaignMembership.create({ data: { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] } });
      expect(await listNames(player)).toEqual([]);
      expect(await read(player, id)).toBe(404);

      // The last one listed leaves: nobody, never everyone.
      expect((await gm.delete(`/api/campaigns/${campaignId}/members/${otherId}`)).status).toBe(200);
      expect(await stored(id)).toEqual({ hidden: true, shownTo: [] });
    });

    it('a player who leaves while the DM lists them is not left on the list', async () => {
      const id = await written('Letter');
      await change(id, { hidden: true });
      // Holds the row the change writes: the change has read the members and waits here while the player leaves.
      const { left, listing } = await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT id FROM "CampaignDocument" WHERE "assetId" = ${id} FOR UPDATE`;
        const listing = change(id, { hidden: true, shownTo: [playerId] }).then((res) => res.status);
        const waiting = async () => (await prisma.$queryRaw<unknown[]>`SELECT 1 FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`).length > 0;
        for (let tries = 0; !(await waiting()); tries++) {
          if (tries > 200) throw new Error('The change never came to wait for the row');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        const left = (await player.post(`/api/campaigns/${campaignId}/leave`)).status;
        return { left, listing: () => listing };
      }, { timeout: 15_000 });
      expect(left).toBe(200);
      expect(await listing()).toBe(400);
      expect(await stored(id)).toEqual({ hidden: true, shownTo: [] });
    });

    it('a listed player who takes the DM seat is off the list, and gives it back unlisted', async () => {
      const id = await written('Letter');
      await change(id, { hidden: true, shownTo: [playerId, otherId] });
      expect((await gm.put(`/api/campaigns/${campaignId}/gm`).send({ userId: playerId })).status).toBe(200);
      try {
        expect(await stored(id)).toEqual({ hidden: true, shownTo: [otherId] });
      } finally {
        expect((await player.put(`/api/campaigns/${campaignId}/gm`).send({ userId: gmId })).status).toBe(200);
      }
      expect(await read(player, id)).toBe(404);
    });

    it('a deleted account is off the list', async () => {
      const leaver = await createTestUser({ displayName: 'Tab leaver' });
      await prisma.campaignMembership.create({ data: { userId: leaver.id, campaignId, role: 'PLAYER', characterIds: [] } });
      const id = await written('Letter');
      await change(id, { hidden: true, shownTo: [playerId, leaver.id] });
      expect((await (await login(leaver.email)).delete('/api/auth/account').send({ password: TEST_PASSWORD })).status).toBe(200);
      expect(await stored(id)).toEqual({ hidden: true, shownTo: [playerId] });
    });

    it('the rule and its database filter agree', async () => {
      for (const [hidden, shownTo] of [[false, []], [false, [playerId]], [true, []], [true, [playerId]], [true, [otherId]]] as Array<[boolean, string[]]>) {
        const id = await written('Letter');
        await prisma.campaignDocument.create({ data: { campaignId, assetId: id, linkedById: gmId, hidden, shownTo } });
        const found = (await prisma.campaignDocument.count({ where: { assetId: id, ...documentsSeenBy(playerId) } })) === 1;
        expect({ hidden, shownTo, found }).toEqual({ hidden, shownTo, found: maySeeDocument({ hidden, shownTo }, playerId, false) });
        expect(maySeeDocument({ hidden, shownTo }, playerId, true)).toBe(true);
      }
      expect(maySeeDocument(null, playerId, false)).toBe(true);
    });
  });

  describe('who may change it', () => {
    it('a player cannot hide, show or file a document', async () => {
      const id = await written('Plan');
      expect((await player.patch(url(`/${id}`)).send({ hidden: true })).status).toBe(403);
      expect((await player.patch(url(`/${id}`)).send({ folder: 'Rules' })).status).toBe(403);
      expect(await prisma.campaignDocument.count({ where: { campaignId } })).toBe(0);
    });

    it('answers 404 for a document that is not in the campaign, and 400 for an empty change', async () => {
      const other = await prisma.asset.create({
        data: { type: 'DOCUMENT', scope: 'USER', uploadedById: gmId, filename: 'y.md', originalName: 'y.md', mimeType: 'text/markdown', fileSize: 1, filePath: '/nonexistent/y.md', name: 'Elsewhere' },
      });
      assetIds.push(other.id);
      expect((await gm.patch(url(`/${other.id}`)).send({ hidden: true })).status).toBe(404);
      const id = await written('Plan');
      expect((await gm.patch(url(`/${id}`)).send({})).status).toBe(400);
    });
  });

  describe('moving between folders', () => {
    it('files a document, moves it again and back to the default with null', async () => {
      const id = await written('Plan');
      const folderOf = async () => (await gm.get(url())).body.documents[0].folder;
      expect((await gm.patch(url(`/${id}`)).send({ folder: 'Lore/Scenes' })).body.link.folder).toBe('Lore/Scenes');
      expect(await folderOf()).toBe('Lore/Scenes');
      await gm.patch(url(`/${id}`)).send({ folder: 'Rules' });
      expect(await folderOf()).toBe('Rules');
      await gm.patch(url(`/${id}`)).send({ folder: null });
      expect(await folderOf()).toBe('Handouts');
      // Filing leaves it unhidden, and hiding leaves its folder.
      await gm.patch(url(`/${id}`)).send({ folder: 'Rules', hidden: true });
      await gm.patch(url(`/${id}`)).send({ hidden: false });
      expect((await gm.get(url())).body.documents[0]).toMatchObject({ folder: 'Rules', hidden: false });
    });

    it('moves a lore note between folders, and a player cannot move the DM\'s', async () => {
      const made = await gm.post(`/api/campaigns/${campaignId}/notes`).send({ title: 'The Mist', kind: 'lore', folder: 'Act I' });
      const noteUrl = `/api/campaigns/${campaignId}/notes/${made.body.note.id}`;
      expect((await gm.put(noteUrl).send({ folder: 'Act II/Arc C' })).body.note.folder).toBe('Act II/Arc C');
      expect((await player.put(noteUrl).send({ folder: 'Mine' })).status).toBe(404);
    });
  });

  describe('lore the DM keeps hidden', () => {
    it('a player gets no row, no body and no count; shared, they get both', async () => {
      const made = await gm.post(`/api/campaigns/${campaignId}/notes`).send({ title: 'Harbour secrets', kind: 'lore', content: 'the master hides a key' });
      const id = made.body.note.id as string;
      const noteUrl = `/api/campaigns/${campaignId}/notes/${id}`;

      const hiddenList = await player.get(`/api/campaigns/${campaignId}/notes`);
      expect(hiddenList.body.notes).toEqual([]);
      expect(hiddenList.body.folders).toEqual([]);
      expect((await player.get(noteUrl)).status).toBe(404);
      expect(JSON.stringify(hiddenList.body)).not.toContain('Harbour');

      expect((await player.put(noteUrl).send({ shared: true })).status).toBe(404);
      expect((await gm.put(noteUrl).send({ shared: true })).status).toBe(200);
      expect((await player.get(`/api/campaigns/${campaignId}/notes`)).body.notes).toEqual([expect.objectContaining({ title: 'Harbour secrets', fromGm: true })]);
      expect((await player.get(noteUrl)).body.note.content).toBe('the master hides a key');

      expect((await gm.put(noteUrl).send({ shared: false })).status).toBe(200);
      expect((await player.get(noteUrl)).status).toBe(404);
    });
  });
});
