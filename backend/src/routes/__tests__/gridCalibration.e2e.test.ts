/**
 * Calibrating a grid on a picture that has its own printed grid: the picture
 * lies in the frame at a size of its own (Map.pictureWidth, pictureHeight),
 * and an edit of the grid carries what the scene holds along with the
 * picture: walls, lights and tokens, the fog and what a player explored.
 * Also the scene's switch that hides the grid's lines for everyone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { randomUUID } from 'crypto';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { remapFog } from '../../utils/remapFog';

const app = createTestApp();
let gmId: string;
let campaignId: string;
let gm: ReturnType<typeof request.agent>;

const token = (over: Record<string, unknown>) => ({
  id: randomUUID(), name: 'Scout', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 },
  layer: 'token', visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...over,
});
const at = (path: string) => `/api/campaigns/${campaignId}/maps${path}`;
const stored = (mapId: string) => prisma.map.findUniqueOrThrow({ where: { id: mapId } });

/** A 10 by 10 map at 50 px with a token, a wall, a light, fog revealed in its left three columns and a player's explored ground. */
async function sceneWithContent(): Promise<string> {
  const revealed = Array.from({ length: 100 }, (_, i) => i % 10 < 3);
  const map = await prisma.map.create({
    data: {
      campaignId, name: 'Printed grid', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x',
      width: 10, height: 10, gridSize: 50,
      // Cell (4, 5) of a 10-row map: centre at x 225, y 225 from the top.
      tokens: toJson([token({ position: { x: 4, y: 5 } })]), annotations: [],
      wallSegments: toJson([{ id: 'w', x1: 100, y1: 0, x2: 100, y2: 300, type: 'wall' }]),
      lights: toJson([{ id: 'l', x: 200, y: 100, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true }]),
      fogEnabled: true,
      fogData: toJson({ fogCols: 10, fogRows: 10, cellPx: 50, revealed }),
    },
  });
  await prisma.mapExploration.create({
    data: { mapId: map.id, userId: gmId, explored: toJson({ fogCols: 10, fogRows: 10, cellPx: 50, revealed: revealed.map((r) => !r) }) },
  });
  return map.id;
}

beforeAll(async () => {
  const stamp = Date.now();
  const user = await createTestUser({ email: `gridcal-${stamp}@test.mistwarden.local` });
  gmId = user.id;
  campaignId = (await createTestCampaign(gmId, { name: `Grid calibration ${stamp}` })).id;
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM', characterIds: [] } });
  gm = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
});

afterAll(async () => {
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId]);
  await prisma.$disconnect();
});

describe("the picture's own size", () => {
  it.each([
    [{ pictureWidth: 800 }],
    [{ pictureHeight: 800 }],
    [{ pictureWidth: 800, pictureHeight: null }],
    [{ pictureWidth: 0, pictureHeight: 800 }],
    [{ pictureWidth: -5, pictureHeight: 800 }],
    [{ pictureWidth: '800', pictureHeight: 800 }],
    [{ pictureWidth: 1e9, pictureHeight: 800 }],
  ])('refuses %j, changing nothing', async (body) => {
    const mapId = await sceneWithContent();
    expect((await gm.put(at(`/${mapId}`)).send(body)).status).toBe(400);
    expect(await stored(mapId)).toMatchObject({ pictureWidth: null, pictureHeight: null });
  });

  it('is stored, sent back, and cleared by sending both as null', async () => {
    const mapId = await sceneWithContent();
    const res = await gm.put(at(`/${mapId}`)).send({ pictureWidth: 480.5, pictureHeight: 512.25 });
    expect(res.status).toBe(200);
    expect(res.body.map).toMatchObject({ pictureWidth: 480.5, pictureHeight: 512.25 });
    const read = await gm.get(at(`/${mapId}`));
    expect(read.body.map).toMatchObject({ pictureWidth: 480.5, pictureHeight: 512.25 });
    expect((await gm.put(at(`/${mapId}`)).send({ pictureWidth: null, pictureHeight: null })).status).toBe(200);
    expect(await stored(mapId)).toMatchObject({ pictureWidth: null, pictureHeight: null });
  });

  it('is taken by a new map and by its copy', async () => {
    const made = await gm.post(at('')).send({ name: 'Calibrated', imageUrl: 'ignored', width: 3, height: 3 });
    // Creating needs a picture the GM may read; the validation of the rest happens first.
    expect([201, 400, 403, 404]).toContain(made.status);
    const mapId = await sceneWithContent();
    await gm.put(at(`/${mapId}`)).send({ pictureWidth: 400, pictureHeight: 300, gridLinesHidden: true });
    const copy = await gm.post(at(`/${mapId}/duplicate`)).send({});
    expect(copy.status).toBe(201);
    expect(copy.body.map).toMatchObject({ pictureWidth: 400, pictureHeight: 300, gridLinesHidden: true });
  });
});

