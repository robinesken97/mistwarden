// Added for Mistwarden on 2026-12-14.
/**
 * The 5E 2014 effects of 2026-12-14 over the socket and the services:
 *
 * - End hooks: Haste ended by hand leaves its lethargy on the creature, on its
 *   own clock; time passing outside a fight leaves none.
 * - Dispel Magic (`effect.dispel`): a spell of 3rd level or lower ends at once;
 *   a higher one takes a check rolled from the caster's sheet; a player casts
 *   only from their own character; a feature's effect is no spell. The caster's
 *   slot of exactly that level (or a pact slot) is spent by the server, a failed
 *   check included, but only where the campaign's slotsOnCast is auto; none left is refused
 *   there; a GM without a caster spends nothing; two concurrent dispels spend one.
 * - Feature auras: a 6th-level paladin's Aura of Protection reaches the allies
 *   within 10 feet without an area placed, and is gone while the paladin is at
 *   0 hit points; a 10th-level one's Aura of Courage makes them immune to
 *   frightened.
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
import { zonesAfterCharacter, featureAuraId, syncZones } from '../../services/areaZones';
import { getSocketInstance } from '../utils';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let paladinChar: string;
let wizardChar: string;
let otherChar: string;
let gm: ClientSocket;
let player: ClientSocket;
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; applied?: string[]; ended?: boolean; check?: { dc?: number; total: number; bonus: number } };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function eventually<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 80; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await sleep(50);
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}
const paladin = `paladin-${runId}`;
const ally = `ally-${runId}`;
const goblin = `goblin-${runId}`;
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const stats = { strength: { score: 14 }, dexterity: { score: 10 }, constitution: { score: 12 }, intelligence: { score: 18 }, wisdom: { score: 10 }, charisma: { score: 16 } };
const paladinSheet = (level: number, current = 50) => ({ characterName: 'Brann', level, proficiencyBonus: 3, classes: [{ name: 'Paladin', level }], stats, hp: { current, maximum: 50, temporary: 0 } });
const wizardSheet = (spellcasting: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  characterName: 'Ilse', level: 5, proficiencyBonus: 3, stats, hp: { current: 20, maximum: 20, temporary: 0 }, ...over,
  spellcasting: { ability: 'intelligence', slots: { '3': { total: 2, expended: 0 }, '4': { total: 1, expended: 0 } }, ...spellcasting },
});
const wizardData = async () => (await prisma.character.findUniqueOrThrow({ where: { id: wizardChar } })).data as { spellcasting: { slots: Record<string, { expended: number }>; pactSlots?: { expended: number } } };
const rowsOn = (where: { targetCharacterId?: string; targetTokenId?: string }) => prisma.activeEffect.findMany({ where: { campaignId, ...where } });
const named = (rows: Array<{ effect: unknown }>) => rows.map((r) => (r.effect as { name: string }).name).sort();

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player', 'other'].map((name) =>
    prisma.user.create({ data: { email: `kinds-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Kinds ${name}` } })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Kinds ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  paladinChar = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(paladinSheet(6)) } })).id;
  // A wizard: Intelligence 18 (+4), its spellcasting ability.
  wizardChar = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Ilse', gameSystem: 'FIFTH_EDITION', data: toJson(wizardSheet()) } })).id;
  otherChar = (await prisma.character.create({ data: { userId: otherId, campaignId, name: 'Odo', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Odo', stats, spellcasting: { ability: 'wisdom' } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [paladinChar, wizardChar] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [otherChar] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Keep', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: [],
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  open.push(gm, player);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson(paladinSheet(6)) } });
  await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson(wizardSheet()) } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok(paladin, 2, 2, { characterId: paladinChar, controlledBy: playerId, type: 'player' }),
    tok(ally, 3, 2, { disposition: 'friendly' }),
    tok(goblin, 15, 15, { disposition: 'hostile' }),
  ]) } });
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('end hooks: Haste\'s lethargy', () => {
  it('puts the lethargy on the creature when Haste is ended by hand', async () => {
    const applied = await call(gm, 'effect.apply', { targets: [{ tokenId: ally }], sourceTokenId: paladin, effect: srdSpellEffect('Haste') });
    expect(applied).toMatchObject({ ok: true });
    expect(await call(gm, 'effect.end', { id: applied.applied![0] })).toMatchObject({ ok: true });
    const rows = await eventually(() => rowsOn({ targetTokenId: ally }), (r) => r.length === 1);
    expect(named(rows)).toEqual(['Haste (lethargy)']);
    expect(rows[0]).toMatchObject({ remainingRounds: 2, concentrationOf: null });
  });

  it('puts none when time passing outside a fight ends Haste', async () => {
    await call(gm, 'effect.apply', { targets: [{ tokenId: ally }], sourceTokenId: paladin, effect: srdSpellEffect('Haste') });
    expect(await call(gm, 'time.pass', { minutes: 2 })).toMatchObject({ ok: true });
    await sleep(300);
    expect(await rowsOn({ targetTokenId: ally })).toEqual([]);
  });
});

describe('effect.dispel', () => {
  const put = async (effect: unknown) => (await call(gm, 'effect.apply', { targets: [{ tokenId: goblin }], sourceTokenId: paladin, effect })).applied![0];

  it('ends a 3rd-level spell outright', async () => {
    const id = await put(castSpellEffect(srdSpellEffect('Haste')!, 3));
    expect(await call(gm, 'effect.dispel', { id, slotLevel: 3 })).toEqual({ ok: true, ended: true });
    // Haste ended: its lethargy follows, as by any end.
    expect(named(await eventually(() => rowsOn({ targetTokenId: goblin }), (r) => r.length === 1))).toEqual(['Haste (lethargy)']);
  });

  it('rolls a check from the caster\'s spellcasting ability against DC 10 + the level above the slot', async () => {
    const id = await put(castSpellEffect(srdSpellEffect('Barkskin')!, 5));
    const answer = await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar });
    expect(answer).toMatchObject({ ok: true, check: { dc: 15, bonus: 4 } });
    const filed = await prisma.diceRoll.findFirstOrThrow({ where: { purpose: { startsWith: 'Dispel Magic on Barkskin' } }, orderBy: { rolledAt: 'desc' } });
    const terms = (filed.breakdown as { terms?: Array<{ label: string; amount: number }> }).terms!;
    expect([terms[0].label, terms.reduce((sum, t) => sum + t.amount, 0)]).toEqual(['Intelligence', 4]);
    expect(answer.ended).toBe(answer.check!.total >= 15);
    expect((await rowsOn({ targetTokenId: goblin })).length).toBe(answer.ended ? 0 : 1);
  });

  it('rolls it as every ability check: conditions and exhaustion, asked for alike', async () => {
    const id = await put(castSpellEffect(srdSpellEffect('Barkskin')!, 5));
    await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson({ ...wizardSheet(), conditions: ['poisoned'] }) } });
    expect(await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar, ask: true })).toEqual({ ok: true, expression: '2d20kl1+4' });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { exhaustion: '2024-stacking' } } });
    await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson({ ...wizardSheet(), exhaustionLevel: 2 }) } });
    expect(await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar, ask: true })).toEqual({ ok: true, expression: '1d20+4-4' });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    await sleep(1100); // effect.dispel is capped at 10 a second per socket
  });

  it('lets the GM name the check\'s bonus without a caster, and the level the effect does not say', async () => {
    const id = await put(srdSpellEffect('Barkskin'));
    expect(await call(gm, 'effect.dispel', { id, slotLevel: 3 })).toMatchObject({ ok: false, error: 'Name the level the spell was cast at' });
    const answer = await call(gm, 'effect.dispel', { id, slotLevel: 3, spellLevel: 4, checkBonus: 30 });
    expect(answer).toMatchObject({ ok: true, ended: true, check: { dc: 14, bonus: 30 } });
  });

  it('refuses a player casting from a character not theirs, a feature\'s effect, and a slot below 3rd', async () => {
    const id = await put(castSpellEffect(srdSpellEffect('Barkskin')!, 2));
    expect(await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: otherChar })).toMatchObject({ ok: false, error: 'You can only cast it from your own character' });
    expect(await call(player, 'effect.dispel', { id, slotLevel: 3 })).toMatchObject({ ok: false });
    expect(await call(gm, 'effect.dispel', { id, slotLevel: 2 })).toMatchObject({ ok: false });
    const rage = await put({ name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [] });
    expect(await call(gm, 'effect.dispel', { id: rage, slotLevel: 3 })).toMatchObject({ ok: false, error: 'Dispel Magic ends spells only' });
  });

  describe('the slot', () => {
    it('spends one slot of exactly that level, and tells the table the sheet changed', async () => {
      const id = await put(castSpellEffect(srdSpellEffect('Haste')!, 3));
      const updated = new Promise<{ character: { id: string } }>((resolve) => { player.once('character.updated', resolve); });
      expect(await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: true, ended: true });
      expect((await updated).character.id).toBe(wizardChar);
      expect((await wizardData()).spellcasting.slots).toMatchObject({ '3': { expended: 1 }, '4': { expended: 0 } });
    });

    it('refuses with no slot of that level left, and leaves the effect', async () => {
      const id = await put(castSpellEffect(srdSpellEffect('Haste')!, 3));
      await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson(wizardSheet({ slots: { '3': { total: 2, expended: 2 } } })) } });
      expect(await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: false, error: 'No level 3 slot left' });
      // A level the sheet has none of is refused too (the client's named level counts for nothing), and nothing was spent.
      expect(await call(player, 'effect.dispel', { id, slotLevel: 9, casterCharacterId: wizardChar })).toMatchObject({ ok: false, error: 'No level 9 slot left' });
      expect((await rowsOn({ targetTokenId: goblin })).length).toBe(1);
      expect((await wizardData()).spellcasting.slots).toEqual({ '3': { total: 2, expended: 2 } });
    });

    it('spends a pact slot of that level first, then refuses once it and the level are used up', async () => {
      await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson(wizardSheet({ slots: undefined, pactSlots: { total: 1, expended: 0, level: 3 } })) } });
      const id = await put(castSpellEffect(srdSpellEffect('Haste')!, 3));
      expect(await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: true, ended: true });
      expect((await wizardData()).spellcasting.pactSlots).toMatchObject({ expended: 1 });
      const next = await put(castSpellEffect(srdSpellEffect('Haste')!, 3));
      expect(await call(player, 'effect.dispel', { id: next, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: false, error: 'No level 3 slot left' });
    });

    it('spends nothing for a GM without a caster, and a slot for a GM who names one', async () => {
      const id = await put(castSpellEffect(srdSpellEffect('Haste')!, 3));
      expect(await call(gm, 'effect.dispel', { id, slotLevel: 3 })).toMatchObject({ ok: true, ended: true });
      expect((await wizardData()).spellcasting.slots).toMatchObject({ '3': { expended: 0 } });
      const named = await put(castSpellEffect(srdSpellEffect('Haste')!, 3));
      expect(await call(gm, 'effect.dispel', { id: named, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: true, ended: true });
      expect((await wizardData()).spellcasting.slots).toMatchObject({ '3': { expended: 1 } });
    });

    describe.each(['manual', 'suggest'] as const)('slotsOnCast %s', (mode) => {
      beforeEach(async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { slotsOnCast: mode } } }); });
      afterEach(async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } }); });

      it('ends the effect with every slot of that level used, and spends nothing', async () => {
        const id = await put(castSpellEffect(srdSpellEffect('Haste')!, 3));
        const used = { '3': { total: 2, expended: 2 } };
        await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson(wizardSheet({ slots: used })) } });
        expect(await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: true, ended: true });
        expect((await wizardData()).spellcasting.slots).toEqual(used);
      });
    });

    it('with two concurrent dispels of one effect, ends it once and spends one slot', async () => {
      await sleep(1100); // effect.dispel is capped at 10 a second per socket
      const id = await put(castSpellEffect(srdSpellEffect('Haste')!, 3));
      const answers = await Promise.all([1, 2].map(() => call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })));
      expect(answers.every((a) => a.ok)).toBe(true);
      expect(answers.filter((a) => a.ended).length).toBe(1);
      expect((await wizardData()).spellcasting.slots).toMatchObject({ '3': { expended: 1 } });
    });

    it('spends the slot when the check fails: the spell was cast', async () => {
      // Intelligence 1 (-5): 1d20 - 5 is 15 at most, against DC 19 for a 9th-level spell.
      await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson(wizardSheet({}, { stats: { ...stats, intelligence: { score: 1 } } })) } });
      const id = await put(castSpellEffect(srdSpellEffect('Barkskin')!, 9));
      expect(await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: true, ended: false, check: { dc: 19 } });
      expect((await wizardData()).spellcasting.slots).toMatchObject({ '3': { expended: 1 } });
      expect((await rowsOn({ targetTokenId: goblin })).length).toBe(1);
    });
  });

  describe('the DC, which says the level the spell was cast at', () => {
    beforeAll(() => sleep(1100)); // effect.dispel is capped at 10 a second per socket
    /** The DM's casting from a creature whose sheet and token are not the player's. */
    const fromAlly = async (level: number) => (await call(gm, 'effect.apply', { targets: [{ tokenId: goblin }], sourceTokenId: ally, effect: castSpellEffect(srdSpellEffect('Barkskin')!, level) })).applied![0];
    const next = <T>(socket: ClientSocket, event: string) => new Promise<T>((resolve) => { socket.once(event, resolve); });

    it('is told to the GM alone where the player is not told the level', async () => {
      const id = await fromAlly(7);
      const [rolled, line] = [next<{ label?: string | null }>(player, 'dice.rolled'), next<{ content: string }>(gm, 'chat.system')];
      const answer = await call(player, 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardChar });
      expect(answer).toMatchObject({ ok: true, check: { total: expect.any(Number), bonus: 4 } });
      expect(answer.check).not.toHaveProperty('dc');
      expect(answer.ended).toBe(answer.check!.total >= 17);
      expect((await rolled).label ?? null).toBeNull();
      expect((await line).content).toBe('Dispel Magic on Barkskin: DC 17');
      expect(await prisma.diceRoll.count({ where: { campaignId, label: { contains: 'DC' } } })).toBe(0);
    });

    it('is told to a player with the campaign\'s target numbers, and to the GM in the answer', async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
      try {
        expect(await call(player, 'effect.dispel', { id: await fromAlly(7), slotLevel: 3, casterCharacterId: wizardChar })).toMatchObject({ ok: true, check: { dc: 17 } });
      } finally {
        await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false } });
      }
      expect(await call(gm, 'effect.dispel', { id: await fromAlly(7), slotLevel: 3, checkBonus: 0 })).toMatchObject({ ok: true, check: { dc: 17 } });
    });

    it('refuses a caster with no spellcasting ability whatever the level, where the player is not told it', async () => {
      await prisma.character.update({ where: { id: wizardChar }, data: { data: toJson(wizardSheet({ ability: undefined })) } });
      for (const level of [2, 7]) {
        expect(await call(player, 'effect.dispel', { id: await fromAlly(level), slotLevel: 3, casterCharacterId: wizardChar })).toEqual({ ok: false, error: 'Ilse has no spellcasting ability' });
      }
    });
  });
});

