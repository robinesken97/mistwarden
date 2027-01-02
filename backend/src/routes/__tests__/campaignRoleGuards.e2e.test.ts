/**
 * Every campaign route turns away the people its guard says it must.
 *
 * Which routes are the GM's alone, and which any member's, is written down
 * below and compared with the guard each route runs, read from the routers.
 * A route whose guard is loosened, or a new route, fails that comparison
 * until the list is changed on purpose. Then, for each route the GM alone may
 * use: a player, a spectator, a member of another campaign (403 each) and a
 * caller who is not signed in (401). For each route any member may use: the
 * member of another campaign and the caller who is not signed in. The guard
 * answers before the route does anything, so the ids after the campaign's
 * need not exist.
 *
 * The routes that ask only for a sign-in and check rights inside are at the
 * end (DECIDES_INSIDE): each is sent a request that would do something, by
 * every kind of caller, and what it answers and what it leaves untouched are
 * both checked.
 *
 * Every other route is named too: open to anyone (PUBLIC), to everyone signed
 * in (SIGNED_IN, SIGNED_IN_NO_ID), or a platform admin's. So a new route fails
 * here, wherever it is mounted, until somebody has decided who may use it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-role-guards-'));
const UPLOAD_DIR = path.join(SCRATCH, 'uploads');
process.env.UPLOAD_DIR = UPLOAD_DIR;

import { randomUUID } from 'crypto';
import { GameSystem } from '@prisma/client';
import request from 'supertest';
import { Server } from 'socket.io';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { mountedRoutes, routeKey, runs, type MountedRoute } from '../../__tests__/helpers/routeInventory';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { requireGM, requireCampaignMember, requireGMOrPlayer } from '../../middleware/rbac';
import { requireAuth, requireAdmin } from '../../middleware/auth';
import { getBlankTemplate } from '../../utils/character-templates';
import { toJson } from '../../utils/prisma-json';
import { setSocketInstance } from '../../websocket/utils';

/** Routes only the campaign's GM may use. */
const GM_ONLY = [
  'GET /api/campaigns/:campaignId/characters/overview',
  'PUT /api/campaigns/:campaignId/characters/:characterId/level-up-approval',
  'PUT /api/campaigns/:campaignId/characters/:characterId/stand-in',
  'DELETE /api/campaigns/:campaignId/characters/:characterId/stand-in',
  'PUT /api/campaigns/:campaignId',
  'PUT /api/campaigns/:campaignId/vibe',
  'GET /api/campaigns/:campaignId/invitable-users',
  'POST /api/campaigns/:campaignId/invite',
  'GET /api/campaigns/:campaignId/invite-link',
  'POST /api/campaigns/:campaignId/invite-link',
  'DELETE /api/campaigns/:campaignId/invite-link',
  'GET /api/campaigns/:campaignId/invitations',
  'DELETE /api/campaigns/:campaignId/invitations/:invitationId',
  'DELETE /api/campaigns/:campaignId/members/:userId',
  'PUT /api/campaigns/:campaignId/members/:userId/role',
  'DELETE /api/campaigns/:campaignId/messages/join-leave',
  'POST /api/campaigns/:campaignId/practice/reset',
  'POST /api/campaigns/:campaignId/practice/fight',
  'PUT /api/campaigns/:campaignId/sessions/:sessionId/notes',
  'GET /api/campaigns/:campaignId/notes/download/campaign',
  'POST /api/campaigns/:campaignId/sessions',
  'PUT /api/campaigns/:campaignId/sessions/:sessionId/pause',
  'PUT /api/campaigns/:campaignId/sessions/:sessionId/end',
  'POST /api/campaigns/:campaignId/sessions/:sessionId/reopen',
  'PUT /api/campaigns/:campaignId/resume',
  'GET /api/campaigns/:campaignId/export',
  'POST /api/campaigns/:campaignId/documents',
  'DELETE /api/campaigns/:campaignId/documents/:assetId',
  'POST /api/campaigns/:campaignId/gallery',
  'PATCH /api/campaigns/:campaignId/documents/:assetId',
  'PUT /api/campaigns/:campaignId/gallery/folders',
  'PATCH /api/campaigns/:campaignId/gallery/folders/rename',
  'PATCH /api/campaigns/:campaignId/gallery/:pictureId',
  'DELETE /api/campaigns/:campaignId/gallery/:pictureId',
  'POST /api/campaigns/:campaignId/ai/write',
  'GET /api/campaigns/:campaignId/creatures',
  'GET /api/campaigns/:campaignId/creatures/:creatureId',
  'POST /api/campaigns/:campaignId/creatures',
  'PUT /api/campaigns/:campaignId/creatures/:creatureId',
  'DELETE /api/campaigns/:campaignId/creatures/:creatureId',
  'POST /api/campaigns/:campaignId/creatures/:creatureId/duplicate',
  'GET /api/campaigns/:campaignId/creatures/favorites/list',
  'POST /api/campaigns/:campaignId/creatures/:creatureId/favorite',
  'POST /api/campaigns/:campaignId/spells',
  'PUT /api/campaigns/:campaignId/sources/:tag',
  'PUT /api/campaigns/:campaignId/sources/entries/shown',
  'PUT /api/campaigns/:campaignId/spells/:spellId',
  'DELETE /api/campaigns/:campaignId/spells/:spellId',
  'POST /api/campaigns/:campaignId/items',
  'POST /api/campaigns/:campaignId/items/:itemId/override',
  'PUT /api/campaigns/:campaignId/items/:itemId',
  'DELETE /api/campaigns/:campaignId/items/:itemId',
  'POST /api/campaigns/:campaignId/characters/:characterId/inventory',
  'GET /api/campaigns/:campaignId/characters/:characterId/item-secrets',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-secrets/:secretId/identify',
  'DELETE /api/campaigns/:campaignId/characters/:characterId/item-secrets/:secretId',
  'PUT /api/campaigns/:campaignId/characters/:characterId/item-curses',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-curses/remove',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-curses/reveal',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-curses/lift',
  'PUT /api/campaigns/:campaignId/characters/:characterId/item-lore',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-lore/show',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-lore/contest',
  'POST /api/campaigns/:campaignId/characters/:characterId/item-lore/control',
  'POST /api/campaigns/:campaignId/xp/preview',
  'POST /api/campaigns/:campaignId/xp/award',
  'PUT /api/campaigns/:campaignId/scores/:userId',
  'GET /api/campaigns/:campaignId/library-tables',
  'GET /api/campaigns/:campaignId/library-tables/:source/:key',
  'POST /api/campaigns/:campaignId/library-tables/:source/:key/roll',
  'POST /api/campaigns/:campaignId/library-tables/:source/:key/copy',
  'POST /api/campaigns/:campaignId/loot/give',
  'POST /api/campaigns/:campaignId/loot/hoard',
  'POST /api/campaigns/:campaignId/downtime/preview',
  'POST /api/campaigns/:campaignId/downtime/apply',
  'POST /api/campaigns/:campaignId/maps/:mapId/travel',
  'POST /api/campaigns/:campaignId/maps/:mapId/travel/undo',
  'POST /api/campaigns/:campaignId/maps/:mapId/travel/scene',
  'POST /api/campaigns/:campaignId/maps/:mapId/travel/night',
  'POST /api/campaigns/:campaignId/travel/preview',
  'POST /api/campaigns/:campaignId/travel/apply',
  'POST /api/campaigns/:campaignId/travel/confirm',
  'POST /api/campaigns/:campaignId/encounter/rate',
  'GET /api/campaigns/:campaignId/token-templates',
  'GET /api/campaigns/:campaignId/token-templates/:id',
  'POST /api/campaigns/:campaignId/token-templates',
  'PUT /api/campaigns/:campaignId/token-templates/:id',
  'DELETE /api/campaigns/:campaignId/token-templates/:id',
  'POST /api/campaigns/:campaignId/token-templates/from-token',
  'POST /api/campaigns/:campaignId/token-templates/:id/copy-to/:targetCampaignId',
  'POST /api/campaigns/:campaignId/maps',
  'POST /api/campaigns/:campaignId/maps/import-uvtt',
  'GET /api/campaigns/:campaignId/maps/:id/export-uvtt',
  'GET /api/campaigns/:campaignId/maps/:id/player-view',
  'PUT /api/campaigns/:campaignId/maps/:id',
  'DELETE /api/campaigns/:campaignId/maps/:id',
  'POST /api/campaigns/:campaignId/maps/:id/duplicate',
  'POST /api/campaigns/:campaignId/maps/:id/save-as-template',
  'POST /api/campaigns/:campaignId/maps/:id/create-from-template',
  'PUT /api/campaigns/:campaignId/maps/:id/set-current',
  'POST /api/campaigns/:campaignId/maps/:id/tokens',
  'POST /api/campaigns/:campaignId/maps/:id/summons',
  'POST /api/campaigns/:campaignId/maps/:id/tokens/move',
  'DELETE /api/campaigns/:campaignId/maps/:id/tokens/:tokenId',
  'PUT /api/campaigns/:campaignId/maps/:id/walls',
  'POST /api/campaigns/:campaignId/maps/:id/walls',
  'PUT /api/campaigns/:campaignId/maps/folders',
  'POST /api/campaigns/:campaignId/maps/:id/walls/batch',
  'DELETE /api/campaigns/:campaignId/maps/:id/walls/:sid',
  'PATCH /api/campaigns/:campaignId/maps/:id/walls/:sid',
  'PUT /api/campaigns/:campaignId/maps/:id/lights',
  'POST /api/campaigns/:campaignId/maps/:id/lights',
  'PATCH /api/campaigns/:campaignId/maps/:id/lights/:lightId',
  'DELETE /api/campaigns/:campaignId/maps/:id/lights/:lightId',
  'GET /api/campaigns/:campaignId/maps/:id/fog',
  'POST /api/campaigns/:campaignId/maps/:id/fog/operation',
  'PUT /api/campaigns/:campaignId/vibe/current',
  'PUT /api/campaigns/:campaignId/atmosphere/effect',
  'PUT /api/campaigns/:campaignId/atmosphere/audio',
  'GET /api/campaigns/:campaignId/atmosphere/queue',
  'POST /api/campaigns/:campaignId/atmosphere/queue',
  'GET /api/campaigns/:campaignId/playlists',
  'POST /api/campaigns/:campaignId/playlists',
  'PATCH /api/campaigns/:campaignId/playlists/:playlistId',
  'DELETE /api/campaigns/:campaignId/playlists/:playlistId',
  'GET /api/campaigns/:campaignId/moods',
  'POST /api/campaigns/:campaignId/moods',
  'PATCH /api/campaigns/:campaignId/moods/:moodId',
  'DELETE /api/campaigns/:campaignId/moods/:moodId',
  'GET /api/campaigns/:campaignId/tables',
  'POST /api/campaigns/:campaignId/tables',
  'PATCH /api/campaigns/:campaignId/tables/:tableId',
  'DELETE /api/campaigns/:campaignId/tables/:tableId',
  'POST /api/campaigns/:campaignId/tables/:tableId/roll',
  'POST /api/campaigns/:campaignId/tables/apply',
  'GET /api/campaigns/:campaignId/event-prompts',
  'PUT /api/campaigns/:campaignId/event-prompts',
  'POST /api/campaigns/:campaignId/messages',
  'POST /api/campaigns/:campaignId/dice-rolls',
  'GET /api/campaigns/:campaignId/initiative',
  'POST /api/campaigns/:campaignId/initiative/start',
  'POST /api/campaigns/:campaignId/initiative/next',
  'POST /api/campaigns/:campaignId/initiative/end',
  'POST /api/campaigns/:campaignId/initiative/combatants',
  'DELETE /api/campaigns/:campaignId/initiative/combatants/:tokenId',
  'PUT /api/campaigns/:campaignId/initiative/combatants/:tokenId',
  'POST /api/campaigns/:campaignId/initiative/roll',
  'PUT /api/campaigns/:campaignId/initiative/order',
  'POST /api/campaigns/:campaignId/maps/:id/areas',
  'DELETE /api/campaigns/:campaignId/maps/:id/areas/:areaId',
  'DELETE /api/campaigns/:campaignId/maps/:id/areas',
  'POST /api/campaigns/:campaignId/maps/:id/exploration/reset',
  'POST /api/campaigns/:campaignId/maps/:id/weather/roll',
  'PUT /api/campaigns/:campaignId/maps/:id/lighting',
];