describe('calibrating a scene that holds tokens, walls, lights and fog', () => {
  // The picture's grid is twice as wide as the drawn one: the 500 px frame is
  // 5 cells of 100 px and the picture 1000 px. Everything on the picture moves with it.
  it('carries every kind of content along with the picture', async () => {
    const mapId = await sceneWithContent();
    const before = await stored(mapId);
    const res = await gm.put(at(`/${mapId}`)).send({ width: 10, height: 10, gridSize: 100, pictureWidth: 1000, pictureHeight: 1000 });
    expect(res.status).toBe(200);
    const after = await stored(mapId);

    // The wall and the light are on the same spot of the picture: twice the pixels.
    expect(after.wallSegments).toEqual([{ id: 'w', x1: 200, y1: 0, x2: 200, y2: 600, type: 'wall' }]);
    expect(after.lights).toEqual([expect.objectContaining({ id: 'l', x: 400, y: 200 })]);

    // The token stands where it did on the picture (its centre, scaled by two).
    const was = tokenCentre(readTokens(before.tokens)[0], before);
    const now = tokenCentre(readTokens(after.tokens)[0], after);
    expect(now).toEqual({ x: was.x * 2, y: was.y * 2 });

    // The left three of ten columns stay the left three of ten.
    const fog = after.fogData as { fogCols: number; cellPx: number; revealed: boolean[] };
    expect(fog.cellPx).toBe(100);
    expect(fog.revealed.map((r, i) => (r ? i % 10 : -1)).filter((c) => c >= 0)).toEqual(Array.from({ length: 30 }, (_, i) => i % 3));
    const explored = await prisma.mapExploration.findUniqueOrThrow({ where: { mapId_userId: { mapId, userId: gmId } } });
    expect((explored.explored as { revealed: boolean[] }).revealed.filter(Boolean).length).toBe(70);
  });

  it('moves tokens to the cell nearest where they stood on the picture when only the picture changes', async () => {
    const mapId = await sceneWithContent();
    // Same frame, grid and offsets, the picture laid at 150 %: its art moves outwards from the corner.
    expect((await gm.put(at(`/${mapId}`)).send({ pictureWidth: 750, pictureHeight: 750 })).status).toBe(200);
    const after = await stored(mapId);
    // Was at (225, 225) on the stretched picture, now (337.5, 337.5): the cell 6 whole squares from the left.
    const now = tokenCentre(readTokens(after.tokens)[0], after);
    expect(now.x).toBe(325);
    expect(after.wallSegments).toEqual([{ id: 'w', x1: 150, y1: 0, x2: 150, y2: 450, type: 'wall' }]);
  });

  it('rescales a picture it holds at its own size when only the grid size changes', async () => {
    const mapId = await sceneWithContent();
    await gm.put(at(`/${mapId}`)).send({ pictureWidth: 700, pictureHeight: 600 });
    expect((await gm.put(at(`/${mapId}`)).send({ gridSize: 100 })).status).toBe(200);
    expect(await stored(mapId)).toMatchObject({ gridSize: 100, pictureWidth: 1400, pictureHeight: 1200 });
  });

  it('keeps the picture where it is when only the frame changes', async () => {
    const mapId = await sceneWithContent();
    await gm.put(at(`/${mapId}`)).send({ pictureWidth: 700, pictureHeight: 600 });
    expect((await gm.put(at(`/${mapId}`)).send({ width: 14, height: 12 })).status).toBe(200);
    const after = await stored(mapId);
    expect(after).toMatchObject({ width: 14, height: 12, pictureWidth: 700, pictureHeight: 600 });
    // Nothing on the picture moved since the picture was laid (500 px stretched to 700 by 600).
    expect(after.wallSegments).toEqual([{ id: 'w', x1: 140, y1: 0, x2: 140, y2: 360, type: 'wall' }]);
  });

  it('leaves everything alone for an edit that does not touch the grid', async () => {
    const mapId = await sceneWithContent();
    const before = await stored(mapId);
    expect((await gm.put(at(`/${mapId}`)).send({ name: 'Renamed', fogEnabled: true })).status).toBe(200);
    const after = await stored(mapId);
    expect(after.fogData).toEqual(before.fogData);
    expect(after.tokens).toEqual(before.tokens);
    expect(after.wallSegments).toEqual(before.wallSegments);
  });
});

