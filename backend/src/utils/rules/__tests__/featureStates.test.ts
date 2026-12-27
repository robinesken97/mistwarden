// Added for Mistwarden on 2026-12-25.
/**
 * A feature's timed state (effects/states.ts): off, on by a table effect or by
 * name on the sheet, twice on, ended, together with a Rage; the two SRD
 * examples; and an attacker's modifiers against a target's defenses
 * (effects/res.ts defensesAgainst).
 */
import {
  collectModifiers, conditionImmunities, defendedNpcHit, defensesAgainst, deriveAttacks, hitAfterDefenses, isStateTag, readEffects, SRD_FEATURES, sheetRollReasons,
  stateEffect, statesOn, switchableStates, weaponHitTraits, type Effect, type Modifier, type SourcedModifier,
} from '../effects';
import { effectGivesAura, effectTouchesAura } from '../effects/aura';
import { featureAuras, sheetSenses, sheetStates } from '../effects/evaluate';
import { featureTempHpGrants } from '../effects/featureTempHp';
import { againstFoe, namesFoe, settleStates, whileInState } from '../effects/states';
import { critRangeOf, ridersOf } from '../effects/attacks';
import { reactionOptions } from '../effects/reactions';
import { withSpellDamageMods } from '../effects/spellMods';
import { isRaging, rageEndHint } from '../effects/turn';
import { fifthEditionArmorClassBreakdown, fifthEditionSaveBreakdown } from '../fifthEdition';
import { targetContext, type ContextToken } from '../targetContext';
import { immuneConditions } from '../../sheetConditions';
import { effectSchema, modifierSchema } from '../../../validators/effects';

const scores = (charisma = 16) => ({ strength: { score: 14 }, dexterity: { score: 14 }, constitution: { score: 12 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: charisma } });
const sheet = (extra: Record<string, unknown> = {}) => ({ level: 6, proficiencyBonus: 3, stats: scores(), hp: { current: 20, maximum: 20, temporary: 0 }, ...extra });
const hand = (...names: string[]) => names.map((name, i) => ({ id: `h${i}`, name, until: 'manual' }));

/** A feature of the table's own: +2 to the Armor Class and advantage on Wisdom saves while its stance is on, for 3 rounds. */
const STANCE: Effect = {
  name: 'Test Stance', source: { kind: 'feature', name: 'Test Stance' }, tone: 'beneficial',
  state: { key: 'test-stance', duration: { rounds: 3 }, ends: ['unconscious'] },
  modifiers: [
    { kind: 'bonus', target: 'ac', amount: 2, when: ['state:test-stance'] },
    { kind: 'roll', on: { kind: 'save', ability: 'wis' }, mode: 'adv', when: ['state:test-stance'] },
  ],
};
const withStance = (extra: Record<string, unknown> = {}) => sheet({ featuresAndTraits: [{ name: 'Test Stance', description: '', effects: [STANCE] }], ...extra });
const ON = stateEffect(STANCE)!;
const ac = (data: unknown, ...applied: Effect[]) => fifthEditionArmorClassBreakdown(data, collectModifiers({ sheet: data, applied })).total;

