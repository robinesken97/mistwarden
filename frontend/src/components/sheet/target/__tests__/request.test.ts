// Added for Mistwarden on 2026-12-25.
/// <reference types="node" />
/**
 * What a pressed row sends: event or plain roll before any target is chosen, the builders for healing, an effect and a
 * feature's save, what a request says of its turn, and one id for a press. The built requests are kept as JSON, which the
 * backend sends through its schema (backend validators/__tests__/combatRequestFixtures.test.ts).
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { CombatRequestAck } from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import type { SpellSummary } from '@/types/spells';
import type { AreaSpec } from '@/utils/areaGeometry';
import type { AttackSituation, RequestContext } from '@/utils/combatRequests';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { CombatRequest } from '@/utils/rules/effects/combatEvent';
import type { RiderOption } from '@/utils/featureBlocks';
import {
  SLOT_BY_HAND, STAND_IN, TARGETS_MAX, TOTAL_COVER, actionPress, decidePress, decidedAtHit, effectRequest, featurePress, featureSaveRequest, healRequest, sendPress, spellPress,
  weaponPress, withTurn, type NoPress, type Pressed, type PressPlace, type SpellPressInput, type WeaponRowOf,
} from '../request';
import fixtures from '@/utils/__tests__/fixtures/pressRequests.json';

const ctx: RequestContext = { mapId: 'map-1', actorTokenId: 'pc', secret: false };
const gm: RequestContext = { ...ctx, actorTokenId: 'dragon', gm: true };
const place: PressPlace = { gameSystem: 'FIFTH_EDITION', role: 'PLAYER', automation: {}, onMap: true };
const none = () => undefined;

const row = (name: string, more: Partial<SpellSummary>) => ({ id: name.toLowerCase(), name, range: '60 feet', level: 1, area: null, ...more }) as SpellSummary;
const spell = (name: string, linked: Partial<SpellSummary> | null, more: Partial<SpellPressInput> = {}): SpellPressInput => ({
  spell: { name, level: linked?.level ?? 1 }, linked: linked && row(name, linked), slotLevel: 1, characterLevel: 5, mods: [], attackBonus: 7, ...more,
});
const BLESS = spell('Bless', { range: '30 feet' }, { targets: { base: 3, per: 1 } });
const CURE = spell('Cure Wounds', { range: 'Touch', healing: '1d8+mod' }, { heal: '1d8+3' });
const RAYS = spell('Scorching Ray', { level: 2, attackType: 'ranged', damage: '2d6 fire', projectiles: 3, projectilesPerSlot: 1 }, { slotLevel: 3 });
const FIREBALL = spell('Fireball', { level: 3, saveAbility: 'dexterity', damage: '8d6 fire', area: { shape: 'sphere', sizeFt: 20 } }, { slotLevel: 3 });
const HOLD = spell('Hold Person', { level: 2, saveAbility: 'wisdom' }, { slotLevel: 3, targets: { base: 1, per: 1 } });
const spot: AreaSpec = { shape: 'sphere', anchorX: 120, anchorY: 80, angle: 0, sizeFt: 20, widthFt: null, exact: false };
const bite = { name: 'Bite', description: 'Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 9 (1d10 + 4) piercing damage.' };
const breath = { name: 'Fire Breath', description: 'The dragon exhales fire in a 60-foot cone. Each creature in that area must make a DC 17 Dexterity saving throw, taking 56 (16d6) fire damage on a failed save, or half as much damage on a successful one.' };
const club = { name: 'Club', attackBonus: 4, damageRoll: '1d4+2', damageType: 'bludgeoning', range: 5 };
const clubRow: WeaponRowOf = () => ({ attack: club });

const pressed = (p: Pressed | NoPress): Pressed => { if ('plain' in p) throw new Error(p.reason); return p; };
const requests = (p: Pressed | NoPress, targets: string[], area?: AreaSpec): CombatRequest[] => {
  const built = pressed(p).build(targets, area);
  if (!built.ok) throw new Error(built.reason);
  return built.requests;
};
const only = (built: { ok: true; request: CombatRequest } | { ok: false; reason: string }): CombatRequest => { if (!built.ok) throw new Error(built.reason); return built.request; };

describe('event or plain roll, as the row is pressed', () => {
  const way = (at: Partial<PressPlace>, p: Pressed | NoPress = weaponPress(ctx, clubRow, none)) => decidePress({ ...place, ...at }, p);

  it('an event for a player and the DM with a token on the viewed map; else today\'s roll, with nothing said', () => {
    expect(way({}).way).toBe('event');
    expect(way({ role: 'GM' }).way).toBe('event');
    for (const at of [{ onMap: false }, { gameSystem: 'FANTASY_D20' }, { role: 'SPECTATOR' }, { role: undefined }, { previewing: true }, { automation: { attackDamage: 'manual' } }]) {
      expect(way(at)).toMatchObject({ way: 'plain', hint: false });
    }
  });

  it('no choosing starts for what no request can say: the player reads that it was rolled without a target', () => {
    const cases: Array<Pressed | NoPress> = [
      weaponPress(ctx, () => ({ attack: { ...club, riders: Array.from({ length: 9 }, (_, i) => ({ name: `R${i}`, effectId: `r${i}`, on: true, type: 'fire' as const, effectName: `R${i}`, damage: { expression: '+1d4', dice: 1, sides: 4, bonus: 0, label: `R${i}` } })) } }), none),
      spellPress(ctx, spell('Bestow Curse', { saveAbility: 'wisdom' }), none),
      spellPress(ctx, spell('Ice Knife', { saveAbility: 'dexterity', attackType: 'ranged', damage: '1d10 piercing' }), none),
      spellPress(ctx, spell('Sleep', { hpPool: '5d8' }), none),
      spellPress(ctx, spell('Acid Arrow', { attackType: 'ranged', damage: '4d4 acid', missEffect: 'half' }), none),
      spellPress(ctx, spell('Fire Bolt', null), none),
      spellPress(ctx, { ...HOLD, innate: true }, none),
      actionPress(gm, { name: 'Gore', description: '+5 to hit. Hit: 7 (1d8 + 3) sonic damage.' }, none),
      actionPress(ctx, breath, none),
    ];
    for (const c of cases) expect(way({}, c)).toMatchObject({ way: 'plain', hint: true });
  });

  it('a DM\'s own spell of several effects is not sent without its choice, one of one effect is; one of the instance\'s in place of the SRD\'s several too', () => {
    const effect = (name: string) => ({ name, source: { kind: 'spell' as const, name }, modifiers: [] });
    const mapped = (name: string, ...effects: string[]) => [{ kind: 'spell', owner: '*', name, mapping: { effects: effects.map(effect) } }];
    const hex = { saveAbility: 'wisdom' } as const;
    const press = (name: string, linked: Partial<SpellSummary>, mappings: SpellPressInput['mappings'], more: Partial<SpellPressInput> = {}) => way({}, spellPress(ctx, spell(name, linked, { ...more, mappings }), none));
    const several = 'comes in several effects';
    for (const [linked, more] of [[hex, {}], [{ attackType: 'ranged', damage: '1d6 cold' }, {}], [{}, {}], [{ healing: '1d8' }, { heal: '1d8' }]] as const) {
      expect(press('Test Hex', linked, mapped('test hex', 'Hex A', 'Hex B'), more)).toMatchObject({ way: 'plain', hint: true, reason: expect.stringContaining(several) });
      expect(press('Test Hex', linked, mapped('test hex', 'Hex A'), more).way).toBe('event');
    }
    expect(press('Bestow Curse', hex, mapped('bestow curse', 'Test Curse')).way).toBe('event');
  });

  it('says nothing of a row that asks for no target: a spell on the caster, an action without attack or save', () => {
    expect(way({}, spellPress(ctx, spell('Shield', { range: 'Self' }), none))).toMatchObject({ way: 'plain', hint: false });
    expect(way({}, spellPress(ctx, spell("Hunter's Mark", { range: '90 feet' }), none))).toMatchObject({ way: 'plain', hint: false });
    expect(way({}, spellPress(ctx, spell('Light', { range: 'Touch' }), none))).toMatchObject({ way: 'plain', hint: false });
    expect(way({}, actionPress(gm, { name: 'Multiattack', description: 'The dragon makes three attacks.' }, none))).toMatchObject({ way: 'plain', hint: false });
  });

  it('Shapechange turns its caster with nothing to choose, Animal Shapes the willing creatures named; Polymorph asks its save', () => {
    const self = spellPress(ctx, spell('Shapechange', { range: 'Self' }, { slotLevel: 9 }), none);
    expect(way({}, self).way).toBe('event');
    expect(pressed(self)).toMatchObject({ need: { kind: 'one', own: true }, self: true });
    expect(requests(self, ['orc'])).toMatchObject([{ kind: 'effect', targetTokenIds: [ctx.actorTokenId], spell: { name: 'Shapechange' } }]);
    const many = spellPress(ctx, spell('Animal Shapes', { range: '30 feet' }, { slotLevel: 8 }), none);
    expect(pressed(many).need).toEqual({ kind: 'several', max: TARGETS_MAX });
    expect(requests(many, ['orc', 'wolf'])).toMatchObject([{ kind: 'effect', targetTokenIds: ['orc', 'wolf'] }]);
    expect(requests(spellPress(ctx, spell('Polymorph', { range: '60 feet', saveAbility: 'wisdom' }, { slotLevel: 4 }), none), ['orc'])).toMatchObject([{ kind: 'save', targetTokenIds: ['orc'] }]);
  });

  it('asks the weapon\'s row without a target before one is chosen, and for the chosen one after', () => {
    const rowOf = vi.fn(clubRow);
    const p = weaponPress(ctx, rowOf, none);
    way({}, p);
    expect(rowOf).toHaveBeenLastCalledWith(null);
    p.build(['orc']);
    expect(rowOf).toHaveBeenLastCalledWith('orc');
  });
});

describe('what is chosen', () => {
  const need = (p: Pressed | NoPress) => pressed(p).need;

  it('one, several with a higher slot, a ray each, an area', () => {
    expect(need(weaponPress(ctx, clubRow, none))).toEqual({ kind: 'one' });
    expect(need(spellPress(ctx, BLESS, none))).toEqual({ kind: 'several', max: 3 });
    expect(need(spellPress(ctx, { ...BLESS, slotLevel: 3 }, none))).toEqual({ kind: 'several', max: 5 });
    expect(need(spellPress(ctx, HOLD, none))).toEqual({ kind: 'several', max: 2 });
    expect(need(spellPress(ctx, { ...HOLD, slotLevel: 2 }, none))).toEqual({ kind: 'one' });
    expect(need(spellPress(ctx, RAYS, none))).toEqual({ kind: 'rays', count: 4 });
    expect(need(spellPress(ctx, FIREBALL, none))).toEqual({ kind: 'area', area: { shape: 'sphere', sizeFt: 20 } });
    expect(need(spellPress(ctx, spell('Burning Hands', { range: 'Self (15-foot cone)', saveAbility: 'dexterity', damage: '3d6 fire', area: { shape: 'cone', sizeFt: 15 } }), none))).toMatchObject({ kind: 'area' });
    expect(need(actionPress(gm, breath, none))).toEqual({ kind: 'area', area: { shape: 'cone', sizeFt: 60 } });
    expect(need(actionPress(gm, { name: 'Gaze', description: 'One creature must succeed on a DC 12 Wisdom saving throw or be frightened.' }, none))).toEqual({ kind: 'one' });
    expect(need(actionPress(gm, { name: 'Roar', description: 'Each creature within 30 feet must succeed on a DC 12 Wisdom saving throw or be frightened.' }, none))).toEqual({ kind: 'several', max: TARGETS_MAX });
  });

  it('Twinned Spell: two creatures, an attack once at each', () => {
    const bolt = spellPress(ctx, spell('Fire Bolt', { level: 0, attackType: 'ranged', damage: '1d10 fire' }, { slotLevel: null, casting: { metamagic: ['Twinned Spell'] } }), none);
    expect(need(bolt)).toEqual({ kind: 'several', max: 2, min: 2 });
    expect(requests(bolt, ['orc', 'wolf']).map((r) => r.kind === 'attack' && r.targetTokenId)).toEqual(['orc', 'wolf']);
  });

  it('darts that hit by themselves: one a target, one request; not behind total cover', () => {
    const missile = spell('Magic Missile', { damage: '1d4+1 force', projectiles: 3, projectilesPerSlot: 1 });
    const pressed = spellPress(ctx, missile, none) as Pressed;
    expect(pressed).toMatchObject({ need: { kind: 'rays', count: 3, darts: true }, attack: false, self: false });
    expect(pressed.build(['a', 'b', 'a'])).toMatchObject({ ok: true, requests: [{ kind: 'darts', targetTokenIds: ['a', 'b'], darts: [2, 1] }] });
    expect(pressed.build(['a'])).toMatchObject({ ok: false });
    const behind = spellPress(ctx, missile, () => ({ cover: 'total' })) as Pressed;
    expect(behind.build(['a', 'a', 'a'])).toMatchObject({ ok: false });
  });

  it('the own token for what helps, never for an attack', () => {
    expect([spellPress(ctx, BLESS, none), spellPress(ctx, CURE, none)].map((p) => pressed(p).self)).toEqual([true, true]);
    expect([weaponPress(ctx, clubRow, none), spellPress(ctx, RAYS, none), actionPress(gm, bite, none)].map((p) => pressed(p).self)).toEqual([false, false, false]);
  });

  it('a feature\'s save: a cone is placed, one creature is picked, a sphere about the user asks nothing', () => {
    const feature = { index: 2, name: 'Breath Weapon' };
    expect(need(featurePress(ctx, feature, { shape: 'cone', feet: 15 }))).toEqual({ kind: 'area', area: { shape: 'cone', sizeFt: 15 } });
    expect(need(featurePress(ctx, feature, { shape: 'one', feet: 30 }))).toEqual({ kind: 'one' });
    const about = featurePress(ctx, feature, { shape: 'sphere', feet: 30 });
    expect(need(about)).toBeNull();
    expect(requests(about, [])[0]).not.toHaveProperty('place');
  });
});

describe('the builders', () => {
  it('a mode, cover and a critical hit go with each target\'s own request', () => {
    const at: Record<string, AttackSituation> = { orc: { mode: 'advantage', cover: 'half' }, wolf: { mode: 'disadvantage', autoCrit: true } };
    const [a, b] = requests(spellPress(ctx, { ...RAYS, slotLevel: 2 }, (id) => at[id]), ['orc', 'wolf', 'orc']);
    expect(a).toMatchObject({ roll: { expression: '2d20kh1+7' }, cover: 'half' });
    expect(b).toMatchObject({ roll: { expression: '2d20kl1+7' }, autoCrit: true });
  });

  it('healing and an effect refuse what the server would', () => {
    expect(healRequest(ctx, { expression: '1d8', targets: [] })).toMatchObject({ ok: false });
    expect(healRequest(ctx, { expression: 'a lot', targets: ['pc'] })).toMatchObject({ ok: false });
    expect(healRequest(ctx, { expression: '1d8', targets: ['pc', 'pc'] })).toMatchObject({ ok: false });
    expect(effectRequest(ctx, { ...BLESS, targets: Array.from({ length: TARGETS_MAX + 1 }, (_, i) => `t${i}`) })).toMatchObject({ ok: false });
    expect(effectRequest(ctx, { ...HOLD, targets: ['orc'] })).toMatchObject({ ok: false });
    expect(effectRequest(ctx, { ...spell("Hunter's Mark", {}), targets: ['orc'] })).toMatchObject({ ok: false });
  });

  it('dice added before the roll join the damage; a hit waits only where something is decided at it and there is damage', () => {
    const sneak = { label: 'Sneak Attack', expression: '3d6', type: null };
    const [hit] = requests(weaponPress(ctx, () => ({ attack: club, options: { added: [sneak], stopAfterHit: true } }), none), ['orc']);
    expect(hit).toMatchObject({ damage: { expression: '1d4+2+3d6', parts: [{ type: 'bludgeoning' }, { expression: '3d6', type: 'bludgeoning' }] }, stopAfterHit: true });
    const net = { name: 'Net', attackBonus: 4, range: 5 };
    const [thrown] = requests(weaponPress(ctx, () => ({ attack: net, options: { stopAfterHit: true } }), none), ['orc']);
    expect(thrown).not.toHaveProperty('damage');
    expect(thrown).not.toHaveProperty('stopAfterHit');
  });

  it('decides at the hit for a smite with a slot left or a picked rider that asks what the target is', () => {
    const rider = (more: object, slotLevels: number[] = [], usedThisTurn = false) => ({ name: 'R', rider: more, slotLevels, usedThisTurn }) as unknown as RiderOption;
    const slot = { slot: { fromLevel: 1 } };
    const versus = { versus: { types: ['undead'] } };
    expect(decidedAtHit([rider(slot, [1])])).toBe(true);
    expect(decidedAtHit([rider(slot)])).toBe(false);
    expect(decidedAtHit([rider(slot, [1], true)])).toBe(false);
    expect(decidedAtHit([rider(versus)])).toBe(false);
    expect(decidedAtHit([rider(versus)], ['R'])).toBe(true);
    expect(decidedAtHit([rider({ oncePer: 'turn' })], ['R'])).toBe(false);
  });

  it('puts the turn on what may carry it', () => {
    const turn = { requestId: 'r', bonus: 'unlocked', feature: 'Flurry', haste: true, castFrom: 'feature', spend: false } as const;
    expect(withTurn(requests(weaponPress(ctx, clubRow, none), ['orc'])[0], turn)).toMatchObject(turn);
    const save = withTurn(requests(spellPress(ctx, HOLD, none), ['orc'])[0], turn);
    expect(save).toMatchObject({ requestId: 'r', castFrom: 'feature', spend: false });
    for (const key of ['bonus', 'haste', 'feature']) expect(save).not.toHaveProperty(key);
    const breathed = withTurn(only(featureSaveRequest(ctx, { feature: { index: 0, name: 'Breath Weapon' }, target: 'orc' })), turn);
    expect(breathed).toMatchObject({ feature: { index: 0, name: 'Breath Weapon' }, requestId: 'r' });
    expect(breathed).not.toHaveProperty('castFrom');
  });
});

describe('sending', () => {
  const ok = (n = 1): CombatRequestAck => ({ ok: true, eventId: `e${n}`, groupId: 'g' });
  const club1 = () => weaponPress(ctx, clubRow, (id) => (id === 'walled' ? { cover: 'total' } : undefined));
  const idsOf = (ask: ReturnType<typeof vi.fn>) => ask.mock.calls.map(([r]) => (r as { requestId: string }).requestId);

  it('one id a press: the same for a resend that was not answered, another after an answer or for another target', async () => {
    const lost: CombatRequestAck = { ok: false, error: 'No answer from the server.', local: true };
    const answers = [lost, ok(), lost, ok(), { ok: false, error: 'No action left' } as CombatRequestAck, ok()];
    const ask = vi.fn(async (_r: CombatRequest) => answers.shift()!);
    const send = sendPress({ pressed: club1(), ask });
    for (const target of ['orc', 'orc', 'orc', 'wolf', 'orc', 'orc']) await send([target]);
    const [a, b, c, d, e, f] = idsOf(ask);
    expect(b).toBe(a);
    expect(new Set([a, c, d, e, f]).size).toBe(5);
  });

  it('answered from memory, it says that the earlier use counted, and the next press is a new one', async () => {
    const answers: CombatRequestAck[] = [{ ok: false, error: 'No answer from the server.', local: true }, { ok: true, eventId: 'e1', groupId: null, warning: 'Long range', repeated: true }, ok()];
    const ask = vi.fn(async (_r: CombatRequest) => answers.shift()!);
    const send = sendPress({ pressed: club1(), ask });
    await send(['orc']);
    expect(await send(['orc'])).toMatchObject({ ok: true, warning: 'Your earlier use counted. Long range.' });
    expect(await send(['orc'])).toEqual({ ok: true, eventIds: ['e1'] });
    const [a, b, c] = idsOf(ask);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
  });

  it('a later attack out of range is asked about, and the yes sends it alone, in the group, nothing spent again', async () => {
    const rays = { ...club1(), build: () => ({ ok: true as const, notCarried: [], requests: ['orc', 'goblin'].map((id) => ({ kind: 'attack' as const, mapId: 'map-1', actorTokenId: 'pc', targetTokenId: id, roll: { expression: '1d20+5' }, spell: { name: 'Scorching Ray' } })) }) } as Pressed;
    const answers: CombatRequestAck[] = [{ ok: true, eventId: 'e1', groupId: 'g1' }, { ok: false, error: 'Out of range', anyway: true, range: true }, { ok: true, eventId: 'e2', groupId: 'g1' }];
    const ask = vi.fn(async (_r: CombatRequest) => answers.shift()!);
    const run = vi.fn();
    const cast = { spell: () => ({ name: 'Scorching Ray', spellLevel: 2, slotLevel: 2, ritual: false, spend: true }), run };
    const sent = await sendPress({ pressed: rays, ask, cast, agreed: true })(['orc']);
    expect(sent).toMatchObject({ ok: true, eventIds: ['e1'], ask: { text: 'Out of range', range: true } });
    const held = ask.mock.calls[1][0];
    expect(await (sent.ok && sent.ask!.send({ beyondRange: true }))).toEqual({ ok: true, eventIds: ['e2'] });
    expect(ask).toHaveBeenCalledTimes(3);
    expect(ask.mock.calls[2][0]).toEqual({ ...held, beyondRange: true });
    expect(held).toMatchObject({ targetTokenId: 'goblin', groupId: 'g1', anyway: true });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('says which damage lines of a weapon row were not rolled, after the server\'s own warning', async () => {
    const pressed = weaponPress(ctx, () => ({ attack: { ...club, additionalDamage: [{ label: 'underwater', damageRoll: '1d6', damageType: 'cold' }] } }), () => undefined);
    expect(await sendPress({ pressed, ask: async () => ok() })(['orc'])).toEqual({ ok: true, eventIds: ['e1'], warning: 'Not rolled: 1d6 cold (underwater).' });
    expect(await sendPress({ pressed, ask: async () => ({ ...ok(), warning: 'Long range' }) })(['orc'])).toMatchObject({ warning: 'Long range. Not rolled: 1d6 cold (underwater).' });
  });

  it('an area that holds nobody to be told of waits for no result: the bar says so', async () => {
    const pressed = weaponPress(ctx, () => ({ attack: club }), () => undefined);
    expect(await sendPress({ pressed, ask: async () => ({ ...ok(), nobody: true }) })(['orc'])).toEqual({ ok: true, eventIds: [], warning: 'Nobody you can see is affected.' });
  });

  it('a refusal of another target does not forget the id of the one that was not answered', async () => {
    const answers: CombatRequestAck[] = [{ ok: false, error: 'No answer from the server.', local: true }, { ok: false, error: 'Out of sight' }, ok()];
    const ask = vi.fn(async (_r: CombatRequest) => answers.shift()!);
    const send = sendPress({ pressed: club1(), ask });
    for (const target of ['orc', 'wolf', 'orc']) await send([target]);
    const [a, b, c] = idsOf(ask);
    expect(c).toBe(a);
    expect(b).not.toBe(a);
  });

  it('another weapon that hits meanwhile does not forget it either, the same weapon does', async () => {
    const lost: CombatRequestAck = { ok: false, error: 'No answer from the server.', local: true };
    const answers = [lost, ok(), lost, ok(), ok()];
    const ask = vi.fn(async (_r: CombatRequest) => answers.shift()!);
    const send = sendPress({ pressed: club1(), ask });
    const other = sendPress({ pressed: weaponPress(ctx, () => ({ attack: { ...club, name: 'Dagger' } }), none), ask });
    await send(['orc']); await other(['orc']); await send(['orc']); await send(['wolf']); await send(['orc']);
    const [a, , b, , c] = idsOf(ask);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
  });

  it('what never left is no lost answer, and leaves one that was lost as it is', async () => {
    const offline: CombatRequestAck = { ok: false, error: 'Not connected to server', local: true, unsent: true };
    const answers: CombatRequestAck[] = [offline, { ok: false, error: 'No answer from the server.', local: true }, offline, ok()];
    const ask = vi.fn(async (_r: CombatRequest) => answers.shift()!);
    const send = sendPress({ pressed: club1(), ask });
    expect(await send(['orc'])).toEqual({ ok: false, error: 'Not connected to server', unsent: true });
    expect(await send(['orc'])).toMatchObject({ lost: true });
    expect(await send(['orc'])).toMatchObject({ unsent: true });
    await send(['orc']);
    const [, b, , d] = idsOf(ask);
    expect(d).toBe(b);
    expect(await send(['walled'])).toMatchObject({ unsent: true });
  });

  it('a cast sent again after a lost answer is not asked what it costs: the server may have taken the material', async () => {
    const answers: CombatRequestAck[] = [{ ok: false, error: 'No answer from the server.', local: true }, ok()];
    const ask = vi.fn(async (_r: CombatRequest) => answers.shift()!);
    const problem = vi.fn<() => string | null>().mockReturnValueOnce(null).mockReturnValue('No diamond dust left.');
    const run = vi.fn();
    const send = sendPress({ pressed: pressed(spellPress(ctx, FIREBALL, none)), ask, cast: { spell: () => ({ name: 'Fireball', spellLevel: 3, slotLevel: 3, ritual: false, spend: true }), run, problem } });
    await send([], spot);
    expect(await send([], spot)).toMatchObject({ ok: true });
    expect(new Set(idsOf(ask)).size).toBe(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(await send([], spot)).toEqual({ ok: false, error: 'No diamond dust left.', unsent: true });
  });

  it('a lost answer\'s id is not used for the same press on a later turn', async () => {
    const lost: CombatRequestAck = { ok: false, error: 'No answer from the server.', local: true };
    const answers = [lost, ok()];
    const ask = vi.fn(async (_r: CombatRequest) => answers.shift()!);
    const send = sendPress({ pressed: club1(), ask });
    const { combat } = useGameStore.getState();
    useGameStore.setState({ combat: { ...combat, active: true, round: 1 } });
    await send(['orc']);
    useGameStore.setState({ combat: { ...combat, active: true, round: 2 } });
    await send(['orc']);
    useGameStore.setState({ combat });
    const [a, b] = idsOf(ask);
    expect(b).not.toBe(a);
  });

  it('`anyway` sends the same again with it, under a new id', async () => {
    const answers: CombatRequestAck[] = [{ ok: false, error: 'No bat guano', anyway: true }, ok()];
    const ask = vi.fn(async (_r: CombatRequest) => answers.shift()!);
    const send = sendPress({ pressed: pressed(spellPress(ctx, FIREBALL, none)), ask });
    expect(await send([], spot)).toEqual({ ok: false, error: 'No bat guano', anyway: true });
    expect(await send([], spot, { anyway: true })).toEqual({ ok: true, eventIds: ['e1'] });
    const [first, again] = ask.mock.calls.map(([r]) => r as CombatRequest & { requestId: string });
    expect(again).toEqual({ ...first, requestId: expect.any(String), anyway: true });
    expect(again.requestId).not.toBe(first.requestId);
  });

  it('total cover is said of the target and nothing is sent; what cannot be said at this target falls back to the plain roll', async () => {
    const ask = vi.fn();
    expect(await sendPress({ pressed: club1(), ask })(['walled'])).toEqual({ ok: false, error: TOTAL_COVER, unsent: true });
    const odd = weaponPress(ctx, (id) => ({ attack: id ? { ...club, riders: Array.from({ length: 9 }, (_, i) => ({ name: `R${i}`, effectId: `r${i}`, on: true, type: 'fire' as const, effectName: `R${i}`, damage: { expression: '+1d4', dice: 1, sides: 4, bonus: 0, label: `R${i}` } })) } : club }), none);
    expect(await sendPress({ pressed: odd, ask })(['orc'])).toMatchObject({ ok: false, plain: true });
    expect(ask).not.toHaveBeenCalled();
  });

  it('a cast is spent once, each ray with its own id in the first one\'s group', async () => {
    const cast: CastRequest = { name: 'Scorching Ray', spellLevel: 2, slotLevel: 2, ritual: false, spend: true };
    let n = 0;
    const ask = vi.fn(async (_r: CombatRequest) => ok(++n));
    const run = vi.fn(async () => true);
    const after = vi.fn();
    const send = sendPress({ pressed: pressed(spellPress(ctx, { ...RAYS, slotLevel: 2 }, none)), ask, cast: { spell: () => cast, run }, turn: { spend: true }, after });
    expect(await send(['orc', 'orc', 'wolf'])).toEqual({ ok: true, eventIds: ['e1', 'e2', 'e3'] });
    expect(run).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    const [a, b, c] = idsOf(ask);
    expect([b, c]).toEqual([`${a}:1`, `${a}:2`]);
    expect(ask.mock.calls.map(([r]) => r.kind === 'attack' && r.groupId)).toEqual([undefined, 'g', 'g']);
  });

  it('an event stands though the sheet did not take the cast, by its word or by throwing', async () => {
    const cast: CastRequest = { name: 'Bless', spellLevel: 1, slotLevel: 1, ritual: false, spend: true };
    for (const run of [async () => false, async () => { throw new Error('offline'); }]) {
      const send = sendPress({ pressed: pressed(spellPress(ctx, BLESS, none)), ask: async () => ({ ...ok(), warning: 'Not prepared' }), cast: { spell: () => cast, run } });
      expect(await send(['pc', 'bob'])).toEqual({ ok: true, eventIds: ['e1'], warning: `Not prepared. ${SLOT_BY_HAND}` });
    }
  });
});

const turn = { requestId: 'press-1' };
const built: Record<string, unknown> = {
  weapon: withTurn(requests(weaponPress(ctx, () => ({ attack: club, options: { stopAfterHit: true, added: [{ label: 'Sneak Attack', expression: '3d6', type: null }] } }), () => ({ mode: 'normal', settled: true, cover: 'half' })), ['orc'])[0], { ...turn, bonus: 'unlocked', feature: 'Frenzy', haste: true, spend: true }),
  heal: withTurn(requests(spellPress(ctx, CURE, none), ['pc'])[0], { ...turn, castFrom: 'item' }),
  potion: only(healRequest({ ...ctx, secret: true }, { expression: '2d4+2', targets: ['bob'] })),
  effect: withTurn(requests(spellPress(ctx, BLESS, none), ['pc', 'bob'])[0], { ...turn, anyway: true }),
  hold: withTurn(requests(spellPress(ctx, HOLD, none), ['orc', 'wolf'])[0], turn),
  area: withTurn(requests(spellPress(ctx, FIREBALL, none), [], { ...spot, angle: 7 })[0], turn),
  rays: requests(spellPress(ctx, RAYS, none), ['orc', 'orc', 'wolf', 'orc']).map((r) => withTurn(r, turn)),
  action: requests(actionPress(gm, bite, none), ['pc'])[0],
  breath: requests(actionPress(gm, breath, none), [], { ...spot, shape: 'cone', sizeFt: 60, exact: true })[0],
  featureCone: withTurn(requests(featurePress(ctx, { index: 2, name: 'Breath Weapon' }, { shape: 'line', feet: 30, widthFt: 5 }), [], { ...spot, shape: 'line', widthFt: 5 })[0], { ...turn, spend: true }),
  featureOne: withTurn(requests(featurePress(ctx, { index: 0, name: 'Intimidating Presence' }, { shape: 'one', feet: 30 }), ['orc'])[0], turn),
  featureAbout: withTurn(requests(featurePress(ctx, { index: 1, name: 'Turn Undead' }, { shape: 'sphere', feet: 30 }), [])[0], turn),
};

describe('the requests the backend reads', () => {
  it('are the ones built now (UPDATE_COMBAT_FIXTURES=1 rewrites the file)', () => {
    if (process.env.UPDATE_COMBAT_FIXTURES) writeFileSync(resolve(process.cwd(), 'src/utils/__tests__/fixtures/pressRequests.json'), `${JSON.stringify(built, null, 2)}\n`);
    expect(fixtures).toEqual(JSON.parse(JSON.stringify(built)));
    expect(JSON.stringify(built)).not.toContain(STAND_IN);
  });
});
