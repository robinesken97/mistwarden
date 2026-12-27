// Added for Mistwarden on 2026-12-26.
/**
 * One rule for what a player is sent and told (services/effects.ts seenBy): a creature under the map's manual fog is to every
 * message, card, name and id as one the DM has hidden. Each case runs with the creature under the fog, hidden by hand and with
 * the fog lifted; a member's own creatures stay theirs, and a map without that fog reads as before. What an unfogged creature tells is the counterpart in each.
 *
 * SRD 5.1: Counterspell, Hellish Rebuke, Opportunity Attacks, Pack Tactics, Hunter's Mark.
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { pastCombatEvents } from '../../services/combatEvents';
import { memberToldLevel, resolveTargets, seenBy, type EffectView } from '../../services/effects';
import { creatureToldTo, sheetNamedTo, tokenNamesSentTo } from '../../services/sheetHp';
import { everyPlayerSees, playersSeeing } from '../../services/forcedMove';
import { followSight } from '../../services/mapAreas';
import { fightMoment, storedFight } from '../../services/rollFight';
import { markUsedOn, usedOnBefore } from '../../services/oncePerTarget';
import { shownTo } from '../../services/bindingSources';
import { moveSight } from '../../services/movement';
import type { CombatEventSent, CombatSavePrompt } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob' | 'spec';
const WHO: Who[] = ['gm', 'alice', 'bob', 'spec'];
const UNKNOWN = 'Unknown creature';
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, aliceId: string, bobId: string, wardenId: string;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [], spec: [] };

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 16, modifier: 3 }, constitution: { score: 14, modifier: 2 },
  intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 16, modifier: 3 },
};
const plain = () => ({ level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 14, stats, classes: [{ name: 'Fighter', level: 5 }], hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 } });
const casts = (cls: string, spell: string, level: number, ability: string) => ({
  ...plain(), classes: [{ name: cls, level: 9 }],
  spellcasting: { ability, slots: { [level]: { total: 2, expended: 0 } }, spells: [{ name: spell, level, prepared: true, ritual: false, concentration: false }] },
});
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
type Tok = Record<string, unknown> & { id: string; position: { x: number; y: number } };
const hp = (n = 200) => ({ current: n, max: n, temp: 0 });
const tokens = (): Tok[] => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: aliceId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 8, y: 1 }, characterId: bobId, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'orc', name: 'Orc', position: { x: 5, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: hp(), statBlock: { ac: 13, savingThrows: { dex: 0 } } },
  { ...base, id: 'warden', name: 'Warden', position: { x: 5, y: 5 }, characterId: wardenId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null, showHpBar: true },
  { ...base, id: 'hound', name: 'Hound', position: { x: 9, y: 9 }, controlledBy: ids.bob, type: 'npc', disposition: 'friendly', hp: hp(), statBlock: { ac: 12 } },
];
const setTokens = (changes: Record<string, object> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...changes[t.id] }))) } });
/** The manual fog over these squares; with none given it lies over nothing. */
const fogOver = (...under: Array<[number, number]>) => {
  const revealed = new Array(400).fill(true);
  for (const [x, y] of under) revealed[(19 - y) * 20 + x] = false;
  return prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 20, cellPx: 50, revealed }) } });
};
/** As the DM hides these by hand: whoever stands in one of the squares. */
const hideAt = async (...under: Array<[number, number]>) => {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  const at = (t: Tok) => under.some(([x, y]) => t.position.x === x && t.position.y === y);
  return prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false, tokens: toJson((map.tokens as unknown as Tok[]).map((t) => (at(t) ? { ...t, visible: false } : t))) } });
};
const noFog = () => prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false, fogData: Prisma.DbNull } });

const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
const fight = (currentTokenId = 'orc') => setState(campaignId, {
  active: true, round: 1, currentTokenId, turnId: randomUUID(), combatants: [combatant('orc', 'npc'), combatant('pc', 'player'), combatant('bob', 'player'), combatant('warden', 'npc'), combatant('hound', 'npc')],
});

