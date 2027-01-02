// Added for Mistwarden on 2026-12-26.
/**
 * The stand-in who plays a character while its player is away (services/standIn.ts, utils/standIns.ts): what they may do in
 * its player's place, what stays the player's, and every way it ends, over the routes and the socket events the app uses.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { GameSystem } from '../../game-systems';
import { deleteAccount } from '../../services/accountDeletion';
import { tell } from '../../services/effectClock';
import { shownToItsPlayers } from '../../services/effects';
import { clearOffers, offerOpen, offerReaction } from '../../services/reactions';
import { loadStandIns } from '../../services/standIn';
import { forgetStandIns, playsSheet, playsToken, standInOf } from '../../utils/standIns';
import { clearState, getState, setState } from '../../websocket/initiativeState';
import { readTokens, toJson } from '../../utils/prisma-json';

jest.setTimeout(90000);

const app = createTestApp();
let server: WsTestServer;
interface Seat { id: string; agent: ReturnType<typeof request.agent>; socket?: Socket }
let gm: Seat;
let owner: Seat;
let friend: Seat;
let other: Seat;
let campaignId: string;
let mapId: string;
let mira: string;
let bran: string;
const users: string[] = [];
const campaigns: string[] = [];
const sockets: Socket[] = [];

const sheet = (extra: object = {}) => ({
  ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as object), characterName: 'Mira', class: 'Fighter', classes: [{ name: 'Fighter', level: 3 }], level: 3,
  hp: { maximum: 30, current: 20, temporary: 0 }, ...extra,
});
const tok = (id: string, more: object = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...more,
});

async function signedIn(name: string): Promise<Seat> {
  const user = await createTestUser({ displayName: name });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}
async function online(seat: Seat): Promise<Socket> {
  seat.socket = await server.connectAndAuth(await server.loginAs(seat.id), campaignId) as unknown as Socket;
  sockets.push(seat.socket);
  return seat.socket;
}
async function until(check: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never: ${what}`);
}
const heard = (socket: Socket) => {
  const all: Array<[string, unknown]> = [];
  socket.onAny((event: string, payload: unknown) => { all.push([event, payload]); });
  return all;
};
const standInPath = () => `/api/campaigns/${campaignId}/characters/${mira}/stand-in`;
const name = (who: Seat, span: 'session' | 'manual' = 'manual') => gm.agent.put(standInPath()).send({ userId: who.id, until: span });
const startSession = async () => (await gm.agent.post(`/api/campaigns/${campaignId}/sessions`).send({})).body.session.id as string;
const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: mira } })).data as { hp: { current: number }; deathSaves?: { successes: number } } & Record<string, unknown>;
const miraToken = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'mira')!;
const plays = (who: Seat) => playsSheet(who.id, { id: mira, userId: owner.id });

beforeAll(async () => {
  gm = await signedIn('Table DM');
  server = await createWsTestServer();
});

beforeEach(async () => {
  [owner, friend, other] = [await signedIn('Away'), await signedIn('Friend'), await signedIn('Other')];
  campaignId = (await createTestCampaign(gm.id, { name: `Stand-in ${randomUUID().slice(0, 8)}`, gameSystem: GameSystem.FIFTH_EDITION })).id;
  campaigns.push(campaignId);
  const character = async (seat: Seat, called: string) => (await prisma.character.create({
    data: { userId: seat.id, campaignId, name: called, gameSystem: 'FIFTH_EDITION', data: toJson(sheet({ characterName: called, portraitUrl: `/api/assets/tokens/${randomUUID()}` })) },
  })).id;
  mira = await character(owner, 'Mira');
  bran = await character(friend, 'Bran');
  await prisma.campaignMembership.createMany({ data: [
    { userId: gm.id, campaignId, role: 'GM', characterIds: [] },
    { userId: owner.id, campaignId, role: 'PLAYER', characterIds: [mira] },
    { userId: friend.id, campaignId, role: 'PLAYER', characterIds: [bran] },
    { userId: other.id, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], fogEnabled: false,
    tokens: toJson([tok('mira', { characterId: mira, controlledBy: owner.id, type: 'player' }), tok('orc', { position: { x: 2, y: 1 } })]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
});

afterEach(() => {
  clearOffers();
  clearState(campaignId);
  for (const s of sockets.splice(0)) s.disconnect();
});

afterAll(async () => {
  await server?.close();
  await prisma.campaign.updateMany({ where: { id: { in: campaigns } }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId: { in: campaigns } } });
  await prisma.character.deleteMany({ where: { userId: { in: users } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
});

const fight = (currentTokenId = 'mira') => setState(campaignId, { active: true, round: 1, currentTokenId, combatants: ['mira', 'orc'].map((tokenId) => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: tokenId === 'mira' ? mira : null,
})) });

/** What its player does with a character at the table. Each says whether it was let through. */
const RIGHTS: Array<[string, (who: Seat) => Promise<boolean>]> = [
  ['saves its sheet', async (who) => {
    const data = { ...(await stored()), backstory: `by ${who.id}` };
    return (await who.agent.put(`/api/characters/${mira}`).send({ data })).status === 200;
  }],
  ['changes its hit points', async (who) => {
    const before = (await stored()).hp.current;
    who.socket!.emit('character.hp.update', { characterId: mira, delta: -1 });
    await settled(who);
    return (await stored()).hp.current === before - 1;
  }],
  ['moves its token', async (who) => {
    const { x, y } = (await miraToken()).position;
    who.socket!.emit('token.move.start', { tokenId: 'mira', mapId });
    who.socket!.emit('token.move.end', { tokenId: 'mira', mapId, x, y: y + 1 });
    await settled(who);
    return (await miraToken()).position.y === y + 1;
  }],
  ['attacks with it', async (who) => (await ask(who, 'combat.request', {
    kind: 'attack', mapId, actorTokenId: 'mira', targetTokenId: 'orc', roll: { expression: '1d20+1' },
  })).ok],
  ['uses an action on its turn', async (who) => { fight(); return (await ask(who, 'economy.use', { tokenId: 'mira', action: 'dodge' })).ok; }],
  ['rolls its death save', async (who) => {
    await prisma.character.update({ where: { id: mira }, data: { data: toJson(sheet({ hp: { maximum: 30, current: 0, temporary: 0 } })) } });
    who.socket!.emit('deathSave.roll', { characterId: mira, result: 12 });
    await settled(who);
    return (await stored()).deathSaves?.successes === 1;
  }],
  ['answers its reaction card', async (who) => {
    clearOffers();
    fight('orc');
    const card = await offerReaction(server.io, campaignId, { characterId: mira, controlledBy: owner.id }, {
      kind: 'opportunityAttack', reactorTokenId: 'mira', mapId, reactorName: 'Mira', triggerTokenId: 'orc', triggerName: 'orc', text: 'The orc leaves your reach.', mode: 'auto',
    }, null);
    await ask(who, 'reaction.resolve', { id: card!.id, choice: 'skip' });
    return !offerOpen(card!.id);
  }],
  ['spends a hit die', async (who) => {
    await prisma.character.update({ where: { id: mira }, data: { data: toJson(sheet({ hitDice: [{ die: 'd10', total: 3, remaining: 3 }] })) } });
    return (await ask(who, 'character.hitdice.spend', { characterId: mira, index: 0 })).ok;
  }],
];
async function ask(who: Seat, event: string, payload: object): Promise<{ ok: boolean; error?: string }> {
  return await who.socket!.timeout(10000).emitWithAck(event, payload) as { ok: boolean; error?: string };
}
/** A socket's requests are answered in time for a roll of its own after them; what they wrote is waited for besides. */
async function settled(who: Seat): Promise<void> {
  await ask(who, 'dice.roll', { expression: '1d1' });
  await new Promise((r) => setTimeout(r, 250));
}

