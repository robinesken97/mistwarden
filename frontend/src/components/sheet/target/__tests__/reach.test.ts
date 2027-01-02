// Added for Mistwarden on 2026-12-25.
/** Reach, mode and cover of a target, worked out only from the creatures handed in as drawn for the viewer. */
import { attackLine, weaponRoll } from '@/components/sheet/tab-sheet/fight/model';
import type { Modifier } from '@/utils/rules/effects/model';
import { describe, expect, it } from 'vitest';
import type { RollTable } from '@/components/character-sheets/RollTarget';
import type { Token } from '@/types';
import { collectModifiers } from '@/utils/rules/effects/evaluate';
import type { AttackReach } from '@/utils/rules/effects';
import type { Effect } from '@/utils/rules/effects/model';
import { OPTIONAL_RULE_DEFAULTS } from '@/utils/rules/optionalRules';
import { actionAoE, actionArea, actionReach, inReach, judgeTarget, reachFtOf, reachOfAll, spellReach, type JudgeInput, type OwnRoll } from '../reach';

const token = (id: string, x: number, more: object = {}): Token => ({
  id, name: id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token', type: 'npc', disposition: 'hostile', controlledBy: null, ...more,
}) as unknown as Token;
const pc = token('pc', 0, { type: 'player', disposition: 'friendly', controlledBy: 'alice' });
const table = (tokens: Token[], more: Partial<RollTable> = {}): RollTable => ({ attacker: pc, map: { feetPerSquare: 5, gridType: 'square', width: 5000, height: 500, gridSize: 50, tokens: [pc, ...tokens] }, effects: [], ...more });
const auto = { conditionsOnRolls: 'auto' };
const bow: AttackReach = { range: { normal: 80, long: 320 } };
const spear: AttackReach = { reach: 5, range: { normal: 20, long: 60 } };
const judge = (t: RollTable, id: string, input: Partial<JudgeInput> = {}) => judgeTarget(t, id, { reach: bow, automation: auto, ...input })!;

describe('reach', () => {
  it('melee, thrown, ranged, unknown', () => {
    expect([{ reach: 10 }, spear, bow, null].map(reachFtOf)).toEqual([{ near: 10 }, { near: 20, far: 60 }, { near: 80, far: 320 }, null]);
    expect([5, 20, 60, 65].map((ft) => inReach(ft, spear))).toEqual(['in', 'in', 'long', 'out']);
    expect(inReach(5, null)).toBeNull();
  });

  it('a spell\'s range in the library\'s words', () => {
    expect(['Touch', '60 feet', '1 mile', 'Self', 'Self (15-foot cone)', 'Sight', null].map((r) => spellReach(r)))
      .toEqual([{ reach: 5 }, { range: { normal: 60, long: 60 } }, { range: { normal: 5280, long: 5280 } }, 'self', 'self', null, null]);
    expect(spellReach('Touch', true)).toEqual({ range: { normal: 30, long: 30 } });
    expect(spellReach('Sight', true)).toBeNull();
  });

  it('a creature\'s action: its reach, its range, its one area', () => {
    expect(actionReach('Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target.')).toEqual(spear);
    expect(actionReach('The dragon makes three attacks.')).toBeNull();
    expect(actionArea('exhales lightning in a 100-foot line that is 10 feet wide.')).toEqual({ shape: 'line', sizeFt: 100, widthFt: 10 });
    expect(actionArea('a 20-foot-radius sphere')).toEqual({ shape: 'sphere', sizeFt: 20 });
    expect(actionArea('a 20-foot-radius, 40-foot-high cylinder centered on a point')).toEqual({ shape: 'cylinder', sizeFt: 20 });
    expect(actionArea('a 40-foot-high, 10-foot-radius cylinder')).toEqual({ shape: 'cylinder', sizeFt: 10 });
    expect(actionArea('a 15-foot cone or a 30-foot line')).toBeNull();
  });

  it('a creature\'s Place area: the shape its text names, in its damage type\'s colour, with no dice of its own', () => {
    expect(actionAoE('Fire Breath', 'exhales fire in a 30-foot cone. DC 17 Dexterity saving throw, taking 56 (16d6) fire damage.')).toEqual({
      config: { shape: 'cone', sizeFt: 30 }, element: 'fire', label: 'Fire Breath', spellId: null, difficult: false,
      zone: { rounds: null, damage: null, damageType: null, saveAbility: null },
    });
    expect(actionAoE('Cloud', 'a 20-foot-radius sphere of fog')?.element).toBe('none');
    expect(actionAoE('Bite', 'Melee Weapon Attack: +4 to hit, reach 5 ft.')).toBeNull();
  });

  it('every drawn creature for the map\'s rings, the actor and objects left out', () => {
    expect([...reachOfAll(table([token('near', 1), token('far', 100), token('crate', 1, { type: 'object' })]), bow)]).toEqual([['near', 'in'], ['far', 'out']]);
  });
});

