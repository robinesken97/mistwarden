// Added for Mistwarden on 2026-12-19.
/**
 * A spell's effect on who fails its save or is hit, through a combat event (services/combatEvents.ts), end to end over
 * real sockets, in a fight:
 * - the effect and its conditions land on every failed target through `applyEffect`, once, as the GM, after the reaction
 *   window; what belongs to the caster, not the target, stays off; what the target is immune to is left out;
 * - a player's event and the `suggest` setting wait for the GM's `combat.apply`; a player is told nothing of what waits,
 *   and nothing of a creature out of their sight;
 * - hit points are read again when the event is applied, so a drop to 0 is judged by what the creature has then;
 * - a spell cast again while it is held keeps the new rows (the client saves the sheet after it sent the request).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { GameSystem } from '../../game-systems';
import { readTokens, toJson } from '../../utils/prisma-json';
import { fifthEditionArmorClass } from '../../utils/rules/fifthEdition';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { clearOffers } from '../../services/reactions';
import type { CombatEventSent } from '../../utils/rules/effects/combatEvent';
import type { Socket as ClientSocket } from 'socket.io-client';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, wizardId: string, rogueId: string;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 14, modifier: 2 }, constitution: { score: 14, modifier: 2 },
  intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
};
const wizard = () => ({
  characterName: 'Aldra', classes: [{ name: 'Wizard', level: 3 }], level: 3, race: 'Human', proficiencyBonus: 2, spellcastingAbility: 'intelligence', acMode: 'computed',
  stats, hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
  spellcasting: { slots: { 1: { total: 2, expended: 0 } }, spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false }] },
});
/** A sheet whose spell save DC is high enough that a flat +0 save fails (a proficiency bonus of 25 stays under the stored event's DC limit of 40). */
const easy = () => ({ ...wizard(), proficiencyBonus: 25 });
const rogue = () => ({
  characterName: 'Brannoc', classes: [{ name: 'Rogue', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 14,
  stats, hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
});
const AC = fifthEditionArmorClass(wizard()).value!;

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
/** Every save of this block is a flat +0, so a DC of 35 fails them all and a Wisdom save of +90 passes. */
const block = { ac: 13, savingThrows: { wis: 0, dex: 0 }, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: wizardId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: rogueId, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'orc', name: 'Orc', position: { x: 3, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 15, max: 15, temp: 0 }, statBlock: block },
  { ...base, id: 'orc2', name: 'Orc two', position: { x: 4, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 15, max: 15, temp: 0 }, statBlock: block },
];
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
/** The orc's turn in round 1. */
const fight = () => setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [combatant('orc', 'npc'), combatant('pc', 'player'), combatant('bob', 'player')] });

const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string; eventId?: string }>;
const last = (who: Who, id: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEventSent).at(-1);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const put = (list: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
const sheet = (id: string, data: object) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const cond = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.conditions;
const concentrating = (spell: string, startedAt: string) => ({ ...getBlankCharacterTemplate(GameSystem.FIFTH_EDITION), concentration: { spell, startedAt } });
const names = (list: Array<{ effect: unknown }>) => list.map((r) => (r.effect as { name: string }).name);

/** Aldra's save request over `orc` and `orc2`, as `who` (the GM sets the DC, a player's is the sheet's). */
const save = (who: Who, over: Record<string, unknown> = {}) => ask(who, 'combat.request', {
  kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc', 'orc2'], ability: 'wis', ...(who === 'gm' && { dc: 35 }), spell: { name: 'Hold Person', slotLevel: 2 }, ...over,
});
/** Aldra's attack roll of 30 on the orc, with a spell if one is named and damage if given. */
const hit = (over: Record<string, unknown> = {}) => ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+29' }, ...over });

const app = createTestApp();
const aliceRest = request.agent(app);

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `effects-${who}-${runId}@test.mistwarden.local`, displayName: `Effects ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Effects ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  wizardId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(wizard()) } })).id;
  rogueId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(rogue()) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [wizardId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [rogueId] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson(tokens()) },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
  expect((await aliceRest.post('/api/auth/login').send({ email: `effects-alice-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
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
  await put(tokens());
  await sheet(wizardId, wizard());
  await sheet(rogueId, rogue());
  await automation({ effects: 'auto' });
  await quiet();
  for (const who of WHO) heard[who] = [];
});

describe('hit points read again when the event is applied', () => {
  /** Orc hit points, so a hit of 20 takes it to 0 or not. */
  const orcHp = (current: number) => put(tokens().map((t) => (t.id === 'orc' ? { ...t, hp: { current, max: 99, temp: 0 } } : t)));
  const orcOf = (id: string) => last('gm', id)!.targets[0];

  it('proposes a drop, then reads none when the creature was healed before the GM applied it, and sends a player no empty list', async () => {
    await automation({ effects: 'suggest' });
    await orcHp(10);
    const a = await hit({ damage: { expression: '1d1+19' } });
    expect(orcOf(a.eventId!).consequences).toEqual([{ kind: 'killed', status: 'proposed' }]);
    await until(() => !!last('alice', a.eventId!), 'Alice hears the event');
    // What waits for the GM is no news for a player: not "this drops to 0", and not an empty list that says the same.
    expect(last('alice', a.eventId!)!.targets[0]).not.toHaveProperty('consequences');
    await orcHp(99);
    await ask('gm', 'combat.apply', { eventId: a.eventId });
    expect(orcOf(a.eventId!).consequences).toBeUndefined();
  });

  it('reads the drop at the hit points of the apply: a creature hurt meanwhile is killed, and a drop still true stays one', async () => {
    await automation({ effects: 'suggest' });
    await orcHp(99);
    const a = await hit({ damage: { expression: '1d1+19' } });
    expect(orcOf(a.eventId!).consequences).toBeUndefined();
    await orcHp(5);
    await ask('gm', 'combat.apply', { eventId: a.eventId });
    expect(orcOf(a.eventId!).consequences).toEqual([{ kind: 'killed', status: 'applied' }]);
    await orcHp(10);
    const b = await hit({ damage: { expression: '1d1+19' } });
    expect(orcOf(b.eventId!).consequences).toEqual([{ kind: 'killed', status: 'proposed' }]);
    await ask('gm', 'combat.apply', { eventId: b.eventId });
    expect(orcOf(b.eventId!).consequences).toEqual([{ kind: 'killed', status: 'applied' }]);
  });
});

// The fixtures below serve the tests of the commits that follow.
void [aliceRest, names, cond, rows, concentrating, easy, save, AC];
