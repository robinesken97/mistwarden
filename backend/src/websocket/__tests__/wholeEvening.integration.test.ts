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
import { prisma } from '../../config/database';
import { getSystemSettings } from '../../services/systemSettings';
import { SRD_TRAPS } from '../../utils/rules/srdTraps';
import { TEST_PASSWORD } from '../../__tests__/helpers/db';
import { Seat, Table, until } from '../../__tests__/helpers/eveningTable';
import { CLERIC, GOBLIN, heroSheet, OGRE, ROGUE, SKELETON, SPELLS, WIZARD } from '../../__tests__/helpers/eveningParty';
import { at, playing, refusals, SQUARE, wall, withSlots, withUses, type Event, type Fight, type Offer, type PlayersMap, type SheetData } from '../../__tests__/helpers/eveningPlay';
import type { WallSegment } from '../../types/walls';

jest.setTimeout(60_000);

const table = new Table();
const { mapOf, sees, stored, sheet, move, standsAt, turnOf, endTurn, eventOf, hitPointsAre, attackOf, saveSheet, spendSlot, accept, throws, creatureAttack, upload, place, placeCreature } = playing(table);
let gm: Seat, bram: Seat, halda: Seat, pip: Seat, ilvane: Seat;

/** One step of the evening. They build on one another: once one fails the rest are not played. */
let broken = '';
const step = (name: string, play: () => Promise<void>) => it(name, async () => {
  if (broken) throw new Error(`Not played: an earlier step failed (${broken})`);
  try { await play(); } catch (error) { broken = name; throw error; }
});

beforeAll(async () => {
  await table.open();
  // The DM runs the instance, as self-hosters do. The stored settings are every suite's: these are the defaults, for this file alone.
  const settings = await getSystemSettings();
  jest.spyOn(prisma.systemSettings, 'findFirst').mockResolvedValue({ ...settings, allowRegistration: false, requireAdminApproval: true, inviteLinksCreateAccounts: true });
  gm = await table.account('Mara', 'GM', 'ADMIN');
});
afterAll(() => table.close());

