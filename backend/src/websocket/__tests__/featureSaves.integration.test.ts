// Added for Mistwarden on 2026-12-25.
/**
 * Features that ask others for a save, over real sockets (services/featureSave.ts): what the server reads off the sheet, one
 * payment for one request, the area, a condition on the clock, who is left out, and what a player learns. A save bonus out of any
 * die's reach decides a save where a test needs it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import type { FeatureSaveAttack } from '../../utils/rules/effects/model';
import { modifierSchema } from '../../validators/effects';
import { onTurnChange } from '../../services/effectClock';
import * as effectClock from '../../services/effectClock';
import { clearTurnings } from '../../services/turnUndead';
import { closeUnanswered } from '../../services/unansweredCards';
import { clearState, getState, setState } from '../initiativeState';
import { getSocketInstance } from '../utils';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
type Extra = Record<string, unknown>;
type Who = 'gm' | 'player' | 'other';
type Answer = { ok: boolean; error?: string; eventId?: string; groupId?: string | null; warning?: string; repeated?: boolean };
let server: WsTestServer;
let campaignId: string, mapId: string, userSheetId: string, friendId: string;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], player: [], other: [] };

const FAILS = -50;
const PASSES = 50;
const ability = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const BREATH = { name: 'Breath Weapon', description: '', uses: { max: 1, used: 0, recharge: 'short' } };
const PRESENCE = { name: 'Intimidating Presence', description: '' };
const CHANNEL = { name: 'Channel Divinity', description: '', uses: { max: 1, used: 0, recharge: 'short' } };
const base = { characterName: 'Vex', proficiencyBonus: 3, hp: { current: 40, maximum: 40, temporary: 0 }, stats: { constitution: ability(16), charisma: ability(14), intelligence: ability(20), dexterity: ability(10), wisdom: ability(10) } };
const dragonborn = (extra: Extra = {}) => ({ ...base, race: 'Dragonborn', level: 6, classes: [{ name: 'Fighter', level: 6 }], featuresAndTraits: [BREATH, { name: 'Draconic Ancestry (Red)', description: '' }], ...extra });
const berserker = (extra: Extra = {}) => ({ ...base, level: 10, proficiencyBonus: 4, classes: [{ name: 'Barbarian', level: 10, subclass: 'Path of the Berserker' }], featuresAndTraits: [PRESENCE], ...extra });
const paladin = (extra: Extra = {}) => ({ ...base, level: 6, classes: [{ name: 'Paladin', level: 6, subclass: 'Oath of Devotion' }], spellcasting: { ability: 'charisma' }, featuresAndTraits: [CHANNEL], ...extra });
/** A feature of the sheet's own making. */
const homebrew = (attack: Extra, more: Extra = {}) => ({ ...dragonborn(), featuresAndTraits: [{ name: 'Test Shout', description: '', ...more, effects: [{ name: 'Test Shout', source: { kind: 'feature', name: 'Test Shout' }, modifiers: [{ kind: 'saveAttack', action: 'action', ...attack }] }] }] });
const setSheet = (data: Extra) => prisma.character.update({ where: { id: userSheetId }, data: { data: toJson(data) } });
const used = async (at = 0) => ((await prisma.character.findUniqueOrThrow({ where: { id: userSheetId } })).data as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[at].uses.used;
const automation = (value: Extra) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(value) } });

const tok = (id: string, x: number, y = 5, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true,
  controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { creatureType: 'Medium beast', savingThrows: { dex: FAILS, con: FAILS, wis: FAILS } }, ...extra,
});
const saves = (value: number, more: Extra = {}) => ({ statBlock: { creatureType: 'Medium beast', savingThrows: { dex: value, con: value, wis: value }, ...more } });
const user = (extra: Extra = {}) => tok('vex', 5, 5, { controlledBy: ids.player, characterId: userSheetId, type: 'player', disposition: 'friendly', hp: null, statBlock: null, ...extra });
const place = (...tokens: Extra[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([user(), ...tokens]) } });
const tokenHp = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!.hp!.current;

