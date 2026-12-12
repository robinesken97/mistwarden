/**
 * The Documents tab: folders, and a document or a lore note the GM keeps hidden.
 *
 * The rule under test: what is Hidden never reaches a player, by the list, by
 * its id, by the file, by the asset list, and not as a count. Only the GM can
 * hide, show or file a document, and moving between folders keeps working.
 * Notes and documents send no websocket events, so there is nothing to leak there.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-docstab-test-'));
process.env.UPLOAD_DIR = UPLOAD_DIR;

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
      createTestUser({ email: `docstab-gm-${stamp}@test.mistwarden.local`, displayName: 'Tab GM' }),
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
    it('lists in Handouts, shown, for the GM and a player', async () => {
      await written('Town map');
      for (const agent of [gm, player]) {
        const [doc] = (await agent.get(url())).body.documents;
        expect(doc).toMatchObject({ name: 'Town map', folder: 'Handouts', hidden: false, shared: false });
      }
    });

    it('hidden: the GM still lists it, a player gets no row, no count, no file and no asset-list entry', async () => {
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
      expect((await gm.delete(url(`/${id}`))).status).toBe(404);
      expect((await gm.get(url())).body.documents[0]).toMatchObject({ hidden: true, folder: 'Rules', shared: false });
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

    it('a personal one files under Handouts, a global one under Rules, unless the GM says where', async () => {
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

    it('hidden: a player gets no row and cannot read a personal one, and the GM can', async () => {
      const personal = await mine('USER', 'Private handout');
      await gm.post(url()).send({ assetId: personal, hidden: true });
      expect((await gm.get(url())).body.documents).toEqual([expect.objectContaining({ name: 'Private handout', hidden: true, shared: true })]);
      expect((await player.get(url())).body.documents).toEqual([]);
      expect((await player.get(`/api/assets/documents/${personal}`)).status).toBe(404);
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

    it('moves a lore note between folders, and a player cannot move the GM\'s', async () => {
      const made = await gm.post(`/api/campaigns/${campaignId}/notes`).send({ title: 'The Mist', kind: 'lore', folder: 'Act I' });
      const noteUrl = `/api/campaigns/${campaignId}/notes/${made.body.note.id}`;
      expect((await gm.put(noteUrl).send({ folder: 'Act II/Arc C' })).body.note.folder).toBe('Act II/Arc C');
      expect((await player.put(noteUrl).send({ folder: 'Mine' })).status).toBe(404);
    });
  });

  describe('lore the GM keeps hidden', () => {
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
