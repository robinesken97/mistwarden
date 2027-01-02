// Added for Mistwarden on 2026-12-26.
/**
 * What sight gives an attack's d20 (services/stealth.ts attackSight, services/combatEvents.ts bySight): disadvantage against a
 * target the attacker does not see, advantage where the target does not see the attacker, both cancelling, by the campaign's
 * `conditionsOnRolls`; and that neither the refusal, the mode nor its reason tells a player of what the DM hides.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { clearState, freshEconomy, setState } from '../initiativeState';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, aliceId: string, campaignId: string, mapId: string, heroId: string;
let gm: ClientSocket, alice: ClientSocket;
const heard = { gm: [] as Array<[string, unknown]>, alice: [] as Array<[string, unknown]> };

const FRAME = { width: 24, height: 10, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null as string | null, characterId: null as string | null };
const hp = { current: 500, max: 500, temp: 0 };
/** The hero in the west, whose familiar sits by the goblin in the east and sees in the dark; an imp nobody but the DM knows of beside the hero. */
const tokens = () => [
  { ...base, id: 'hero', name: 'Hero', position: { x: 2, y: 4 }, type: 'player', disposition: null, controlledBy: aliceId, characterId: heroId, hp: null },
  { ...base, id: 'owl', name: 'Owl', position: { x: 21, y: 4 }, type: 'player', disposition: null, controlledBy: aliceId, sightRadius: 12, hp },
  { ...base, id: 'goblin', name: 'Goblin', position: { x: 20, y: 4 }, hp, statBlock: { ac: 10, senses: 'passive Perception 9' } },
  { ...base, id: 'imp', name: 'Imp', position: { x: 2, y: 5 }, visible: false, hp, statBlock: { ac: 10 } },
];
const DARKVISION = { statBlock: { ac: 10, senses: 'darkvision 120 ft., passive Perception 9' } };
const TORCH = { brightRadius: 3, dimRadius: 4, color: '#ffcc66', enabled: true };
const lightAt = (x: number, y: number) => { const c = tokenCentre({ position: { x, y }, size: base.size }, FRAME); return { id: `l${x}`, x: c.x, y: c.y, ...TORCH }; };
const WEST = lightAt(2, 4);
const EAST = lightAt(20, 4);
const WALL = [{ id: 'w', x1: 500, y1: 0, x2: 500, y2: 500, type: 'wall' }];

/** The map: its lights (none: its lighting is off and everything lit), its walls and what differs of the tokens. */
const scene = async ({ lights, walls = [], change = {} }: { lights?: unknown[]; walls?: unknown[]; change?: Record<string, object> }) => {
  await prisma.map.update({ where: { id: mapId }, data: {
    lightingEnabled: !!lights, globalIllumination: false, lights: toJson(lights ?? []), wallSegments: toJson(walls),
    tokens: toJson(tokens().map((t) => ({ ...t, ...change[t.id] }))),
  } });
};
const automation = (rules: object) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', ...rules } } });

type Answer = { ok: boolean; error?: string; eventId?: string };
const ask = async (event: string, payload: unknown, who = gm): Promise<Answer> => {
  const answer = await who.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return ask(event, payload, who);
};
const copy = (who: 'gm' | 'alice', id: string) => heard[who].flatMap(([e, p]) => (e === 'combat.event' && (p as CombatEvent).id === id ? [p as CombatEvent] : [])).at(-1);
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); };

