// Added for Mistwarden on 2026-12-25.
/**
 * The DC of a spell that belongs to another class than the one the sheet names (utils/rules/spellAbility.ts), read by the
 * server from the caster's own row: a save asked for, an effect's repeat save, an area the caster carries, Dispel Magic's
 * check and a staff. The caster is a cleric 3 / wizard 3 whose sheet names Wisdom: +3, WIS 14 (DC 13), INT 18 (DC 15), CHA 12 (DC 12).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { castSpellEffect } from '../../utils/rules/effects/upcast';
import { readEffects } from '../../utils/rules/effects';
import { runHook } from '../../services/effectClock';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import type { AreaDamageEvent } from '../../services/areaZones';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let campaignId: string, mapId: string, casterId: string, burningHands: string;
let ids: string[] = [];
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const told: string[] = [];

const call = (socket: ClientSocket, event: string, payload: unknown) => socket.timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string } & Record<string, unknown>>;
const sheet = {
  characterName: 'Ilse', level: 6, race: 'Tiefling', proficiencyBonus: 3, class: 'Cleric / Wizard',
  classes: [{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 3 }], hp: { current: 20, maximum: 20, temporary: 0 },
  stats: { strength: { score: 10 }, dexterity: { score: 10 }, constitution: { score: 10 }, intelligence: { score: 18 }, wisdom: { score: 14 }, charisma: { score: 12 } },
  featuresAndTraits: [{ name: 'Infernal Legacy' }],
  inventory: [{ name: 'Staff of Fire', quantity: 1, attuned: true, requiresAttunement: true }],
};
const spells = () => [
  { name: 'Sacred Flame', level: 0, class: 'Cleric' },
  { name: 'Burning Hands', level: 1, librarySpellId: burningHands },
  { name: 'Hold Person', level: 2, class: 'Wizard' },
  { name: 'Cloud of Daggers', level: 2, class: 'Wizard' },
  { name: 'Dispel Magic', level: 3, class: 'Wizard' },
  { name: 'Darkness', level: 2, class: 'Wizard' },
];
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});

beforeAll(async () => {
  ids = (await Promise.all(['gm', 'player', 'other'].map((name) =>
    prisma.user.create({ data: { email: `cast-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Cast ${name}` } })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Cast ${runId}`, ownerId: ids[0], vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION', automation: { slotsOnCast: 'manual' } } })).id;
  burningHands = (await prisma.spellTemplate.create({ data: { name: 'Burning Hands', level: 1, campaignId, classes: ['Sorcerer', 'Wizard'] } })).id;
  casterId = (await prisma.character.create({ data: { userId: ids[1], campaignId, name: 'Ilse', gameSystem: 'FIFTH_EDITION', data: toJson({ ...sheet, spellcasting: { class: 'Cleric', ability: 'wisdom', spells: spells() } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids[0], campaignId, role: 'GM', characterIds: [] },
    { userId: ids[1], campaignId, role: 'PLAYER', characterIds: [casterId] },
    { userId: ids[2], campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Keep', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [],
    tokens: toJson([tok('caster', 2, { characterId: casterId, controlledBy: ids[1], type: 'player' }), tok('mage', 18, { statBlock: { traits: [{ name: 'Spellcasting', description: 'Its spellcasting ability is Intelligence (spell save DC 13).\n\n2nd level (3 slots): hold person' }] } }), tok('orc', 12, { hp: { current: 99, max: 99, temp: 0 }, statBlock: { savingThrows: { dex: 0, wis: 0 } } })]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  [gm, player, other] = await Promise.all(ids.map(async (id) => server.connectAndAuth(await server.loginAs(id), campaignId)));
  for (const s of [player, other]) s.onAny((_event: string, payload: unknown) => { told.push(JSON.stringify(payload) ?? ''); });
});

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  for (const table of [prisma.activeEffect, prisma.diceRoll, prisma.combatEvent, prisma.map, prisma.spellTemplate, prisma.character] as Array<{ deleteMany(args: object): Promise<unknown> }>) await table.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
});

/** The DC the server rolled a save of the caster's spell against. */
async function dcOf(spell: Record<string, unknown>): Promise<number | null> {
  const event = waitForEvent<CombatEvent>(gm, 'combat.event', 5000);
  expect(await call(player, 'combat.request', { kind: 'save', mapId, actorTokenId: 'caster', targetTokenIds: ['orc'], ability: 'dex', spell })).toMatchObject({ ok: true });
  const { against } = await event;
  return against?.kind === 'dc' ? against.dc : null;
}