/** Routes a GM or a player may use, spectators not: players' AI writing help. */
const GM_OR_PLAYER = [
  'GET /api/campaigns/:campaignId/ai/player-help',
  'POST /api/campaigns/:campaignId/ai/backstory',
  'POST /api/campaigns/:campaignId/ai/session-summary',
];

/** Routes any member of the campaign may use, spectators included. */
const ANY_MEMBER = [
  'GET /api/campaigns/:campaignId/scores',
  // The drafts the AI wrote: all of them for the GM, a player's own for anyone else (campaignAiPlayers.e2e.test.ts).
  'GET /api/campaigns/:campaignId/ai/drafts',
  // A player too, while the GM lets players add to the music queue; refused in the handler otherwise (youtube.e2e.test.ts).
  'POST /api/campaigns/:campaignId/youtube/lookup',
  'GET /api/campaigns/:campaignId',
  'GET /api/campaigns/:campaignId/characters',
  'GET /api/campaigns/:campaignId/classes',
  'GET /api/campaigns/:campaignId/classes/:classId',
  'GET /api/campaigns/:campaignId/character-options',
  'GET /api/campaigns/:campaignId/messages',
  'GET /api/campaigns/:campaignId/dice-rolls',
  'GET /api/campaigns/:campaignId/log',
  'GET /api/campaigns/:campaignId/notes',
  'POST /api/campaigns/:campaignId/notes',
  'GET /api/campaigns/:campaignId/notes/:noteId',
  'GET /api/campaigns/:campaignId/notes/download',
  'PUT /api/campaigns/:campaignId/members/:userId/color',
  'PUT /api/campaigns/:campaignId/notes/:noteId',
  'PUT /api/campaigns/:campaignId/notes/folders',
  'DELETE /api/campaigns/:campaignId/notes/:noteId',
  'GET /api/campaigns/:campaignId/sessions',
  'POST /api/campaigns/:campaignId/leave',
  'GET /api/campaigns/:campaignId/macros',
  'POST /api/campaigns/:campaignId/macros',
  'GET /api/campaigns/:campaignId/macros/:macroId',
  'PUT /api/campaigns/:campaignId/macros/:macroId',
  'DELETE /api/campaigns/:campaignId/macros/:macroId',
  'GET /api/campaigns/:campaignId/documents',
  'GET /api/campaigns/:campaignId/gallery',
  'GET /api/campaigns/:campaignId/creatures/seed/status',
  'GET /api/campaigns/:campaignId/sources',
  'GET /api/campaigns/:campaignId/spells',
  'GET /api/campaigns/:campaignId/spells/:spellId',
  'GET /api/campaigns/:campaignId/items',
  'GET /api/campaigns/:campaignId/items/:itemId',
  'GET /api/campaigns/:campaignId/maps',
  'GET /api/campaigns/:campaignId/maps/:id',
  'PUT /api/campaigns/:campaignId/maps/:id/tokens/:tokenId',
  'GET /api/campaigns/:campaignId/maps/:id/walls',
  'GET /api/campaigns/:campaignId/maps/:id/lights',
  'GET /api/campaigns/:campaignId/maps/:id/drawings',
  'GET /api/campaigns/:campaignId/maps/:id/areas',
];