const DIS = 'The attacker does not see the target: disadvantage';
const ADV = 'The target does not see the attacker: advantage';
/** One attack: the d20 it was rolled with, and why, as the GM reads it. */
async function attack(who: ClientSocket, from: string, at: string, { expression = '1d20+5', settled, ...more }: { expression?: string; settled?: true; secret?: boolean } = {}) {
  const answer = await ask('combat.request', { kind: 'attack', mapId, actorTokenId: from, targetTokenId: at, roll: { expression, ...(settled && { settled }) }, weapon: { name: 'Longbow' }, weaponAttack: { range: 150, properties: ['Ammunition'] }, ...more }, who);
  expect(answer).toMatchObject({ ok: true });
  const id = answer.eventId!;
  await until(() => !!copy('gm', id)?.roll);
  const [roll] = await prisma.diceRoll.findMany({ where: { campaignId, combatEventId: id, kind: 'attack' } });
  return { id, d20: roll.expression.replace(/\s/g, '').replace(/\+.*$/, ''), why: copy('gm', id)?.targets[0].byTraits ?? [] };
}

beforeAll(async () => {
  gmId = (await createTestUser({ email: `sight-gm-${runId}@test.mistwarden.local`, displayName: 'Sight gm' })).id;
  aliceId = (await createTestUser({ email: `sight-alice-${runId}@test.mistwarden.local`, displayName: 'Sight alice' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Sight ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  heroId = (await prisma.character.create({ data: { userId: aliceId, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Hero', level: 5, hp: { maximum: 300, current: 300, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: aliceId, campaignId, role: 'PLAYER', characterIds: [heroId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', ...FRAME, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  alice = await server.connectAndAuth(await server.loginAs(aliceId), campaignId);
  gm.onAny((event: string, payload: unknown) => { heard.gm.push([event, payload]); });
  alice.onAny((event: string, payload: unknown) => { heard.alice.push([event, payload]); });
});

afterAll(async () => {
  gm?.disconnect();
  alice?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, aliceId] } } });
});

beforeEach(async () => {
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await automation({});
  heard.gm = [];
  heard.alice = [];
});

describe('an attack and who sees whom', () => {
  it('is plain where both see each other', async () => {
    await scene({});
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '1d20', why: [] });
    await scene({ lights: [WEST, EAST] });
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '1d20', why: [] });
  });

  it('has disadvantage against a target in the dark, which another token of the player makes out', async () => {
    await scene({ lights: [WEST], change: { goblin: DARKVISION } });
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '2d20kl1', why: [DIS] });
  });

  it('has advantage out of the dark, and not on a target that sees in it', async () => {
    await scene({ lights: [EAST] });
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '2d20kh1', why: [ADV] });
    await scene({ lights: [EAST], change: { goblin: DARKVISION } });
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '1d20', why: [] });
  });

  it('has none out of the dark on one whose feature denies it, and a missed shot leaves a hidden sharp shooter hidden', async () => {
    const knack = (does: string) => [{ name: 'Test Knack', source: { kind: 'feature', name: 'Test Knack' }, modifiers: [{ kind: 'knack', does }] }];
    const row = await prisma.character.findUniqueOrThrow({ where: { id: heroId } });
    const withKnack = (does?: string) => prisma.character.update({ where: { id: heroId }, data: { data: toJson({ ...(row.data as object), stats: { dexterity: { score: 10 } }, skills: { stealth: { proficient: false } }, ...(does && { activeEffects: knack(does) }) }) } });
    try {
      await scene({ lights: [WEST] });
      expect(await attack(gm, 'goblin', 'hero')).toMatchObject({ d20: '2d20kh1' });
      await withKnack('noUnseenAdvantage');
      expect(await attack(gm, 'goblin', 'hero')).toMatchObject({ d20: '1d20', why: [] });
      await scene({ change: { goblin: { statBlock: { ac: 30 } } } });
      for (const [does, stays] of [[undefined, false], ['missKeepsHidden', true]] as const) {
        await withKnack(does);
        expect(await ask('stealth.roll', { tokenId: 'hero' }, alice)).toMatchObject({ ok: true });
        await attack(alice, 'hero', 'goblin', { expression: '1d1+1' });
        await new Promise((r) => setTimeout(r, 300));
        const { hidden } = await ask('stealth.compare', {}) as unknown as { hidden: Array<{ tokenId: string }> };
        expect(hidden.map((h) => h.tokenId)).toEqual(stays ? ['hero'] : []);
      }
    } finally { await prisma.character.update({ where: { id: heroId }, data: { data: toJson(row.data as object) } }); }
  });

  it('cancels where neither sees the other: behind a wall, on a map without lighting too', async () => {
    await scene({ walls: WALL });
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '1d20', why: [DIS, ADV] });
    // Whatever the page had counted: one of each is enough.
    expect(await attack(alice, 'hero', 'goblin', { expression: '2d20kh1+5' })).toMatchObject({ d20: '1d20' });
  });

  it('counts once with what the page counted, and leaves a d20 its roller settled', async () => {
    await scene({ lights: [EAST] });
    expect(await attack(alice, 'hero', 'goblin', { expression: '2d20kh1+5' })).toMatchObject({ d20: '2d20kh1' });
    expect(await attack(alice, 'hero', 'goblin', { expression: '2d20kl1+5' })).toMatchObject({ d20: '1d20' });
    expect(await attack(alice, 'hero', 'goblin', { settled: true })).toMatchObject({ d20: '1d20', why: [] });
  });

  it.each(['suggest', 'manual'])('is left to the page where the campaign does not count conditions by itself (%s)', async (conditionsOnRolls) => {
    await automation({ conditionsOnRolls });
    await scene({ lights: [EAST] });
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '1d20', why: [] });
  });

  it('holds for the DM\'s creatures', async () => {
    await scene({ lights: [WEST], change: { goblin: DARKVISION } });
    expect(await attack(gm, 'goblin', 'hero')).toMatchObject({ d20: '2d20kh1', why: [ADV] });
    await scene({ lights: [EAST] });
    expect(await attack(gm, 'goblin', 'hero')).toMatchObject({ d20: '2d20kl1', why: [DIS] });
  });
});