describe('the mode', () => {
  it('gives advantage against the creature a state names, and says nothing of it against another', () => {
    const effect: Effect = { name: 'Test Oath', source: { kind: 'feature', name: 'Test Oath' }, inState: { key: 'test-oath' }, markTargetId: 'orc', modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['vsMarked'] }] };
    const own = { sheet: {}, mods: collectModifiers({ sheet: {}, applied: [effect] }) } as unknown as OwnRoll;
    const against = (id: string) => judge(table([token('orc', 5), token('wolf', 6)], { effects: [{ effect, targetTokenId: 'pc' }] }), id, { own });
    expect([against('orc').mode, against('wolf').mode]).toEqual(['advantage', 'normal']);
    expect(against('wolf').reasons).toEqual([]);
  });

  it('two states that name a creature each count against their own alone', () => {
    const named = (name: string, foe: string, mode: 'adv' | 'dis'): Effect => ({ name, source: { kind: 'feature', name }, inState: { key: name.toLowerCase() }, markTargetId: foe, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode, when: ['vsMarked'] }] });
    const effects = [named('Oath', 'orc', 'adv'), named('Dread', 'wolf', 'dis')];
    const own = { sheet: {}, mods: collectModifiers({ sheet: {}, applied: effects }) } as unknown as OwnRoll;
    const against = (id: string) => judge(table([token('orc', 5), token('wolf', 6)], { effects: effects.map((effect) => ({ effect, targetTokenId: 'pc' })) }), id, { own }).mode;
    expect([against('orc'), against('wolf')]).toEqual(['advantage', 'disadvantage']);
  });

  it('gives advantage against a creature whose first turn is still to come', () => {
    const effect: Effect = { name: 'Test Ambush', source: { kind: 'feature', name: 'Test Ambush' }, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['vsNotActed'] }] };
    const own = { sheet: {}, mods: collectModifiers({ sheet: {}, applied: [effect] }) } as unknown as OwnRoll;
    const t = table([token('orc', 5), token('wolf', 6)]);
    const fight = { active: true, round: 1, currentTokenId: 'pc', combatants: ['wolf', 'pc', 'orc'].map((tokenId) => ({ tokenId })) };
    const against = (id: string, now: object = {}) => judge({ ...t, map: { ...t.map, fight: { ...fight, ...now } } }, id, { own });
    expect([against('orc').mode, against('wolf').mode, against('orc', { round: 2 }).mode]).toEqual(['advantage', 'normal', 'normal']);
    expect(against('wolf').reasons).toEqual([]);
  });

  it('gives advantage against a hurt creature, and says "if" where its hit points are not sent', () => {
    const effect: Effect = { name: 'Test Hunt', source: { kind: 'feature', name: 'Test Hunt' }, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['vsHurt'] }] };
    const own = { sheet: {}, mods: collectModifiers({ sheet: {}, applied: [effect] }) } as unknown as OwnRoll;
    const against = (hp?: object) => judge(table([{ ...token('orc', 5), hp } as never]), 'orc', { own });
    expect([against({ current: 3, max: 9 }).mode, against({ current: 9, max: 9 }).mode, against().mode]).toEqual(['advantage', 'normal', 'normal']);
    expect([against({ current: 9, max: 9 }).reasons, against().reasons]).toEqual([[], [expect.objectContaining({ label: 'Test Hunt', conditional: 'against a creature that misses hit points' })]]);
  });

  it('gives advantage to a melee attack alone where the next one has it, and beside a double that flanks', () => {
    const own = (when: 'byMelee' | 'withMarked', inState?: Effect['inState']) => {
      const effect: Effect = { name: 'Test Step', source: { kind: 'feature', name: 'Test Step' }, ...(inState && { inState, markTargetId: 'double' }), modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: [when] }] };
      return { own: { sheet: {}, mods: collectModifiers({ sheet: {}, applied: [effect] }) } as unknown as OwnRoll, effects: [{ effect, targetTokenId: 'pc' }] };
    };
    const step = own('byMelee');
    expect([judge(table([token('orc', 5)]), 'orc', { own: step.own, reach: { reach: 5 } }).mode, judge(table([token('orc', 5)]), 'orc', { own: step.own, reach: bow }).mode]).toEqual(['advantage', 'normal']);
    const flank = own('withMarked', { key: 'test-double', foe: true });
    const beside = (x: number) => judge(table([token('orc', 1), token('double', x, { disposition: 'friendly' })], { effects: flank.effects }), 'orc', { own: flank.own, reach: { reach: 5 } });
    expect([beside(2).mode, beside(12).mode, beside(12).reasons]).toEqual(['advantage', 'normal', []]);
  });

  it('counts the conditions of both, long range, and a hostile beside a ranged attacker', () => {
    expect(judge(table([token('orc', 5, { conditions: ['Restrained'] })]), 'orc')).toMatchObject({ mode: 'advantage', situation: { mode: 'advantage' } });
    expect(judge(table([token('orc', 30)]), 'orc')).toMatchObject({ reach: 'long', mode: 'disadvantage' });
    expect(judge(table([token('orc', 5), token('wolf', 1)]), 'orc').mode).toBe('disadvantage');
  });

  it('says that the d20 stands where the two cancelled, or where it was picked by hand', () => {
    const both = table([token('orc', 5, { conditions: ['Restrained'] }), token('wolf', 1)]);
    expect(judge(both, 'orc').situation).toMatchObject({ mode: 'normal', settled: true });
    expect(judge(both, 'orc', { picked: 'advantage' }).situation).toMatchObject({ mode: 'advantage', settled: true });
    expect(judge(table([token('orc', 5)]), 'orc').situation).toEqual({ mode: 'normal' });
  });

  it('says what of the mode is the attacker\'s own, for an attack repeated against another creature', () => {
    const own = { sheet: {}, mods: [], conditions: ['Poisoned'] };
    const [restrained, plain] = [token('orc', 1, { conditions: ['Restrained'] }), token('orc', 1)];
    const ownOf = (t: Token, more: Partial<JudgeInput> = {}) => judge(table([t]), 'orc', { reach: { reach: 5 }, ...more }).situation.own;
    // All of it the target's; all of it the attacker's; one of each.
    expect([ownOf(restrained), ownOf(plain, { own }), ownOf(restrained, { own })]).toEqual([{}, { dis: true }, { dis: true }]);
    // The attacker's token shows the condition too.
    expect(judge({ ...table([plain]), attacker: { ...pc, conditions: ['Restrained'] } as Token }, 'orc', { reach: { reach: 5 } }).situation).toEqual({ mode: 'disadvantage', own: { dis: true } });
    // A plain d20, a mode picked by hand, and a campaign that does not count conditions send none.
    expect([ownOf(plain), ownOf(restrained, { picked: 'advantage' }), ownOf(restrained, { automation: { conditionsOnRolls: 'suggest' } })]).toEqual([undefined, undefined, undefined]);
  });

  it('only suggests, or only tells, where the campaign says so', () => {
    const t = table([token('orc', 5, { conditions: ['Restrained'] })]);
    expect(judge(t, 'orc', { automation: { conditionsOnRolls: 'suggest' } })).toMatchObject({ mode: 'normal', highlight: 'advantage' });
    expect(judge(t, 'orc', { automation: { conditionsOnRolls: 'manual' } })).toMatchObject({ mode: 'normal', highlight: null });
  });

  it('leaves out what the server adds: a stat block\'s trait, a fear whose source it looks for', () => {
    const wolf = token('dire', 0, { conditions: ['Frightened'], statBlock: { traits: [{ name: 'Pack Tactics', description: '' }] } as never });
    const t = { ...table([token('ally', 2), token('hero', 1, { disposition: 'friendly', type: 'player' })]), attacker: wolf };
    expect(judge(t, 'hero', { reach: { reach: 5 } }).situation).toEqual({ mode: 'normal' });
  });

  it('counts what the attacker\'s sheet gives', () => {
    const own = { sheet: {}, mods: [], conditions: ['Poisoned'], exhaustion: 2 };
    expect(judge(table([token('orc', 5)]), 'orc', { own }).mode).toBe('disadvantage');
    expect(judge(table([token('orc', 5)]), 'orc', { own: { ...own, conditions: [], rules: { exhaustion: '2024-stacking' } } }).situation).toEqual({ mode: 'normal', modifier: -4 });
  });

  it('a thrown weapon beyond its reach, a hit on a paralyzed creature beside the attacker', () => {
    expect(judge(table([token('orc', 3)]), 'orc', { reach: spear }).situation).toMatchObject({ thrownRange: 20 });
    expect(judge(table([token('orc', 1)]), 'orc', { reach: spear }).situation).not.toHaveProperty('thrownRange');
    expect(judge(table([token('orc', 1, { conditions: ['Paralyzed'] })]), 'orc', { reach: { reach: 5 } }).situation).toMatchObject({ autoCrit: true });
  });
});