describe('1. the table comes together', () => {
  step('the DM makes the campaign and an invitation link; four people come in by it, one of them without an account', async () => {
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

  step('three build their characters and level them up to 3; the DM sees them in the roster', async () => {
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

const creatures: Record<string, string> = {};
const ids: Record<string, string> = {};
const spells: Record<string, string> = {};
/** A spell as the sheet names it in a request. */
const spell = (name: string, slotLevel?: number) => ({ id: spells[name], name, ...(slotLevel && { slotLevel }) });
let sessionId = '';
const doors = {} as Record<'front' | 'locked' | 'secret', string>;
let pit = '';
describe('2. the dark house', () => {
  step('the DM draws it: walls, doors, a lock, a secret door, a pit, and what waits inside', async () => {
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

  step('what waits inside is placed: goblins and an ogre out of sight, a skeleton behind the secret door, a pit under the floor', async () => {
    for (const [name, statBlock, creatureType] of [['Goblin', GOBLIN, 'humanoid'], ['Ogre', OGRE, 'giant'], ['Skeleton', SKELETON, 'undead']] as const) {
      const creature = await gm.campaign<{ id: string }>('post', '/creatures', { name, statBlock, creatureType, disposition: 'hostile', displayMode: 'pog' });
      creatures[name] = creature.id;
    }
    for (const spell of SPELLS) spells[spell.name] = (await gm.campaign<{ id?: string; spell?: { id: string } }>('post', '/spells', spell)).id ?? '';
    ids.goblin = await placeCreature(creatures.Goblin, GOBLIN, 'Goblin', at(14, 4), false);
    ids.archer = await placeCreature(creatures.Goblin, GOBLIN, 'Goblin archer', at(16, 8), false);
    ids.ogre = await placeCreature(creatures.Ogre, OGRE, 'Ogre', at(18, 6), false);
    ids.skeleton = await placeCreature(creatures.Skeleton, SKELETON, 'Skeleton', at(6, 11), true);
    const hidden = SRD_TRAPS.find((t) => t.id === 'hidden-pit')!;
    // Ten feet on a side: the square pressed, the one beside it and the two below.
    pit = (await gm.must('area:add', { mapId: table.mapId, area: { ...hidden.area, anchorX: 8.5 * SQUARE, anchorY: 5.5 * SQUARE } })).id as string;

    table.hide('the goblin', new RegExp(ids.goblin));
    table.hide('the archer', /Goblin archer/);
    table.hide('the ogre', /Ogre/);
    table.hide('the skeleton', /Skeleton/);
    table.hide('the pit', /Hidden Pit/);
    table.hide('the secret door', /findDc/);
    table.hide("the lock's DC", /lockDc|breakDc/);
    table.hide('a stat block', /"hpMax"|"challengeRating"/);
  });

  step('the party is put at the door and the session starts', async () => {
    const hero = (seat: Seat, name: string, square: { x: number; y: number }, darkvisionFeet: number, more: object = {}) => place(name, square, {
      type: 'player', layer: 'token', visible: true, controlledBy: seat.userId, characterId: seat.characterId || null, disposition: 'friendly', hp: null, showHpBar: true, sightRadius: darkvisionFeet / 5, ...more,
    });
    // No sheet in the app: the token carries the hit points of the paper one, and a torch (bright 20 feet, dim 20 more).
    bram.tokenId = await hero(bram, 'Bram Oakfist', at(1, 5), 0, { hp: { current: 28, max: 28, temp: 0 }, light: { enabled: true, brightRadius: 4, dimRadius: 8, color: '#ffaa55', flicker: true } });
    halda.tokenId = await hero(halda, CLERIC.name, at(1, 4), 60);
    pip.tokenId = await hero(pip, ROGUE.name, at(0, 5), 0);
    ilvane.tokenId = await hero(ilvane, WIZARD.name, at(0, 6), 60);
    await gm.campaign('put', `/maps/${table.mapId}/set-current`);
    for (const seat of table.players) await seat.hears<{ mapId: string }>('map.changed', (m) => m.mapId === table.mapId);

    // While the campaign is in preparation nobody waits for anything: the players may try their tokens out.
    move(pip, pip.tokenId, [0, 4]);
    await standsAt(pip.tokenId, 0, 4);
    const { session } = await gm.campaign<{ session: { id: string } }>('post', '/sessions');
    sessionId = session.id;
    for (const seat of table.players) await seat.hears('session.started');
    await table.check('at the front door');
    for (const seat of table.players) expect(await sees(seat)).toEqual(['Bram Oakfist', 'Ilvane', 'Pip Underhedge', 'Sister Halda']);
    expect(await sees(gm)).toHaveLength(8);
  });

  step('each player sees by their own eyes: the torch lights the hall once the door is open', async () => {
    move(bram, bram.tokenId, [2, 5]);
    await until(() => refusals(bram).length > 0, 'the shut door to hold');
    expect((await stored(bram.tokenId)).position).toEqual(at(1, 5));
    // A player opens a door beside them, as the door tool sends it.
    const front = (await mapOf(bram)).wallSegments!.find((w) => w.id === doors.front)!;
    bram.say('wall:update', { mapId: table.mapId, segment: { ...front, type: 'door-open' } });
    await halda.hears<{ segment: WallSegment }>('wall:updated', (w) => w.segment.id === doors.front && w.segment.type === 'door-open');
    move(bram, bram.tokenId, [2, 5], [3, 5], [4, 5]);
    await standsAt(bram.tokenId, 4, 5);
    await table.check('the door is open');
    // Bram stands in his own torchlight and sees no darkness outside; from beside the door Pip sees past the frame, not in.
    expect([await sees(bram), await sees(pip)]).toEqual([['Bram Oakfist'], ['Pip Underhedge']]);
    // Halda and Ilvane have darkvision 60 feet: they see one another and Pip out there, and Bram only through the open door.
    expect(await sees(halda)).toEqual(['Ilvane', 'Pip Underhedge', 'Sister Halda']);
    move(ilvane, ilvane.tokenId, [1, 5], [2, 5], [3, 6]);
    move(halda, halda.tokenId, [1, 5], [2, 5], [3, 5]);
    move(pip, pip.tokenId, [1, 5], [2, 5], [3, 4]);
    await standsAt(ilvane.tokenId, 3, 6);
    await standsAt(halda.tokenId, 3, 5);
    await standsAt(pip.tokenId, 3, 4);
    await table.check('in the hall');
    for (const seat of table.players) expect(await sees(seat)).toEqual(['Bram Oakfist', 'Ilvane', 'Pip Underhedge', 'Sister Halda']);
  });
});

/** What a page's `check.state` says of one creature. */
type Asked = { requestId: string; creatures: Array<{ name: string; result: { total: number | null; success: boolean | null } | null }>; status: string };

describe('3. talking, checks, and what the house hides', () => {
  step('they talk: to all, and a player to the DM alone', async () => {
    const say = async (seat: Seat, content: string, more: object = {}) => expect(await seat.ask('chat.message', { content, type: seat.role === 'GM' ? 'GM' : 'PLAYER', ...more })).toMatchObject({ ok: true });
    await say(gm, 'The door creaks. Dust lies thick on the floor.');
    await say(bram, 'I go first, torch in hand.');
    table.hide("Pip's whisper", /I keep the silver to myself/);
    table.reveal("Pip's whisper", pip);
    await say(pip, 'I keep the silver to myself', { recipientId: gm.userId });
    for (const seat of table.players) await seat.hears<{ content: string }>('chat.message', (m) => m.content.startsWith('I go first'));
    await table.check('the talk');
  });

  step('the DM asks for Perception, DC 15: in the app, with real dice, and for the one without a sheet', async () => {
    const { request: asked } = await gm.must('check.request', {
      targets: [{ characterId: halda.characterId }, { characterId: pip.characterId }, { tokenId: bram.tokenId }], check: { kind: 'skill', skill: 'perception' }, dc: 15,
    }) as unknown as { request: Asked };
    const prompt = async (seat: Seat) => (await seat.hears<{ requestId: string; creatureId: string; label: string; dc?: number }>('check.prompt', (p) => p.requestId === asked.requestId));
    expect((await prompt(halda)).label).toBe('Wisdom (Perception) Check');
    expect(await prompt(halda)).not.toHaveProperty('dc');
    // Halda: Wisdom 16 (+3), not proficient: 11 + 3.
    table.dice([11, 20]);
    const answer = async (seat: Seat, more: object = {}) => seat.ask('check.answer', { requestId: asked.requestId, creatureId: (await prompt(seat)).creatureId, ...more });
    expect(await answer(halda)).toMatchObject({ ok: true, total: 14 });
    table.noDice();
    // Pip throws a 12: with Wisdom 14 and proficiency (+4) that is 16.
    const pips = await answer(pip, { typed: { total: 16 } });
    expect(pips).toMatchObject({ ok: true, total: 16 });
    // No DC was shown, so nobody is told how it went.
    expect(pips).not.toHaveProperty('success');
    expect(await answer(bram, { typed: { total: 9 } })).toMatchObject({ ok: true, total: 9 });
    const done = await gm.hears<Asked & { verdict: string }>('check.state', (c) => c.requestId === asked.requestId && c.status === 'done');
    expect(done.creatures.map((c) => [c.name, c.result])).toEqual([
      [CLERIC.name, { total: 14, success: false }], [ROGUE.name, { total: 16, success: true }], ['Bram Oakfist', { total: 9, success: false }],
    ]);
    // A group check succeeds when at least half of the group does (SRD 5.1): one of three is not half.
    expect(done.verdict).toBe('failure');
    await table.check('the first check');
  });

  step('nobody notices the pit in passing, and Bram falls in: 1d6 and prone', async () => {
    const notice = await gm.must('trap.notice', { areaId: pit }) as unknown as { characters: Array<{ name: string; passive: number | null; notices: boolean | null }> };
    // Passive Perception (10 + bonus): Halda 13, Pip 14, Ilvane 13; the DC is 15. Without a sheet the DM has to know it.
    expect(Object.fromEntries(notice.characters.map((c) => [c.name, [c.passive, c.notices]]))).toEqual({ 'Bram Oakfist': [null, null], [CLERIC.name]: [13, false], [ROGUE.name]: [14, false], [WIZARD.name]: [13, false] });
    table.dice([4, 6]);
    move(bram, bram.tokenId, [5, 5], [6, 5], [7, 5], [8, 5]);
    const card = await gm.hears<{ id: string; tokenName: string }>('trigger.fired');
    expect(card).toMatchObject({ tokenName: 'Bram Oakfist', name: 'Hidden Pit', hidden: true, fallFt: 10 });
    // The cover gives way for all to see: what it is, not how hard it was to find.
    table.reveal('the pit');
    table.hide("the pit's DC", /"detectDc":15/);
    await table.check('the pit opens');
    await gm.must('trigger.resolve', { id: card.id, choice: 'resolve' });
    await table.barrier();
    table.noDice();
    // Suggested, not applied: the DM reads 1d6 = 4 for the ten feet, and accepts both the damage and the fall.
    const fall = await gm.hears<{ amount: number; dice: string; applied: boolean; shareId: string }>('area.damage');
    expect(fall).toMatchObject({ dice: '1d6', amount: 4, applied: false });
    expect(await gm.must('token.damage', { mapId: table.mapId, tokenId: bram.tokenId, parts: [{ amount: 4, type: 'bludgeoning' }], attack: false, trap: true, shareId: fall.shareId })).toMatchObject({ ok: true });
    const proposed = await gm.hears<{ effects: Array<{ id: string; pending?: boolean }> }>('effects.state', (e) => e.effects.some((x) => x.pending));
    await gm.must('effect.accept', { id: proposed.effects.find((x) => x.pending)!.id });
    await until(async () => (await stored(bram.tokenId)).conditions.includes('Prone'), 'Bram to lie in the pit');
    expect((await stored(bram.tokenId)).hp).toMatchObject({ current: 24, max: 28 });
    // The trap was hidden as it went off, so what it does stays DM only until the DM shows it: Bram's player is not told of the fall before.
    gm.say('effect.hide', { id: proposed.effects.find((x) => x.pending)!.id, hidden: false });
    await bram.hears<{ effects: unknown[] }>('effects.state', (e) => e.effects.length === 1);
    const mine = () => mapOf(bram).then((m) => m.tokens.find((t) => t.id === bram.tokenId)!);
    await until(async () => (await mine()).conditions.includes('Prone'), 'Bram to be told he is prone');
    expect(await mine()).toMatchObject({ hp: { current: 24, max: 28 } });
    await table.check('Bram in the pit');
    // He climbs out and stands up; the DM marks the pit as known, so nobody sets it off again.
    await gm.must('trap.state', { areaId: pit, disabled: true });
    // Standing up is counted in a fight alone: outside one the DM ends what made him fall.
    await gm.must('effect.end', { id: proposed.effects.find((x) => x.pending)!.id });
    await until(async () => (await stored(bram.tokenId)).conditions.length === 0, 'Bram to stand');
  });

  step('Ilvane finds the secret door; until then it is a wall to all of them', async () => {
    for (const seat of table.players) expect((await mapOf(seat)).wallSegments!.find((w) => w.id === doors.secret)).toMatchObject({ type: 'wall' });
    move(ilvane, ilvane.tokenId, [4, 7], [5, 8]);
    await standsAt(ilvane.tokenId, 5, 8);
    // In passing nobody finds it either (DC 15). Pip stands in dim light: disadvantage on sight, so 5 less on a passive check.
    const passing = await gm.must('door.notice', { mapId: table.mapId, wallId: doors.secret }) as unknown as { characters: Array<{ name: string; passive: number | null; notices: boolean | null }> };
    expect(Object.fromEntries(passing.characters.map((c) => [c.name, [c.passive, c.notices]]))).toEqual({ 'Bram Oakfist': [null, null], [CLERIC.name]: [13, false], [ROGUE.name]: [9, false], [WIZARD.name]: [13, false] });
    const { request: asked } = await gm.must('check.request', { targets: [{ characterId: ilvane.characterId }], check: { kind: 'skill', skill: 'investigation' } }) as unknown as { request: Asked };
    await ilvane.hears('check.prompt', (p) => p.requestId === asked.requestId);
    table.dice([13, 20]);
    // Intelligence 16 and proficiency: 13 + 5.
    expect(await ilvane.must('check.answer', { requestId: asked.requestId, creatureId: ilvane.characterId })).toMatchObject({ total: 18 });
    table.noDice();
    const door = (await mapOf(gm)).wallSegments!.find((w) => w.id === doors.secret)!;
    const { secret: _secret, findDc: _findDc, ...found } = door;
    gm.say('wall:update', { mapId: table.mapId, segment: found });
    await ilvane.hears<{ segment: WallSegment }>('wall:updated', (w) => w.segment.id === doors.secret && w.segment.type === 'door-closed');
    table.reveal('the secret door');
    await table.check('the secret door is found');
  });

  step("Pip picks the lock: Dexterity and twice the proficiency with thieves' tools against DC 15", async () => {
    move(pip, pip.tokenId, [4, 4], [5, 4], [6, 4], [7, 4], [8, 4], [9, 4], [10, 5], [11, 6]);
    await standsAt(pip.tokenId, 11, 6);
    table.dice([7, 20]);
    // 7 + 3 + 4 is one short; 8 makes it. The door stays shut, its lock open.
    expect(await pip.must('door.try', { doorId: doors.locked, how: 'pick', requestId: randomUUID() })).toMatchObject({ opened: false, total: 14 });
    table.dice([8, 20]);
    expect(await pip.must('door.try', { doorId: doors.locked, how: 'pick', requestId: randomUUID() })).toMatchObject({ opened: true, total: 15 });
    table.noDice();
    await table.check('the lock');
    expect((await mapOf(pip)).wallSegments!.find((w) => w.id === doors.locked)).toMatchObject({ type: 'door-closed' });
  });
});

describe('4. the fight', () => {
  step('the goblins hide and wait; the DM reads who notices them', async () => {
    table.dice([10, 20], [12, 20]);
    // Stealth +6.
    expect(await gm.must('stealth.roll', { tokenId: ids.goblin })).toMatchObject({ total: 16 });
    expect(await gm.must('stealth.roll', { tokenId: ids.archer })).toMatchObject({ total: 18 });
    table.noDice();
    const compared = await gm.must('stealth.compare', {}) as unknown as { hidden: Array<{ opponents: Array<{ name: string; passive: number | null; notices: boolean | null }> }> };
    for (const { opponents } of compared.hidden) expect(opponents.map((o) => [o.name, o.passive, o.notices])).toEqual([['Bram Oakfist', null, null], [CLERIC.name, 13, false], [ROGUE.name, 14, false], [WIZARD.name, 13, false]]);
    const door = (await mapOf(pip)).wallSegments!.find((w) => w.id === doors.locked)!;
    pip.say('wall:update', { mapId: table.mapId, segment: { ...door, type: 'door-open' } });
    await gm.hears<{ segment: WallSegment }>('wall:updated', (w) => w.segment.id === doors.locked && w.segment.type === 'door-open');
    await table.check('the study door is open');
    // The DM alone is told who sees whom now: the creatures have darkvision, Pip sees nothing in the dark beyond the door.
    const spotted = await gm.hears<{ pairs: Array<{ creature: { name: string }; character: { name: string }; creatureSees: boolean; characterSees: boolean }> }>('encounter.spotted');
    expect(spotted.pairs.find((p) => p.creature.name === 'Goblin' && p.character.name === ROGUE.name)).toMatchObject({ creatureSees: true, characterSees: false });
  });

  step('initiative: the DM rolls for the creatures, each player their own way', async () => {
    const all = [bram.tokenId, halda.tokenId, pip.tokenId, ilvane.tokenId, ids.goblin, ids.archer, ids.ogre];
    for (const tokenId of all) gm.say('initiative.add', { tokenId, mapId: table.mapId });
    await gm.hears<{ combatants: unknown[] }>('initiative.state', (s) => s.combatants.length === 7);
    table.dice([14, 20], [9, 20]);
    // One roll for the two goblins (Dexterity +2), one for the ogre (-1).
    expect(await gm.must('initiative.rollGroup', { mapId: table.mapId, tokenIds: [ids.goblin, ids.archer, ids.ogre] })).toMatchObject({ rolls: [{ tokenIds: [ids.goblin, ids.archer], value: 16 }, { tokenIds: [ids.ogre], value: 8 }] });
    table.dice([6, 20]);
    halda.say('initiative.roll', { tokenId: halda.tokenId, mapId: table.mapId, expression: '1d20', characterName: CLERIC.name });
    await gm.hears<{ combatants: Array<{ tokenId: string; initiative: number | null }> }>('initiative.state', (s) => s.combatants.some((c) => c.tokenId === halda.tokenId && c.initiative !== null));
    table.dice([12, 20]);
    ilvane.say('initiative.roll', { tokenId: ilvane.tokenId, mapId: table.mapId, expression: '1d20+3', characterName: WIZARD.name });
    await gm.hears<{ combatants: Array<{ tokenId: string; initiative: number | null }> }>('initiative.state', (s) => s.combatants.some((c) => c.tokenId === ilvane.tokenId && c.initiative !== null));
    table.noDice();
    pip.say('initiative.roll', { tokenId: pip.tokenId, mapId: table.mapId, characterName: ROGUE.name, typed: { total: 21 } });
    bram.say('initiative.roll', { tokenId: bram.tokenId, mapId: table.mapId, typed: { total: 10 } });
    await until(() => (gm.last<{ combatants: Array<{ initiative: number | null }> }>('initiative.state')?.combatants ?? []).every((c) => c.initiative !== null), 'everybody in the order');
    // The ogre makes no secret of itself: who could notice it is not surprised (SRD 5.1, Surprise).
    expect(await gm.must('surprise.suggest', {})).toMatchObject({ surprised: [], unknown: [] });
    const order = (seat: Seat) => (seat.last<Fight>('initiative.state') ?? seat.past.filter(([e]) => e === 'initiative.state').at(-1)![1] as Fight).combatants.map((c) => [c.name, c.initiative]);
    await table.barrier();
    expect(order(gm)).toEqual([[ROGUE.name, 21], ['Goblin', 16], ['Goblin archer', 16], [WIZARD.name, 15], ['Bram Oakfist', 10], ['Ogre', 8], [CLERIC.name, 6]]);
    for (const seat of table.players) expect(order(seat)).toEqual([[ROGUE.name, 21], [WIZARD.name, 15], ['Bram Oakfist', 10], [CLERIC.name, 6]]);
    await table.check('the order');
  });

  step('round 1: Pip hides with the bonus action, a goblin comes out and strikes him', async () => {
    gm.say('initiative.start', { surprised: [] });
    await turnOf(pip.tokenId);
    // Cunning Action: Hide as a bonus action, the d20 thrown at the table: 9 + Dexterity 3 + twice the proficiency.
    await pip.must('economy.use', { tokenId: pip.tokenId, action: 'hide', slot: 'bonus', dice: 'hand' });
    expect(await pip.must('stealth.roll', { tokenId: pip.tokenId, typed: { total: 16 } })).toMatchObject({ total: 16 });
    await endTurn(pip, pip.tokenId);
    await turnOf(ids.goblin);
    await show(ids.goblin, 'the goblin');
    move(gm, ids.goblin, [13, 5], [12, 6]);
    await standsAt(ids.goblin, 12, 6);
    table.dice([15, 20], [4, 6]);
    const strike = await creatureAttack(ids.goblin, pip.tokenId, 4, 'Scimitar', '1d6 + 2', 'slashing');
    table.noDice();
    // 15 + 4 against Armor Class 14; 4 + 2 slashing.
    expect(strike).toMatchObject({ roll: { total: 19 }, targets: [{ outcome: 'hit', damage: { amount: 6, applied: false } }] });
    await gm.must('combat.apply', { eventId: strike.id });
    await hitPointsAre(pip, 15);

    // Nimble Escape is not used: as it walks off, Pip may strike. He rolls it on the table: 11 + 5 against Armor Class 15.
    move(gm, ids.goblin, [13, 5]);
    await standsAt(ids.goblin, 13, 5);
    const offer = await pip.hears<Offer>('reaction.offer');
    expect(offer).toMatchObject({ kind: 'opportunityAttack', text: 'Goblin leaves your reach.' });
    await pip.must('reaction.resolve', { id: offer.id, choice: 'use' });
    const eventId = await throws(pip, attackOf(pip.tokenId, ids.goblin, 5, 'Shortsword', '1d6+3', 'piercing'), [11], [2]);
    // 16 hits; a 2 on the d6 and Dexterity 3. The DM lets it count.
    expect(eventOf(gm, eventId)).toMatchObject({ roll: { total: 16 }, targets: [{ outcome: 'hit', damage: { amount: 5 } }] });
    await accept(eventId);
    expect((await stored(ids.goblin)).hp).toMatchObject({ current: 2 });
    await table.check('round 1: the goblin');
    await endTurn(gm, ids.goblin);
  });

  step('round 1: the archer misses Bram, Ilvane burns the goblin down, Bram dodges', async () => {
    await turnOf(ids.archer);
    await show(ids.archer, 'the archer');
    // Out of the dark, unseen by Bram: advantage (SRD 5.1, Unseen Attackers and Targets), 13 and 9.
    table.dice([13, 20], [9, 20], [3, 6]);
    const shot = await creatureAttack(ids.archer, bram.tokenId, 4, 'Shortbow', '1d6 + 2', 'piercing', { weaponAttack: { range: 80 } });
    // 17 misses the 18 on Bram's paper sheet. The app has no Armor Class for him, says neither hit nor miss and leaves it to the DM.
    expect(shot).toMatchObject({ roll: { total: 17, mode: 'advantage' }, targets: [{ ac: null, outcome: null, damage: { amount: 5, applied: false } }] });
    expect((await stored(bram.tokenId)).hp).toMatchObject({ current: 24 });
    await endTurn(gm, ids.archer);

    await turnOf(ilvane.tokenId);
    move(ilvane, ilvane.tokenId, [6, 7], [7, 7], [8, 7], [9, 7], [10, 7]);
    await standsAt(ilvane.tokenId, 10, 7);
    // Darkvision shows him the goblin beyond the door. Five squares of his thirty feet are walked.
    expect(await sees(ilvane)).toEqual(['Bram Oakfist', 'Goblin', 'Ilvane', 'Pip Underhedge', 'Sister Halda']);
    await gm.hears<Fight>('initiative.state', (f) => f.combatants.some((c) => c.tokenId === ilvane.tokenId && c.economy?.movementFt === 25));
    // Intelligence 3 and proficiency 2: 12 + 5 hits Armor Class 15. Fire Bolt deals 1d10.
    table.dice([12, 20], [6, 10]);
    const bolt = await ilvane.must('combat.request', { kind: 'attack', mapId: table.mapId, actorTokenId: ilvane.tokenId, targetTokenId: ids.goblin, requestId: randomUUID(), roll: { expression: '1d20+5' }, damage: { expression: '1d10', parts: [{ expression: '1d10', type: 'fire' }] }, spell: spell('Fire Bolt') });
    await table.barrier();
    expect(eventOf(gm, bolt.eventId!)).toMatchObject({ roll: { total: 17 }, targets: [{ outcome: 'hit', damage: { amount: 6 } }] });
    await accept(bolt.eventId!);
    expect((await stored(ids.goblin)).hp).toMatchObject({ current: 0 });
    await endTurn(ilvane, ilvane.tokenId);

    await turnOf(bram.tokenId);
    move(bram, bram.tokenId, [9, 5], [10, 6]);
    await standsAt(bram.tokenId, 10, 6);
    await bram.must('economy.use', { tokenId: bram.tokenId, action: 'dodge' });
    await table.check('round 1: the players');
    await endTurn(bram, bram.tokenId);
  });

  step('round 1: the ogre fells Pip; Halda blesses three', async () => {
    await turnOf(ids.ogre);
    await show(ids.ogre, 'the ogre');
    move(gm, ids.ogre, [17, 6], [16, 6], [15, 6], [14, 6], [13, 6], [12, 6], [11, 7]);
    await standsAt(ids.ogre, 11, 7);
    table.dice([16, 20], [5, 8], [6, 8]);
    const blow = await creatureAttack(ids.ogre, pip.tokenId, 6, 'Greatclub', '2d8 + 4', 'bludgeoning');
    // 5 + 6 + 4 takes all of Pip's 15, and nothing is left over: he is dying, not dead.
    expect(blow).toMatchObject({ roll: { total: 22 }, targets: [{ outcome: 'hit', damage: { amount: 15 } }] });
    await accept(blow.id);
    await hitPointsAre(pip, 0);
    await until(async () => (await stored(pip.tokenId)).conditions.includes('Unconscious'), 'Pip to fall unconscious');
    expect((await sheet(pip)).data).toMatchObject({ conditions: ['prone', 'unconscious'], deathSaves: { successes: 0, failures: 0 } });
    await endTurn(gm, ids.ogre);

    await turnOf(halda.tokenId);
    move(halda, halda.tokenId, [4, 6], [5, 7], [6, 7], [7, 7], [8, 7]);
    await standsAt(halda.tokenId, 8, 7);
    const bless = await halda.must('combat.request', { kind: 'effect', mapId: table.mapId, actorTokenId: halda.tokenId, targetTokenIds: [halda.tokenId, ilvane.tokenId, bram.tokenId], requestId: randomUUID(), spell: spell('Bless', 1) });
    await spendSlot(halda, 1, { spell: 'Bless', duration: 'Concentration, up to 1 minute' });
    await accept(bless.eventId!);
    const blessed = await halda.hears<{ effects: Array<{ pending: boolean; effect: { name: string } }> }>('effects.state', (e) => e.effects.filter((x) => x.effect.name === 'Bless' && !x.pending).length === 3);
    expect(blessed).toBeDefined();
    await table.check('round 1: the end');
    await endTurn(halda, halda.tokenId);
  });

  step('round 2: Pip throws a death save; the archer hits Halda, who keeps Bless up', async () => {
    await turnOf(pip.tokenId);
    expect(gm.last<Fight>('initiative.state')!.round).toBe(2);
    await pip.hears('deathSave.prompt', (p) => p.characterId === pip.characterId);
    // 10 or higher is a success (SRD 5.1, Death Saving Throws).
    pip.say('deathSave.roll', { characterId: pip.characterId, result: 12 });
    await until(async () => (await sheet(pip)).data.deathSaves.successes === 1, 'one success');
    await endTurn(pip, pip.tokenId);

    // The dead goblin keeps its place in the order: the DM passes its turn by hand.
    await turnOf(ids.goblin);
    await endTurn(gm, ids.goblin);
    await turnOf(ids.archer);
    move(gm, ids.archer, [15, 7], [14, 6], [14, 5]);
    await standsAt(ids.archer, 14, 5);
    table.dice([18, 20], [3, 6]);
    const shot = await creatureAttack(ids.archer, halda.tokenId, 4, 'Shortbow', '1d6 + 2', 'piercing', { weaponAttack: { range: 80 } });
    expect(shot).toMatchObject({ roll: { total: 22 }, targets: [{ outcome: 'hit', damage: { amount: 5 } }] });
    await accept(shot.id);
    await hitPointsAre(halda, 22);
    expect((await sheet(halda)).data.concentration).toMatchObject({ spell: 'Bless', pendingSaves: [{ dc: 10, damage: 5 }] });
    // DC 10, for half of 5 is less. 6 + Constitution 2 + 3 from Bless is enough.
    table.dice([6, 20], [3, 4]);
    halda.say('concentration.roll', { characterId: halda.characterId, mode: 'normal', tokenId: halda.tokenId, mapId: table.mapId });
    expect(await halda.hears('concentration.result')).toMatchObject({ total: 11, passed: true, ended: false });
    expect((await sheet(halda)).data.concentration).toMatchObject({ spell: 'Bless' });
    await table.check('round 2: the archer');
    await endTurn(gm, ids.archer);
  });

  step('round 2: Ilvane loses the connection in the middle of his turn, comes back to it and burns the ogre past his friend', async () => {
    await turnOf(ilvane.tokenId);
    ilvane.socket.disconnect();
    await gm.hears<{ onlineUserIds: string[] }>('presence.state', (p) => p === gm.last('presence.state') && !p.onlineUserIds.includes(ilvane.userId));
    const from = ilvane.heard.length;
    await ilvane.sitDown();
    const back = await until(() => ilvane.heard.slice(from).filter(([e]) => e === 'initiative.state').at(-1)?.[1] as Fight | undefined, 'the fight as it stands');
    expect(back).toMatchObject({ active: true, round: 2, currentTokenId: ilvane.tokenId });
    // Burning Hands, a cone of 15 feet; Sculpt Spells keeps the fallen Pip out of it. 3d6: 4 + 5 + 6. The ogre's Dexterity save: 8 - 1 against DC 13.
    table.dice([4, 6], [5, 6], [6, 6], [8, 20]);
    const hands = await ilvane.must('combat.request', {
      kind: 'save', mapId: table.mapId, actorTokenId: ilvane.tokenId, targetTokenIds: [ids.ogre, pip.tokenId], requestId: randomUUID(), ability: 'dex',
      area: { shape: 'cone', anchorX: 10.5 * SQUARE, anchorY: 7.5 * SQUARE, angle: Math.atan2(-1, 2), sizeFt: 15 }, damage: { expression: '3d6', parts: [{ expression: '3d6', type: 'fire' }] },
      spell: spell('Burning Hands', 1), casting: { sculpt: [pip.tokenId] },
    });
    await spendSlot(ilvane, 1);
    await table.barrier();
    const burnt = eventOf(gm, hands.eventId!)!;
    expect(burnt.targets.map((t) => [t.creature?.name, t.outcome, t.damage?.amount])).toEqual([['Ogre', 'fail', 15], [ROGUE.name, 'success', undefined]]);
    await accept(hands.eventId!);
    expect((await stored(ids.ogre)).hp).toMatchObject({ current: 44 });
    await table.check('round 2: Ilvane');
    await endTurn(ilvane, ilvane.tokenId);
  });

  step('round 2: Bram scores a critical hit by his own count, the ogre beats the fallen Pip, Halda calls him back', async () => {
    await turnOf(bram.tokenId);
    // A 19 is a critical hit for a Champion (Improved Critical). He throws everything on the table and says it; the DM enters 2d8 + 5 with the Dueling style, 7 + 4 + 5.
    await bram.must('dice.roll', { expression: '24', purpose: 'Longsword Attack (typed)', kind: 'attack', characterName: 'Bram Oakfist', tokenId: bram.tokenId, mapId: table.mapId });
    await bram.must('chat.message', { content: 'A 19 on the die, that is a critical: 16 slashing.', type: 'PLAYER' });
    expect(await gm.must('token.damage', { mapId: table.mapId, tokenId: ids.ogre, parts: [{ amount: 16, type: 'slashing' }], attack: true })).toMatchObject({ ok: true });
    expect((await stored(ids.ogre)).hp).toMatchObject({ current: 28 });
    await table.check('round 2: Bram');
    await endTurn(bram, bram.tokenId);

    await turnOf(ids.ogre);
    // An attack from within 5 feet on an unconscious creature has advantage and is a critical hit (SRD 5.1, Unconscious): 4d8 + 4 = 2 + 3 + 2 + 3 + 4.
    table.dice([12, 20], [9, 20], [2, 8], [3, 8], [2, 8], [3, 8]);
    const blow = await creatureAttack(ids.ogre, pip.tokenId, 6, 'Greatclub', '2d8 + 4', 'bludgeoning', { roll: { expression: '2d20kh1+6' }, autoCrit: true });
    expect(blow).toMatchObject({ roll: { total: 18, mode: 'advantage' }, targets: [{ outcome: 'hit', critical: true, damage: { amount: 14 } }] });
    await accept(blow.id);
    // Damage at 0 hit points from a critical hit is two failures; 14 is less than Pip's maximum of 21, so he lives.
    await until(async () => (await sheet(pip)).data.deathSaves.failures > 0, 'the failures');
    expect((await sheet(pip)).data.deathSaves).toEqual({ successes: 1, failures: 2 });
    await table.check('round 2: the ogre');
    await endTurn(gm, ids.ogre);

    await turnOf(halda.tokenId);
    // 1d4 + Wisdom 3, and 2 + the slot's level from Disciple of Life: 4 + 3 + 3.
    table.dice([4, 4]);
    const word = await halda.must('combat.request', { kind: 'heal', mapId: table.mapId, actorTokenId: halda.tokenId, targetTokenIds: [pip.tokenId], requestId: randomUUID(), heal: { expression: '1d4+3+3' }, spell: spell('Healing Word', 1) });
    await spendSlot(halda, 1);
    await table.barrier();
    expect(eventOf(gm, word.eventId!)).toMatchObject({ targets: [{ heal: { amount: 10 } }] });
    await accept(word.eventId!);
    await hitPointsAre(pip, 10);
    expect((await sheet(pip)).data).toMatchObject({ conditions: ['prone'], deathSaves: { successes: 0, failures: 0 } });
    // After a spell cast as a bonus action only a cantrip with a casting time of 1 action (SRD 5.1, Bonus Action). Dexterity 5 - 1 against 13; 1d8 = 7.
    table.dice([7, 8], [5, 20]);
    const flame = await halda.must('combat.request', { kind: 'save', mapId: table.mapId, actorTokenId: halda.tokenId, targetTokenIds: [ids.ogre], requestId: randomUUID(), ability: 'dex', damage: { expression: '1d8', parts: [{ expression: '1d8', type: 'radiant' }] }, spell: spell('Sacred Flame') });
    await table.barrier();
    expect(eventOf(gm, flame.eventId!)).toMatchObject({ targets: [{ roll: { total: 4 }, outcome: 'fail', damage: { amount: 7 } }] });
    await accept(flame.eventId!);
    expect((await stored(ids.ogre)).hp).toMatchObject({ current: 21 });
    await table.check('round 2: Halda');
    await endTurn(halda, halda.tokenId);
  });

  step("round 3: the DM's page is loaded again and has the fight as it was; Pip stands up and stabs", async () => {
    await turnOf(pip.tokenId);
    const before = gm.last<Fight>('initiative.state')!;
    gm.socket.disconnect();
    await pip.hears<{ onlineUserIds: string[] }>('presence.state', (p) => !p.onlineUserIds.includes(gm.userId));
    const from = gm.heard.length;
    await gm.sitDown();
    const again = await until(() => gm.heard.slice(from).filter(([e]) => e === 'initiative.state').at(-1)?.[1] as Fight | undefined, 'the order after the reload');
    expect(again).toEqual(before);

    // Half the speed (SRD 5.1, Being Prone): 12 of a halfling's 25 feet, rounded down.
    expect(await pip.must('economy.use', { tokenId: pip.tokenId, action: 'standUp' })).toMatchObject({ economy: { action: false, movementFt: 12 } });
    await until(async () => (await sheet(pip)).data.conditions.length === 0, 'Pip to stand');
    // Bram stands within 5 feet of the ogre, so Sneak Attack counts: 2d6 at 3rd level.
    const stab = await throws(pip, attackOf(pip.tokenId, ids.ogre, 5, 'Shortsword', '1d6+3', 'piercing'), [13], [4, 7], [{ name: 'Sneak Attack', expression: '2d6', type: 'piercing' }]);
    expect(eventOf(gm, stab)).toMatchObject({ roll: { total: 18 }, targets: [{ outcome: 'hit', damage: { amount: 14 } }] });
    await accept(stab);
    expect((await stored(ids.ogre)).hp).toMatchObject({ current: 7 });
    await table.check('round 3: Pip');
    await endTurn(pip, pip.tokenId);
  });

  step('round 3: Ilvane raises Shield against the archer and his Magic Missile ends the ogre', async () => {
    await turnOf(ids.goblin);
    await endTurn(gm, ids.goblin);
    await turnOf(ids.archer);
    table.dice([13, 20], [4, 6]);
    const { eventId } = await gm.must('combat.request', attackOf(ids.archer, ilvane.tokenId, 4, 'Shortbow', '1d6 + 2', 'piercing', { weaponAttack: { range: 80 } }));
    const offer = await ilvane.hears<Offer & { eventId?: string; options?: Array<{ key: string; name: string; slotLevels?: number[] }> }>('reaction.offer', (o) => o.kind === 'event');
    expect(offer).toMatchObject({ options: [{ name: 'Shield', slotLevels: [1, 2] }] });
    await ilvane.must('reaction.resolve', { id: offer.id, choice: 'use', option: offer.options![0].key, slotLevel: 1 });
    // 17 hits Armor Class 13 and misses 18.
    const missed = await gm.hears<Event>('combat.event', (e) => e.id === eventId && e.targets[0].outcome === 'miss');
    expect(missed).toMatchObject({ roll: { total: 17 }, targets: [{ ac: 18 }] });
    expect((await sheet(ilvane)).data.spellcasting.slots['1']).toEqual({ total: 4, expended: 2 });
    await table.check('round 3: the archer');
    await endTurn(gm, ids.archer);

    await turnOf(ilvane.tokenId);
    // Three darts of 1d4 + 1, all at the ogre: no attack roll, no save. 2 + 1 + 2 + 3.
    const cast = await ilvane.must('combat.request', { kind: 'cast', mapId: table.mapId, actorTokenId: ilvane.tokenId, targetTokenIds: [ids.ogre], requestId: randomUUID(), spell: spell('Magic Missile', 1) });
    await spendSlot(ilvane, 1);
    table.dice([2, 4], [1, 4], [2, 4]);
    const darts = await ilvane.must('dice.roll', { expression: '3d4+3', kind: 'damage', purpose: 'Magic Missile Damage', characterName: WIZARD.name, tokenId: ilvane.tokenId, mapId: table.mapId, sheetId: ilvane.characterId, castEventId: cast.eventId, damageParts: [{ expression: '3d4+3', type: 'force' }] });
    await table.barrier();
    expect(gm.last('dice.rolled', (r) => r.id === darts.id)).toMatchObject({ result: 8, combatEventId: cast.eventId });
    await gm.must('token.damage', { mapId: table.mapId, tokenId: ids.ogre, parts: [{ amount: 8, type: 'force' }], magical: true, spell: true, attackerCharacterId: ilvane.characterId });
    expect((await stored(ids.ogre)).hp).toMatchObject({ current: 0 });
    await table.check('round 3: Ilvane');
    await endTurn(ilvane, ilvane.tokenId);
  });

  step('round 3: Halda lets go of Bless to hold the archer; round 4: Pip finishes it, and the fight is over', async () => {
    await turnOf(bram.tokenId);
    await endTurn(bram, bram.tokenId);
    await turnOf(ids.ogre);
    await endTurn(gm, ids.ogre);
    await turnOf(halda.tokenId);
    // Wisdom 9 - 1 against DC 13. Concentration on Bless ends as the new spell begins (SRD 5.1, Concentration).
    table.dice([9, 20]);
    const hold = await halda.must('combat.request', { kind: 'save', mapId: table.mapId, actorTokenId: halda.tokenId, targetTokenIds: [ids.archer], requestId: randomUUID(), ability: 'wis', spell: spell('Hold Person', 2) });
    await spendSlot(halda, 2, { spell: 'Hold Person', duration: 'Concentration, up to 1 minute' });
    await table.barrier();
    expect(eventOf(gm, hold.eventId!)).toMatchObject({ targets: [{ roll: { total: 8 }, outcome: 'fail' }] });
    await accept(hold.eventId!);
    await until(async () => (await stored(ids.archer)).conditions.includes('Paralyzed'), 'the archer to be held');
    await table.barrier();
    expect(gm.last<{ effects: Array<{ effect: { name: string } }> }>('effects.state')!.effects.map((e) => e.effect.name)).toEqual(['Hold Person']);
    await table.check('round 3: Halda');
    await endTurn(halda, halda.tokenId);

    await turnOf(pip.tokenId);
    // In line with the door: the torch of a friend lights nothing for him while that friend is out of his sight.
    move(pip, pip.tokenId, [12, 6], [13, 6]);
    await standsAt(pip.tokenId, 13, 6);
    // Paralyzed: advantage, and a hit from within 5 feet is a critical hit. 2d6 + 3 and 4d6 of Sneak Attack.
    const end = await throws(pip, { ...attackOf(pip.tokenId, ids.archer, 5, 'Shortsword', '1d6+3', 'piercing'), roll: { expression: '2d20kh1+5' }, autoCrit: true }, [6, 14], [5, 13], [{ name: 'Sneak Attack', expression: '2d6', type: 'piercing' }]);
    expect(eventOf(gm, end)).toMatchObject({ roll: { total: 19 }, targets: [{ outcome: 'hit', critical: true, damage: { amount: 21 } }] });
    await accept(end);
    expect((await stored(ids.archer)).hp).toMatchObject({ current: 0 });
    gm.say('initiative.end');
    for (const seat of table.players) await seat.hears<Fight>('initiative.state', (f) => !f.active && f === seat.last('initiative.state'));
    await table.check('after the fight');
  });
});

describe('5. after the fight', () => {
  step('the secret door opens on a skeleton, and Halda turns it', async () => {
    move(halda, halda.tokenId, [7, 8], [6, 8], [5, 9]);
    await standsAt(halda.tokenId, 5, 9);
    const door = (await mapOf(halda)).wallSegments!.find((w) => w.id === doors.secret)!;
    table.reveal('the skeleton');
    halda.say('wall:update', { mapId: table.mapId, segment: { ...door, type: 'door-open' } });
    await until(async () => (await sees(halda)).includes('Skeleton'), 'Halda to see the skeleton');
    await halda.must('undead.turn', { mapId: table.mapId, tokenId: halda.tokenId });
    const card = await gm.hears<{ id: string }>('undead.turn.card');
    expect(card).toMatchObject({ dc: 13, targets: [{ name: 'Skeleton', destroyedOnFail: false }] });
    // Wisdom 11 - 1 against DC 13. Destroy Undead comes at 5th level: it is turned, not destroyed.
    table.dice([11, 20]);
    await gm.must('undead.turn.resolve', { id: card.id, choice: 'resolve' });
    expect(await halda.hears('undead.turned')).toMatchObject({ results: [{ tokenId: ids.skeleton, outcome: 'turned' }] });
    await saveSheet(halda, (data) => ({ featuresAndTraits: withUses(data, 'Channel Divinity', 1) }));
    await table.check('the skeleton');
  });

  step('treasure and coins: the DM hands them out', async () => {
    const given = await gm.campaign<{ characterIds: string[] }>('post', '/loot/give', { requestId: randomUUID(), gives: [
      { characterId: pip.characterId, coins: { gp: 12, sp: 7 }, items: [{ name: 'Silver ring', quantity: 1, value: 25 }] },
      { characterId: halda.characterId, coins: { gp: 12 } }, { characterId: ilvane.characterId, coins: { gp: 12, cp: 30 }, items: [{ name: 'Potion of Healing', quantity: 1, value: 50 }] },
    ] });
    expect(given.characterIds).toHaveLength(3);
    expect((await sheet(pip)).data.currency).toEqual({ cp: 0, sp: 7, ep: 0, gp: 27, pp: 0 });
    expect((await sheet(pip)).data.inventory.at(-1)).toMatchObject({ name: 'Silver ring', value: 25 });
    expect((await sheet(halda)).data.currency).toMatchObject({ gp: 27 });
    expect((await sheet(ilvane)).data.currency).toMatchObject({ gp: 22, cp: 30 });
    await table.check('the treasure');
  });

  step('a short rest: a card for each sheet, Hit Dice, what comes back', async () => {
    expect(await gm.must('time.pass', { rest: 'short' })).toMatchObject({ offered: 3 });
    for (const seat of [halda, pip, ilvane]) await seat.hears('rest.offer');
    expect(bram.of('rest.offer')).toEqual([]);
    // Pip spends a d8 in the app: 5 + Constitution 1.
    table.dice([5, 8]);
    await pip.must('character.hitdice.spend', { characterId: pip.characterId, index: 0, heal: true, roll: { characterName: ROGUE.name, tokenId: pip.tokenId, mapId: table.mapId } });
    table.noDice();
    expect((await sheet(pip)).data).toMatchObject({ hp: { current: 16 }, hitDice: [{ remaining: 2 }] });
    await takeRest(pip, 'short', () => ({}));
    await takeRest(halda, 'short', (data) => ({ featuresAndTraits: withUses(data, 'Channel Divinity', 0) }));
    // Arcane Recovery: once a day, slots of half his level, rounded up: two levels of them.
    await takeRest(ilvane, 'short', (data) => ({ featuresAndTraits: withUses(data, 'Arcane Recovery', 1), spellcasting: withSlots(data, { 1: -2 }) }));
    expect((await sheet(ilvane)).data.spellcasting.slots['1']).toEqual({ total: 4, expended: 1 });
    for (const seat of [halda, pip, ilvane]) await seat.hears('rest.over');
    // The card is one rest: answered, it is gone.
    const { data, updatedAt } = await sheet(pip);
    expect((await pip.agent.put(`/api/characters/${pip.characterId}`).send({ data, updatedAt, rest: 'short', restOffer: pip.last<{ offerId: string }>('rest.offer')!.offerId })).status).toBe(410);
    await table.check('the short rest');
  });

  step('a long rest: hit points, slots, and half the Hit Dice; a second one the same day asks first', async () => {
    await gm.must('time.pass', { rest: 'long' });
    for (const [seat, hero] of [[halda, CLERIC], [pip, ROGUE], [ilvane, WIZARD]] as const) {
      await seat.hears('rest.offer', (o) => o.rest === 'long');
      await takeRest(seat, 'long', (data) => ({
        longRest: { minutes: 0 }, hp: { ...data.hp, current: data.hp.maximum }, hitDice: [{ ...data.hitDice[0], remaining: Math.min(3, data.hitDice[0].remaining + 1) }],
        ...(data.spellcasting && { spellcasting: withSlots(data, { 1: -4, 2: -2 }) }), featuresAndTraits: withUses({ featuresAndTraits: withUses(data, 'Arcane Recovery', 0) }, 'Channel Divinity', 0),
      }));
      const now = (await sheet(seat)).data;
      expect(now).toMatchObject({ hp: { current: hero.hp[2], maximum: hero.hp[2] }, hitDice: [{ remaining: 3 }] });
      if (now.spellcasting) expect([now.spellcasting.slots['1'], now.spellcasting.slots['2']]).toEqual([{ total: 4, expended: 0 }, { total: 2, expended: 0 }]);
    }
    // An hour later nobody benefits from another one: the DM is asked, and lets it be.
    await gm.must('time.pass', { minutes: 60 });
    const again = await gm.ask('time.pass', { rest: 'long' });
    expect(again).toMatchObject({ ok: false, anyway: true });
    expect(again.error).toContain('One long rest in 24 hours');
    await table.check('the long rest');
  });
});

describe('6. the next place, and the next evening', () => {
  step('a second scene is prepared unseen, and the party goes there', async () => {
    table.hide('the second scene', /Moonlit Road/);
    const house = table.mapId;
    const { map } = await gm.campaign<{ map: { id: string } }>('post', '/maps', { name: 'Moonlit Road', imageUrl: await upload('MAP', 'Road'), width: 30, height: 20, gridSize: SQUARE });
    await table.check('the road is being prepared');
    await gm.campaign('post', `/maps/${house}/tokens/move`, { tokenIds: table.players.map((s) => s.tokenId), targetMapId: map.id });
    table.reveal('the second scene');
    await gm.campaign('put', `/maps/${map.id}/set-current`);
    table.mapId = map.id;
    for (const seat of table.players) await seat.hears<{ mapId: string }>('map.changed', (m) => m.mapId === map.id);
    for (const seat of table.players) {
      expect(await sees(seat)).toEqual(['Bram Oakfist', 'Ilvane', 'Pip Underhedge', 'Sister Halda']);
      expect((await seat.agent.get(`/api/campaigns/${table.campaignId}/maps/${house}`)).status).toBe(404);
    }
    expect((await stored(bram.tokenId)).hp).toMatchObject({ current: 24 });
    move(pip, pip.tokenId, [5, 10]);
    await until(async () => (await stored(pip.tokenId)).position.x === 5, 'Pip to walk on the road');
    await table.check('on the road');
  });

  step('the session ends, nobody moves, and the next one starts where it stopped', async () => {
    await gm.campaign('put', `/sessions/${sessionId}/end`, { notes: 'The old house is cleared.', saveState: true });
    await pip.hears('session.ended');
    const before = (await stored(pip.tokenId)).position;
    move(pip, pip.tokenId, [6, 10]);
    await until(() => refusals(pip).length > 0, 'a word on why the token waits');
    expect(new Set(refusals(pip))).toEqual(new Set(['Players cannot move tokens while the session is paused or ended.']));
    expect((await stored(pip.tokenId)).position).toEqual(before);
    // The next evening: everybody opens the page anew.
    for (const seat of table.seats) { seat.socket.disconnect(); await seat.sitDown(); }
    const { session } = await gm.campaign<{ session: { id: string; sessionNumber: number } }>('post', '/sessions');
    expect(session.sessionNumber).toBe(2);
    await pip.hears('session.started');
    for (const seat of table.players) expect(await sees(seat)).toEqual(['Bram Oakfist', 'Ilvane', 'Pip Underhedge', 'Sister Halda']);
    const past = await pip.campaign<{ sessions: Array<{ sessionNumber: number; notes?: string | null }> }>('get', '/sessions');
    expect(past.sessions.map((x) => [x.sessionNumber, x.notes ?? null])).toEqual([[2, null], [1, 'The old house is cleared.']]);
    await table.check('the second session');
  });

  step('the campaign goes into an archive and comes back from it as another', async () => {
    const archive = await gm.agent.get(`/api/campaigns/${table.campaignId}/export`).buffer(true).parse((res, done) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part));
      res.on('end', () => done(null, Buffer.concat(parts)));
    });
    expect(archive.status).toBe(200);
    expect((await pip.agent.get(`/api/campaigns/${table.campaignId}/export`)).status).toBe(403);
    const made = await gm.agent.post('/api/campaigns/import').field('campaignName', 'The Old House again').attach('file', archive.body as Buffer, 'house.mistwarden');
    expect(made.status).toBe(201);
    table.madeCampaigns.push(made.body.campaignId);
    expect(made.body).toMatchObject({ mapCount: 2, tokenCount: 8, creatureCount: 3, warnings: [], skipped: [] });
    // What the DM drew and prepared is there as it was left: the dead where they fell, the doors with their locks, the pit, the spells.
    const copy = `/api/campaigns/${made.body.campaignId}`;
    const mapsOf = async (campaign: string) => (await gm.http<{ maps: Array<{ id: string; name: string }> }>('get', `${campaign}/maps`)).maps;
    const look = async (campaign: string, name: string) => {
      const { id } = (await mapsOf(campaign)).find((m) => m.name === name)!;
      const { map } = await gm.http<PlayersMap & { map: Record<string, unknown> }>('get', `${campaign}/maps/${id}`);
      const { areas } = await gm.http<{ areas: Array<Record<string, unknown>> }>('get', `${campaign}/maps/${id}/areas`);
      return {
        size: [map.width, map.height, map.gridSize], lighting: [map.lightingEnabled, map.globalIllumination, map.explorationEnabled],
        tokens: map.tokens.map((t) => [t.name, t.position, t.hp, t.visible, t.conditions]),
        walls: map.wallSegments!.map(({ id: _id, ...w }) => w),
        areas: areas.map((a) => [a.label, a.anchorX, a.anchorY, a.sizeFt, a.fallFt, a.detectDc, a.disabled]),
      };
    };
    for (const name of ['The Old House', 'Moonlit Road']) expect(await look(copy, name)).toEqual(await look(`/api/campaigns/${table.campaignId}`, name));
    const spellNames = async (campaign: string) => (await gm.http<{ spells: Array<{ name: string }> }>('get', `${campaign}/spells?limit=100`)).spells.map((x) => x.name).sort();
    expect(await spellNames(copy)).toEqual(await spellNames(`/api/campaigns/${table.campaignId}`));
    // Nobody but the DM is in it, and no player's sheet went along.
    expect(JSON.stringify(await gm.http('get', `${copy}/characters`))).not.toContain(CLERIC.name);
  });
});

/** The DM switches a hidden creature to visible, as its menu does. */
async function show(tokenId: string, secret: string): Promise<void> {
  table.reveal(secret);
  await gm.campaign('put', `/maps/${table.mapId}/tokens/${tokenId}`, { visible: true });
}
/** The rest window confirmed from the DM's card. */
const takeRest = (seat: Seat, rest: 'short' | 'long', change: (data: SheetData) => SheetData) =>
  saveSheet(seat, change, { rest, restOffer: seat.last<{ offerId: string }>('rest.offer', (o) => (o as { rest?: string }).rest === rest)!.offerId });