describe('what the DM hides', () => {
  it('a hidden light and an area for the DM alone change nothing in a player\'s attack', async () => {
    // The imp's torch lights the hero: only the DM knows, so the goblin is taken not to see the hero.
    await scene({ lights: [EAST], change: { imp: { light: TORCH } } });
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '2d20kh1' });
    await scene({});
    const c = tokenCentre({ position: { x: 20, y: 4 }, size: base.size }, FRAME);
    const dark = (audience: 'GM' | 'ALL') => prisma.mapArea.create({ data: { mapId, authorId: gmId, audience, kind: 'area', shape: 'sphere', anchorX: c.x, anchorY: c.y, angle: 0, sizeFt: 15, exact: true, element: 'none', effect: 'magicalDarkness' } });
    await dark('GM');
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '1d20', why: [] });
    await prisma.mapArea.deleteMany({ where: { mapId } });
    await dark('ALL');
    expect((await attack(alice, 'hero', 'owl')).why).toContain(DIS);
  });

  it('the reason goes to the DM alone, and a target the player was not sent is refused as one that is not there', async () => {
    await scene({ lights: [EAST] });
    const { id } = await attack(alice, 'hero', 'goblin');
    await until(() => !!copy('alice', id)?.roll);
    expect(copy('alice', id)?.roll).toMatchObject({ mode: 'advantage' });
    expect(JSON.stringify(heard.alice)).not.toMatch(/byTraits|does not see/);
    const request = (targetTokenId: string) => ask('combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId, roll: { expression: '1d20+5' } }, alice);
    const none = await request('nobody');
    expect(none.ok).toBe(false);
    expect(await request('imp')).toEqual(none);
    // The goblin in the dark, with no token of the player's that makes it out.
    await scene({ lights: [WEST], change: { owl: { sightRadius: 0 } } });
    expect(await request('goblin')).toEqual(none);
  });

  it('an open attack by or on a hidden creature is not judged; one the DMs alone read is', async () => {
    await scene({ lights: [EAST] });
    expect(await attack(gm, 'imp', 'goblin', { secret: false })).toMatchObject({ d20: '1d20', why: [] });
    expect(await attack(gm, 'goblin', 'imp', { secret: false })).toMatchObject({ d20: '1d20', why: [] });
    expect(await attack(gm, 'imp', 'goblin')).toMatchObject({ d20: '2d20kh1', why: [ADV] });
  });

  it('one under the painted fog counts as hidden: its light, and an open attack by it or on it', async () => {
    const [cols, rows] = [24, 10];
    await scene({ lights: [EAST], change: { imp: { visible: true, light: TORCH } } });
    // The west lies under the fog, the hero there is Alice's own.
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: cols, fogRows: rows, cellPx: 50, revealed: Array.from({ length: cols * rows }, (_, i) => i % cols >= 12) }) } });
    try {
      expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '2d20kh1' });
      expect(await attack(gm, 'goblin', 'imp', { secret: false })).toMatchObject({ d20: '1d20', why: [] });
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
    // Without the fog its torch shows the hero to the goblin.
    expect(await attack(alice, 'hero', 'goblin')).toMatchObject({ d20: '1d20', why: [] });
  });
});

