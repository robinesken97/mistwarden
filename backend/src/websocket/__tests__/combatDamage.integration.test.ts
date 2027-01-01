// Added for Mistwarden on 2026-12-22.
/**
 * A hit that stops before its damage (`stopAfterHit`, `awaitsDamage`, `combat.damage`: services/combatEvents.ts), end to
 * end over real sockets, in a fight:
 * - the stop on a hit and on a hit the server cannot decide; none on a miss, a natural 1 or with attack damage by hand;
 * - the answer: who may give it, once, within the limits, a critical doubling what is added, the player's word standing;
 * - the order of reactions: Shield before the damage, Uncanny Dodge after it, each asked for once;
 * - dice thrown at the table (`typed`): the d20's faces with the attack, then the damage's totals;
 * - the GM's resolve in both waits, a turn that passes, a restart, two waits at once, an opportunity attack, a target gone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { fifthEditionArmorClass } from '../../utils/rules/fifthEdition';
import { clearState, getState, setState, startTurn, type CombatantEntry } from '../initiativeState';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import * as websocket from '../utils';
import { countOnAttack, openCombatEvents } from '../../services/combatEvents';
import type { CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';
import { CLOSING, refuseEventWrites } from '../../__tests__/helpers/refuseEventWrites';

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
const rogue = () => ({
  characterName: 'Brannoc', classes: [{ name: 'Rogue', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 14,
  stats, hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
});
const AC = fifthEditionArmorClass(wizard()).value!;

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: wizardId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: rogueId, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'orc', name: 'Orc', position: { x: 3, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 200, max: 200, temp: 0 }, statBlock: { ac: 13, creatureType: 'Medium humanoid (orc)' } },
  { ...base, id: 'shape', name: 'Shape', position: { x: 4, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 200, max: 200, temp: 0 } },
];
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
/** Aldra's turn `t1`, in round 1. */
const fight = () => setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', turnId: 't1', combatants: [combatant('pc', 'player'), combatant('orc', 'npc'), combatant('bob', 'player')] });
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;

const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string; eventId?: string }>;
const last = (who: Who, id: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEventSent).at(-1);
const gmLast = (id: string) => last('gm', id) as CombatEvent | undefined;
const offersTo = (who: Who) => heard[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => p as ReactionOffer);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
const hpOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as ReturnType<typeof wizard>).hp.current;
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const damageRolls = (eventId: string) => prisma.diceRoll.findMany({ where: { campaignId, combatEventId: eventId, kind: 'damage' } });

