// Added for Mistwarden on 2026-12-18.
/**
 * The reaction window of a combat event (services/combatEvents.ts, cards by services/reactions.ts), end to end over real
 * sockets, in a fight:
 * - Shield (SRD 5.1): a hit the +5 turns into a miss deals nothing; the reaction is marked, the slot spent, the effect on
 *   (a later attack that round meets the higher AC, and no card);
 * - Uncanny Dodge (SRD 5.1, rogue 5th level): the attack's damage halved;
 * - no card where the reaction is used, the creature is at 0 hit points or incapacitated (its sheet), the attack is secret,
 *   the reactions automation is manual, or for another player's creature; no Uncanny Dodge without rolled damage;
 * - a reaction spent on one event closes the creature's card on another as Skip, and so does a drop to 0 hit points through another event;
 * - a creature in a form: no sheet reaction in Polymorph, no spell's (Shield) in Wild Shape but its class features (Uncanny Dodge), and no cast.
 * - the GM skips every card at once (`combat.resolve`), a card's timeout counts as Skip, and so does a fight that ends.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import * as dice from '../../services/dice';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { fifthEditionArmorClass } from '../../utils/rules/fifthEdition';
import { clearState, getState, setState, startTurn, type CombatantEntry } from '../initiativeState';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import type { CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { TURN_ATTACK_OPEN, TURN_CARDS_OPEN } from '../../services/combatEvents';
import * as shared from '../shared';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, wizardId: string, rogueId: string, wolfId: string;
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
  { ...base, id: 'orc', name: 'Orc', position: { x: 3, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 15, max: 15, temp: 0 }, statBlock: { ac: 13 } },
];
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
/** The orc's turn in round 1. */
const fight = () => setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [combatant('orc', 'npc'), combatant('pc', 'player'), combatant('bob', 'player')] });
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;

const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string; eventId?: string }>;
const last = (who: Who, id: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEventSent).at(-1);
const offersTo = (who: Who) => heard[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => p as ReactionOffer);
const offerOpenFor = (who: Who) => offersTo(who).some((o) => !resolvedTo(who).some((r) => r.id === o.id));
const resolvedTo = (who: Who) => heard[who].filter(([e]) => e === 'reaction.resolved').map(([, p]) => p as { id: string; choice: string; by: string });
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
const sheetOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as ReturnType<typeof wizard>;
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });

/** The orc attacks: a total of `total` (no d20, so no natural 20), 20 slashing damage unless `damage` says. */
const orcAttack = (targetTokenId: string, total: number, extra: { damage?: number; roll?: string; secret?: boolean } = {}) => ask('gm', 'combat.request', {
  kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId, roll: { expression: extra.roll ?? `1d1+${total - 1}` },
  damage: { expression: `1d1+${(extra.damage ?? 20) - 1}`, parts: [{ expression: `1d1+${(extra.damage ?? 20) - 1}`, type: 'slashing' }] },
  ...(extra.secret && { secret: true }),
});

