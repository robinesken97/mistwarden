// Added for Mistwarden on 2026-12-25.
/**
 * Rare rules of SRD 5.1 at the table: fire under water (services/immersion.ts), squeezing and Dodge as conditions and
 * states count them, the notice of a new rule (services/ruleNotice.ts), and the spells held until they go off
 * (services/heldSpells.ts): readied, or with a casting time of a minute.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { saveRoller } from '../../services/effectClock';
import { emitCharacterUpdated } from '../utils';
import * as shared from '../shared';
import { clearState, getState, setState, type CombatState, type CombatantEntry, type TurnEconomy } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let page: ReturnType<typeof request.agent>;
let gm: ClientSocket;
let player: ClientSocket;

type Answer = { ok: boolean; error?: string; warning?: string; economy?: TurnEconomy; amount?: number };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** How long a test waits to see that nothing comes. */
const QUIET_MS = 200;
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: type === 'player' ? charId : null,
});
const order = (): CombatState => ({ active: false, round: 0, currentTokenId: null, combatants: [combatant('mira', 'player'), combatant('ghoul', 'npc')] });
/** Try `check` until it holds. */
async function soon(check: () => unknown): Promise<void> {
  for (const end = Date.now() + 8000; ;) {
    try { await check(); return; } catch (err) { if (Date.now() > end) throw err; }
    await sleep(25);
  }
}
/** Asked again where it came too fast after the last. */
const byGm = (event: string) => soon(async () => expect(await call(gm, event, {})).toMatchObject({ ok: true }));
const next = () => byGm('initiative.next');
const start = () => byGm('initiative.start');
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const statBlock = { speed: '30 ft.', armorClass: 10, abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 } };
const place = (ghoul: Record<string, unknown> = {}, mira: Record<string, unknown> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('mira', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, ...mira }),
  tok('ghoul', 8, { hp: { current: 40, max: 40, temp: 0 }, statBlock, ...ghoul }),
]) } });
const settings = (rules: Record<string, unknown>, automation: Record<string, unknown> = {}) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(rules), automation: toJson(automation) } });
const storedRules = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).rules as Record<string, unknown>;
const ghoulHp = async () => (readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'ghoul')!.hp as { current: number }).current;
const sheet = async () => (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const spellOf = (name: string, level: number, castingTime: string, concentration = false) => ({ name, level, castingTime, concentration, ritual: name === 'Alarm', prepared: true, description: '', school: 'Evocation' });
const SHEET = {
  characterName: 'Mira', hp: { current: 30, maximum: 30, temporary: 0 }, speed: 30, stats: { dexterity: { score: 14 }, constitution: { score: 10 }, intelligence: { score: 16 } },
  classes: [{ name: 'Wizard', level: 5 }],
  spellcasting: {
    ability: 'intelligence', cantrips: ['Fire Bolt'], slots: { 1: { total: 4, expended: 0 }, 3: { total: 2, expended: 0 } },
    spells: [spellOf('Rare Burst', 3, '1 action'), spellOf('Rare Snare', 1, '1 action', true), spellOf('Rare Step', 1, '1 bonus action'), spellOf('Alarm', 1, '1 minute')],
  },
};
/** Water over the squares around x 8. */
const water = (extra: Record<string, unknown> = {}) => prisma.mapArea.create({ data: {
  mapId, shape: 'sphere', anchorX: 8.5 * 50, anchorY: 8.5 * 50, sizeFt: 10, angle: 0, element: 'water', effect: 'none', audience: 'ALL', kind: 'area', ...extra,
} as never });

beforeAll(async () => {
  // These cases cast faster than one person can: the flood ceiling refused some on a quick run.
  jest.spyOn(shared, 'withinCeiling').mockReturnValue(true);
  const users = await Promise.all(['gm', 'p'].map((name) => createTestUser({ email: `rare-${name}-${runId}@test.mistwarden.local`, displayName: `Rare ${name}` })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Rare ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: toJson(SHEET) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Pool', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  page = request.agent(createTestApp());
  expect((await page.post('/api/auth/login').send({ email: users[1].email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.character.update({ where: { id: charId }, data: { data: toJson(SHEET) } });
  await settings({});
  await place();
  clearOffers();
  clearState(campaignId);
  setState(campaignId, order());
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('fire under water', () => {
  const burn = (type = 'fire') => call(gm, 'token.damage', { mapId, tokenId: 'ghoul', parts: [{ amount: 11, type }] });

  it('does half to a creature in an area of water, full on dry ground, and full of any other type', async () => {
    await burn();
    expect(await ghoulHp()).toBe(29);
    await water();
    await burn();
    expect(await ghoulHp()).toBe(24);
    await burn('cold');
    expect(await ghoulHp()).toBe(13);
  });

  it('does not count above the water, in water a spell made or the DM keeps hidden, nor with the rule off', async () => {
    await water();
    await place({ elevation: 10 });
    await burn();
    expect(await ghoulHp()).toBe(29);
    await place();
    await prisma.mapArea.updateMany({ where: { mapId }, data: { hiddenFromPlayers: true } });
    await burn();
    expect(await ghoulHp()).toBe(29);
    await prisma.mapArea.updateMany({ where: { mapId }, data: { hiddenFromPlayers: false } });
    await place();
    await settings({ waterFire: false });
    await burn();
    expect(await ghoulHp()).toBe(29);
  });

  it('counts for a character that swims in a fight', async () => {
    await start();
    await call(player, 'economy.set', { tokenId: 'mira', patch: { moving: 'swim' } });
    await call(gm, 'character.hp.update', { characterId: charId, parts: [{ amount: 9, type: 'fire' }] });
    expect((await sheet()).hp.current).toBe(26);
  });

  it('tells the DM alone of the new rule, once, and keeps the choice', async () => {
    const told: string[][] = [[], []];
    const take = (at: number) => (hook: { effect: string; text: string }) => { if (hook.effect === 'Rules') told[at].push(hook.text); };
    const [byGm, byPlayer] = [take(0), take(1)];
    gm.on('effect.hook', byGm);
    player.on('effect.hook', byPlayer);
    await water();
    await burn();
    await burn();
    await soon(() => expect(told[0]).not.toEqual([]));
    await sleep(QUIET_MS);
    gm.off('effect.hook', byGm);
    player.off('effect.hook', byPlayer);
    expect(told[0]).toEqual([expect.stringContaining('Fire under water')]);
    expect(told[1]).toEqual([]);
    expect(await storedRules()).toEqual({ waterFire: true });
  });
});

describe('squeezing', () => {
  it('doubles what a move costs', async () => {
    await place({}, { conditions: ['Squeezing'] });
    await start();
    player.emit('token.move.end', { mapId, tokenId: 'mira', x: 3, y: 1 });
    await soon(() => expect(economy('mira')?.movementFt).toBe(20));
  });

  it('gives disadvantage on a Dexterity save the server rolls', async () => {
    await place({ conditions: ['Squeezing'] });
    const of = async (ability: 'dex' | 'str') => (await saveRoller(campaignId, { targetCharacterId: null, targetTokenId: 'ghoul' }, ability))?.mode.mode;
    expect([await of('dex'), await of('str')]).toEqual(['disadvantage', 'normal']);
  });
});

describe('Dodge', () => {
  const mode = async (target: { targetCharacterId: string | null; targetTokenId: string | null }) => (await saveRoller(campaignId, target, 'dex'))?.mode.mode;

  it('helps a Dexterity save until the creature is grappled', async () => {
    await start();
    await call(player, 'economy.use', { tokenId: 'mira', action: 'dodge' });
    const mira = { targetCharacterId: charId, targetTokenId: null };
    expect(await mode(mira)).toBe('advantage');
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...SHEET, conditions: ['Grappled'] }) } });
    expect(await mode(mira)).toBe('normal');
  });

  it('is read for a creature without a sheet too', async () => {
    await start();
    await call(gm, 'economy.use', { tokenId: 'ghoul', action: 'dodge' });
    const ghoul = { targetCharacterId: null, targetTokenId: 'ghoul' };
    expect(await mode(ghoul)).toBe('advantage');
    await place({ conditions: ['Restrained'] });
    // Restrained gives disadvantage of its own.
    expect(await mode(ghoul)).toBe('disadvantage');
    await place({ conditions: ['Grappled'] });
    expect(await mode(ghoul)).toBe('normal');
  });
});

/** What a socket is told by `effect.hook` while `run` goes on, until it is told `wanted`; without one, that nothing more comes takes a moment. */
async function hooksDuring(socket: ClientSocket, run: () => Promise<unknown>, wanted?: string): Promise<string[]> {
  const texts: string[] = [];
  const take = (hook: { effect: string; text: string }) => { if (hook.effect !== 'Rules') texts.push(hook.text); };
  socket.on('effect.hook', take);
  await run();
  if (wanted) await soon(() => expect(texts).toContain(wanted));
  else await sleep(QUIET_MS);
  socket.off('effect.hook', take);
  return texts;
}
const slotsUsed = async (level: number): Promise<number> => (await sheet()).spellcasting.slots[level].expended;
const concentration = async () => (await sheet()).concentration ?? null;
const setSheet = (change: Record<string, unknown>) => sheet().then((data) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...data, ...change }) } }));
/** Damage came in while Mira concentrates: a save no d20 makes. */
const owe = async () => setSheet({ concentration: { ...(await concentration()), pendingSaves: [{ dc: 30, damage: 60 }] } });
/** End Mira's concentration as her sheet's End does: saved over HTTP by the page, here by the socket's failed save. */
const breakConcentration = async () => {
  await setSheet({ concentration: { ...(await concentration()), pendingSaves: [{ dc: 30, damage: 60 }] } });
  await settings(await storedRules(), { concentration: 'auto' });
  player.emit('concentration.roll', { characterId: charId });
  await soon(async () => expect(await concentration()).toBeNull());
};

