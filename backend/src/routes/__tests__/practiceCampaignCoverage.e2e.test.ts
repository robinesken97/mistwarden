/**
 * The practice campaign holds one of every kind of thing the app knows, so
 * each can be tried there on its own. The lists below are the app's own:
 * a new spell area element, token type, drawing kind, wall type, grid type
 * or game system fails this test until services/practiceCampaign.ts seeds a
 * sample of it, or NOT_SEEDED says why it cannot. And a reset, done twice
 * with a player in the campaign, gives that player what depends on one and
 * makes nothing twice.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-practice-coverage-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import request from 'supertest';
import { GameSystem } from '@prisma/client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { AREA_ELEMENTS, AREA_SHAPES } from '../../validators/areaLimits';
import { DRAWING_AUDIENCES, DRAWING_KINDS, DRAWING_LAYERS } from '../../validators/drawingLimits';
import { TOKEN_DISPLAY_MODES, TOKEN_DISPOSITIONS, TOKEN_TYPES } from '../../validators/tokens';
import { WallSegmentSchema } from '../../validators/walls';
import { GRID_TYPES } from '../../utils/tokenCentre';
import { ATMOSPHERE_EFFECTS } from '../../services/atmosphereAudio';
import { PRACTICE_CHARACTER_NAME, PRACTICE_MOUNT_NAME, PRACTICE_SESSION_NUMBER } from '../../services/practiceCampaign';
import type { Token } from '../../websocket/shared';

jest.setTimeout(60000);

const app = createTestApp();
const userIds: string[] = [];

/** What the practice campaign leaves out on purpose, and why. Anything else the app knows must be in it. */
const NOT_SEEDED: Record<string, string> = {
  'token display mode top-down': 'needs a token picture; the practice campaign bundles map pictures only',
  'token display mode full-art': 'needs a token picture; the practice campaign bundles map pictures only',
  'drawing layer GROUND': 'drawing:add stores MARKUP drawings only (validators/drawings.ts)',
  'game system FANTASY_D20': 'a character must share its campaign\'s game system (utils/gameSystemCompatibility.ts), and the practice campaign is 5E',
  'game system HORROR_D100': 'a character must share its campaign\'s game system (utils/gameSystemCompatibility.ts), and the practice campaign is 5E',
};

/** Every token layer (websocket/shared.ts Token['layer']); `satisfies` fails to compile when one is added. */
const TOKEN_LAYERS = Object.keys({ token: true, spirit: true } satisfies Record<Token['layer'], true>);

async function signIn(displayName: string) {
  const user = await createTestUser({ displayName });
  userIds.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: { in: userIds } } });
  await prisma.asset.deleteMany({ where: { uploadedById: { in: userIds } } });
  await cleanupUsers(userIds);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

const contentOf = (campaignId: string) =>
  prisma.campaign.findUniqueOrThrow({
    where: { id: campaignId },
    include: {
      maps: { include: { areas: true, drawings: true } },
      characters: true, galleryPictures: true, sessions: true, tokenTemplates: true, personalNotes: true, assets: true, memberships: true,
    },
  });

type Content = Awaited<ReturnType<typeof contentOf>>;
const tokensOf = (c: Content) => c.maps.flatMap((m) => m.tokens as unknown as Token[]);

/** "<what> <value>" for each value of `all` the campaign lacks and NOT_SEEDED does not excuse. */
function lacking(what: string, all: readonly unknown[], seeded: Iterable<unknown>): string[] {
  const have = new Set(seeded);
  return all.filter((v) => !have.has(v)).map((v) => `${what} ${String(v)}`).filter((name) => !(name in NOT_SEEDED));
}

