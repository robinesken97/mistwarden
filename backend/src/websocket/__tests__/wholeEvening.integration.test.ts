// Added for Mistwarden on 2027-01-01.
/**
 * One evening at the table, from the invitation link to the archive, played over the routes and events the front end
 * uses: a DM and four players with level 3 characters of SRD 5.1. Bram's player has no sheet in the app, Pip's rolls
 * real dice and types what they show, Halda's and Ilvane's roll in the app.
 *
 * After each step the three views are read: the DM's, each player's, and what no player may be sent
 * (helpers/eveningTable.ts Table.check). The numbers in the comments are worked out from SRD 5.1.
 *
 * The steps build on one another: they run in order, in one file. Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import sharp from 'sharp';
import { prisma } from '../../config/database';
import { getSystemSettings } from '../../services/systemSettings';
import { SRD_TRAPS } from '../../utils/rules/srdTraps';
import { readTokens } from '../../utils/prisma-json';
import { TEST_PASSWORD } from '../../__tests__/helpers/db';
import { Seat, Table, until } from '../../__tests__/helpers/eveningTable';
import { CLERIC, GOBLIN, heroSheet, OGRE, ROGUE, SKELETON, WIZARD } from '../../__tests__/helpers/eveningParty';
import type { WallSegment } from '../../types/walls';

jest.setTimeout(60_000);

const table = new Table();
let gm: Seat, bram: Seat, halda: Seat, pip: Seat, ilvane: Seat;

interface MapToken { id: string; name: string; position: { x: number; y: number }; hp: { current: number; max: number; temp: number } | null; conditions: string[]; visible: boolean }
type PlayersMap = { map: { tokens: MapToken[]; wallSegments: WallSegment[] | null; lights: unknown } };

const mapOf = (seat: Seat, mapId = table.mapId) => seat.campaign<PlayersMap>('get', `/maps/${mapId}`).then((r) => r.map);
/** The names of the tokens a member's page is sent, in order. */
const sees = async (seat: Seat) => (await mapOf(seat)).tokens.map((t) => t.name).sort();
const stored = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: table.mapId } })).tokens).find((t) => t.id === id)!;
const sheet = async (seat: Seat) => (await seat.http<{ character: { data: Record<string, any>; updatedAt: string } }>('get', `/api/characters/${seat.characterId}`)).character; // eslint-disable-line @typescript-eslint/no-explicit-any -- a sheet is read field by field

const SQUARE = 50;
const wall = (x1: number, y1: number, x2: number, y2: number, more: Partial<WallSegment> = {}) => ({ x1: x1 * SQUARE, y1: y1 * SQUARE, x2: x2 * SQUARE, y2: y2 * SQUARE, type: 'wall' as const, ...more });

beforeAll(async () => {
  await table.open();
  // The DM runs the instance, as self-hosters do. The stored settings are every suite's: these are the defaults, for this file alone.
  const settings = await getSystemSettings();
  jest.spyOn(prisma.systemSettings, 'findFirst').mockResolvedValue({ ...settings, allowRegistration: false, requireAdminApproval: true, inviteLinksCreateAccounts: true });
  gm = await table.account('Mara', 'GM', 'ADMIN');
});
afterAll(() => table.close());

describe('1. the table comes together', () => {
  it('the DM makes the campaign and an invitation link; four people come in by it, one of them without an account', async () => {
    const { campaign } = await gm.http<{ campaign: { id: string } }>('post', '/api/campaigns', { name: `The Old House ${table.run}`, gameSystem: 'FIFTH_EDITION' });
    table.campaignId = campaign.id;
    table.madeCampaigns.push(campaign.id);
    const { url } = await gm.campaign<{ url: string }>('post', '/invite-link', {});
    const inviteToken = url.split('#')[1];

    // Somebody new: reads where the link leads, makes the account there and is in the campaign.
    const fresh = request.agent(table.app);
    const leads = await fresh.post('/api/invitations/link').send({ inviteToken });
    expect(leads.body).toMatchObject({ campaignName: `The Old House ${table.run}`, gmName: 'Mara', memberOf: null, canCreateAccount: true });
    const made = await fresh.post('/api/auth/register').send({ email: table.email('Bram'), password: TEST_PASSWORD, displayName: 'Bram', inviteToken });
    expect({ status: made.status, pendingApproval: made.body.pendingApproval }).toEqual({ status: 201, pendingApproval: true });
    // A fresh instance has every new account approved by its administrator: the invitation then stands on the dashboard.
    bram = new Seat(table, 'Bram', 'PLAYER');
    bram.userId = (await prisma.user.findUniqueOrThrow({ where: { email: table.email('Bram') } })).id;
    table.seats.push(bram);
    await expect(bram.signIn(table.email('Bram'))).rejects.toThrow(/approval/i);
    await gm.http('post', `/api/admin/users/${bram.userId}/approve`);
    await bram.signIn(table.email('Bram'));
    const [invitation] = await bram.http<Array<{ id: string; campaignId: string }>>('get', '/api/invitations');
    expect(invitation.campaignId).toBe(table.campaignId);
    await bram.http('post', `/api/invitations/${invitation.id}/accept`, {});

    [halda, pip, ilvane] = [await table.account('Halda', 'PLAYER'), await table.account('Pip', 'PLAYER'), await table.account('Ilvane', 'PLAYER')];
    for (const seat of [halda, pip, ilvane]) {
      expect(await seat.http('post', '/api/invitations/link/join', { inviteToken })).toMatchObject({ campaignId: table.campaignId, joined: true });
    }
    const { link } = await gm.campaign<{ link: { joined: number } }>('get', '/invite-link');
    expect(link.joined).toBe(4);
    await Promise.all(table.seats.map((s) => s.sitDown()));
    const online = await gm.hears<{ onlineUserIds: string[] }>('presence.state', (p) => p.onlineUserIds.length === 5);
    expect([...online.onlineUserIds].sort()).toEqual(table.seats.map((s) => s.userId).sort());
  });

  it('three build their characters and level them up to 3; the DM sees them in the roster', async () => {
    for (const [seat, hero] of [[halda, CLERIC], [pip, ROGUE], [ilvane, WIZARD]] as const) {
      const { character } = await seat.http<{ character: { id: string } }>('post', '/api/characters', { name: hero.name, gameSystem: 'FIFTH_EDITION', campaignId: table.campaignId, data: heroSheet(hero, 1) });
      seat.characterId = character.id;
      for (const level of [2, 3] as const) {
        const now = await sheet(seat);
        const levelUps = [...(now.data.levelUps ?? []), { at: new Date().toISOString(), className: hero.className, classLevel: level, level, hpGain: hero.hp[level - 1] - hero.hp[level - 2], changes: [] }];
        await seat.http('put', `/api/characters/${seat.characterId}`, { updatedAt: now.updatedAt, data: { ...now.data, ...heroSheet(hero, level), levelUps } });
      }
      const { data } = await sheet(seat);
      expect(data).toMatchObject({ level: 3, hp: { maximum: hero.hp[2], current: hero.hp[2] }, armorClass: hero.armorClass });
    }
    const roster = JSON.stringify(await gm.campaign('get', '/characters'));
    for (const hero of [CLERIC, ROGUE, WIZARD]) expect(roster).toContain(hero.name);
  });
});

