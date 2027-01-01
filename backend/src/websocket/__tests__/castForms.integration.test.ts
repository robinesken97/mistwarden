// Added for Mistwarden on 2026-12-26.
/**
 * Polymorph and its kin cast at the table (services/castForms.ts): the cast's own save, who is left out, the form chosen
 * by whoever cast it and by nobody else, what a player learns on the way, and every way it ends.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { readZip } from '../../__tests__/helpers/zipFixtures';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import type { CombatEventSent } from '../../utils/rules/effects/combatEvent';
import { endConcentrationOf } from '../../services/concentration';
import { onTurnChange } from '../../services/effectClock';
import { getSocketInstance } from '../utils';
import { endTokenFormsWithoutRow } from '../../services/transform';
import { prepareCampaignExport } from '../../services/campaignExporter';
import type { Token } from '../shared';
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
const concentrating = async () => !!((await prisma.character.findUniqueOrThrow({ where: { id: caster } })).data as { concentration?: unknown }).concentration;
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });

const stored = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);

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
    // It is the reason itself, so it waits no more.
    await until('the event told again', () => waits('alice', eventId) === undefined && waits('gm', eventId) === undefined);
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

  it('one that cannot be served leaves the others their forms: in a form already, its token gone, a beast that is refused', async () => {
    await setSheet(caster, holding('Animal Shapes'));
    const eventId = await given('Animal Shapes', ['bram', 'brute', 'mage']);
    expect(await ask('gm', 'character.form.start', { characterId: friend, creatureId: beasts.wolf.id, source: { kind: 'spell', name: 'Polymorph' } })).toMatchObject({ ok: true });
    await put((await stored()).filter((t) => t.id !== 'brute'));
    expect(await pick('alice', eventId, 'bram', 'ape')).toMatchObject({ ok: false });
    expect(waits('gm', eventId)).toEqual(['bram', 'brute', 'mage']);
    expect(await pick('alice', eventId, 'bram', 'wolf')).toMatchObject({ ok: false });
    await until('Bram left out', () => !waits('gm', eventId)?.includes('bram'));
    expect(await ask('alice', 'character.form.options', { cast: { eventId, tokenId: 'brute' } })).toEqual({ ok: false, error: 'It cannot take a form now' });
    await until('the one gone left out', () => waits('gm', eventId)?.join() === 'mage');
    await until('the DM told of both', () => heard.gm.filter(([e]) => e === 'effect.hook').length >= 2);
    expect(await pick('alice', eventId, 'mage', 'wolf')).toEqual({ ok: true });
  });

  it('Animal Shapes: a form that ends while another is still to be chosen leaves the concentration', async () => {
    await setSheet(caster, holding('Animal Shapes'));
    const eventId = await given('Animal Shapes', ['bram', 'brute']);
    expect(await pick('alice', eventId, 'bram', 'wolf')).toEqual({ ok: true });
    expect(await ask('gm', 'character.hp.update', { characterId: friend, delta: -11 })).toMatchObject({ ok: true });
    // Sent after the step that would end the concentration.
    await until('the first form carried through', () => heard.gm.some(([e]) => e === 'character.form.ended'));
    expect(await rows()).toHaveLength(0);
    expect(await concentrating()).toBe(true);
    expect(await pick('alice', eventId, 'brute', 'wolf')).toEqual({ ok: true });
    expect(await ask('gm', 'effect.end', { id: (await rows())[0].id })).toMatchObject({ ok: true });
    await until('the concentration ended with the last', async () => !(await concentrating()));
  });

  it('Animal Shapes: the last one waited for is let go and no form is left, so the concentration ends', async () => {
    await setSheet(caster, holding('Animal Shapes'));
    const eventId = await given('Animal Shapes', ['bram', 'brute']);
    expect(await pick('alice', eventId, 'bram', 'wolf')).toEqual({ ok: true });
    expect(await ask('gm', 'character.hp.update', { characterId: friend, delta: -11 })).toMatchObject({ ok: true });
    await until('the first form carried through', () => heard.gm.some(([e]) => e === 'character.form.ended'));
    await put((await stored()).filter((t) => t.id !== 'brute'));
    expect(await ask('alice', 'character.form.options', { cast: { eventId, tokenId: 'brute' } })).toEqual({ ok: false, error: 'It cannot take a form now' });
    expect(await concentrating()).toBe(false);
  });

  it('Animal Shapes: one still holds its form as the last waited for is let go, and the concentration stays', async () => {
    await setSheet(caster, holding('Animal Shapes'));
    const eventId = await given('Animal Shapes', ['bram', 'brute']);
    expect(await pick('alice', eventId, 'bram', 'wolf')).toEqual({ ok: true });
    await put((await stored()).filter((t) => t.id !== 'brute'));
    expect(await ask('alice', 'character.form.options', { cast: { eventId, tokenId: 'brute' } })).toEqual({ ok: false, error: 'It cannot take a form now' });
    expect(await concentrating()).toBe(true);
    expect((await formOf(friend)).form).toBeDefined();
  });

  it('Animal Shapes: a form that ran out its time ends the concentration, whoever still waits', async () => {
    await setSheet(caster, holding('Animal Shapes'));
    const eventId = await given('Animal Shapes', ['bram', 'brute']);
    expect(await pick('alice', eventId, 'bram', 'wolf')).toEqual({ ok: true });
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 1 } });
    sockets.gm.emit('time.pass', { minutes: 1 }, () => undefined);
    await until('the concentration ended with its time', async () => !(await concentrating()));
  });

  it('is asked for as the spell says: with its save, or on the caster alone', async () => {
    for (const name of ['Polymorph', 'True Polymorph']) expect(await ask('alice', 'combat.request', without(name, ['brute']))).toMatchObject({ ok: false, error: expect.stringMatching(/saving throw/) });
    expect(await ask('alice', 'combat.request', without('Shapechange', ['brute']))).toMatchObject({ ok: false, error: expect.stringMatching(/its caster/) });
    expect(await ask('alice', 'combat.request', { ...without('Polymorph', []), kind: 'heal', targetTokenIds: ['brute'], heal: { expression: '1d4' } })).toMatchObject({ ok: false });
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(0);
  });

  it('the maximum hit points an effect gives come and go under a form', async () => {
    const aid = () => ask('gm', 'effect.apply', { targets: [{ characterId: friend }], effect: { name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }] } });
    await setSheet(friend, { ...person('Bram', 3), hp: { maximum: 30, current: 35, temporary: 0 } });
    expect(await aid()).toMatchObject({ ok: true });
    await setSheet(friend, { ...person('Bram', 3), hp: { maximum: 30, current: 35, temporary: 0 } });
    const eventId = await landed('alice', ['bram']);
    expect(await pick('alice', eventId, 'bram', 'wolf')).toEqual({ ok: true });
    expect(await ask('gm', 'effect.end', { id: (await rows()).find((r) => !r.concentrationOf)!.id })).toMatchObject({ ok: true });
    await until('its own hit points capped', async () => (await formOf(friend)).current === 30);
    expect((await formOf(friend)).form).toMatchObject({ current: 11, maximum: 11 });
    expect(await aid()).toMatchObject({ ok: true });
    expect((await formOf(friend)).form).toMatchObject({ current: 11, maximum: 11 });
    expect(await ask('gm', 'character.form.revert', { characterId: friend })).toMatchObject({ ok: true });
    expect((await formOf(friend)).current).toBe(30);
  });

  it('Dispel Magic ends the form with its row and the concentration', async () => {
    const eventId = await landed('alice', ['bram']);
    expect(await pick('alice', eventId, 'bram', 'wolf')).toEqual({ ok: true });
    expect(await ask('gm', 'effect.dispel', { id: (await rows())[0].id, slotLevel: 9 })).toMatchObject({ ok: true, ended: true });
    await until('the form gone', async () => !(await formOf(friend)).form);
    expect(await rows()).toHaveLength(0);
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

describe('a creature with a stat block and no sheet', () => {
  type Stored = Token & { hp: { current: number; max: number; temp: number } };
  const mage = async (map = mapId): Promise<Stored> => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: map } })).tokens).find((t) => t.name === 'Mage') as Stored;
  const with_ = (over: object) => put(tokens().map((t) => (t.id === 'mage' ? { ...t, statBlock: { ...block, challengeRating: '3' }, ...over } : t)));
  /** The mage turned by Aldra's spell. */
  const turned = async (creature: keyof typeof beasts = 'bear', name = 'Polymorph') => {
    await setSheet(caster, holding(name));
    const eventId = await landed('alice', ['mage'], { spell: { name, slotLevel: 9 } });
    expect(waits('alice', eventId)).toEqual(['mage']);
    expect(await ask('alice', 'character.form.start', { cast: { eventId, tokenId: 'mage' }, creatureId: beasts[creature].id })).toEqual({ ok: true });
    return eventId;
  };
  const isItself = (t: Stored, current: number) => {
    expect(t).toMatchObject({ statBlock: { ac: 13, challengeRating: '3' }, hp: { current, max: 40 }, size: { width: 1, height: 1 }, imageUrl: '' });
    expect(t).not.toHaveProperty('turned');
    expect(t).not.toHaveProperty('formSight');
  };
  const signedIn = async (who: Who = 'gm') => {
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: `castform-${who}-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  const hit = (amount: number) => ask('gm', 'token.damage', { mapId, tokenId: 'mage', parts: [{ amount, type: 'slashing' }] });

  it('takes the form on its token and is itself again when the caster ends it', async () => {
    await prisma.creatureTemplate.update({ where: { id: beasts.bear.id }, data: { size: { width: 2, height: 2 }, imageUrl: '/api/assets/tokens/bear.png', statBlock: { ac: 12, hpMax: 34, speed: '40 ft.', senses: 'darkvision 60 ft.', abilities: { str: 19, dex: 10, con: 16, int: 2, wis: 13, cha: 7 }, actions: [] } } });
    await with_({ hp: { current: 25, max: 40, temp: 0 } });
    await turned();
    const now = await mage();
    expect(now).toMatchObject({ name: 'Mage', statBlock: { ac: 12, speed: '40 ft.', abilities: { int: 2 } }, hp: { current: 34, max: 34, temp: 0 }, size: { width: 2, height: 2 }, imageUrl: '/api/assets/tokens/bear.png', creatureTemplateId: beasts.bear.id, turned: { name: beasts.bear.name } });
    expect(now.formSight).toBeTruthy();
    const [row] = await rows();
    expect(row).toMatchObject({ targetTokenId: 'mage', targetCharacterId: null, sourceCharacterId: caster, concentrationOf: caster, remainingRounds: 600 });
    expect(await ask('bob', 'effect.end', { id: row.id })).toMatchObject({ ok: false });
    expect(await ask('alice', 'effect.end', { id: row.id })).toMatchObject({ ok: true });
    isItself(await mage(), 25);
  });

  it('is limited by its challenge rating, which a player is not told, nor what it was or has left', async () => {
    await with_({ statBlock: { ...block, challengeRating: '2' }, hp: { current: 23, max: 47, temp: 0 }, nameHidden: true });
    const eventId = await landed('alice', ['mage']);
    const target = { eventId, tokenId: 'mage' };
    const options = await ask('alice', 'character.form.options', { cast: target });
    expect(options.options!.map((o) => o.id)).toContain(beasts.wolf.id);
    expect(options.options!.map((o) => o.id)).not.toContain(beasts.bear.id);
    expect(options.limit).not.toHaveProperty('maxCr');
    expect((await ask('gm', 'character.form.options', { cast: target })).limit).toMatchObject({ maxCr: 2 });
    expect((await ask('alice', 'character.form.start', { cast: target, creatureId: beasts.bear.id })).error).not.toMatch(/challenge|\d\b.*at most|rating/i);
    expect(await ask('alice', 'character.form.start', { cast: target, creatureId: beasts.wolf.id })).toEqual({ ok: true });
    await until('the map told', () => heard.bob.some(([e]) => e === 'map.changed'));
    for (const who of ['alice', 'bob'] as const) {
      const text = JSON.stringify(heard[who]);
      expect(text).not.toMatch(/"turned"|"statBlock"|"was"|creatureTemplateId|:47[,}]/);
      expect(text).not.toContain(`Polymorph: ${beasts.wolf.name}`);
    }
    expect(JSON.stringify(heard.gm)).toContain('"turned"');
    const read = await (await signedIn('alice')).get(`/api/campaigns/${campaignId}/maps/${mapId}`).expect(200);
    expect(JSON.stringify(read.body)).toContain('"mage"');
    expect(JSON.stringify(read.body)).not.toMatch(/"turned"|"statBlock"|creatureTemplateId|:47[,}]/);
  });

  it('at 0 hit points of the form the rest goes over, the row and the concentration end', async () => {
    await with_({});
    await turned('wolf');
    expect(await hit(4)).toMatchObject({ ok: true });
    expect((await mage()).hp.current).toBe(7);
    expect(await hit(12)).toMatchObject({ ok: true });
    isItself(await mage(), 35);
    await until('the row gone', async () => (await rows()).length === 0);
    await until('the concentration ended', async () => !((await prisma.character.findUniqueOrThrow({ where: { id: caster } })).data as { concentration?: unknown }).concentration);
  });

  const grow = async () => (await ask('gm', 'effect.apply', { targets: [{ tokenId: 'mage' }], effect: { name: 'Test Growth', source: { kind: 'spell', name: 'Test Growth' }, modifiers: [{ kind: 'size', steps: 1 }] } }) as unknown as { applied: string[] }).applied[0];
  const isSide = async (side: number) => {
    await until(`a side of ${side}`, async () => (await mage()).size.width === side);
    expect((await mage()).size).toEqual({ width: side, height: side });
  };
  const leave = { 'by its row': async () => ask('alice', 'effect.end', { id: (await rows()).find((r) => r.concentrationOf)!.id }), 'by damage': () => hit(34), 'by hand': async () => (await signedIn()).put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/mage`).send({ hpChange: { current: 0 } }).expect(200) };
  const big = () => prisma.creatureTemplate.update({ where: { id: beasts.bear.id }, data: { size: { width: 2, height: 2 } } });

  it.each(['by its row', 'by damage', 'by hand'] as const)('has its own size again where an effect on it ended during the form (%s)', async (how) => {
    await big();
    await with_({});
    const id = await grow();
    await isSide(2);
    await turned();
    await isSide(3);
    await ask('gm', 'effect.end', { id });
    await isSide(2);
    await leave[how]();
    await isSide(1);
  });

  it.each(['by its row', 'by damage', 'by hand'] as const)('is enlarged still where the form ended first (%s)', async (how) => {
    await big();
    await with_({});
    await turned();
    const id = await grow();
    await isSide(3);
    await leave[how]();
    await isSide(2);
    await ask('gm', 'effect.end', { id });
    await isSide(1);
  });

  it.each(['a passing hour', 'a change of turn'])('has its own size again where the form and the effect run out in %s', async (how) => {
    for (const [side, steps, creatureType] of [[0.5, 1, 'Tiny beast'], [2, -1, 'Large beast']] as const) {
      await prisma.creatureTemplate.update({ where: { id: beasts.bear.id }, data: { size: { width: side, height: side }, creatureType } });
      await with_({});
      await turned();
      await isSide(side);
      await ask('gm', 'effect.apply', { targets: [{ tokenId: 'mage' }], effect: { name: 'Test Change', source: { kind: 'spell', name: 'Test Change' }, modifiers: [{ kind: 'size', steps }] } });
      await isSide(1);
      await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 1, clockTokenId: 'mage' } });
      if (how === 'a passing hour') await new Promise((resolve) => { sockets.gm.emit('time.pass', { minutes: 60 }, resolve); });
      else await onTurnChange(getSocketInstance(), campaignId, { prev: null, next: 'mage', roundWrapped: true });
      await until('both over', async () => (await rows()).length === 0 && !(await mage()).turned);
      await new Promise((r) => setTimeout(r, 200));
      isItself(await mage(), 40);
    }
  });

  it('an enlarged one is copied with its map and exported at its own size, as the effect stays behind', async () => {
    await with_({});
    await grow();
    await isSide(2);
    const { body } = await (await signedIn()).post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({}).expect(201);
    expect((await mage((body.map ?? body).id)).size).toEqual({ width: 1, height: 1 });
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'castforms-')), 'export.mistwarden');
    await (await prepareCampaignExport(campaignId, { userId: ids.gm, isAdmin: false }, { includeAudio: false })).writeTo(fs.createWriteStream(file));
    const maps = (await readZip(file)).map((entry) => entry.data.toString()).filter((text) => text.includes('"Mage"')).join('\n');
    fs.rmSync(path.dirname(file), { recursive: true });
    expect(maps).toContain('"Mage"');
    expect(maps).not.toMatch(/"width": ?2,\s*"height": ?2\b/);
    await isSide(2);
    await prisma.map.deleteMany({ where: { campaignId, id: { not: mapId } } });
  });

  it('the temporary hit points go first, and it goes on concentrating with the save its whole damage owes', async () => {
    await with_({ creatureState: { concentration: { spell: 'Bless', startedAt: '2026-12-18T10:00:00.000Z' } } });
    await turned('wolf');
    const now = await mage();
    expect(now.creatureState).toMatchObject({ concentration: { spell: 'Bless' } });
    await put([...readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === 'mage' ? { ...t, hp: { current: 11, max: 11, temp: 5 } } : t))]);
    expect(await hit(15)).toMatchObject({ ok: true });
    expect((await mage()).turned).toBeDefined();
    await automation({ damage: 'suggest', effects: 'suggest', concentration: 'suggest' });
    expect(await hit(30)).toMatchObject({ ok: true });
    isItself(await mage(), 11);
    expect(JSON.stringify((await mage()).creatureState)).toMatch(/"dc":15\b/);
    await until('the concentration ended', async () => !(await concentrating()));
  });

  it('the DM lowering its hit points by hand to nothing ends the form too', async () => {
    const agent = await signedIn();
    for (const [change, left] of [[{ hpChange: { delta: -16 } }, 35], [{ hpChange: { current: 0 } }, 40], [{ hp: { current: 0, max: 11, temp: 0 } }, 40]] as const) {
      await with_({});
      await turned('wolf');
      await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/mage`).send(change).expect(200);
      isItself(await mage(), left);
      expect(await rows()).toHaveLength(0);
    }
  });

  it('ends with the concentration', async () => {
    await with_({});
    await turned('wolf');
    await endConcentrationOf(campaignId, { characterId: caster }, () => true);
    isItself(await mage(), 40);
  });

  it('ends after its hour, a True Polymorph lasts', async () => {
    await with_({});
    await turned('wolf');
    const expire = async () => { await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 1 } }); sockets.gm.emit('time.pass', { minutes: 1 }, () => undefined); };
    await expire();
    await until('its end', async () => !(await mage()).turned);
    isItself(await mage(), 40);
    await turned('dragon', 'True Polymorph');
    await expire();
    await until('the lasting row', async () => (await rows()).some((r) => r.remainingRounds === null));
    expect((await mage()).turned).toMatchObject({ permanent: true, effectId: (await rows())[0].id });
    expect(await ask('gm', 'effect.end', { id: (await rows())[0].id })).toMatchObject({ ok: true });
    isItself(await mage(), 40);
  });

  it('a hidden caster\'s lasting form stays the DM\'s to know', async () => {
    await with_({});
    await put([...(await stored()), { ...base, id: 'lich', name: 'Lich', position: { x: 6, y: 1 }, controlledBy: null, type: 'npc', visible: false, hp: { current: 40, max: 40, temp: 0 }, statBlock: block }]);
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'lich', targetTokenIds: ['mage', 'bram'], ability: 'wis', dc: 40, spell: { name: 'True Polymorph', slotLevel: 9 }, secret: true });
    for (const tokenId of ['mage', 'bram']) await ask('gm', 'combat.save', { eventId, tokenId, choice: 'fail' });
    await ask('gm', 'combat.apply', { eventId });
    for (const tokenId of ['mage', 'bram']) expect(await ask('gm', 'character.form.start', { cast: { eventId, tokenId }, creatureId: beasts.wolf.id })).toEqual({ ok: true });
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 1 } });
    sockets.gm.emit('time.pass', { minutes: 1 }, () => undefined);
    await until('the lasting rows', async () => (await rows()).filter((r) => r.remainingRounds === null).length === 2);
    expect((await rows()).map((r) => r.hidden)).toEqual([true, true]);
  });

  it('a form whose row is gone, the server stopped between the two writes, is over', async () => {
    await with_({});
    await turned('wolf');
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await turned('bear');
    expect((await mage()).turned).toMatchObject({ name: beasts.bear.name, was: { hp: { current: 40, max: 40 }, statBlock: { ac: 13 } } });
    await endTokenFormsWithoutRow();
    expect((await mage()).turned).toBeDefined();
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await endTokenFormsWithoutRow();
    isItself(await mage(), 40);
  });

  it('a cast that asks about its target ends no other creature\'s left over form', async () => {
    await with_({});
    await turned('wolf');
    const orphan = { ...(await mage()), id: 'orphan', name: 'Orphan', position: { x: 8, y: 1 } };
    await put([...(await stored()), { ...orphan, turned: { ...orphan.turned!, effectId: 'gone' } }]);
    const eventId = await landed('alice', ['mage']);
    await ask('alice', 'character.form.options', { cast: { eventId, tokenId: 'mage' } });
    expect((await stored()).find((t) => t.id === 'orphan')?.turned).toBeDefined();
  });

  it('is limited to a rating below 1 as to any other', async () => {
    await with_({ statBlock: { ...block, challengeRating: '1/8' } });
    const rat = await prisma.creatureTemplate.create({ data: { name: `Rat ${runId}`, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: '1/8', creatureType: 'Tiny beast', size: { width: 1, height: 1 }, statBlock: { ac: 10, hpMax: 1, speed: '20 ft.', abilities: block.abilities } } });
    try {
      const eventId = await landed('gm', ['mage']);
      const { options, limit } = await ask('gm', 'character.form.options', { cast: { eventId, tokenId: 'mage' } });
      expect(limit).toMatchObject({ maxCr: 0.125 });
      expect(options!.map((o) => o.id)).toContain(rat.id);
      for (const { id } of Object.values(beasts)) expect(options!.map((o) => o.id)).not.toContain(id);
    } finally { await prisma.creatureTemplate.delete({ where: { id: rat.id } }); }
  });

  it('its limit is told to the one who plays it, never to another player', async () => {
    const limitOf = async (eventId: string) => (await ask('alice', 'character.form.options', { cast: { eventId, tokenId: 'mage' } })).limit;
    await with_({ controlledBy: ids.bob });
    expect(await limitOf(await landed('alice', ['mage']))).not.toHaveProperty('maxCr');
    await with_({ controlledBy: ids.alice });
    expect(await limitOf(await landed('alice', ['mage']))).toMatchObject({ maxCr: 3 });
  });

  it('cannot take a second form, nor one at 0 hit points since the cast', async () => {
    const pick = (eventId: string) => ask('alice', 'character.form.start', { cast: { eventId, tokenId: 'mage' }, creatureId: beasts.wolf.id });
    await with_({});
    const dropped = await landed('alice', ['mage']);
    await with_({ hp: { current: 0, max: 40, temp: 0 } });
    expect(await pick(dropped)).toEqual({ ok: false, error: 'It cannot take a form now' });
    await with_({});
    // That ended the concentration: a new cast takes it up again, as the caster's sheet does.
    await setSheet(caster, holding('Polymorph'));
    expect(await pick(await landed('alice', ['mage']))).toEqual({ ok: true });
    expect(await pick(await landed('alice', ['mage']))).toEqual({ ok: false, error: 'It cannot take a form now' });
    expect(await rows()).toHaveLength(1);
  });

  it('goes on to another map and ends there', async () => {
    await with_({});
    await turned();
    const { id: next } = await prisma.map.create({ data: { campaignId, name: 'Cellar', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] } });
    await (await signedIn()).post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/move`).send({ tokenIds: ['mage'], targetMapId: next }).expect(200);
    expect((await mage(next)).turned).toBeDefined();
    expect(await ask('gm', 'effect.end', { id: (await rows())[0].id })).toMatchObject({ ok: true });
    isItself(await mage(next), 40);
    await prisma.map.delete({ where: { id: next } });
  });

  it('a copy of the map and the export of the campaign hold it as itself', async () => {
    await with_({});
    await turned();
    const { body } = await (await signedIn()).post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({}).expect(201);
    isItself(await mage((body.map ?? body).id), 40);
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'castforms-')), 'export.mistwarden');
    await (await prepareCampaignExport(campaignId, { userId: ids.gm, isAdmin: false }, { includeAudio: false })).writeTo(fs.createWriteStream(file));
    const all = (await readZip(file)).map((entry) => entry.data.toString()).join('\n');
    fs.rmSync(path.dirname(file), { recursive: true });
    expect(all).toContain('"Mage"');
    expect(all).not.toContain('"turned"');
    expect(all).not.toMatch(/"hpMax": ?34[^]*"name": ?"Mage"|"max": ?34/);
    await prisma.map.deleteMany({ where: { campaignId, id: { not: mapId } } });
  });
});