beforeAll(async () => {
  // The DM's attacks of all these tests pass the ceiling on a quick run, and the refused one never brought its card.
  jest.spyOn(shared, 'withinCeiling').mockReturnValue(true);
  for (const who of WHO) ids[who] = (await createTestUser({ email: `reactions-${who}-${runId}@test.mistwarden.local`, displayName: `Reactions ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Reactions ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  wizardId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(wizard()) } })).id;
  rogueId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(rogue()) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [wizardId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [rogueId] },
    ],
  });
  wolfId = (await prisma.creatureTemplate.create({
    data: { name: 'Wolf', gameSystem: 'FIFTH_EDITION', campaignId, challengeRating: '1/4', creatureType: 'Medium beast', statBlock: { ac: 13, hpMax: 11, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 } } },
  })).id;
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
  await prisma.creatureTemplate.deleteMany({ where: { campaignId } });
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

describe('Shield', () => {
  it.each([['use', ['attackAction']], ['skip', ['attackAction', 'hit']]] as const)('a hit opens a bonus action attack only once the window is closed, and not where it became a miss (%s)', async (choice, on) => {
    const effect = { name: 'Test Boon', source: { kind: 'feature', name: 'Test Boon' }, modifiers: [{ kind: 'bonusAttack', hook: { on: 'hit', unlock: { do: 'attack' } } }], duration: { until: 'manual' } };
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect })).toMatchObject({ ok: true });
    const { eventId } = await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(economy('orc')!.events).toMatchObject([{ id: eventId, on: ['attackAction'] }]);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    await quiet();
    expect(economy('orc')!.events![0].on).toEqual(on);
    const again = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'pc', roll: { expression: '1d1' }, bonus: 'unlocked' }) as { warning?: string };
    expect(again.warning).toBe(choice === 'use' ? 'Nothing this turn has opened that bonus action' : undefined);
  });

  it('turns a hit into a miss: the reaction marked, the slot spent, the effect on, nothing applied', async () => {
    const { eventId } = await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    const card = offersTo('alice')[0];
    expect(card).toMatchObject({ kind: 'event', eventId, reactorTokenId: 'pc', text: "Orc's attack hits you.", options: [{ key: 'spell:shield', name: 'Shield', slotLevels: [1] }] });
    expect(offersTo('gm').map((o) => o.id)).toEqual([card.id]);
    expect(last('gm', eventId!)?.stage).toBe('awaitingReaction');
    // Nothing is applied while the window is open, even under auto.
    expect((await sheetOf(wizardId)).hp.current).toBe(300);
    expect(await ask('gm', 'combat.apply', { eventId })).toEqual({ ok: false, error: 'That event still waits for reactions' });

    expect(await ask('alice', 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    const gm = last('gm', eventId!) as CombatEvent;
    expect(gm.targets[0]).toMatchObject({ outcome: 'miss', ac: AC + 5, reactions: [{ name: 'Shield', by: { tokenId: 'pc' }, ac: AC + 5 }] });
    expect(gm.targets[0].damage).toBeUndefined();
    // A player is not told the Armor Class (playersSeeTargetNumbers off), only that Shield was taken.
    const alice = last('alice', eventId!)!;
    expect(alice.targets[0]).toMatchObject({ outcome: 'miss', reactions: [{ name: 'Shield' }] });
    expect(alice.targets[0].reactions?.[0].ac).toBeUndefined();
    expect(resolvedTo('alice')).toEqual([{ id: card.id, choice: 'use', by: 'player' }]);

    expect(economy('pc')).toMatchObject({ reaction: true });
    expect((await sheetOf(wizardId)).spellcasting.slots[1]).toEqual({ total: 2, expended: 1 });
    expect((await sheetOf(wizardId)).hp.current).toBe(300);
    const rows = await prisma.activeEffect.findMany({ where: { campaignId, targetCharacterId: wizardId } });
    expect(rows.map((r) => (r.effect as { name: string }).name)).toEqual(['Shield']);

    // The +5 holds for the rest of the round; the reaction is spent, so no card.
    heard.alice = [];
    const again = await orcAttack('pc', AC + 4);
    await until(() => last('gm', again.eventId!)?.stage === 'applied', 'the second attack');
    expect(last('gm', again.eventId!)?.targets[0]).toMatchObject({ outcome: 'miss', ac: AC + 5 });
    expect(offersTo('alice')).toEqual([]);
  });

  it('leaves a hit the +5 does not reach a hit, its damage applied', async () => {
    const { eventId } = await orcAttack('pc', AC + 5);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use', option: 'spell:shield', slotLevel: 1 })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 20, applied: true }, reactions: [{ name: 'Shield', ac: AC + 5 }] });
    expect((await sheetOf(wizardId)).hp.current).toBe(280);
  });

  it('leaves a critical hit a hit whatever the +5', async () => {
    // Every d20 a 20.
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.99999);
    try {
      const { eventId } = await orcAttack('pc', 0, { roll: '1d20' });
      await until(() => offersTo('alice').length === 1, "Aldra's card");
      expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toMatchObject({ ok: true });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
      expect(last('gm', eventId!)?.roll).toMatchObject({ total: 20, face: 20 });
      expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit', critical: true, ac: AC + 5, damage: { applied: true } });
    } finally {
      dice.mockRestore();
    }
  });

  it('refuses a slot level the sheet has none of, and the card stays open', async () => {
    await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    const card = offersTo('alice')[0];
    expect(await ask('alice', 'reaction.resolve', { id: card.id, choice: 'use', slotLevel: 3 })).toEqual({ ok: false, error: 'No level 3 slot left for Shield' });
    expect(await ask('alice', 'reaction.resolve', { id: card.id, choice: 'use', option: 'feature:uncanny dodge' })).toEqual({ ok: false, error: 'Pick one of the reactions offered' });
    expect(economy('pc')?.reaction).not.toBe(true);
    expect(await ask('alice', 'reaction.resolve', { id: card.id, choice: 'skip' })).toMatchObject({ ok: true });
  });
});

describe('Uncanny Dodge', () => {
  it('halves the damage of the attack that hits', async () => {
    const { eventId } = await orcAttack('bob', 50);
    await until(() => offersTo('bob').length === 1, "Brannoc's card");
    const card = offersTo('bob')[0];
    expect(card.options).toEqual([{ key: 'feature:uncanny dodge', name: 'Uncanny Dodge' }]);
    expect(await ask('bob', 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 10, applied: true }, reactions: [{ name: 'Uncanny Dodge', damage: 'half' }] });
    expect((await sheetOf(rogueId)).hp.current).toBe(290);
    expect(economy('bob')).toMatchObject({ reaction: true });
  });

  it('is asked before a player\'s hit goes on by itself (Player results)', async () => {
    await automation({ effects: 'auto', playerResults: 'apply' });
    const { eventId } = await ask('alice', 'combat.request', {
      kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'bob', roll: { expression: '1d1+49' }, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }] },
    });
    await until(() => offersTo('bob').length === 1, "Brannoc's card");
    await quiet();
    expect((await sheetOf(rogueId)).hp.current).toBe(300);
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect((await sheetOf(rogueId)).hp.current).toBe(290);
  });

  it('rounds odd damage down', async () => {
    const { eventId } = await orcAttack('bob', 50, { damage: 21 });
    await until(() => offersTo('bob').length === 1, "Brannoc's card");
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(last('gm', eventId!)?.targets[0].damage).toMatchObject({ amount: 10, applied: true });
  });

  it('is not offered where the attack damage is rolled by hand: nothing to halve', async () => {
    await automation({ effects: 'auto', attackDamage: 'manual' });
    const { eventId } = await orcAttack('bob', 50);
    await until(() => last('gm', eventId!)?.stage === 'applied' || last('gm', eventId!)?.stage === 'resolved', 'the event');
    await quiet();
    expect(offersTo('bob')).toEqual([]);
    expect(last('gm', eventId!)?.targets[0].damage).toBeUndefined();
  });
});

describe('who is asked', () => {
  it('asks only the creature\'s player and the GM: another player hears no card and cannot answer it', async () => {
    await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    await quiet();
    expect(offersTo('bob')).toEqual([]);
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'skip' })).toEqual({ ok: false, error: 'Only the creature\'s player or the DM can answer this' });
  });

  it('names an attacker the player is not sent to the GM alone, on the card and when it is asked for again', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, visible: false } : t))) } });
    const earlier = new Set((await prisma.combatEvent.findMany({ where: { campaignId }, select: { id: true } })).map((e) => e.id));
    const asked = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'pc', roll: { expression: `1d1+${AC - 1}` }, spell: { name: 'Fire Bolt' }, secret: false });
    expect(asked).toMatchObject({ ok: true });
    const { eventId } = asked;
    await until(() => offersTo('alice').length === 1 && offersTo('gm').length === 1, "Aldra's card");
    for (const who of ['alice', 'gm'] as const) sockets[who].emit('reactions.request_state');
    await until(() => offersTo('alice').length === 2 && offersTo('gm').length === 2, 'the open cards again');
    for (const card of offersTo('gm')) expect(card).toMatchObject({ eventId, triggerTokenId: 'orc', triggerName: 'Orc', text: "Orc's Fire Bolt hits you." });
    for (const card of offersTo('alice')) expect(card).toMatchObject({ eventId, triggerTokenId: null, triggerName: 'Unknown creature', text: "Unknown creature's attack hits you." });
    // The fight's earlier events name the orc: she was told of them while she saw it, and a reload sends them so.
    const since = heard.alice.filter(([e, p]) => !(e === 'combat.event' && earlier.has((p as { id: string }).id)));
    expect(since.filter(([, p]) => [(p as { id?: string }).id, (p as { eventId?: string }).eventId].includes(eventId)).length).toBeGreaterThan(2);
    expect(JSON.stringify(since)).not.toMatch(/Fire Bolt|"orc"/);
  });

  it('asks nobody whose reaction is used this round: the event goes on at once', async () => {
    const state = getState(campaignId);
    state.combatants.find((c) => c.tokenId === 'pc')!.economy = { action: false, bonus: false, reaction: true, movementFt: 0 };
    setState(campaignId, state);
    const { eventId } = await orcAttack('pc', AC);
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(offersTo('alice')).toEqual([]);
    expect(offersTo('gm')).toEqual([]);
    expect((await sheetOf(wizardId)).hp.current).toBe(280);
  });

  it('asks no creature at 0 hit points or incapacitated on its sheet', async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), hp: { maximum: 300, current: 0, temporary: 0 } }) } });
    const down = await orcAttack('pc', AC);
    await until(() => last('gm', down.eventId!)?.stage === 'applied', 'the applied event');
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), conditions: ['incapacitated'] }) } });
    const dazed = await orcAttack('pc', AC);
    await until(() => last('gm', dazed.eventId!)?.stage === 'applied', 'the applied event');
    expect(offersTo('alice')).toEqual([]);
    expect(offersTo('gm')).toEqual([]);
  });

  it('asks no confused creature (SRD 5.1: it can\'t take reactions), and refuses a card taken once it is confused', async () => {
    await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: wizardId }], sourceTokenId: 'orc', effect: srdSpellEffect('Confusion') })).toMatchObject({ ok: true });
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: false, error: 'Confusion: it cannot take reactions' });
    expect(economy('pc')?.reaction).not.toBe(true);
    expect((await sheetOf(wizardId)).spellcasting.slots[1]).toEqual({ total: 2, expended: 0 });
    heard.alice = [];
    const { eventId } = await orcAttack('pc', AC);
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(offersTo('alice')).toEqual([]);
  });

  it('asks no player about a secret attack', async () => {
    const { eventId } = await orcAttack('pc', AC, { secret: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    await quiet();
    expect(offersTo('alice')).toEqual([]);
    expect(offersTo('gm')).toEqual([]);
    expect((await sheetOf(wizardId)).hp.current).toBe(280);
  });

  it('closes the creature\'s card on another event as Skip once its reaction is spent: that event goes on', async () => {
    const first = await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, 'the first card');
    const second = await orcAttack('pc', AC + 10);
    await until(() => offersTo('alice').length === 2, 'the second card');
    const [one, two] = offersTo('alice');
    expect([one.eventId, two.eventId]).toEqual([first.eventId, second.eventId]);
    expect(await ask('alice', 'reaction.resolve', { id: one.id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', first.eventId!)?.stage === 'applied' && last('gm', second.eventId!)?.stage === 'applied', 'both events applied');
    expect(resolvedTo('alice')).toEqual(expect.arrayContaining([{ id: one.id, choice: 'use', by: 'player' }, { id: two.id, choice: 'skip', by: 'dm' }]));
    expect(last('gm', second.eventId!)?.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 20, applied: true } });
    expect(last('gm', second.eventId!)?.targets[0].reactions).toBeUndefined();
  });

  it('asks nobody where the reactions automation is manual, nor outside a fight', async () => {
    await automation({ effects: 'auto', reactions: 'manual' });
    const manual = await orcAttack('pc', AC);
    await until(() => last('gm', manual.eventId!)?.stage === 'applied', 'the applied event');
    await automation({ effects: 'auto' });
    clearState(campaignId);
    const outside = await orcAttack('pc', AC);
    await until(() => last('gm', outside.eventId!)?.stage === 'applied', 'the applied event');
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('a creature in a form', () => {
  /** A sheet in a form of the wolf: Wild Shape keeps its mind ('own'), Polymorph's is the form's. */
  const formed = (sheet: object, mind: 'own' | 'form') => ({
    ...sheet,
    hp: { maximum: 300, current: 300, temporary: 0, form: { creatureId: wolfId, name: 'Wolf', current: 100, maximum: 100, source: mind === 'own' ? { kind: 'feature', name: 'Wild Shape' } : { kind: 'spell', name: 'Polymorph' }, mind, looks: [] } },
  });
  const setSheet = (id: string, data: object) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });

  it('offers a Wild Shape wizard no Shield and a Polymorphed one none', async () => {
    for (const mind of ['own', 'form'] as const) {
      await setSheet(wizardId, formed(wizard(), mind));
      const { eventId } = await orcAttack('pc', 30);
      await until(() => last('gm', eventId!)?.stage === 'applied', `the applied event (${mind})`);
      expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit' });
    }
    await quiet();
    expect(offersTo('alice')).toEqual([]);
    expect(offersTo('gm')).toEqual([]);
    expect((await sheetOf(wizardId)).spellcasting.slots[1]).toEqual({ total: 2, expended: 0 });
  });

  it('refuses a Shield card taken once the creature is in a form', async () => {
    await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    await setSheet(wizardId, formed(wizard(), 'own'));
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: false, error: 'That reaction cannot be taken now' });
    expect(economy('pc')?.reaction).not.toBe(true);
    expect((await sheetOf(wizardId)).spellcasting.slots[1]).toEqual({ total: 2, expended: 0 });
  });

  it('offers a Wild Shape rogue Uncanny Dodge and a Polymorphed one nothing', async () => {
    await setSheet(rogueId, formed(rogue(), 'own'));
    await orcAttack('bob', 30);
    await until(() => offersTo('bob').length === 1, "Brannoc's card");
    expect(offersTo('bob')[0].options).toEqual([{ key: 'feature:uncanny dodge', name: 'Uncanny Dodge' }]);
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'skip' })).toMatchObject({ ok: true });

    heard.bob = [];
    clearOffers();
    fight();
    await setSheet(rogueId, formed(rogue(), 'form'));
    const { eventId } = await orcAttack('bob', 30);
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    await quiet();
    expect(offersTo('bob')).toEqual([]);
  });

  it('offers a Wild Shape rogue whose own hit points are 0 its reaction while the form stands: the form\'s are the ones in play', async () => {
    const shaped = formed(rogue(), 'own');
    await setSheet(rogueId, { ...shaped, hp: { ...shaped.hp, current: 0 } });
    await orcAttack('bob', 30);
    await until(() => offersTo('bob').length === 1, "Brannoc's card");
    expect(offersTo('bob')[0].options).toEqual([{ key: 'feature:uncanny dodge', name: 'Uncanny Dodge' }]);
  });

  it('takes Uncanny Dodge in Wild Shape: the form\'s damage halved, the reaction marked', async () => {
    await setSheet(rogueId, formed(rogue(), 'own'));
    const { eventId } = await orcAttack('bob', 30);
    await until(() => offersTo('bob').length === 1, "Brannoc's card");
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 10, applied: true }, reactions: [{ name: 'Uncanny Dodge', damage: 'half' }] });
    expect(economy('bob')).toMatchObject({ reaction: true });
    // The form took it: 10 of its 100, the own 300 untouched.
    expect((await prisma.character.findUniqueOrThrow({ where: { id: rogueId } })).data).toMatchObject({ hp: { current: 300, form: { current: 90 } } });
  });

  it('lets a later ray of a cast begun this turn go on in Wild Shape (SRD 5.1, Wild Shape), never in Polymorph, and still checks its casting options', async () => {
    const ray = { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+19' }, spell: { name: 'Scorching Ray', slotLevel: 2 } };
    const first = await ask('alice', 'combat.request', ray) as { ok: boolean; groupId?: string };
    expect(first).toMatchObject({ ok: true });
    await setSheet(wizardId, formed(wizard(), 'own'));
    expect(await ask('alice', 'combat.request', { ...ray, groupId: first.groupId })).toMatchObject({ ok: true, groupId: first.groupId });
    expect((await ask('alice', 'combat.request', { ...ray, groupId: first.groupId, casting: { metamagic: ['Quickened Spell'] } })).error).not.toBe('A creature in a form cannot cast spells');
    expect(await ask('alice', 'combat.request', ray)).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
    await setSheet(wizardId, formed(wizard(), 'form'));
    expect(await ask('alice', 'combat.request', { ...ray, groupId: first.groupId })).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
  });

  it('refuses in Wild Shape a ray of a group begun in an earlier turn: no cast goes on from an old group', async () => {
    const ray = { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+19' }, spell: { name: 'Scorching Ray', slotLevel: 2 } };
    const first = await ask('alice', 'combat.request', ray) as { ok: boolean; groupId?: string };
    expect(first).toMatchObject({ ok: true });
    // The next turn: the group's turn is over.
    setState(campaignId, { ...getState(campaignId), currentTokenId: 'pc' });
    await setSheet(wizardId, formed(wizard(), 'own'));
    expect(await ask('alice', 'combat.request', { ...ray, groupId: first.groupId })).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
  });

  it('lets the bolt of a Call Lightning the druid concentrates on go on in Wild Shape, never without the concentration nor in Polymorph', async () => {
    const bolt = { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], ability: 'dex', dc: 13, spell: { name: 'Call Lightning', slotLevel: 3 } };
    const concentrating = { ...wizard(), concentration: { spell: 'Call Lightning', startedAt: 1 } };
    await setSheet(wizardId, formed(concentrating, 'own'));
    expect(await ask('gm', 'combat.request', bolt)).toMatchObject({ ok: true });
    await setSheet(wizardId, formed(wizard(), 'own'));
    expect(await ask('gm', 'combat.request', bolt)).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
    await setSheet(wizardId, formed(concentrating, 'form'));
    expect(await ask('gm', 'combat.request', bolt)).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
  });

  it('refuses a cast by a creature in a form, with or without casting options', async () => {
    for (const mind of ['own', 'form'] as const) {
      await setSheet(wizardId, formed(wizard(), mind));
      const request = { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+19' }, spell: { name: 'Fire Bolt' } };
      expect(await ask('gm', 'combat.request', request)).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
      expect(await ask('gm', 'combat.request', { ...request, casting: { metamagic: ['Quickened Spell'] } })).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
    }
    await setSheet(wizardId, wizard());
    expect(await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+19' }, spell: { name: 'Fire Bolt' } })).toMatchObject({ ok: true });
  });

  it('lets a cast in a form go on where the table\'s rule castInForm is on (off by default, SRD 5.1)', async () => {
    // The GM's combat.request ceiling is 10 a second, and the tests before ask quickly.
    await new Promise((r) => setTimeout(r, 1000));
    const request = { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+19' }, spell: { name: 'Fire Bolt' } };
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { castInForm: true } } });
    try {
      for (const mind of ['own', 'form'] as const) {
        await setSheet(wizardId, formed(wizard(), mind));
        expect(await ask('gm', 'combat.request', request)).toMatchObject({ ok: true });
      }
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    }
    expect(await ask('gm', 'combat.request', request)).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
  });

  it('refuses a player the effect of a spell their character casts in a form, as it refuses the cast; a held spell, a running concentration and the DM go on', async () => {
    const refused = { ok: false, error: 'A creature in a form cannot cast spells' };
    const effect = (name: string, kind = 'spell') => ({ name, source: { kind, name }, modifiers: [], duration: { rounds: 10 } });
    const put = (who: 'alice' | 'gm', given: object = effect('Spiritual Weapon')) => ask(who, 'effect.apply', { targets: [{ characterId: wizardId }], sourceCharacterId: wizardId, effect: given });
    const holds = (concentration: object) => ({ ...wizard(), concentration: { startedAt: 1, ...concentration } });
    try {
      for (const mind of ['own', 'form'] as const) {
        await setSheet(wizardId, formed(wizard(), mind));
        expect(await put('alice')).toEqual(refused);
        expect(await prisma.activeEffect.count({ where: { campaignId, targetCharacterId: wizardId } })).toBe(0);
        // No spell is cast by a feature's effect, nor by the DM's hand.
        expect(await put('alice', effect('Keen Senses', 'feature'))).toMatchObject({ ok: true });
        expect(await put('gm')).toMatchObject({ ok: true });
        await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: wizardId } });
        // Readied or begun before the form: that spell alone.
        for (const holding of ['readied', 'casting']) {
          await setSheet(wizardId, formed(holds({ spell: 'Spiritual Weapon', holding }), mind));
          expect(await put('alice')).toMatchObject({ ok: true });
          expect(await put('alice', effect('Mage Armor'))).toEqual(refused);
        }
        // Concentrated on: goes on in Wild Shape, not in Polymorph.
        await setSheet(wizardId, formed(holds({ spell: 'Blur' }), mind));
        if (mind === 'own') expect(await put('alice', effect('Blur'))).toMatchObject({ ok: true });
        else expect(await put('alice', effect('Blur'))).toEqual(refused);
        await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: wizardId } });
      }
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { castInForm: true } } });
      expect(await put('alice')).toMatchObject({ ok: true });
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
      await setSheet(wizardId, wizard());
      expect(await put('alice')).toMatchObject({ ok: true });
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
      await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: wizardId } });
    }
  });

  it('Beast Spells (druid 18th level): a spell of only verbal and somatic components in Wild Shape, never a material one, an unknown one or in Polymorph', async () => {
    // The GM's combat.request ceiling is 10 a second, and the tests before ask quickly.
    await new Promise((r) => setTimeout(r, 1000));
    const spells = await Promise.all([['Flare Bolt', 'V, S'], ['Seed Shot', 'V, S, M (a seed)'], ['Hush Bolt', 'S'], ['Opal Bolt', 'V, S, M (an opal worth 100 gp)']].map(([name, components]) =>
      prisma.spellTemplate.create({ data: { name: `${name} ${runId}`, campaignId, gameSystem: 'FIFTH_EDITION', level: 0, components } })));
    const [vs, material, somatic, costly] = spells;
    const druid = { ...wizard(), classes: [{ name: 'Druid', level: 18 }], level: 18 };
    const cast = (spell: { id: string; name: string }) => ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+19' }, spell: { id: spell.id, name: spell.name } });
    try {
      await setSheet(wizardId, formed(druid, 'own'));
      expect(await cast(vs)).toMatchObject({ ok: true });
      expect(await cast(somatic)).toMatchObject({ ok: true });
      expect(await cast(material)).toEqual({ ok: false, error: 'A creature in a form cannot cast spells: Beast Spells provides no material components' });
      expect(await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+19' }, spell: { name: `Unheard Of ${runId}` } })).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
      // Archdruid: a material without a price is no bar, one with a price is.
      await setSheet(wizardId, formed({ ...druid, class: 'Druid', classes: [{ name: 'Druid', level: 20 }], level: 20, spellcasting: { ...druid.spellcasting, class: 'Druid' } }, 'own'));
      expect(await cast(material)).toMatchObject({ ok: true });
      expect(await cast(costly)).toEqual({ ok: false, error: 'A creature in a form cannot cast spells: Beast Spells provides no material components' });
      // Polymorph is no Wild Shape; a 17th-level druid has no Beast Spells.
      await setSheet(wizardId, formed(druid, 'form'));
      expect(await cast(vs)).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
      await setSheet(wizardId, formed({ ...druid, classes: [{ name: 'Druid', level: 17 }], level: 17 }, 'own'));
      expect(await cast(vs)).toEqual({ ok: false, error: 'A creature in a form cannot cast spells' });
      // The feature listed on the sheet counts as the level does.
      await setSheet(wizardId, formed({ ...wizard(), featuresAndTraits: [{ name: 'Beast Spells' }] }, 'own'));
      expect(await cast(vs)).toMatchObject({ ok: true });
    } finally {
      await setSheet(wizardId, wizard());
      await prisma.spellTemplate.deleteMany({ where: { id: { in: spells.map((x) => x.id) } } });
    }
  });
});

describe('a turn with a card open (#434 vs the reaction window)', () => {
  /** The fight on `tokenId`'s turn, with a turn id as a started fight has. */
  const turnOf = (tokenId: string, turnId: string) => setState(campaignId, { ...getState(campaignId), currentTokenId: tokenId, turnId });

  it('refuses the GM\'s Next and Next Round while a card of the turn is open; with skipCards the card closes as Skip and the turn passes', async () => {
    turnOf('orc', 'turn-orc');
    const { eventId } = await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(await ask('gm', 'initiative.next', { turnId: 'turn-orc' })).toEqual({ ok: false, error: TURN_CARDS_OPEN });
    expect(await ask('gm', 'initiative.nextRound', { turnId: 'turn-orc' })).toEqual({ ok: false, error: TURN_CARDS_OPEN });
    expect(getState(campaignId).currentTokenId).toBe('orc');
    expect(await ask('gm', 'initiative.next', { turnId: 'turn-orc', skipCards: true })).toMatchObject({ ok: true, advanced: true });
    expect(getState(campaignId).currentTokenId).toBe('pc');
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(resolvedTo('alice')).toEqual([{ id: offersTo('alice')[0].id, choice: 'skip', by: 'dm' }]);
    expect(economy('pc')?.reaction).not.toBe(true);
  });

  it('holds no stop at count 20 while a card of the turn is open; with skipCards it closes first, and the stop then waits', async () => {
    turnOf('orc', 'turn-orc');
    const fight = getState(campaignId);
    setState(campaignId, { ...fight, lairs: { orc: {} }, lairRound: fight.round, combatants: fight.combatants.map((c) => ({ ...c, initiative: 10 })) });
    // Everyone below 20: the next count 20 comes as the round turns.
    const last = getState(campaignId).combatants.at(-1)!.tokenId;
    const { eventId } = await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    setState(campaignId, { ...getState(campaignId), currentTokenId: last });
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => (t.id === 'orc' ? { ...t, statBlock: t.statBlock ?? { ac: 10 } } : t))) } });
    expect(await ask('gm', 'initiative.next', { turnId: 'turn-orc' })).toEqual({ ok: false, error: TURN_CARDS_OPEN });
    expect(getState(campaignId).lairStop).toBeUndefined();
    expect(await ask('gm', 'initiative.next', { turnId: 'turn-orc', skipCards: true })).toMatchObject({ ok: true, advanced: true });
    expect(getState(campaignId)).toMatchObject({ currentTokenId: last, turnId: 'turn-orc', lairStop: { round: fight.round + 1 } });
    expect(eventId).toBeDefined();
  });

  it('refuses a player\'s End turn while their attack waits for a reaction, naming neither the card nor its creature', async () => {
    turnOf('pc', 'turn-pc');
    await ask('alice', 'combat.request', {
      kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'bob', roll: { expression: '1d1+29' },
      damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }] },
    });
    await until(() => offersTo('bob').length === 1, "Brannoc's card");
    const refused = await ask('alice', 'initiative.endTurn', { tokenId: 'pc', turnId: 'turn-pc' });
    expect(refused).toEqual({ ok: false, error: TURN_ATTACK_OPEN });
    expect(refused.error).not.toMatch(/Brannoc|Uncanny|reaction|card/i);
    // The same while the DM holds the turn at count 20: the card is one of the turn itself, not of the stop.
    const state = getState(campaignId);
    state.lairStop = { turnId: 'stop', round: state.round };
    expect(await ask('alice', 'initiative.endTurn', { tokenId: 'pc', turnId: 'turn-pc' })).toEqual({ ok: false, error: TURN_ATTACK_OPEN });
    delete state.lairStop;
    // A player's skipCards changes nothing.
    expect(await ask('alice', 'initiative.endTurn', { tokenId: 'pc', turnId: 'turn-pc', skipCards: true })).toEqual({ ok: false, error: TURN_ATTACK_OPEN });
    expect(offerOpenFor('bob')).toBe(true);
    expect(await ask('bob', 'reaction.resolve', { id: offersTo('bob')[0].id, choice: 'skip' })).toMatchObject({ ok: true });
    expect(await ask('alice', 'initiative.endTurn', { tokenId: 'pc', turnId: 'turn-pc' })).toMatchObject({ ok: true, advanced: true });
  });

  it('passes Next Round with skipCards: the card closes as Skip and its event goes on before the round turns', async () => {
    turnOf('orc', 'turn-orc');
    const { eventId } = await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(await ask('gm', 'initiative.nextRound', { turnId: 'turn-orc', skipCards: true })).toMatchObject({ ok: true, advanced: true });
    // Applied before the answer: the skip's event went on in its own turn.
    expect(last('gm', eventId!)?.stage).toBe('applied');
    expect(getState(campaignId).round).toBe(2);
    expect(resolvedTo('alice')).toEqual([{ id: offersTo('alice')[0].id, choice: 'skip', by: 'dm' }]);
  });

  it('lets a player\'s End turn pass where their copy masks the reaction window: a refusal would tell them the creature has a reaction', async () => {
    // A thug with Uncanny Dodge on the GM's own sheet: no member reads it whole, so Aldra's copy says `rolled`.
    const thugId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Thug', gameSystem: 'FIFTH_EDITION', data: toJson(rogue()) } })).id;
    try {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), { ...base, id: 'thug', name: 'Thug', position: { x: 4, y: 1 }, characterId: thugId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null }]) } });
      setState(campaignId, { ...getState(campaignId), combatants: [...getState(campaignId).combatants, combatant('thug', 'npc')] });
      turnOf('pc', 'turn-pc');
      const { eventId } = await ask('alice', 'combat.request', {
        kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'thug', roll: { expression: '1d1+29' },
        damage: { expression: '1d1+9', parts: [{ expression: '1d1+9', type: 'slashing' }] },
      });
      await until(() => offersTo('gm').length === 1, "the thug's card (the GM's)");
      expect(last('alice', eventId!)?.stage).toBe('rolled');
      expect(await ask('alice', 'initiative.endTurn', { tokenId: 'pc', turnId: 'turn-pc' })).toMatchObject({ ok: true, advanced: true });
      // The GM's card stays open: it is the GM's to answer.
      expect(offerOpenFor('gm')).toBe(true);
    } finally {
      await prisma.character.deleteMany({ where: { id: thugId } });
    }
  });

  it('lets a card of an earlier turn hold no later one', async () => {
    turnOf('orc', 'turn-orc');
    await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    turnOf('bob', 'turn-bob');
    expect(await ask('gm', 'initiative.next', { turnId: 'turn-bob' })).toMatchObject({ ok: true, advanced: true });
  });
});

describe('a surprised actor (SRD 5.1, Surprise)', () => {
  it('is refused an attack or a cast on its first turn, and nothing is rolled or stored', async () => {
    const state = getState(campaignId);
    state.combatants.find((c) => c.tokenId === 'orc')!.surprised = true;
    setState(campaignId, state);
    const before = await prisma.combatEvent.count({ where: { campaignId } });
    expect(await orcAttack('pc', AC)).toEqual({ ok: false, error: 'Surprised: no move and no action on its first turn' });
    expect(await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'dex', dc: 12 })).toEqual({ ok: false, error: 'Surprised: no move and no action on its first turn' });
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(before);
    await quiet();
    expect(heard.gm.some(([e]) => e === 'dice.rolled')).toBe(false);
  });
});

describe('closing the window without a reaction', () => {
  it('closes a card as Skip when its holder drops to 0 hit points through another event', async () => {
    const first = await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    // A secret attack asks no card, and applies at once: 300 damage on 300 hit points.
    await orcAttack('pc', AC, { secret: true, damage: 300 });
    await until(() => last('gm', first.eventId!)?.stage === 'applied', 'the first event, closed with its holder');
    expect((await sheetOf(wizardId)).hp.current).toBe(0);
    expect(resolvedTo('alice')).toEqual([{ id: offersTo('alice')[0].id, choice: 'skip', by: 'dm' }]);
  });

  it('lets the GM skip every card at once with combat.resolve', async () => {
    const { eventId } = await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(await ask('alice', 'combat.resolve', { eventId })).toMatchObject({ ok: false });
    expect(await ask('gm', 'combat.resolve', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(resolvedTo('alice')).toEqual([{ id: offersTo('alice')[0].id, choice: 'skip', by: 'dm' }]);
    expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 20, applied: true } });
    expect(last('gm', eventId!)?.targets[0].reactions).toBeUndefined();
    expect(economy('pc')?.reaction).not.toBe(true);
    expect((await sheetOf(wizardId)).spellcasting.slots[1]).toEqual({ total: 2, expended: 0 });
  });

  it('counts the card of a fight that ended as Skip: the event goes on', async () => {
    const { eventId } = await orcAttack('pc', AC);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    clearState(campaignId);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use' })).toEqual({ ok: false, error: 'That reaction is over' });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(resolvedTo('alice')).toEqual([{ id: offersTo('alice')[0].id, choice: 'skip', by: 'dm' }]);
    expect((await sheetOf(wizardId)).hp.current).toBe(280);
  });

  it('counts a card whose time ran out as Skip', async () => {
    await automation({ effects: 'auto', reactionTimeout: '30s' });
    const timers = jest.spyOn(global, 'setTimeout');
    try {
      const { eventId } = await orcAttack('pc', AC);
      await until(() => offersTo('alice').length === 1, "Aldra's card");
      expect(offersTo('alice')[0].expiresAt).toEqual(expect.any(Number));
      // The card's own timer, run now rather than in 30 seconds.
      const timeout = timers.mock.calls.find(([, ms]) => ms === 30_000)?.[0] as (() => void) | undefined;
      expect(timeout).toBeDefined();
      timeout!();
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
      expect(resolvedTo('alice')).toEqual([{ id: offersTo('alice')[0].id, choice: 'skip', by: 'timeout' }]);
      expect((await sheetOf(wizardId)).hp.current).toBe(280);
    } finally {
      timers.mockRestore();
    }
  });
});

describe('a card that outlasts the start of its reactor\'s own turn (SRD 5.1: the reaction comes back then)', () => {
  const app = createTestApp();
  const rest = async (who: 'gm' | 'alice') => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: `reactions-${who}-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  const effects = () => prisma.activeEffect.findMany({ where: { campaignId } });
  /** A thug with Shield on the GM's own sheet, in a fight on Aldra's turn; Aldra hits it. Its card is the GM's. */
  async function lateCard() {
    const thugId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Thug', gameSystem: 'FIFTH_EDITION', data: toJson(wizard()) } })).id;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), { ...base, id: 'thug', name: 'Thug', position: { x: 4, y: 1 }, characterId: thugId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null }]) } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', turnId: 't1', combatants: [combatant('pc', 'player'), combatant('thug', 'npc'), combatant('bob', 'player')] });
    const { eventId } = await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'thug', roll: { expression: `1d1+${AC}` }, damage: { expression: '1d1+9' } });
    await until(() => offersTo('gm').length === 1, "the thug's card");
    return { thugId, eventId: eventId!, card: offersTo('gm')[0] };
  }

  it('counts a Shield taken after the reactor\'s turn began for that attack only: slot spent, the miss, no reaction marked, no effect row, and nothing of it sent to a player', async () => {
    const { thugId, eventId, card } = await lateCard();
    try {
      expect(await ask('alice', 'initiative.endTurn', { tokenId: 'pc', turnId: 't1' })).toMatchObject({ ok: true, advanced: true });
      expect(getState(campaignId).currentTokenId).toBe('thug');
      expect(getState(campaignId).turnsBegun).toEqual({ thug: 1 });
      expect(economy('thug')?.reaction).toBe(false);
      expect(await ask('gm', 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: true });
      expect(economy('thug')?.reaction).toBe(false);
      expect(await effects()).toHaveLength(0);
      expect((await sheetOf(thugId)).spellcasting.slots[1].expended).toBe(1);
      expect(last('gm', eventId)?.targets[0]).toMatchObject({ outcome: 'miss', reactions: [{ name: 'Shield' }] });
      // Aldra's copy masks the window: she heard no card, and no counter of any turn reaches a player.
      expect(heard.alice.filter(([e]) => e === 'reaction.offer')).toEqual([]);
      sockets.alice.emit('initiative.request_state');
      await quiet();
      expect(JSON.stringify(heard.alice)).not.toMatch(/turnsBegun/);
      expect(JSON.stringify(heard.bob)).not.toMatch(/turnsBegun/);
      // REST: a player is refused the fight, the GM's answer carries no counter.
      const player = await rest('alice');
      const gmRest = await rest('gm');
      const refused = await player.get(`/api/campaigns/${campaignId}/initiative`);
      expect(refused.status).toBe(403);
      expect(JSON.stringify(refused.body)).not.toMatch(/turnsBegun/);
      const ok = await gmRest.get(`/api/campaigns/${campaignId}/initiative`);
      expect(ok.status).toBe(200);
      expect(JSON.stringify(ok.body)).not.toMatch(/turnsBegun/);
    } finally {
      await prisma.character.deleteMany({ where: { id: thugId } });
    }
  });

  it('counts the same card used before the turn passes as ever: the reaction marked, the row on', async () => {
    const { thugId, card } = await lateCard();
    try {
      expect(await ask('gm', 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: true });
      expect(economy('thug')?.reaction).toBe(true);
      expect((await effects()).map((r) => (r.effect as { name: string }).name)).toEqual(['Shield']);
    } finally {
      await prisma.character.deleteMany({ where: { id: thugId } });
    }
  });

  it('closes the open card of a creature whose reaction the GM marks used by hand, so it takes no Shield on top of it once its turn begins', async () => {
    const { thugId, card } = await lateCard();
    try {
      expect(await ask('gm', 'economy.set', { tokenId: 'thug', patch: { reaction: true } })).toMatchObject({ ok: true });
      await until(() => resolvedTo('gm').some((r) => r.id === card.id), 'the card closing');
      expect(resolvedTo('gm').find((r) => r.id === card.id)).toMatchObject({ choice: 'skip' });
      setState(campaignId, startTurn({ ...getState(campaignId), currentTokenId: 'thug' }));
      expect(await ask('gm', 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: false });
      expect((await sheetOf(thugId)).spellcasting.slots[1].expended).toBe(0);
    } finally {
      await prisma.character.deleteMany({ where: { id: thugId } });
    }
  });

  it('keeps two budgets: a reaction spent now leaves a late card open, a late use closes the other late ones', async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', turnId: 't1', combatants: [combatant('orc', 'npc'), combatant('pc', 'player'), combatant('bob', 'player')] });
    const hit = async (n: number) => {
      await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'pc', roll: { expression: `1d1+${AC}` }, damage: { expression: '1d1+4' } });
      await until(() => offersTo('alice').length === n, `card ${n}`);
    };
    await hit(1);
    await hit(2);
    // Aldra's own turn begins with the two cards open (no End turn: it would be refused while they are).
    setState(campaignId, startTurn({ ...getState(campaignId), currentTokenId: 'pc' }));
    await hit(3);
    const [first, second, third] = offersTo('alice').map((o) => o.id);
    const open = () => [first, second, third].filter((id) => !resolvedTo('alice').some((r) => r.id === id));
    expect(await ask('alice', 'reaction.resolve', { id: third, choice: 'use' })).toMatchObject({ ok: true });
    await quiet();
    expect(open()).toEqual([first, second]);
    expect(economy('pc')?.reaction).toBe(true);
    expect(await ask('alice', 'reaction.resolve', { id: first, choice: 'use' })).toMatchObject({ ok: true });
    await quiet();
    expect(open()).toEqual([]);
    expect(resolvedTo('alice').find((r) => r.id === second)).toMatchObject({ choice: 'skip' });
    // Only the card of this turn put Shield on.
    expect(await effects()).toHaveLength(1);
  });

  it('reads the turn with the request: a turn that passes while the dice are rolled is not held by the card, which is late', async () => {
    const thugId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Thug', gameSystem: 'FIFTH_EDITION', data: toJson(wizard()) } })).id;
    const real = dice.rollForMember;
    const spy = jest.spyOn(dice, 'rollForMember').mockImplementationOnce(async (...args) => {
      // The GM's Next, in the middle of the request's first roll.
      setState(campaignId, startTurn({ ...getState(campaignId), currentTokenId: 'thug' }));
      return real(...args);
    });
    try {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), { ...base, id: 'thug', name: 'Thug', position: { x: 4, y: 1 }, characterId: thugId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null }]) } });
      setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', turnId: 't1', combatants: [combatant('pc', 'player'), combatant('thug', 'npc'), combatant('bob', 'player')] });
      await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'thug', roll: { expression: `1d1+${AC}` }, damage: { expression: '1d1+9' } });
      await until(() => offersTo('gm').length === 1, "the thug's card");
      expect(spy).toHaveBeenCalled();
      const now = getState(campaignId);
      expect(now.currentTokenId).toBe('thug');
      // The card holds turn t1, not the thug's own: the GM's Next is not refused.
      expect(await ask('gm', 'initiative.next', { turnId: now.turnId })).toMatchObject({ ok: true, advanced: true });
      // Taken now, it is late: no reaction marked.
      expect(await ask('gm', 'reaction.resolve', { id: offersTo('gm')[0].id, choice: 'use' })).toMatchObject({ ok: true });
      expect(economy('thug')?.reaction).toBe(false);
    } finally {
      spy.mockRestore();
      await prisma.character.deleteMany({ where: { id: thugId } });
    }
  });
});