const app = createTestApp();
// What a route tells the open tables needs a server to go out on; nobody is connected to it.
setSocketInstance(new Server());
const routes = mountedRoutes(app);
const gmOnly = routes.filter((r) => runs(r, requireGM));
const gmOrPlayer = routes.filter((r) => runs(r, requireGMOrPlayer));
// The routes that turn spectators away also run the member guard, so they are in this list too.
const anyMember = routes.filter((r) => runs(r, requireCampaignMember));

const users: string[] = [];
const campaigns: string[] = [];
let campaignId: string;
let player: request.Agent;
let spectator: request.Agent;
let stranger: request.Agent;

async function member(role: 'GM' | 'PLAYER' | 'SPECTATOR', campaign: string): Promise<request.Agent> {
  const user = await createTestUser({ displayName: `Guard ${role}` });
  users.push(user.id);
  await prisma.campaignMembership.create({ data: { userId: user.id, campaignId: campaign, role, characterIds: [] } });
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

beforeAll(async () => {
  const owner = await createTestUser({ displayName: 'Guard owner' });
  users.push(owner.id);
  const campaign = await createTestCampaign(owner.id);
  campaigns.push(campaign.id);
  campaignId = campaign.id;
  await prisma.campaignMembership.create({ data: { userId: owner.id, campaignId, role: 'GM', characterIds: [] } });

  player = await member('PLAYER', campaignId);
  spectator = await member('SPECTATOR', campaignId);

  const elsewhereOwner = await createTestUser({ displayName: 'Other DM' });
  users.push(elsewhereOwner.id);
  const elsewhere = await createTestCampaign(elsewhereOwner.id);
  campaigns.push(elsewhere.id);
  stranger = await member('GM', elsewhere.id);
});

afterAll(async () => {
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

/** The route's path with this campaign's id and made-up ids for the rest. */
const concrete = (route: MountedRoute): string =>
  route.path.replace(/:(\w+)/g, (_m, name: string) => (name === 'campaignId' ? campaignId : randomUUID()));

function send(agent: request.Agent | null, route: MountedRoute): request.Test {
  const client = agent ?? request(app);
  const url = concrete(route);
  switch (route.method) {
    case 'GET':
      return client.get(url);
    case 'POST':
      return client.post(url).send({});
    case 'PUT':
      return client.put(url).send({});
    case 'PATCH':
      return client.patch(url).send({});
    case 'DELETE':
      return client.delete(url);
    default:
      throw new Error(`No case for ${route.method}`);
  }
}

it('has the guards written down here', () => {
  // A difference is a route whose guard changed, or a new one. Make sure the
  // change is meant, then move or add the route in the lists above.
  expect(gmOnly.map(routeKey).sort()).toEqual([...GM_ONLY].sort());
  expect(anyMember.map(routeKey).sort()).toEqual([...ANY_MEMBER, ...GM_OR_PLAYER].sort());
  expect(gmOrPlayer.map(routeKey).sort()).toEqual([...GM_OR_PLAYER].sort());
});

it('has every campaign route guarded, or listed as deciding in its own handler', () => {
  // These answer for themselves, and their refusals are tested where named.
  const ownChecks: Record<string, string> = {
    'DELETE /api/campaigns/:campaignId': 'this file, below',
    'PUT /api/campaigns/:campaignId/gm': 'this file, below, and gmTransfer.e2e.test.ts',
    // The same hand-over at the path older versions gave it.
    'PUT /api/campaigns/:campaignId/dm': 'legacy/__tests__/oldValuesAccepted.e2e.test.ts',
    // A removed member reading their own notes and macros: no membership by
    // design, and every query is scoped to the caller and to a campaign they
    // are not a member of.
    'GET /api/campaigns/left/:campaignId': 'leftCampaignNotes.e2e.test.ts',
    'GET /api/campaigns/left/:campaignId/notes': 'leftCampaignNotes.e2e.test.ts',
    'GET /api/campaigns/left/:campaignId/notes/:noteId': 'leftCampaignNotes.e2e.test.ts',
    // The SRD import is a platform admin's: it fills the library every
    // campaign shares, so the campaign in the address plays no part.
    'POST /api/campaigns/:campaignId/creatures/seed': 'srdSeedRoute.e2e.test.ts',
  };
  const unguarded = routes
    .filter((r) => r.path.includes(':campaignId') && !runs(r, requireGM) && !runs(r, requireCampaignMember))
    .map(routeKey)
    .filter((key) => !(key in ownChecks));
  expect(unguarded).toEqual([]);
});

describe('DELETE /api/campaigns/:campaignId, the owner\'s or an admin\'s alone,', () => {
  it('refuses a player, a spectator, a member of another campaign and a caller who is not signed in', async () => {
    for (const agent of [player, spectator, stranger]) {
      const res = await agent.delete(`/api/campaigns/${campaignId}`);
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('Only the campaign owner or admin can delete this campaign');
    }
    expect((await request(app).delete(`/api/campaigns/${campaignId}`)).status).toBe(401);
    expect(await prisma.campaign.findUnique({ where: { id: campaignId } })).not.toBeNull();
  });
});

describe.each(gmOnly.map((r) => [routeKey(r), r] as const))('%s, the DM\'s alone,', (_key, route) => {
  it('refuses a player and a spectator', async () => {
    for (const agent of [player, spectator]) {
      const res = await send(agent, route);
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('This action requires the DM role');
    }
  });

  it('refuses a member of another campaign and a caller who is not signed in', async () => {
    const outsider = await send(stranger, route);
    expect(outsider.status).toBe(403);
    expect(outsider.body.message).toBe('You are not a member of this campaign');
    expect((await send(null, route)).status).toBe(401);
  });
});

describe.each(anyMember.map((r) => [routeKey(r), r] as const))('%s, for members,', (_key, route) => {
  it('refuses a member of another campaign and a caller who is not signed in', async () => {
    const outsider = await send(stranger, route);
    expect(outsider.status).toBe(403);
    expect(outsider.body.message).toBe('You are not a member of this campaign');
    expect((await send(null, route)).status).toBe(401);
  });
});

describe.each(gmOrPlayer.map((r) => [routeKey(r), r] as const))('%s, for the DM and players,', (_key, route) => {
  it('refuses a spectator', async () => {
    const res = await send(spectator, route);
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('This action is not available to spectators');
  });
});

// ============================================
// Routes that ask only for a sign-in, and decide inside who may
// ============================================

/** Who calls. The holder owns what the request is about; the founder owns the campaign and plays in it, so the DM is not its owner. */
const CALLERS = ['stranger', 'otherPlayer', 'spectator', 'dm', 'founder', 'holder'] as const;
type Caller = (typeof CALLERS)[number];

interface InsideRow {
  /** As routeInventory writes it. */
  route: string;
  /** What sets this row apart from another of the same route. */
  what?: string;
  body?: () => object;
  /** The ids in the path, by parameter. */
  ids: () => Record<string, string>;
  /** What each caller is answered. Anything from 400 up must leave everything as it was. */
  answers: Record<Caller, number>;
}

/** The callers' answers, the founder's being any other player's where not given. */
const answers = (stranger: number, otherPlayer: number, spectator: number, dm: number, holder: number, founder = otherPlayer): Record<Caller, number> =>
  ({ stranger, otherPlayer, spectator, dm, founder, holder });

const INVOCATIONS = 'class:warlock:eldritch invocations';
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

/** A sheet each row below finds something on: a foretold roll, a granted die, a feature's die, a class feature to map, an open choice. */
const heldSheet = () => ({
  ...(getBlankTemplate(GameSystem.FIFTH_EDITION).data as Record<string, unknown>),
  characterName: 'Mora',
  level: 4,
  inspiration: 1,
  classes: [{ name: 'Warlock', level: 3 }, { name: 'Rogue', level: 1 }],
  foretoldRolls: [17],
  grantedDice: [{ die: 6, from: 'Sera', featureName: 'Bardic Inspiration' }],
  featuresAndTraits: [
    { name: 'Edge', description: '', uses: { max: 1, used: 0, recharge: 'short' }, die: { do: 'add', on: ['check'], die: 10, whose: 'own' } },
    { name: 'Eldritch Invocations', description: '' },
    { name: 'Sneak Attack (1d6)', description: '', origin: { kind: 'class', owner: 'Rogue', level: 1 } },
  ],
});

const seat = {} as Record<Caller, { id: string; agent: request.Agent }>;
/** What the rows are about, made afresh before each request. */
const held = { campaignId: '', characterId: '', allyId: '', pictureId: '', personalPictureId: '', documentId: '', playlistId: '', templateId: '', invitationId: '', elsewhereId: '' };

const aCharacter = () => ({ id: held.characterId });
const aPicture = () => ({ id: held.pictureId });
const aPersonalPicture = () => ({ id: held.personalPictureId });
const theCampaign = () => ({ campaignId: held.campaignId });

/** Nobody is told of a character that is not theirs to read; the spend and choice routes say the same to all who may not use them. */
const SPENDS = answers(404, 404, 404, 200, 200);
const OWN_ALONE = answers(404, 404, 404, 404, 200);
const SELF_ALONE = answers(403, 403, 403, 403, 200);
const ANY_READER = answers(404, 200, 200, 200, 200);

const DECIDES_INSIDE: InsideRow[] = [
  { route: 'GET /api/characters/:id', ids: aCharacter, answers: ANY_READER },
  { route: 'GET /api/characters/:id/validate', ids: aCharacter, answers: answers(404, 403, 403, 403, 200) },
  { route: 'PUT /api/characters/:id', ids: aCharacter, body: () => ({ name: 'Renamed' }), answers: answers(404, 403, 403, 200, 200) },
  { route: 'PUT /api/characters/:id', what: 'the sheet', ids: aCharacter, body: () => ({ data: { ...heldSheet(), inspiration: true } }), answers: answers(404, 403, 403, 200, 200) },
  { route: 'PUT /api/characters/:id', what: 'the NPC mark', ids: aCharacter, body: () => ({ npc: true }), answers: answers(404, 403, 403, 200, 403) },
  { route: 'POST /api/characters/:id/foretold/spend', ids: aCharacter, body: () => ({ value: 17 }), answers: SPENDS },
  { route: 'POST /api/characters/:id/inspiration/give', ids: aCharacter, body: () => ({ to: held.allyId }), answers: SPENDS },
  { route: 'POST /api/characters/:id/granted-dice/spend', ids: aCharacter, body: () => ({ index: 0, die: 6, from: 'Sera', featureName: 'Bardic Inspiration', kind: 'check' }), answers: SPENDS },
  { route: 'POST /api/characters/:id/feature-dice/spend', ids: aCharacter, body: () => ({ use: 'die', featureIndex: 0, featureName: 'Edge', kind: 'check' }), answers: SPENDS },
  { route: 'POST /api/characters/:id/feature-sync', ids: aCharacter, body: () => ({}), answers: SPENDS },
  { route: 'POST /api/characters/:id/feature-sync', what: 'a dry run', ids: aCharacter, body: () => ({ dryRun: true }), answers: SPENDS },
  { route: 'GET /api/characters/:id/choices', ids: aCharacter, answers: SPENDS },
  { route: 'GET /api/characters/:id/library', ids: aCharacter, answers: answers(404, 200, 200, 200, 200) },
  { route: 'POST /api/characters/:id/choices', ids: aCharacter, body: () => ({ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }), answers: SPENDS },
  { route: 'DELETE /api/characters/:id', ids: aCharacter, answers: answers(404, 403, 403, 403, 200) },
  { route: 'POST /api/characters/:id/assign', what: 'out of the campaign', ids: aCharacter, body: () => ({ campaignId: null }), answers: answers(404, 403, 403, 200, 200) },
  { route: 'POST /api/characters/:id/assign', what: 'to another campaign', ids: aCharacter, body: () => ({ campaignId: held.elsewhereId }), answers: answers(404, 403, 403, 403, 404) },
  { route: 'POST /api/characters/:id/copy', ids: aCharacter, answers: answers(404, 403, 403, 403, 201) },

  { route: 'GET /api/assets/:id', ids: aPicture, answers: answers(404, 404, 404, 200, 200) },
  { route: 'GET /api/assets/:id', what: 'a personal picture', ids: aPersonalPicture, answers: OWN_ALONE },
  { route: 'GET /api/assets/:id/download', what: 'a personal picture', ids: aPersonalPicture, answers: OWN_ALONE },
  { route: 'GET /api/assets/tokens/:id', ids: aPicture, answers: ANY_READER },
  { route: 'GET /api/assets/tokens/:id', what: 'a personal picture', ids: aPersonalPicture, answers: OWN_ALONE },
  { route: 'GET /api/assets/tokens/:id/thumbnail', what: 'a personal picture', ids: aPersonalPicture, answers: OWN_ALONE },
  { route: 'GET /api/assets/documents/:id', ids: () => ({ id: held.documentId }), answers: ANY_READER },
  { route: 'DELETE /api/assets/:id', ids: aPicture, answers: answers(404, 403, 403, 200, 200) },
  { route: 'DELETE /api/assets/:id', what: 'a personal picture', ids: aPersonalPicture, answers: OWN_ALONE },
  { route: 'PATCH /api/assets/:id/scope', what: 'to Personal', ids: aPicture, body: () => ({ scope: 'USER' }), answers: answers(404, 403, 403, 403, 200) },
  { route: 'PATCH /api/assets/:id/scope', what: 'to Global', ids: aPicture, body: () => ({ scope: 'GLOBAL' }), answers: answers(404, 403, 403, 403, 403) },
  { route: 'PATCH /api/assets/:id/scope', what: 'a personal picture into the campaign', ids: aPersonalPicture, body: () => ({ scope: 'CAMPAIGN', campaignId: held.campaignId }), answers: OWN_ALONE },
  { route: 'PATCH /api/assets/:id/scope', what: 'into a campaign the caller is not in', ids: aPicture, body: () => ({ scope: 'CAMPAIGN', campaignId: held.elsewhereId }), answers: answers(404, 404, 404, 404, 404) },
  { route: 'PATCH /api/assets/:id/framing', ids: aPicture, body: () => ({ focusX: 0.25, focusY: 0.7, zoom: 2.5 }), answers: answers(404, 403, 403, 200, 200) },
  { route: 'PATCH /api/assets/:id/framing', what: 'a personal picture', ids: aPersonalPicture, body: () => ({ focusX: 0.25, focusY: 0.7, zoom: 2.5 }), answers: OWN_ALONE },
  { route: 'PUT /api/assets/documents/:id/content', ids: () => ({ id: held.documentId }), body: () => ({ content: 'Rewritten' }), answers: answers(404, 404, 404, 200, 200) },

  { route: 'PATCH /api/playlists/:playlistId', ids: () => ({ playlistId: held.playlistId }), body: () => ({ name: 'Renamed' }), answers: OWN_ALONE },
  { route: 'DELETE /api/playlists/:playlistId', ids: () => ({ playlistId: held.playlistId }), answers: answers(404, 404, 404, 404, 204) },

  { route: 'PUT /api/character-templates/:id', ids: () => ({ id: held.templateId }), body: () => ({ name: 'Renamed' }), answers: SELF_ALONE },
  { route: 'DELETE /api/character-templates/:id', ids: () => ({ id: held.templateId }), answers: SELF_ALONE },
  { route: 'POST /api/invitations/:id/accept', ids: () => ({ id: held.invitationId }), body: () => ({ characterIds: [] }), answers: OWN_ALONE },
  { route: 'POST /api/invitations/:id/decline', ids: () => ({ id: held.invitationId }), answers: OWN_ALONE },

  { route: 'GET /api/users/:id', ids: () => ({ id: seat.holder.id }), answers: SELF_ALONE },
  { route: 'PUT /api/users/:id', ids: () => ({ id: seat.holder.id }), body: () => ({ bio: 'Changed' }), answers: SELF_ALONE },
  { route: 'GET /api/users/:id/preferences', ids: () => ({ id: seat.holder.id }), answers: SELF_ALONE },
  { route: 'PUT /api/users/:id/preferences', ids: () => ({ id: seat.holder.id }), body: () => ({ themeId: 'slate-modern' }), answers: SELF_ALONE },

  // The owner's or an admin's: the DM's seat does not carry it.
  { route: 'DELETE /api/campaigns/:campaignId', ids: theCampaign, answers: answers(403, 403, 403, 403, 403, 200) },
  { route: 'PUT /api/campaigns/:campaignId/gm', ids: theCampaign, body: () => ({ userId: seat.otherPlayer.id }), answers: answers(404, 403, 403, 200, 403, 200) },
  { route: 'PUT /api/campaigns/:campaignId/dm', ids: theCampaign, body: () => ({ userId: seat.otherPlayer.id }), answers: answers(404, 403, 403, 200, 403, 200) },
];

/** Routes with an id that ask only for a sign-in and have no row above, and where their refusals are tested. */
const INSIDE_ELSEWHERE: Record<string, string> = {
  'GET /api/campaigns/left/:campaignId': 'leftCampaignNotes.e2e.test.ts',
  'GET /api/campaigns/left/:campaignId/notes': 'leftCampaignNotes.e2e.test.ts',
  'GET /api/campaigns/left/:campaignId/notes/:noteId': 'leftCampaignNotes.e2e.test.ts',
  'PUT /api/assets/:id/picture': 'drawnPictureReplace.e2e.test.ts',
  'GET /api/assets/import-zip/:jobId': 'assetZipImport.e2e.test.ts',
  'GET /api/assets/maps/:id': 'mapPicturesHidden.e2e.test.ts',
  'GET /api/assets/maps/:id/thumbnail': 'mapPicturesHidden.e2e.test.ts',
  'GET /api/assets/audio/:id': 'atmosphereAudioAccess.e2e.test.ts',
  'POST /api/campaigns/:campaignId/creatures/seed': 'srdSeedRoute.e2e.test.ts',
};

/** Open to everyone signed in: the instance's library and its templates, and avatars. */
const SIGNED_IN = [
  'GET /api/characters/templates/:gameSystem/:templateName',
  'GET /api/character-templates/:id',
  'GET /api/assets/avatars/:userId',
  'GET /api/spells/:spellId',
  'GET /api/classes/:classId',
  'GET /api/items/:itemId',
];

/** Answered without a sign-in: what the sign-in, setup and invitation pages need before there is one. */
const PUBLIC = [
  'GET /health',
  'GET /api/config',
  'GET /api/setup/status',
  'POST /api/setup/init',
  'GET /api/auth/appearance',
  'GET /api/auth/registration-status',
  'GET /api/auth/me',
  'POST /api/auth/register',
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'POST /api/auth/forgot-password',
  'POST /api/auth/reset-password',
  'POST /api/auth/mfa/verify-login',
  'POST /api/invitations/link',
];

/** Open to everyone signed in, and with no id: about the caller's own things, or the instance's library. */
const SIGNED_IN_NO_ID = [
  'GET /api/auth/ping',
  'POST /api/auth/change-password',
  'DELETE /api/auth/account',
  'POST /api/auth/mfa/setup',
  'POST /api/auth/mfa/verify',
  'POST /api/auth/mfa/disable',
  'POST /api/auth/mfa/backup-codes',
  'GET /api/campaigns',
  'POST /api/campaigns',
  'GET /api/campaigns/left',
  'POST /api/campaigns/practice',
  'POST /api/campaigns/import/preview',
  'POST /api/campaigns/import',
  'GET /api/playlists',
  'POST /api/playlists',
  'GET /api/characters',
  'POST /api/characters',
  'GET /api/character-templates',
  'POST /api/character-templates',
  'GET /api/invitations',
  'POST /api/invitations/link/join',
  'GET /api/assets',
  'POST /api/assets/upload',
  'POST /api/assets/import-zip',
  'GET /api/assets/framing',
  'POST /api/assets/documents',
  'GET /api/sheet-form',
  'GET /api/feature-mappings',
  'GET /api/feature-mappings/origins',
  'GET /api/character-options',
  'GET /api/spells',
  'GET /api/spells/seed/status',
  'GET /api/classes',
  'GET /api/classes/seed/status',
  'GET /api/items',
  'GET /api/items/seed/status',
];

// admin.ts asks for the admin once, ahead of all its routes, so those show no guard of their own.
const isAdminRoute = (r: MountedRoute) => r.path.startsWith('/api/admin/') || runs(r, requireAdmin);

describe('a route outside the campaigns', () => {
  it('is named above as open to anyone, or asks for a sign-in', () => {
    const open = routes.filter((r) => !isAdminRoute(r) && !runs(r, requireAuth)).map(routeKey);
    expect(open.sort()).toEqual([...PUBLIC].sort());
  });

  it('is named above when everyone signed in may use it', () => {
    const noId = routes.filter((r) => !r.path.includes(':') && !isAdminRoute(r) && runs(r, requireAuth)).map(routeKey);
    expect(noId.sort()).toEqual([...SIGNED_IN_NO_ID].sort());
  });

  it.each(routes.filter((r) => [...SIGNED_IN_NO_ID, ...SIGNED_IN].includes(routeKey(r)) || isAdminRoute(r)).map((r) => [routeKey(r), r] as const))(
    '%s refuses a caller who is not signed in', async (_key, route) => {
      expect((await send(null, route)).status).toBe(401);
    });

  it.each(routes.filter(isAdminRoute).map((r) => [routeKey(r), r] as const))('%s refuses everyone but an admin', async (_key, route) => {
    // A player, a spectator, and the DM and owner of a campaign: no seat at a table carries it.
    for (const agent of [player, spectator, stranger]) {
      const res = await send(agent, route);
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('You do not have permission to access this resource');
    }
  });
});

/** Everything a refused request could have changed, as stored. */
async function stored(): Promise<string> {
  const mine = { in: Object.values(seat).map((s) => s.id) };
  return JSON.stringify(await Promise.all([
    prisma.campaign.findMany({ where: { id: { in: [held.campaignId, held.elsewhereId] } }, orderBy: { id: 'asc' } }),
    prisma.campaignMembership.findMany({ where: { campaignId: { in: [held.campaignId, held.elsewhereId] } }, orderBy: [{ campaignId: 'asc' }, { userId: 'asc' }] }),
    prisma.character.findMany({ where: { userId: mine }, orderBy: { id: 'asc' } }),
    prisma.asset.findMany({ where: { uploadedById: mine }, orderBy: { id: 'asc' } }),
    prisma.atmospherePlaylist.findMany({ where: { ownerUserId: mine }, orderBy: { id: 'asc' } }),
    prisma.characterTemplate.findMany({ where: { createdById: mine }, orderBy: { id: 'asc' } }),
    prisma.campaignInvitation.findMany({ where: { id: held.invitationId } }),
    prisma.user.findUnique({ where: { id: seat.holder.id }, select: { bio: true, displayName: true, preferences: true } }),
    fs.readFileSync(path.join(UPLOAD_DIR, 'notes.md'), 'utf8'),
  ]));
}

describe('a route that decides inside who may', () => {
  const ownCampaigns = () => ({ ownerId: { in: Object.values(seat).map((s) => s.id) } });

  beforeAll(async () => {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    for (const name of CALLERS) {
      const user = await createTestUser({ displayName: `Inside ${name}` });
      users.push(user.id);
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
      seat[name] = { id: user.id, agent };
    }
  });

  beforeEach(async () => {
    const everyone = { in: Object.values(seat).map((s) => s.id) };
    await prisma.character.deleteMany({ where: { userId: everyone } });
    await prisma.asset.deleteMany({ where: { uploadedById: everyone } });
    await prisma.atmospherePlaylist.deleteMany({ where: { ownerUserId: everyone } });
    await prisma.characterTemplate.deleteMany({ where: { createdById: everyone } });
    await prisma.campaign.deleteMany({ where: ownCampaigns() });

    held.campaignId = (await createTestCampaign(seat.founder.id, { name: 'Inside', gameSystem: 'FIFTH_EDITION' })).id;
    // The stranger runs a table of their own: being a DM somewhere counts for nothing here.
    held.elsewhereId = (await createTestCampaign(seat.stranger.id, { name: 'Elsewhere', gameSystem: 'FIFTH_EDITION' })).id;
    held.characterId = (await prisma.character.create({
      data: { userId: seat.holder.id, campaignId: held.campaignId, name: 'Mora', gameSystem: 'FIFTH_EDITION', npc: false, data: toJson(heldSheet()) },
    })).id;
    await prisma.campaignMembership.createMany({
      data: [
        { userId: seat.stranger.id, campaignId: held.elsewhereId, role: 'GM' as const, characterIds: [] },
        { userId: seat.dm.id, campaignId: held.campaignId, role: 'GM' as const, characterIds: [] },
        { userId: seat.founder.id, campaignId: held.campaignId, role: 'PLAYER' as const, characterIds: [] },
        { userId: seat.otherPlayer.id, campaignId: held.campaignId, role: 'PLAYER' as const, characterIds: [] },
        { userId: seat.holder.id, campaignId: held.campaignId, role: 'PLAYER' as const, characterIds: [held.characterId] },
        { userId: seat.spectator.id, campaignId: held.campaignId, role: 'SPECTATOR' as const, characterIds: [] },
      ],
    });
    const file = (name: string, type: 'TOKEN' | 'DOCUMENT', campaign: string | null, bytes: Buffer, mimeType: string) => {
      const filePath = path.join(UPLOAD_DIR, name);
      fs.writeFileSync(filePath, bytes);
      return prisma.asset.create({
        data: {
          type, scope: campaign ? 'CAMPAIGN' : 'USER', campaignId: campaign, uploadedById: seat.holder.id,
          filename: name, originalName: name, mimeType, fileSize: bytes.length, filePath, name,
          // As an upload stores it. Left unread, a test file running beside this one may read it: the list of an asset's uses reads anyone's.
          ...(type === 'DOCUMENT' ? { picturesReadAt: new Date() } : {}),
        },
      });
    };
    held.allyId = (await prisma.character.create({
      data: { userId: seat.otherPlayer.id, campaignId: held.campaignId, name: 'Tam', gameSystem: 'FIFTH_EDITION', npc: false, data: {} },
    })).id;
    held.pictureId = (await file('fox.png', 'TOKEN', held.campaignId, PNG, 'image/png')).id;
    held.personalPictureId = (await file('owl.png', 'TOKEN', null, PNG, 'image/png')).id;
    held.documentId = (await file('notes.md', 'DOCUMENT', held.campaignId, Buffer.from('As written'), 'text/markdown')).id;
    held.playlistId = (await prisma.atmospherePlaylist.create({ data: { ownerUserId: seat.holder.id, name: 'Night road' } })).id;
    held.templateId = (await prisma.characterTemplate.create({
      data: { createdById: seat.holder.id, name: 'Template', gameSystem: 'FIFTH_EDITION', data: toJson(heldSheet()) },
    })).id;
    // An invitation to the stranger's campaign, which the holder alone may answer.
    held.invitationId = (await prisma.campaignInvitation.create({ data: { campaignId: held.elsewhereId, userId: seat.holder.id } })).id;
  });

  afterAll(async () => {
    const everyone = { in: Object.values(seat).map((s) => s.id) };
    await prisma.character.deleteMany({ where: { userId: everyone } });
    await prisma.asset.deleteMany({ where: { uploadedById: everyone } });
    await prisma.characterTemplate.deleteMany({ where: { createdById: everyone } });
    await prisma.campaign.deleteMany({ where: ownCampaigns() });
  });

  const ask = (agent: request.Agent | null, row: InsideRow): request.Test => {
    const [method, address] = row.route.split(' ');
    const ids = row.ids();
    const url = address.replace(/:(\w+)/g, (_m, name: string) => ids[name]);
    const verb = method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
    const call = (agent ?? request(app))[verb](url);
    return row.body ? call.send(row.body()) : call;
  };

  it('has a row here, or names the file that tests it', () => {
    // A new route with an id and no guard belongs in DECIDES_INSIDE.
    const inside = routes.filter((r) => r.path.includes(':') && runs(r, requireAuth) && !runs(r, requireAdmin) && !runs(r, requireGM) && !runs(r, requireCampaignMember)).map(routeKey);
    const tested = new Set([...DECIDES_INSIDE.map((r) => r.route), ...Object.keys(INSIDE_ELSEWHERE), ...SIGNED_IN]);
    expect(inside.filter((key) => !tested.has(key))).toEqual([]);
    expect([...tested].filter((key) => !inside.includes(key))).toEqual([]);
    for (const name of Object.values(INSIDE_ELSEWHERE)) expect(fs.existsSync(path.resolve(__dirname, name))).toBe(true);
  });

  describe.each(DECIDES_INSIDE.map((r) => [r.what ? `${r.route} (${r.what})` : r.route, r] as const))('%s', (_name, row) => {
    it.each(CALLERS)('answers the %s as it should', async (caller) => {
      const before = await stored();
      const res = await ask(seat[caller].agent, row);
      expect({ status: res.status, message: res.status === row.answers[caller] ? undefined : res.body?.message }).toEqual({ status: row.answers[caller], message: undefined });
      if (res.status >= 400) expect(await stored()).toBe(before);
    });

    it('refuses a caller who is not signed in', async () => {
      const before = await stored();
      expect((await ask(null, row)).status).toBe(401);
      expect(await stored()).toBe(before);
    });
  });

  it('GET /api/assets/framing leaves out a picture the caller may not read', async () => {
    const framed = async (caller: Caller) => Object.keys((await seat[caller].agent.get(`/api/assets/framing?ids=${held.pictureId},${held.personalPictureId}`)).body.framings).sort();
    expect(await framed('stranger')).toEqual([]);
    expect(await framed('otherPlayer')).toEqual([held.pictureId]);
    expect(await framed('dm')).toEqual([held.pictureId]);
    expect(await framed('holder')).toEqual([held.pictureId, held.personalPictureId].sort());
  });

  it('GET /api/playlists lists the caller\'s own alone', async () => {
    for (const caller of CALLERS) {
      const res = await seat[caller].agent.get('/api/playlists');
      expect(res.body.playlists.map((p: { id: string }) => p.id)).toEqual(caller === 'holder' ? [held.playlistId] : []);
    }
  });

  it('POST /api/playlists refuses another user\'s personal track', async () => {
    const track = await prisma.asset.create({
      data: { type: 'AUDIO', scope: 'USER', uploadedById: seat.holder.id, filename: 'a.mp3', originalName: 'a.mp3', mimeType: 'audio/mpeg', fileSize: 1, filePath: path.join(UPLOAD_DIR, 'a.mp3'), name: 'a' },
    });
    for (const caller of CALLERS) {
      const res = await seat[caller].agent.post('/api/playlists').send({ name: 'Borrowed', tracks: [{ assetId: track.id }] });
      expect([caller, res.status]).toEqual([caller, caller === 'holder' ? 201 : 400]);
    }
  });

  describe('a campaign\'s archive', () => {
    const archive = async (): Promise<Buffer> => {
      const res = await seat.dm.agent.get(`/api/campaigns/${held.campaignId}/export`).buffer(true).parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      });
      expect(res.status).toBe(200);
      return res.body as Buffer;
    };

    it('is the DM\'s alone to export, not the campaign\'s owner\'s while they play', async () => {
      for (const caller of CALLERS.filter((c) => c !== 'dm')) {
        expect([caller, (await seat[caller].agent.get(`/api/campaigns/${held.campaignId}/export`)).status]).toEqual([caller, 403]);
      }
      expect((await archive()).length).toBeGreaterThan(0);
    });

    it('makes whoever imports it the owner and only member of a new campaign, and leaves the old one alone', async () => {
      const bytes = await archive();
      const before = await stored();
      for (const caller of CALLERS) {
        const res = await seat[caller].agent.post('/api/campaigns/import').attach('file', bytes, 'inside.mistwarden');
        expect([caller, res.status]).toEqual([caller, 201]);
        const made = await prisma.campaign.findUniqueOrThrow({ where: { id: res.body.campaignId }, include: { memberships: { select: { userId: true, role: true } } } });
        expect(made.ownerId).toBe(seat[caller].id);
        expect(made.memberships).toEqual([{ userId: seat[caller].id, role: 'GM' }]);
        await prisma.asset.deleteMany({ where: { campaignId: made.id } });
        await prisma.campaign.delete({ where: { id: made.id } });
      }
      expect(await stored()).toBe(before);
    });

    it('is not taken from a caller who is not signed in', async () => {
      const bytes = await archive();
      for (const address of ['/api/campaigns/import', '/api/campaigns/import/preview']) {
        expect((await request(app).post(address).attach('file', bytes, 'inside.mistwarden')).status).toBe(401);
      }
    });
  });
});
