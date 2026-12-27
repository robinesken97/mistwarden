// Added for Mistwarden on 2026-12-19.
/**
 * A spell's effect on who fails its save or is hit, through a combat event (services/combatEvents.ts), end to end over
 * real sockets, in a fight:
 * - the effect and its conditions land on every failed target through `applyEffect`, once, as the GM, after the reaction
 *   window; what belongs to the caster, not the target, stays off; what the target is immune to is left out;
 * - a player's event and the `suggest` setting wait for the GM's `combat.apply`; a player is told nothing of what waits,
 *   and nothing of a creature out of their sight;
 * - healing, an effect and a cast only told (`heal`, `effect`, `cast`) go the same way, to the targets chosen;
 * - hit points are read again when the event is applied, so a drop to 0 is judged by what the creature has then;
 * - an apply that fails part way, or meets another, lands every part of the event once;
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
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { syncStandIns } from '../../services/standIn';
import { seenBy } from '../../services/effects';
import * as damageHandlers from '../handlers/damage';
import { CLOSING, refuseEventWrites } from '../../__tests__/helpers/refuseEventWrites';
import * as effectControl from '../../services/effectControl';
import { SRD_SPECIES_FEATURES } from '../../utils/rules/effects/srdFeatures.species';
import type { CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';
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
const block = { creatureType: 'Medium humanoid', ac: 13, savingThrows: { wis: 0, dex: 0 }, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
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
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) },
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

describe('what a spell leaves on who fails its save or is hit', () => {
  /** What the GM is sent for the target `index` of the event. */
  const gmTarget = (id: string, index = 0) => last('gm', id)!.targets[index];
  const paralyzed = [{ kind: 'condition', condition: 'paralyzed', status: 'proposed' }];

  it('proposes the spell\'s condition to each target that fails, and none to one that passes; a player is sent nothing of it', async () => {
    await automation({ effects: 'suggest' });
    await sheet(wizardId, easy());
    await put(tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: { ...block, savingThrows: { wis: 90 } } } : t)));
    const { eventId } = await save('alice');
    expect(last('gm', eventId!)!.targets.map((t) => t.outcome)).toEqual(['success', 'fail']);
    expect(gmTarget(eventId!, 0).consequences).toBeUndefined();
    expect(gmTarget(eventId!, 1).consequences).toEqual(paralyzed);
    expect(await rows()).toHaveLength(0);
    // The caster is told neither that something waits nor what: no field at all.
    expect(last('alice', eventId!)!.targets.map((t) => 'consequences' in t)).toEqual([false, false]);
  });

  it('proposes nothing where the outcome is not decided, or under the manual setting', async () => {
    await automation({ effects: 'suggest' });
    // No Armor Class known: the server cannot say hit or miss.
    await put(tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: {} } : t)));
    const undecided = await hit({ spell: { name: 'Ray of Frost' } });
    expect(gmTarget(undecided.eventId!).outcome).toBeNull();
    expect(gmTarget(undecided.eventId!).consequences).toBeUndefined();
    await automation({ effects: 'manual' });
    const manual = await save('gm');
    expect(gmTarget(manual.eventId!).consequences).toBeUndefined();
    expect(await rows()).toHaveLength(0);
  });

  it('proposes nothing to a creature immune to the condition, and leaves out only the part it is immune to', async () => {
    await automation({ effects: 'suggest' });
    await put(tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: { ...block, conditionImmunities: 'paralyzed' } } : t.id === 'orc2' ? { ...t, statBlock: { ...block, conditionImmunities: 'blinded' } } : t)));
    const hold = await save('gm');
    expect(gmTarget(hold.eventId!, 0).consequences).toBeUndefined();
    expect(gmTarget(hold.eventId!, 1).consequences).toEqual(paralyzed);
    // Sunburst blinds and hurts: the one immune to blindness is still hurt, and told nothing of a blindness it cannot have.
    const sun = await save('gm', { ability: 'con', spell: { name: 'Sunburst', slotLevel: 8 }, damage: { expression: '1d1+4' } });
    expect(gmTarget(sun.eventId!, 0).consequences).toEqual([{ kind: 'condition', condition: 'blinded', status: 'proposed' }]);
    expect(gmTarget(sun.eventId!, 1).consequences).toBeUndefined();
    expect(gmTarget(sun.eventId!, 1).damage).toBeDefined();
  });

  it('proposes an effect of no condition (Ray of Frost) as the effect, on a hit', async () => {
    await automation({ effects: 'suggest' });
    const ray = await hit({ spell: { name: 'Ray of Frost' } });
    expect(gmTarget(ray.eventId!).consequences).toEqual([{ kind: 'effect', name: 'Ray of Frost', status: 'proposed' }]);
  });

  it('leaves what is the caster\'s, not the target\'s, and what the GM judges, to the GM: nothing proposed', async () => {
    await automation({ effects: 'suggest' });
    const blast = await save('gm', { ability: 'dex', spell: { name: 'Delayed Blast Fireball', slotLevel: 7 } });
    expect(gmTarget(blast.eventId!).consequences).toBeUndefined();
    const weapon = await hit({ spell: { name: 'Spiritual Weapon' } });
    expect(gmTarget(weapon.eventId!).consequences).toBeUndefined();
    for (const name of ['Dominate Person', 'Dominate Beast', 'Dominate Monster', 'Heat Metal']) {
      const r = await save('gm', { spell: { name, slotLevel: 8 } });
      expect(gmTarget(r.eventId!).consequences).toBeUndefined();
    }
    // A spell with variants gives no one effect: the Apply effect dialog's.
    const variant = await save('gm', { spell: { name: 'Blindness/Deafness', slotLevel: 2 }, ability: 'con' });
    expect(gmTarget(variant.eventId!).consequences).toBeUndefined();
    expect(await rows()).toHaveLength(0);
  });

  it('leaves an attack spell whose library row also asks a save to the save: the hit proposes nothing', async () => {
    await automation({ effects: 'suggest' });
    const row = await prisma.spellTemplate.create({ data: { name: 'Ray of Frost', campaignId, level: 0, saveAbility: 'constitution' } });
    try {
      const ray = await hit({ spell: { name: 'Ray of Frost' } });
      expect(gmTarget(ray.eventId!).outcome).toBe('hit');
      expect(gmTarget(ray.eventId!).consequences).toBeUndefined();
    } finally {
      await prisma.spellTemplate.delete({ where: { id: row.id } });
    }
  });

  it('puts no condition on a creature the same event kills', async () => {
    await automation({ effects: 'suggest' });
    const orcHp = (current: number) => put(tokens().map((t) => (t.id === 'orc' ? { ...t, hp: { current, max: 99, temp: 0 } } : t)));
    await orcHp(99);
    const alive = await save('gm', { targetTokenIds: ['orc'], ability: 'con', spell: { name: 'Sunburst', slotLevel: 8 }, damage: { expression: '1d1+19' } });
    expect(gmTarget(alive.eventId!).consequences).toEqual([{ kind: 'condition', condition: 'blinded', status: 'proposed' }]);
    await orcHp(5);
    const dead = await save('gm', { targetTokenIds: ['orc'], ability: 'con', spell: { name: 'Sunburst', slotLevel: 8 }, damage: { expression: '1d1+19' } });
    expect(gmTarget(dead.eventId!).consequences).toEqual([{ kind: 'killed', status: 'proposed' }]);
  });
});