describe('the practice campaign', () => {
  it('holds one of every kind of thing the app knows', async () => {
    const gm = await signIn('Practice Coverage');
    const c = await contentOf((await gm.agent.post('/api/campaigns/practice')).body.campaign.id);
    const tokens = tokensOf(c);
    const areas = c.maps.flatMap((m) => m.areas);
    const drawings = c.maps.flatMap((m) => m.drawings);
    const walls = c.maps.flatMap((m) => m.wallSegments as Array<{ type: string }>);
    const vibe = c.vibeSettings as { atmosphereEffect?: string };

    const missing = [
      ...lacking('area element', AREA_ELEMENTS, areas.map((a) => a.element)),
      ...lacking('area shape', AREA_SHAPES, areas.map((a) => a.shape)),
      ...lacking('area audience', DRAWING_AUDIENCES, areas.map((a) => a.audience)),
      ...lacking('token type', TOKEN_TYPES, tokens.map((t) => t.type)),
      ...lacking('token disposition', [...TOKEN_DISPOSITIONS, null], tokens.map((t) => t.disposition ?? null)),
      ...lacking('token display mode', TOKEN_DISPLAY_MODES, tokens.map((t) => t.displayMode)),
      ...lacking('token layer', TOKEN_LAYERS, tokens.map((t) => t.layer)),
      ...lacking('drawing kind', DRAWING_KINDS, drawings.map((d) => d.kind)),
      ...lacking('drawing audience', DRAWING_AUDIENCES, drawings.map((d) => d.audience)),
      ...lacking('drawing layer', DRAWING_LAYERS, drawings.map((d) => d.layer)),
      ...lacking('wall type', WallSegmentSchema.shape.type.options, walls.map((w) => w.type)),
      ...lacking('grid type', GRID_TYPES, c.maps.map((m) => m.gridType)),
      ...lacking('game system', Object.values(GameSystem), c.characters.map((ch) => ch.gameSystem)),
      // The states a token can be in, each on a token of its own.
      ...lacking('token state', ['shown', 'hidden', 'obscured', 'name hidden', 'riding', 'conditions', 'temporary hit points', 'carried light', 'darkvision', 'linked to a character'], tokens.flatMap((t) => [
        t.visible ? 'shown' : 'hidden',
        ...(t.obscured ? ['obscured'] : []),
        ...(t.nameHidden ? ['name hidden'] : []),
        ...(t.mountedOn ? ['riding'] : []),
        ...(t.conditions.length > 0 ? ['conditions'] : []),
        ...((t.hp?.temp ?? 0) > 0 ? ['temporary hit points'] : []),
        ...(t.light ? ['carried light'] : []),
        ...((t.sightRadius ?? 0) > 0 ? ['darkvision'] : []),
        ...(t.characterId ? ['linked to a character'] : []),
      ])),
      ...lacking('scene', ['current', 'not current', 'template'], c.maps.map((m) => (m.isTemplate ? 'template' : m.id === c.currentMapId ? 'current' : 'not current'))),
    ];
    expect(missing).toEqual([]);

    // One weather effect is on at a time: the one set must be one of them.
    expect(ATMOSPHERE_EFFECTS).toContain(vibe.atmosphereEffect);
    expect(c.currentVibe).not.toBeNull();
    expect(c.spiritLayerStyle).not.toBe('wispy');
    expect(c.maps.some((m) => m.fogEnabled && m.fogData !== null && (m.lights as unknown[]).length > 0)).toBe(true);
    expect(c.sessions).toEqual([expect.objectContaining({ sessionNumber: PRACTICE_SESSION_NUMBER, endedAt: expect.any(Date), notes: expect.any(String) })]);
    expect(new Set(c.galleryPictures.map((g) => g.folder)).size).toBeGreaterThanOrEqual(2);
    expect(c.assets.filter((a) => a.type === 'DOCUMENT')).toHaveLength(1);
    expect(lacking('token template type', ['npc', 'object'], c.tokenTemplates.map((t) => t.type))).toEqual([]);
    expect(c.personalNotes).toHaveLength(1);
  });

  it('gives a player what depends on one at a reset, and makes nothing twice in two resets', async () => {
    const gm = await signIn('Practice Twice Reset GM');
    const player = await signIn('Practice Twice Reset Player');
    const campaignId = (await gm.agent.post('/api/campaigns/practice')).body.campaign.id as string;
    const made = await contentOf(campaignId);
    // Without a player, Practice Hero's token is linked to the character and nobody controls it.
    expect(tokensOf(made).find((t) => t.name === PRACTICE_CHARACTER_NAME)).toMatchObject({ controlledBy: null, characterId: made.characters[0].id });

    await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
    // A session the GM has open stays through a reset.
    await prisma.session.create({ data: { campaignId, sessionNumber: 1 } });
    for (let i = 0; i < 2; i++) expect((await gm.agent.post(`/api/campaigns/${campaignId}/practice/reset`)).status).toBe(200);

    const after = await contentOf(campaignId);
    const counts = (c: Content) => ({
      maps: c.maps.length,
      tokens: tokensOf(c).length,
      areas: c.maps.flatMap((m) => m.areas).length,
      drawings: c.maps.flatMap((m) => m.drawings).length,
      gallery: c.galleryPictures.length,
      templates: c.tokenTemplates.length,
      notes: c.personalNotes.length,
      characters: c.characters.length,
      assets: c.assets.length,
    });
    expect(counts(after)).toEqual(counts(made));
    expect(after.sessions.map((s) => [s.sessionNumber, s.endedAt === null]).sort()).toEqual([[0, false], [1, true]]);
    const hero = after.characters.find((ch) => ch.name === PRACTICE_CHARACTER_NAME)!;
    expect(hero.id).toBe(made.characters[0].id);
    expect(after.memberships.find((m) => m.userId === gm.id)!.characterIds).toEqual([hero.id]);

    // The player controls Practice Hero's token, still riding the Horse, and the Horse (a player rides only a token they control), and is shown the sketch.
    const tokens = tokensOf(after);
    const horse = tokens.find((t) => t.name === PRACTICE_MOUNT_NAME)!;
    expect(horse.controlledBy).toBe(player.id);
    expect(tokens.find((t) => t.name === PRACTICE_CHARACTER_NAME)).toMatchObject({
      controlledBy: player.id, characterId: hero.id, mountedOn: horse.id, position: horse.position,
    });
    expect(after.galleryPictures.find((g) => g.folder === 'Maps')!.shownTo).toEqual([player.id]);
    expect(after.galleryPictures.find((g) => g.folder === 'Handouts')!.shownTo).toEqual([]);
  });
});