describe('feature auras: Aura of Protection and Aura of Courage', () => {
  it('puts Aura of Protection on the paladin and an ally within 10 feet, not on a foe or one farther', async () => {
    await syncZones(getSocketInstance(), campaignId, mapId);
    const onAlly = await rowsOn({ targetTokenId: ally });
    expect(named(onAlly)).toEqual(['Aura of Protection']);
    expect(onAlly[0].effect).toMatchObject({ source: { kind: 'area', id: featureAuraId(mapId, paladin, 'protection') }, modifiers: [{ kind: 'bonus', target: 'save.all', amount: 3 }] });
    expect(named(await rowsOn({ targetCharacterId: paladinChar }))).toEqual(['Aura of Protection']);
    expect(await rowsOn({ targetTokenId: goblin })).toEqual([]);
  });

  it('is gone while the paladin is at 0 hit points, and back as it comes to', async () => {
    await syncZones(getSocketInstance(), campaignId, mapId);
    const down = paladinSheet(6, 0);
    await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson(down) } });
    await zonesAfterCharacter(getSocketInstance(), campaignId, paladinChar);
    expect(await rowsOn({ targetTokenId: ally })).toEqual([]);
    const up = paladinSheet(6, 5);
    await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson(up) } });
    await zonesAfterCharacter(getSocketInstance(), campaignId, paladinChar);
    expect(named(await rowsOn({ targetTokenId: ally }))).toEqual(['Aura of Protection']);
  });

  it('adds Aura of Courage at 10th level: immune to frightened', async () => {
    await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson(paladinSheet(10)) } });
    await syncZones(getSocketInstance(), campaignId, mapId);
    const rows = await rowsOn({ targetTokenId: ally });
    expect(named(rows)).toEqual(['Aura of Courage', 'Aura of Protection']);
    expect(rows.find((r) => (r.effect as { name: string }).name === 'Aura of Courage')!.effect).toMatchObject({ modifiers: [{ kind: 'conditionImmunity', conditions: ['frightened'] }] });
  });

  it('follows the character\'s hit point change over the socket', async () => {
    await syncZones(getSocketInstance(), campaignId, mapId);
    gm.emit('character.hp.update', { characterId: paladinChar, delta: -50 });
    await eventually(() => rowsOn({ targetTokenId: ally }), (r) => r.length === 0);
  });
});