describe('putting the effect on', () => {
  const gmTarget = (id: string, index = 0) => last('gm', id)!.targets[index];

  it('puts one row on each target that fails, once, as the GM: in force at once, on the caster\'s concentration and clock, with the event\'s DC', async () => {
    const { eventId } = await save('gm');
    const found = await rows();
    expect(found).toHaveLength(2);
    expect(found.map((r) => r.targetTokenId).sort()).toEqual(['orc', 'orc2']);
    for (const row of found) {
      expect(row).toMatchObject({ pending: false, concentrationOf: wizardId, clockTokenId: 'pc', sourceCharacterId: wizardId, hidden: false });
      expect((row.effect as { hooks: Array<{ action: { save: { dc: unknown } } }> }).hooks[0].action.save.dc).toBe(35);
    }
    expect(await cond('orc')).toEqual(['Paralyzed']);
    expect(await cond('orc2')).toEqual(['Paralyzed']);
    expect(last('gm', eventId!)!.stage).toBe('applied');
    expect(gmTarget(eventId!, 0).consequences).toEqual([{ kind: 'condition', condition: 'paralyzed', status: 'applied', effectId: found.find((r) => r.targetTokenId === 'orc')!.id }]);
    // The caster is told it was put on, not which row.
    expect(last('alice', eventId!)!.targets[0].consequences).toEqual([{ kind: 'condition', condition: 'paralyzed', status: 'applied' }]);
    // Never twice.
    expect((await ask('gm', 'combat.apply', { eventId })).ok).toBe(false);
    expect(await rows()).toHaveLength(2);
  });

  it('rolls the save with what the target has against magic, poison, charm or fear, and without it where the save is against none', async () => {
    const trait = (key: string) => ({ featuresAndTraits: [{ description: '', ...SRD_SPECIES_FEATURES[key], name: key.split(':')[2] }] });
    const rolled = async (key: string, over: Record<string, unknown>) => {
      await sheet(rogueId, { ...rogue(), ...trait(key) });
      const { eventId, error } = await save('gm', { targetTokenIds: ['bob'], ...over });
      expect(error).toBeUndefined();
      expect(await ask('bob', 'combat.save', { eventId, tokenId: 'bob', choice: 'roll' })).toMatchObject({ ok: true });
      return (await prisma.diceRoll.findFirstOrThrow({ where: { campaignId, kind: 'save' }, orderBy: { rolledAt: 'desc' } })).expression.split('+')[0];
    };
    const poison = (type: string) => ({ spell: undefined, ability: 'con', damage: { expression: '1d4', parts: [{ expression: '1d4', type }] } });
    expect(await rolled('species:gnome:gnome cunning', {})).toBe('2d20kh1');
    expect(await rolled('species:gnome:gnome cunning', { spell: undefined })).toBe('1d20');
    expect(await rolled('species:dwarf:dwarven resilience', poison('poison'))).toBe('2d20kh1');
    expect(await rolled('species:dwarf:dwarven resilience', poison('fire'))).toBe('1d20');
    expect(await rolled('species:halfling:brave', { spell: { name: 'Fear', slotLevel: 3 } })).toBe('2d20kh1');
    expect(await rolled('species:halfling:brave', {})).toBe('1d20');
    expect(await rolled('species:*:fey ancestry', { spell: { name: 'Charm Person', slotLevel: 1 } })).toBe('2d20kh1');
    expect(await rolled('species:*:fey ancestry', {})).toBe('1d20');
  });

  it('puts the effect on a creature of the table only after the player\'s own save, never pending', async () => {
    const { eventId } = await save('gm', { actorTokenId: 'orc', targetTokenIds: ['bob', 'orc2'] });
    expect(await rows()).toHaveLength(0);
    expect(await ask('bob', 'combat.save', { eventId, tokenId: 'bob', choice: 'fail' })).toMatchObject({ ok: true });
    const found = await rows();
    expect(found.map((r) => [r.targetCharacterId ?? r.targetTokenId, r.pending, r.concentrationOf]).sort()).toEqual([[rogueId, false, 'orc'], ['orc2', false, 'orc']].sort());
    expect(last('gm', eventId!)!.targets.every((t) => t.consequences?.[0].status === 'applied' && !!t.consequences[0].effectId)).toBe(true);
    expect(JSON.stringify((await prisma.character.findUniqueOrThrow({ where: { id: rogueId } })).data)).toMatch(/paralyzed/i);
  });

  it('waits for the GM\'s apply where the setting is suggest, and for a player\'s event under auto, and tells the player nothing meanwhile', async () => {
    await sheet(wizardId, { ...easy(), concentration: { spell: 'Hold Person' } });
    for (const mode of ['suggest', 'auto']) {
      await automation({ effects: mode });
      const { eventId } = await save('alice');
      const proposed = [{ kind: 'condition', condition: 'paralyzed', status: 'proposed' }];
      expect(gmTarget(eventId!, 0).consequences).toEqual(proposed);
      await until(() => !!last('alice', eventId!), 'Alice hears the event');
      expect(last('alice', eventId!)!.targets.map((t) => 'consequences' in t)).toEqual([false, false]);
      expect(await rows()).toHaveLength(0);
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
      expect(await rows()).toHaveLength(2);
      expect(gmTarget(eventId!, 0).consequences?.[0]).toMatchObject({ status: 'applied', effectId: expect.any(String) });
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
    }
  });

  it('puts nothing on when the player\'s caster stopped concentrating before the GM applied it: the consequence stays proposed', async () => {
    await sheet(wizardId, { ...easy(), concentration: { spell: 'Hold Person' } });
    const { eventId } = await save('alice');
    await sheet(wizardId, easy());
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    expect(await rows()).toHaveLength(0);
    expect(gmTarget(eventId!).consequences?.[0].status).toBe('proposed');
    // A GM's own event has no such check: an NPC's sheet may never have been told.
    const own = await save('gm');
    expect(await rows()).toHaveLength(2);
    expect(gmTarget(own.eventId!).consequences?.[0].status).toBe('applied');
  });

  it('puts nothing on one immune, an effect of its own for a hit, and nothing of what is the caster\'s or the GM\'s to judge', async () => {
    await put(tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: { ...block, conditionImmunities: 'paralyzed' } } : t)));
    await save('gm');
    expect(await rows()).toHaveLength(1);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await save('gm', { ability: 'dex', spell: { name: 'Delayed Blast Fireball', slotLevel: 7 } });
    await hit({ spell: { name: 'Spiritual Weapon' } });
    await save('gm', { spell: { name: 'Dominate Person', slotLevel: 5 } });
    expect(await rows()).toHaveLength(0);
    const ray = await hit({ spell: { name: 'Ray of Frost' } });
    expect(names(await rows())).toEqual(['Ray of Frost']);
    expect(gmTarget(ray.eventId!).consequences).toEqual([{ kind: 'effect', name: 'Ray of Frost', status: 'applied', effectId: expect.any(String) }]);
  });

  it('puts Levitate, which gives no condition, on a creature that fails its save: a row of its name, as the effect', async () => {
    const { eventId } = await save('gm', { ability: 'con', spell: { name: 'Levitate', slotLevel: 2 } });
    expect(names(await rows())).toEqual(['Levitate', 'Levitate']);
    expect(gmTarget(eventId!).consequences).toEqual([{ kind: 'effect', name: 'Levitate', status: 'applied', effectId: expect.any(String) }]);
  });

  it('puts no effect on a target whose damage failed, and leaves both for the GM to apply', async () => {
    const hurt = jest.spyOn(damageHandlers, 'damageToken').mockRejectedValueOnce(new Error('hit points unavailable'));
    try {
      const { eventId } = await save('gm', { targetTokenIds: ['orc'], ability: 'con', spell: { name: 'Sunburst', slotLevel: 8 }, damage: { expression: '1d1+4' } });
      expect(hurt).toHaveBeenCalled();
      expect(await rows()).toHaveLength(0);
      expect(last('gm', eventId!)!.stage).toBe('resolved');
      expect(gmTarget(eventId!).consequences).toEqual([{ kind: 'condition', condition: 'blinded', status: 'proposed' }]);
      // Applied again, both land.
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
      expect(names(await rows())).toEqual(['Sunburst']);
      expect(gmTarget(eventId!)).toMatchObject({ damage: { amount: 5, applied: true }, consequences: [{ status: 'applied' }] });
    } finally {
      hurt.mockRestore();
    }
  });

  it('puts the effect on the targets that can take it when one is refused (a creature carries at most 30 effects)', async () => {
    await prisma.activeEffect.createMany({ data: Array.from({ length: 30 }, () => ({ campaignId, targetTokenId: 'orc2', effect: toJson({ name: 'Filler', source: { kind: 'manual', name: 'Filler' }, modifiers: [] }) })) });
    const { eventId } = await save('gm');
    expect((await rows()).filter((r) => r.targetTokenId === 'orc').map((r) => (r.effect as { name: string }).name)).toEqual(['Hold Person']);
    expect(await cond('orc')).toEqual(['Paralyzed']);
    expect(gmTarget(eventId!, 0).consequences?.[0]).toMatchObject({ status: 'applied', effectId: expect.any(String) });
    expect(gmTarget(eventId!, 1).consequences).toEqual([{ kind: 'condition', condition: 'paralyzed', status: 'proposed' }]);
  });

  it('puts only the newest cast of a spell on when the older events are applied after the recast: one concentration, never two', async () => {
    await automation({ effects: 'suggest' });
    await sheet(wizardId, { ...easy(), concentration: { spell: 'Hold Person' } });
    const older = await save('alice', { targetTokenIds: ['orc'] });
    const newer = await save('alice', { targetTokenIds: ['orc2'] });
    expect(await ask('gm', 'combat.apply', { eventId: older.eventId })).toMatchObject({ ok: true });
    expect(await ask('gm', 'combat.apply', { eventId: newer.eventId })).toMatchObject({ ok: true });
    expect((await rows()).map((r) => r.targetTokenId)).toEqual(['orc2']);
    expect(gmTarget(older.eventId!).consequences?.[0].status).toBe('proposed');
    expect(gmTarget(newer.eventId!).consequences?.[0].status).toBe('applied');
  });

  it('puts a spell\'s effect on a creature the GM\'s event makes secret as a row only a GM is sent', async () => {
    await save('gm', { secret: true });
    expect(await rows()).toHaveLength(2);
    expect((await rows()).every((r) => r.hidden)).toBe(true);
  });

  it('leaves who was hit, as the Shield turned it, without the effect: no row of the spell, only Shield', async () => {
    const ray = (total: number) => ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'pc', roll: { expression: `1d1+${total - 1}` }, spell: { name: 'Ray of Frost' } });
    const offers = () => heard.alice.filter(([e]) => e === 'reaction.offer').map(([, p]) => p as { id: string });
    const miss = await ray(AC);
    await until(() => offers().length === 1, 'the card');
    expect(await ask('alice', 'reaction.resolve', { id: offers()[0].id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', miss.eventId!)?.stage === 'applied', 'the applied event');
    expect(names(await rows())).toEqual(['Shield']);
    // Taken as a Skip, the hit stays and the effect goes on.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await sheet(wizardId, wizard());
    heard.alice = [];
    fight();
    const hurt = await ray(AC);
    await until(() => offers().length === 1, 'the second card');
    expect(await ask('alice', 'reaction.resolve', { id: offers()[0].id, choice: 'skip' })).toMatchObject({ ok: true });
    await until(() => last('gm', hurt.eventId!)?.stage === 'applied', 'the second applied event');
    expect(names(await rows())).toEqual(['Ray of Frost']);
  });

  it('puts no condition on a creature the same event kills, though it was proposed while the creature was well', async () => {
    await automation({ effects: 'suggest' });
    const orcHp = (current: number) => put(tokens().map((t) => (t.id === 'orc' ? { ...t, hp: { current, max: 99, temp: 0 } } : t)));
    await orcHp(99);
    const r = await save('gm', { targetTokenIds: ['orc'], ability: 'con', spell: { name: 'Sunburst', slotLevel: 8 }, damage: { expression: '1d1+19' } });
    expect(gmTarget(r.eventId!).consequences).toEqual([{ kind: 'condition', condition: 'blinded', status: 'proposed' }]);
    await orcHp(5);
    await ask('gm', 'combat.apply', { eventId: r.eventId });
    expect(gmTarget(r.eventId!).consequences).toEqual([{ kind: 'killed', status: 'applied' }]);
    expect(await rows()).toHaveLength(0);
  });

  it('puts the condition of a creature that is hurt and still stands on, and marks it applied only then', async () => {
    const r = await save('gm', { targetTokenIds: ['orc'], ability: 'con', spell: { name: 'Sunburst', slotLevel: 8 }, damage: { expression: '1d1+4' } });
    expect(gmTarget(r.eventId!).consequences).toEqual([{ kind: 'condition', condition: 'blinded', status: 'applied', effectId: expect.any(String) }]);
    expect(await cond('orc')).toEqual(['Blinded']);
  });
});

