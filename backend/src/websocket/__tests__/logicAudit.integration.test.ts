// Added for Mistwarden on 2026-12-14.
/**
 * Logic audit of 2026-12-14: what a fast double click, a second tab, or a
 * request sent at the wrong moment may do to a character's resources. Each
 * test fires the same request twice at once (two sockets of one player, as
 * two tabs) or at a stale target, and states the invariant the rules ask for:
 * a slot spent at most once per cast, the counters within their totals, one
 * row per effect, one answer per proposal.
 *
 * Several of these state what the app should do and do not hold yet; the
 * audit (logic-audit-2026-12-14) names the finding each one belongs to.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { castSpellEffect } from '../../utils/rules/effects/upcast';
import { clearState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let wizardChar: string;
let fighterChar: string;
let gm: ClientSocket;
let tabA: ClientSocket;
let tabB: ClientSocket;
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; applied?: string[]; pending?: string[]; ended?: boolean };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ROUNDS = 5;

const goblin = `goblin-${runId}`;
const fighterToken = `fighter-${runId}`;
const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 5, y: 5 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const stats = { strength: { score: 14 }, dexterity: { score: 10 }, constitution: { score: 12 }, intelligence: { score: 18 }, wisdom: { score: 10 }, charisma: { score: 10 } };
const wizardSheet = (slots: Record<string, { total: number; expended: number }> = { '3': { total: 2, expended: 0 } }) => ({
  characterName: 'Ilse', level: 5, proficiencyBonus: 3, stats, hp: { current: 20, maximum: 20, temporary: 0 },
  spellcasting: { ability: 'intelligence', slots },
});
const fighterSheet = (over: Record<string, unknown> = {}) => ({
  characterName: 'Brann', level: 3, proficiencyBonus: 2, stats, hp: { current: 5, maximum: 30, temporary: 0 },
  hitDice: [{ class: 'Fighter', die: 'd10', maximum: 3, remaining: 1 }], deathSaves: { successes: 0, failures: 0 }, ...over,
});
const sheetOf = async <T>(id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as T;
/** The fighter's sheet once it is as expected (a busy runner takes longer than any fixed wait), or as it is after 8 s. */
const fighterWhen = async <T>(ok: (sheet: T) => boolean): Promise<T> => {
  for (let i = 0; i < 160; i += 1) {
    const sheet = await sheetOf<T>(fighterChar);
    if (ok(sheet)) return sheet;
    await sleep(50);
  }
  return sheetOf<T>(fighterChar);
};
const slot3 = async () => (await sheetOf<{ spellcasting: { slots: Record<string, { expended: number }> } }>(wizardChar)).spellcasting.slots['3'].expended;
const setAutomation = (automation: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation } });
const putOnGoblin = async (effect: unknown) => (await call(gm, 'effect.apply', { targets: [{ tokenId: goblin }], sourceTokenId: goblin, effect })).applied![0];
const entry = (tokenId: string, characterId: string | null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: characterId ? 'player' : 'npc', disposition: null, characterId,
});

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player'].map((name) =>
    prisma.user.create({ data: { email: `audit-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Audit ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Audit ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  wizardChar = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Ilse', gameSystem: 'FIFTH_EDITION', data: toJson(wizardSheet()) } })).id;
  fighterChar = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(fighterSheet()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [wizardChar, fighterChar] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Keep', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: [],
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  // Two tabs of one player: what a second device, or a click repeated before the first answer, sends.
  tabA = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  tabB = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  open.push(gm, tabA, tabB);
});

beforeEach(async () => {
  clearState(campaignId);
  await setAutomation({});
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson(wizardSheet()) } });
  await prisma.character.update({ where: { id: fighterChar }, data: { data: toJson(fighterSheet()) } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok(goblin, { disposition: 'hostile' }),
    tok(fighterToken, { characterId: fighterChar, controlledBy: playerId, type: 'player' }),
  ]) } });
});

afterAll(async () => {
  clearState(campaignId);
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('effect.dispel (finding: the slot is spent before the row is known to be there)', () => {
  it('two Dispels of one effect at once spend one slot, and only one ends it', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson(wizardSheet()) } });
      const id = await putOnGoblin(castSpellEffect(srdSpellEffect('Haste')!, 3));
      const answers = await Promise.all([
        call(tabA, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar }),
        call(tabB, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar }),
      ]);
      expect(answers.filter((a) => a.ok && a.ended)).toHaveLength(1);
      expect(await slot3()).toBe(1);
    }
    // Ten dispels in this second reach the player's dispel ceiling (10 a second): let it pass before the next test.
    await sleep(1100);
  });

  it('a Dispel of an effect ended a moment ago spends nothing', async () => {
    const id = await putOnGoblin(castSpellEffect(srdSpellEffect('Haste')!, 3));
    expect(await call(tabA, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: true, ended: true });
    // The second click of a double click: the row is gone (a lethargy row took its place).
    expect(await call(tabB, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: false });
    expect(await slot3()).toBe(1);
  });
});

describe('effect.dispel and the Spell slots on cast rule (finding: takeSpellSlot ignores slotsOnCast)', () => {
  it('manual: spends no slot, the player counts by hand', async () => {
    await setAutomation({ slotsOnCast: 'manual' });
    const id = await putOnGoblin(castSpellEffect(srdSpellEffect('Haste')!, 3));
    expect(await call(tabA, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: true, ended: true });
    expect(await slot3()).toBe(0);
  });

  it('manual: is not refused for a sheet that keeps no slots of that level', async () => {
    await setAutomation({ slotsOnCast: 'manual' });
    await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson(wizardSheet({ '3': { total: 2, expended: 2 } })) } });
    const id = await putOnGoblin(castSpellEffect(srdSpellEffect('Haste')!, 3));
    expect(await call(tabA, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: true, ended: true });
  });
});

describe('effect.apply (finding: no dedupe, a double click puts two rows on)', () => {
  it('the same effect from the same source on the same creature twice at once is one row', async () => {
    // Reckless Attack's switch (AttacksList.tsx): the player's own character, applied at once, no DM in the loop.
    const reckless = { name: 'Reckless', source: { kind: 'feature', name: 'Reckless Attack' }, modifiers: [], duration: { rounds: 1 } };
    const request = { targets: [{ characterId: fighterChar }], effect: reckless, sourceCharacterId: fighterChar };
    const answers = await Promise.all([call(tabA, 'effect.apply', request), call(tabB, 'effect.apply', request)]);
    expect(answers.every((a) => a.ok)).toBe(true);
    expect(await prisma.activeEffect.count({ where: { campaignId, targetCharacterId: fighterChar } })).toBe(1);
  });
});

describe('effect.accept (holds: an atomic pending flag)', () => {
  it('two accepts of one proposal at once put it in force once', async () => {
    const proposed = await call(tabA, 'effect.apply', { targets: [{ tokenId: goblin }], effect: srdSpellEffect('Bane'), sourceCharacterId: wizardChar });
    const id = proposed.pending![0];
    const [first, second] = await Promise.all([call(gm, 'effect.accept', { id }), call(gm, 'effect.accept', { id })]);
    expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1);
    expect(await prisma.activeEffect.count({ where: { campaignId, targetTokenId: goblin, pending: false } })).toBe(1);
  });
});

describe('character.hitdice.spend with heal (finding: the die is rolled and logged before the lock)', () => {
  it('two spends of the last Hit Die at once spend it once, heal once and log one roll', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await prisma.character.update({ where: { id: fighterChar }, data: { data: toJson(fighterSheet()) } });
      await prisma.diceRoll.deleteMany({ where: { campaignId } });
      tabA.emit('character.hitdice.spend', { characterId: fighterChar, index: 0, heal: true });
      tabB.emit('character.hitdice.spend', { characterId: fighterChar, index: 0, heal: true });
      await fighterWhen<{ hitDice: Array<{ remaining: number }> }>((sheet) => sheet.hitDice[0].remaining === 0);
      // The second spend, the one that must change nothing, has its time too.
      await sleep(600);
      const sheet = await sheetOf<{ hitDice: Array<{ remaining: number }>; hp: { current: number } }>(fighterChar);
      expect(sheet.hitDice[0].remaining).toBe(0);
      expect(sheet.hp.current).toBeLessThanOrEqual(5 + 10 + 1);
      // The invariant that can break: a roll in the log the sheet never got.
      expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(1);
    }
  });
});

describe('deathSave.roll (finding: off its turn in a fight it is applied, not refused)', () => {
  it('is not counted while another creature has the turn', async () => {
    await prisma.character.update({ where: { id: fighterChar }, data: { data: toJson(fighterSheet({ hp: { current: 0, maximum: 30, temporary: 0 } })) } });
    setState(campaignId, { active: true, round: 2, currentTokenId: goblin, combatants: [entry(goblin, null), entry(fighterToken, fighterChar)] });
    // Three hand-rolled 20s off the turn (the socket takes a typed d20): none may count.
    for (let i = 0; i < 3; i++) tabA.emit('deathSave.roll', { characterId: fighterChar, result: 20 });
    await sleep(600);
    const sheet = await sheetOf<{ hp: { current: number }; deathSaves: { successes: number } }>(fighterChar);
    expect(sheet.hp.current).toBe(0);
    expect(sheet.deathSaves.successes).toBe(0);
  });
});

describe('logic-fixes: what the fixes keep open', () => {
  it('the GM may roll a death save off the turn, and it counts', async () => {
    await prisma.character.update({ where: { id: fighterChar }, data: { data: toJson(fighterSheet({ hp: { current: 0, maximum: 30, temporary: 0 } })) } });
    setState(campaignId, { active: true, round: 2, currentTokenId: goblin, combatants: [entry(goblin, null), entry(fighterToken, fighterChar)] });
    gm.emit('deathSave.roll', { characterId: fighterChar, result: 20 });
    expect((await fighterWhen<{ hp: { current: number } }>((sheet) => sheet.hp.current === 1)).hp.current).toBe(1);
  });

  it('a player\'s death save outside a fight counts', async () => {
    await prisma.character.update({ where: { id: fighterChar }, data: { data: toJson(fighterSheet({ hp: { current: 0, maximum: 30, temporary: 0 } })) } });
    tabA.emit('deathSave.roll', { characterId: fighterChar, result: 20 });
    expect((await fighterWhen<{ hp: { current: number } }>((sheet) => sheet.hp.current === 1)).hp.current).toBe(1);
  });

  it('the same effect from two different sources stays two rows (5E decides which applies, not the dedupe)', async () => {
    const bless = { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [], duration: { rounds: 10 } };
    await call(gm, 'effect.apply', { targets: [{ tokenId: goblin }], sourceTokenId: goblin, effect: bless });
    await call(gm, 'effect.apply', { targets: [{ tokenId: goblin }], sourceCharacterId: wizardChar, effect: bless });
    expect(await prisma.activeEffect.count({ where: { campaignId, targetTokenId: goblin } })).toBe(2);
  });

  it('a Dispel that is the sheet\'s own Dispel Magic cast (slotSpent) spends no second slot', async () => {
    const id = await putOnGoblin(castSpellEffect(srdSpellEffect('Haste')!, 3));
    expect(await call(tabA, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar, slotSpent: true })).toMatchObject({ ok: true, ended: true });
    expect(await slot3()).toBe(0);
  });

  it('a Hit Die spend that answers through its acknowledgement says ok once the sheet is out', async () => {
    expect(await call(tabA, 'character.hitdice.spend', { characterId: fighterChar, index: 0, heal: true })).toEqual({ ok: true });
    expect(await call(tabA, 'character.hitdice.spend', { characterId: fighterChar, index: 0, heal: true })).toMatchObject({ ok: false, error: 'No hit dice remaining to spend' });
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(1);
  });

  it('a Hit Die whose roll is refused is given back: taken before the roll, never lost', async () => {
    await prisma.character.update({ where: { id: fighterChar }, data: { data: toJson(fighterSheet({ hitDice: [{ class: 'Fighter', die: 'dX', maximum: 3, remaining: 1 }] })) } });
    expect(await call(tabA, 'character.hitdice.spend', { characterId: fighterChar, index: 0, heal: true })).toMatchObject({ ok: false });
    expect((await sheetOf<{ hitDice: Array<{ remaining: number }> }>(fighterChar)).hitDice[0].remaining).toBe(1);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(0);
  });
});