describe('what a stand-in may do in place of the player', () => {
  it.each(RIGHTS)('%s: the stand-in and the player, no other player, and nobody else once it is over', async (_what, does) => {
    for (const seat of [owner, friend, other]) await online(seat);
    expect(await does(friend)).toBe(false);
    expect((await name(friend)).status).toBe(200);
    expect(await does(friend)).toBe(true);
    clearState(campaignId);
    expect(await does(owner)).toBe(true);
    clearState(campaignId);
    expect(await does(other)).toBe(false);
    expect((await gm.agent.delete(standInPath())).status).toBe(200);
    expect(await does(friend)).toBe(false);
    clearState(campaignId);
    expect(await does(owner)).toBe(true);
  });

  it('is offered the reaction card as the player is, whoever answers first, and nobody else is', async () => {
    for (const seat of [owner, friend, other]) await online(seat);
    await name(friend);
    const [byOwner, byFriend, byOther] = [owner, friend, other].map((s) => heard(s.socket!));
    fight('orc');
    const card = (await offerReaction(server.io, campaignId, { characterId: mira, controlledBy: owner.id }, {
      kind: 'opportunityAttack', reactorTokenId: 'mira', mapId, reactorName: 'Mira', triggerTokenId: 'orc', triggerName: 'orc', text: 'The orc leaves your reach.', mode: 'auto',
    }, null))!;
    const got = (all: Array<[string, unknown]>, event: string) => all.some(([e, p]) => e === event && (p as { id: string }).id === card.id);
    await until(() => got(byOwner, 'reaction.offer') && got(byFriend, 'reaction.offer'), 'the card on both pages');
    expect((await ask(friend, 'reaction.resolve', { id: card.id, choice: 'skip' })).ok).toBe(true);
    await until(() => got(byOwner, 'reaction.resolved'), 'the card closed on the player\'s page');
    expect((await ask(owner, 'reaction.resolve', { id: card.id, choice: 'use' })).ok).toBe(false);
    expect(got(byOther, 'reaction.offer')).toBe(false);
  });

  it('leaves the token its player\'s, so nothing has to be given back', async () => {
    await name(friend);
    expect((await miraToken()).controlledBy).toBe(owner.id);
    expect(playsToken(friend.id, await miraToken())).toBe(true);
    // A token of the same sheet in somebody else's hand is not the character's own.
    expect(playsToken(friend.id, { ...(await miraToken()), controlledBy: other.id })).toBe(false);
  });
});