type Answer = { ok: boolean; error?: string; eventId?: string; applied?: string[]; id?: string };
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Answer>;
const all = <T>(who: Who, event: string) => heard[who].filter(([e]) => e === event).map(([, p]) => p as T);
const last = (who: Who, id: string) => all<CombatEventSent>(who, 'combat.event').filter((e) => e.id === id).at(-1);
const offers = (who: Who) => all<ReactionOffer>(who, 'reaction.offer').map((o) => o.text);
const clear = () => { for (const who of WHO) heard[who] = []; };
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 350));
const setSheet = (id: string, data: object) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const members = () => (['alice', 'bob', 'spec'] as const).map((who) => ({ userId: ids[who], role: who === 'spec' ? 'SPECTATOR' : 'PLAYER' }));
const player = (who: 'alice' | 'bob') => ({ campaignId, userId: ids[who], role: 'PLAYER' });
const effectsOf = async (who: Who): Promise<EffectView[]> => {
  const before = all(who, 'effects.state').length;
  sockets[who].emit('effects.request_state');
  await until(() => all(who, 'effects.state').length > before, 'the effects');
  return all<{ effects: EffectView[] }>(who, 'effects.state').at(-1)!.effects;
};

const AREA = { shape: 'sphere', anchorX: 775, anchorY: 225, sizeFt: 20 };
/** The orc casts a Fireball; over nobody unless targets are given. */
const fireball = (targetTokenIds: string[] = [], extra: object = {}) => ask('gm', 'combat.request', {
  kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds, area: AREA, ability: 'dex', dc: 30, damage: { expression: '1d1+27', parts: [{ expression: '1d1+27', type: 'fire' }] }, spell: { name: 'Fireball', slotLevel: 3 }, ...extra,
});
const orcAttack = (targetTokenId: string) => ask('gm', 'combat.request', {
  kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId, roll: { expression: '1d1+29' }, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }] },
});

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `drawn-${who}-${runId}@test.mistwarden.local`, displayName: `Drawn ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Drawn ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const make = async (userId: string, name: string, npc = false) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc, data: toJson(plain()) } })).id;
  aliceId = await make(ids.alice, 'Aldra');
  bobId = await make(ids.bob, 'Brannoc');
  wardenId = await make(ids.gm, 'Orvane Thistle', true);
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aliceId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobId] },
      { userId: ids.spec, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  fight();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await setTokens();
  await noFog();
  for (const id of [aliceId, bobId, wardenId]) await setSheet(id, plain());
  await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, playersSeeDefenses: false, automation: { effects: 'auto' }, rules: {} } });
  await quiet();
  clear();
});

/** Under the fog, hidden by hand (the same in everything), with the fog lifted from it, and on a map without that fog. */
const STATES = [
  { state: 'under the fog', drawn: false, set: (...at: Array<[number, number]>) => fogOver(...at) },
  { state: 'hidden by the DM', drawn: false, set: (...at: Array<[number, number]>) => hideAt(...at) },
  { state: 'with the fog lifted', drawn: true, set: () => fogOver([15, 15]) },
  { state: 'on a map without such fog', drawn: true, set: () => noFog() },
] as const;

describe.each(STATES)('a creature $state', ({ drawn, set }) => {
  /** The orc's square, and the warden's. */
  const cover = () => set([5, 1], [5, 5]);

  it('casts over nobody: the holder of a reaction spell is asked only where it is drawn', async () => {
    await setSheet(aliceId, casts('Wizard', 'Counterspell', 3, 'intelligence'));
    await cover();
    expect(await fireball()).toMatchObject({ ok: true });
    if (drawn) await until(() => offers('alice').length === 1, 'the card');
    // Nobody is asked: the cast does not wait, as one of a creature that is not sent.
    else await until(() => all('gm', 'combat.area').length === 1, 'the cast');
    await quiet();
    expect(offers('alice')).toEqual(drawn ? ['Orc casts a spell.'] : []);
    if (!drawn) for (const who of ['alice', 'bob', 'spec'] as const) expect(JSON.stringify(heard[who])).not.toMatch(/Orc|"orc"|Fireball|reaction\./);
  });

  it('damages a player\'s creature: the card "damages you" only where it is drawn', async () => {
    await setSheet(aliceId, casts('Warlock', 'Hellish Rebuke', 1, 'charisma'));
    await cover();
    const { eventId } = await orcAttack('pc');
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the event');
    await quiet();
    expect(offers('alice')).toEqual(drawn ? ['Orc damages you.'] : []);
    expect(offers('gm')).toHaveLength(drawn ? 1 : 0);
  });

  it('asks for a save: the DM\'s card has its true name, the player\'s only where it is drawn', async () => {
    await cover();
    // Shown to the table by the DM: by itself the cast of one no player knows of is the DM's alone.
    const { eventId } = await fireball(['pc'], { secret: false });
    await until(() => (['gm', 'alice'] as const).every((who) => all(who, 'combat.save.prompt').length === 1), 'the cards');
    const card = (who: Who) => all<CombatSavePrompt>(who, 'combat.save.prompt')[0];
    expect(card('gm')).toMatchObject({ eventId, by: 'Orc', spell: 'Fireball' });
    expect(card('alice')).toMatchObject({ eventId, by: drawn ? 'Orc' : UNKNOWN, spell: drawn ? 'Fireball' : null });
  });

  it('casts at a player by itself: the DM\'s alone, unless the table knows of it', async () => {
    await cover();
    const { eventId } = await fireball(['pc']);
    await until(() => !!last('gm', eventId!), 'the event');
    await quiet();
    expect(all('alice', 'combat.save.prompt')).toHaveLength(drawn ? 1 : 0);
    for (const who of ['alice', 'bob', 'spec'] as const) expect(!!last(who, eventId!)).toBe(drawn);
  });

  it('is the source of an effect and its mark: named, and its own rows sent, only where it is drawn', async () => {
    await cover();
    const put = (payload: object) => ask('gm', 'effect.apply', payload);
    expect(await put({ targets: [{ tokenId: 'pc' }], sourceTokenId: 'orc', effect: { name: 'Bane', source: { kind: 'spell', name: 'Bane' }, spellLevel: 2, modifiers: [{ kind: 'condition', condition: 'poisoned' }] } })).toMatchObject({ ok: true });
    expect(await put({ targets: [{ tokenId: 'orc' }], effect: { name: 'Dazed', source: { kind: 'spell', name: 'Dazed' }, modifiers: [] } })).toMatchObject({ ok: true });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    for (const who of ['alice', 'spec'] as const) {
      const rows = await effectsOf(who);
      const bane = rows.find((r) => r.effect.name === 'Bane')!;
      expect(bane.effect.source.name).toBe(drawn ? 'Bane' : 'Unknown');
      expect(bane.sourceTokenId).toBe(drawn ? 'orc' : undefined);
      expect(bane.effect.spellLevel).toBe(drawn ? 2 : undefined);
      expect(rows.some((r) => r.targetTokenId === 'orc')).toBe(drawn);
    }
    const row = (await prisma.activeEffect.findMany({ where: { campaignId, sourceTokenId: 'orc' } }))[0];
    expect(await memberToldLevel(player('alice'), row)).toBe(drawn);
    // Alice's own mark on it: hers to know of, whose only where the creature is drawn.
    const marked = { targetCharacterId: aliceId, sourceCharacterId: aliceId, campaignId, appliedById: ids.alice, effect: { name: "Hunter's Mark", source: { kind: 'spell', name: "Hunter's Mark" }, modifiers: [], markTargetId: 'orc' } };
    await prisma.activeEffect.create({ data: marked });
    const mark = (await effectsOf('alice')).find((r) => r.effect.name === "Hunter's Mark")!;
    expect(mark.effect.markTargetId).toBe(drawn ? 'orc' : undefined);
    expect(mark.marked).toBe(drawn ? undefined : true);
  });

  it('is hurt and drops to 0: told only where it is drawn, and a feature that waits for it with the table rule', async () => {
    await setSheet(aliceId, { ...plain(), classes: [{ name: 'Warlock', level: 5 }], featuresAndTraits: [{ name: "Dark One's Blessing" }] });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { unseenKillFeatures: false } } });
    await setTokens({ orc: { showHpBar: true } });
    await cover();
    const hurt = (amount: number) => ask('gm', 'token.damage', { mapId, tokenId: 'orc', parts: [{ amount, type: 'slashing' }], attackerCharacterId: aliceId });
    expect(await hurt(5)).toMatchObject({ ok: true });
    expect(await hurt(195)).toMatchObject({ ok: true });
    await until(() => all('gm', 'creature.reducedToZero').length === 1, 'the kill');
    await quiet();
    for (const who of ['alice', 'bob', 'spec'] as const) expect(all(who, 'token.damaged')).toHaveLength(drawn ? 2 : 0);
    expect(all('alice', 'creature.reducedToZero')).toEqual(drawn ? [{ attackerCharacterId: aliceId, targetTokenId: 'orc', targetName: 'Orc', hostile: true }] : []);
    expect(all('alice', 'effect.hook')).toHaveLength(drawn ? 1 : 0);
  });

  it('drops to 0 with a sheet of its own: told by the same rule', async () => {
    await cover();
    sockets.gm.emit('character.hp.update', { characterId: wardenId, delta: -400, attackerCharacterId: aliceId });
    await until(() => all('gm', 'creature.reducedToZero').length === 1, 'the kill');
    await quiet();
    expect(all<{ targetName: string }>('alice', 'creature.reducedToZero').map((k) => k.targetName)).toEqual(drawn ? ['Warden'] : []);
  });

  it('is named by nothing the server works out for a roll, a line in the chat, an area or a feature', async () => {
    await cover();
    const some = <T>(list: T[]) => (drawn ? list : []);
    const others = [ids.alice, ids.bob, ids.spec];
    const told = await creatureToldTo(campaignId, { id: wardenId, userId: ids.gm }, 'warden');
    for (const id of others) expect(told.get(id)).toEqual({ whole: false, sent: drawn, named: drawn, name: drawn ? 'Warden' : UNKNOWN });
    expect((await tokenNamesSentTo(campaignId, [player('alice')], wardenId)).get(ids.alice)).toBe(drawn ? 'Warden' : UNKNOWN);
    expect(await playersSeeing(campaignId, 'orc')).toMatchObject({ every: drawn, full: some(others), shape: [] });
    expect(await everyPlayerSees(campaignId, 'orc')).toBe(drawn);
    expect([...(await followSight(campaignId, [{ followTokenId: 'orc' }]))!.values()].map((s) => s.has('orc'))).toEqual([drawn, drawn, drawn]);
    expect((await storedFight(campaignId, fightMoment(campaignId)!, { userId: ids.gm, tokenId: 'orc' })).toldToken?.sort()).toEqual([ids.gm, ...some(others)].sort());
    expect([...(await shownTo(campaignId, [player('alice')])).get(ids.alice)!].includes('orc')).toBe(drawn);
    expect((await moveSight(campaignId, mapId, { userId: ids.alice, role: 'PLAYER' }, ['orc']))!.mover!.has('orc')).toBe(drawn);
    expect((await resolveTargets(player('alice'), [{ characterId: wardenId }])).ok).toBe(drawn);
    expect((await resolveTargets(player('alice'), [{ tokenId: 'orc' }])).ok).toBe(drawn);
  });

  it('answers a feature used on it before only for tokens that are drawn, and names a sheet by those alone', async () => {
    // Two tokens of one sheet, the second in the open.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), { ...tokens()[3], id: 'warden2', position: { x: 12, y: 12 } }]) } });
    await cover();
    await prisma.$transaction((tx) => markUsedOn(tx, campaignId, { characterId: aliceId, userId: ids.alice }, 'Balm', 'long', [{ characterId: wardenId, tokenId: 'warden' }]));
    expect(await usedOnBefore(campaignId, aliceId, 'Balm', { characterId: wardenId, tokenId: 'warden2' }, { userId: ids.alice, role: 'PLAYER' })).toBe(drawn ? 'known' : 'unknown');
    // The one in the open keeps its name from the players: only the other could tell it.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), { ...tokens()[3], id: 'warden2', position: { x: 12, y: 12 }, nameHidden: true }]) } });
    await cover();
    expect(await sheetNamedTo(campaignId, wardenId)).toEqual(drawn ? undefined : { list: [], all: false });
  });

  it('stands beside a target: a player\'s attack gains no advantage from an ally that is not drawn', async () => {
    const wolf = { statBlock: { ac: 13, traits: [{ name: 'Pack Tactics', description: 'The wolf has advantage on an attack roll against a creature if at least one of its allies is within 5 feet of the creature and the ally isn\'t incapacitated.' }] }, position: { x: 8, y: 8 } };
    // Bob's hound attacks the warden, the friendly orc beside it.
    await setTokens({ hound: wolf, warden: { position: { x: 8, y: 7 } }, orc: { position: { x: 9, y: 7 }, disposition: 'friendly' } });
    await set([9, 7]);
    fight('hound');
    const { eventId } = await ask('bob', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hound', targetTokenId: 'warden', roll: { expression: '1d20+5' }, damage: { expression: '1d4' } });
    await until(() => !!last('gm', eventId!)?.roll, 'the roll');
    expect(last('gm', eventId!)!.roll!.mode).toBe(drawn ? 'advantage' : undefined);
  });

  it('is followed by an area: the area is sent only where the creature is drawn', async () => {
    await cover();
    const place = await ask('gm', 'area:add', { mapId, area: { shape: 'sphere', anchorX: 275, anchorY: 925, sizeFt: 15, exact: true, element: 'none', effect: 'slowed', followTokenId: 'orc' } });
    expect(place).toMatchObject({ ok: true });
    for (const who of ['gm', 'alice', 'spec'] as const) sockets[who].emit('areas:request', { mapId });
    await until(() => (['gm', 'alice', 'spec'] as const).every((who) => all(who, 'areas:state').length > 0), 'the areas');
    const sent = (who: Who) => all<{ areas: Array<{ id: string }> }>(who, 'areas:state').at(-1)!.areas.map((a) => a.id);
    expect(sent('gm')).toEqual([place.id]);
    for (const who of ['alice', 'spec'] as const) {
      expect(sent(who)).toEqual(drawn ? [place.id] : []);
      expect(all(who, 'area:added')).toHaveLength(drawn ? 1 : 0);
    }
  });
});

describe('a move out of a reach and into one', () => {
  const move = async (x: number, y: number) => {
    const before = all('gm', 'token.moved').length;
    sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
    sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x, y });
    await until(() => all('gm', 'token.moved').length > before, 'the move');
    await quiet();
  };

  it.each([
    ['no fog at all', () => noFog(), ['Orc leaves your reach.']],
    ['the fog where it stops', () => fogOver([6, 1]), ['Orc leaves your reach.']],
    ['the fog where it started', () => fogOver([2, 1]), []],
  ] as const)('leaving: %s', async (_, fog, cards) => {
    await setTokens({ orc: { position: { x: 2, y: 1 } } });
    await fog();
    await move(6, 1);
    expect(offers('alice')).toEqual(cards);
    expect(offers('gm')).toEqual(cards);
  });

  it('leaves nobody a card where the DM alone knows of both: as for one hidden by hand', async () => {
    await setTokens({ orc: { position: { x: 5, y: 4 }, disposition: 'friendly' } });
    await fogOver([5, 4], [6, 4]); // all of its way inside the warden's reach
    await move(12, 4);
    expect(offers('gm')).toEqual([]);
    expect(offers('alice')).toEqual([]);
  });

  it.each([
    ['no fog at all', () => noFog(), ['Orc enters your reach.']],
    ['the fog where it started', () => fogOver([1, 5]), ['Orc enters your reach.']],
    ['the fog where it stops', () => fogOver([1, 3]), []],
  ] as const)('entering: %s', async (_, fog, cards) => {
    await setSheet(aliceId, {
      ...plain(), inventory: [{ id: 'glaive', name: 'Glaive', quantity: 1, equipped: true }],
      featuresAndTraits: [{ name: 'Test Ward', effects: [{ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'opportunity', rule: { do: 'onEnter', wields: 'reach' } }] }] }],
    });
    await setTokens({ orc: { position: { x: 1, y: 5 } } });
    await fog();
    await move(1, 3);
    expect(offers('alice')).toEqual(cards);
  });
});

describe('the attack of an opportunity on one that has left into the fog', () => {
  const PACK = { name: 'Pack Tactics', description: 'The wolf has advantage on an attack roll against a creature if at least one of its allies is within 5 feet of the creature and the ally isn\'t incapacitated.' };
  // Bob's hound stands beside the orc, and so does Aldra, its ally; the warden, the orc's, may shield it where `guarded`.
  it.each([['at once', false], ['after another reaction was asked about first', true]] as const)('%s: judged where it stood when it left', async (_, guarded) => {
    await setTokens({ orc: { position: { x: 2, y: 1 } }, hound: { position: { x: 1, y: 0 }, statBlock: { ac: 12, traits: [PACK] } }, warden: { position: { x: 2, y: 2 } } });
    if (guarded) await setSheet(wardenId, { ...plain(), featuresAndTraits: [{ name: 'Fighting Style: Protection' }], inventory: [{ id: 'shield', name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } }] });
    await fogOver([12, 1]);
    sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
    sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 12, y: 1 });
    const card = () => all<ReactionOffer>('bob', 'reaction.offer').find((o) => o.reactorTokenId === 'hound');
    await until(() => !!card(), 'the card');
    expect((await seenBy(campaignId, members())).get(ids.bob)!.tokenIds.has('orc')).toBe(false);
    expect(await ask('bob', 'reaction.resolve', { id: card()!.id, choice: 'use' })).toMatchObject({ ok: true });
    const { ok, eventId, error } = await ask('bob', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hound', targetTokenId: 'orc', roll: { expression: '1d20+5' }, damage: { expression: '1d4' } });
    expect({ ok, error }).toEqual({ ok: true, error: undefined });
    if (guarded) {
      const guard = () => all<ReactionOffer>('gm', 'reaction.offer').find((o) => o.reactorTokenId === 'warden' && o.kind === 'event');
      await until(() => !!guard(), 'the other card');
      expect(last('gm', eventId!)?.roll ?? null).toBeNull();
      expect(await ask('gm', 'reaction.resolve', { id: guard()!.id, choice: 'skip' })).toMatchObject({ ok: true });
    }
    await until(() => !!last('gm', eventId!)?.roll, 'the roll');
    expect(last('gm', eventId!)!.roll!.mode).toBe('advantage');
  });
});

describe('an area that follows a creature, as the fog over it changes', () => {
  const cellOf = (x: number, y: number) => (19 - y) * 20 + x;
  const paint = (op: 'hide' | 'reveal', x: number, y: number) => { sockets.gm.emit('fog:operation', { mapId, operation: { op, cells: [cellOf(x, y)] } }); };
  const lists = (who: Who) => all<{ areas: Array<{ id: string }> }>(who, 'areas:state').map((s) => s.areas.map((a) => a.id));
  const put = async (followTokenId: string, audience = 'ALL') => (await ask('gm', 'area:add', { mapId, area: { shape: 'sphere', anchorX: 275, anchorY: 925, sizeFt: 15, exact: true, element: 'none', effect: 'slowed', followTokenId, audience } })).id!;
  const seenFog = async (act: () => void) => {
    clear();
    act();
    await until(() => (['alice', 'bob', 'spec'] as const).every((who) => all(who, 'fog:cells').length === 1), 'the fog');
    await quiet();
  };

  it('goes as it is covered and comes as it is uncovered, by itself', async () => {
    await fogOver([15, 15]);
    const id = await put('orc');
    await seenFog(() => paint('hide', 5, 1));
    for (const who of ['alice', 'bob', 'spec'] as const) expect(lists(who)).toEqual([[]]);
    // The DM's list is as it was: not sent again.
    expect(lists('gm')).toEqual([]);
    await seenFog(() => paint('reveal', 5, 1));
    for (const who of ['alice', 'bob', 'spec'] as const) expect(lists(who)).toEqual([[id]]);
  });

  it('sends nothing for a square without the creature, nor for an area or a creature the players are not sent', async () => {
    await fogOver([15, 15]);
    await put('orc');
    await seenFog(() => paint('hide', 5, 2));
    for (const who of ['alice', 'bob', 'spec'] as const) expect(lists(who)).toEqual([]);
    await prisma.mapArea.deleteMany({ where: { mapId } });
    await put('orc', 'GM');
    await seenFog(() => paint('hide', 5, 1));
    for (const who of ['alice', 'bob', 'spec'] as const) expect(lists(who)).toEqual([]);
    await setTokens({ orc: { visible: false } });
    await put('orc');
    await seenFog(() => paint('reveal', 5, 1));
    for (const who of ['alice', 'bob', 'spec'] as const) expect(lists(who)).toEqual([]);
  });

  it('goes as the creature walks into the fog and comes as it walks out', async () => {
    await fogOver([12, 4]);
    const id = await put('orc');
    const walk = async (x: number, y: number) => {
      clear();
      sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
      sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x, y });
      await until(() => (['alice', 'spec'] as const).every((who) => lists(who).length > 0), 'the areas');
      await quiet();
    };
    await walk(12, 4);
    for (const who of ['alice', 'spec'] as const) expect(lists(who).at(-1)).toEqual([]);
    expect(lists('gm').at(-1)).toEqual([id]);
    await walk(12, 5);
    for (const who of ['alice', 'spec'] as const) expect(lists(who).at(-1)).toEqual([id]);
  });

  it('goes and comes the same way over REST: a fog operation, and the map\'s fog switched off and on', async () => {
    const agent = request.agent(createTestApp());
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: ids.gm }, select: { email: true } });
    expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
    await fogOver([15, 15]);
    const id = await put('orc');
    const url = `/api/campaigns/${campaignId}/maps/${mapId}`;
    const step = async (act: () => PromiseLike<{ status: number }>, expected: string[]) => {
      clear();
      expect((await act()).status).toBe(200);
      await quiet();
      for (const who of ['alice', 'spec'] as const) expect(lists(who)).toEqual([expected]);
    };
    await step(() => agent.post(`${url}/fog/operation`).send({ op: 'hide', cells: [cellOf(5, 1)] }), []);
    await step(() => agent.put(url).send({ fogEnabled: false }), [id]);
    await step(() => agent.put(url).send({ fogEnabled: true }), []);
  });

  it('stays for the player whose own character it is, and is not sent to them again', async () => {
    await fogOver([15, 15]);
    await put('pc');
    await seenFog(() => paint('hide', 1, 1));
    expect(lists('alice')).toEqual([]);
    for (const who of ['bob', 'spec'] as const) expect(lists(who)).toEqual([[]]);
    sockets.alice.emit('areas:request', { mapId });
    await until(() => lists('alice').length === 1, 'the areas');
    expect(lists('alice')[0]).toHaveLength(1);
  });
});

describe('a member\'s own creature under the fog', () => {
  it('stays theirs: they roll and act for it by name, and the others read a creature they do not know', async () => {
    await fogOver([9, 9], [8, 1]);
    const hound = await ask('bob', 'dice.roll', { expression: '1d20', tokenId: 'hound', mapId, characterName: 'Hound', kind: 'check', purpose: 'Check' });
    expect(hound).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => all(who, 'dice.rolled').length === 1), 'the roll');
    const name = (who: Who) => all<{ characterName: string }>(who, 'dice.rolled')[0].characterName;
    expect([name('gm'), name('bob')]).toEqual(['Hound', 'Hound']);
    expect([name('alice'), name('spec')]).toEqual([UNKNOWN, UNKNOWN]);
    const drawn = await seenBy(campaignId, members());
    expect(drawn.get(ids.bob)!.tokenIds).toEqual(new Set(['pc', 'bob', 'orc', 'warden', 'hound']));
    expect(drawn.get(ids.alice)!.tokenIds).toEqual(new Set(['pc', 'orc', 'warden']));
    expect(drawn.get(ids.spec)!.characterIds).toEqual(new Set([aliceId, wardenId]));
  });

  it('counts by its character too, where somebody else moves the token', async () => {
    await setTokens({ bob: { controlledBy: null } });
    await fogOver([8, 1]);
    const drawn = await seenBy(campaignId, members());
    expect([ids.alice, ids.bob, ids.spec].map((id) => drawn.get(id)!.tokenIds.has('bob'))).toEqual([false, true, false]);
  });

  it('is rolled for by name to everyone once the fog is lifted', async () => {
    await fogOver([15, 15]);
    await ask('bob', 'dice.roll', { expression: '1d20', tokenId: 'hound', mapId, characterName: 'Hound', kind: 'check', purpose: 'Check' });
    await until(() => WHO.every((who) => all(who, 'dice.rolled').length === 1), 'the roll');
    for (const who of WHO) expect(all(who, 'dice.rolled')[0]).toMatchObject({ characterName: 'Hound' });
  });
});

describe('an outline a member has only from a reload', () => {
  const reload = async (who: Who, eventId: string) => {
    sockets[who].emit('reactions.request_state');
    await until(() => !!last(who, eventId)?.area, 'the outline');
  };

  it('ends for them too, once the creature is no more drawn', async () => {
    const [orc, both] = [[[5, 1]], [[5, 1], [5, 5]]] as Array<Array<[number, number]>>;
    await fogOver(...orc);
    // Applied by hand, so that the outline stands until then.
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' } } });
    const { eventId } = await fireball(['warden'], { secret: false });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the event');
    await until(() => (['alice', 'spec'] as const).every((who) => !!last(who, eventId!)), 'the event at the players');
    for (const who of ['alice', 'spec'] as const) expect(last(who, eventId!)).not.toHaveProperty('area');
    const before = all('spec', 'combat.event').length;
    await noFog();
    await reload('alice', eventId!);
    await fogOver(...both);
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => !!last('alice', eventId!) && !last('alice', eventId!)!.area, 'the end of the outline');
    await quiet();
    // Who never had it hears nothing.
    expect(all('spec', 'combat.event')).toHaveLength(before);
    const rows = await prisma.combatEvent.findMany({ where: { id: eventId } });
    const past = async (who: 'alice' | 'spec') => (await pastCombatEvents(campaignId, { userId: ids[who], role: who === 'spec' ? 'SPECTATOR' : 'PLAYER' }, rows)).sent.get(eventId!);
    // As it was told: cast by one no player knew of, so unnamed since.
    expect(await past('alice')).toMatchObject({ actor: { name: UNKNOWN } });
    expect(await past('alice')).not.toHaveProperty('area');
  });

  it('ends for a member who joined after the cast', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' } } });
    const { eventId } = await fireball(['warden']);
    await until(() => !!last('bob', eventId!)?.area, 'the outline');
    // As a row from before they joined: nothing is kept for them.
    await prisma.$executeRaw`UPDATE "CombatEvent" SET "told" = "told" - ${ids.bob} WHERE id = ${eventId}`;
    clear();
    await reload('bob', eventId!);
    await setTokens({ orc: { visible: false }, warden: { visible: false } });
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => !!last('bob', eventId!) && !last('bob', eventId!)!.area, 'the end of the outline');
  });
});

describe('what it costs', () => {
  it('reads the map, its fog and the characters once for all members, whether or not anything lies under the fog', async () => {
    const map = jest.spyOn(prisma.map, 'findFirst');
    const characters = jest.spyOn(prisma.character, 'findMany');
    try {
      const counts = [];
      for (const under of [[[5, 1]], []] as Array<Array<[number, number]>>) {
        await fogOver(...under);
        map.mockClear(); characters.mockClear();
        const seen = await seenBy(campaignId, members());
        expect(seen.get(ids.alice)!.tokenIds.has('orc')).toBe(under.length === 0);
        counts.push([map.mock.calls.length, characters.mock.calls.length]);
      }
      expect(counts).toEqual([[1, 1], [1, 1]]);
    } finally {
      map.mockRestore();
      characters.mockRestore();
    }
  });

  it('counts a token stored without a place as covered, and goes on for the others', async () => {
    const { position: _position, ...nowhere } = tokens()[2];
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens().filter((t) => t.id !== 'orc'), nowhere]) } });
    await fogOver([15, 15]);
    expect((await seenBy(campaignId, members())).get(ids.alice)!.tokenIds).toEqual(new Set(['pc', 'bob', 'warden', 'hound']));
  });
});