/**
 * "The attack occurs right before the creature leaves your reach" (SRD 5.1, Opportunity Attacks): the player the card was sent
 * to makes it, though the creature walked out of the light or behind a wall with that step.
 */
describe('an opportunity attack on one that walks out of sight', () => {
  const fight = () => setState(campaignId, {
    active: true, round: 1, currentTokenId: 'goblin', turnId: randomUUID(),
    combatants: ['goblin', 'hero'].map((tokenId, i) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 20 - i, hp: null, type: tokenId === 'hero' ? 'player' as const : 'npc' as const, disposition: null, characterId: tokenId === 'hero' ? heroId : null, economy: freshEconomy() })),
  });
  /** The goblin beside the hero walks to `x`; the hero's card is used. */
  const walksOff = async (x: number, where: Parameters<typeof scene>[0]) => {
    await scene({ lights: [WEST], ...where, change: { goblin: { position: { x: 3, y: 4 } }, owl: { position: { x: 1, y: 4 }, sightRadius: 0 } } });
    fight();
    gm.emit('token.move.start', { tokenId: 'goblin', mapId });
    gm.emit('token.move.end', { tokenId: 'goblin', mapId, x, y: 4 });
    const offer = () => heard.alice.find(([e]) => e === 'reaction.offer')?.[1] as { id: string; triggerName: string } | undefined;
    await until(() => !!offer());
    expect(offer()).toMatchObject({ triggerName: 'Goblin' });
    expect(await ask('reaction.resolve', { id: offer()!.id, choice: 'use' }, alice)).toMatchObject({ ok: true });
  };
  const strike = () => ask('combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'goblin', roll: { expression: '1d1+19' }, damage: { expression: '1d1+4' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5 } }, alice);
  afterEach(() => clearState(campaignId));

  it.each([['into the dark', 9, {}], ['behind a wall', 9, { lights: [WEST, lightAt(9, 4)], walls: [{ id: 'w', x1: 400, y1: 0, x2: 400, y2: 500, type: 'wall' }] }]])('hits it: %s', async (_way, x, where) => {
    await walksOff(x, where);
    const answer = await strike();
    expect(answer).toMatchObject({ ok: true });
    await until(() => copy('alice', answer.eventId!)?.stage === 'resolved');
    expect(copy('gm', answer.eventId!)).toMatchObject({ opportunity: true, targets: [{ outcome: 'hit' }] });
    // It is out of sight all the same: no other attack on it is heard.
    expect(await strike()).toMatchObject({ ok: false, error: 'Token not found' });
  });

  it('is refused on one the DM hid since', async () => {
    await walksOff(9, {});
    await scene({ lights: [WEST], change: { goblin: { position: { x: 9, y: 4 }, visible: false } } });
    expect(await strike()).toMatchObject({ ok: false, error: 'Token not found' });
  });
});