describe('what stays the player\'s', () => {
  const save = (who: Seat, body: object) => who.agent.put(`/api/characters/${mira}`).send(body);
  const REFUSED: Array<[string, (who: Seat) => Promise<{ status: number }>]> = [
    ['rename it', (who) => save(who, { name: 'Somebody else' })],
    ['change its picture', (who) => save(who, { tokenImageUrl: '/api/assets/tokens/other.png' })],
    ['rename it by the sheet alone', async (who) => save(who, { data: { ...(await stored()), characterName: 'Somebody else' } })],
    ['change the sheet\'s portrait', async (who) => save(who, { data: { ...(await stored()), portraitUrl: `/api/assets/tokens/${randomUUID()}` } })],
    ['remove the sheet\'s portrait', async (who) => {
      const { portraitUrl: _gone, ...data } = await stored() as Record<string, unknown>;
      return save(who, { data });
    }],
    ['take a level', async (who) => save(who, { data: { ...(await stored()), classes: [{ name: 'Fighter', level: 4 }], level: 4 } })],
    ['write another class', async (who) => save(who, { data: { ...(await stored()), class: 'Wizard' } })],
    ['write another species', async (who) => save(who, { data: { ...(await stored()), race: 'Half-Orc' } })],
    ['write another background', async (who) => save(who, { data: { ...(await stored()), background: 'Acolyte' } })],
    ['take a subclass', async (who) => save(who, { data: { ...(await stored()), classes: [{ name: 'Fighter', level: 3, subclass: 'Champion' }] } })],
    ['copy it', (who) => who.agent.post(`/api/characters/${mira}/copy`).send({})],
    ['take it out of the campaign', (who) => who.agent.post(`/api/characters/${mira}/assign`).send({ campaignId: null })],
    ['delete it', (who) => who.agent.delete(`/api/characters/${mira}`)],
    ['name a stand-in', (who) => who.agent.put(standInPath()).send({ userId: other.id, until: 'manual' })],
    ['end the stand-in', (who) => who.agent.delete(standInPath())],
  ];
  it.each(REFUSED)('a stand-in cannot %s', async (_what, tries) => {
    await name(friend);
    const before = await prisma.character.findUniqueOrThrow({ where: { id: mira } });
    const { status } = await tries(friend);
    expect([403, 404]).toContain(status);
    expect(await prisma.character.findUniqueOrThrow({ where: { id: mira } })).toEqual(before);
    expect(standInOf(mira)?.userId).toBe(friend.id);
  });

  it('a save that sends the name, picture and levels as they are goes through, and the player keeps the right to change them', async () => {
    await name(friend);
    expect((await save(friend, { name: 'Mira', tokenImageUrl: null, data: await stored() })).status).toBe(200);
    expect((await save(owner, { name: 'Mira the Bold' })).status).toBe(200);
  });

  it('a save of a sheet whose name was another than the character\'s goes through and renames nothing; only a new name is refused', async () => {
    await prisma.character.update({ where: { id: mira }, data: { name: 'Mira of the Vale' } });
    await name(friend);
    const data = await stored();
    expect((await save(friend, { data: { ...data, backstory: 'Played by a friend' } })).status).toBe(200);
    expect(await prisma.character.findUniqueOrThrow({ where: { id: mira } })).toMatchObject({ name: 'Mira of the Vale', data: { characterName: 'Mira', backstory: 'Played by a friend' } });
    expect((await save(friend, { data: { ...data, characterName: 'Mirabel' } })).status).toBe(403);
    // To the character's own name it may come back.
    expect((await save(friend, { data: { ...data, characterName: 'Mira of the Vale' } })).status).toBe(200);
  });

  it('a save from before the player renamed the character or gave it a picture is out of date, not refused; made on the newest version it goes through', async () => {
    await name(friend);
    const read = async () => (await friend.agent.get(`/api/characters/${mira}`)).body.character as { updatedAt: string; data: Record<string, unknown> };
    const opened = await read();
    const portraitUrl = `/api/assets/tokens/${randomUUID()}`;
    await prisma.character.update({ where: { id: mira }, data: { name: 'Mira the Bold', data: toJson({ ...(await stored()), characterName: 'Mira the Bold', portraitUrl }) } });
    const stale = await save(friend, { updatedAt: opened.updatedAt, data: { ...opened.data, backstory: 'Played by a friend' } });
    expect([stale.status, stale.body.code]).toEqual([409, 'CHARACTER_CHANGED']);
    const latest = await read();
    expect((await save(friend, { updatedAt: latest.updatedAt, data: { ...latest.data, backstory: 'Played by a friend' } })).status).toBe(200);
    expect(await stored()).toMatchObject({ characterName: 'Mira the Bold', portraitUrl, backstory: 'Played by a friend' });
    // The newest version, with a name of the stand-in's own.
    const again = await read();
    expect((await save(friend, { updatedAt: again.updatedAt, data: { ...again.data, characterName: 'Mira' } })).status).toBe(403);
  });

  it('holds in the other systems, where the sheet says its level or name otherwise or not at all', async () => {
    const d20 = { ...(getBlankCharacterTemplate(GameSystem.FANTASY_D20) as Record<string, unknown>), characterName: 'Mira', level: 3 };
    await prisma.character.update({ where: { id: mira }, data: { gameSystem: 'FANTASY_D20', data: toJson(d20) } });
    await name(friend);
    expect((await save(friend, { data: { ...d20, level: 4 } })).status).toBe(403);
    expect((await save(friend, { data: { ...d20, characterName: 'Somebody else' } })).status).toBe(403);
    expect((await save(friend, { data: { ...d20, characterName: undefined } })).status).toBeGreaterThanOrEqual(400);
    expect((await save(friend, { data: d20 })).status).toBe(200);
    await prisma.character.update({ where: { id: mira }, data: { gameSystem: 'HORROR_D100', data: toJson({ ...(getBlankCharacterTemplate(GameSystem.HORROR_D100) as object), characterName: 'Mira' }) } });
    expect((await save(friend, { data: (await friend.agent.get(`/api/characters/${mira}`)).body.character.data })).status).toBe(200);
    await prisma.character.update({ where: { id: mira }, data: { gameSystem: null, data: { sections: [] } } });
    expect((await save(friend, { data: { sections: [] } })).status).toBe(200);
  });

  it('a stand-in reads the sheet as the player does: without the DM\'s notes, which their save keeps', async () => {
    await prisma.character.update({ where: { id: mira }, data: { data: toJson(sheet({ hiddenConditions: ['charmed'] })) } });
    await name(friend);
    const [theirs, players] = await Promise.all([friend, owner].map((s) => s.agent.get(`/api/characters/${mira}`)));
    expect(theirs.status).toBe(200);
    expect(theirs.body).toEqual(players.body);
    expect(JSON.stringify(theirs.body)).not.toContain('charmed"');
    expect((await save(friend, { data: { ...theirs.body.character.data, backstory: 'Played by a friend' } })).status).toBe(200);
    expect(await stored()).toMatchObject({ backstory: 'Played by a friend', hiddenConditions: ['charmed'] });
  });

  it('the player\'s private notes are read by the player alone', async () => {
    await prisma.personalNote.create({ data: { userId: owner.id, campaignId, title: 'Secret', content: 'I owe the baron' } });
    await name(friend);
    expect(JSON.stringify((await friend.agent.get(`/api/campaigns/${campaignId}/personal-notes`)).body)).not.toContain('baron');
  });
});