const ask = async (event: string, payload: unknown, who: Who = 'player'): Promise<Answer> => {
  const answer = await sockets[who].timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return ask(event, payload, who);
};
/** Out of Vex's square (5, 5; rows count from the bottom), to the right. */
const RIGHT = { anchorX: 275, anchorY: 325, angle: 0 };
const breathe = (extra: Extra = {}, who: Who = 'player') => ask('combat.request', { kind: 'save', requestId: randomUUID(), mapId, actorTokenId: 'vex', targetTokenIds: [], feature: { index: 0, name: 'Breath Weapon' }, place: RIGHT, ...extra }, who);
const frighten = (target = 'wolf', who: Who = 'player', extra: Extra = {}) => ask('combat.request', { kind: 'save', requestId: randomUUID(), mapId, actorTokenId: 'vex', targetTokenIds: [target], feature: { index: 0, name: 'Intimidating Presence' }, ...extra }, who);
const shout = (extra: Extra = {}, who: Who = 'player') => breathe({ feature: { index: 0, name: 'Test Shout' }, ...extra }, who);
const eventOf = async (answer: Answer) => (await prisma.combatEvent.findUniqueOrThrow({ where: { id: answer.eventId } })).data as unknown as CombatEvent;
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const names = async () => (await rows()).map((r) => (r.effect as { name: string }).name);
const shown = (who: Who, answer: Answer) => heard[who].flatMap(([e, p]) => (e === 'combat.event' && (p as CombatEvent).id === answer.eventId ? [p as CombatEvent] : []));
const barrier = async () => {
  const label = randomUUID();
  await ask('dice.roll', { expression: '1d1', label }, 'gm');
  for (let i = 0; i < 200; i++) {
    if ((Object.keys(heard) as Who[]).every((w) => heard[w].some(([e, p]) => e === 'dice.rolled' && (p as { label?: string }).label === label))) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('the barrier did not come');
};
function fight(...order: string[]): void {
  setState(campaignId, { active: true, round: 1, currentTokenId: order[0], turnId: randomUUID(), combatants: order.map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: tokenId === 'vex' ? userSheetId : null })) });
}
const turn = (prev: string, next: string, roundWrapped = false) => {
  setState(campaignId, { ...getState(campaignId), currentTokenId: next, turnId: randomUUID() });
  return onTurnChange(getSocketInstance(), campaignId, { prev, next, roundWrapped });
};