describe('a save the caster asks for', () => {
  it('has the DC of the spell\'s class, by the class on the row and by the library\'s lists', async () => {
    expect(await dcOf({ name: 'Sacred Flame' })).toBe(13);
    expect(await dcOf({ name: 'Hold Person', slotLevel: 2 })).toBe(15);
    expect(await dcOf({ name: 'Burning Hands', id: burningHands, slotLevel: 1 })).toBe(15);
  });

  it('has the one asked for where the sheet has the name twice, no other, and tells no player the key', async () => {
    expect(await dcOf({ name: 'Darkness', slotLevel: 2, castAbility: 'cha' })).toBe(12);
    expect(await dcOf({ name: 'Darkness', slotLevel: 2, castAbility: 'int' })).toBe(15);
    expect(await dcOf({ name: 'Darkness', slotLevel: 2 })).toBe(13);
    expect(await dcOf({ name: 'Sacred Flame', castAbility: 'int' })).toBe(13);
    expect(told.some((p) => p.includes('Darkness'))).toBe(true);
    expect(told.some((p) => p.includes('castAbility'))).toBe(false);
  });

  it('refuses a DC a player sends', async () => {
    const answer = await call(player, 'combat.request', { kind: 'save', mapId, actorTokenId: 'caster', targetTokenIds: ['orc'], ability: 'dex', dc: 30, spell: { name: 'Sacred Flame' } });
    expect(answer.ok).toBe(false);
  });
});

it.each([['a character', 15], ['a creature', 13]])('an effect\'s repeat save has the DC of its spell, cast by %s', async (by, dc) => {
  const effect = { name: 'Hold Person', source: { kind: 'spell', name: 'Hold Person' }, modifiers: [], hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 'sourceSpellDC' }, onSuccess: 'end' } }] };
  const { applied } = await call(gm, 'effect.apply', { targets: [{ tokenId: 'orc' }], ...(by === 'a creature' ? { sourceTokenId: 'mage' } : { sourceCharacterId: casterId }), effect });
  const row = await prisma.activeEffect.findUniqueOrThrow({ where: { id: (applied as string[])[0] } });
  const stored = readEffects([row.effect])![0];
  const line = waitForEvent<{ text: string }>(gm, 'effect.hook', 5000);
  await runHook(server.io, campaignId, { row, effect: stored, hook: stored.hooks![0] });
  expect((await line).text).toContain(`DC ${dc}`);
});

it('an area the caster carries has the DC of its spell', async () => {
  const damage = waitForEvent<AreaDamageEvent>(gm, 'area.damage', 10000);
  expect(await call(gm, 'area:add', { mapId, area: { shape: 'sphere', anchorX: 125, anchorY: 125, sizeFt: 10, exact: true, element: 'none', followTokenId: 'caster', label: 'Cloud of Daggers', effect: 'damage', damage: '4d4', damageType: 'slashing', saveAbility: 'dex' } })).toMatchObject({ ok: true });
  gm.emit('token.move.start', { tokenId: 'orc', mapId });
  gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 3, y: 2 });
  expect((await damage).save).toMatchObject({ dc: 15 });
});

it('Dispel Magic\'s check adds the modifier of its class', async () => {
  const { applied } = await call(gm, 'effect.apply', { targets: [{ tokenId: 'orc' }], sourceTokenId: 'orc', effect: castSpellEffect(srdSpellEffect('Barkskin')!, 9) });
  expect(await call(player, 'effect.dispel', { id: (applied as string[])[0], slotLevel: 3, casterCharacterId: casterId })).toMatchObject({ ok: true, check: { bonus: 4 } });
});

it('a staff casts with the best of the wielder\'s casting classes', async () => {
  expect(await call(player, 'item.charges.cast', { characterId: casterId, itemIndex: 0, spell: 'Fireball' })).toMatchObject({ ok: true, from: 'wielder', saveDc: 15, attackBonus: 7, abilityModifier: 4 });
});
