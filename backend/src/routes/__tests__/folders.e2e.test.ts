// Added for Mistwarden on 2026-12-05.
/**
 * Folders for scenes and personal notes (validators/folders.ts,
 * utils/folders.ts): filing, the order of items and of folders, what copies
 * and archives keep, and that a scene's folder and a member's note folders
 * reach nobody else.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';

jest.setTimeout(60000);

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let playerId: string;
let otherId: string;
let campaignId: string;
let gm: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;
let other: ReturnType<typeof request.agent>;
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'folders-'));

// Invented names a payload is searched for.
const SECRET_SCENE_FOLDER = 'Vault of Quiet Lanterns';
const SECRET_NOTE_FOLDER = 'Suspects Marrowby';

async function signIn(email: string) {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

const mapsUrl = () => `/api/campaigns/${campaignId}/maps`;
const notesUrl = () => `/api/campaigns/${campaignId}/notes`;
const newMap = async (name: string, data: { folder?: string | null; isTemplate?: boolean } = {}) =>
  prisma.map.create({ data: { campaignId, name, imageUrl: '', baseLayerUrl: '', width: 5, height: 5, tokens: [], annotations: [], ...data } });

interface Listed { id: string; name: string; folder: string | null; sortIndex: number | null; isTemplate: boolean }
async function listMaps() {
  const res = await gm.get(mapsUrl());
  expect(res.status).toBe(200);
  return res.body as { maps: Listed[]; folders: string[] };
}
const namesIn = (maps: Listed[], folder: string | null) => maps.filter((m) => m.folder === folder && !m.isTemplate).map((m) => m.name);

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const gmUser = await createTestUser({ email: `fold-gm-${stamp}@test.mistwarden.local`, displayName: 'GM' });
  const playerUser = await createTestUser({ email: `fold-player-${stamp}@test.mistwarden.local`, displayName: 'Player' });
  const otherUser = await createTestUser({ email: `fold-other-${stamp}@test.mistwarden.local`, displayName: 'Other' });
  gmId = gmUser.id;
  playerId = playerUser.id;
  otherId = otherUser.id;
  campaignId = (await createTestCampaign(gmId, { name: `Folders ${stamp}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  gm = await signIn(gmUser.email);
  player = await signIn(playerUser.email);
  other = await signIn(otherUser.email);
  server = await createWsTestServer();
});

afterAll(async () => {
  await server.close();
  await prisma.campaign.updateMany({ where: { ownerId: gmId }, data: { currentMapId: null } });
  await prisma.campaign.deleteMany({ where: { ownerId: gmId } });
  await cleanupUsers([gmId, playerId, otherId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

describe('scenes in folders', () => {
  it('are listed in the natural order of their names until moved, folders parents first', async () => {
    for (const name of ['Room 10', 'Room 2', 'Room 1']) await newMap(name, { folder: 'Act I/Arc C' });
    await newMap('Act II opening', { folder: 'Act II' });
    const { maps, folders } = await listMaps();
    expect(namesIn(maps, 'Act I/Arc C')).toEqual(['Room 1', 'Room 2', 'Room 10']);
    expect(folders).toEqual(['Act I', 'Act I/Arc C', 'Act II']);
  });

  it('move to a place in their folder, the others making room, and a newcomer joins after the last name before its own', async () => {
    const room10 = (await listMaps()).maps.find((m) => m.name === 'Room 10')!;
    const moved = await gm.put(`${mapsUrl()}/${room10.id}`).send({ position: 0 });
    expect(moved.status).toBe(200);
    expect(moved.body.map).toMatchObject({ folder: 'Act I/Arc C', sortIndex: 0 });
    expect(namesIn((await listMaps()).maps, 'Act I/Arc C')).toEqual(['Room 10', 'Room 1', 'Room 2']);

    const room3 = await newMap('Room 3');
    expect((await gm.put(`${mapsUrl()}/${room3.id}`).send({ folder: ' Act I / Arc C / ' })).status).toBe(200);
    expect(namesIn((await listMaps()).maps, 'Act I/Arc C')).toEqual(['Room 10', 'Room 1', 'Room 2', 'Room 3']);

    // Back to the top level, with an empty path.
    expect((await gm.put(`${mapsUrl()}/${room3.id}`).send({ folder: '' })).body.map.folder).toBeNull();
  });

  it('keep the folder order the GM sets, siblings by it and new folders in natural order after', async () => {
    const res = await gm.put(`${mapsUrl()}/folders`).send({ folders: ['Act II', 'Act I'] });
    expect(res.status).toBe(200);
    expect(res.body.folders).toEqual(['Act II', 'Act I', 'Act I/Arc C']);
    expect((await listMaps()).folders).toEqual(['Act II', 'Act I', 'Act I/Arc C']);
  });

  it('refuse a folder too deep or too long, and a folder order that is not a list of paths', async () => {
    const map = await newMap('Deep');
    expect((await gm.put(`${mapsUrl()}/${map.id}`).send({ folder: 'a/b/c/d/e' })).status).toBe(400);
    expect((await gm.put(`${mapsUrl()}/${map.id}`).send({ folder: 'x'.repeat(201) })).status).toBe(400);
    expect((await gm.put(`${mapsUrl()}/${map.id}`).send({ position: -1 })).status).toBe(400);
    expect((await gm.put(`${mapsUrl()}/folders`).send({ folders: 'Act I' })).status).toBe(400);
    expect((await gm.put(`${mapsUrl()}/folders`).send({ folders: [''] })).status).toBe(400);
    expect((await player.put(`${mapsUrl()}/folders`).send({ folders: ['Act I'] })).status).toBe(403);
    expect(await prisma.map.findUniqueOrThrow({ where: { id: map.id } })).toMatchObject({ folder: null, sortIndex: null });
  });

  it('keep their folder in a duplicate, a template and a scene from it, unless the copy names another', async () => {
    const source = await newMap('Gatehouse', { folder: 'Act II' });
    const copy = await gm.post(`${mapsUrl()}/${source.id}/duplicate`).send({});
    expect(copy.status).toBe(201);
    expect(copy.body.map.folder).toBe('Act II');
    const template = await gm.post(`${mapsUrl()}/${source.id}/save-as-template`).send({});
    expect(template.body.map).toMatchObject({ folder: 'Act II', isTemplate: true });
    const scene = await gm.post(`${mapsUrl()}/${template.body.map.id}/create-from-template`).send({});
    expect(scene.body.map).toMatchObject({ folder: 'Act II', isTemplate: false });
    const elsewhere = await gm.post(`${mapsUrl()}/${source.id}/duplicate`).send({ folder: 'Act I', position: 0 });
    expect(elsewhere.body.map).toMatchObject({ folder: 'Act I', sortIndex: 0 });
  });
});

describe('a campaign archive', () => {
  it('keeps each scene\'s folder and place and the folder order', async () => {
    const source = await createTestCampaign(gmId, { name: 'Archive with folders' });
    await prisma.campaignMembership.create({ data: { userId: gmId, campaignId: source.id, role: 'GM', characterIds: [] } });
    await prisma.campaign.update({ where: { id: source.id }, data: { sceneFolderOrder: ['Later', 'Sooner'] } });
    await prisma.map.create({ data: { campaignId: source.id, name: 'Placed', folder: 'Sooner', sortIndex: 4, imageUrl: '', baseLayerUrl: '', width: 5, height: 5, tokens: [], annotations: [] } });
    await prisma.map.create({ data: { campaignId: source.id, name: 'Loose', imageUrl: '', baseLayerUrl: '', width: 5, height: 5, tokens: [], annotations: [] } });

    const res = await gm.get(`/api/campaigns/${source.id}/export`).buffer(true).parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    const file = path.join(SCRATCH, 'folders.cozyvtt');
    fs.writeFileSync(file, res.body as Buffer);

    const imported = await gm.post('/api/campaigns/import').field('campaignName', 'Imported folders').attach('file', file);
    expect(imported.status).toBe(201);
    const campaign = await prisma.campaign.findUniqueOrThrow({
      where: { id: imported.body.campaignId },
      select: { sceneFolderOrder: true, maps: { select: { name: true, folder: true, sortIndex: true } } },
    });
    expect(campaign.sceneFolderOrder).toEqual(['Later', 'Sooner']);
    expect(campaign.maps).toEqual(expect.arrayContaining([
      { name: 'Placed', folder: 'Sooner', sortIndex: 4 },
      { name: 'Loose', folder: null, sortIndex: null },
    ]));
  });
});

describe('what a player is sent', () => {
  let shownId: string;

  beforeAll(async () => {
    shownId = (await newMap('Shown', { folder: SECRET_SCENE_FOLDER })).id;
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: shownId, sceneFolderOrder: [SECRET_SCENE_FOLDER] } });
  });

  it('never carries a scene folder or the folder order, on any REST read', async () => {
    for (const url of ['/api/campaigns', `/api/campaigns/${campaignId}`, mapsUrl(), `${mapsUrl()}/${shownId}`]) {
      const res = await player.get(url);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain(SECRET_SCENE_FOLDER);
      expect(JSON.stringify(res.body)).not.toContain('sceneFolderOrder');
    }
    // The map itself is the player's, its folder blanked.
    expect((await player.get(`${mapsUrl()}/${shownId}`)).body.map).toMatchObject({ id: shownId, folder: null, sortIndex: null });
  });

  it('never carries it on the socket: on joining, when the scene is shown, and when the GM files it', async () => {
    const cookie = await server.loginAs(playerId);
    const received: unknown[] = [];
    const socket: ClientSocket = await server.connectClient(cookie);
    socket.onAny((event, ...args) => received.push([event, args]));
    const joined = waitForEvent(socket, 'authenticated');
    socket.emit('authenticate', { campaignId });
    await joined;
    try {
      const other = await newMap('Elsewhere', { folder: SECRET_SCENE_FOLDER });
      const changed = waitForEvent(socket, 'map.changed');
      expect((await gm.put(`${mapsUrl()}/${other.id}/set-current`).send({})).status).toBe(200);
      await changed;
      const resent = waitForEvent(socket, 'map.changed');
      expect((await gm.put(`${mapsUrl()}/${other.id}`).send({ folder: `${SECRET_SCENE_FOLDER}/Deeper`, position: 0, name: 'Elsewhere Again' })).status).toBe(200);
      await resent;
      expect(received.length).toBeGreaterThan(1);
      expect(JSON.stringify(received)).not.toContain(SECRET_SCENE_FOLDER);
    } finally {
      socket.disconnect();
      await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: shownId } });
    }
  });
});

describe('notes in folders', () => {
  it('are filed, ordered and moved by their author', async () => {
    const make = async (title: string, folder?: string, position?: number) =>
      (await player.post(notesUrl()).send({ title, folder, position })).body.note as { id: string; folder: string | null; sortIndex: number | null };
    await make('Clue 10', SECRET_NOTE_FOLDER);
    await make('Clue 2', SECRET_NOTE_FOLDER);
    const first = await make('Clue 1', SECRET_NOTE_FOLDER, 2);
    expect(first).toMatchObject({ folder: SECRET_NOTE_FOLDER, sortIndex: 2 });
    await make('Loose page');

    let list = (await player.get(notesUrl())).body as { notes: Array<{ title: string; folder: string | null }>; folders: string[] };
    expect(list.notes.map((n) => n.title)).toEqual(['Loose page', 'Clue 2', 'Clue 10', 'Clue 1']);
    expect(list.folders).toEqual([SECRET_NOTE_FOLDER]);

    expect((await player.put(`${notesUrl()}/${first.id}`).send({ position: 0 })).status).toBe(200);
    expect((await player.put(`${notesUrl()}/${first.id}`).send({ folder: 'a/b/c/d/e' })).status).toBe(400);
    list = (await player.get(notesUrl())).body;
    expect(list.notes.map((n) => n.title)).toEqual(['Loose page', 'Clue 1', 'Clue 2', 'Clue 10']);

    await make('Zeta', 'Archive');
    expect((await player.put(`${notesUrl()}/folders`).send({ folders: ['Archive', SECRET_NOTE_FOLDER] })).body.folders).toEqual(['Archive', SECRET_NOTE_FOLDER]);
    expect((await player.get(notesUrl())).body.folders).toEqual(['Archive', SECRET_NOTE_FOLDER]);
  });

  it('reach no other member, the GM included, on any read', async () => {
    for (const agent of [other, gm]) {
      for (const url of ['/api/campaigns', `/api/campaigns/${campaignId}`, `/api/campaigns/${campaignId}/characters`, notesUrl()]) {
        const res = await agent.get(url);
        expect(res.status).toBe(200);
        expect(JSON.stringify(res.body)).not.toContain(SECRET_NOTE_FOLDER);
        expect(JSON.stringify(res.body)).not.toContain('noteFolderOrder');
      }
    }
    // Nor does another member's folder order change the author's.
    expect((await other.put(`${notesUrl()}/folders`).send({ folders: ['Mine'] })).status).toBe(200);
    expect((await player.get(notesUrl())).body.folders).toEqual(['Archive', SECRET_NOTE_FOLDER]);
  });
});