beforeAll(async () => {
  for (const who of ['gm', 'player', 'other'] as const) ids[who] = (await prisma.user.create({ data: { email: `fsave-${who}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: who } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Saves ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const make = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(dragonborn()) } })).id;
  userSheetId = await make(ids.player, 'Vex');
  friendId = await make(ids.other, 'Finn');
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.player, campaignId, role: 'PLAYER', characterIds: [userSheetId] }, { userId: ids.other, campaignId, role: 'PLAYER', characterIds: [friendId] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Pass', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 40, height: 12, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of ['gm', 'player', 'other'] as const) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

beforeEach(async () => {
  clearState(campaignId);
  clearTurnings();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await automation({ effects: 'auto', standardActions: 'auto' });
  await setSheet(dragonborn());
  await place(tok('wolf', 6));
  for (const who of Object.keys(heard) as Who[]) heard[who] = [];
});

afterEach(() => { jest.restoreAllMocks(); });

afterAll(async () => {
  for (const s of Object.values(sockets)) s.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('a rule of its own on a feature\'s save', () => {
  const ROAR: FeatureSaveAttack = { area: { shape: 'sphere', feet: 30 }, ability: 'wis', dc: 15, action: 'action', atWill: true, condition: { gives: 'frightened', rounds: 10 }, hinders: ['beast'], passed: { modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: -10 }], rounds: 1 } };
  const roar = (more: Partial<FeatureSaveAttack> = {}) => setSheet(dragonborn({ featuresAndTraits: [{ name: 'Test Roar', effects: [{ name: 'Test Roar', source: { kind: 'feature', name: 'Test Roar' }, modifiers: [modifierSchema.parse({ kind: 'saveAttack', ...ROAR, ...more })] }] }] }));
  const use = (who: Who = 'gm') => ask('combat.request', { kind: 'save', mapId, actorTokenId: 'vex', targetTokenIds: [], feature: { index: 0, name: 'Test Roar' }, requestId: randomUUID() }, who);
  const named = async () => (await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => [r.targetTokenId, (r.effect as { name: string }).name]).sort();
  const near = (...list: Array<ReturnType<typeof tok>>) => place(...list);

  it('who makes it has the effect of a success, who fails that of a failure, and neither the other\'s', async () => {
    await roar();
    await near(tok('wolf', 6), tok('bear', 7, 5, saves(PASSES)));
    await eventOf(await use());
    expect(await named()).toEqual([['bear', 'Test Roar (saved)'], ['wolf', 'Test Roar']]);
  });

  it('a success leaves its effect and the creature safe from the next use, both', async () => {
    await roar({ immuneRounds: 100 });
    await near(tok('bear', 7, 5, saves(PASSES)));
    const event = await eventOf(await use());
    expect(await named()).toEqual([['bear', 'Safe from Test Roar'], ['bear', 'Test Roar (saved)']]);
    expect(event.targets[0].consequences?.map((c) => [c.kind === 'effect' && c.name, c.status])).toEqual([['Safe from Test Roar', 'applied'], ['Test Roar (saved)', 'applied']]);
    expect(new Set(event.targets[0].consequences?.map((c) => ('effectId' in c ? c.effectId : null))).size).toBe(2);
  });

  const diceOf = async (event: CombatEvent, id: string) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: event.targets.find((t) => t.creature.tokenId === id)!.roll!.rollId! } })).expression;

  it('a beast makes it with disadvantage where no player reads the roll, another creature without', async () => {
    await roar();
    await near(tok('wolf', 6, 5, { visible: false }), tok('guard', 7, 5, { visible: false, statBlock: { creatureType: 'Medium humanoid', savingThrows: { wis: FAILS } } }));
    const event = await eventOf(await use());
    expect(await diceOf(event, 'wolf')).toMatch(/^2d20kl1/);
    expect(await diceOf(event, 'guard')).toMatch(/^1d20/);
  });

  it('where players read the roll its type stays out of it, and the DM is told', async () => {
    await roar();
    jest.spyOn(effectClock, 'anyReads').mockResolvedValue(true);
    await near(tok('wolf', 6));
    const event = await eventOf(await use());
    await barrier();
    expect(await diceOf(event, 'wolf')).toMatch(/^1d20/);
    const told = (who: Who) => heard[who].filter(([e, p]) => e === 'effect.hook' && JSON.stringify(p).includes('Test Roar'));
    expect(told('gm')).toHaveLength(1);
    expect(told('player')).toHaveLength(0);
  });
});

describe('Breath Weapon', () => {
  it('rolls 3d6 once for all in the cone, half on a success, never the user, and pays the use', async () => {
    await place(tok('wolf', 6), tok('bear', 7, 5, saves(PASSES)), tok('far', 12));
    const answer = await breathe({}, 'gm');
    expect(answer).toMatchObject({ ok: true });
    const event = await eventOf(answer);
    expect(event).toMatchObject({ stage: 'applied', feature: { name: 'Breath Weapon' }, against: { kind: 'dc', dc: 14, ability: 'dex' }, onSuccess: { damage: 'half', from: 'feature' }, damage: { parts: [{ type: 'fire' }] } });
    expect(event.targets.map((t) => [t.creature.tokenId, t.outcome])).toEqual([['wolf', 'fail'], ['bear', 'success']]);
    const total = event.damage!.total;
    expect(total).toBeGreaterThanOrEqual(3);
    expect(total).toBeLessThanOrEqual(18);
    expect([await tokenHp('wolf'), await tokenHp('bear'), await tokenHp('far')]).toEqual([60 - total, 60 - Math.floor(total / 2), 60]);
    expect(await used()).toBe(1);
  });

  it('is a line of 30 feet for a blue dragon, a Constitution save for a green one', async () => {
    await setSheet(dragonborn({ featuresAndTraits: [BREATH, { name: 'Draconic Ancestry (Blue)' }] }));
    await place(tok('six', 11), tok('seven', 12), tok('beside', 8, 7));
    expect((await eventOf(await breathe())).targets.map((t) => t.creature.tokenId)).toEqual(['six']);
    await setSheet(dragonborn({ featuresAndTraits: [BREATH, { name: 'Draconic Ancestry (Green)' }] }));
    await place(tok('wolf', 6));
    expect(await eventOf(await breathe())).toMatchObject({ against: { ability: 'con' }, damage: { parts: [{ type: 'poison' }] } });
  });

  it('has the wizard\'s DC with Constitution, not the spell save DC, and a player\'s waits for the DM', async () => {
    await setSheet(dragonborn({ classes: [{ name: 'Wizard', level: 6 }], spellcasting: { ability: 'intelligence' } }));
    const event = await eventOf(await breathe());
    expect(event).toMatchObject({ stage: 'resolved', byPlayer: true, against: { dc: 14 } });
    expect(await tokenHp('wolf')).toBe(60);
    expect((await ask('combat.apply', { eventId: event.id }, 'gm')).ok).toBe(true);
    expect(await tokenHp('wolf')).toBe(60 - event.damage!.total);
  });

  it('takes nothing of what it does from the client', async () => {
    for (const extra of [{ dc: 30 }, { ability: 'str' }, { damage: { expression: '20d6' } }, { onSuccess: 'none' }, { area: { shape: 'cone', anchorX: 275, anchorY: 275, sizeFt: 60 } }, { spell: { name: 'Fireball' } }, { requestId: undefined }]) {
      expect((await breathe(extra)).ok).toBe(false);
      expect((await breathe(extra, 'gm')).ok).toBe(false);
    }
    expect(await used()).toBe(0);
  });

  it('takes one use for one request, also at once, and never the same use twice', async () => {
    const requestId = randomUUID();
    const same = await Promise.all([1, 2, 3].map(() => breathe({ requestId })));
    expect(new Set(same.map((a) => a.eventId)).size).toBe(1);
    expect(await breathe({ requestId })).toEqual({ ...same.find((a) => !('repeated' in a)), repeated: true });
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(1);
    await setSheet(dragonborn());
    const two = await Promise.all([1, 2].map(() => breathe()));
    expect(two.map((a) => a.ok).sort()).toEqual([false, true]);
    expect(await used()).toBe(1);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(2);
  });

  it('refuses a player with no use left and tells the DM, who goes on', async () => {
    await setSheet(dragonborn({ featuresAndTraits: [{ ...BREATH, uses: { max: 1, used: 1, recharge: 'short' } }, { name: 'Draconic Ancestry (Red)' }] }));
    expect(await breathe()).toEqual({ ok: false, error: 'No uses of Breath Weapon left' });
    expect(await breathe({}, 'gm')).toMatchObject({ ok: true, warning: 'No uses of Breath Weapon left' });
    expect(await used()).toBe(1);
  });

  it('costs nothing where it is refused: aimed from elsewhere, a creature outside, the action gone, another\'s sheet', async () => {
    await place(tok('wolf', 6), tok('far', 12));
    expect((await breathe({ place: { ...RIGHT, anchorX: 475 } })).error).toMatch(/own space/);
    expect((await breathe({ targetTokenIds: ['far'] })).error).toMatch(/not in the area/);
    expect((await breathe({ place: undefined })).ok).toBe(false);
    expect((await breathe({ feature: { index: 1, name: 'Breath Weapon' } })).ok).toBe(false);
    expect((await breathe({}, 'other')).ok).toBe(false);
    fight('vex', 'wolf');
    await setState(campaignId, { ...getState(campaignId), combatants: getState(campaignId).combatants.map((c) => (c.tokenId === 'vex' ? { ...c, economy: { action: true, bonus: false, reaction: false, movementUsed: 0 } } : c)) } as never);
    expect((await breathe()).error).toBe('The action is used this turn');
    expect(await used()).toBe(0);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(0);
  });

  it.each([['left', 250, 325], ['right', 300, 325], ['upper', 275, 300], ['lower', 275, 350], ['corner', 300, 350]])('starts from the %s edge of the user\'s space as from its middle', async (_edge, anchorX, anchorY) => {
    await place(tok('wolf', 7), tok('behind', 4));
    const event = await eventOf(await breathe({ place: { anchorX, anchorY, angle: 0 } }));
    expect(event.targets.map((t) => t.creature.tokenId)).toEqual(['wolf']);
    await setSheet(dragonborn());
    expect((await breathe({ place: { anchorX: 310, anchorY: 325, angle: 0 } })).error).toMatch(/own space/);
  });

  it('takes the action of the turn with the use', async () => {
    fight('vex', 'wolf');
    expect((await breathe()).ok).toBe(true);
    expect(getState(campaignId).combatants[0].economy).toMatchObject({ action: true, bonus: false });
  });

  it('stands and costs one use where the saves break off: the DM resolves it', async () => {
    jest.spyOn(effectClock, 'rollRowSave').mockRejectedValueOnce(new Error('broken'));
    const requestId = randomUUID();
    const answer = await breathe({ requestId });
    expect(answer.ok).toBe(true);
    expect((await eventOf(answer)).targets[0].pending).toBe(true);
    expect(await breathe({ requestId })).toEqual({ ...answer, repeated: true });
    expect((await ask('combat.resolve', { eventId: answer.eventId }, 'gm')).ok).toBe(true);
    expect(await eventOf(answer)).toMatchObject({ stage: 'resolved', targets: [{ outcome: 'fail' }] });
    expect(await used()).toBe(1);
  });

  it('asks a player\'s creature on its own card, by the feature\'s name', async () => {
    await place(tok('finn', 6, 5, { controlledBy: ids.other, characterId: friendId, type: 'player', disposition: 'friendly', hp: null, statBlock: null }));
    const answer = await breathe();
    await barrier();
    expect(heard.other.find(([e]) => e === 'combat.save.prompt')?.[1]).toMatchObject({ feature: 'Breath Weapon', spell: null, dc: null, ability: 'dex' });
    expect((await ask('combat.save', { eventId: answer.eventId, tokenId: 'finn', choice: 'fail' }, 'other')).ok).toBe(true);
    expect((await eventOf(answer)).stage).toBe('resolved');
  });

  it('answers an empty area as one with a hidden creature alone, and pays for both', async () => {
    await place();
    const empty = await breathe();
    expect(await used()).toBe(1);
    await setSheet(dragonborn());
    await place(tok('lurker', 6, 5, { visible: false }));
    const hidden = await breathe();
    expect(await used()).toBe(1);
    await barrier();
    expect({ ...hidden, eventId: '' }).toEqual({ ...empty, eventId: '' });
    expect(shown('gm', hidden).length).toBeGreaterThan(0);
    expect([...shown('player', hidden), ...shown('other', hidden)]).toEqual([]);
  });

  it('with everything by hand rolls the saves alone', async () => {
    await automation({ effects: 'manual', attackDamage: 'manual', standardActions: 'manual' });
    const event = await eventOf(await breathe({}, 'gm'));
    expect(event).toMatchObject({ stage: 'resolved', targets: [{ outcome: 'fail' }] });
    expect(event.damage).toBeUndefined();
    expect(await tokenHp('wolf')).toBe(60);
  });

  it('does nothing for a feature of that name that is not the SRD\'s', async () => {
    await setSheet(dragonborn({ race: 'Elf', featuresAndTraits: [BREATH] }));
    expect(await breathe()).toEqual({ ok: false, error: 'Breath Weapon asks for no saving throw' });
  });
});

describe('Intimidating Presence', () => {
  beforeEach(async () => { await setSheet(berserker()); });

  it('frightens until the end of the user\'s next turn', async () => {
    fight('vex', 'wolf');
    expect(await eventOf(await frighten('wolf', 'gm'))).toMatchObject({ against: { dc: 14, ability: 'wis' }, targets: [{ outcome: 'fail', consequences: [{ kind: 'condition', condition: 'frightened', status: 'applied' }] }] });
    await turn('vex', 'wolf');
    await turn('wolf', 'vex', true);
    expect(await names()).toEqual(['Intimidating Presence']);
    await turn('vex', 'wolf');
    expect(await names()).toEqual([]);
  });

  it('is extended by an action on a later turn, with no save, also out of its first reach', async () => {
    fight('vex', 'wolf');
    await frighten('wolf', 'gm');
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { createdAt: new Date(Date.now() - 60_000) } });
    await turn('vex', 'wolf');
    await turn('wolf', 'vex', true);
    await place(tok('wolf', 14, 5, { conditions: ['frightened'] }));
    const event = await eventOf(await frighten('wolf', 'gm'));
    expect(event).toMatchObject({ kind: 'effect', against: null, stage: 'applied' });
    expect(event.targets[0].roll).toBeUndefined();
    expect((await rows()).map((r) => r.remainingRounds)).toEqual([2]);
    await turn('vex', 'wolf');
    expect(await names()).toEqual(['Intimidating Presence']);
  });

  it.each([['auto', 0], ['suggest', 1]])('ends in %s where the creature ends its turn more than 60 feet away', async (effects, left) => {
    fight('vex', 'wolf');
    await frighten('wolf', 'gm');
    await automation({ effects });
    await turn('vex', 'wolf');
    await place(tok('wolf', 17));
    await turn('wolf', 'vex', true);
    expect(await names()).toHaveLength(1);
    await turn('vex', 'wolf');
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await place(tok('wolf', 6));
    await automation({ effects: 'auto' });
    await frighten('wolf', 'gm');
    await automation({ effects });
    await place(tok('wolf', 18));
    await turn('wolf', 'vex', true);
    expect(await names()).toHaveLength(left);
  });

  it('ends out of the line of sight', async () => {
    fight('vex', 'wolf');
    await frighten('wolf', 'gm');
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]) } });
    try {
      await turn('wolf', 'vex', true);
      expect(await names()).toEqual([]);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([]) } });
    }
  });

  it('leaves a creature that succeeds safe for 24 hours, also before the DM applies it; only the DM is told of the mark', async () => {
    await place(tok('wolf', 6, 5, saves(PASSES)));
    const answer = await frighten();
    expect((await eventOf(answer)).targets[0]).toMatchObject({ outcome: 'success', consequences: [{ name: 'Safe from Intimidating Presence', status: 'proposed', hidden: true }] });
    expect((await frighten()).error).toMatch(/succeeded against/);
    expect((await ask('combat.apply', { eventId: answer.eventId }, 'gm')).ok).toBe(true);
    expect(await rows()).toMatchObject([{ hidden: true, remainingRounds: 14400 }]);
    expect((await frighten()).error).toMatch(/succeeded against/);
    expect(await frighten('wolf', 'gm')).toMatchObject({ ok: true, warning: expect.stringMatching(/succeeded against/) });
    await barrier();
    expect(JSON.stringify([heard.player, heard.other])).not.toContain('Safe from');
  });

  it('that succeeded is safe no more once its event closed with nobody answering it', async () => {
    await place(tok('wolf', 6, 5, saves(PASSES)));
    const answer = await frighten();
    expect((await eventOf(answer)).targets[0]).toMatchObject({ outcome: 'success', consequences: [{ status: 'proposed' }] });
    expect((await frighten()).error).toMatch(/succeeded against/);
    await closeUnanswered(new Date(Date.now() + 25 * 3_600_000), campaignId);
    expect(await frighten()).toMatchObject({ ok: true });
  });

  it.each(['suggest', 'auto'])('that succeeded is refused by the name it had, and a player is not told whose another token is (effects %s)', async (effects) => {
    await automation({ effects });
    const bound = (id: string, x: number, more: Extra = {}) => tok(id, x, 5, { characterId: friendId, hp: null, statBlock: null, nameHidden: true, ...more });
    const wise = (await prisma.character.findUniqueOrThrow({ where: { id: friendId } })).data as Extra;
    await prisma.character.update({ where: { id: friendId }, data: { data: toJson({ ...wise, saves: undefined, stats: { ...(wise.stats as Extra), wisdom: { score: 30, modifier: PASSES } } }) } });
    // Every d20 shows a 20, so each save is made.
    jest.spyOn(Math, 'random').mockReturnValue(0.999);
    try {
      await place(bound('cloak', 6), bound('mask', 7));
      const first = await frighten('cloak');
      expect((await eventOf(first)).targets[0].outcome).toBe('success');
      if (effects === 'auto') expect((await ask('combat.apply', { eventId: first.eventId }, 'gm')).ok).toBe(true);
      expect((await frighten('cloak')).error).toMatch(/succeeded against/);
      heard.gm = [];
      const second = await frighten('mask');
      await barrier();
      expect([second.ok, second.warning]).toEqual([true, undefined]);
      const told = (who: Who) => JSON.stringify(heard[who]).includes('named another way');
      expect([told('gm'), told('player'), told('other')]).toEqual([true, false, false]);
      // Used on it by both names now, each is refused.
      if (effects === 'auto') await ask('combat.apply', { eventId: second.eventId }, 'gm');
      expect([(await frighten('cloak')).ok, (await frighten('mask')).ok]).toEqual([false, false]);
      // Tokens that name their sheet to the player hide nothing.
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.combatEvent.deleteMany({ where: { campaignId } });
      await place(bound('cloak', 6, { nameHidden: false }), bound('mask', 7, { nameHidden: false }));
      await frighten('cloak');
      expect((await frighten('mask')).error).toMatch(/succeeded against/);
    } finally {
      await prisma.character.update({ where: { id: friendId }, data: { data: toJson(wise) } });
    }
  });

  it('refuses a player past 30 feet and an unseen creature as one that is not there; the DM is told', async () => {
    await place(tok('wolf', 12), tok('lurker', 6, 5, { visible: false }));
    expect((await frighten()).error).toMatch(/35 feet away/);
    expect(await frighten('wolf', 'gm')).toMatchObject({ ok: true, warning: expect.stringMatching(/35 feet away/) });
    expect(await frighten('lurker')).toEqual(await frighten('nobody'));
    expect((await frighten('vex')).ok).toBe(false);
  });

  it('does not work on a creature that neither sees nor hears; the players read a success', async () => {
    await place(tok('wolf', 6, 5, { conditions: ['Blinded', 'Deafened'] }));
    const answer = await frighten('wolf', 'gm');
    expect((await eventOf(answer)).targets[0]).toMatchObject({ outcome: 'success', leftOut: 'senses' });
    await barrier();
    expect(shown('player', answer).at(-1)!.targets).toEqual([{ creature: expect.objectContaining({ tokenId: 'wolf' }), outcome: 'success' }]);
  });

  it.each(['suggest', 'auto', 'manual'])('answers a second use on a creature left out as on one that passed (effects %s)', async (effects) => {
    await automation({ effects });
    const answers: Answer[][] = [];
    for (const wolf of [tok('wolf', 6, 5, saves(PASSES)), tok('wolf', 6, 5, { conditions: ['Blinded', 'Deafened'] })]) {
      await place(wolf);
      const first = await frighten();
      const second = await frighten();
      expect((await ask('combat.apply', { eventId: first.eventId }, 'gm')).ok).toBe(true);
      const third = await frighten();
      answers.push([first, second, third].map(({ eventId, ...a }) => ({ ...a, ...(eventId && { eventId: 'one' }) })));
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.combatEvent.deleteMany({ where: { campaignId } });
    }
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[0].map((a) => a.ok)).toEqual(effects === 'manual' ? [true, true, true] : [true, false, false]);
  });

  it('leaves the condition to the DM where effects are by hand', async () => {
    await automation({ effects: 'manual' });
    expect((await eventOf(await frighten('wolf', 'gm'))).targets[0].consequences).toBeUndefined();
    expect(await rows()).toEqual([]);
  });
});

describe('a feature of another make', () => {
  const area = { area: { shape: 'cone', feet: 15 }, ability: 'dex', dc: 13, damage: { dice: { count: 2, sides: 6 }, type: 'fire' }, half: true };

  it('pays its cost from another feature, in one step with the event', async () => {
    const sheet = homebrew({ ...area, cost: { from: 'Channel Divinity' } });
    await setSheet({ ...sheet, featuresAndTraits: [...sheet.featuresAndTraits, CHANNEL] });
    expect((await shout()).ok).toBe(true);
    expect(await used(1)).toBe(1);
    expect((await shout()).ok).toBe(false);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(1);
  });

  it('a creature left out for its type or as an ally reads to players as one that passed', async () => {
    await setSheet(homebrew({ ...area, notOn: ['fiend'], allies: true, atWill: true }));
    await place(tok('wolf', 6, 5, saves(PASSES)), tok('priest', 7, 5, saves(FAILS, { creatureType: 'Medium fiend' })), tok('scout', 7, 6, { disposition: 'friendly' }));
    const answer = await shout({}, 'gm');
    const event = await eventOf(answer);
    expect(event.targets.map((t) => t.leftOut)).toEqual([undefined, 'type', 'ally']);
    expect([await tokenHp('priest'), await tokenHp('scout')]).toEqual([60, 60]);
    await barrier();
    const [passed, ...left] = shown('player', answer).at(-1)!.targets.map(({ creature: _creature, ...t }) => t);
    expect(left).toEqual([passed, passed]);
    expect(JSON.stringify([heard.player, heard.other])).not.toContain('leftOut');
  });

  it('with a save that only moves the creature, lets the user\'s player move the one that failed, either way and once', async () => {
    await setSheet(homebrew({ area: { shape: 'one', feet: 30 }, ability: 'dex', dc: 13, move: 5, action: 'bonus', atWill: true }));
    await place(tok('wolf', 8), tok('bear', 8, 7, saves(PASSES)));
    fight('vex', 'wolf', 'bear');
    const at = (target: string) => shout({ place: undefined, targetTokenIds: [target] });
    const answer = await at('wolf');
    const { id: eventId } = await eventOf(answer);
    await barrier();
    expect(shown('player', answer).at(-1)!.feature).toEqual({ name: 'Test Shout', move: 5 });
    const move = (extra: Extra = {}, who: Who = 'player') => ask('token.push', { mapId, tokenId: 'wolf', fromTokenId: 'vex', feet: 5, direction: 'toward', source: 'Test Shout', eventId, ...extra }, who);
    expect((await move({}, 'other')).ok).toBe(false);
    expect((await move({ feet: 10 })).ok).toBe(false);
    expect((await move({ direction: 'away', preview: true })).ok).toBe(true);
    expect(await move()).toMatchObject({ ok: true, moved: true, result: { movedFt: 5 } });
    expect((await move()).ok).toBe(false);
    fight('vex', 'bear');
    const kept = await eventOf(await at('bear'));
    expect((await move({ tokenId: 'bear', eventId: kept.id })).ok).toBe(false);
  });

  it('a sphere about its user takes no place and leaves the user out; a repeat save ends the condition', async () => {
    await setSheet(homebrew({ area: { shape: 'sphere', feet: 10 }, ability: 'wis', dc: 13, condition: { gives: 'poisoned', rounds: 10, repeat: true }, atWill: true }));
    await place(tok('wolf', 7), tok('far', 9));
    expect((await shout()).ok).toBe(false);
    fight('vex', 'wolf');
    expect((await eventOf(await shout({ place: undefined }, 'gm'))).targets.map((t) => t.creature.tokenId)).toEqual(['wolf']);
    expect(await names()).toEqual(['Test Shout']);
    await place(tok('wolf', 7, 5, { ...saves(PASSES), conditions: ['poisoned'] }));
    await turn('wolf', 'vex', true);
    expect(await names()).toEqual([]);
  });
});

describe('Turn the Unholy', () => {
  const FIEND = saves(FAILS, { creatureType: 'Medium fiend', challengeRating: '1/4' });
  const UNDEAD = saves(FAILS, { creatureType: 'Medium undead', challengeRating: '1/4' });
  const unholy = (who: Who = 'player') => ask('undead.turn', { mapId, tokenId: 'vex', feature: 'Turn the Unholy' }, who);
  const turned = async () => (await rows()).filter((r) => (r.effect as { name: string }).name === 'Turned').map((r) => r.targetTokenId);
  const told = async (who: Who) => { await barrier(); return heard[who].filter(([e]) => e === 'undead.turned').map(([, p]) => p as { dc?: number; feature?: string; results: Array<{ tokenId: string; outcome: string }> }); };
  beforeEach(async () => {
    await setSheet(paladin());
    await place(tok('imp', 6, 5, FIEND), tok('husk', 7, 5, UNDEAD), tok('wolf', 8), tok('devil', 9, 5, saves(PASSES, { creatureType: 'Medium fiend' })));
  });

  it('turns fiends and undead by the paladin\'s DC, destroys none, and takes the use once', async () => {
    const answers = await Promise.all([unholy(), unholy()]);
    expect(answers.map((a) => a.ok)).toEqual([true, true]);
    expect(answers.filter((a) => a.repeated)).toHaveLength(1);
    for (let i = 0; i < 100 && (await told('gm')).length === 0; i++) await new Promise((r) => setTimeout(r, 25));
    const [gm] = await told('gm');
    expect(gm).toMatchObject({ dc: 13, feature: 'Turn the Unholy' });
    expect(Object.fromEntries(gm.results.map((r) => [r.tokenId, r.outcome]))).toEqual({ imp: 'turned', husk: 'turned', devil: 'stands' });
    expect((await told('player'))[0].results).toEqual([{ tokenId: 'imp', outcome: 'turned' }, { tokenId: 'husk', outcome: 'turned' }]);
    expect(await used()).toBe(1);
    // Until it takes damage.
    expect((await ask('token.damage', { mapId, tokenId: 'imp', parts: [{ amount: 1 }] }, 'gm')).ok).not.toBe(false);
    for (let i = 0; i < 100 && (await turned()).length > 1; i++) await new Promise((r) => setTimeout(r, 25));
    expect(await turned()).toEqual(['husk']);
  });

  it('refuses a player with no use left, and one without the oath or the level; the DM goes on', async () => {
    await setSheet(paladin({ featuresAndTraits: [{ ...CHANNEL, uses: { max: 1, used: 1, recharge: 'short' } }] }));
    expect((await unholy()).ok).toBe(false);
    expect(await unholy('gm')).toMatchObject({ ok: true, warning: expect.any(String) });
    for (const classes of [[{ name: 'Paladin', level: 2, subclass: 'Oath of Devotion' }], [{ name: 'Paladin', level: 6 }], [{ name: 'Cleric', level: 6 }]]) {
      await setSheet(paladin({ classes }));
      expect((await unholy()).error).toMatch(/needs a Paladin/);
    }
  });
});