describe('what a player is told of an effect on a creature they are not sent', () => {
  /** A hidden creature, and one in plain light with a wall between it and every player's creature. */
  const hidden = () => ({ ...tokens()[2], id: randomUUID(), name: 'Lurker', visible: false, position: { x: 5, y: 1 } });
  const walled = () => ({ ...tokens()[2], id: randomUUID(), name: 'Behind the wall', position: { x: 7, y: 1 } });
  /** Aldra's Fear over a point of the map: the creatures named, and every creature whose centre is in a 5 foot sphere there (a cell: 275 is cell 5, 375 is cell 7). */
  const fear = (named: string[], anchorX: number) => save('alice', { targetTokenIds: named, spell: { name: 'Fear', slotLevel: 3 }, area: { shape: 'sphere', anchorX, anchorY: 425, sizeFt: 5 } });
  const everyone: Array<'alice' | 'bob'> = ['alice', 'bob'];
  const heardBy = (who: Who) => JSON.stringify(heard[who]);
  const reload = async () => {
    for (const who of everyone) { sockets[who].emit('effects.request_state'); sockets[who].emit('reactions.request_state'); }
    await quiet();
    await quiet();
  };

  beforeEach(async () => {
    await sheet(wizardId, { ...easy(), concentration: { spell: 'Fear' } });
    // request_state resends the campaign's earlier events: start without them.
    await prisma.combatEvent.deleteMany({ where: { campaignId } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
  });
  afterEach(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]) } });
  });

  it('puts Frightened on a hidden creature of a player\'s area and tells no player its name, its id or a consequence of it, while the visible one\'s reaches the caster', async () => {
    const lurker = hidden();
    await put([...tokens(), lurker]);
    const r = await fear(['orc', 'orc2'], 275);
    expect((last('gm', r.eventId!) as CombatEvent).targets.map((t) => t.creature.tokenId)).toContain(lurker.id);
    expect(await ask('gm', 'combat.apply', { eventId: r.eventId })).toMatchObject({ ok: true });
    await reload();
    expect(await cond(lurker.id)).toEqual(['Frightened']);
    expect(await cond('orc')).toEqual(['Frightened']);
    expect((await rows()).filter((x) => x.targetTokenId === lurker.id)).toHaveLength(1);
    for (const who of everyone) expect(heardBy(who)).not.toMatch(new RegExp(`${lurker.id}|lurker`, 'i'));
    expect(heardBy('alice')).toMatch(/frightened/i);
  });

  it('tells no player of the effect when only the hidden creature fails: the word is in nothing they were sent, a reload and the dice history included', async () => {
    const lurker = hidden();
    await put([...tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: { ...block, savingThrows: { wis: 90 } } } : t.id === 'orc2' ? { ...t, position: { x: 8, y: 8 } } : t)), lurker]);
    const r = await fear(['orc'], 275);
    expect(last('gm', r.eventId!)!.targets.map((t) => t.outcome)).toEqual(['success', 'fail']);
    await ask('gm', 'combat.apply', { eventId: r.eventId });
    await reload();
    expect(await cond(lurker.id)).toEqual(['Frightened']);
    const dice = await aliceRest.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`);
    expect(dice.status).toBe(200);
    for (const who of everyone) expect(heardBy(who)).not.toMatch(new RegExp(`${lurker.id}|lurker|frighten`, 'i'));
    expect(JSON.stringify(dice.body)).not.toMatch(new RegExp(`${lurker.id}|lurker|frighten`, 'i'));
  });

  it('tells no player of the effect on a creature merely out of their sight (a lit map, a wall between)', async () => {
    const behind = walled();
    await put([...tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: { ...block, savingThrows: { wis: 90 } } } : t.id === 'orc2' ? { ...t, position: { x: 8, y: 8 } } : t)), behind]);
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'wall', x1: 325, y1: 0, x2: 325, y2: 500, type: 'wall' }]) } });
    // The precondition: the creature behind the wall is sent to no player, the orc is.
    const seen = await seenBy(campaignId, [{ userId: ids.alice, role: 'PLAYER' }, { userId: ids.bob, role: 'PLAYER' }]);
    for (const who of everyone) {
      expect(seen.get(ids[who])!.tokenIds.has(behind.id)).toBe(false);
      expect(seen.get(ids[who])!.tokenIds.has('orc')).toBe(true);
    }
    const r = await fear(['orc'], 375);
    expect((last('gm', r.eventId!) as CombatEvent).targets.map((t) => t.creature.tokenId)).toContain(behind.id);
    await ask('gm', 'combat.apply', { eventId: r.eventId });
    await reload();
    expect(await cond(behind.id)).toEqual(['Frightened']);
    expect((await rows()).filter((x) => x.targetTokenId === behind.id)).toHaveLength(1);
    for (const who of everyone) expect(heardBy(who)).not.toMatch(new RegExp(`${behind.id}|behind the wall|frighten`, 'i'));
  });

  it('keeps the DC of the repeat save in the row for the GM alone: no player is sent it, in effects.state or elsewhere (Players see AC and DC off)', async () => {
    await put(tokens());
    const r = await save('gm');
    expect((await rows())[0].effect).toMatchObject({ hooks: [{ action: { save: { dc: 35 } } }] });
    for (const who of everyone) sockets[who].emit('effects.request_state');
    await quiet();
    await quiet();
    for (const who of everyone) {
      const states = heard[who].filter(([e]) => e === 'effects.state');
      expect(states.length).toBeGreaterThan(0);
      expect(JSON.stringify(states)).toMatch(/paralyzed/i);
      // The row's hooks, where the DC stands, are no player's.
      expect(JSON.stringify(states)).not.toMatch(/"hooks"|"dc"|"save"/);
    }
    // The caster's own cast says its DC to her; Bob is told it nowhere.
    expect(heardBy('bob')).not.toMatch(/"dc":\s*35|\bDC\s*35\b/i);
    expect(last('gm', r.eventId!)!.against).toMatchObject({ kind: 'dc', dc: 35 });
  });

  it('rolls a player character\'s repeat save at the end of its turn without telling another player the DC', async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: 'bob', turnId: 't1', combatants: [{ ...combatant('bob', 'player'), characterId: rogueId }, combatant('orc', 'npc'), { ...combatant('pc', 'player'), characterId: wizardId }] });
    const r = await save('gm', { actorTokenId: 'orc', targetTokenIds: ['bob'] });
    expect(await ask('bob', 'combat.save', { eventId: r.eventId, tokenId: 'bob', choice: 'fail' })).toMatchObject({ ok: true });
    expect(await rows()).toHaveLength(1);
    // Another player is told no DC when the row goes on, nor on a reload.
    for (const who of everyone) sockets[who].emit('effects.request_state');
    await quiet();
    expect(heardBy('alice')).not.toMatch(/"dc":\s*35|\bDC\s*35\b/i);
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'initiative.next', {})).toMatchObject({ ok: true });
    await quiet();
    await quiet();
    // The roll was made, and said who rolled it and for what; the number it had to beat was said to nobody who may not know it.
    const rolled = (who: Who) => heard[who].filter(([e]) => e === 'dice.rolled').map(([, p]) => p as { purpose?: string; label?: string });
    expect(rolled('alice').length).toBeGreaterThan(0);
    expect(rolled('gm').length).toBeGreaterThan(0);
    expect(heardBy('alice')).not.toMatch(/"dc":\s*35|\bDC\s*35\b|\bDC:?\s*35\b/i);
    expect(heardBy('alice')).not.toMatch(/\b35\b[^"]*"?\s*(?:saving|save)/i);
  });
});

describe('a spell cast again while it is held (the client saves the sheet after it sent the request)', () => {
  const putSheet = (data: object) => aliceRest.put(`/api/characters/${wizardId}`).send({ data });
  const savedAt = () => new Date().toISOString();

  it('ends the rows of the cast before and keeps those of the cast the sheet is saved for, then every one when the concentration ends', async () => {
    await sheet(wizardId, concentrating('Hold Person', '2026-12-18T10:00:00.000Z'));
    // The first cast's row, still held.
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'earlier', concentrationOf: wizardId, effect: toJson(srdSpellEffect('hold person')) } });
    await save('gm');
    expect(await rows()).toHaveLength(3);
    const recast = await putSheet(concentrating('Hold Person', savedAt()));
    expect(recast.status).toBe(200);
    expect((await rows()).map((r) => r.targetTokenId).sort()).toEqual(['orc', 'orc2']);
    expect(await cond('orc')).toEqual(['Paralyzed']);
    const dropped = await putSheet({ ...getBlankCharacterTemplate(GameSystem.FIFTH_EDITION), concentration: null });
    expect(dropped.status).toBe(200);
    expect(await rows()).toHaveLength(0);
    expect(await cond('orc')).toEqual([]);
  });

  it('keeps the rows of the new spell where the sheet switches to it from another, and ends them with its concentration', async () => {
    await sheet(wizardId, concentrating('Bless', '2026-12-18T10:00:00.000Z'));
    await save('gm');
    expect((await putSheet(concentrating('Hold Person', savedAt()))).status).toBe(200);
    expect(await rows()).toHaveLength(2);
    expect((await putSheet({ ...getBlankCharacterTemplate(GameSystem.FIFTH_EDITION), concentration: null })).status).toBe(200);
    expect(await rows()).toHaveLength(0);
    expect(await cond('orc2')).toEqual([]);
  });

  it('ends the rows of a cast whose event is older than the save (30 seconds): a recast by hand', async () => {
    await sheet(wizardId, concentrating('Hold Person', '2026-12-18T10:00:00.000Z'));
    await save('gm');
    await prisma.combatEvent.updateMany({ where: { campaignId }, data: { createdAt: new Date(Date.now() - 60_000) } });
    expect((await putSheet(concentrating('Hold Person', savedAt()))).status).toBe(200);
    expect(await rows()).toHaveLength(0);
  });
});

/** `automation.playerResults` 'apply': a player's result goes on without the DM's Apply, where the server decided all of it. */
describe('a player\'s results applied at once', () => {
  const DAMAGE = { damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] } };
  const strike = (over: Record<string, unknown> = {}, who: Who = 'alice') => ask(who, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+29' }, ...DAMAGE, ...over });
  /** A burst for 5 fire damage of a spell whose library row says what a passed save leaves. */
  const BURST = { name: `Fireball ${runId}`, slotLevel: 3 };
  const burst = (targetTokenIds: string[], over: Record<string, unknown> = {}) => save('alice', { targetTokenIds, ability: 'dex', spell: BURST, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] }, ...over });
  const hp = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.hp!.current;
  const orcIs = (over: object) => put(tokens().map((t) => (t.id === 'orc' ? { ...t, ...over } : t)));
  const stage = (who: Who, id?: string) => last(who, id!)?.stage;
  const putSheet = (data: object) => aliceRest.put(`/api/characters/${wizardId}`).send({ data });

  /** The same, and no word on what a passed save leaves. */
  const VAGUE = { name: `Vague burst ${runId}`, slotLevel: 3 };

  /** Not the SRD's, and its text names creature types. */
  const BOOK = { name: `Wither ${runId}`, slotLevel: 1 };

  beforeAll(async () => {
    await prisma.spellTemplate.createMany({ data: [
      { name: BURST.name, level: 3, saveAbility: 'dexterity', saveEffect: 'half' }, { name: VAGUE.name, level: 3, saveAbility: 'dexterity' },
      { name: 'Hold Person', level: 2, saveAbility: 'wisdom' }, { name: 'Cure Wounds', level: 1, healing: '1d8+mod' }, { name: 'Fire Bolt', level: 0, attackType: 'ranged' },
      { name: 'Heat Metal', level: 2, attackType: 'ranged' }, { name: 'Longstrider', level: 1 }, { name: 'Sleep', level: 1 },
      { name: 'Blight', level: 4, saveAbility: 'constitution', saveEffect: 'half' }, { name: BOOK.name, level: 1, saveAbility: 'dexterity', saveEffect: 'half', description: 'Each beast or plant in the area makes the save.' },
    ].map((row) => ({ ...row, campaignId })) });
  });
  afterAll(async () => { await prisma.spellTemplate.deleteMany({ where: { campaignId } }); });
  beforeEach(async () => {
    await sheet(wizardId, easy());
    await automation({ effects: 'auto', playerResults: 'apply' });
  });

  it('puts a hit on, closes a miss, and tells the player what an Apply tells', async () => {
    const { eventId } = await strike();
    expect(last('gm', eventId!)).toMatchObject({ stage: 'applied', byPlayer: true, targets: [{ outcome: 'hit', damage: { amount: 5, applied: true } }] });
    expect(await hp('orc')).toBe(10);
    await until(() => stage('alice', eventId) === 'applied', 'Alice hears it');
    const atOnce = last('alice', eventId!)!.targets[0].damage;
    const miss = await strike({ roll: { expression: '1d1+2' } });
    expect(last('gm', miss.eventId!)).toMatchObject({ stage: 'applied', targets: [{ outcome: 'miss' }] });
    expect(await hp('orc')).toBe(10);
    // The same hit with the DM's Apply.
    await automation({ effects: 'auto' });
    const waits = await strike();
    expect(stage('gm', waits.eventId)).toBe('resolved');
    expect(await hp('orc')).toBe(10);
    expect(await ask('gm', 'combat.apply', { eventId: waits.eventId })).toMatchObject({ ok: true });
    await until(() => stage('alice', waits.eventId) === 'applied', 'Alice hears the Apply');
    expect(last('alice', waits.eventId!)!.targets[0].damage).toEqual(atOnce);
  });

  it('is asked of the switch alone: under suggest too, and never where effects or damage are kept by hand', async () => {
    await automation({ effects: 'suggest', playerResults: 'apply' });
    expect(stage('gm', (await strike()).eventId)).toBe('applied');
    for (const byHand of [{ effects: 'manual', attackDamage: 'auto' }, { effects: 'auto', attackDamage: 'manual' }]) {
      await automation({ ...byHand, playerResults: 'apply' });
      const { eventId } = await strike();
      expect(stage('gm', eventId)).not.toBe('applied');
    }
    expect(await hp('orc')).toBe(10);
  });

  it('leaves what the server did not decide to the DM: no Armor Class, no word on what a passed save leaves', async () => {
    await orcIs({ statBlock: {} });
    const { eventId } = await strike();
    expect(last('gm', eventId!)).toMatchObject({ stage: 'resolved', targets: [{ outcome: null }] });
    await orcIs({ statBlock: { ...block, savingThrows: { dex: 90 } } });
    const guess = await burst(['orc', 'orc2'], { spell: VAGUE });
    expect(last('gm', guess.eventId!)).toMatchObject({ stage: 'resolved', open: ['orc'], targets: [{ outcome: 'success' }, { outcome: 'fail', damage: { applied: true } }] });
    expect([await hp('orc'), await hp('orc2')]).toEqual([15, 10]);
  });

  it('leaves all of it to the DM where the player said what the creature is, whatever the answer', async () => {
    const smite = async (over: object) => {
      const { eventId } = await strike({ stopAfterHit: true });
      expect(await ask('alice', 'combat.damage', { eventId, additions: [{ name: 'Divine Smite', expression: '1d1', type: 'radiant', ...over }] })).toEqual({ ok: true });
      await until(() => ['resolved', 'applied'].includes(stage('gm', eventId)!), 'the damage');
      return stage('gm', eventId);
    };
    for (const answer of [true, false]) expect(await smite({ versus: { types: ['undead', 'fiend'], answer } })).toBe('resolved');
    expect(await hp('orc')).toBe(15);
    expect(await smite({})).toBe('applied');
    expect(await hp('orc')).toBe(9);
    // Nor what a spell of the DM's judgement does (GM_JUDGES).
    expect(stage('gm', (await strike({ spell: { name: 'Heat Metal', slotLevel: 2 } })).eventId)).toBe('resolved');
    expect(await hp('orc')).toBe(9);
  });

  // Only the client keeps to what the spell asks for: the server must not take the request's word for it.
  it('refuses the bare effect of a spell that asks for a save or an attack, by name and by id', async () => {
    const hold = await prisma.spellTemplate.findFirstOrThrow({ where: { campaignId, name: 'Hold Person' } });
    for (const spell of [{ name: 'Hold Person', slotLevel: 2 }, { name: 'Longstrider', id: hold.id, slotLevel: 2 }]) {
      expect(await ask('alice', 'combat.request', { kind: 'effect', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], spell })).toMatchObject({ ok: false, error: expect.stringContaining('asks for a saving throw first') });
    }
    expect(await ask('alice', 'combat.request', { kind: 'effect', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], spell: { name: 'Fire Bolt' } })).toMatchObject({ ok: false, error: 'Fire Bolt asks for an attack first' });
    expect(await rows()).toHaveLength(0);
    // The DM's own still goes, and so does a player's where the spell asks for nothing.
    expect((await ask('gm', 'combat.request', { kind: 'effect', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], spell: { name: 'Hold Person', slotLevel: 2 } })).ok).toBe(true);
    const { eventId } = await ask('alice', 'combat.request', { kind: 'effect', mapId, actorTokenId: 'pc', targetTokenIds: ['pc'], spell: { name: 'Longstrider', slotLevel: 1 } });
    expect(stage('gm', eventId)).toBe('applied');
  });

  const FIRE = { damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] } };
  const CHOSEN = { actorTokenId: 'pc', targetTokenIds: ['orc'] };
  const SAVE = { ...CHOSEN, kind: 'save', ability: 'dex', ...FIRE };
  const ATTACK = { kind: 'attack', actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+29' }, ...FIRE };
  it.each<[string, Record<string, unknown>]>([
    ['attack: with a spell that asks for a save', { ...ATTACK, spell: { name: 'Hold Person', slotLevel: 2 } }],
    ['attack: with a spell that makes none', { ...ATTACK, spell: { name: 'Longstrider', slotLevel: 1 } }],
    ['attack: with a spell the library does not have', { ...ATTACK, spell: { name: 'Nobody knows this' } }],
    ['save: against another ability than the spell\'s', { ...SAVE, ability: 'int', spell: BURST }],
    ['save: with a spell that asks for an attack', { ...SAVE, spell: { name: 'Fire Bolt' } }],
    ['save: with a spell the library does not have', { ...SAVE, spell: { name: 'Nobody knows this', slotLevel: 1 } }],
    ['save: with a book\'s spell whose text names a creature type', { ...SAVE, spell: BOOK }],
    ['heal: with a spell that asks for a save', { ...CHOSEN, kind: 'heal', heal: { expression: '1d1+4' }, spell: VAGUE }],
    ['heal: with a spell that heals nothing', { ...CHOSEN, kind: 'heal', heal: { expression: '1d1+4' }, spell: { name: 'Longstrider', slotLevel: 1 } }],
    ['effect: of a spell the library does not have', { ...CHOSEN, kind: 'effect', spell: { name: 'Mage Armor', slotLevel: 1 } }],
    ['effect: of a harmful spell with a limit of its own', { ...CHOSEN, kind: 'effect', spell: { name: 'Sleep', slotLevel: 1 } }],
  ])('leaves to the DM what the library does not say is all there is to decide: %s', async (_what, request) => {
    await orcIs({ hp: { current: 10, max: 15, temp: 0 } });
    const { eventId, error } = await ask('alice', 'combat.request', { mapId, ...request });
    expect(error).toBeUndefined();
    await until(() => ['resolved', 'applied'].includes(stage('gm', eventId)!), 'the event');
    await quiet();
    expect(stage('gm', eventId)).toBe('resolved');
    expect(await hp('orc')).toBe(10);
    expect(await rows()).toHaveLength(0);
  });

  // Holding too much must fail as well.
  it.each<[string, Record<string, unknown>, number]>([
    ['a weapon\'s attack', { ...ATTACK, weapon: { name: 'Longsword' } }, 5],
    ['a spell\'s attack', { ...ATTACK, spell: { name: 'Fire Bolt' } }, 5],
    ['a spell\'s save with damage', { ...SAVE, spell: BURST }, 5],
    ['a save of a spell that spares undead, on a humanoid', { ...SAVE, ability: 'con', spell: { name: 'Blight', slotLevel: 4 } }, 5],
    ['healing', { ...CHOSEN, kind: 'heal', heal: { expression: '1d1+4' }, spell: { name: 'Cure Wounds', slotLevel: 1 } }, 15],
    ['an effect without a save', { ...CHOSEN, kind: 'effect', spell: { name: 'Longstrider', slotLevel: 1 } }, 10],
  ])('puts on by itself what the library says is all there is to decide: %s', async (_what, request, left) => {
    await orcIs({ hp: { current: 10, max: 15, temp: 0 } });
    const { eventId, error } = await ask('alice', 'combat.request', { mapId, ...request });
    expect(error).toBeUndefined();
    await until(() => ['resolved', 'applied'].includes(stage('gm', eventId)!), 'the event');
    expect(stage('gm', eventId)).toBe('applied');
    expect(await hp('orc')).toBe(left);
    expect(await rows()).toHaveLength(request.kind === 'effect' ? 1 : 0);
  });

  it.each<[string, string | undefined, string, string]>([
    ['Hold Person on a beast', 'Large beast', 'Hold Person', 'wis'], ['Hold Person on a creature of no known type', undefined, 'Hold Person', 'wis'],
    ['Blight on an undead', 'Medium undead', 'Blight', 'con'],
  ])('leaves to the DM a spell on a creature its words do not name: %s', async (_what, creatureType, name, ability) => {
    await sheet(wizardId, { ...easy(), concentration: { spell: name, startedAt: new Date().toISOString() } });
    await orcIs({ statBlock: { ...block, creatureType } });
    const { eventId } = await save('alice', { targetTokenIds: ['orc'], ability, spell: { name, slotLevel: 4 }, ...(name === 'Blight' && FIRE) });
    await quiet();
    expect(last('gm', eventId!)).toMatchObject({ stage: 'resolved', open: ['orc'] });
    expect([await cond('orc'), await rows(), await hp('orc')]).toEqual([[], [], 15]);
    // The very cast goes on where the creature is one.
    await orcIs({ statBlock: { ...block, creatureType: 'Medium humanoid' } });
    if (name === 'Hold Person') expect(stage('gm', (await save('alice', { targetTokenIds: ['orc'] })).eventId)).toBe('applied');
  });

  it('leaves to the DM what goes by the id of another spell', async () => {
    const { id } = await prisma.spellTemplate.findFirstOrThrow({ where: { campaignId, name: 'Longstrider' } });
    const { eventId } = await ask('alice', 'combat.request', { mapId, ...CHOSEN, kind: 'effect', spell: { name: 'Mage Armor', id, slotLevel: 1 } });
    expect(stage('gm', eventId)).toBe('resolved');
    expect(await rows()).toHaveLength(0);
  });

  it('refuses a save by a feature the sheet does not have', async () => {
    const { ok, error } = await ask('alice', 'combat.request', { mapId, ...CHOSEN, kind: 'save', requestId: randomUUID(), feature: { index: 0, name: 'Nobody has this' } });
    expect({ ok, error }).toEqual({ ok: false, error: 'The features changed meanwhile: Nobody has this is no longer there' });
  });

  it('leaves a creature the player is not sent to the DM, and says nothing of it: the rest reads applied', async () => {
    const lurker = { ...tokens()[2], id: randomUUID(), name: 'Lurker', visible: false, position: { x: 5, y: 1 } };
    await put([...tokens(), lurker]);
    const { eventId, error } = await burst(['orc'], { area: { shape: 'sphere', anchorX: 275, anchorY: 425, sizeFt: 5 } });
    expect(error).toBeUndefined();
    expect(last('gm', eventId!)).toMatchObject({ stage: 'resolved', open: [lurker.id] });
    expect([await hp('orc'), await hp(lurker.id)]).toEqual([10, 15]);
    await until(() => stage('alice', eventId) === 'applied', 'Alice reads it applied');
    expect(JSON.stringify(heard.alice)).not.toMatch(new RegExp(`${lurker.id}|lurker|"open"`, 'i'));
    const told = heard.alice.length;
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    expect([await hp('orc'), await hp(lurker.id)]).toEqual([10, 10]);
    await quiet();
    expect(heard.alice.slice(told).filter(([e]) => e === 'combat.event')).toEqual([]);
  });

  it('leaves an obscured target to the DM, whether hit or missed: the player reads that it waits either way', async () => {
    await orcIs({ obscured: true });
    const told: unknown[] = [];
    for (const expression of ['1d1+29', '1d1+2']) {
      const { eventId } = await strike({ roll: { expression } });
      expect(stage('gm', eventId)).toBe('resolved');
      await until(() => !!last('alice', eventId!), 'Alice hears it');
      told.push(stage('alice', eventId));
    }
    expect(told[0]).toBe(told[1]);
    expect(await hp('orc')).toBe(15);
  });

  it('puts a spell held by concentration on once the sheet concentrates on it, and leaves it to the DM until then', async () => {
    const { eventId } = await save('alice');
    expect(stage('gm', eventId)).toBe('resolved');
    expect(await rows()).toHaveLength(0);
    // Another change of the sheet starts nothing.
    expect((await putSheet({ ...getBlankCharacterTemplate(GameSystem.FIFTH_EDITION), concentration: null })).status).toBe(200);
    await quiet();
    expect(await rows()).toHaveLength(0);
    expect((await putSheet(concentrating('Hold Person', new Date().toISOString()))).status).toBe(200);
    await until(() => stage('gm', eventId) === 'applied', 'the applied event');
    expect((await rows()).map((r) => r.targetTokenId).sort()).toEqual(['orc', 'orc2']);
    expect(await cond('orc')).toEqual(['Paralyzed']);
  });

  it('heals at once, also asked by who stands in for the player', async () => {
    await orcIs({ hp: { current: 5, max: 15, temp: 0 } });
    await prisma.characterStandIn.create({ data: { characterId: wizardId, campaignId, ownerId: ids.alice, userId: ids.bob } });
    await syncStandIns(campaignId);
    try {
      const { eventId, error } = await ask('bob', 'combat.request', { kind: 'heal', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], heal: { expression: '1d1+4' }, spell: { name: 'Cure Wounds', slotLevel: 1 } });
      expect(error).toBeUndefined();
      expect(stage('gm', eventId)).toBe('applied');
      expect(await hp('orc')).toBe(10);
      expect(stage('gm', (await strike({}, 'bob')).eventId)).toBe('applied');
      expect(await hp('orc')).toBe(5);
    } finally {
      await prisma.characterStandIn.deleteMany({ where: { campaignId } });
      await syncStandIns(campaignId);
    }
  });

  it('counts a save another player typed from real dice like a rolled one', async () => {
    await automation({ effects: 'auto', playerResults: 'apply', dice: 'table' });
    const { eventId, error } = await burst(['bob', 'orc']);
    expect(error).toBeUndefined();
    await until(() => !!last('bob', eventId!), 'Bob is asked');
    expect(await hp('orc')).toBe(15);
    expect(await ask('bob', 'combat.save', { eventId, tokenId: 'bob', choice: 'typed', total: 3 })).toEqual({ ok: true });
    await until(() => stage('gm', eventId) === 'applied', 'the applied event');
    expect(await hp('orc')).toBe(10);
    expect(((await prisma.character.findUniqueOrThrow({ where: { id: rogueId } })).data as { hp: { current: number } }).hp.current).toBe(295);
  });
});

/** Damage a creature deals back by itself (model.ts `reflect`), once the blow has landed: Brannoc, with 300 hit points, is hit by the orc beside it, with 15. */
describe('damage dealt back', () => {
  const SCORN = { kind: 'reflect', on: 'hit', able: true, amount: { ability: 'cha' }, min: 1, type: 'psychic' };
  const SPIKES = { kind: 'reflect', on: 'hit', melee: true, feet: 5, able: true, amount: 3, type: 'piercing' };
  const MIRROR = { kind: 'reflect', on: 'damage', types: ['psychic'], amount: 'same', type: 'psychic' };
  const HALF = { kind: 'reflect', on: 'hit', amount: 'half', type: 'radiant' };
  const keeps = (modifiers: object[], over: object = {}) => sheet(rogueId, { ...rogue(), classes: [{ name: 'Fighter', level: 5 }], featuresAndTraits: [{ name: 'Bitter Ward', effects: [{ name: 'Bitter Ward', source: { kind: 'feature', name: 'Bitter Ward' }, modifiers }] }], ...over });
  const parts = (...of: Array<[number, string]>) => ({ expression: of.map(([n]) => `1d1+${n - 1}`).join('+'), parts: of.map(([n, type]) => ({ expression: `1d1+${n - 1}`, type })) });
  const blow = (over: Record<string, unknown> = {}, who: Who = 'gm') => ask(who, 'combat.request', {
    kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'bob', roll: { expression: '1d1+29' }, damage: parts([9, 'slashing']), weapon: { name: 'Greataxe' }, weaponAttack: { range: 5 }, ...over,
  });
  const orcHp = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'orc')!.hp!.current;
  const bobHp = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: rogueId } })).data as { hp: { current: number } }).hp.current;
  const said = (who: Who) => heard[who].filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text);
  const orcIs = (over: object) => put(tokens().map((t) => (t.id === 'orc' ? { ...t, ...over } : t)));

  it('hits the attacker once for each hit, at least its least, and tells the holder without a name', async () => {
    await keeps([SCORN]);
    const { eventId } = await blow();
    expect(last('gm', eventId!)).toMatchObject({ stage: 'applied', targets: [{ damage: { amount: 9, applied: true } }] });
    expect([await orcHp(), await bobHp()]).toEqual([14, 291]);
    await blow({ roll: { expression: '1d1+1' } });
    expect(await orcHp()).toBe(14);
    await until(() => said('bob').length > 0, 'the line');
    expect(said('bob')).toEqual(['Bitter Ward: the attacker takes 1 psychic damage']);
    expect(said('alice')).toEqual([]);
  });

  it('lands with the DM\'s Apply, once, and is said alone where effects wait for the DM', async () => {
    await automation({ effects: 'suggest' });
    await keeps([SPIKES]);
    const { eventId } = await blow();
    expect(said('gm')).toEqual([]);
    await automation({ effects: 'auto' });
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    expect(await orcHp()).toBe(12);
    expect((await ask('gm', 'combat.apply', { eventId })).ok).toBe(false);
    expect(await orcHp()).toBe(12);
    for (const effects of ['suggest', 'manual']) {
      await automation({ effects });
      heard.bob = [];
      expect(await ask('gm', 'combat.apply', { eventId: (await blow()).eventId })).toMatchObject({ ok: true });
      expect(await orcHp()).toBe(12);
      await until(() => said('bob').length > 0, 'the line');
      expect(said('bob')).toEqual(['Bitter Ward: the attacker takes 3 piercing damage (apply it by hand)']);
    }
  });

  it.each(['wait', 'apply'])('answers a player\'s hit with "Player results" on %s, and never the damage back', async (playerResults) => {
    await automation({ effects: 'auto', playerResults });
    await keeps([MIRROR, SCORN]);
    // Aldra mirrors psychic damage too: what comes back to her sets off nothing.
    await sheet(wizardId, { ...wizard(), featuresAndTraits: [{ name: 'Bitter Ward', effects: [{ name: 'Bitter Ward', source: { kind: 'feature', name: 'Bitter Ward' }, modifiers: [MIRROR] }] }] });
    const { eventId } = await blow({ actorTokenId: 'pc', damage: parts([6, 'psychic'], [3, 'slashing']) }, 'alice');
    if (playerResults === 'wait') {
      expect(await bobHp()).toBe(300);
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    }
    expect(last('gm', eventId!)?.stage).toBe('applied');
    expect(await bobHp()).toBe(291);
    // 6 mirrored and 1 for the hit.
    expect(((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { hp: { current: number } }).hp.current).toBe(293);
  });

  it('counts the damage as it was taken: its type, its half, a resistance on either side', async () => {
    await keeps([MIRROR, { kind: 'resist', damage: ['psychic'], level: 'resistance' }]);
    await blow({ damage: parts([8, 'psychic'], [5, 'slashing']) });
    expect([await orcHp(), await bobHp()]).toEqual([11, 291]);
    await blow();
    expect(await orcHp()).toBe(11);
    await keeps([HALF]);
    await blow();
    expect(await orcHp()).toBe(7);
    await orcIs({ statBlock: { ...block, damageResistances: 'radiant' } });
    await blow();
    expect(await orcHp()).toBe(13);
  });

  it.each([['rolled by the app', {}, { choice: 'roll' }], ['typed from real dice', { dice: 'table' }, { choice: 'typed', total: 3 }]])('answers the damage of a failed save, %s, with what mirrors damage, and nothing that asks for a hit', async (_, more, answer) => {
    await automation({ effects: 'auto', ...more });
    await keeps([MIRROR, SCORN]);
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['bob'], ability: 'wis', dc: 35, damage: parts([4, 'psychic']) });
    expect(await ask('bob', 'combat.save', { eventId, tokenId: 'bob', ...answer })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect([await orcHp(), await bobHp()]).toEqual([11, 296]);
  });

  it('waits for the answer to the hit: half of what a halved blow leaves', async () => {
    await keeps([HALF], { classes: [{ name: 'Rogue', level: 5 }] });
    const { eventId } = await blow();
    expect([last('gm', eventId!)?.stage, await orcHp()]).toEqual(['awaitingReaction', 15]);
    await until(() => heard.bob.some(([e]) => e === 'reaction.offer'), 'the card');
    expect(await ask('bob', 'reaction.resolve', { id: (heard.bob.find(([e]) => e === 'reaction.offer')![1] as { id: string }).id, choice: 'use' })).toMatchObject({ ok: true });
    expect([await orcHp(), await bobHp()]).toEqual([13, 296]);
  });

  it('asks for a melee attack, for the distance, and for a holder that can act; one the blow fells was struck first', async () => {
    await keeps([SPIKES]);
    await blow({ weaponAttack: { range: 80 }, weapon: { name: 'Longbow' } });
    expect(await orcHp()).toBe(15);
    await orcIs({ position: { x: 5, y: 1 } });
    await blow({ weaponAttack: { range: 10 }, weapon: { name: 'Glaive' } });
    expect(await orcHp()).toBe(15);
    await put(tokens());
    await keeps([SPIKES], { conditions: ['Stunned'] });
    await blow();
    expect(await orcHp()).toBe(15);
    await keeps([SPIKES], { hp: { maximum: 300, current: 5, temporary: 0 } });
    await blow();
    expect([await orcHp(), await bobHp()]).toEqual([12, 0]);
  });

  it('comes from an effect on a creature without a sheet, told to the DM alone', async () => {
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: { name: 'Thorn Coat', source: { kind: 'item', name: 'Thorn Coat' }, modifiers: [SPIKES] } })).toMatchObject({ ok: true });
    const { eventId } = await hit({ actorTokenId: 'bob', damage: parts([4, 'slashing']), weapon: { name: 'Dagger' }, weaponAttack: { range: 5 } });
    expect(last('gm', eventId!)?.stage).toBe('applied');
    expect([await orcHp(), await bobHp()]).toEqual([11, 297]);
    await until(() => said('gm').length > 0, 'the line');
    expect(said('gm')).toEqual(['Thorn Coat: Brannoc takes 3 piercing damage back from Orc.']);
    expect(said('bob')).toEqual([]);
  });

  it('of an effect the DM keeps hidden lands, and only the DM is told', async () => {
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: rogueId }], effect: { name: 'Thorn Coat', source: { kind: 'item', name: 'Thorn Coat' }, modifiers: [SPIKES] }, hidden: true })).toMatchObject({ ok: true });
    await keeps([]);
    await blow();
    expect(await orcHp()).toBe(12);
    await until(() => said('gm').length > 0, 'the line');
    await quiet();
    expect(said('gm')).toEqual(['Thorn Coat: Orc takes 3 piercing damage back from Brannoc.']);
    expect(JSON.stringify(heard.bob)).not.toContain('Thorn Coat');
  });

  it('of a secret attack is the DM\'s to know and to apply', async () => {
    await keeps([SCORN]);
    await blow({ secret: true });
    expect([await orcHp(), await bobHp()]).toEqual([15, 291]);
    await until(() => said('gm').length > 0, 'the line');
    await quiet();
    expect(said('bob')).toEqual([]);
  });
});

/** A cast with neither an attack nor a save: `heal`, `effect` and `cast`, each asked by Aldra's token. */
describe('healing, an effect and a cast only told', () => {
  const plain = (who: Who, kind: 'heal' | 'effect' | 'cast', over: Record<string, unknown> = {}) => ask(who, 'combat.request', { kind, mapId, actorTokenId: 'pc', ...over });
  /** Eight hit points, no die to chance: the roll is still the server's. */
  const EIGHT = { heal: { expression: '1d1+7' }, spell: { name: 'Mass Healing Word', slotLevel: 3 } };
  const BLESS = { targetTokenIds: ['pc', 'bob', 'orc'], spell: { name: 'Bless', slotLevel: 1 } };
  const hpOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { maximum: number; current: number; temporary: number; form?: { current: number } } }).hp;
  const tokenHp = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.hp;
  const hurt = (id: string, sheetOf: object, hp: object, more: object = {}) => sheet(id, { ...sheetOf, hp: { maximum: 300, current: 300, temporary: 0, ...hp }, ...more });
  const orcs = (hp: number, over: Record<string, unknown> = {}) => put(tokens().map((t) => (t.id === 'orc' || t.id === 'orc2' ? { ...t, hp: { current: hp, max: 15, temp: 2 }, ...over } : t)));
  const events = () => prisma.combatEvent.count({ where: { campaignId } });

  it('heals several with one roll, each by its own path: over the maximum, at 0 with the death saves, a token without a sheet', async () => {
    await hurt(wizardId, wizard(), { current: 295 });
    await hurt(rogueId, rogue(), { current: 0 }, { deathSaves: { successes: 1, failures: 2 } });
    await orcs(3);
    const { eventId } = await plain('gm', 'heal', { ...EIGHT, targetTokenIds: ['pc', 'bob', 'orc'] });
    const event = last('gm', eventId!)!;
    expect(event).toMatchObject({ kind: 'heal', against: null, stage: 'applied', heal: { rollId: expect.any(String), total: 8 }, spell: { name: 'Mass Healing Word' } });
    // What each gained, not what was rolled.
    expect(event.targets.map((t) => t.heal)).toEqual([{ amount: 5, applied: true }, { amount: 8, applied: true }, { amount: 8, applied: true }]);
    expect(await hpOf(wizardId)).toMatchObject({ current: 300 });
    expect(await hpOf(rogueId)).toMatchObject({ current: 8 });
    expect((await prisma.character.findUniqueOrThrow({ where: { id: rogueId } })).data).toMatchObject({ deathSaves: { successes: 0, failures: 0 } });
    expect(await tokenHp('orc')).toEqual({ current: 11, max: 15, temp: 2 });
    const dice = await prisma.diceRoll.findMany({ where: { combatEventId: eventId } });
    expect(dice.map((d) => [d.kind, d.result, d.label])).toEqual([['heal', 8, 'Mass Healing Word']]);
    // Asked twice, given once.
    await ask('gm', 'combat.apply', { eventId });
    expect(await hpOf(rogueId)).toMatchObject({ current: 8 });
  });

  it('heals a character once where two of its tokens are named, and marks a token that keeps no hit points as not healed', async () => {
    await hurt(rogueId, rogue(), { current: 100 });
    await put([...tokens().map((t) => (t.id === 'orc' ? { ...t, hp: null } : t)), { ...tokens()[1], id: 'bob2', position: { x: 5, y: 1 } }]);
    const { eventId } = await plain('gm', 'heal', { ...EIGHT, targetTokenIds: ['bob', 'bob2', 'orc'] });
    expect(await hpOf(rogueId)).toMatchObject({ current: 108 });
    expect(last('gm', eventId!)).toMatchObject({ stage: 'applied' });
    expect(last('gm', eventId!)!.targets.map((t) => t.heal)).toEqual([{ amount: 8, applied: true }, { amount: 0, applied: true }, { amount: 8, applied: false }]);
  });

  it('waits for the GM where a player asks, heals once, and tells the amount only to who reads the hit points', async () => {
    await orcs(10);
    const { eventId } = await plain('alice', 'heal', { ...EIGHT, targetTokenIds: ['pc', 'orc'] });
    expect(last('gm', eventId!)).toMatchObject({ stage: 'resolved', byPlayer: true, targets: [{ heal: { amount: 8, applied: false } }, { heal: { amount: 8, applied: false } }] });
    expect(await tokenHp('orc')).toMatchObject({ current: 10 });
    await until(() => !!last('bob', eventId!), 'Bob hears the event');
    expect(last('bob', eventId!)).toMatchObject({ kind: 'heal', heal: { total: 8 } });
    expect(last('bob', eventId!)!.targets.map((t) => t.heal)).toEqual([{ applied: false }, { applied: false }]);
    expect(await ask('alice', 'combat.apply', { eventId })).toMatchObject({ ok: false });
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    expect(await tokenHp('orc')).toMatchObject({ current: 15 });
    await until(() => last('bob', eventId!)?.stage === 'applied', 'the applied event');
    // Aldra is a player's (0: she was well), the orc's hit points are nobody's to read.
    expect(last('bob', eventId!)!.targets.map((t) => t.heal)).toEqual([{ amount: 0, applied: true }, { applied: true }]);
  });

  it('heals the form a creature is in, and gives an undead or a construct nothing: the GM is told, a player is not', async () => {
    const form = { creatureId: randomUUID(), name: 'Wolf', current: 2, maximum: 7, source: { kind: 'spell', name: 'Polymorph' }, mind: 'form', looks: [] };
    await hurt(rogueId, rogue(), { current: 40, form });
    await put(tokens().map((t) => (t.id === 'orc' ? { ...t, hp: { current: 3, max: 15, temp: 0 }, statBlock: { ...block, creatureType: 'Medium undead' } } : t)));
    const { eventId } = await plain('gm', 'heal', { heal: { expression: '1d1+7' }, targetTokenIds: ['bob', 'orc'] });
    expect(last('gm', eventId!)!.targets.map((t) => t.heal)).toEqual([{ amount: 5, applied: true }, { amount: 8, applied: false, withheld: 'undead' }]);
    expect(await hpOf(rogueId)).toMatchObject({ current: 40, form: { current: 7 } });
    expect(await tokenHp('orc')).toMatchObject({ current: 3 });
    await until(() => last('alice', eventId!)?.stage === 'applied', 'the applied event');
    expect(last('alice', eventId!)!.targets[1].heal).toEqual({ applied: true });
    expect(JSON.stringify(heard.alice)).not.toMatch(/withheld|undead/);
  });

  it('puts Bless on every target named, once, on the caster\'s concentration, which ends the spell held before', async () => {
    await sheet(wizardId, concentrating('Hold Person', '2026-12-18T10:00:00.000Z'));
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc2', concentrationOf: wizardId, effect: toJson(srdSpellEffect('hold person')) } });
    const { eventId } = await plain('gm', 'effect', BLESS);
    // The client saves the sheet after it sent the request.
    expect((await aliceRest.put(`/api/characters/${wizardId}`).send({ data: concentrating('Bless', new Date().toISOString()) })).status).toBe(200);
    await ask('gm', 'combat.apply', { eventId });
    expect(last('gm', eventId!)).toMatchObject({ kind: 'effect', against: null, stage: 'applied' });
    expect(last('gm', eventId!)!.targets.map((t) => t.consequences)).toEqual(Array(3).fill([{ kind: 'effect', name: 'Bless', status: 'applied', effectId: expect.any(String) }]));
    const held = await rows();
    expect(names(held)).toEqual(['Bless', 'Bless', 'Bless']);
    expect(held.every((r) => r.concentrationOf === wizardId && r.sourceCharacterId === wizardId && !r.pending)).toBe(true);
  });

  it('leaves an effect to the GM for a player\'s cast and under the manual setting, and proposes none the table has not', async () => {
    await sheet(wizardId, { ...wizard(), concentration: { spell: 'Bless' } });
    const { eventId } = await plain('alice', 'effect', BLESS);
    expect(await rows()).toHaveLength(0);
    expect(last('gm', eventId!)!.targets[1].consequences).toEqual([{ kind: 'effect', name: 'Bless', status: 'proposed' }]);
    await until(() => !!last('alice', eventId!), 'Alice hears the event');
    expect(last('alice', eventId!)!.targets.map((t) => 'consequences' in t)).toEqual([false, false, false]);
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    expect(await rows()).toHaveLength(3);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const none = await plain('gm', 'effect', { targetTokenIds: ['bob'], spell: { name: 'Enhance Ability', slotLevel: 2 } });
    expect(last('gm', none.eventId!)!.targets[0].consequences).toBeUndefined();
    await automation({ effects: 'manual' });
    const manual = await plain('gm', 'effect', BLESS);
    expect(last('gm', manual.eventId!)!.targets.every((t) => t.consequences === undefined)).toBe(true);
    expect(await rows()).toHaveLength(0);
  });

  it('heals and leaves the effect of the same spell: Aid raises the maximum first, then fills it', async () => {
    const { eventId } = await plain('gm', 'heal', { heal: { expression: '5' }, targetTokenIds: ['bob'], spell: { name: 'Aid', slotLevel: 2 } });
    expect(last('gm', eventId!)!.targets[0]).toMatchObject({ heal: { amount: 5, applied: true }, consequences: [{ kind: 'effect', name: 'Aid', status: 'applied' }] });
    expect(await hpOf(rogueId)).toMatchObject({ maximum: 300, current: 305 });
    expect(names(await rows())).toEqual(['Aid']);
  });

  it('tells of a cast without a target, a player\'s too, applied at once; nobody hears of one whose caster they are not sent', async () => {
    const STEP = { targetTokenIds: [], spell: { name: 'Misty Step', slotLevel: 2 } };
    const { eventId } = await plain('alice', 'cast', STEP);
    await until(() => WHO.every((who) => !!last(who, eventId!)), 'everyone hears the cast');
    for (const who of WHO) expect(last(who, eventId!)).toMatchObject({ kind: 'cast', stage: 'applied', against: null, targets: [], spell: { name: 'Misty Step' } });
    expect(await prisma.diceRoll.count({ where: { combatEventId: eventId } })).toBe(0);
    await put(tokens().map((t) => (t.id === 'pc' ? { ...t, visible: false } : t)));
    const unseen = await plain('gm', 'cast', STEP);
    await quiet();
    expect(last('gm', unseen.eventId!)).toBeDefined();
    // Her own player is told, nobody else, live and on a reload.
    sockets.bob.emit('reactions.request_state');
    await quiet();
    expect(last('alice', unseen.eventId!)).toBeDefined();
    expect(last('bob', unseen.eventId!)).toBeUndefined();
    // By a creature no player is sent: to the GM alone.
    await put(tokens().map((t) => (t.id === 'orc' ? { ...t, visible: false } : t)));
    const orc = await plain('gm', 'cast', { ...STEP, actorTokenId: 'orc' });
    await quiet();
    expect(last('gm', orc.eventId!)).toBeDefined();
    for (const who of ['alice', 'bob'] as const) expect(last(who, orc.eventId!)).toBeUndefined();
  });

  it('refuses a caster that is not the player\'s, a target that is not there, no target and dice that are none; nothing is stored', async () => {
    const before = await events();
    for (const [kind, over] of [['heal', EIGHT], ['effect', { spell: BLESS.spell }], ['cast', { spell: { name: 'Light' } }]] as const) {
      expect(await plain('bob', kind, { ...over, targetTokenIds: ['bob'] })).toMatchObject({ ok: false });
      expect(await plain('gm', kind, { ...over, targetTokenIds: [randomUUID()] })).toMatchObject({ ok: false });
      if (kind !== 'cast') expect(await plain('gm', kind, { ...over, targetTokenIds: [] })).toMatchObject({ ok: false });
    }
    // A hidden creature and one that does not exist get the same answer.
    await put(tokens().map((t) => (t.id === 'orc' ? { ...t, visible: false } : t)));
    const hidden = await plain('alice', 'effect', { ...BLESS, targetTokenIds: ['orc'] });
    expect(hidden).toEqual(await plain('alice', 'effect', { ...BLESS, targetTokenIds: [randomUUID()] }));
    expect(hidden.ok).toBe(false);
    expect(await plain('gm', 'heal', { ...EIGHT, heal: { expression: 'eight' }, targetTokenIds: ['bob'] })).toMatchObject({ ok: false });
    expect(await events()).toBe(before);
  });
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
void [AC];

describe('an event applied where a write or a send fails, and applied again', () => {
  let allowWrites = async () => {};
  const refuseWrites = async (when: string) => { allowWrites = await refuseEventWrites(campaignId, when); };
  const sheetHp = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { current: number } }).hp.current;
  const orcHp = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'orc')!.hp!.current;
  const apply = (eventId?: string) => ask('gm', 'combat.apply', { eventId });
  const REST = { ok: false, error: 'Not all of it could be applied. Apply it again for the rest.' };
  const DONE = { ok: false, error: 'That event is applied already' };
  /** Five damage and Blinded on the orc (a token) and Brannoc (a sheet), both failing the save. */
  const sunburst = async () => {
    const { eventId } = await save('gm', { targetTokenIds: ['orc', 'bob'], ability: 'con', spell: { name: 'Sunburst', slotLevel: 8 }, damage: { expression: '1d1+4' } });
    if (last('gm', eventId!)!.targets[1].pending) await ask('bob', 'combat.save', { eventId, tokenId: 'bob', choice: 'fail' });
    await until(() => ['resolved', 'applied'].includes(last('gm', eventId!)?.stage ?? ''), 'the resolved event');
    return eventId!;
  };
  const landedOnce = async (eventId: string) => {
    expect([await orcHp(), await sheetHp(rogueId)]).toEqual([10, 295]);
    expect(names(await rows())).toEqual(['Sunburst', 'Sunburst']);
    expect(last('gm', eventId)).toMatchObject({ stage: 'applied', targets: Array(2).fill({ damage: { amount: 5, applied: true }, consequences: [{ status: 'applied', effectId: expect.any(String) }] }) });
    expect(await apply(eventId)).toEqual(DONE);
    expect([await orcHp(), await sheetHp(rogueId)]).toEqual([10, 295]);
  };
  beforeEach(() => automation({ effects: 'suggest' }));
  afterEach(async () => { await allowWrites(); jest.restoreAllMocks(); });

  it('lands the damage and the effect once where the event could not be closed', async () => {
    const eventId = await sunburst();
    await refuseWrites(CLOSING);
    expect(await apply(eventId)).toEqual(REST);
    expect(await apply(eventId)).toEqual(REST);
    expect([await orcHp(), await sheetHp(rogueId)]).toEqual([10, 295]);
    await allowWrites();
    expect(await apply(eventId)).toEqual({ ok: true });
    await landedOnce(eventId);
  });

  it('takes the change back from the one target whose part could not be written, and lands only the rest the second time', async () => {
    const eventId = await sunburst();
    await refuseWrites(`NEW.data->'targets'->1->'damage'->>'applied' = 'true'`);
    expect(await apply(eventId)).toEqual(REST);
    expect([await orcHp(), await sheetHp(rogueId)]).toEqual([10, 300]);
    expect((await rows()).map((r) => r.targetTokenId)).toEqual(['orc']);
    // The players hear of no amount yet: the event still waits.
    expect(last('alice', eventId)?.targets.map((t) => t.damage?.amount) ?? []).not.toContain(5);
    await allowWrites();
    expect(await apply(eventId)).toEqual({ ok: true });
    await landedOnce(eventId);
  });

  it('puts no row on where the event could not say so, and leaves the damage dealt', async () => {
    const eventId = await sunburst();
    await refuseWrites(`NEW.data->'targets'->0->'consequences'->0->>'status' = 'applied'`);
    expect(await apply(eventId)).toEqual(REST);
    expect([await orcHp(), await sheetHp(rogueId)]).toEqual([10, 295]);
    expect(await rows()).toHaveLength(0);
    await allowWrites();
    expect(await apply(eventId)).toEqual({ ok: true });
    await landedOnce(eventId);
  });

  it('answers the GM\'s own event under auto, and leaves what failed for combat.apply', async () => {
    await automation({ effects: 'auto' });
    await refuseWrites(CLOSING);
    const eventId = await sunburst();
    expect(last('gm', eventId)).toMatchObject({ stage: 'resolved' });
    await allowWrites();
    expect(await apply(eventId)).toEqual({ ok: true });
    await landedOnce(eventId);
  });

  it('heals once, and only once the maximum the same spell raises is up', async () => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'heal', mapId, actorTokenId: 'pc', heal: { expression: '5' }, targetTokenIds: ['bob'], spell: { name: 'Aid', slotLevel: 2 } });
    await refuseWrites(`NEW.data->'targets'->0->'consequences'->0->>'status' = 'applied'`);
    expect(await apply(eventId)).toEqual(REST);
    expect(await sheetHp(rogueId)).toBe(300);
    await allowWrites();
    await refuseWrites(CLOSING);
    expect(await apply(eventId)).toEqual(REST);
    await sheet(rogueId, { ...rogue(), hp: { maximum: 300, current: 290, temporary: 0 } });
    await allowWrites();
    expect(await apply(eventId)).toEqual({ ok: true });
    expect(await sheetHp(rogueId)).toBe(290);
    expect(names(await rows())).toEqual(['Aid']);
  });

  it('closes a healing a hidden effect made larger at the second Apply, and heals nothing more', async () => {
    const boon = { ...srdSpellEffect('Aid')!, name: 'Boon', source: { kind: 'manual', name: 'Boon' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 20 }] };
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: rogueId }], effect: boon, hidden: true })).toMatchObject({ ok: true });
    const { eventId } = await ask('gm', 'combat.request', { kind: 'heal', mapId, actorTokenId: 'pc', heal: { expression: '1d1+49' }, targetTokenIds: ['bob'] });
    await refuseWrites(CLOSING);
    expect(await apply(eventId)).toEqual(REST);
    await allowWrites();
    expect(await sheetHp(rogueId)).toBe(320);
    expect(await apply(eventId)).toEqual({ ok: true });
    expect(last('gm', eventId!)).toMatchObject({ stage: 'applied', targets: [{ heal: { amount: 20, told: 0, applied: true } }] });
    expect(await sheetHp(rogueId)).toBe(320);
  });

  it('lands a waiting hit\'s damage once', async () => {
    const { eventId } = await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+29' }, damage: { expression: '1d1+4' }, stopAfterHit: true });
    expect(await ask('alice', 'combat.damage', { eventId, additions: [] })).toMatchObject({ ok: true });
    await refuseWrites(CLOSING);
    expect(await apply(eventId)).toEqual(REST);
    await allowWrites();
    expect(await apply(eventId)).toEqual({ ok: true });
    expect(await orcHp()).toBe(10);
  });

  it('counts a change as landed where only what follows it failed', async () => {
    const eventId = await sunburst();
    const after = jest.spyOn(effectControl, 'controlSavesOnDamage').mockRejectedValue(new Error('no reader could be told'));
    expect(await apply(eventId)).toEqual({ ok: true });
    expect(after).toHaveBeenCalledTimes(2);
    await landedOnce(eventId);
  });

  it('lands once where two GMs apply at once, and where another apply comes between the check and the write', async () => {
    const eventId = await sunburst();
    const answers = await Promise.all([apply(eventId), apply(eventId)]);
    expect(answers).toEqual(expect.arrayContaining([{ ok: true }, DONE]));
    await landedOnce(eventId);

    const { eventId: other } = await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+29' }, damage: { expression: '1d1+4' } });
    const real = damageHandlers.damageToken;
    jest.spyOn(damageHandlers, 'damageToken').mockImplementationOnce(async (...args) => {
      await prisma.$executeRaw`UPDATE "CombatEvent" SET data = jsonb_set(data, '{stage}', '"applied"') WHERE id = ${other}`;
      return real(...args);
    });
    await apply(other);
    expect(await orcHp()).toBe(10);
  });
});