describe('an opportunity attack on a mover past the reach', () => {
  const rules = { ...OPTIONAL_RULE_DEFAULTS, cover: true };
  it('counts neither cover nor the darkness where the mover stands now', () => {
    const t = table([token('orc', 3)], { optionalRules: rules });
    // Map pixels run down from the top: the tokens' row y 0 of 500 squares lies at the bottom.
    t.map.wallSegments = [{ x1: 100, y1: 24800, x2: 100, y2: 25100, type: 'wall' }];
    const dark = { id: 'd', shape: 'sphere', anchorX: 175, anchorY: 24975, angle: 0, sizeFt: 5, widthFt: null, exact: false, effect: 'magicalDarkness', audience: 'ALL' };
    const around = { areas: [dark], weapon: null } as never;
    const now = judge(t, 'orc', { reach: null, around });
    expect(now).toMatchObject({ blocked: true, situation: { cover: 'total' } });
    expect(now.reasons.map((r) => r.label)).toContain('Target unseen');
    const before = judge(t, 'orc', { reach: null, around, passed: true });
    expect(before).toMatchObject({ blocked: false, mode: 'normal', reasons: [] });
    expect(before.situation).toEqual({ mode: 'normal' });
  });

  it('keeps the darkness that lies on the attacker: unseen in it, it keeps that advantage', () => {
    const own = { id: 'd', shape: 'sphere', anchorX: 25, anchorY: 24975, angle: 0, sizeFt: 5, widthFt: null, exact: false, effect: 'magicalDarkness', audience: 'ALL' };
    const before = judge(table([token('orc', 3)], { optionalRules: rules }), 'orc', { reach: null, around: { areas: [own], weapon: null } as never, passed: true });
    expect(before.reasons.map((r) => r.label)).toContain('Unseen by the target');
  });
});