describe('what a stand-in is shown', () => {
  it('the save DC and the concentration of an area the character holds, as its player is, and no other player', async () => {
    await prisma.mapArea.create({ data: { mapId, authorId: owner.id, concentrationOf: mira, shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 20, saveAbility: 'dex', saveDc: 14 } });
    const areas = async (who: Seat) => ((await who.agent.get(`/api/campaigns/${campaignId}/maps/${mapId}/areas`)).body as { areas: object[] }).areas;
    expect(await areas(friend)).toMatchObject([{ saveDc: null, concentrationOf: null }]);
    await name(friend);
    for (const who of [owner, friend]) expect(await areas(who)).toMatchObject([{ saveDc: 14, concentrationOf: mira }]);
    expect(await areas(other)).toMatchObject([{ saveDc: null, concentrationOf: null }]);
  });

  it('the save DC of an area cast without concentration, by the character its placer plays; which character that is goes to the DM alone', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: true } });
    for (const seat of [gm, owner, friend, other]) await online(seat);
    const seen = [owner, friend, other].map((s) => heard(s.socket!));
    const area = { shape: 'sphere', sizeFt: 20, anchorX: 300, anchorY: 300, exact: true, element: 'fire', label: 'Fireball', saveAbility: 'dex', saveDc: 14 };
    const place = async (who: Seat, more: object = {}) => {
      const { ok, id } = await ask(who, 'area:add', { mapId, area: { ...area, ...more } }) as { ok: boolean; id: string };
      expect(ok).toBe(true);
      return (await prisma.mapArea.findUniqueOrThrow({ where: { id } })).casterCharacterId;
    };
    const areas = async (who: Seat) => ((await who.agent.get(`/api/campaigns/${campaignId}/maps/${mapId}/areas`)).body as { areas: object[] }).areas;
    // A character its placer does not play is not theirs to name.
    expect(await place(other, { casterCharacterId: mira })).toBeNull();
    await prisma.mapArea.deleteMany({ where: { mapId } });
    expect(await place(owner)).toBe(mira);
    expect(await areas(friend)).toMatchObject([{ saveDc: null }]);
    await name(friend);
    for (const who of [owner, friend]) expect(await areas(who)).toMatchObject([{ saveDc: 14, concentrationOf: null }]);
    expect(await areas(other)).toMatchObject([{ saveDc: null }]);
    expect(await areas(gm)).toMatchObject([{ casterCharacterId: mira }]);
    // Who plays two characters says which one cast it.
    expect(await place(friend)).toBeNull();
    expect(await place(friend, { casterCharacterId: mira })).toBe(mira);
    await settled(other);
    for (const who of [owner, friend, other]) expect(JSON.stringify(await areas(who))).not.toContain('casterCharacterId');
    expect(JSON.stringify(seen)).toContain('area:added');
    expect(JSON.stringify(seen)).not.toContain('casterCharacterId');
  });

  it('what an effect says on the character\'s turn, and whether a creature saved in its area, as its player is, and no other player', async () => {
    for (const seat of [gm, owner, friend, other]) await online(seat);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
      await miraToken(), tok('orc', { position: { x: 2, y: 1 }, hp: { current: 60, max: 60, temp: 0 }, statBlock: { savingThrows: { dex: 3 }, abilities: { dex: 12 } } }),
    ]) } });
    await name(friend);
    const [byOwner, byFriend, byOther] = [owner, friend, other].map((s) => heard(s.socket!));
    const words = (all: Array<[string, unknown]>, about: string) => all.filter(([e, p]) => e === 'effect.hook' && (p as { text: string }).text.startsWith(about)).length;
    await tell(server.io, campaignId, { id: 'row', targetCharacterId: mira, targetTokenId: null, sourceTokenId: null, hidden: false } as never, { name: 'Regeneration', source: { kind: 'spell', name: 'Regeneration' }, modifiers: [] } as never, 'Regeneration: heals 3', owner.id);
    await until(() => words(byOwner, 'Regeneration') === 1 && words(byFriend, 'Regeneration') === 1, 'the turn notice on both pages');
    // The cell (6, 6) of the ten by ten map, whose rows are counted from below.
    await prisma.mapArea.create({ data: { mapId, authorId: gm.id, casterCharacterId: mira, shape: 'sphere', exact: true, effect: 'damage', label: 'Moonlight', anchorX: 325, anchorY: 175, sizeFt: 5, damage: '1d4', damageType: 'radiant', saveAbility: 'dex', saveDc: 14 } });
    gm.socket!.emit('token.move.start', { tokenId: 'orc', mapId });
    gm.socket!.emit('token.move.end', { tokenId: 'orc', mapId, x: 6, y: 6 });
    await until(() => words(byOwner, 'Moonlight') === 1 && words(byFriend, 'Moonlight') === 1, 'the outcome word on both pages');
    await settled(other);
    expect(words(byOther, 'Regeneration') + words(byOther, 'Moonlight')).toBe(0);
  });

  it('a card names only what everyone who gets it is sent, a spectating owner aside', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
      await miraToken(), tok('orc', { position: { x: 2, y: 1 } }),
      // Sent to its own player alone.
      tok('shade', { position: { x: 3, y: 1 }, obscured: true, controlledBy: owner.id }), tok('unseen', { position: { x: 4, y: 1 }, visible: false }),
    ]) } });
    const named = async () => [...await shownToItsPlayers(campaignId, await miraToken(), ['orc', 'shade', 'unseen'])];
    const asSpectator = (role: 'PLAYER' | 'SPECTATOR') => prisma.campaignMembership.update({ where: { userId_campaignId: { userId: owner.id, campaignId } }, data: { role } });
    expect(await named()).toEqual(['orc', 'shade']);
    // Only the DM gets the cards now.
    await asSpectator('SPECTATOR');
    expect(await named()).toEqual(['orc', 'shade', 'unseen']);
    await asSpectator('PLAYER');
    await name(friend);
    expect(await named()).toEqual(['orc']);
    await asSpectator('SPECTATOR');
    expect(standInOf(mira)?.userId).toBe(friend.id);
    expect(await named()).toEqual(['orc']);
  });
});