describe('a state that names one creature', () => {
  const FOE: Effect = { name: 'Test Oath', source: { kind: 'feature', name: 'Test Oath' }, state: { key: 'test-oath', duration: { rounds: 10 }, foeWithin: 10 }, modifiers: [] };
  const on = stateEffect(FOE)!;
  const data = sheet({ featuresAndTraits: [{ name: 'Test Oath', description: '', effects: [FOE] }] });
  const reasons = (tags: Record<string, boolean>) => sheetRollReasons(data, { kind: 'attack' }, collectModifiers({ sheet: data, applied: [on] }), tags);

  it('gives advantage on attacks against that one alone', () => {
    expect([namesFoe(on), namesFoe(ON)]).toEqual([true, false]);
    expect(effectSchema.safeParse(FOE).success).toBe(true);
    expect(switchableStates(data)).toEqual([expect.objectContaining({ key: 'test-oath', foeWithin: 10 })]);
    expect(reasons({ vsMarked: true })).toEqual([{ label: 'Test Oath', effect: 'adv' }]);
    expect(reasons({ vsMarked: false })).toEqual([]);
    expect(reasons({})).toEqual([{ label: 'Test Oath', effect: 'adv', conditional: 'against the creature you named' }]);
  });

  it('the target\'s context says so of the creature named, by its token or its character', () => {
    const tok = (id: string, x: number, characterId?: string) => ({ id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token', ...(characterId && { characterId }) }) as unknown as ContextToken;
    const [pc, orc, rival] = [tok('pc', 0, 'c1'), tok('orc', 1), tok('t9', 2, 'c9')];
    const tagged = (target: ContextToken, markTargetId?: string) =>
      targetContext(pc, target, { feetPerSquare: 5, tokens: [pc, orc, rival] }, [{ effect: { ...on, ...(markTargetId && { markTargetId }) }, targetCharacterId: 'c1' }]).tags.includes('vsMarked');
    expect([tagged(orc, 'orc'), tagged(rival, 'orc'), tagged(rival, 'c9'), tagged(orc)]).toEqual([true, false, true, false]);
  });

  /** Two features that name a creature each: one without an advantage of its own, but with a lower critical range and a die against it. */
  const PREY: Effect = {
    name: 'Test Prey', source: { kind: 'feature', name: 'Test Prey' }, state: { key: 'test-prey', duration: { rounds: 10 }, foeWithin: 60, noAdvantage: true },
    modifiers: [
      { kind: 'critRange', min: 19, when: ['state:test-prey', 'vsMarked'] },
      { kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['state:test-prey', 'vsMarked'] },
      { kind: 'rider', rider: { dice: { count: 1, sides: 6 }, onlyMarked: true, when: ['state:test-prey'] } },
    ],
  };
  const both = sheet({ featuresAndTraits: [{ name: 'Test Oath', description: '', effects: [FOE] }, { name: 'Test Prey', description: '', effects: [PREY] }] });
  const prey: Effect = { ...stateEffect(PREY)!, markTargetId: 'orc' };
  const applied = [{ ...on, markTargetId: 'wolf' }, prey];
  const mods = collectModifiers({ sheet: both, applied });

  it('may name one without an advantage: it is still a mark, and is over as its creature falls', () => {
    expect(prey).toMatchObject({ modifiers: [], inState: { key: 'test-prey', foe: true } });
    expect(namesFoe(prey)).toBe(true);
    expect([effectSchema.safeParse(PREY).success, effectSchema.parse(prey)]).toEqual([true, prey]);
    expect(effectSchema.safeParse({ ...PREY, state: { key: 'test-prey', duration: { rounds: 10 }, noAdvantage: true } }).success).toBe(false);
    expect(readEffects([prey])).toEqual([prey]);
  });

  it('two that name a creature each do not share what they give', () => {
    const labels = (id: string) => sheetRollReasons(both, { kind: 'attack' }, againstFoe(mods, [id]), { vsMarked: true }).map((r) => r.label);
    expect([labels('orc'), labels('wolf'), labels('rat')]).toEqual([['Test Prey'], ['Test Oath'], []]);
  });

  it('a critical range against it counts for a spell too, and never without the target', () => {
    const min = (options?: Parameters<typeof critRangeOf>[1]) => critRangeOf(mods, options)?.min;
    expect([min({ against: ['orc'] }), min({ against: ['orc'], spell: true }), min({ against: ['wolf'] }), min()]).toEqual([19, 19, undefined, undefined]);
    const always: SourcedModifier[] = [{ source: { kind: 'feature', name: 'Test Edge' }, effectName: 'Test Edge', modifier: { kind: 'critRange', min: 18 } }];
    expect([critRangeOf(always)?.min, critRangeOf(always, { spell: true })?.min]).toEqual([18, undefined]);
  });

  it('a feature\'s rider against it is on for that one alone', () => {
    const rider = (tokenId?: string) => ridersOf(mods, both, tokenId ? { tokenId } : undefined).map(({ on: isOn, reasonOff, markTargetId }) => [isOn, reasonOff, markTargetId]);
    expect([rider('orc'), rider('wolf'), rider()]).toEqual([[[true, undefined, 'orc']], [[false, 'Off: not the marked target', 'orc']], [[false, 'No target selected', 'orc']]]);
  });

  it('a reaction that waits for the state is for its creature', () => {
    const hook: Effect = { name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'reaction', reaction: { on: 'hit', do: 'miss', marked: true, die: { sides: 6, min: 4 } }, when: ['state:test-prey'] }] };
    const warded = { ...both, featuresAndTraits: [{ name: 'Test Oath', description: '', effects: [FOE] }, { name: 'Test Prey', description: '', effects: [PREY] }, { name: 'Test Ward', description: '', effects: [hook] }] };
    expect(reactionOptions(warded, 'hit', [], collectModifiers({ sheet: warded, applied }))).toMatchObject([{ name: 'Test Ward', foe: 'orc' }]);
    expect(reactionOptions(warded, 'hit', [], collectModifiers({ sheet: warded }))).toEqual([]);
  });
});