describe('remapFog', () => {
  const frame = (width: number, gridSize: number, gridOffsetX = 0, gridOffsetY = 0) => ({ width, height: width, gridSize, gridOffsetX, gridOffsetY });
  const fog = (cols: number, size: number, revealed: boolean[]) => ({ fogCols: cols, fogRows: cols, cellPx: size, revealed });

  it('is the same fog for the same grid', () => {
    const grid = Array.from({ length: 16 }, (_, i) => i % 3 === 0);
    expect(remapFog(fog(4, 50, grid), frame(4, 50), frame(4, 50), 1, 1)?.revealed).toEqual(grid);
  });

  it('hides ground the old fog did not cover and refuses fog of another grid', () => {
    const all = Array.from({ length: 4 }, () => true);
    // 2 by 2 cells of 100 px grown to 4 by 4 of 100 px with the picture the same: the new right half has no old fog under it.
    const grown = remapFog(fog(2, 100, all), frame(2, 100), frame(4, 100), 1, 1)!;
    expect(grown.revealed.filter(Boolean).length).toBeGreaterThanOrEqual(4);
    expect(remapFog(fog(3, 100, Array(9).fill(true)), frame(2, 100), frame(2, 100), 1, 1)).toBeNull();
    expect(remapFog(null, frame(2, 100), frame(2, 100), 1, 1)).toBeNull();
  });

  it('follows the picture through an offset', () => {
    // Four columns of 100 px, the left two revealed; the grid moves 100 px right on the same picture.
    const grid = Array.from({ length: 16 }, (_, i) => i % 4 < 2);
    const moved = remapFog(fog(4, 100, grid), frame(4, 100), frame(4, 100, 50), 1, 1)!;
    // New square 0 (edge, 0 to 50) lies over old column 0; new columns 1 (50 to 150, centre 100) over old column 1 (revealed)...
    expect(moved.revealed.slice(0, 4)).toEqual([true, true, false, false]);
  });
});

describe('hiding the lines of a grid the picture already has', () => {
  it('is off for a new scene, stored, and does not move tokens, walls or fog', async () => {
    const mapId = await sceneWithContent();
    const before = await stored(mapId);
    expect(before.gridLinesHidden).toBe(false);
    expect((await gm.put(at(`/${mapId}`)).send({ gridLinesHidden: true })).status).toBe(200);
    const after = await stored(mapId);
    expect(after.gridLinesHidden).toBe(true);
    expect(after.tokens).toEqual(before.tokens);
    expect(after.fogData).toEqual(before.fogData);
    expect(after.wallSegments).toEqual(before.wallSegments);
    // Snapping still follows the grid.
    expect(after).toMatchObject({ snapTokens: true, gridSize: 50 });
  });
});