describe('who can be named', () => {
  it('a player of the campaign, by its DM alone', async () => {
    for (const seat of [owner, friend, other]) expect((await seat.agent.put(standInPath()).send({ userId: other.id, until: 'manual' })).status).toBe(403);
    const stranger = await signedIn('Stranger');
    expect((await stranger.agent.put(standInPath()).send({ userId: stranger.id, until: 'manual' })).status).toBeGreaterThanOrEqual(403);
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: other.id, campaignId } }, data: { role: 'SPECTATOR' } });
    for (const seat of [other, stranger, owner, gm]) expect((await name(seat)).status).toBe(400);
    expect((await gm.agent.put(standInPath()).send({ userId: friend.id, until: 'forever' })).status).toBe(400);
    expect(standInOf(mira)).toBeUndefined();
    expect((await name(friend)).body).toEqual({ standIn: { userId: friend.id, until: 'manual' } });
  });

  it('for the session only while one is open', async () => {
    expect((await name(friend, 'session')).status).toBe(400);
    await startSession();
    expect((await name(friend, 'session')).body).toEqual({ standIn: { userId: friend.id, until: 'session' } });
  });

  it('not for an NPC sheet, nor for a character of another campaign', async () => {
    await prisma.character.update({ where: { id: mira }, data: { npc: true } });
    expect((await name(friend)).status).toBe(400);
    await prisma.character.update({ where: { id: mira }, data: { npc: null, campaignId: null } });
    expect((await name(friend)).status).toBe(404);
  });

  it('one named after another takes over', async () => {
    await name(friend);
    await name(other);
    expect([plays(friend), plays(other), plays(owner)]).toEqual([false, true, true]);
  });

  it('every open page learns of the start and the end, and a page loaded meanwhile reads it', async () => {
    const seen = heard(await online(other));
    await name(friend);
    const told = () => seen.filter(([e, p]) => e === 'roster.updated' && (p as { action: string }).action === 'character.standIn').map(([, p]) => p);
    await until(() => told().length === 1, 'the start');
    const read = async () => (await other.agent.get(`/api/campaigns/${campaignId}`)).body.campaign.characters.find((c: { id: string }) => c.id === mira).standIn;
    expect(await read()).toEqual({ userId: friend.id, until: 'manual' });
    await gm.agent.delete(standInPath());
    await until(() => told().length === 2, 'the end');
    expect(told()).toEqual([
      { action: 'character.standIn', characterId: mira, userId: owner.id, campaignId, standIn: { userId: friend.id, until: 'manual' } },
      { action: 'character.standIn', characterId: mira, userId: owner.id, campaignId, standIn: null },
    ]);
    expect(await read()).toBeNull();
  });
});