describe('a feature with a state of its own', () => {
  it('gives nothing while the state is off', () => {
    expect(ac(withStance())).toBe(12);
    expect(sheetRollReasons(withStance(), { kind: 'save', ability: 'wis' }, collectModifiers({ sheet: withStance() }))).toEqual([]);
  });

  it('is switched on by an ordinary effect on the holder, with the duration and no modifiers of its own', () => {
    expect(ON).toMatchObject({ name: 'Test Stance', modifiers: [], duration: { rounds: 3 }, inState: { key: 'test-stance', ends: ['unconscious'] }, tone: 'beneficial' });
    expect(ON.state).toBeUndefined();
    expect(effectSchema.parse(ON)).toEqual(ON);
    expect(switchableStates(withStance())).toEqual([{ key: 'test-stance', name: 'Test Stance', effect: ON }]);
  });

  it('counts while the effect is on, as a term and a reason named after the feature', () => {
    const data = withStance();
    expect(ac(data, ON)).toBe(14);
    expect(fifthEditionArmorClassBreakdown(data, collectModifiers({ sheet: data, applied: [ON] })).terms).toContainEqual(expect.objectContaining({ label: 'Test Stance', amount: 2 }));
    expect(sheetRollReasons(data, { kind: 'save', ability: 'wis' }, collectModifiers({ sheet: data, applied: [ON] }))).toEqual([{ label: 'Test Stance', effect: 'adv' }]);
  });

  it('is off again once the effect is gone, or switched off', () => {
    expect(ac(withStance(), { ...ON, off: true })).toBe(12);
    expect(ac(withStance({ activeEffects: hand('Something else') }))).toBe(12);
  });

  it('counts once however often it is on', () => {
    expect(ac(withStance({ activeEffects: hand('Test Stance', 'test stance ') }), ON, ON)).toBe(14);
  });

  it('an entry of that name with numbers of its own speaks for itself: the state is not on beside them', () => {
    const own = (extra: Record<string, unknown>) => ac(withStance({ activeEffects: [{ id: 'h', name: 'Test Stance', ...extra }] }));
    expect(own({ modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }] })).toBe(14);
    expect(own({ acBonus: 2 })).toBe(14);
    expect(own({ acBase: 13 })).toBe(15);
    expect(own({ modifiers: [], acBonus: 0 })).toBe(14);
  });

  it('is on by name among the sheet\'s active effects, only where the sheet has the feature', () => {
    expect(ac(withStance({ activeEffects: hand('Test Stance') }))).toBe(14);
    expect(ac(sheet({ activeEffects: hand('Test Stance') }))).toBe(12);
  });

  it('gives nothing to a creature without the feature', () => {
    expect(ac(sheet(), ON)).toBe(12);
  });

  it('is off while its holder is unconscious, by hit points or by the condition; one without that end stays', () => {
    const down = { hp: { current: 0, maximum: 20, temporary: 0 } };
    expect(ac(withStance(down), ON)).toBe(12);
    expect(ac(withStance({ ...down, activeEffects: hand('Test Stance') }))).toBe(12);
    expect(ac(withStance({ conditions: ['unconscious'] }), ON)).toBe(12);
    expect(ac(withStance(down), { ...ON, inState: { key: 'test-stance' } })).toBe(14);
    // A form's hit points are the ones in play.
    expect(ac(withStance({ hp: { current: 0, maximum: 20, temporary: 0, form: { current: 5, maximum: 9 } } }), ON)).toBe(14);
  });

  it('keeps the modifier\'s other conditions', () => {
    const effects = [{ ...STANCE, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2, when: ['state:test-stance', 'noShield'] }] }];
    const shield = { name: 'Shield', equipped: true, armor: { kind: 'shield', base: 2 } };
    const data = (inventory: unknown[]) => sheet({ featuresAndTraits: [{ name: 'Test Stance', description: '', effects }], inventory });
    expect(ac(data([]), ON)).toBe(14);
    expect(ac(data([shield]), ON)).toBe(ac(data([shield])));
  });

  it('asks for every state a modifier names', () => {
    const effects = [{ ...STANCE, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2, when: ['state:test-stance', 'state:rage'] }] }];
    const data = (activeEffects: unknown[]) => sheet({ featuresAndTraits: [{ name: 'Test Stance', description: '', effects }], activeEffects });
    expect(ac(data([]), ON)).toBe(12);
    expect(ac(data(hand('Rage')))).toBe(12);
    expect(ac(data(hand('Rage')), ON)).toBe(14);
  });

  it('until a rest: the effect ends with that rest', () => {
    expect(stateEffect({ ...STANCE, state: { key: 'test-stance', duration: { until: 'short' } } })).toMatchObject({ duration: { until: 'short' }, inState: { key: 'test-stance' } });
    expect(stateEffect({ ...STANCE, state: { key: 'test-stance', duration: { until: 'short' } } })!.hooks).toBeUndefined();
    expect(stateEffect({ ...STANCE, state: undefined })).toBeUndefined();
  });

  it('leaves no state tag to a reader, and works on a creature with no sheet', () => {
    const warded: Effect = { ...STANCE, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance', when: ['state:test-stance'] }] };
    const hit = (...applied: Effect[]) => defendedNpcHit({}, applied, [{ amount: 10, type: 'fire' }]).amount;
    expect(hit(warded)).toBe(10);
    expect(hit(warded, ON)).toBe(5);
    const all = collectModifiers({ sheet: withStance(), applied: [ON] }).flatMap(({ modifier }) => (modifier as { when?: unknown[] }).when ?? []);
    expect(all.filter(isStateTag)).toEqual([]);
  });

  it('survives readEffects, and hostile values give no state', () => {
    expect(readEffects([STANCE, ON])).toEqual([STANCE, ON]);
    const odd = [{ ...ON, inState: 'test-stance' }, { ...ON, inState: { key: 7 } }, { ...ON, inState: null }] as unknown as Effect[];
    expect([...statesOn({ sheet: { activeEffects: [null, 3, { name: {} }], hp: 'x', conditions: 'y' }, applied: odd })]).toEqual([]);
  });
});