/** A picture uploaded as the campaign's, as the asset window does. */
async function upload(type: 'MAP' | 'TOKEN', name: string): Promise<string> {
  const png = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#333333' } }).png().toBuffer();
  const res = await gm.agent.post('/api/assets/upload').field({ type, scope: 'CAMPAIGN', campaignId: table.campaignId, name }).attach('file', png, `${name}.png`);
  expect({ status: res.status, text: res.status === 201 ? '' : res.text }).toEqual({ status: 201, text: '' });
  return res.body.asset.id;
}
const creatures: Record<string, string> = {};
async function place(name: string, position: { x: number; y: number }, more: object): Promise<string> {
  const { token } = await gm.campaign<{ token: { id: string } }>('post', `/maps/${table.mapId}/tokens`, { name, imageUrl: '', position, size: { width: 1, height: 1 }, conditions: [], notes: '', initiative: null, ...more });
  return token.id;
}
/** As CreatureLibrary places one: a hostile creature hidden while the Hidden switch is on. */
const placeCreature = (kind: string, statBlock: { hpMax: number }, name: string, position: { x: number; y: number }, visible: boolean) =>
  place(name, position, { type: 'npc', displayMode: 'pog', disposition: 'hostile', hp: { current: statBlock.hpMax, max: statBlock.hpMax, temp: 0 }, showHpBar: false, visible, controlledBy: null, statBlock, creatureTemplateId: creatures[kind] });
const doors = {} as Record<'front' | 'locked' | 'secret', string>;
let pit = '';
/** A drag as the map sends it: picked up, dragged, put down. */
async function move(seat: Seat, tokenId: string, ...way: Array<[number, number]>): Promise<void> {
  const at = { tokenId, mapId: table.mapId };
  seat.say('token.move.start', at);
  for (const [x, y] of way) { seat.say('token.move', { ...at, x, y }); await new Promise((r) => setTimeout(r, 60)); }
  const [x, y] = way.at(-1)!;
  seat.say('token.move.end', { ...at, x, y, drag: way.map(([dx, dy]) => `${dx},${dy}`) });
}
const standsAt = (id: string, x: number, y: number) => until(async () => { const t = await stored(id); return t.position.x === x && t.position.y === y; }, `a token to stand at ${x},${y}`);

describe('2. the dark house', () => {
  it('the DM draws it: walls, doors, a lock, a secret door, a pit, and what waits inside', async () => {
    const picture = await upload('MAP', 'House');
    const { map } = await gm.campaign<{ map: { id: string } }>('post', '/maps', { name: 'The Old House', imageUrl: picture, width: 24, height: 16, gridSize: SQUARE });
    table.mapId = map.id;
    await gm.campaign('put', `/maps/${map.id}`, { lightingEnabled: true, globalIllumination: false, explorationEnabled: true });
    await gm.campaign('post', `/maps/${map.id}/walls/batch`, { segments: [
      wall(2, 2, 20, 2), wall(20, 2, 20, 10), wall(6, 10, 20, 10), wall(2, 10, 5, 10), wall(2, 2, 2, 5), wall(2, 6, 2, 10), wall(12, 2, 12, 6), wall(12, 7, 12, 10), wall(4, 10, 4, 13), wall(4, 13, 8, 13), wall(8, 13, 8, 10),
      wall(2, 5, 2, 6, { type: 'door-closed' }), wall(12, 6, 12, 7, { type: 'door-locked', lockDc: 15, breakDc: 18 }), wall(5, 10, 6, 10, { type: 'door-closed', secret: true, findDc: 15 }),
    ] });
    const { map: drawn } = await gm.campaign<{ map: { wallSegments: WallSegment[] } }>('get', `/maps/${map.id}`);
    doors.front = drawn.wallSegments.find((w) => w.type === 'door-closed' && !w.secret)!.id;
    doors.locked = drawn.wallSegments.find((w) => w.type === 'door-locked')!.id;
    doors.secret = drawn.wallSegments.find((w) => w.secret)!.id;
  });
});