/** Fixed totals: 1d1 and a bonus; 20 slashing. */
const PLAIN = { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }] };
/** Aldra hits the orc with her sword (a total of `total`) and stops before the damage. */
const strike = (targetTokenId = 'orc', total = 50, extra: Record<string, unknown> = {}) => ask('alice', 'combat.request', {
  kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId, roll: { expression: `1d1+${total - 1}` }, damage: PLAIN, weapon: { name: 'Longsword' }, stopAfterHit: true, ...extra,
});
/** The orc does the same to a player's creature, for the GM. */
const orcStrikes = (targetTokenId: string, total: number, extra: Record<string, unknown> = {}) => ask('gm', 'combat.request', {
  kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId, roll: { expression: `1d1+${total - 1}` }, damage: PLAIN, stopAfterHit: true, ...extra,
});
const smite = (more: Record<string, unknown> = {}) => ({ name: 'Divine Smite (2d8, vs undead or fiend)', expression: '2d1', type: 'radiant', ...more });
const answer = (who: Who, eventId: string, additions: unknown[] = []) => ask(who, 'combat.damage', { eventId, additions });
const NOT_WAITING = { ok: false, error: 'That attack is not waiting for its damage' };
const NOT_YOURS = { ok: false, error: 'That damage is not yours to roll' };
const waits = async (asked: { eventId?: string }) => {
  await until(() => gmLast(asked.eventId!)?.awaitsDamage === true, 'the hit waiting for its damage');
  return asked.eventId!;
};

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `hitdamage-${who}-${runId}@test.mistwarden.local`, displayName: `Hit ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Hit ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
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
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) },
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
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
  await prisma.character.update({ where: { id: rogueId }, data: { data: toJson(rogue()) } });
  await automation({ effects: 'auto' });
  await quiet();
  for (const who of WHO) heard[who] = [];
});

describe('the stop', () => {
  it('holds a hit before its damage and asks its player; the answer rolls it once with what is added', async () => {
    const id = await waits(await strike());
    expect(await damageRolls(id)).toEqual([]);
    expect(gmLast(id)).toMatchObject({ stage: 'rolled', awaitsDamage: true, targets: [{ outcome: 'hit' }] });
    await until(() => !!last('alice', id) && !!last('bob', id), 'the players\' copies');
    expect(last('alice', id)).toMatchObject({ stage: 'rolled', awaitsDamage: true, damageQuestion: { turnId: 't1' } });
    expect(await ask('gm', 'combat.apply', { eventId: id })).toEqual({ ok: false, error: 'That event still waits for its damage' });

    expect(await answer('alice', id, [smite()])).toEqual({ ok: true });
    await until(() => gmLast(id)?.stage === 'resolved', 'the resolved event');
    const gm = gmLast(id)!;
    expect(gm.awaitsDamage).toBeUndefined();
    expect(gm.hit).toBeUndefined();
    expect(gm.damage).toMatchObject({ total: 22, parts: [{ amount: 20, type: 'slashing' }, { amount: 2, type: 'radiant' }] });
    expect(gm.targets[0].damage).toMatchObject({ amount: 22, applied: false });
    const [roll, ...more] = await damageRolls(id);
    expect(more).toEqual([]);
    expect(roll).toMatchObject({ expression: '1d1+19+2d1', purpose: 'Longsword + Divine Smite damage' });
    expect(await answer('alice', id, [smite()])).toEqual(NOT_WAITING);
  });

  it('goes on at once without the field, on a miss, on a natural 1 and with attack damage by hand', async () => {
    const plain = await strike('orc', 50, { stopAfterHit: undefined });
    const miss = await strike('orc', 5);
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0);
    const one = await strike('orc', 0, { roll: { expression: '1d20+40' } }).finally(() => dice.mockRestore());
    await automation({ effects: 'auto', attackDamage: 'manual' });
    const byHand = await strike();
    const all = [plain, miss, one, byHand].map((a) => a.eventId!);
    await until(() => all.every((id) => gmLast(id)?.stage === 'resolved' || gmLast(id)?.stage === 'applied'), 'the four attacks');
    expect(all.map((id) => gmLast(id)!.targets[0].outcome)).toEqual(['hit', 'miss', 'miss', 'hit']);
    expect(all.map((id) => gmLast(id)!.damage?.total)).toEqual([20, undefined, undefined, undefined]);
    for (const id of all) {
      expect(gmLast(id)!.awaitsDamage).toBeUndefined();
      expect(await answer('alice', id)).toEqual(NOT_WAITING);
    }
  });

  it('holds a hit it cannot decide, the target having no Armor Class', async () => {
    const id = await waits(await strike('shape', 5));
    expect(gmLast(id)?.targets[0]).toMatchObject({ outcome: null });
    expect(await answer('alice', id, [smite()])).toEqual({ ok: true });
    await until(() => gmLast(id)?.stage === 'resolved', 'the resolved event');
    expect(gmLast(id)?.damage?.total).toBe(22);
  });

  it('keeps the actor\'s reaction of an opportunity attack spent, and two hits wait side by side', async () => {
    await automation({ effects: 'auto', opportunityAttacks: 'manual' });
    setState(campaignId, { ...getState(campaignId), currentTokenId: 'orc' });
    const first = await waits(await strike('orc', 50, { reaction: true }));
    expect(economy('pc')).toMatchObject({ reaction: true });
    const second = await waits(await strike());
    expect(await answer('alice', second)).toEqual({ ok: true });
    await until(() => gmLast(second)?.stage === 'resolved', 'the second attack');
    expect(gmLast(second)?.damage?.total).toBe(20);
    expect(gmLast(first)).toMatchObject({ stage: 'rolled', awaitsDamage: true });
    expect(await answer('alice', first, [smite()])).toEqual({ ok: true });
    await until(() => gmLast(first)?.stage === 'resolved', 'the first attack');
    expect(gmLast(first)?.damage?.total).toBe(22);
    expect(economy('pc')).toMatchObject({ reaction: true });
  });
});

describe('the answer', () => {
  it('is its player\'s or the GM\'s, and refused to another player as for an event that is not there', async () => {
    const id = await waits(await strike());
    expect(await answer('bob', id)).toEqual(NOT_YOURS);
    expect(await answer('bob', randomUUID())).toEqual(NOT_YOURS);
    expect(gmLast(id)?.awaitsDamage).toBe(true);
    expect(await answer('gm', id)).toEqual({ ok: true });
  });

  it('counts once: of two at the same time one rolls and the other is refused', async () => {
    const id = await waits(await strike());
    const acks = await Promise.all([answer('alice', id, [smite()]), answer('alice', id, [smite()])]);
    expect(acks.filter((a) => a.ok)).toHaveLength(1);
    expect(acks.find((a) => !a.ok)).toEqual(NOT_WAITING);
    expect(await damageRolls(id)).toHaveLength(1);
  });

  it('takes the slot of an addition with the damage, once; none without the level, on `manual`, or where none is left', async () => {
    const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as ReturnType<typeof wizard>).spellcasting.slots[1].expended;
    // A page from before spends the slot by the sheet itself and sends no level.
    expect(await answer('alice', await waits(await strike()), [smite()])).toEqual({ ok: true });
    expect(await used()).toBe(0);
    const id = await waits(await strike());
    expect(await answer('alice', id, [smite({ spend: 2 })])).toEqual({ ok: false, error: 'No level 2 slot left' });
    expect(await answer('bob', id, [smite({ spend: 1 })])).toEqual(NOT_YOURS);
    // Two smites where one slot is left: nothing is taken, and the hit goes on waiting.
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), spellcasting: { ...wizard().spellcasting, slots: { 1: { total: 2, expended: 1 } } } }) } });
    expect(await answer('alice', id, [smite({ spend: 1 }), smite({ spend: 1 })])).toEqual({ ok: false, error: 'No level 1 slot left' });
    expect(await used()).toBe(1);
    expect(await damageRolls(id)).toHaveLength(0);
    expect(gmLast(id)?.awaitsDamage).toBe(true);
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    const acks = await Promise.all([answer('alice', id, [smite({ spend: 1 })]), answer('alice', id, [smite({ spend: 1 })])]);
    expect(acks.filter((ack) => ack.ok)).toHaveLength(1);
    expect(await used()).toBe(1);
    await until(() => heard.alice.some(([e]) => e === 'character.updated'), 'her sheet with the slot taken');

    // The table not told of the sheet leaves the hit to go on, its slot taken.
    const told = jest.spyOn(websocket, 'emitCharacterUpdated').mockRejectedValueOnce(new Error('not told'));
    const untold = await waits(await strike());
    expect(await answer('alice', untold, [smite({ spend: 1 })])).toEqual({ ok: true });
    await until(() => gmLast(untold)?.stage === 'resolved', 'the hit gone on');
    expect(told).toHaveBeenCalled();
    told.mockRestore();
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });

    await automation({ effects: 'auto', slotsOnCast: 'manual' });
    expect(await answer('gm', await waits(await strike()), [smite({ spend: 1 })])).toEqual({ ok: true });
    expect(await used()).toBe(0);
  });

  it('doubles the dice of what is added on a critical hit', async () => {
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.99999);
    try {
      const id = await waits(await strike('orc', 0, { roll: { expression: '1d20' } }));
      expect(await answer('alice', id, [smite()])).toEqual({ ok: true });
      await until(() => gmLast(id)?.stage === 'resolved', 'the resolved event');
      expect((await damageRolls(id))[0]).toMatchObject({ expression: '2d1+19+4d1', purpose: 'Longsword + Divine Smite damage (Critical)' });
    } finally {
      dice.mockRestore();
    }
  });

  it('names what is added by its dice in the roll\'s terms, doubled on a critical hit', async () => {
    const terms = [{ label: 'Strength', amount: 19, kind: 'ability', key: 'strength' }];
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.99999);
    try {
      const id = await waits(await strike('orc', 0, { roll: { expression: '1d20' }, damage: { ...PLAIN, terms } }));
      expect(await answer('alice', id, [smite({ expression: '2d1+3' })])).toEqual({ ok: true });
      await until(() => gmLast(id)?.stage === 'resolved', 'the resolved event');
      const sent = () => heard.alice.filter(([e, p]) => e === 'dice.rolled' && (p as { combatEventId?: string; kind?: string }).combatEventId === id && (p as { kind?: string }).kind === 'damage').map(([, p]) => (p as { terms?: unknown }).terms).at(0);
      await until(() => !!sent(), 'her damage roll with its terms');
      expect(sent()).toEqual([terms[0], expect.objectContaining({ label: 'Divine Smite', amount: 3 }), expect.objectContaining({ label: 'Divine Smite', amount: 0, dice: '4d1' })]);
    } finally {
      dice.mockRestore();
    }
  });

  it('is refused past the limits of one roll, and the hit goes on waiting', async () => {
    const id = await waits(await strike('orc', 50, { damage: { expression: '1d1+1d1', parts: [{ expression: '1d1', type: 'slashing' }, { expression: '1d1', type: 'fire' }] } }));
    expect(await answer('alice', id, Array.from({ length: 7 }, () => smite()))).toEqual({ ok: false, error: 'A damage roll has at most 8 parts' });
    expect(await answer('alice', id, [smite({ expression: '1d1+'.repeat(49) + '1d1' })])).toMatchObject({ ok: false });
    expect(await answer('alice', id, [smite({ expression: '-5' })])).toMatchObject({ ok: false });
    expect(await damageRolls(id)).toEqual([]);
    expect(await answer('alice', id)).toEqual({ ok: true });
  });

  it('lets the player\'s word on the target stand; only the GM\'s copy says what the server knows', async () => {
    const id = await waits(await strike());
    expect(last('gm', id)?.damageQuestion).toMatchObject({ targetType: 'humanoid' });
    const versus = (says: boolean) => ({ versus: { types: ['undead', 'fiend'], answer: says } });
    expect(await answer('alice', id, [smite(versus(true)), { name: 'Hunter\'s Mark', expression: '1d1', type: null, ...versus(false) }])).toEqual({ ok: true });
    await until(() => gmLast(id)?.stage === 'resolved' && last('alice', id)?.stage === 'resolved' && last('bob', id)?.stage === 'resolved', 'the resolved event');
    // Added without a type of its own: the weapon's.
    expect(gmLast(id)?.damage).toMatchObject({ total: 23, parts: [{ amount: 21, type: 'slashing' }, { amount: 2, type: 'radiant' }] });
    expect(gmLast(id)?.additions).toEqual([
      expect.objectContaining({ known: 'humanoid', differs: true }),
      { name: 'Hunter\'s Mark', versus: { types: ['undead', 'fiend'], answer: false }, known: 'humanoid' },
    ]);
    for (const who of ['alice', 'bob'] as const) {
      const copies = heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p);
      expect(JSON.stringify(copies)).not.toMatch(/humanoid|undead|versus|"differs"|"additions"|"hit":\{|targetType/);
    }
  });

  it('knows a player character for a humanoid, and nothing of the type of an NPC with a sheet', async () => {
    const npc = await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Vault Keeper', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(rogue()) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'shape' ? { ...t, characterId: npc.id, hp: null } : t))) } });
    const versus = { types: ['undead', 'fiend'], answer: true };
    const type = async (targetTokenId: string) => {
      const id = await waits(await strike(targetTokenId));
      const question = last('gm', id)?.damageQuestion;
      expect(await answer('alice', id, [smite({ versus })])).toEqual({ ok: true });
      await until(() => !!gmLast(id)?.additions, 'what was added');
      return { targetType: question?.targetType, addition: gmLast(id)!.additions![0] };
    };
    expect(await type('shape')).toEqual({ targetType: undefined, addition: { name: smite().name, versus } });
    expect(await type('bob')).toEqual({ targetType: 'humanoid', addition: { name: smite().name, versus, known: 'humanoid', differs: true } });
  });

  it('is kept once rolled: where the event cannot be closed after its hit points changed, it is neither answered nor resolved again, and an apply takes nothing more', async () => {
    const id = await waits(await orcStrikes('bob', 50));
    // Outside a fight no card is offered: the event goes straight on.
    setState(campaignId, { ...getState(campaignId), active: false });
    const allow = await refuseEventWrites(campaignId, CLOSING);
    try {
      expect(await answer('gm', id)).toEqual({ ok: true });
    } finally {
      await allow();
    }
    expect(await hpOf(rogueId)).toBe(280);
    expect(await answer('gm', id)).toEqual(NOT_WAITING);
    expect(await ask('gm', 'combat.resolve', { eventId: id })).toEqual({ ok: false, error: 'That event is resolved already' });
    expect(gmLast(id)?.stage).toBe('resolved');
    // The GM's Apply closes it, and takes nothing more.
    expect(await ask('gm', 'combat.apply', { eventId: id })).toEqual({ ok: true });
    expect(await damageRolls(id)).toHaveLength(1);
    expect(await hpOf(rogueId)).toBe(280);
  });

  it('waits for the GM\'s apply where a player answers for the GM\'s attack', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, controlledBy: ids.alice } : t))) } });
    const id = await waits(await orcStrikes('shape', 50));
    expect(await answer('alice', id)).toEqual({ ok: true });
    await until(() => gmLast(id)?.stage === 'resolved', 'the resolved event');
    expect(gmLast(id)?.targets[0].damage).toMatchObject({ amount: 20, applied: false });
  });
});

describe('the order of reactions', () => {
  it('asks for Shield before the damage; a declined one is not asked for again', async () => {
    const asked = await orcStrikes('pc', AC);
    const id = asked.eventId!;
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(gmLast(id)?.awaitsDamage).toBeUndefined();
    expect(gmLast(id)?.damage).toBeUndefined();
    expect(await answer('gm', id)).toEqual(NOT_WAITING);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'skip' })).toMatchObject({ ok: true });
    await waits(asked);
    expect(await answer('gm', id)).toEqual({ ok: true });
    await until(() => gmLast(id)?.stage === 'applied', 'the applied event');
    expect(offersTo('alice')).toHaveLength(1);
    expect(await hpOf(wizardId)).toBe(280);
  });

  it('ends without damage where Shield turns the hit into a miss', async () => {
    const { eventId } = await orcStrikes('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => gmLast(eventId!)?.stage === 'applied', 'the applied event');
    expect(gmLast(eventId!)?.targets[0].outcome).toBe('miss');
    expect(gmLast(eventId!)?.hit).toBeUndefined();
    expect(await answer('gm', eventId!)).toEqual(NOT_WAITING);
    expect(await damageRolls(eventId!)).toEqual([]);
  });

  it('goes on to the damage where Shield is taken against a critical hit', async () => {
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.99999);
    try {
      const asked = await orcStrikes('pc', 0, { roll: { expression: '1d20' } });
      await until(() => offersTo('alice').length === 1, "Aldra's card");
      expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toMatchObject({ ok: true });
      const id = await waits(asked);
      expect(await answer('gm', id)).toEqual({ ok: true });
      await until(() => gmLast(id)?.stage === 'applied', 'the applied event');
      expect(gmLast(id)?.targets[0]).toMatchObject({ outcome: 'hit', critical: true, reactions: [{ name: 'Shield' }], damage: { amount: 21 } });
    } finally {
      dice.mockRestore();
    }
  });

  it('asks for Uncanny Dodge after the damage, and halves what was added with it', async () => {
    const id = await waits(await orcStrikes('bob', 50));
    expect(offersTo('bob')).toEqual([]);
    expect(await answer('gm', id, [smite()])).toEqual({ ok: true });
    await until(() => offersTo('bob').length === 1, "Brannoc's card");
    expect(gmLast(id)).toMatchObject({ stage: 'awaitingReaction', damage: { total: 22 } });
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => gmLast(id)?.stage === 'applied', 'the applied event');
    expect(gmLast(id)?.targets[0].damage).toMatchObject({ amount: 11 });
    expect(economy('bob')).toMatchObject({ reaction: true });
  });

  it('spends no reaction of the target\'s next turn on a hit that waited through its start', async () => {
    const id = await waits(await orcStrikes('bob', 50));
    setState(campaignId, startTurn({ ...getState(campaignId), currentTokenId: 'bob' }));
    expect(await answer('gm', id)).toEqual({ ok: true });
    await until(() => offersTo('bob').length === 1, "Brannoc's card");
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => gmLast(id)?.stage === 'applied', 'the applied event');
    expect(gmLast(id)?.targets[0].damage).toMatchObject({ amount: 10 });
    expect(economy('bob')?.reaction).toBe(false);
  });
});

describe('dice thrown at the table', () => {
  const SWORD = { expression: '1d8+3', parts: [{ expression: '1d8+3', type: 'slashing' }], weapon: true };
  const FLAMING = { expression: '1d8+3+2d6', parts: [{ expression: '1d8+3', type: 'slashing' }, { expression: '2d6', type: 'fire' }] };
  /** Aldra attacks the orc (Armor Class 13) at +5 with what her d20s showed. */
  const throws = (typed: number[], extra: Record<string, unknown> = {}) => ask('alice', 'combat.request', {
    kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d20+5' }, damage: SWORD, weapon: { name: 'Longsword' }, typed, ...extra,
  });
  const totals = (eventId: string, typed: number[], additions: unknown[] = [], who: Who = 'alice') => ask(who, 'combat.damage', { eventId, additions, typed });
  const asks = (eventId: string, additions: unknown[] = [], who: Who = 'alice') => ask(who, 'combat.damage', { eventId, additions, ask: true });
  const done = (eventId: string) => until(() => gmLast(eventId)?.stage === 'resolved' || gmLast(eventId)?.stage === 'applied', 'the event resolved');
  const attackRoll = (eventId: string) => prisma.diceRoll.findFirstOrThrow({ where: { combatEventId: eventId, kind: 'attack' } });

  it('hits by the face and the bonus, waits for the damage, and takes its total: both marked as typed', async () => {
    const eventId = await waits(await throws([8]));
    expect(gmLast(eventId)).toMatchObject({ roll: { face: 8, total: 13 }, targets: [{ outcome: 'hit' }] });
    expect(await attackRoll(eventId)).toMatchObject({ result: 13, purpose: 'Longsword Attack (typed)' });
    expect(await asks(eventId)).toEqual({ ok: true, parts: [{ dice: '1d8', low: 1, high: 8, flat: 3, type: 'slashing' }] });
    expect(await damageRolls(eventId)).toEqual([]);
    expect(await totals(eventId, [6])).toEqual({ ok: true });
    await done(eventId);
    expect(gmLast(eventId)).toMatchObject({ damage: { total: 9, parts: [{ amount: 9, type: 'slashing' }] }, targets: [{ damage: { amount: 9 } }] });
    expect(await damageRolls(eventId)).toEqual([expect.objectContaining({ result: 9, purpose: 'Longsword damage (typed)' })]);
  });

  it('misses, and asks for no damage', async () => {
    const { eventId } = await throws([7]);
    await done(eventId!);
    expect(gmLast(eventId!)).toMatchObject({ roll: { face: 7, total: 12 }, targets: [{ outcome: 'miss' }] });
    expect(await asks(eventId!)).toEqual(NOT_WAITING);
  });

  it('is a critical hit by the face: twice the dice are asked for, and no die is doubled again', async () => {
    const eventId = await waits(await throws([20]));
    expect(await asks(eventId)).toEqual({ ok: true, critical: true, parts: [{ dice: '2d8', low: 2, high: 16, flat: 3, type: 'slashing' }] });
    expect(await totals(eventId, [1])).toEqual({ ok: false, error: '2d8 shows 2 to 16' });
    expect(await totals(eventId, [16])).toEqual({ ok: true });
    await done(eventId);
    expect(gmLast(eventId)).toMatchObject({ damage: { total: 19 }, targets: [{ critical: true, damage: { amount: 19 } }] });
    expect((await damageRolls(eventId))[0].purpose).toBe('Longsword damage (Critical) (typed)');
  });

  it.each([['2d20kh1+5', [4, 15], 15, 'advantage'], ['2d20kl1+5', [18, 3], 3, 'disadvantage']] as const)('takes both faces of %s and keeps the one that counts', async (expression, faces, face, mode) => {
    const { eventId } = await throws([...faces], { roll: { expression } });
    await until(() => !!gmLast(eventId!)?.roll, 'the roll');
    expect(gmLast(eventId!)!.roll).toMatchObject({ face, total: face + 5, mode });
    expect((await attackRoll(eventId!)).breakdown).toMatchObject({ rolls: [{ results: [...faces], kept: [face] }, { value: 5 }] });
  });

  it('rolls a second d20 nobody threw and says so, and leaves out one too many', async () => {
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.45);
    try {
      const { eventId } = await throws([12], { roll: { expression: '2d20kh1+5' } });
      await until(() => !!gmLast(eventId!)?.roll, 'the roll');
      expect(await attackRoll(eventId!)).toMatchObject({ purpose: 'Longsword Attack (typed, the app rolled the other d20)', breakdown: { rolls: [{ results: [12, 10] }, {}] } });
      const plain = await throws([12, 19]);
      await until(() => !!gmLast(plain.eventId!)?.roll, 'the plain roll');
      expect(gmLast(plain.eventId!)!.roll).toMatchObject({ face: 12, total: 17 });
    } finally { dice.mockRestore(); }
  });

  it('rolls a typed 1 again where a feature does, in the app', async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), featuresAndTraits: [{ name: 'Lucky', description: '', reroll: { type: 'reroll', on: ['attack'], atMost: 1 } }] }) } });
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.7);
    try {
      const eventId = await waits(await throws([1, 2], { roll: { expression: '2d20kh1+5' } }));
      expect(gmLast(eventId)).toMatchObject({ roll: { face: 15 }, targets: [{ outcome: 'hit' }] });
      expect((await attackRoll(eventId)).breakdown).toMatchObject({ rolls: [{ results: [15, 2], rerolls: [{ index: 0, from: 1, to: 15 }] }, {}] });
    } finally { dice.mockRestore(); }
  });

  it('counts each damage type by its own total: resistance halves the fire alone', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: { ac: 13, damageResistances: 'fire' } } : t))) } });
    const eventId = await waits(await throws([10], { damage: FLAMING }));
    expect(await asks(eventId)).toMatchObject({ parts: [{ dice: '1d8', type: 'slashing' }, { dice: '2d6', low: 2, high: 12, flat: 0, type: 'fire' }] });
    expect(await totals(eventId, [5])).toMatchObject({ ok: false });
    expect(await totals(eventId, [5, 9])).toEqual({ ok: true });
    await done(eventId);
    expect(gmLast(eventId)).toMatchObject({ damage: { total: 17, parts: [{ amount: 8, type: 'slashing' }, { amount: 9, type: 'fire' }] }, targets: [{ damage: { amount: 12 } }] });
  });

  it('asks for what is added at the hit too, and takes its slot once', async () => {
    const eventId = await waits(await throws([20]));
    const added = [{ name: 'Divine Smite', expression: '2d8', type: 'radiant', spend: 1 }];
    expect(await asks(eventId, added)).toMatchObject({ parts: [{ dice: '2d8' }, { dice: '4d8', low: 4, high: 32, type: 'radiant' }] });
    expect(await totals(eventId, [9, 40], added)).toMatchObject({ ok: false });
    const slots = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as ReturnType<typeof wizard>).spellcasting.slots[1].expended;
    expect(await slots()).toBe(0);
    expect(await totals(eventId, [9, 20], added)).toEqual({ ok: true });
    await done(eventId);
    expect(await slots()).toBe(1);
    expect(gmLast(eventId)!.damage).toMatchObject({ total: 32, parts: [{ amount: 12 }, { amount: 20 }] });
  });

  it('refuses a face no d20 shows, and a d20 typed for a roll that has none', async () => {
    for (const typed of [[0], [21], [7.5], [], [1, 2, 3, 4]]) expect(await throws(typed)).toMatchObject({ ok: false });
    expect((await throws([21])).error).toBe('A d20 shows 1 to 20');
    expect(await throws([10], { roll: { expression: '12' } })).toMatchObject({ ok: false });
    expect(await prisma.combatEvent.count({ where: { campaignId, createdAt: { gte: new Date(Date.now() - 300) } } })).toBe(0);
  });

  it('takes nobody\'s dice for another\'s creature, the d20 or the damage', async () => {
    expect(await ask('bob', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d20+5' }, damage: SWORD, typed: [20] })).toMatchObject({ ok: false });
    const eventId = await waits(await throws([10]));
    expect(await totals(eventId, [8], [], 'bob')).toEqual(NOT_YOURS);
    expect(await asks(eventId, [], 'bob')).toEqual(NOT_YOURS);
    expect(await totals(eventId, [8])).toEqual({ ok: true });
  });

  it('goes the one way for a spell\'s attack, in one group', async () => {
    const spell = { spell: { name: 'Fire Bolt' }, weapon: undefined, damage: { expression: '1d10', parts: [{ expression: '1d10', type: 'fire' }] } };
    const eventId = await waits(await throws([14], spell));
    expect(await attackRoll(eventId)).toMatchObject({ purpose: 'Fire Bolt Attack (typed)' });
    expect(await totals(eventId, [10])).toEqual({ ok: true });
    await done(eventId);
    expect(gmLast(eventId)).toMatchObject({ kind: 'cast', damage: { total: 10, parts: [{ amount: 10, type: 'fire' }] } });
  });

  it('rolls nothing where the damage has no dice, and the DM\'s resolve rolls what was not typed', async () => {
    const { eventId } = await throws([10], { damage: { expression: '4', parts: [{ expression: '4', type: 'bludgeoning' }] } });
    await done(eventId!);
    expect(gmLast(eventId!)!.damage).toMatchObject({ total: 4 });
    const open = await waits(await throws([10]));
    expect(await ask('gm', 'combat.resolve', { eventId: open })).toEqual({ ok: true });
    expect((await damageRolls(open))[0].purpose).toBe('Longsword damage');
  });

  it('asks for the damage of a miss a feature turned into a hit', async () => {
    const { eventId } = await throws([7]);
    await done(eventId!);
    const event = gmLast(eventId!)!;
    await countOnAttack(websocket.getSocketInstance()!, { campaignId, userId: ids.alice, role: 'PLAYER' }, event, { name: 'Bardic Inspiration', dice: '1d6', total: 3, from: 'sheet' });
    await waits({ eventId });
    expect(await damageRolls(eventId!)).toEqual([]);
    expect(await totals(eventId!, [2])).toEqual({ ok: true });
    await done(eventId!);
    expect(gmLast(eventId!)).toMatchObject({ damage: { total: 5 }, targets: [{ outcome: 'hit', damage: { amount: 5 } }] });
  });

  it('keeps the order of reactions: Uncanny Dodge halves the typed total', async () => {
    await automation({ effects: 'auto', reactions: 'auto' });
    await prisma.character.update({ where: { id: rogueId }, data: { data: toJson({ ...rogue(), featuresAndTraits: [{ name: 'Uncanny Dodge' }] }) } });
    const asked = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'bob', roll: { expression: '1d20+5' }, damage: SWORD, typed: [15] });
    const eventId = await waits(asked);
    expect(offersTo('bob')).toEqual([]);
    expect(await totals(eventId, [7], [], 'gm')).toEqual({ ok: true });
    await until(() => offersTo('bob').length === 1, 'the card');
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'use' })).toMatchObject({ ok: true });
    await done(eventId);
    expect(gmLast(eventId)).toMatchObject({ damage: { total: 10 }, targets: [{ damage: { amount: 5 } }] });
  });
});

describe('nobody answers', () => {
  it('the GM\'s resolve rolls the attack\'s own damage, with no card after it', async () => {
    const id = await waits(await orcStrikes('bob', 50));
    expect(await ask('alice', 'combat.resolve', { eventId: id })).toMatchObject({ ok: false });
    expect(await ask('gm', 'combat.resolve', { eventId: id })).toEqual({ ok: true });
    await until(() => gmLast(id)?.stage === 'applied', 'the applied event');
    expect(offersTo('bob')).toEqual([]);
    expect(await hpOf(rogueId)).toBe(280);
  });

  it('keeps the weapon\'s extra critical die and its grip\'s reroll of the hit for the answer and the GM\'s resolve', async () => {
    const gwf = { name: 'Fighting Style: Great Weapon Fighting', reroll: { type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true } };
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), features: ['Savage Attacks'], featuresAndTraits: [gwf] }) } });
    const swing = { weaponAttack: { range: 5, twoHanded: true }, damage: { expression: '2d1+3', parts: [{ expression: '2d1+3', type: 'slashing' }], weapon: true }, roll: { expression: '1d20' } };
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.99999);
    try {
      const [answered, resolved] = [await waits(await strike('orc', 0, swing)), await waits(await strike('orc', 0, swing))];
      expect(await answer('alice', answered, [smite()])).toEqual({ ok: true });
      expect(await ask('gm', 'combat.resolve', { eventId: resolved })).toEqual({ ok: true });
      const rerolled = async (id: string) => {
        const [{ expression, breakdown }] = await damageRolls(id);
        return [expression, ...(breakdown as { rolls: Array<{ type: string; rerolls?: unknown[] }> }).rolls.filter((r) => r.type === 'dice').map((t) => t.rerolls?.length ?? 0)];
      };
      expect(await rerolled(answered)).toEqual(['5d1+3+4d1', 5, 0]);
      expect(await rerolled(resolved)).toEqual(['5d1+3', 5]);
    } finally {
      dice.mockRestore();
    }
  });

  it('the GM\'s resolve during the first window skips the card and rolls the damage', async () => {
    const { eventId } = await orcStrikes('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(await ask('gm', 'combat.resolve', { eventId })).toEqual({ ok: true });
    await until(() => gmLast(eventId!)?.stage === 'applied', 'the applied event');
    expect(heard.alice.filter(([e]) => e === 'reaction.resolved').map(([, p]) => p)).toEqual([{ id: offersTo('alice')[0].id, choice: 'skip', by: 'dm' }]);
    expect(await hpOf(wizardId)).toBe(280);
  });

  it('holds through the turn\'s end and a restart, is sent again with its question, and keeps the turn of the hit', async () => {
    const id = await waits(await strike());
    expect(await ask('alice', 'initiative.endTurn', { tokenId: 'pc', turnId: 't1' })).toMatchObject({ ok: true });
    clearOffers();
    clearState(campaignId);
    const again = await openCombatEvents(campaignId, 'PLAYER', ids.alice);
    expect(again.find((e) => e.id === id)).toMatchObject({ stage: 'rolled', awaitsDamage: true, damageQuestion: { turnId: 't1' } });
    const others = (await openCombatEvents(campaignId, 'PLAYER', ids.bob)).find((e) => e.id === id);
    expect(others).toMatchObject({ awaitsDamage: true });
    expect(others?.damageQuestion).toBeUndefined();
    expect(await answer('alice', id, [smite()])).toEqual({ ok: true });
    await until(() => gmLast(id)?.stage === 'resolved', 'the resolved event');
    expect(gmLast(id)?.damage?.total).toBe(22);
  });

  it('closes without damage where the target is gone, and refuses the answer, so nothing is spent for it', async () => {
    const id = await waits(await strike());
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().filter((t) => t.id !== 'orc')) } });
    expect(await answer('alice', id, [smite()])).toEqual({ ok: false, error: 'The target is gone: no damage was rolled' });
    await until(() => gmLast(id)?.stage === 'resolved', 'the resolved event');
    expect(gmLast(id)?.damage).toBeUndefined();
    expect(await answer('alice', id)).toEqual(NOT_WAITING);
  });

  it('tells the GM who resolves it that no damage was rolled, and closes it', async () => {
    const id = await waits(await strike());
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().filter((t) => t.id !== 'orc')) } });
    expect(await ask('gm', 'combat.resolve', { eventId: id })).toEqual({ ok: false, error: 'The target is gone: no damage was rolled' });
    await until(() => gmLast(id)?.stage === 'resolved', 'the resolved event');
    expect(gmLast(id)?.damage).toBeUndefined();
  });
});
