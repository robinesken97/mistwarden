// Added for Mistwarden on 2026-12-13.
/**
 * Damage defenses (resistance, immunity, vulnerability, "11 becomes 5") are the
 * GM's to read, except on a player's character, whose defenses every member
 * sees. `character.hp.updated` carries them for any other sheet (an NPC or
 * creature) to the GM, and to the table only where the campaign's
 * `playersSeeDefenses` is on; everyone else who may read the hit points gets
 * them alone (here the NPC's token has its bar on; who may read them at all is
 * sheetHpPrivacy.integration.test.ts).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { changeCharacterHitPoints } from '../handlers/characters';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let ownerId: string;
let otherId: string;
let campaignId: string;
let ownCharId: string;
let npcCharId: string;
let gm: ClientSocket;
let owner: ClientSocket;
let other: ClientSocket;
const open: ClientSocket[] = [];

type HpEvent = { characterId: string; hp: { current: number }; defense?: { level: string; from: number; to: number; sources: string[] } };
const sheet = () => ({ characterName: 'Hit', race: 'Tiefling', featuresAndTraits: [{ name: 'Hellish Resistance' }], hp: { current: 20, maximum: 20, temporary: 0 }, hitDice: [{ class: 'fighter', die: 'd10', maximum: 3, remaining: 3 }] });
const setting = (on: boolean) => prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeDefenses: on } });

/** What each socket is sent for one 9-point fire hit on `characterId`, via `hit`. */
async function hitAndCollect(characterId: string, hit: () => void): Promise<{ gm?: HpEvent; owner?: HpEvent; other?: HpEvent }> {
  await prisma.character.update({ where: { id: characterId }, data: { data: toJson(sheet()) } });
  const seen: Record<'gm' | 'owner' | 'other', HpEvent | undefined> = { gm: undefined, owner: undefined, other: undefined };
  const waits = ([['gm', gm], ['owner', owner], ['other', other]] as const).map(([who, socket]) =>
    waitForEvent<HpEvent>(socket, 'character.hp.updated').then((event) => { seen[who] = event; }));
  hit();
  await Promise.all(waits);
  return seen;
}
const socketHit = (characterId: string) => () => gm.emit('character.hp.update', { characterId, delta: -9, damageType: 'fire' });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'owner', 'other'].map((name) =>
    prisma.user.create({ data: { email: `defpriv-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Def ${name}` } })));
  [gmId, ownerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `DefPriv ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  ownCharId = (await prisma.character.create({ data: { userId: ownerId, campaignId, name: 'Own', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  npcCharId = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Npc', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  // The NPC's token is on the table with its bar on: players may read its sheet's hit points (services/sheetHp.ts), so a hit reaches them.
  const map = await prisma.map.create({ data: {
    fogEnabled: false,
    campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: [{ id: 'npc', name: 'Npc', characterId: npcCharId, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, controlledBy: null, hp: null, showHpBar: true },
    { id: 'own', name: 'Own', characterId: ownCharId, imageUrl: '', position: { x: 2, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, controlledBy: ownerId, hp: null, showHpBar: true }],
  } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [npcCharId] },
    { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [ownCharId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  owner = await server.connectAndAuth(await server.loginAs(ownerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
  open.push(gm, owner, other);
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, ownerId, otherId] } } });
});

describe('who is sent a defense', () => {
  beforeEach(() => setting(false));
  afterEach(() => prisma.character.updateMany({ where: { campaignId }, data: { npc: null } }));

  it('an NPC hit with its bar on: the GM is told, no player is, and the players still get the hit points', async () => {
    const seen = await hitAndCollect(npcCharId, socketHit(npcCharId));
    expect(seen.gm?.defense).toMatchObject({ level: 'resistance', from: 9, to: 4 });
    for (const event of [seen.owner, seen.other]) {
      expect(event?.hp.current).toBe(16);
      expect(event).not.toHaveProperty('defense');
      expect(JSON.stringify(event)).not.toMatch(/resist|Hellish/i);
    }
  });

  it('a player\'s character: the GM, the owner and another player are all told', async () => {
    const seen = await hitAndCollect(ownCharId, socketHit(ownCharId));
    for (const event of [seen.gm, seen.owner, seen.other]) expect(event?.defense).toMatchObject({ level: 'resistance', from: 9, to: 4 });
  });

  it('with the setting on, every member is told of an NPC too', async () => {
    await setting(true);
    const seen = await hitAndCollect(npcCharId, socketHit(npcCharId));
    for (const event of [seen.gm, seen.owner, seen.other]) expect(event?.defense).toMatchObject({ level: 'resistance', from: 9, to: 4 });
  });

  it('a hit that meets no defense carries none to anyone', async () => {
    const seen = await hitAndCollect(npcCharId, () => gm.emit('character.hp.update', { characterId: npcCharId, delta: -9, damageType: 'cold' }));
    for (const event of [seen.gm, seen.owner, seen.other]) expect(event).not.toHaveProperty('defense');
  });

  it('the turn-hook path (no one acting) filters the same way', async () => {
    const seen = await hitAndCollect(npcCharId, () => void changeCharacterHitPoints(server.io, campaignId, npcCharId, -9, { type: 'fire', magical: false }));
    expect(seen.gm?.defense).toMatchObject({ level: 'resistance' });
    expect(seen.owner).not.toHaveProperty('defense');
    expect(seen.other).not.toHaveProperty('defense');
  });

  it('follows the sheet\'s mark, not its owner: a GM\'s sheet marked a PC tells every member', async () => {
    await prisma.character.update({ where: { id: npcCharId }, data: { npc: false } });
    const seen = await hitAndCollect(npcCharId, socketHit(npcCharId));
    for (const event of [seen.gm, seen.owner, seen.other]) expect(event?.defense).toMatchObject({ level: 'resistance', from: 9, to: 4 });
  });

  it('follows the sheet\'s mark, not its owner: a player\'s sheet marked an NPC tells the GM alone, the others the hit points only', async () => {
    await prisma.character.update({ where: { id: ownCharId }, data: { npc: true } });
    const seen = await hitAndCollect(ownCharId, socketHit(ownCharId));
    expect(seen.gm?.defense).toMatchObject({ level: 'resistance', from: 9, to: 4 });
    for (const event of [seen.owner, seen.other]) {
      expect(event?.hp.current).toBe(16);
      expect(event).not.toHaveProperty('defense');
    }
  });
});