describe('a spell cast with Ready', () => {
  const ready = (spell: Record<string, unknown>, more: Record<string, unknown> = {}) => call(player, 'economy.use', { tokenId: 'mira', action: 'ready', trigger: 'The door opens', spell, ...more });
  /** The DM fires the trigger and the player lets it go. */
  const letGo = async () => {
    const offered = new Promise<ReactionOffer>((resolve) => player.once('reaction.offer', resolve));
    await call(gm, 'ready.fire', { tokenId: 'mira' });
    const offer = await offered;
    expect(offer.text).toBe('The door opens (Rare Burst)');
    expect((await call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })).ok).toBe(true);
    await soon(async () => expect((await concentration())?.holding).toBeUndefined());
  };

  it('spends its slot and begins its concentration as it is readied', async () => {
    await start();
    const answer = await ready({ name: 'Rare Burst', slotLevel: 3 });
    expect(answer).toMatchObject({ ok: true, economy: { action: true, reaction: false, readied: { trigger: 'The door opens', spell: { name: 'Rare Burst', slotLevel: 3 } } } });
    expect(await slotsUsed(3)).toBe(1);
    expect(await concentration()).toMatchObject({ spell: 'Rare Burst', holding: 'readied' });
  });

  it('is let go with the reaction, and cast then without another slot, action or concentration held', async () => {
    await start();
    await ready({ name: 'Rare Burst', slotLevel: 3 });
    await next();
    await letGo();
    expect(economy('mira')).toMatchObject({ reaction: true, readied: { released: true } });
    expect(await concentration()).toBeNull();
    const cast = await call(player, 'combat.request', { kind: 'save', actorTokenId: 'mira', mapId, targetTokenIds: ['ghoul'], spell: { name: 'Rare Burst', slotLevel: 3 }, ability: 'dex', damage: { expression: '8d6' } });
    expect(cast.error).toBeUndefined();
    expect(economy('mira')?.readied).toBeUndefined();
    expect(await slotsUsed(3)).toBe(1);
  });

  it('goes off in a Wild Shape taken since, its effect with it; a new cast in the form stays refused', async () => {
    await start();
    await ready({ name: 'Rare Burst', slotLevel: 3 });
    await next();
    await letGo();
    await setSheet({ hp: { current: 30, maximum: 30, temporary: 0, form: { creatureId: 'wolf', name: 'Wolf', current: 11, maximum: 11, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', looks: [] } } });
    const request = { kind: 'save', actorTokenId: 'mira', mapId, targetTokenIds: ['ghoul'], spell: { name: 'Rare Burst', slotLevel: 3 }, ability: 'dex', damage: { expression: '8d6' } };
    const cast = await call(player, 'combat.request', request) as Answer & { eventId?: string };
    expect(cast.error).toBeUndefined();
    expect((await call(player, 'combat.request', request)).error).toBe('A creature in a form cannot cast spells');
    const put = (more: Record<string, unknown> = {}) => call(player, 'effect.apply', { targets: [{ characterId: charId }], sourceCharacterId: charId, effect: { name: 'Rare Burst', source: { kind: 'spell', name: 'Rare Burst' }, modifiers: [], duration: { rounds: 10 } }, ...more });
    expect((await put()).error).toBe('A creature in a form cannot cast spells');
    // A cast of the spell from before this one is not named again.
    const { data } = await prisma.combatEvent.findUniqueOrThrow({ where: { id: cast.eventId } });
    const older = await prisma.combatEvent.create({ data: { campaignId, data: data as object, createdAt: new Date(Date.now() - 60_000) } });
    expect((await put({ castEventId: older.id })).error).toBe('A creature in a form cannot cast spells');
    expect((await put({ castEventId: cast.eventId })).error).toBeUndefined();
  });

  it('is lost with its slot where the next turn starts first, and only its player and the DM are told', async () => {
    await start();
    await ready({ name: 'Rare Burst', slotLevel: 3 });
    await next();
    const lost = 'The readied Rare Burst was not let go and is lost. A slot spent on it stays spent.';
    expect(await hooksDuring(player, next, lost)).toEqual([lost]);
    expect(economy('mira')?.readied).toBeUndefined();
    expect(await concentration()).toBeNull();
    expect(await slotsUsed(3)).toBe(1);
  });

  it('is lost with its slot where the concentration breaks', async () => {
    await start();
    await ready({ name: 'Rare Burst', slotLevel: 3 });
    await hooksDuring(player, breakConcentration, 'The concentration is over: the readied Rare Burst is lost. Its slot stays spent.');
    expect(economy('mira')?.readied).toBeUndefined();
    expect(await slotsUsed(3)).toBe(1);
    expect((await call(gm, 'ready.fire', { tokenId: 'mira' })).error).toBe('Nothing is readied');
  });

  it('is dropped by hand, and with the fight, and its concentration with it', async () => {
    await start();
    await ready({ name: 'Rare Burst', slotLevel: 3 });
    await call(player, 'economy.set', { tokenId: 'mira', patch: { readied: null } });
    expect(await concentration()).toBeNull();
    await call(gm, 'economy.set', { tokenId: 'mira', patch: { action: false } });
    await ready({ name: 'Rare Burst', slotLevel: 3 });
    expect(await concentration()).toMatchObject({ holding: 'readied' });
    gm.emit('initiative.end');
    await soon(async () => expect(await concentration()).toBeNull());
  });

  it('refuses a casting time that is no action, a spell the sheet lacks, a slot that is gone, and one that would end a concentration unasked, and takes nothing', async () => {
    await start();
    expect((await ready({ name: 'Rare Step' })).error).toBe('Only a spell with a casting time of 1 action can be readied');
    expect((await ready({ name: 'Rare Storm' })).error).toBe("Rare Storm is not among this character's spells");
    await setSheet({ concentration: { spell: 'Rare Snare' } });
    expect((await ready({ name: 'Rare Burst' })).error).toBe('Readying a spell ends the concentration on Rare Snare');
    await setSheet({ spellcasting: { ...SHEET.spellcasting, slots: { 3: { total: 1, expended: 1 } } } });
    expect((await ready({ name: 'Rare Burst' }, { endsConcentration: true })).error).toBe('No level 3 slot left');
    expect(economy('mira')).toMatchObject({ action: false });
    expect(economy('mira')?.readied).toBeUndefined();
    expect(await concentration()).toMatchObject({ spell: 'Rare Snare' });
  });

  it('keeps the slot where slots are by hand, and says so; a cantrip needs none', async () => {
    await start();
    await settings({}, { slotsOnCast: 'manual' });
    expect((await ready({ name: 'Rare Burst' })).warning).toBe('Mark the level 3 slot by hand');
    expect(await slotsUsed(3)).toBe(0);
    await call(gm, 'economy.set', { tokenId: 'mira', patch: { action: false, readied: null } });
    expect((await ready({ name: 'Fire Bolt' })).economy?.readied?.spell).toEqual({ name: 'Fire Bolt', slotLevel: null });
  });

  it('takes a slot for a feature\'s spell that may be cast with slots too, and its free use where none is named', async () => {
    await start();
    await prisma.spellTemplate.create({ data: { campaignId, name: 'Test Thorn', level: 1, castingTime: '1 action', source: 'custom', gameSystem: 'FIFTH_EDITION' } });
    await setSheet({ featuresAndTraits: [{ name: 'Test Gift', effects: [{ name: 'Test Gift', source: { kind: 'feature', name: 'Test Gift' }, modifiers: [{ kind: 'spell', spell: 'Test Thorn', level: 1, noSlot: true, slotsToo: true, uses: { max: 1, recharge: 'long' } }] }] }] });
    const first = await ready({ name: 'Test Thorn', slotLevel: 1 });
    expect(first.error).toBeUndefined();
    expect(first.economy?.readied?.spell).toMatchObject({ name: 'Test Thorn', slotLevel: 1 });
    await call(gm, 'economy.set', { tokenId: 'mira', patch: { action: false, readied: null } });
    expect((await ready({ name: 'Test Thorn' })).economy?.readied?.spell).toMatchObject({ name: 'Test Thorn', slotLevel: null });
    // Its use spent: the slot, at the level the feature gives where no library row says one.
    await prisma.spellTemplate.deleteMany({ where: { campaignId, name: 'Test Thorn' } });
    await setSheet({ concentration: null, spellcasting: { ...SHEET.spellcasting, innate: [{ key: 'test gift|test thorn', used: 1 }] } });
    await call(gm, 'economy.set', { tokenId: 'mira', patch: { action: false, readied: null } });
    expect((await ready({ name: 'Test Thorn' })).economy?.readied?.spell).toMatchObject({ name: 'Test Thorn', slotLevel: 1 });
  });

  it.each(['ready', 'castLong'] as const)('takes a spell the sheet lists and a feature gives the way that is named: a slot, else the free use (%s)', async (action) => {
    const name = `Test Twin ${action}`;
    const time = action === 'ready' ? '1 action' : '1 minute';
    const gift = (used: number) => ({
      featuresAndTraits: [{ name: 'Test Gift', effects: [{ name: 'Test Gift', source: { kind: 'feature', name: 'Test Gift' }, modifiers: [{ kind: 'spell', spell: name, level: 1, noSlot: true, uses: { max: 1, recharge: 'long' } }] }] }],
      spellcasting: { ...SHEET.spellcasting, spells: [spellOf(name, 1, time)], innate: [{ key: `test gift|${name.toLowerCase()}`, used }] },
    });
    const take = async (data: Record<string, unknown>, spell: Record<string, unknown> = {}, who = player) => {
      await setSheet({ featuresAndTraits: [], concentration: null, ...data });
      await call(gm, 'economy.set', { tokenId: 'mira', patch: { action: false, reaction: false, readied: null, casting: null } });
      const before = await slotsUsed(1);
      const { error, warning, economy: e } = await call(who, 'economy.use', { tokenId: 'mira', action, ...(action === 'ready' && { trigger: 'The door opens' }), spell: { name, ...spell }, endsConcentration: true });
      return error ?? { slotLevel: (action === 'ready' ? e?.readied : e?.casting)?.spell?.slotLevel, spent: (await slotsUsed(1)) - before, mark: /Mark the use/.test(warning ?? ''), ...(/free use/.test(warning ?? '') && { warned: true }) };
    };
    await start();
    // A long casting takes its slot or its use when it is done; a readied one takes it now.
    const now = action === 'ready';
    const free = { slotLevel: null, spent: 0, mark: false }, slot = { slotLevel: 1, spent: now ? 1 : 0, mark: false };
    const usedNow = async () => (await sheet()).spellcasting.innate?.[0]?.used ?? 0;
    expect(await take(gift(0))).toEqual(free);
    expect(await usedNow()).toBe(now ? 1 : 0);
    expect(await take(gift(0), { slotLevel: 1 })).toEqual(slot);
    expect(await usedNow()).toBe(0);
    expect(await take(gift(1), { slotLevel: 1 })).toEqual(slot);
    // On the list alone it is the slot, named or not; from the feature alone its use, though a level is named.
    expect(await take({ ...gift(0), featuresAndTraits: [] })).toEqual(slot);
    expect(await take({ ...gift(0), featuresAndTraits: [] }, { slotLevel: 1 })).toEqual(slot);
    // The use spent: the slot goes though none is named.
    expect(await take(gift(1))).toEqual(slot);
    await prisma.spellTemplate.create({ data: { campaignId, name, level: 1, castingTime: time, source: 'custom', gameSystem: 'FIFTH_EDITION' } });
    const alone = { ...gift(0), spellcasting: { ...gift(0).spellcasting, spells: [] } };
    expect(await take(alone)).toEqual(free);
    expect(await take(alone, { slotLevel: 1 })).toEqual(free);
    // From the feature alone and spent: refused, a warning where slots are not automatic.
    const gone = { ...gift(1), spellcasting: { ...gift(1).spellcasting, spells: [] } };
    expect(await take(gone)).toBe(`The free use of ${name} is spent.`);
    expect(await take(gone, { slotLevel: 1 })).toBe(`The free use of ${name} is spent.`);
    await settings({}, { slotsOnCast: 'suggest' });
    expect(await take(gone)).toEqual({ ...free, mark: false, warned: true });
    await settings({});
    expect(await take(gone, {}, gm)).toEqual({ ...free, mark: false, warned: true });
    if (!now) return;
    // Listed but not prepared: the free use while it is left, and no slot once it is spent.
    const listed = (used: number) => ({ ...gift(used), spellcasting: { ...gift(used).spellcasting, spells: [{ ...spellOf(name, 1, time), prepared: false }] } });
    expect(await take(listed(0))).toEqual(free);
    await settings({}, { standardActions: 'auto' });
    expect(await take(listed(1))).toBe(`${name} is not prepared`);
    await settings({});
    // No slot left: the free use still goes, the slot is refused.
    const empty = { ...gift(0), spellcasting: { ...gift(0).spellcasting, slots: { 1: { total: 1, expended: 1 } } } };
    expect(await take(empty)).toEqual(free);
    expect(await take(empty, { slotLevel: 1 })).toBe('No level 1 slot left');
    expect(await take({ ...empty, spellcasting: { ...empty.spellcasting, innate: gift(1).spellcasting.innate } })).toBe('No level 1 slot left');
  });

  it('ticks the feature\'s use or cost and the pact slot it takes, as the campaign spends slots', async () => {
    await start();
    const gift = (more: Record<string, unknown>) => ({ name: 'Test Gift', effects: [{ name: 'Test Gift', source: { kind: 'feature', name: 'Test Gift' }, modifiers: [{ kind: 'spell', spell: 'Test Rune', level: 1, noSlot: true, ...more }] }] });
    const take = async (features: unknown[], more: Record<string, unknown> = {}, pact = 0) => {
      await setSheet({ featuresAndTraits: features, concentration: null, spellcasting: { ...SHEET.spellcasting, pactSlots: { level: 1, total: 1, expended: pact } } });
      await call(gm, 'economy.set', { tokenId: 'mira', patch: { action: false, readied: null } });
      const { error, warning } = await call(player, 'economy.use', { tokenId: 'mira', action: 'ready', trigger: 'The door opens', spell: { name: 'Test Rune' }, endsConcentration: true, ...more });
      const data = await sheet();
      return { error, marked: /Mark the use/.test(warning ?? ''), used: data.spellcasting.innate?.[0]?.used ?? 0, pact: data.spellcasting.pactSlots.expended, pool: data.featuresAndTraits[1]?.uses.used };
    };
    const once = gift({ uses: { max: 1, recharge: 'long' }, pactSlot: true });
    expect(await take([once])).toMatchObject({ used: 1, pact: 1, marked: false });
    // No pact slot left: refused, and the use is not ticked.
    expect(await take([once], {}, 1)).toMatchObject({ error: 'No pact slot left', used: 0 });
    // Taken from a pool.
    const pooled = [gift({ cost: { from: 'Test Pool', amount: 2 } }), { name: 'Test Pool', uses: { max: 3, used: 0, recharge: 'long' } }];
    expect(await take(pooled)).toMatchObject({ pool: 2, used: 0 });
    await settings({}, { slotsOnCast: 'suggest' });
    expect(await take([once], { spendSlot: false })).toMatchObject({ used: 0, pact: 0, marked: false });
    await settings({}, { slotsOnCast: 'manual' });
    expect(await take([once])).toMatchObject({ used: 0, pact: 0, marked: true });
    await settings({});
  });

  it('is spoken as it is readied: not by a caster that is gagged, and not again when it is let go', async () => {
    const spells = SHEET.spellcasting.spells.map((s) => ({ ...s, components: 'V, S' }));
    await setSheet({ spellcasting: { ...SHEET.spellcasting, spells } });
    await settings({}, { effects: 'auto' });
    await place({}, { conditions: ['Gagged'] });
    await start();
    expect((await ready({ name: 'Rare Burst', slotLevel: 3 })).error).toBe('Rare Burst has a verbal component, and the caster cannot speak now');
    expect(await slotsUsed(3)).toBe(0);
    await place();
    expect((await ready({ name: 'Rare Burst', slotLevel: 3 })).ok).toBe(true);
    await place({}, { conditions: ['Gagged'] });
    await next();
    await letGo();
    expect((await call(player, 'combat.request', { kind: 'cast', actorTokenId: 'mira', mapId, targetTokenIds: [], spell: { name: 'Rare Burst', slotLevel: 3 } })).ok).toBe(true);
  });

  it('closes its card where the concentration breaks before it is answered, and spends no reaction', async () => {
    await start();
    await ready({ name: 'Rare Burst', slotLevel: 3 });
    await next();
    const offered = new Promise<ReactionOffer>((resolve) => player.once('reaction.offer', resolve));
    await call(gm, 'ready.fire', { tokenId: 'mira' });
    const { id } = await offered;
    const closed = new Promise<{ id: string; choice: string }>((resolve) => player.once('reaction.resolved', resolve));
    await breakConcentration();
    expect(await closed).toMatchObject({ id, choice: 'skip' });
    expect((await call(player, 'reaction.resolve', { id, choice: 'use' })).ok).toBe(false);
    expect(economy('mira')?.reaction).toBe(false);
  });

  it('spends no reaction on what was taken back while the card stood open', async () => {
    await start();
    await ready({ name: 'Rare Burst', slotLevel: 3 });
    await next();
    const offered = new Promise<ReactionOffer>((resolve) => player.once('reaction.offer', resolve));
    await call(gm, 'ready.fire', { tokenId: 'mira' });
    const { id } = await offered;
    await call(gm, 'economy.set', { tokenId: 'mira', patch: { readied: null } });
    expect((await call(player, 'reaction.resolve', { id, choice: 'use' })).error).toBe('Nothing is readied any more');
    expect(economy('mira')?.reaction).toBe(false);
  });

  it('is taken once however often it is pressed', async () => {
    await start();
    const answers = await Promise.all([1, 2, 3].map(() => ready({ name: 'Rare Burst', slotLevel: 3 })));
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(await slotsUsed(3)).toBe(1);
  });

  it('is not let go by its player while a concentration save is owed; the DM\'s own press goes on', async () => {
    await settings({}, { concentration: 'suggest' });
    await start();
    expect((await ready({ name: 'Rare Burst', slotLevel: 3 })).ok).toBe(true);
    await owe();
    const offered = new Promise<ReactionOffer>((resolve) => player.once('reaction.offer', resolve));
    await call(gm, 'ready.fire', { tokenId: 'mira' });
    const { id } = await offered;
    expect(await call(player, 'reaction.resolve', { id, choice: 'use' })).toEqual({ ok: false, error: 'Roll the concentration save first.' });
    expect(economy('mira')).toMatchObject({ reaction: false, readied: { spell: { name: 'Rare Burst' } } });
    expect(await concentration()).toMatchObject({ holding: 'readied', pendingSaves: [{ dc: 30 }] });
    expect(await call(gm, 'reaction.resolve', { id, choice: 'use' })).toEqual({ ok: true });
    expect(economy('mira')?.readied?.released).toBe(true);
  });
});

describe('a casting time of a minute', () => {
  const begin = (more: Record<string, unknown> = {}) => call(player, 'economy.use', { tokenId: 'mira', action: 'castLong', spell: { name: 'Alarm', slotLevel: 1 }, ...more });
  const goOn = () => call(player, 'economy.use', { tokenId: 'mira', action: 'castOn' });
  const cast = () => call(player, 'combat.request', { kind: 'cast', actorTokenId: 'mira', mapId, targetTokenIds: [], spell: { name: 'Alarm', slotLevel: 1 } });
  /** The casting as if nine of its ten turns were done already. */
  const almost = () => { const entry = getState(campaignId).combatants.find((c) => c.tokenId === 'mira')!; entry.economy!.casting!.done = 9; };

  it('takes the action and concentration, and no slot', async () => {
    await start();
    expect(await begin()).toMatchObject({ ok: true, economy: { action: true, casting: { spell: { name: 'Alarm', slotLevel: 1 }, rounds: 10, done: 1 } } });
    expect(await concentration()).toMatchObject({ spell: 'Alarm', holding: 'casting' });
    expect(await slotsUsed(1)).toBe(0);
    expect((await goOn()).error).toMatch(/went into the casting already/);
  });

  it('goes on turn by turn, and is cast once it is done, without the action of that turn again', async () => {
    await start();
    await begin();
    await next();
    await next();
    expect(economy('mira')).toMatchObject({ action: false, casting: { done: 1 } });
    almost();
    expect((await goOn()).economy).toMatchObject({ action: true, casting: { done: 10 } });
    await settings({ longCasting: true }, { standardActions: 'auto' });
    expect((await cast()).ok).toBe(true);
    expect(economy('mira')?.casting).toBeUndefined();
    expect(await concentration()).toBeNull();
  });

  it('is cast only once a concentration save it owes is rolled, or on the DM\'s word', async () => {
    await settings({ longCasting: true }, { concentration: 'suggest' });
    await start();
    await begin();
    almost();
    economy('mira')!.casting!.done = 10;
    await owe();
    expect(await cast()).toMatchObject({ ok: false, error: 'Roll the concentration save first.' });
    expect(await cast()).not.toHaveProperty('anyway');
    const asDm = (more: Record<string, unknown> = {}) => call(gm, 'combat.request', { kind: 'cast', actorTokenId: 'mira', mapId, targetTokenIds: [], spell: { name: 'Alarm', slotLevel: 1 }, ...more });
    expect(await asDm()).toMatchObject({ ok: false, error: 'Roll the concentration save first.', anyway: true });
    expect(economy('mira')?.casting).toBeDefined();
    expect(await asDm({ anyway: true })).toMatchObject({ ok: true });
    expect(economy('mira')?.casting).toBeUndefined();
  });

  it('is lost by a failed save in Suggest too', async () => {
    await settings({}, { concentration: 'suggest' });
    await start();
    await begin();
    await owe();
    player.emit('concentration.roll', { characterId: charId });
    await soon(async () => expect(await concentration()).toBeNull());
    await soon(() => expect(economy('mira')?.casting).toBeUndefined());
  });

  it('is broken off by a turn without its action, and by a broken concentration, and keeps the slot', async () => {
    await start();
    await begin();
    await next();
    await next();
    expect(await hooksDuring(player, next, 'The casting of Alarm is broken off: the turn ended without its action. No slot is spent.')).toEqual(['The casting of Alarm is broken off: the turn ended without its action. No slot is spent.']);
    expect(economy('mira')?.casting).toBeUndefined();
    expect(await concentration()).toBeNull();
    await next();
    await begin();
    expect(await hooksDuring(player, breakConcentration, 'The concentration is over: the casting of Alarm is broken off. No slot is spent.')).toContain('The concentration is over: the casting of Alarm is broken off. No slot is spent.');
    expect(economy('mira')?.casting).toBeUndefined();
    expect(await slotsUsed(1)).toBe(0);
  });

  /** The page saves the sheet over HTTP, and the server sends it: the hook that follows the sheet is told as there. */
  const sheetSaved = async (change: Record<string, unknown>) => {
    await setSheet(change);
    const character = await prisma.character.findUniqueOrThrow({ where: { id: charId } });
    await emitCharacterUpdated(campaignId, character, { characterId: charId, userId: playerId, tokensChanged: false });
  };

  it('is not told as broken off where the sheet now concentrates on the spell itself, and is where it does on another', async () => {
    const long = { ...SHEET.spellcasting, spells: [...SHEET.spellcasting.spells, spellOf('Rare Vigil', 1, '1 minute', true)] };
    await setSheet({ spellcasting: long });
    await start();
    const vigil = { spell: { name: 'Rare Vigil', slotLevel: 1 } };
    await begin(vigil);
    economy('mira')!.casting!.done = 10;
    expect(await hooksDuring(player, () => sheetSaved({ concentration: { spell: 'rare vigil' } }))).toEqual([]);
    expect(economy('mira')?.casting).toBeUndefined();
    await call(gm, 'economy.set', { tokenId: 'mira', patch: { action: false } });
    await begin({ ...vigil, endsConcentration: true });
    expect(await hooksDuring(player, () => sheetSaved({ concentration: { spell: 'Rare Snare' } }), 'The concentration is over: the casting of Rare Vigil is broken off. No slot is spent.')).toEqual(['The concentration is over: the casting of Rare Vigil is broken off. No slot is spent.']);
  });

  it('is still held, on the sheet too, where the cast failed late', async () => {
    await start();
    await begin();
    economy('mira')!.casting!.done = 10;
    const failed = jest.spyOn(prisma.combatEvent, 'upsert').mockRejectedValueOnce(new Error('store down') as never);
    expect((await cast()).ok).toBe(false);
    failed.mockRestore();
    expect(economy('mira')?.casting).toMatchObject({ done: 10 });
    expect(await concentration()).toMatchObject({ spell: 'Alarm', holding: 'casting' });
    expect((await cast()).ok).toBe(true);
    expect(await concentration()).toBeNull();
  });

  it('counts for the spell as it was begun, the ritual or not', async () => {
    await settings({ longCasting: true }, { standardActions: 'auto' });
    await start();
    await begin({ ritual: true });
    economy('mira')!.casting!.done = 110;
    expect((await cast()).error).toMatch(/begin its casting first/);
    expect(economy('mira')?.casting).toBeDefined();
    expect((await call(player, 'combat.request', { kind: 'cast', actorTokenId: 'mira', mapId, targetTokenIds: [], spell: { name: 'Alarm' }, castFrom: 'ritual' })).ok).toBe(true);
    expect(economy('mira')?.casting).toBeUndefined();
    const { data } = await prisma.combatEvent.findFirstOrThrow({ where: { campaignId }, orderBy: { createdAt: 'desc' } });
    expect((data as { spell?: object }).spell).toMatchObject({ name: 'Alarm', ritual: true });
  });

  it('tells the DM alone of the new rule as a casting begins, once, and keeps the choice', async () => {
    const told: string[][] = [[], []];
    const take = (at: number) => (hook: { effect: string; text: string }) => { if (hook.effect === 'Rules') told[at].push(hook.text); };
    const [byGm, byPlayer] = [take(0), take(1)];
    gm.on('effect.hook', byGm);
    player.on('effect.hook', byPlayer);
    await start();
    expect((await begin()).ok).toBe(true);
    await soon(() => expect(told[0]).not.toEqual([]));
    await call(gm, 'economy.set', { tokenId: 'mira', patch: { action: false, casting: null } });
    expect((await begin()).ok).toBe(true);
    await sleep(QUIET_MS);
    gm.off('effect.hook', byGm);
    player.off('effect.hook', byPlayer);
    expect(told[0]).toEqual([expect.stringContaining('Long casting times')]);
    expect(told[1]).toEqual([]);
    expect(await storedRules()).toEqual({ longCasting: true });
  });

  it('refuses the spell with one action in auto, warns in suggest, and lets it pass with the rule off and outside a fight', async () => {
    await settings({ longCasting: true }, { standardActions: 'auto' });
    expect((await cast()).ok).toBe(true);
    await start();
    expect((await cast()).error).toBe('Alarm takes the action of 10 turns in a row: begin its casting first');
    expect(economy('mira')?.action).toBe(false);
    await settings({ longCasting: true }, { standardActions: 'suggest' });
    expect((await cast()).warning).toMatch(/begin its casting first/);
    await call(gm, 'economy.set', { tokenId: 'mira', patch: { action: false } });
    await settings({ longCasting: false }, { standardActions: 'auto' });
    expect((await cast()).ok).toBe(true);
  });

  it('takes ten minutes more as a ritual, and is refused for a spell of one action', async () => {
    await start();
    expect((await begin({ ritual: true })).economy?.casting).toMatchObject({ rounds: 110, spell: { slotLevel: null } });
    await next();
    expect((await call(player, 'economy.use', { tokenId: 'mira', action: 'castLong', spell: { name: 'Alarm' } })).error).toMatch(/own turn/);
    await next();
    expect((await call(player, 'economy.use', { tokenId: 'mira', action: 'castLong', spell: { name: 'Rare Burst' }, endsConcentration: true })).error).toBe('Rare Burst has no casting time of a minute or more');
  });
});

describe('a held concentration spell that is cast', () => {
  const long = (name: string) => spellOf(name, 1, '1 minute', true);
  const rows = () => prisma.activeEffect.findMany({ where: { campaignId, concentrationOf: charId } });
  const bless = (socket: ClientSocket, more: Record<string, unknown> = {}) =>
    call(socket, 'combat.request', { kind: 'effect', actorTokenId: 'mira', mapId, targetTokenIds: ['ghoul'], spell: { name: 'Bless', slotLevel: 1 }, ...more }) as Promise<Answer & { eventId?: string }>;
  /** Bless held by Mira and ready to go off. */
  const held = {
    readied: async () => {
      await setSheet({ spellcasting: { ...SHEET.spellcasting, spells: [spellOf('Bless', 1, '1 action', true)] } });
      await start();
      expect((await call(player, 'economy.use', { tokenId: 'mira', action: 'ready', trigger: 'The door opens', spell: { name: 'Bless', slotLevel: 1 } })).ok).toBe(true);
      const offered = new Promise<ReactionOffer>((resolve) => player.once('reaction.offer', resolve));
      await call(gm, 'ready.fire', { tokenId: 'mira' });
      expect((await call(player, 'reaction.resolve', { id: (await offered).id, choice: 'use' })).ok).toBe(true);
    },
    casting: async () => {
      await setSheet({ spellcasting: { ...SHEET.spellcasting, spells: [long('Bless')] } });
      await start();
      expect((await call(player, 'economy.use', { tokenId: 'mira', action: 'castLong', spell: { name: 'Bless', slotLevel: 1 } })).ok).toBe(true);
      economy('mira')!.casting!.done = 10;
    },
  };
  const both = ['readied', 'casting'] as const;
  /** The player's page saves its cast: the spell's concentration, begun by its own clock. */
  const pageSaves = async () => {
    const score = { score: 10, modifier: 0 };
    const whole = {
      class: 'Wizard', level: 5, race: 'Human', proficiencyBonus: 3,
      stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
    };
    const slots = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((level) => [level, { total: 4, expended: 0 }]));
    const { character } = (await page.get(`/api/characters/${charId}`)).body;
    const saved = await page.put(`/api/characters/${charId}`).send({ data: { ...character.data, ...whole, spellcasting: { ...character.data.spellcasting, slots }, concentration: { spell: 'Bless', startedAt: new Date(Date.now() + 5).toISOString() } }, updatedAt: character.updatedAt });
    expect(saved.body.validationErrors ?? []).toEqual([]);
    expect(saved.status).toBe(200);
  };

  it.each(both)('keeps what the DM\'s cast for a character put on, until its concentration ends (%s)', async (how) => {
    await settings({}, { effects: 'auto', concentration: 'auto' });
    await held[how]();
    expect((await bless(gm)).ok).toBe(true);
    expect(await rows()).toHaveLength(1);
    expect(await concentration()).toMatchObject({ spell: 'Bless', startedAt: expect.any(String) });
    expect(await concentration()).not.toHaveProperty('holding');
    await sleep(QUIET_MS);
    expect(await rows()).toHaveLength(1);
    await breakConcentration();
    expect(await concentration()).toBeNull();
    expect(await rows()).toEqual([]);
  });

  it.each(both)('keeps what the player\'s own cast put on once the DM applies it and the page has saved (%s)', async (how) => {
    await settings({}, { effects: 'suggest', concentration: 'auto' });
    await held[how]();
    const { ok, eventId } = await bless(player);
    expect(ok).toBe(true);
    await pageSaves();
    expect((await call(gm, 'combat.apply', { eventId })).ok).toBe(true);
    expect(await rows()).toHaveLength(1);
    await breakConcentration();
    expect(await rows()).toEqual([]);
  });

  it.each(both)('is still held where its cast is refused, and nothing is put on (%s)', async (how) => {
    await settings({}, { effects: 'auto', concentration: 'auto' });
    await held[how]();
    const before = await concentration();
    const failed = jest.spyOn(prisma.combatEvent, 'upsert').mockRejectedValueOnce(new Error('store down') as never);
    expect((await bless(gm)).ok).toBe(false);
    failed.mockRestore();
    expect(how === 'readied' ? economy('mira')?.readied?.released : economy('mira')?.casting?.done).toBeTruthy();
    expect(await concentration()).toEqual(before);
    expect(await rows()).toEqual([]);
  });

  it('begins none where the campaign keeps concentration by hand', async () => {
    await settings({}, { effects: 'auto', concentration: 'manual' });
    await held.readied();
    expect((await bless(gm)).ok).toBe(true);
    expect(await concentration()).toBeNull();
  });
});

describe('a creature without a sheet that holds a spell', () => {
  /** A creature's casting time is the library's: none of its own. */
  beforeAll(async () => { await prisma.spellTemplate.create({ data: { campaignId, name: 'Rare Rite', level: 1, castingTime: '1 minute', source: 'custom', gameSystem: 'FIFTH_EDITION' } }); });
  beforeAll(async () => { await prisma.spellTemplate.create({ data: { campaignId, name: 'Rare Vow', level: 1, castingTime: '1 minute', concentration: true, source: 'custom', gameSystem: 'FIFTH_EDITION' } }); });
  afterAll(async () => { await prisma.spellTemplate.deleteMany({ where: { campaignId } }); });

  type Held = { spell: string; holding?: string } | undefined;
  const held = async () => (readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'ghoul') as { creatureState?: { concentration?: Held } }).creatureState?.concentration;
  const ready = (name: string, socket = gm, more: Record<string, unknown> = {}) => call(socket, 'economy.use', { tokenId: 'ghoul', action: 'ready', trigger: 'The door opens', spell: { name, slotLevel: 1 }, ...more });
  const rows = () => prisma.activeEffect.findMany({ where: { campaignId, concentrationOf: 'ghoul' } });
  /** The ghoul's turn, with a Bless of its own running on Mira. */
  const blessing = async (concentrationRule: string) => {
    await settings({}, { effects: 'auto', concentration: concentrationRule });
    expect((await call(gm, 'combat.request', { kind: 'effect', actorTokenId: 'ghoul', mapId, targetTokenIds: ['mira'], spell: { name: 'Bless', slotLevel: 1 } })).ok).toBe(true);
    expect(await rows()).toHaveLength(1);
    await start();
    await next();
  };

  it('ends its old concentration as it readies any spell, and holds that one by concentration', async () => {
    await blessing('auto');
    expect((await ready('Rare Burst')).ok).toBe(true);
    expect(await held()).toMatchObject({ spell: 'Rare Burst', holding: 'readied' });
    expect(await rows()).toEqual([]);
  });

  it('asks the DM first in Suggest, and takes nothing before the yes', async () => {
    await blessing('suggest');
    expect((await ready('Rare Burst')).error).toBe('ghoul is concentrating on Bless. Readying Rare Burst ends it.');
    expect(economy('ghoul')).toMatchObject({ action: false });
    expect(await held()).toMatchObject({ spell: 'Bless' });
    expect((await ready('Rare Burst', gm, { endsConcentration: true })).ok).toBe(true);
    expect(await held()).toMatchObject({ holding: 'readied' });
  });

  it('answers a player who controls it the same whether it concentrates or not, and tells the DM what ended', async () => {
    await place({ controlledBy: playerId });
    await settings({}, { effects: 'auto', concentration: 'suggest' });
    await start();
    await next();
    const free = await ready('Rare Burst', player);
    expect(free.ok).toBe(true);
    // The same turn of a new fight.
    clearState(campaignId);
    setState(campaignId, order());
    await start();
    await next();
    await call(gm, 'token.creature.update', { mapId, tokenId: 'ghoul', concentration: { start: { spell: 'Bless' } } });
    let answer: Answer | undefined;
    const heard: string[] = [];
    const take = (hook: { text: string }) => heard.push(hook.text);
    player.on('effect.hook', take);
    const told = await hooksDuring(gm, async () => { answer = await ready('Rare Burst', player); });
    player.off('effect.hook', take);
    const plain = (a: Answer | undefined) => JSON.parse(JSON.stringify(a, (key, value: unknown) => (key === 'id' ? undefined : value)));
    expect(plain(answer)).toEqual(plain(free));
    expect(heard).toEqual([]);
    expect(told).toEqual([expect.stringContaining('its concentration on Bless ended')]);
    expect(await held()).toMatchObject({ spell: 'Rare Burst', holding: 'readied' });
  });

  it('loses the spell with its concentration, and the concentration with the spell', async () => {
    await settings({}, { concentration: 'auto' });
    await start();
    await next();
    await ready('Rare Burst');
    expect(await hooksDuring(gm, () => call(gm, 'token.creature.update', { mapId, tokenId: 'ghoul', concentration: { end: true } }), 'The concentration is over: the readied Rare Burst is lost. Its slot stays spent.')).toEqual(['The concentration is over: the readied Rare Burst is lost. Its slot stays spent.']);
    expect(economy('ghoul')?.readied).toBeUndefined();
    await call(gm, 'economy.set', { tokenId: 'ghoul', patch: { action: false } });
    await ready('Rare Burst');
    await next();
    await next();
    expect(economy('ghoul')?.readied).toBeUndefined();
    expect(await held()).toBeUndefined();
    await ready('Rare Burst');
    gm.emit('initiative.end');
    await soon(async () => expect(await held()).toBeUndefined());
  });

  /** Damage came in while the ghoul concentrates: a save no d20 makes. */
  const owe = async () => {
    const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => {
      const state = t.creatureState as { concentration?: object } | undefined;
      return t.id === 'ghoul' ? { ...t, creatureState: { ...state, concentration: { ...state?.concentration, pendingSaves: [{ dc: 30, damage: 60 }] } } } : t;
    });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
  };

  it('loses it to a failed save in Suggest too', async () => {
    await settings({}, { concentration: 'suggest' });
    await start();
    await next();
    await ready('Rare Burst');
    await owe();
    await call(gm, 'token.creature.update', { mapId, tokenId: 'ghoul', concentration: { save: 'roll' } });
    await soon(async () => expect(await held()).toBeUndefined());
    await soon(() => expect(economy('ghoul')?.readied).toBeUndefined());
  });

  it('casts a long casting that owes a save only on the DM\'s word', async () => {
    await settings({}, { concentration: 'suggest' });
    await start();
    await next();
    expect((await call(gm, 'economy.use', { tokenId: 'ghoul', action: 'castLong', spell: { name: 'Rare Rite', slotLevel: 1 } })).ok).toBe(true);
    economy('ghoul')!.casting!.done = 10;
    await owe();
    const cast = (more: Record<string, unknown> = {}) => call(gm, 'combat.request', { kind: 'cast', actorTokenId: 'ghoul', mapId, targetTokenIds: [], spell: { name: 'Rare Rite', slotLevel: 1 }, ...more });
    expect(await cast()).toMatchObject({ ok: false, error: 'Roll the concentration save first.', anyway: true });
    expect(economy('ghoul')?.casting).toBeDefined();
    expect(await cast({ anyway: true })).toMatchObject({ ok: true });
    expect(economy('ghoul')?.casting).toBeUndefined();
    await soon(async () => expect(await held()).toBeUndefined());
  });

  it.each(['auto', 'suggest'])('owes a save for damage, and a failed one loses the spell, in %s', async (mode) => {
    await place({ hp: { current: 200, max: 200, temp: 0 } });
    await settings({}, { concentration: mode });
    await start();
    await next();
    await ready('Rare Burst');
    // DC 30: no d20 makes it.
    expect((await call(gm, 'token.damage', { mapId, tokenId: 'ghoul', parts: [{ amount: 60 }] })).ok).toBe(true);
    if (mode === 'suggest') {
      await soon(async () => expect(await held()).toMatchObject({ spell: 'Rare Burst', holding: 'readied', pendingSaves: [{ dc: 30, damage: 60 }] }));
      await call(gm, 'token.creature.update', { mapId, tokenId: 'ghoul', concentration: { save: 'roll' } });
    }
    await soon(async () => expect(await held()).toBeUndefined());
    await soon(() => expect(economy('ghoul')?.readied).toBeUndefined());
  });

  const creature = (action: 'castLong' | 'castOn') => call(gm, 'economy.use', { tokenId: 'ghoul', action, ...(action === 'castLong' && { spell: { name: 'Rare Rite', slotLevel: 1 } }) });

  it('begins a long casting, goes on with it turn by turn, and casts it once it is done', async () => {
    await start();
    await next();
    expect((await creature('castLong')).ok).toBe(true);
    expect(economy('ghoul')).toMatchObject({ action: true, casting: { spell: { name: 'Rare Rite' }, rounds: 10, done: 1 } });
    expect(await held()).toMatchObject({ spell: 'Rare Rite', holding: 'casting' });
    await next();
    await next();
    expect((await creature('castOn')).ok).toBe(true);
    expect(economy('ghoul')).toMatchObject({ action: true, casting: { done: 2 } });
    await next();
    await next();
    economy('ghoul')!.casting!.done = 9;
    expect((await creature('castOn')).ok).toBe(true);
    expect((await call(gm, 'combat.request', { kind: 'cast', actorTokenId: 'ghoul', mapId, targetTokenIds: [], spell: { name: 'Rare Rite', slotLevel: 1 } })).ok).toBe(true);
    await soon(() => expect(economy('ghoul')?.casting).toBeUndefined());
    await soon(async () => expect(await held()).toBeUndefined());
  });

  it('breaks a long casting off after a turn without the action', async () => {
    await start();
    await next();
    await creature('castLong');
    await next();
    await next();
    expect(await hooksDuring(gm, next, 'The casting of Rare Rite is broken off: the turn ended without its action. No slot is spent.')).toEqual(['The casting of Rare Rite is broken off: the turn ended without its action. No slot is spent.']);
    expect(economy('ghoul')?.casting).toBeUndefined();
    expect(await held()).toBeUndefined();
  });

  // The stat block's Cast with no target says it by these two, in this order (SpellGroups.tsx).
  it('keeps what a finished long casting has put down as the DM casts it with no target, and tells of no break', async () => {
    await start();
    await next();
    expect((await call(gm, 'economy.use', { tokenId: 'ghoul', action: 'castLong', spell: { name: 'Rare Vow', slotLevel: 1 } })).ok).toBe(true);
    economy('ghoul')!.casting!.done = 10;
    const area = await prisma.mapArea.create({ data: { mapId, shape: 'sphere', anchorX: 0, anchorY: 0, sizeFt: 10, concentrationOf: 'ghoul' } });
    expect((await call(gm, 'token.creature.update', { mapId, tokenId: 'ghoul', concentration: { start: { spell: 'Rare Vow' } } })).ok).toBe(true);
    expect((await call(gm, 'economy.set', { tokenId: 'ghoul', patch: { casting: null } })).ok).toBe(true);
    expect(economy('ghoul')?.casting).toBeUndefined();
    expect(await held()).toMatchObject({ spell: 'Rare Vow' });
    expect((await held())?.holding).toBeUndefined();
    expect(await prisma.mapArea.count({ where: { id: area.id } })).toBe(1);
    await next();
    expect(await hooksDuring(gm, next)).toEqual([]);
  });

  it('ends the holding as the DM casts a long casting that needs no concentration with no target', async () => {
    await start();
    await next();
    await creature('castLong');
    economy('ghoul')!.casting!.done = 10;
    expect((await call(gm, 'economy.set', { tokenId: 'ghoul', patch: { casting: null } })).ok).toBe(true);
    expect(await held()).toBeUndefined();
    await next();
    expect(await hooksDuring(gm, next)).toEqual([]);
  });

  it('holds nothing by hand where the campaign keeps concentration by hand', async () => {
    await blessing('manual');
    expect((await ready('Rare Burst')).ok).toBe(true);
    expect(await held()).toBeUndefined();
  });
});