describe('hidden information', () => {
  const optionalRules = { ...OPTIONAL_RULE_DEFAULTS, cover: true, flanking: true };

  it('a creature that is not handed in as drawn changes nothing, and is no target', () => {
    const orc = token('orc', 5);
    const fogged = [token('lurker', 1), token('between', 3, { size: { width: 1, height: 1 } })];
    const seen = judge(table([orc], { optionalRules }), 'orc');
    expect(judge(table([orc, ...fogged], { optionalRules }), 'orc')).not.toEqual(seen);
    expect(seen).toMatchObject({ mode: 'normal', reasons: [], situation: { cover: 'none' } });
    expect(judgeTarget(table([orc]), 'lurker', { reach: bow })).toBeNull();
    expect(reachOfAll(table([orc]), bow).has('lurker')).toBe(false);
  });

  it('says of no target how far it is', () => {
    const far = judge(table([token('', 100)].map((t) => ({ ...t, id: 'masked', obscured: true }))), 'masked');
    expect(far.reach).toBe('out');
    expect(JSON.stringify(far)).not.toMatch(/500|distance/i);
  });
});

describe('a longer melee reach', () => {
  const mods = (modifier: Modifier) => [{ source: { kind: 'feature' as const, name: 'Test Arms' }, effectName: 'Test Arms', modifier }];
  const reachOf = (range: number, modifier: Modifier, ownTurn: boolean) => weaponRoll({ range, properties: range > 10 ? ['range 80/320'] : [] }, undefined, mods(modifier), ownTurn).attrs;
  it('is added to a melee attack, on the own turn alone where the block says so, and to no shot', () => {
    expect(reachOf(10, { kind: 'reach', feet: 5 }, false).reach).toBe(15);
    expect([true, false].map((own) => reachOf(5, { kind: 'reach', feet: 5, ownTurn: true }, own).reach)).toEqual([10, 5]);
    expect(reachOf(80, { kind: 'reach', feet: 5 }, true)).toMatchObject({ range: { normal: 80, long: 320 } });
    expect(attackLine({ range: 5, properties: [] }, 5)).toEqual(['Melee 10 ft']);
  });
});