describe('how it ends', () => {
  const member = (who: Seat) => `/api/campaigns/${campaignId}/members/${who.id}`;
  const ENDS: Array<[string, () => Promise<{ status: number } | void>]> = [
    ['the DM takes the character back', () => gm.agent.delete(standInPath())],
    ['the stand-in leaves', () => friend.agent.post(`/api/campaigns/${campaignId}/leave`)],
    ['the stand-in is removed', () => gm.agent.delete(member(friend))],
    ['the stand-in is made a spectator', () => gm.agent.put(`${member(friend)}/role`).send({ role: 'SPECTATOR' })],
    ['the stand-in deletes their account', async () => { expect(await deleteAccount(friend.id)).toMatchObject({ deleted: true }); }],
    ['the character is taken out of the campaign', () => owner.agent.post(`/api/characters/${mira}/assign`).send({ campaignId: null })],
    ['its player leaves with it', () => owner.agent.post(`/api/campaigns/${campaignId}/leave`)],
    ['the character is deleted', () => owner.agent.delete(`/api/characters/${mira}`)],
    ['the character becomes an NPC', () => gm.agent.put(`/api/characters/${mira}`).send({ npc: true })],
  ];
  it.each(ENDS)('%s', async (_way, ends) => {
    await name(friend);
    expect(plays(friend)).toBe(true);
    const done = await ends();
    if (done) expect(done.status).toBe(200);
    await until(() => !plays(friend), 'the end');
    expect(await prisma.characterStandIn.count({ where: { characterId: mira } })).toBe(0);
    if (standInOf(bran)) throw new Error('Bran has no stand-in');
    expect((await friend.agent.put(`/api/characters/${mira}`).send({ data: sheet() })).status).toBeGreaterThanOrEqual(401);
  });

  it('with the session it was named for, and comes back as that one is reopened, if they still can', async () => {
    const session = await startSession();
    await name(friend, 'session');
    const page = heard(await online(friend));
    expect((await gm.agent.put(`/api/campaigns/${campaignId}/sessions/${session}/end`).send({})).status).toBe(200);
    await until(() => !plays(friend), 'the end');
    await until(() => page.some(([e, p]) => e === 'roster.updated' && (p as { standIn?: unknown }).standIn === null), 'the end on the open page');
    const reopen = () => gm.agent.post(`/api/campaigns/${campaignId}/sessions/${session}/reopen`).send({});
    expect((await reopen()).status).toBe(200);
    expect(plays(friend)).toBe(true);

    await gm.agent.put(`/api/campaigns/${campaignId}/sessions/${session}/end`).send({});
    expect((await gm.agent.put(`${member(friend)}/role`).send({ role: 'SPECTATOR' })).status).toBe(200);
    expect((await reopen()).status).toBe(200);
    expect(plays(friend)).toBe(false);
  });

  it('a new session does not bring back who was named for the last one', async () => {
    const session = await startSession();
    await name(friend, 'session');
    await gm.agent.put(`/api/campaigns/${campaignId}/sessions/${session}/end`).send({});
    await startSession();
    expect(plays(friend)).toBe(false);
  });

  it('until taken back outlasts the session and a restart of the server', async () => {
    const session = await startSession();
    await name(friend);
    await gm.agent.put(`/api/campaigns/${campaignId}/sessions/${session}/end`).send({});
    expect(plays(friend)).toBe(true);
    forgetStandIns();
    expect(plays(friend)).toBe(false);
    await loadStandIns();
    expect(plays(friend)).toBe(true);
  });

  it('an open card stays the player\'s to answer, and the stand-in\'s no more', async () => {
    for (const seat of [owner, friend]) await online(seat);
    await name(friend);
    fight('orc');
    const card = (await offerReaction(server.io, campaignId, { characterId: mira, controlledBy: owner.id }, {
      kind: 'opportunityAttack', reactorTokenId: 'mira', mapId, reactorName: 'Mira', triggerTokenId: 'orc', triggerName: 'orc', text: 'The orc leaves your reach.', mode: 'auto',
    }, null))!;
    await gm.agent.delete(standInPath());
    expect((await ask(friend, 'reaction.resolve', { id: card.id, choice: 'use' })).ok).toBe(false);
    expect(offerOpen(card.id)).toBe(true);
    expect(getState(campaignId).active).toBe(true);
    expect((await ask(owner, 'reaction.resolve', { id: card.id, choice: 'skip' })).ok).toBe(true);
  });
});

it('a copy or an archive of the campaign carries no stand-in', async () => {
  await name(friend);
  const own = await owner.agent.post(`/api/characters/${mira}/copy`).send({});
  expect(JSON.stringify(own.body)).not.toContain(friend.id);
  expect(await prisma.characterStandIn.count({ where: { campaignId } })).toBe(1);
});