it.each([
  ['with what it puts on', { kind: 'effect', targetTokenIds: ['mira'] }, 1],
  ['cast at nobody', { kind: 'cast', targetTokenIds: [] }, 0],
])('a creature\'s own concentration on a readied spell begins as it is let go, %s', async (_how, asked, rows) => {
  const held = async () => (readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'ghoul') as { creatureState?: { concentration?: object } }).creatureState?.concentration;
  await settings({}, { effects: 'auto', concentration: 'auto' });
  await start();
  await next();
  await call(gm, 'economy.use', { tokenId: 'ghoul', action: 'ready', trigger: 'The door opens', spell: { name: 'Bless', slotLevel: 1 } });
  expect(await held()).toMatchObject({ spell: 'Bless', holding: 'readied' });
  const offered = new Promise<ReactionOffer>((resolve) => gm.once('reaction.offer', resolve));
  await call(gm, 'ready.fire', { tokenId: 'ghoul' });
  expect((await call(gm, 'reaction.resolve', { id: (await offered).id, choice: 'use' })).ok).toBe(true);
  expect(await held()).toBeUndefined();
  expect((await call(gm, 'combat.request', { ...asked, actorTokenId: 'ghoul', mapId, spell: { name: 'Bless', slotLevel: 1 } })).ok).toBe(true);
  expect(await held()).toMatchObject({ spell: 'Bless' });
  expect(await held()).not.toHaveProperty('holding');
  expect(await prisma.activeEffect.count({ where: { campaignId, concentrationOf: 'ghoul' } })).toBe(rows);
});