describe('the other kinds that wait for a state', () => {
  const when: ['state:test-stance'] = ['state:test-stance'];
  const having = (...modifiers: Modifier[]) => sheet({ featuresAndTraits: [{ name: 'Test Stance', description: '', effects: [{ ...STANCE, modifiers }] }] });
  const mods = (data: unknown, ...applied: Effect[]) => collectModifiers({ sheet: data, applied });

  it('a rider is offered only while the state is on, whether the modifier waits or the rider itself', () => {
    const rider = { dice: { count: 1, sides: 6 }, type: 'fire' as const };
    for (const data of [having({ kind: 'rider', rider, when }), having({ kind: 'rider', rider: { ...rider, when } })]) {
      expect(ridersOf(mods(data), data)).toEqual([]);
      expect(ridersOf(mods(data, ON), data)).toEqual([expect.objectContaining({ name: 'Test Stance', type: 'fire' })]);
    }
  });

  it('an attack row comes and goes with it', () => {
    const data = having({ kind: 'attack', attack: { name: 'Test Claw', abilities: ['str'], die: { count: 1, sides: 6 }, damageType: 'slashing' }, when });
    const names = (...applied: Effect[]) => deriveAttacks(data, mods(data, ...applied)).map((a) => a.name);
    expect(names()).not.toContain('Test Claw');
    expect(names(ON)).toContain('Test Claw');
  });

  it('a sense comes and goes with it', () => {
    const data = having({ kind: 'sense', sense: 'blindsight', feet: 30, when });
    expect(sheetSenses(data).blindsight).toBe(0);
    expect(sheetSenses(data, [ON]).blindsight).toBe(30);
  });

  it('a spell modifier comes and goes with it', () => {
    const data = having({ kind: 'spellMod', mod: { do: 'damage', amount: 3 }, when });
    const roll = (...applied: Effect[]) => withSpellDamageMods([{ expression: '8d6', type: 'fire' }], data, mods(data, ...applied), { level: 3 })[0].expression;
    expect([roll(), roll(ON)]).toEqual(['8d6', '8d6+3']);
  });

  it('temporary hit points on a turn start: only with the state, and never what an effect of the table carries itself', () => {
    const data = having({ kind: 'tempHp', amount: 4, on: 'turnStart', when });
    const grants = (...applied: Effect[]) => featureTempHpGrants(data, 'turnStart', () => 1, applied);
    expect(grants()).toEqual([]);
    expect(grants(ON)).toEqual([{ name: 'Test Stance', amount: 4 }]);
    expect(grants({ ...ON, inState: undefined, modifiers: [{ kind: 'tempHp', amount: 9, on: 'turnStart' }] })).toEqual([]);
  });

  it('an aura comes and goes with it, and the effect that carries the state is known to touch auras', () => {
    const data = having({ kind: 'aura', feet: 10, grants: { resist: ['fire'] }, when });
    expect(featureAuras(mods(data), data)).toEqual([]);
    expect(featureAuras(mods(data, ON), data)).toEqual([expect.objectContaining({ name: 'Test Stance', feet: 10 })]);
    expect([effectGivesAura(ON), effectTouchesAura(ON), effectTouchesAura({ modifiers: [] })]).toEqual([false, true, false]);
  });

  it('a rider block is settled against the sheet\'s states', () => {
    const block = { bonus: 2, when: ['noHeavyArmor' as const, ...when] };
    expect(settleStates(block, sheetStates(withStance()))).toBeUndefined();
    expect(settleStates(block, sheetStates(withStance(), [ON]))).toEqual({ bonus: 2, when: ['noHeavyArmor'] });
    expect(settleStates(block, sheetStates(withStance({ activeEffects: hand('Test Stance') })))).toEqual({ bonus: 2, when: ['noHeavyArmor'] });
  });

  it('leaves every SRD modifier without a state as it is, and stores each as it stands', () => {
    const all = Object.values(SRD_FEATURES).flatMap((f) => f.effects ?? []).flatMap((e) => e.modifiers.map((modifier) => ({ source: e.source, effectName: e.name, modifier })));
    const plain = all.filter(({ modifier }) => !((modifier as { when?: unknown[] }).when ?? []).some(isStateTag));
    expect(plain.length).toBeGreaterThan(100);
    const settled = whileInState(plain, new Set());
    expect(settled).toHaveLength(plain.length);
    settled.forEach((s, i) => expect(s).toBe(plain[i]));
    for (const { modifier } of all) expect(modifierSchema.parse(modifier)).toEqual(modifier);
  });
});

