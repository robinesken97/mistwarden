// Added for Mistwarden on 2026-12-14 (C-p08).
/**
 * Movement and teleport over the socket (services/movement.ts, services/teleport.ts):
 *
 * - the feet moved on a combatant's own turn count into its economy, double in
 *   difficult terrain, and start again at its next turn;
 * - `token.teleport`: in and out of range, a wall blocking the line of sight
 *   (refused for a player, confirmed by the DM), creatures taken along,
 *   no opportunity attack and no movement, a grapple still ended, Vanish.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearOffers } from '../../services/reactions';
import { changeEconomy, clearContests, type Contest } from '../../services/turnEconomy';
import { takeTurn } from '../../services/turnCosts';
import { clearVanished, type TeleportCheck } from '../../services/teleport';
import { clearState, getState, setState, type CombatState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;

type Answer = { ok: boolean; error?: string; reason?: string; check?: TeleportCheck; moved?: boolean; contest?: Contest };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
const moved = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy?.movementFt ?? 0;
/** The order: Brann (the player's), then the cultist. */
const order = (): CombatState => ({ active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', 'player'), combatant('cultist', 'npc')] });
const start = async () => { gm.emit('initiative.start'); await sleep(250); };
const next = async () => { gm.emit('initiative.next'); await sleep(250); };
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
/** Brann at x 1, the cultist next to him at x 2, Odo (friendly) at x 0, a hidden imp at x 1 y 2, a friendly far off at x 10. */
const placeTokens = () => prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([]), difficultCells: toJson([]), tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId }), tok('cultist', 2),
  tok('odo', 0, { disposition: 'friendly' }), tok('imp', 1, { position: { x: 1, y: 2 }, disposition: 'friendly', visible: false }),
  tok('far', 10, { disposition: 'friendly' }),
]) } });
const tokenOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
/** Drop a token as the map does (token.move.end, by the DM), and wait for what follows it. Resolves with the refusal, if any. */
async function move(tokenId: string, to: { x: number; y: number }): Promise<string | null> {
  const answer = new Promise<string | null>((resolve) => {
    const moved = (e: { tokenId: string; movedBy: string | null }) => { if (e.tokenId === tokenId && e.movedBy) done(null); };
    const refused = (e: { reason: string }) => done(e.reason);
    const done = (reason: string | null) => { gm.off('token.moved', moved); gm.off('token.move.refused', refused); resolve(reason); };
    gm.on('token.moved', moved);
    gm.on('token.move.refused', refused);
  });
  gm.emit('token.move.end', { tokenId, mapId, ...to });
  const reason = await answer;
  await sleep(150);
  return reason;
}
const teleport = (socket: ClientSocket, payload: Record<string, unknown>) => call(socket, 'token.teleport', { tokenId: 'brann', mapId, spell: 'Misty Step', ...payload });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `move-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Move ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Move ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    fogEnabled: false,
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
  await placeTokens();
  clearOffers();
  clearContests();
  clearVanished();
  clearState(campaignId);
  setState(campaignId, order());
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearOffers();
  clearVanished();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('the feet moved on a turn', () => {
  it('count on the combatant\'s own turn, double in difficult terrain, and start again at its next turn', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([0, 1, 2].map((y) => ({ x: 5, y }))) } }); // no shorter round it
    await start();
    await move('brann', { x: 4, y: 1 });
    expect(moved('brann')).toBe(15);
    await move('brann', { x: 6, y: 1 });
    expect(moved('brann')).toBe(30); // 10 ft into the difficult square, 5 ft out of it
    await move('brann', { x: 6, y: 4 }); // a diagonal-free 3 squares up
    expect(moved('brann')).toBe(45); // his sheet names no speed: counted, no limit

    await next();
    await move('brann', { x: 1, y: 1 }); // the cultist's turn: Brann moved by the DM costs nothing
    expect(moved('brann')).toBe(45);
    await next();
    expect(moved('brann')).toBe(0);
  });

  it('count double through an area with difficult terrain, the same as through a painted square', async () => {
    // Mistwarden, 2026-12-14 (terrain): Web on square 3 (its centre in map pixels), the painted square at 5.
    await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([{ x: 5, y: 1 }]) } });
    const web = await prisma.mapArea.create({ data: { mapId, shape: 'cube', anchorX: 175, anchorY: 425, sizeFt: 5, label: 'Web', difficultTerrain: true } });
    try {
      await start();
      await move('brann', { x: 3, y: 1 });
      expect(moved('brann')).toBe(15); // 5, 10 into the web
      await move('brann', { x: 5, y: 1 });
      expect(moved('brann')).toBe(30); // 5, 10 into the painted square
      // Past both it goes round them.
      await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([{ x: 3, y: 1 }]) } });
      await move('brann', { x: 1, y: 1 });
      expect(moved('brann')).toBe(50);
    } finally {
      await prisma.mapArea.delete({ where: { id: web.id } });
    }
  });

  it('count nothing outside a fight', async () => {
    await move('brann', { x: 4, y: 1 });
    expect(moved('brann')).toBe(0);
  });
});

describe('token.teleport', () => {
  it('moves the token within range, provokes no opportunity attack and costs no movement', async () => {
    await start();
    const noCard = expectNoEvent(player, 'reaction.offer', 400);
    const done = await teleport(player, { to: { x: 7, y: 1 } });
    expect(done).toMatchObject({ ok: true, moved: true, check: { rangeFt: 30, distanceFt: 30, inRange: true, lineOfSight: true, takeAlongMax: 0 } });
    expect((await tokenOf('brann')).position).toEqual({ x: 7, y: 1 });
    await noCard;
    expect(moved('brann')).toBe(0);
  });

  it('differs from a walk out of the same reach, which offers the card', async () => {
    await start();
    const gmCard = waitForEvent(gm, 'reaction.offer');
    await move('brann', { x: 7, y: 1 });
    expect(await gmCard).toMatchObject({ kind: 'opportunityAttack', reactorTokenId: 'cultist', triggerTokenId: 'brann' });
  });

  it('refuses a destination out of range, with the reason', async () => {
    const out = await teleport(player, { to: { x: 8, y: 1 } });
    expect(out).toMatchObject({ ok: false, reason: 'range', check: { distanceFt: 35, inRange: false } });
    expect((await tokenOf('brann')).position).toEqual({ x: 1, y: 1 });
    expect(await teleport(player, { to: { x: 18, y: 1 }, spell: 'Dimension Door' })).toMatchObject({ ok: true });
  });

  it('checks the line of sight: a player is refused behind a wall, the DM confirms it', async () => {
    // A wall across the map at x 4 squares (200 px).
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 200, y1: 0, x2: 200, y2: 500, type: 'wall' }]) } });
    const preview = await teleport(player, { to: { x: 6, y: 1 }, preview: true });
    expect(preview).toMatchObject({ ok: true, moved: false, check: { inRange: true, lineOfSight: false } });
    expect(await teleport(player, { to: { x: 6, y: 1 }, override: true })).toMatchObject({ ok: false, reason: 'lineOfSight' });
    expect(await teleport(gm, { to: { x: 6, y: 1 } })).toMatchObject({ ok: false, reason: 'lineOfSight' });
    expect(await teleport(gm, { to: { x: 6, y: 1 }, override: true })).toMatchObject({ ok: true, moved: true });
    expect((await tokenOf('brann')).position).toEqual({ x: 6, y: 1 });
  });

  it('takes along a willing creature within 5 feet, as many as the spell allows', async () => {
    expect(await teleport(player, { to: { x: 6, y: 1 }, takeAlong: ['odo'] })).toMatchObject({ ok: false, error: 'Misty Step takes no one along' });
    expect(await teleport(player, { to: { x: 6, y: 1 }, spell: 'Dimension Door', takeAlong: ['far'] })).toMatchObject({ ok: false, error: 'far is not within 5 feet' });
    expect(await teleport(player, { to: { x: 6, y: 1 }, spell: 'Dimension Door', takeAlong: ['imp'] })).toMatchObject({ ok: false, error: 'Token not found' });
    expect(await teleport(player, { to: { x: 6, y: 1 }, spell: 'Dimension Door', takeAlong: ['cultist'] })).toMatchObject({ ok: false });
    expect(await teleport(player, { to: { x: 6, y: 1 }, spell: 'Dimension Door', takeAlong: ['odo', 'cultist'] })).toMatchObject({ ok: false, error: 'Dimension Door takes along at most 1' });
    expect(await teleport(player, { to: { x: 6, y: 1 }, spell: 'Dimension Door', takeAlong: ['odo'] })).toMatchObject({ ok: true, moved: true });
    expect((await tokenOf('odo')).position).toEqual({ x: 5, y: 1 });
    expect((await tokenOf('cultist')).position).toEqual({ x: 2, y: 1 });
  });

  it('refuses another player\'s token and an unknown spell without a range', async () => {
    expect(await call(player, 'token.teleport', { tokenId: 'cultist', mapId, spell: 'Misty Step', to: { x: 4, y: 1 } })).toMatchObject({ ok: false });
    expect(await teleport(gm, { to: { x: 4, y: 1 }, spell: 'Far Leap' })).toMatchObject({ ok: false });
    expect(await teleport(player, { to: { x: 4, y: 1 }, spell: 'Far Leap', rangeFt: 15, takeAlong: ['odo'] })).toMatchObject({ ok: false, error: 'Far Leap takes no one along' });
    expect(await teleport(gm, { to: { x: 4, y: 1 }, spell: 'Far Leap', rangeFt: 15, takeAlong: ['odo'] })).toMatchObject({ ok: true });
  });

  it('keeps a large token wholly on the map', async () => {
    const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === 'brann' ? { ...t, size: { width: 2, height: 2 } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    expect(await teleport(player, { to: { x: 4, y: 9 } })).toMatchObject({ ok: false, error: 'The destination is off the map' });
    expect(await teleport(player, { to: { x: 4, y: 6 } })).toMatchObject({ ok: true });
  });

  it('ends a grapple when the grappled creature teleports out of reach, as a walk would', async () => {
    const started = await call(gm, 'contest.start', { tokenId: 'cultist', targetTokenId: 'brann', mapId, kind: 'grapple' });
    const id = started.contest!.id;
    await call(gm, 'contest.roll', { contestId: id, side: 'attacker', skill: 'athletics', expression: '1d20+99' });
    await call(player, 'contest.roll', { contestId: id, side: 'target', skill: 'athletics', expression: '1d20-9' });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(1);
    expect(await teleport(player, { to: { x: 7, y: 1 } })).toMatchObject({ ok: true });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('Vanish hides the token until its next turn starts, in a fight only', async () => {
    expect(await teleport(player, { to: { x: 4, y: 1 }, vanish: true })).toMatchObject({ ok: false });
    await start();
    const sent = waitForEvent<{ mapData: { tokens: Array<{ id: string }> } }>(player, 'map.changed');
    expect(await teleport(player, { to: { x: 4, y: 1 }, vanish: true })).toMatchObject({ ok: true });
    expect((await tokenOf('brann')).visible).toBe(false);
    // Hidden from everyone but the DM, its own player included (the map filter sends no player a hidden token).
    expect((await sent).mapData.tokens.map((t) => t.id)).not.toContain('brann');
    await next();
    expect((await tokenOf('brann')).visible).toBe(false);
    const shown = waitForEvent(player, 'map.changed');
    await next();
    await shown;
    expect((await tokenOf('brann')).visible).toBe(true);
  });

  it('Vanish leaves a token the DM hid hidden at its next turn', async () => {
    await start();
    const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === 'brann' ? { ...t, visible: false } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    expect(await teleport(gm, { to: { x: 4, y: 1 }, vanish: true })).toMatchObject({ ok: true });
    await next();
    await next();
    expect((await tokenOf('brann')).visible).toBe(false);
  });
});

describe('a teleport by a feature', () => {
  const mist = (name: string, modifiers: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
    ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers }], ...extra });
  const FEATURES = [
    mist('Shadow Hop', [{ kind: 'teleport', feet: 30, action: 'bonus', after: { modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }], level: 3 } }], { uses: { max: 1, used: 0, recharge: 'long' } }),
    mist('Trading Places', [{ kind: 'teleport', feet: 30, action: 'action', who: 'swap' }]),
    mist('Lantern Road', [{ kind: 'teleport', feet: 60, action: 'bonus' }, { kind: 'teleport', feet: 30, action: 'action', who: 'other' }]),
    mist('Second Wind Step', [{ kind: 'teleport', feet: 30, surge: true }]),
    mist('Dusk Step', [{ kind: 'teleport', feet: 60, action: 'bonus', after: { modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['byMelee'] }], once: [{ kind: 'attack', melee: true }], turnEnd: true } }]),
  ];
  const give = (level = 5) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', level, hp: { current: 10, maximum: 10, temporary: 0 }, featuresAndTraits: FEATURES }) } });
  const hop = (socket: ClientSocket, name: string, to: number, extra: Record<string, unknown> = {}) =>
    teleport(socket, { spell: name, feature: 0, requestId: randomUUID(), to: { x: to, y: 1 }, ...extra }) as Promise<Answer & { warning?: string }>;
  const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { featuresAndTraits: Array<{ uses?: { used: number } }> }).featuresAndTraits[0].uses!.used;
  const economy = () => getState(campaignId).combatants.find((c) => c.tokenId === 'brann')!.economy!;

  beforeEach(async () => { await give(); });

  it('takes the range, the bonus action and a use from the sheet, and puts its effect on the user', async () => {
    await start();
    expect(await hop(player, 'Shadow Hop', 9, { rangeFt: 500 })).toMatchObject({ ok: false, reason: 'range' });
    expect(await hop(player, 'Shadow Hop', 7, { preview: true })).toMatchObject({ ok: true, moved: false, check: { rangeFt: 30 } });
    expect(await used()).toBe(0);
    const requestId = randomUUID();
    expect(await hop(player, 'Shadow Hop', 7, { requestId })).toMatchObject({ ok: true, moved: true });
    expect(await hop(player, 'Shadow Hop', 7, { requestId })).toMatchObject({ ok: true, repeated: true });
    expect(await used()).toBe(1);
    expect(economy().bonus).toBe(true);
    const effects = await prisma.activeEffect.findMany({ where: { campaignId } });
    expect(effects.map((e) => (e.effect as { name: string }).name)).toEqual(['Shadow Hop']);
    expect(await hop(player, 'Shadow Hop', 4)).toMatchObject({ ok: false, error: 'No uses of Shadow Hop left' });
    expect(await hop(gm, 'Shadow Hop', 4)).toMatchObject({ ok: true, warning: expect.stringContaining('No uses of Shadow Hop left') });
  });

  it('what it leaves for one roll goes with that roll, and with the turn', async () => {
    await start();
    if (getState(campaignId).currentTokenId !== 'brann') await next();
    const turn = getState(campaignId);
    setState(campaignId, { ...turn, combatants: turn.combatants.map((c) => (c.tokenId === 'brann' ? { ...c, characterId: charId } : c)) });
    expect(await hop(gm, 'Dusk Step', 4)).toMatchObject({ ok: true });
    expect((await prisma.activeEffect.findMany({ where: { campaignId } })).map((e) => e.effect)).toEqual([expect.objectContaining({ name: 'Dusk Step', once: [{ kind: 'attack', melee: true }], hooks: [{ at: 'turnEnd', of: 'target', action: { end: true } }] })]);
    await next();
    for (let i = 0; i < 60 && (await prisma.activeEffect.count({ where: { campaignId } })) > 0; i += 1) await new Promise((r) => setTimeout(r, 50));
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('puts no effect on before the level that gives it', async () => {
    await give(2);
    expect(await hop(player, 'Shadow Hop', 4)).toMatchObject({ ok: true });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('changes places with a willing creature at the destination, and with no other', async () => {
    expect(await hop(player, 'Trading Places', 2)).toMatchObject({ ok: false, error: 'cultist is not willing: the DM can swap it' });
    expect(await hop(player, 'Trading Places', 0)).toMatchObject({ ok: true, moved: true });
    expect((await tokenOf('brann')).position).toEqual({ x: 0, y: 1 });
    expect((await tokenOf('odo')).position).toEqual({ x: 1, y: 1 });
    // A creature the player is not sent is not there: nobody swaps, nothing is said.
    expect(await hop(player, 'Trading Places', 1, { to: { x: 1, y: 2 } })).toMatchObject({ ok: true });
    expect((await tokenOf('imp')).position).toEqual({ x: 1, y: 2 });
  });

  it('moves only a willing creature within 5 feet, as far as the feature reaches from it', async () => {
    const other = (takeAlong: string[], to: number) => hop(player, 'Lantern Road', to, { feature: 1, takeAlong });
    expect(await other([], 4)).toMatchObject({ ok: false, error: 'Name the creature Lantern Road moves' });
    expect(await other(['far'], 14)).toMatchObject({ ok: false, error: 'far is not within 5 feet' });
    expect(await other(['imp'], 4)).toMatchObject({ ok: false, error: 'Token not found' });
    expect(await other(['odo'], 7)).toMatchObject({ ok: false, reason: 'range' });
    expect(await other(['odo'], 6)).toMatchObject({ ok: true, moved: true });
    expect((await tokenOf('odo')).position).toEqual({ x: 6, y: 1 });
    expect((await tokenOf('brann')).position).toEqual({ x: 1, y: 1 });
  });

  it('that goes with Action Surge waits for it, once for each', async () => {
    await start();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'auto' } } });
    expect(await hop(player, 'Second Wind Step', 4)).toMatchObject({ ok: false, error: expect.stringContaining('Action Surge') });
    const fight = getState(campaignId);
    setState(campaignId, { ...fight, combatants: fight.combatants.map((c) => (c.tokenId === 'brann' ? { ...c, economy: { ...c.economy!, surged: true } } : c)) });
    expect(await hop(player, 'Second Wind Step', 4)).toMatchObject({ ok: true });
    expect(await hop(player, 'Second Wind Step', 6)).toMatchObject({ ok: false, error: expect.stringContaining('Action Surge') });
  });

  it('answers a player for a creature they are not sent as for an empty square, and moves nobody else', async () => {
    const dark = (on: boolean) => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: on, globalIllumination: !on } });
    await dark(true);
    try {
      const empty = await hop(player, 'Trading Places', 1, { to: { x: 1, y: 0 } });
      expect(empty).toMatchObject({ ok: true, moved: true });
      for (const [id, x] of [['cultist', 2], ['odo', 0]] as const) {
        await placeTokens();
        expect(await hop(player, 'Trading Places', x)).toEqual(empty);
        expect((await tokenOf(id)).position).toEqual({ x, y: 1 });
      }
      await placeTokens();
      for (const preview of [true, false]) expect(await hop(player, 'Lantern Road', 4, { feature: 1, takeAlong: ['odo'], preview })).toMatchObject({ ok: false, error: 'Token not found' });
    } finally {
      await dark(false);
    }
  });

  it('changes places with no object', async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...readTokens(map.tokens), tok('crate', 5, { type: 'object', disposition: 'friendly' })]) } });
    expect(await hop(player, 'Trading Places', 5)).toMatchObject({ ok: true, moved: true });
    expect((await tokenOf('crate')).position).toEqual({ x: 5, y: 1 });
  });

  it('when refused, gives back nothing of an earlier act with the same request id', async () => {
    await start();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'auto' } } });
    changeEconomy(campaignId, 'brann', (e) => takeTurn(e, 'seen-before', { kind: 'slot', slot: 'bonus' }, undefined).economy);
    const before = economy();
    expect(before.bonus).toBe(true);
    expect(await hop(player, 'Trading Places', 2, { requestId: 'seen-before' })).toMatchObject({ ok: false, error: 'cultist is not willing: the DM can swap it' });
    expect(economy()).toEqual(before);
  });

  it('refused for its action, leaves the surge unspent', async () => {
    const step = mist('Surge Step', [{ kind: 'teleport', feet: 30, surge: true, action: 'bonus' }]);
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', level: 5, hp: { current: 10, maximum: 10, temporary: 0 }, featuresAndTraits: [step] }) } });
    await start();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'auto' } } });
    changeEconomy(campaignId, 'brann', (e) => ({ ...e, surged: true, bonus: true }));
    expect(await hop(player, 'Surge Step', 4)).toMatchObject({ ok: false, error: expect.stringContaining('onus') });
    expect(economy().surgeStep).toBeUndefined();
  });

  it('is refused for a name the sheet gives none', async () => {
    expect(await hop(player, 'Misty Step', 4)).toMatchObject({ ok: false, error: 'Misty Step teleports nobody' });
  });
});
