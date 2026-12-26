// Added for Mistwarden on 2026-12-26.
/**
 * Polymorph and its kin cast at the table (services/castForms.ts): the cast's own save, who is left out, the form chosen
 * by whoever cast it and by nobody else, what a player learns on the way, and every way it ends.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestUser } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import type { CombatEventSent } from '../../utils/rules/effects/combatEvent';
import { clearState } from '../initiativeState';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let campaignId: string, mapId: string, caster: string, friend: string, brute: string;
const beasts = {} as Record<'wolf' | 'bear' | 'ape' | 'dragon', { id: string; name: string }>;

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 14, modifier: 2 }, constitution: { score: 14, modifier: 2 },
  intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
};
const holding = (spell: string | null) => ({
  characterName: 'Aldra', classes: [{ name: 'Wizard', level: 17 }], level: 17, race: 'Human', proficiencyBonus: 25, spellcastingAbility: 'intelligence',
  stats, hp: { maximum: 60, current: 60, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
  concentration: spell ? { spell, startedAt: '2026-12-18T10:00:00.000Z' } : null,
});
const person = (characterName: string, level: number, extra: Record<string, unknown> = {}) => ({
  characterName, classes: [{ name: 'Fighter', level }], level, race: 'Human', proficiencyBonus: 3, stats, hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...extra,
});
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const block = { ac: 13, savingThrows: { wis: 0 }, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
const tokens = () => [
  { ...base, id: 'aldra', name: 'Aldra', position: { x: 1, y: 1 }, characterId: caster, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bram', name: 'Bram', position: { x: 2, y: 1 }, characterId: friend, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'brute', name: 'Vorgath', nameHidden: true, position: { x: 3, y: 1 }, characterId: brute, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null },
  { ...base, id: 'mage', name: 'Mage', position: { x: 4, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 40, max: 40, temp: 0 }, statBlock: block },
];

type Answer = { ok: boolean; error?: string; eventId?: string; limit?: { maxCr?: number }; options?: Array<{ id: string; name: string }>; canRevert?: boolean };
const ask = async (who: Who, event: string, payload: unknown): Promise<Answer> => {
  for (let i = 0; ; i++) {
    const answer = await sockets[who].timeout(10000).emitWithAck(event, payload) as Answer;
    if (!/^Too many/.test(answer.error ?? '') || i > 100) return answer;
    await new Promise((r) => { setTimeout(r, 50); });
  }
};
const until = async (what: string, check: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => { setTimeout(r, 50); });
  }
  throw new Error(`timed out waiting for ${what}`);
};
const last = (who: Who, id: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEventSent).at(-1);
const waits = (who: Who, id: string) => (last(who, id) as { awaitsForm?: string[] } | undefined)?.awaitsForm;
const put = (list: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
const setSheet = (id: string, data: object) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const formOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { current: number; form?: { name: string; ownScores?: true; effectId?: string } } }).hp;
const rows = () => prisma.activeEffect.findMany({ where: { campaignId } });
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });

/** Aldra's Polymorph at the targets, as `who`. */
const cast = (who: Who, targetTokenIds: string[], over: Record<string, unknown> = {}) => ask(who, 'combat.request', {
  kind: 'save', mapId, actorTokenId: 'aldra', targetTokenIds, ability: 'wis', ...(who === 'gm' && { dc: 35 }), spell: { name: 'Polymorph', slotLevel: 4 }, ...over,
});
/** The cast resolved with every waiting save failed, and applied by the GM. */
const landed = async (who: Who, targetTokenIds: string[], over: Record<string, unknown> = {}): Promise<string> => {
  const { eventId, error } = await cast(who, targetTokenIds, over);
  expect(error).toBeUndefined();
  for (const target of last('gm', eventId!)?.targets ?? []) if (target.pending) await ask('gm', 'combat.save', { eventId, tokenId: (target.creature as { tokenId: string }).tokenId, choice: 'fail' });
  if (last('gm', eventId!)?.stage === 'resolved') await ask('gm', 'combat.apply', { eventId });
  await until('every copy', () => WHO.every((w) => ['applied', undefined].includes(last(w, eventId!)?.stage)));
  return eventId!;
};

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `castform-${who}-${runId}@test.mistwarden.local`, displayName: `Castform ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Cast forms ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const character = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: {} } })).id;
  [caster, friend, brute] = [await character(ids.alice, 'Aldra'), await character(ids.bob, 'Bram'), await character(ids.gm, 'Vorgath')];
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
    { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [caster] },
    { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [friend] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  const creature = async (name: string, cr: string, creatureType: string, hpMax: number) => {
    const row = await prisma.creatureTemplate.create({ data: {
      name: `${name} ${runId}`, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: cr, creatureType, size: { width: 1, height: 1 },
      statBlock: { ac: 12, hpMax, speed: '40 ft.', abilities: { str: 12, dex: 12, con: 12, int: 3, wis: 12, cha: 6 }, actions: [] },
    } });
    return { id: row.id, name: row.name };
  };
  beasts.wolf = await creature('Wolf', '1/4', 'Medium beast', 11);
  beasts.bear = await creature('Bear', '3', 'Large beast', 34);
  beasts.ape = await creature('Great Ape', '7', 'Huge beast', 157);
  beasts.dragon = await creature('Wyrmling', '2', 'Medium dragon', 32);
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { id: { in: Object.values(beasts).map((b) => b.id) } } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await automation({ damage: 'suggest', effects: 'suggest', concentration: 'auto' });
  await setSheet(caster, holding('Polymorph'));
  await setSheet(friend, person('Bram', 3));
  await setSheet(brute, person('Vorgath', 2));
  await put(tokens());
  for (const who of WHO) heard[who].length = 0;
});

describe('Polymorph cast at the table', () => {
  it('waits for its beast once the DM applied it, chosen by its caster, and is held by the concentration for an hour', async () => {
    const eventId = await landed('alice', ['bram']);
    expect(last('gm', eventId)).toMatchObject({ stage: 'applied', awaitsForm: ['bram'] });
    expect(waits('alice', eventId)).toEqual(['bram']);
    expect(waits('bob', eventId)).toBeUndefined();
    const options = await ask('alice', 'character.form.options', { cast: { eventId, tokenId: 'bram' } });
    expect(options.options!.map((o) => o.id)).toEqual(expect.arrayContaining([beasts.wolf.id, beasts.bear.id]));
    for (const not of [beasts.ape.id, beasts.dragon.id]) expect(options.options!.map((o) => o.id)).not.toContain(not);
    // Bram's sheet is every member's to read, so the limit is no secret.
    expect(options.limit).toMatchObject({ maxCr: 3 });
    expect(await ask('alice', 'character.form.start', { cast: { eventId, tokenId: 'bram' }, creatureId: beasts.wolf.id })).toEqual({ ok: true });
    expect((await formOf(friend)).form).toMatchObject({ name: beasts.wolf.name });
    const [row] = await rows();
    expect(row).toMatchObject({ sourceCharacterId: caster, targetCharacterId: friend, concentrationOf: caster, remainingRounds: 600, hidden: false });
    await until('the event told again', () => waits('alice', eventId) === undefined);
    expect((last('gm', eventId)!.targets[0].consequences ?? [])).toEqual([expect.objectContaining({ kind: 'effect', status: 'applied', effectId: row.id })]);
    // Once.
    expect(await ask('alice', 'character.form.start', { cast: { eventId, tokenId: 'bram' }, creatureId: beasts.wolf.id })).toMatchObject({ ok: false, error: 'That form is not yours to choose' });
  });

  it('is nobody else\'s to choose: not the one affected, not before the DM applied it, not by a direct start', async () => {
    const { eventId } = await cast('alice', ['bram']);
    await ask('bob', 'combat.save', { eventId, tokenId: 'bram', choice: 'fail' });
    const pick = { cast: { eventId, tokenId: 'bram' }, creatureId: beasts.wolf.id };
    expect(await ask('alice', 'character.form.start', pick)).toMatchObject({ ok: false });
    await ask('gm', 'combat.apply', { eventId });
    for (const event of ['character.form.start', 'character.form.options']) {
      expect(await ask('bob', event, event.endsWith('options') ? { cast: pick.cast } : pick)).toEqual({ ok: false, error: 'That form is not yours to choose' });
    }
    expect(await ask('alice', 'character.form.start', { ...pick, cast: { eventId, tokenId: 'mage' } })).toEqual({ ok: false, error: 'That form is not yours to choose' });
    for (const [who, characterId] of [['alice', caster], ['bob', friend], ['alice', friend]] as const) {
      expect(await ask(who, 'character.form.start', { characterId, creatureId: beasts.wolf.id, source: { kind: 'spell', name: 'Polymorph', casterCharacterId: caster } })).toMatchObject({ ok: false });
    }
    expect((await formOf(friend)).form).toBeUndefined();
    expect(await ask('alice', 'character.form.start', { ...pick, creatureId: beasts.ape.id })).toMatchObject({ ok: false });
    expect(await ask('alice', 'character.form.start', pick)).toEqual({ ok: true });
  });

  it('a shapechanger and a creature at 0 hit points are not asked, and only the DM reads why', async () => {
    await put(tokens().map((t) => (t.id === 'mage' ? { ...t, statBlock: { ...block, traits: [{ name: 'Shapechanger', description: 'x' }] } } : t)));
    await setSheet(brute, { ...person('Vorgath', 2), hp: { maximum: 30, current: 0, temporary: 0 } });
    const eventId = await landed('alice', ['mage', 'brute']);
    expect(last('gm', eventId)!.targets.map((t) => (t as { leftOut?: string }).leftOut)).toEqual(['shapechanger', 'zeroHp']);
    expect(JSON.stringify(heard.alice)).not.toMatch(/shapechanger|zeroHp/i);
    expect(waits('gm', eventId)).toBeUndefined();
  });

  it('a saved target gets no form', async () => {
    const eventId = await landed('gm', ['brute'], { dc: 1 });
    expect(last('gm', eventId)!.targets[0]).toMatchObject({ outcome: 'success' });
    expect(waits('gm', eventId)).toBeUndefined();
  });

  it('a hidden sheet: the list is the server\'s, its limit and why a beast is refused are not told, nor its name in the effect', async () => {
    const eventId = await landed('alice', ['brute']);
    const target = { eventId, tokenId: 'brute' };
    const options = await ask('alice', 'character.form.options', { cast: target });
    expect(options.options!.map((o) => o.id)).toContain(beasts.wolf.id);
    expect(options.options!.map((o) => o.id)).not.toContain(beasts.bear.id);
    expect(options.limit).not.toHaveProperty('maxCr');
    expect((await ask('gm', 'character.form.options', { cast: target })).limit).toMatchObject({ maxCr: 2 });
    const refused = await ask('alice', 'character.form.start', { cast: target, creatureId: beasts.bear.id });
    expect(refused).toMatchObject({ ok: false });
    expect(refused.error).not.toMatch(/challenge|\d\b.*at most|rating/i);
    expect(await ask('alice', 'character.form.start', { cast: target, creatureId: beasts.wolf.id })).toEqual({ ok: true });
    await until('the form told', () => JSON.stringify(last('bob', eventId)).includes('"applied"}]'));
    for (const who of ['alice', 'bob'] as const) {
      const text = JSON.stringify(heard[who]);
      expect(text).not.toContain('Vorgath');
      expect(text).not.toContain(brute);
      expect(text).not.toContain(`Polymorph: ${beasts.wolf.name}`);
    }
  });

  it('a target already in a form: a caster who may not read it is told nothing of that, the DM is', async () => {
    const eventId = await landed('alice', ['brute']);
    expect(await ask('gm', 'character.form.start', { characterId: brute, creatureId: beasts.wolf.id, source: { kind: 'spell', name: 'True Polymorph' } })).toMatchObject({ ok: true });
    expect(await ask('alice', 'character.form.start', { cast: { eventId, tokenId: 'brute' }, creatureId: beasts.wolf.id })).toEqual({ ok: false, error: 'It cannot take a form now' });
    expect(waits('alice', eventId)).toEqual(['brute']);
    await until('the DM told', () => heard.gm.some(([e, p]) => e === 'effect.hook' && /Vorgath/.test(JSON.stringify(p))));
  });

  it('the concentration over before the pick: the cast waits no more', async () => {
    const eventId = await landed('alice', ['bram']);
    await setSheet(caster, holding(null));
    expect(await ask('alice', 'character.form.start', { cast: { eventId, tokenId: 'bram' }, creatureId: beasts.wolf.id })).toEqual({ ok: false, error: 'The spell has ended' });
    await until('the event told again', () => waits('alice', eventId) === undefined);
    expect(await rows()).toHaveLength(0);
  });

  it('is ended by its caster or the DM, never by the one affected', async () => {
    const start = async () => {
      const eventId = await landed('alice', ['bram']);
      expect(await ask('alice', 'character.form.start', { cast: { eventId, tokenId: 'bram' }, creatureId: beasts.wolf.id })).toEqual({ ok: true });
    };
    await start();
    expect(await ask('bob', 'character.form.view', { characterId: friend })).toMatchObject({ ok: true, canRevert: false });
    expect(await ask('bob', 'character.form.revert', { characterId: friend })).toEqual({ ok: false, error: 'Only its caster or the DM ends that form' });
    expect(await ask('bob', 'effect.end', { id: (await rows())[0].id })).toMatchObject({ ok: false });
    expect((await formOf(friend)).form).toBeDefined();
    expect(await ask('alice', 'character.form.view', { characterId: friend })).toMatchObject({ canRevert: true });
    expect(await ask('alice', 'effect.end', { id: (await rows())[0].id })).toMatchObject({ ok: true });
    expect((await formOf(friend)).form).toBeUndefined();
    await setSheet(caster, holding('Polymorph'));
    await start();
    expect(await ask('gm', 'character.form.revert', { characterId: friend })).toMatchObject({ ok: true });
    expect((await formOf(friend)).form).toBeUndefined();
  });

  it('a waiting cast is sent again to who may choose, after a reload', async () => {
    const eventId = await landed('alice', ['bram']);
    const again = await server.connectAndAuth(await server.loginAs(ids.alice), campaignId);
    try {
      const got: unknown[] = [];
      again.onAny((_event: string, payload: unknown) => { got.push(payload); });
      again.emit('reactions.request_state');
      await until('the waiting cast', () => got.some((p) => (p as CombatEventSent | null)?.id === eventId && !!(p as CombatEventSent).awaitsForm));
    } finally { again.disconnect(); }
  });
});

describe('its kin, and who else casts', () => {
  const pick = (who: Who, eventId: string, tokenId: string, creature: keyof typeof beasts) => ask(who, 'character.form.start', { cast: { eventId, tokenId }, creatureId: beasts[creature].id });
  const without = (name: string, targetTokenIds: string[]) => ({ kind: 'effect', mapId, actorTokenId: 'aldra', targetTokenIds, spell: { name, slotLevel: 9 } });
  const given = async (name: string, targetTokenIds: string[]) => {
    const { eventId, error } = await ask('alice', 'combat.request', without(name, targetTokenIds));
    expect(error).toBeUndefined();
    if (last('gm', eventId!)?.stage === 'resolved') await ask('gm', 'combat.apply', { eventId });
    await until('its copy', () => last('alice', eventId!)?.stage === 'applied');
    return eventId!;
  };

  it('True Polymorph: a creature of any kind, held by the concentration', async () => {
    await setSheet(caster, holding('True Polymorph'));
    const eventId = await landed('alice', ['bram'], { spell: { name: 'True Polymorph', slotLevel: 9 } });
    expect(await pick('alice', eventId, 'bram', 'ape')).toMatchObject({ ok: false });
    expect(await pick('alice', eventId, 'bram', 'dragon')).toEqual({ ok: true });
    expect((await rows())[0]).toMatchObject({ concentrationOf: caster });
  });

  it('Shapechange: the caster itself, their own mind, ended by themselves', async () => {
    await setSheet(caster, holding('Shapechange'));
    const eventId = await given('Shapechange', ['aldra']);
    expect(waits('alice', eventId)).toEqual(['aldra']);
    expect(await pick('alice', eventId, 'aldra', 'dragon')).toEqual({ ok: true });
    expect((await formOf(caster)).form).toMatchObject({ mind: 'own' });
    expect(await ask('alice', 'character.form.revert', { characterId: caster })).toMatchObject({ ok: true });
  });

  it('Animal Shapes: each target its own beast, one concentration, their own minds\' scores kept', async () => {
    await setSheet(caster, holding('Animal Shapes'));
    const eventId = await given('Animal Shapes', ['bram', 'brute']);
    expect(waits('alice', eventId)).toEqual(['bram', 'brute']);
    expect(await pick('alice', eventId, 'bram', 'ape')).toMatchObject({ ok: false });
    expect(await pick('alice', eventId, 'bram', 'wolf')).toEqual({ ok: true });
    expect(await pick('alice', eventId, 'brute', 'bear')).toEqual({ ok: true });
    expect((await formOf(friend)).form).toMatchObject({ ownScores: true });
    expect((await ask('bob', 'character.form.view', { characterId: friend }) as unknown as { view: { abilities: { int: { score: number } } } }).view.abilities.int.score).toBe(16);
    expect((await rows()).map((r) => [r.concentrationOf, r.remainingRounds])).toEqual([[caster, 14400], [caster, 14400]]);
    // One of them down to nothing leaves the others as they are.
    expect(await ask('gm', 'effect.end', { id: (await rows()).find((r) => r.targetCharacterId === brute)!.id })).toMatchObject({ ok: true });
    expect((await formOf(friend)).form).toBeDefined();
  });

  it('a stat block\'s Polymorph: the DM chooses, its concentration holds it', async () => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'mage', targetTokenIds: ['bram'], ability: 'wis', dc: 35, spell: { name: 'Polymorph', slotLevel: 4 }, secret: true });
    await ask('bob', 'combat.save', { eventId, tokenId: 'bram', choice: 'fail' });
    if (last('gm', eventId!)?.stage === 'resolved') await ask('gm', 'combat.apply', { eventId });
    expect(waits('gm', eventId!)).toEqual(['bram']);
    expect(await pick('gm', eventId!, 'bram', 'wolf')).toEqual({ ok: true });
    expect(await rows()).toEqual([expect.objectContaining({ sourceTokenId: 'mage', concentrationOf: 'mage', hidden: true })]);
    // The affected creature's player reads the form on the sheet, not who holds it, and cannot end it.
    expect(await ask('bob', 'character.form.view', { characterId: friend })).toMatchObject({ canRevert: false });
    expect(await ask('bob', 'character.form.revert', { characterId: friend })).toMatchObject({ ok: false });
  });

  it.each(['auto', 'manual'])('effects %s: the form still waits to be chosen', async (effects) => {
    await automation({ damage: 'suggest', effects, concentration: 'auto' });
    expect(waits('gm', await landed('alice', ['bram']))).toEqual(['bram']);
  });
});