describe('Rage and the state `rage`', () => {
  const barbarian = (activeEffects: unknown[], extra: Record<string, unknown> = {}) => sheet({ classes: [{ name: 'Barbarian', level: 6, subclass: 'Path of the Berserker' }], activeEffects, ...extra });

  it('keeps the Rage of a stored sheet as it was, its resistance once and its hint; a state effect of a minute switches the same on', () => {
    const data = barbarian(hand('Rage'));
    expect(isRaging(data)).toBe(true);
    expect(rageEndHint(data)).toMatch(/^ends now unless/);
    expect(hitAfterDefenses([{ amount: 9, type: 'slashing' }], false, collectModifiers({ sheet: data })).amount).toBe(4);
    const [{ effect, action }] = switchableStates(data);
    expect([effect.duration, action]).toEqual([{ rounds: 10 }, 'bonus']);
    const resists = (sheet: unknown, applied: Effect[] = []) => collectModifiers({ sheet, applied }).filter(({ modifier }) => modifier.kind === 'resist').map(({ modifier }) => modifier);
    const slashing = [{ kind: 'resist', damage: ['bludgeoning', 'piercing', 'slashing'], level: 'resistance' }];
    expect(resists(barbarian([]))).toEqual([]);
    expect(resists(data)).toEqual(slashing);
    expect(resists(barbarian([]), [effect])).toEqual(slashing);
    expect(resists(data, [effect])).toEqual(slashing);
    expect([isRaging(barbarian([]), [effect]), rageEndHint(barbarian([]), [effect])]).toEqual([true, expect.stringMatching(/^ends now unless/)]);
  });

  it.each(['Rage', 'raging', ' RAGE '])('is on with the active effect "%s"', (name) => {
    expect([...statesOn({ sheet: barbarian(hand(name)) })]).toEqual(['rage']);
  });

  it('is not on with a name that only holds the word', () => {
    expect([...statesOn({ sheet: barbarian(hand('Persistent Rage', 'Outrage')) })]).toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([
    ['0 hit points', { hp: { current: 0, maximum: 20, temporary: 0 } }],
    ['the condition unconscious', { conditions: ['unconscious'] }],
  ])('is over at %s: neither the resistance nor Mindless Rage counts, by whatever the rage is on', (_name, down) => {
    const features = { featuresAndTraits: [{ name: 'Mindless Rage', description: '' }] };
    const applied: Effect[] = [{ name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [], inState: { key: 'rage' } }];
    const own = [{ id: 'r', name: 'Rage', modifiers: [{ kind: 'resist', damage: ['slashing'], level: 'resistance' }] }];
    for (const [active, on] of [[hand('Rage'), []], [own, []], [[], applied]] as Array<[unknown[], Effect[]]>) {
      const mods = (extra: Record<string, unknown>) => collectModifiers({ sheet: barbarian(active, { ...features, ...extra }), applied: on });
      expect(conditionImmunities(mods({}))).toHaveLength(2);
      expect(conditionImmunities(mods(down))).toEqual([]);
      expect(hitAfterDefenses([{ amount: 9, type: 'slashing' }], false, mods(down)).amount).toBe(9);
    }
  });

  it('a sheet that keeps no hit points yet is not unconscious', () => {
    expect([...statesOn({ sheet: barbarian(hand('Rage'), { hp: { current: 0, maximum: 0, temporary: 0 } }) })]).toEqual(['rage']);
  });

  it('stands beside another state', () => {
    const data = withStance({ activeEffects: hand('Rage') });
    expect([...statesOn({ sheet: data, applied: [ON] })].sort()).toEqual(['rage', 'test-stance']);
    expect(ac(data, ON)).toBe(14);
    expect(hitAfterDefenses([{ amount: 9, type: 'slashing' }], false, collectModifiers({ sheet: data, applied: [ON] })).amount).toBe(4);
  });

  it('Mindless Rage: not charmed or frightened while raging, both possible otherwise', () => {
    const features = { featuresAndTraits: [{ name: 'Mindless Rage', description: '' }] };
    const immune = (activeEffects: unknown[]) => conditionImmunities(collectModifiers({ sheet: barbarian(activeEffects, features) }));
    expect(immune([])).toEqual([]);
    expect(immune(hand('Rage'))).toEqual([{ condition: 'charmed', sources: ['Mindless Rage'] }, { condition: 'frightened', sources: ['Mindless Rage'] }]);
    // What the server asks before it sets a condition.
    const asked = ['Charmed', 'Frightened', 'Poisoned'];
    expect(immuneConditions(asked, { sheet: barbarian(hand('Rage'), features) }).map((c) => c.condition)).toEqual(['Charmed', 'Frightened']);
    expect(immuneConditions(asked, { sheet: barbarian([], features) })).toEqual([]);
  });
});

describe('Sacred Weapon', () => {
  const paladin = (charisma = 16) => sheet({
    stats: scores(charisma), classes: [{ name: 'Paladin', level: 6, subclass: 'Oath of Devotion' }],
    featuresAndTraits: [{ name: 'Channel Divinity: Sacred Weapon', description: '' }],
    inventory: [{ name: 'Mace', equipped: true }, { name: 'Shortbow', equipped: true }],
  });
  const classes = (level: number, subclass?: string, name = 'Paladin') => [{ name, level, ...(subclass && { subclass }) }];
  // The library's class seed lists the feature as "Channel Divinity" alone (services/classSeed.ts).
  const SEEDED = [{ name: 'Oath Spells', description: '' }, { name: 'Channel Divinity', description: '' }];

  it.each<[string, Record<string, unknown>, number]>([
    ['the seeded name', { classes: classes(3, 'Oath of Devotion'), featuresAndTraits: SEEDED }, 1],
    ['the oath in other letters, nothing listed', { classes: classes(3, ' oath of devotion ') }, 1],
    ['the oath and its own name listed: once', { classes: classes(3, 'Oath of Devotion'), featuresAndTraits: [...SEEDED, { name: 'Channel Divinity: Sacred Weapon', description: '' }] }, 1],
    ['its own name listed alone', { featuresAndTraits: [{ name: 'Channel Divinity: Sacred Weapon', description: '' }] }, 1],
    ['2nd level', { classes: classes(2, 'Oath of Devotion'), featuresAndTraits: SEEDED }, 0],
    ['another oath', { classes: classes(9, 'Test Oath'), featuresAndTraits: SEEDED }, 0],
    ['no oath', { classes: classes(9), featuresAndTraits: SEEDED }, 0],
    ['the oath on another class', { classes: [...classes(9, 'Oath of Devotion', 'Cleric'), ...classes(5)] }, 0],
  ])('counts for a sheet with %s', (_name, extra, times) => {
    const data = { ...paladin(), classes: undefined, featuresAndTraits: [], ...extra };
    expect(switchableStates(data).map((s) => s.key)).toEqual(Array(times).fill('sacred-weapon'));
    const terms = attack(data, 'Mace', stateEffect(SRD_FEATURES['subclass:oath of devotion:channel divinity: sacred weapon'].effects![0])!).toHit.terms;
    expect(terms.filter((t) => t.label === 'Sacred Weapon')).toHaveLength(times);
  });

  const attack = (data: unknown, name: string, ...applied: Effect[]) => deriveAttacks(data, collectModifiers({ sheet: data, applied })).find((a) => a.name === name)!;

  it('is a state of one minute the sheet can switch on', () => {
    expect(switchableStates(paladin())).toEqual([expect.objectContaining({ key: 'sacred-weapon', name: 'Sacred Weapon', effect: expect.objectContaining({ duration: { rounds: 10 } }) })]);
  });

  it.each([[16, 3], [10, 1], [6, 1]])('Charisma %d: +%d to weapon attack rolls, nothing to damage, only while it is on', (charisma, bonus) => {
    const data = paladin(charisma);
    const [{ effect }] = switchableStates(data);
    for (const name of ['Mace', 'Shortbow']) {
      const [off, on] = [attack(data, name), attack(data, name, effect)];
      expect(on.attackBonus - off.attackBonus).toBe(bonus);
      expect(on.toHit.terms).toContainEqual(expect.objectContaining({ label: 'Sacred Weapon', amount: bonus }));
      expect(on.damageRoll).toBe(off.damageRoll);
    }
    expect(fifthEditionSaveBreakdown(data, 'wisdom', collectModifiers({ sheet: data, applied: [effect] })).total).toBe(fifthEditionSaveBreakdown(data, 'wisdom').total);
  });
});

describe('an attacker\'s modifiers against the target\'s defenses', () => {
  const mod = (modifier: Modifier, name = 'Test Ward'): SourcedModifier => ({ source: { kind: 'feature', name }, effectName: name, modifier });
  const resist = (level: 'resistance' | 'immunity' | 'vulnerability', ...damage: Array<'fire' | 'cold' | 'slashing'>) => mod({ kind: 'resist', damage, level });
  const ignores = (...damage: Array<'fire' | 'cold'>) => mod({ kind: 'defensePierce', damage, pierce: 'ignoreResistance' }, 'Test Focus');
  const lowers = (...damage: Array<'fire' | 'cold'>) => mod({ kind: 'defensePierce', damage, pierce: 'immunityAsResistance' }, 'Test Focus');
  const fire = (attacker: SourcedModifier[], target: SourcedModifier[]) => hitAfterDefenses([{ amount: 11, type: 'fire' }], true, defensesAgainst(attacker, target)).amount;

  it.each<[string, SourcedModifier[], SourcedModifier[], number]>([
    ['resistance, nothing to pierce it', [], [resist('resistance', 'fire')], 5],
    ['resistance ignored', [ignores('fire')], [resist('resistance', 'fire')], 11],
    ['resistance of another type ignored', [ignores('cold')], [resist('resistance', 'fire')], 5],
    ['ignoring resistance does nothing to an immunity', [ignores('fire')], [resist('immunity', 'fire')], 0],
    ['immunity counts as a resistance', [lowers('fire')], [resist('immunity', 'fire')], 5],
    ['immunity to another type stays', [lowers('cold')], [resist('immunity', 'fire')], 0],
    ['a resistance stays one where only immunity is lowered', [lowers('fire')], [resist('resistance', 'fire')], 5],
    ['immunity and resistance, immunity lowered: halved once', [lowers('fire')], [resist('immunity', 'fire'), resist('resistance', 'fire')], 5],
    ['both blocks against an immunity: halved', [ignores('fire'), lowers('fire')], [resist('immunity', 'fire')], 5],
    ['vulnerability stays', [ignores('fire'), lowers('fire')], [resist('vulnerability', 'fire')], 22],
    ['resistance ignored beside a vulnerability', [ignores('fire')], [resist('resistance', 'fire'), resist('vulnerability', 'fire')], 22],
    ['twice the same block is once', [ignores('fire'), ignores('fire')], [resist('resistance', 'fire')], 11],
  ])('%s', (_name, attacker, target, damage) => {
    expect(fire(attacker, target)).toBe(damage);
  });

  it('judges each type of one defense, and of one hit, on its own', () => {
    const target = [resist('resistance', 'fire', 'cold', 'slashing'), resist('immunity', 'cold')];
    const { amount, parts } = hitAfterDefenses([{ amount: 10, type: 'fire' }, { amount: 10, type: 'cold' }, { amount: 10, type: 'slashing' }], true, defensesAgainst([ignores('fire'), lowers('cold')], target));
    expect(parts.map((p) => p.amount)).toEqual([10, 5, 5]);
    expect(amount).toBe(20);
  });

  it('keeps what a defense holds against, every other modifier, and the lists it was given', () => {
    const silver = mod({ kind: 'resist', damage: ['slashing', 'fire'], level: 'immunity', nonmagical: true, except: 'silvered' });
    const other = mod({ kind: 'conditionImmunity', conditions: ['charmed'] });
    const target = [silver, other];
    const before = JSON.stringify(target);
    const out = defensesAgainst([lowers('fire')], target);
    expect(out).toEqual([
      { ...silver, modifier: { ...silver.modifier, damage: ['slashing'] } }, { ...silver, modifier: { ...silver.modifier, damage: ['fire'], level: 'resistance' } }, other,
    ]);
    expect(JSON.stringify(target)).toBe(before);
    expect(hitAfterDefenses([{ amount: 8, type: 'fire' }], weaponHitTraits('Silvered Longsword'), out).amount).toBe(8);
  });

  it('can wait for a state of the attacker', () => {
    const effects: Effect[] = [{ ...STANCE, modifiers: [{ kind: 'defensePierce', damage: ['fire'], pierce: 'ignoreResistance', when: ['state:test-stance'] }] }];
    const data = sheet({ featuresAndTraits: [{ name: 'Test Stance', description: '', effects }] });
    expect(fire(collectModifiers({ sheet: data }), [resist('resistance', 'fire')])).toBe(5);
    expect(fire(collectModifiers({ sheet: data, applied: [ON] }), [resist('resistance', 'fire')])).toBe(11);
  });
});
