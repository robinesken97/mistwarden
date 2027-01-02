// Added for Mistwarden on 2027-01-02.
/**
 * Darts that hit by themselves (SRD 5.1, Magic Missile; services/combatEvents.ts strikeDarts), and the DM's word on whom Sculpt
 * Spells spares (spareTarget), over real sockets, in a fight:
 * - no attack roll and no save, one damage roll for all darts, each creature as often as darts strike it, by its own defenses;
 * - as many darts as the spell has at the slot, no more and no fewer; a typed die; a target its caster is not sent;
 * - Shield: asked before the damage is rolled, it stops the darts for who casts it, and for the rest of the round;
 * - a save of concentration for each dart, a failed death save for each at 0 hit points, none for the one that brings it there;
 * - the modes of the campaign, and Undo.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { readTokens, toJson } from '../../utils/prisma-json';
import type { CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import * as shared from '../shared';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, wizardId: string, fighterId: string;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };

const stats = {
  strength: { score: 10 }, dexterity: { score: 1 }, constitution: { score: 14 }, intelligence: { score: 16 }, wisdom: { score: 12 }, charisma: { score: 8 },
};
const wizard = () => ({
  characterName: 'Aldra', classes: [{ name: 'Wizard', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, spellcasting: {
    ability: 'intelligence', slots: { 1: { total: 4, expended: 0 } },
    spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false }, { name: 'Magic Missile', level: 1, prepared: true }],
  },
  stats, hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
  featuresAndTraits: [{ name: 'Sculpt Spells', description: '' }, { name: 'Overchannel', description: '' }],
});
const fighter = (more: Record<string, unknown> = {}) => ({
  characterName: 'Brannoc', classes: [{ name: 'Fighter', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 14,
  stats, hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...more,
});
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const npc = (id: string, x: number, more: Record<string, unknown> = {}) => ({
  ...base, id, name: id, position: { x, y: 3 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 20, max: 20, temp: 0 }, statBlock: { ac: 13, abilities: { dex: 1 } }, ...more,
});
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: wizardId, controlledBy: ids.alice, type: 'player', disposition: 'friendly', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: fighterId, controlledBy: ids.bob, type: 'player', disposition: 'friendly', hp: null },
  npc('mage', 1), npc('orc', 2), npc('ghost', 3, { visible: false }), npc('golem', 4, { statBlock: { ac: 13, abilities: { dex: 1 }, damageResistances: 'force' } }),
];
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });

type Ack = { ok: boolean; error?: string; eventId?: string };
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Ack>;
const last = (who: Who, id: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEvent).at(-1);
const offersTo = (who: Who) => heard[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => p as ReactionOffer);
async function until<T>(check: () => T, what: string): Promise<NonNullable<T>> {
  for (let i = 0; i < 100; i++) {
    const found = check();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const at = (id: string, stage: CombatEvent['stage'], who: Who = 'gm') => until(() => { const e = last(who, id); return e?.stage === stage ? e : null; }, `${who}: the event ${stage}`);
const targetOf = (event: CombatEvent, id: string) => event.targets.find((t) => t.creature.tokenId === id);
const quiet = () => new Promise((resolve) => setTimeout(resolve, 250));
const sheetOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as ReturnType<typeof wizard> & { concentration?: { pendingSaves?: unknown[] } | null };
const hpOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.hp!.current;
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const DART = { expression: '1d4+1', parts: [{ expression: '1d4+1', type: 'force' }] };
/** Every die of a dart shows a 1d1: 1 + 3. */
const FOUR = { expression: '1d1+3', parts: [{ expression: '1d1+3', type: 'force' }] };
const missile = (who: Who, actorTokenId: string, at_: Record<string, number>, more: Record<string, unknown> = {}) => ask(who, 'combat.request', {
  kind: 'darts', mapId, actorTokenId, targetTokenIds: Object.keys(at_), darts: Object.values(at_), damage: FOUR, spell: { name: 'Magic Missile', slotLevel: 1 }, ...more,
});

beforeAll(async () => {
  jest.spyOn(shared, 'withinCeiling').mockReturnValue(true);
  for (const who of WHO) ids[who] = (await createTestUser({ email: `darts-${who}-${runId}@test.mistwarden.local`, displayName: `Darts ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Darts ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  wizardId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(wizard()) } })).id;
  fighterId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(fighter()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
    { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [wizardId] },
    { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [fighterId] },
  ] });
  const row = { campaignId, school: 'Evocation', classes: ['Wizard'], range: '120 feet', duration: 'Instantaneous', castingTime: '1 action', components: 'V, S' };
  await prisma.spellTemplate.createMany({ data: [
    { ...row, name: 'Magic Missile', level: 1, damage: '1d4+1 force', projectiles: 3, projectilesPerSlot: 1 },
    { ...row, name: 'Scorching Ray', level: 2, damage: '2d6 fire', projectiles: 3, projectilesPerSlot: 1, attackType: 'ranged' },
    { ...row, name: 'Fireball', level: 3, damage: '8d6 fire', saveAbility: 'dexterity', saveEffect: 'half' },
  ] });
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
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  setState(campaignId, { active: true, round: 1, currentTokenId: 'mage', combatants: ['mage', 'pc', 'bob', 'orc', 'golem'].map(combatant) });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
  await prisma.character.update({ where: { id: fighterId }, data: { data: toJson(fighter()) } });
  await automation({ effects: 'auto' });
  await quiet();
  for (const who of WHO) heard[who] = [];
});

describe('darts that hit by themselves', () => {
  it('are shared out, with one damage roll and neither an attack roll nor a save, and wait for the DM where a player casts', async () => {
    const ack = await missile('alice', 'pc', { orc: 2, golem: 1 }, { damage: DART });
    expect(ack).toMatchObject({ ok: true });
    const event = await at(ack.eventId!, 'resolved');
    const { total } = event.damage!;
    expect(total).toBeGreaterThanOrEqual(2);
    expect(total).toBeLessThanOrEqual(5);
    expect(event).toMatchObject({ kind: 'cast', against: null, byPlayer: true, spell: { name: 'Magic Missile', slotLevel: 1 } });
    expect(event.roll).toBeUndefined();
    expect(targetOf(event, 'orc')).toMatchObject({ outcome: 'hit', darts: 2, damage: { amount: 2 * total, applied: false } });
    expect(targetOf(event, 'golem')).toMatchObject({ outcome: 'hit', darts: 1, damage: { amount: Math.floor(total / 2) } });
    const rolls = await prisma.diceRoll.findMany({ where: { combatEventId: ack.eventId } });
    expect(rolls.map((r) => [r.kind, r.expression])).toEqual([['damage', '1d4+1']]);
    // The caster reads how many struck whom, and no defense.
    const told = last('alice', ack.eventId!)!;
    expect(told.targets).toMatchObject([{ darts: 2, outcome: 'hit' }, { darts: 1, outcome: 'hit' }]);
    expect(targetOf(told, 'golem')!.damage).toEqual({ applied: false });

    expect(await ask('gm', 'combat.apply', { eventId: ack.eventId })).toMatchObject({ ok: true });
    await at(ack.eventId!, 'applied');
    expect(await hpOf('orc')).toBe(20 - 2 * total);
  });

  it('each dart meets the defenses on its own', async () => {
    const { eventId } = await missile('gm', 'mage', { golem: 3 }, { damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'force' }] } });
    const event = await at(eventId!, 'applied');
    // Half of 5 is 2, three times; half of 15 would be 7.
    expect(targetOf(event, 'golem')).toMatchObject({ damage: { amount: 6, applied: true, defenses: ['resistance'] } });
    expect(event.targets[0].damage).not.toHaveProperty('struck');
    expect(await hpOf('golem')).toBe(14);
  });

  it('are as many as the spell has at the slot, and are refused before anything is counted or stored', async () => {
    const before = await prisma.combatEvent.count({ where: { campaignId } });
    setState(campaignId, { ...getState(campaignId), currentTokenId: 'pc' });
    expect(await missile('alice', 'pc', { orc: 2 })).toEqual({ ok: false, error: 'Magic Missile has 3 darts at this level: give each a target' });
    expect(await missile('alice', 'pc', { orc: 4 })).toMatchObject({ ok: false });
    expect(await missile('alice', 'pc', { orc: 3 }, { spell: { name: 'Scorching Ray', slotLevel: 2 } })).toEqual({ ok: false, error: 'Scorching Ray has no darts that hit by themselves' });
    expect(await missile('alice', 'pc', { orc: 3 }, { spell: { name: 'Nowhere Bolt', slotLevel: 1 } })).toMatchObject({ ok: false, error: expect.stringMatching(/library/) });
    expect(await missile('alice', 'pc', { orc: 3 }, { darts: [1, 2] })).toMatchObject({ ok: false });
    // One the caster is not sent reads as none at all.
    expect(await missile('alice', 'pc', { orc: 2, ghost: 1 })).toEqual({ ok: false, error: 'Token not found' });
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(before);
    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'pc')?.economy?.action ?? false).toBe(false);
    const { eventId } = await missile('alice', 'pc', { orc: 4 }, { spell: { name: 'Magic Missile', slotLevel: 2 } });
    expect(targetOf(await at(eventId!, 'resolved'), 'orc')).toMatchObject({ darts: 4, damage: { amount: 16 } });
  });

  it('take a typed die, and Overchannel its most; not Twinned Spell', async () => {
    expect(await missile('alice', 'pc', { orc: 3 }, { damage: DART, typed: [5] })).toEqual({ ok: false, error: '1d4 shows 1 to 4' });
    const typed = await missile('alice', 'pc', { orc: 3 }, { damage: DART, typed: [2] });
    expect(await at(typed.eventId!, 'resolved')).toMatchObject({ damage: { total: 3, parts: [{ amount: 3, type: 'force' }] }, targets: [{ damage: { amount: 9 } }] });
    const most = await missile('alice', 'pc', { orc: 3 }, { damage: DART, typed: [2], casting: { overchannel: true } });
    expect(await at(most.eventId!, 'resolved')).toMatchObject({ damage: { total: 5 }, options: ['Overchannel'] });
    expect(await missile('alice', 'pc', { orc: 3 }, { casting: { metamagic: ['Twinned Spell'] } })).toMatchObject({ ok: false });
  });

  it('at a creature nobody is sent: its DM alone hears of it', async () => {
    const { eventId } = await missile('gm', 'mage', { ghost: 2, orc: 1 });
    await at(eventId!, 'applied');
    await quiet();
    expect(last('alice', eventId!)!.targets).toMatchObject([{ creature: { tokenId: 'orc' }, darts: 1 }]);
    expect(JSON.stringify(heard.alice)).not.toContain('ghost');
    const alone = await missile('gm', 'mage', { ghost: 3 });
    await at(alone.eventId!, 'applied');
    await quiet();
    expect(last('alice', alone.eventId!)).toBeUndefined();
  });

  it('are put on at once where the campaign trusts its players, and roll nothing where damage is rolled by hand', async () => {
    await automation({ effects: 'auto', playerResults: 'apply' });
    const trusted = await missile('alice', 'pc', { orc: 3 });
    await at(trusted.eventId!, 'applied');
    expect(await hpOf('orc')).toBe(8);
    await automation({ effects: 'auto', attackDamage: 'manual' });
    const byHand = await missile('gm', 'mage', { orc: 3 });
    const event = await at(byHand.eventId!, 'applied');
    expect(event.damage).toBeUndefined();
    expect(targetOf(event, 'orc')).toMatchObject({ outcome: 'hit', darts: 3 });
    expect(await hpOf('orc')).toBe(8);
  });
});

describe('Shield against the darts', () => {
  it('is asked before the damage is rolled, stops them for who casts it, and holds for the round', async () => {
    const { eventId } = await missile('gm', 'mage', { pc: 2, bob: 1 });
    const card = await until(() => offersTo('alice')[0], "Aldra's card");
    expect(card).toMatchObject({ kind: 'event', eventId, reactorTokenId: 'pc', text: "mage's Magic Missile hits you.", options: [{ key: 'spell:shield' }] });
    expect(offersTo('bob')).toEqual([]);
    expect(last('gm', eventId!)).toMatchObject({ stage: 'awaitingReaction' });
    expect(last('gm', eventId!)!.damage).toBeUndefined();
    expect(await ask('alice', 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: true });
    const event = await at(eventId!, 'applied');
    expect(targetOf(event, 'pc')).toMatchObject({ outcome: 'miss', darts: 2, reactions: [{ name: 'Shield', damage: 'none' }] });
    expect(targetOf(event, 'pc')!.damage).toBeUndefined();
    expect(targetOf(event, 'bob')).toMatchObject({ outcome: 'hit', damage: { amount: 4, applied: true } });
    const sheet = await sheetOf(wizardId);
    expect(sheet.hp.current).toBe(30);
    expect(sheet.spellcasting.slots[1].expended).toBe(1);
    expect((await sheetOf(fighterId)).hp.current).toBe(26);

    heard.alice = [];
    const again = await missile('gm', 'mage', { pc: 3 });
    const stopped = await at(again.eventId!, 'applied');
    expect(targetOf(stopped, 'pc')).toMatchObject({ outcome: 'miss' });
    expect(stopped.damage).toBeUndefined();
    expect(offersTo('alice')).toEqual([]);
    expect((await sheetOf(wizardId)).hp.current).toBe(30);
  });

  it('skipped, or the DM going on, lets them through', async () => {
    const first = await missile('gm', 'mage', { pc: 3 });
    const card = await until(() => offersTo('alice')[0], "Aldra's card");
    expect(await ask('alice', 'reaction.resolve', { id: card.id, choice: 'skip' })).toMatchObject({ ok: true });
    expect(targetOf(await at(first.eventId!, 'applied'), 'pc')).toMatchObject({ outcome: 'hit', damage: { amount: 12 } });
    expect((await sheetOf(wizardId)).hp.current).toBe(18);
    const second = await missile('gm', 'mage', { pc: 1, bob: 2 });
    await until(() => offersTo('alice')[1], 'the second card');
    expect(await ask('gm', 'combat.resolve', { eventId: second.eventId })).toMatchObject({ ok: true });
    await at(second.eventId!, 'applied');
    expect((await sheetOf(wizardId)).hp.current).toBe(14);
    expect((await sheetOf(fighterId)).hp.current).toBe(22);
  });
});

describe('each dart is a hit of its own', () => {
  it('asks who concentrates for a save each, and Undo takes them back with the damage', async () => {
    await prisma.character.update({ where: { id: fighterId }, data: { data: toJson(fighter({ concentration: { spell: 'Bless' } })) } });
    const { eventId } = await missile('gm', 'mage', { bob: 3 });
    await at(eventId!, 'applied');
    const sheet = await sheetOf(fighterId);
    expect(sheet.hp.current).toBe(18);
    expect(sheet.concentration!.pendingSaves).toMatchObject([{ dc: 10, damage: 4 }, { dc: 10, damage: 4 }, { dc: 10, damage: 4 }]);
    expect(await ask('gm', 'combat.undo', { eventId })).toMatchObject({ ok: true });
    const back = await sheetOf(fighterId);
    expect(back.hp.current).toBe(30);
    expect(back.concentration).toMatchObject({ spell: 'Bless' });
    expect(back.concentration!.pendingSaves ?? []).toEqual([]);
    expect(await ask('gm', 'combat.undo', { eventId, again: true })).toMatchObject({ ok: true });
    expect((await sheetOf(fighterId)).hp.current).toBe(18);
  });

  it('is a failed death save each at 0 hit points, and none for the darts that bring it there', async () => {
    await prisma.character.update({ where: { id: fighterId }, data: { data: toJson(fighter({ hp: { maximum: 30, current: 5, temporary: 0 } })) } });
    const down = await missile('gm', 'mage', { bob: 3 });
    expect(targetOf(await at(down.eventId!, 'applied'), 'bob')).toMatchObject({ damage: { amount: 12, applied: true }, consequences: [{ kind: 'down', status: 'applied' }] });
    expect(await sheetOf(fighterId)).toMatchObject({ hp: { current: 0 }, deathSaves: { failures: 0 } });
    const more = await missile('gm', 'mage', { bob: 2, orc: 1 });
    await at(more.eventId!, 'applied');
    expect(await sheetOf(fighterId)).toMatchObject({ hp: { current: 0 }, deathSaves: { failures: 2 } });
  });

  describe('and Undo takes back', () => {
    const undo = (eventId: string | undefined, more: object = {}) => ask('gm', 'combat.undo', { eventId, ...more });
    const stands = async () => { const { hp, deathSaves } = await sheetOf(fighterId); return { current: hp.current, temporary: hp.temporary, failures: deathSaves.failures }; };
    const starts = (hp: object, more: object = {}) => prisma.character.update({ where: { id: fighterId }, data: { data: toJson(fighter({ hp: { maximum: 30, current: 30, temporary: 0, ...hp }, ...more })) } });
    const darts = async (on: Record<string, number>) => { const { eventId } = await missile('gm', 'mage', on); await at(eventId!, 'applied'); await quiet(); return eventId!; };

    it('temporary hit points met first, for one creature of several', async () => {
      await starts({ temporary: 6 });
      const id = await darts({ bob: 2, golem: 1 });
      const after = { current: 28, temporary: 0, failures: 0 };
      expect([await stands(), await hpOf('golem')]).toEqual([after, 18]);
      expect(await undo(id, { targetTokenId: 'bob' })).toEqual({ ok: true });
      expect([await stands(), await hpOf('golem')]).toEqual([{ current: 30, temporary: 6, failures: 0 }, 18]);
      expect(await undo(id, { targetTokenId: 'bob', again: true })).toEqual({ ok: true });
      expect(await stands()).toEqual(after);
      expect(await undo(id)).toEqual({ ok: true });
      expect([await stands(), await hpOf('golem')]).toEqual([{ current: 30, temporary: 6, failures: 0 }, 20]);
    });

    it('resisted darts, by what each dealt', async () => {
      const id = await darts({ golem: 3 });
      expect(await hpOf('golem')).toBe(14);
      const second = await darts({ golem: 2, orc: 1 });
      expect(await hpOf('golem')).toBe(10);
      expect(await undo(id)).toEqual({ ok: true });
      expect(await hpOf('golem')).toBe(16);
      expect(await undo(second)).toEqual({ ok: true });
      expect([await hpOf('golem'), await hpOf('orc')]).toEqual([20, 20]);
    });

    it('a failed death save for each at 0 hit points, to the third', async () => {
      await automation({ effects: 'auto', deathSaves: 'auto' });
      await starts({ current: 0 }, { deathSaves: { successes: 1, failures: 0 } });
      const two = await darts({ bob: 2, orc: 1 });
      expect((await stands()).failures).toBe(2);
      const dead = await darts({ bob: 3 });
      expect((await stands()).failures).toBe(3);
      expect(await undo(dead)).toEqual({ ok: true });
      expect((await stands()).failures).toBe(2);
      expect(await undo(two)).toEqual({ ok: true });
      expect((await sheetOf(fighterId)).deathSaves).toEqual({ successes: 1, failures: 0 });
    });

    it('a heal or the undo of a hit before them: the darts that bring it to 0 then cost no death save, another hit at 0 does', async () => {
      await automation({ effects: 'auto', deathSaves: 'auto' });
      await starts({ current: 7 });
      const healed = await ask('gm', 'combat.request', { kind: 'heal', mapId, actorTokenId: 'mage', targetTokenIds: ['bob'], heal: { expression: '1d1+7' }, spell: { name: 'Cure Wounds', slotLevel: 1 } });
      await darts({ bob: 3 });
      expect(await stands()).toEqual({ current: 3, temporary: 0, failures: 0 });
      expect(await undo(healed.eventId)).toEqual({ ok: true });
      expect(await stands()).toEqual({ current: 0, temporary: 0, failures: 0 });
      await darts({ bob: 1, orc: 2 });
      expect((await stands()).failures).toBe(1);

      await starts({ current: 14 });
      await prisma.appliedChange.deleteMany({ where: { campaignId } });
      const first = await darts({ bob: 2, orc: 1 });
      expect(await undo(first)).toEqual({ ok: true });
      const three = await darts({ bob: 3 });
      expect(await undo(first, { again: true })).toEqual({ ok: true });
      expect(await stands()).toEqual({ current: 0, temporary: 0, failures: 0 });
      expect(await undo(three)).toEqual({ ok: true });
      expect(await stands()).toEqual({ current: 6, temporary: 0, failures: 0 });
    });

    it('the darts that brought it to 0', async () => {
      await automation({ effects: 'auto', deathSaves: 'auto' });
      await starts({ current: 5 });
      const down = await darts({ bob: 3 });
      expect(await stands()).toEqual({ current: 0, temporary: 0, failures: 0 });
      expect(await undo(down)).toEqual({ ok: true });
      expect(await stands()).toEqual({ current: 5, temporary: 0, failures: 0 });
    });
  });

  it('a failure between two darts deals none of them twice', async () => {
    await automation({ effects: 'suggest' });
    const { eventId } = await missile('gm', 'mage', { orc: 3 });
    await at(eventId!, 'resolved');
    const data = (await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId! } })).data as unknown as CombatEvent;
    // As a failure after the first dart leaves the row.
    data.targets[0].damage!.struck = { darts: 1, amount: 4, told: 4, warded: 0 };
    await prisma.combatEvent.update({ where: { id: eventId! }, data: { data: toJson(data) } });
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    const event = await at(eventId!, 'applied');
    expect(targetOf(event, 'orc')!.damage).toMatchObject({ amount: 12, applied: true });
    expect(await hpOf('orc')).toBe(12);
  });
});

describe('the DM corrects whom Sculpt Spells spares', () => {
  const FIRE = { expression: '1d1+9', parts: [{ expression: '1d1+9', type: 'fire' }] };
  const fireball = (sculpt: string[] | undefined, targetTokenIds = ['orc', 'golem']) => ask('alice', 'combat.request', {
    kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds, ability: 'dex', damage: FIRE, spell: { name: 'Fireball', slotLevel: 3 }, ...(sculpt && { casting: { sculpt } }),
  });

  it('puts one under it and takes it off again, which then rolls its save', async () => {
    const { eventId } = await fireball(['orc']);
    const event = await at(eventId!, 'resolved');
    expect(event).toMatchObject({ spares: 4, options: ['Sculpt Spells'] });
    expect(targetOf(event, 'orc')).toMatchObject({ outcome: 'success', passedBy: 'Sculpt Spells' });
    expect(last('alice', eventId!)).not.toHaveProperty('spares');
    expect(await ask('alice', 'combat.spare', { eventId, tokenId: 'golem', on: true })).toMatchObject({ ok: false });

    heard.gm = [];
    expect(await ask('gm', 'combat.spare', { eventId, tokenId: 'golem', on: true })).toMatchObject({ ok: true });
    const both = await at(eventId!, 'resolved');
    expect(targetOf(both, 'golem')).toMatchObject({ outcome: 'success', passedBy: 'Sculpt Spells' });
    expect(targetOf(both, 'golem')!.damage).toBeUndefined();
    expect(targetOf(both, 'golem')!.roll).toBeUndefined();

    heard.gm = [];
    for (const tokenId of ['orc', 'golem']) expect(await ask('gm', 'combat.spare', { eventId, tokenId, on: false })).toMatchObject({ ok: true });
    const none = await until(() => { const e = last('gm', eventId!); return e?.stage === 'resolved' && e.targets.every((t) => t.roll) ? e : null; }, 'both rolled');
    expect(none.options).toEqual([]);
    expect(targetOf(none, 'orc')).toMatchObject({ damage: { applied: false } });
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await at(eventId!, 'applied');
    expect(await ask('gm', 'combat.spare', { eventId, tokenId: 'orc', on: true })).toEqual({ ok: false, error: 'That event is applied already' });
  });

  it('asks a player\'s creature for its save once it is spared no longer, and takes the question back once it is', async () => {
    const { eventId } = await fireball(['bob'], ['bob', 'orc']);
    await at(eventId!, 'resolved');
    expect(await ask('gm', 'combat.spare', { eventId, tokenId: 'bob', on: false })).toMatchObject({ ok: true });
    await until(() => heard.bob.some(([e]) => e === 'combat.save.prompt'), 'the prompt');
    expect(targetOf(await at(eventId!, 'rolled'), 'bob')).toMatchObject({ pending: true });
    expect(await ask('gm', 'combat.spare', { eventId, tokenId: 'bob', on: true })).toMatchObject({ ok: true });
    expect(targetOf(await at(eventId!, 'resolved'), 'bob')).toMatchObject({ outcome: 'success', passedBy: 'Sculpt Spells' });
    expect(await ask('bob', 'combat.save', { eventId, tokenId: 'bob', choice: 'roll' })).toMatchObject({ ok: false });
  });

  it('never spares the caster, one it does not see, or more than 1 + the level', async () => {
    expect(await fireball(['pc'], ['pc', 'orc'])).toEqual({ ok: false, error: 'Sculpt Spells is for other creatures than the caster' });
    const { eventId } = await fireball(['ghost'], ['orc']);
    expect(await at(eventId!, 'resolved')).toMatchObject({ targets: [{ creature: { tokenId: 'orc' } }] });
    expect(await ask('gm', 'combat.spare', { eventId, tokenId: 'ghost', on: true })).toMatchObject({ ok: false });
    const darts = await missile('alice', 'pc', { orc: 3 });
    await at(darts.eventId!, 'resolved');
    expect(await ask('gm', 'combat.spare', { eventId: darts.eventId, tokenId: 'orc', on: true })).toMatchObject({ ok: false });
  });
});
