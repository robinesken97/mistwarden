// Added for Mistwarden on 2026-12-26.
/** Blocks that wait on what a creature wears and holds: the sheet tags for them, and a bonus attack settled by them. */
import { attackNotes, deriveAttacks } from '../effects/attacks';
import { isHurt, appliesOnTarget, targetContext, type ContextEffect, type ContextToken } from '../targetContext';
import { bonusActionMoves, bonusHooks } from '../effects/bonusAttacks';
import { collectModifiers, grantedProficiencyTerms, sheetRollReasons, sheetTags } from '../effects/evaluate';
import type { Effect, Modifier } from '../effects/model';
import { attackSpellRange, spellRangeOf } from '../effects/spellMods';
import { fifthEditionArmorClassBreakdown, fifthEditionCustomSkillBonus, fifthEditionShieldBonus, readDamageRider, srdRider } from '../fifthEdition';
import { defensesAgainst, hitAfterDefenses, leastDamageDie } from '../effects/res';
import { rollDice } from '../../dice-parser';
import { damageRiderSchema } from '../../../validators/game-systems/featureEntry.schema';
import { modifierSchema } from '../../../validators/effects';

const shield = { name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } };
const plate = { name: 'Plate', quantity: 1, equipped: true, armor: { kind: 'heavy', base: 18 } };
const weapon = (name: string, more = {}) => ({ name, quantity: 1, equipped: true, ...more });
const sheet = (inventory: unknown[], ...modifiers: Modifier[]) => ({
  stats: { strength: { score: 16 }, dexterity: { score: 16 } }, inventory,
  featuresAndTraits: [{ name: 'Test Drill', description: '', effects: [{ name: 'Test Drill', source: { kind: 'feature', name: 'Test Drill' }, modifiers }] }],
});

describe('sheet tags', () => {
  it('know a shield, heavy armor and a melee weapon in each hand', () => {
    expect(sheetTags(sheet([shield, plate]))).toMatchObject({ holdingShield: true, wearingHeavyArmor: true, meleeWeaponEachHand: false });
    expect(sheetTags(sheet([]))).toMatchObject({ holdingShield: false, wearingHeavyArmor: false });
    const each = (...rows: unknown[]) => sheetTags(sheet(rows)).meleeWeaponEachHand;
    expect(each(weapon('Longsword'), weapon('Battleaxe'))).toBe(true);
    expect(each(weapon('Longsword', { quantity: 2, hand: 'each' }))).toBe(true);
    expect(each(weapon('Longsword'))).toBe(false);
    expect(each(weapon('Longsword'), weapon('Hand crossbow'))).toBe(false);
    expect(each(weapon('Longsword', { hands: 2 }), weapon('Dagger'))).toBe(false);
  });

  it('give the shield with its magic', () => {
    expect(fifthEditionShieldBonus(sheet([]))).toBe(0);
    expect(fifthEditionShieldBonus(sheet([plate, { ...shield, name: 'Shield +1' }]))).toBe(3);
    expect(fifthEditionShieldBonus(sheet([{ ...shield, equipped: false }]))).toBe(0);
  });
});

it('a bonus shove that waits for a shield is there with one alone', () => {
  const shove: Modifier = { kind: 'bonusAttack', hook: { on: 'attackAction', unlock: { do: 'shove' } }, when: ['holdingShield'] };
  const hooks = (inventory: unknown[]) => bonusHooks(collectModifiers({ sheet: sheet(inventory, shove) })).length;
  expect(hooks([shield])).toBe(1);
  expect(hooks([plate])).toBe(0);
});

describe('a way past a resistance, by the type picked', () => {
  const past = { name: 'Test Focus', source: { kind: 'feature' as const, name: 'Test Focus' }, modifiers: [{ kind: 'defensePierce' as const, damage: [], pierce: 'ignoreResistance' as const, ofPick: true as const, spell: true as const, leastDie: 2 }] };
  const caster = (...names: string[]) => collectModifiers({ sheet: { featuresAndTraits: names.map((name) => ({ name, description: '', effects: [past] })) } });
  const resists = collectModifiers({ applied: [{ name: 'Ward', source: { kind: 'manual', name: 'Ward' }, modifiers: [{ kind: 'resist', damage: ['fire', 'cold', 'acid'], level: 'resistance' }] }] });
  const taken = (by: ReturnType<typeof caster>, type: 'fire' | 'cold' | 'acid', spell = true) => hitAfterDefenses([{ amount: 10, type }], { magical: true, spell }, defensesAgainst(by, resists, { spell })).amount;

  it('counts each time it was taken, for spells alone', () => {
    const both = caster('Test Focus (Fire)', 'Test Focus (Cold)');
    expect([taken(both, 'fire'), taken(both, 'cold'), taken(both, 'acid'), taken(both, 'fire', false)]).toEqual([10, 10, 5, 5]);
    expect(taken(caster('Test Focus'), 'fire')).toBe(5);
    expect(leastDamageDie(both, 'cold')).toEqual({ value: 2, reason: 'Test Focus' });
    expect(leastDamageDie(both, 'acid')).toBeNull();
  });

  it('raises a die to its least, after a reroll, and lists it', () => {
    const roll = rollDice('2d6+1d4+1', () => 0, undefined, ({ term }) => (term === 0 ? { value: 2, reason: 'Test Focus' } : null));
    expect(roll.total).toBe(6);
    expect(roll.rolls[0].rerolls).toEqual([0, 1].map((index) => ({ index, from: 1, to: 2, reason: 'Test Focus' })));
  });
});

it('armor takes its number once off a nonmagical weapon hit, before the resistances', () => {
  const less: Modifier = { kind: 'weaponHitReduce', amount: 3, damage: ['bludgeoning', 'piercing', 'slashing'], when: ['wearingHeavyArmor'] };
  const taken = (inventory: unknown[], hit: object, ...more: Modifier[]) => hitAfterDefenses([{ amount: 9, type: 'slashing' }, { amount: 2, type: 'piercing' }, { amount: 5, type: 'fire' }], hit, collectModifiers({ sheet: sheet(inventory, less, ...more) }));
  expect(taken([plate], { attack: true }).amount).toBe(13);
  expect(taken([plate], { attack: true }, { kind: 'resist', damage: ['slashing'], level: 'resistance' }).amount).toBe(9);
  expect(taken([plate], { attack: true }).parts[1]).toMatchObject({ type: 'piercing', from: 2, amount: 0, level: null, sources: ['Test Drill'] });
  for (const hit of [{}, { attack: true, magical: true }, { attack: false }]) expect(taken([plate], hit).amount).toBe(16);
  expect(taken([shield], { attack: true }).amount).toBe(16);
});

it('medium armor counts more Dexterity and is quiet, other armor is as it was', () => {
  const eased: Modifier = { kind: 'mediumArmor', dexCap: 3, quiet: true };
  const half = { name: 'Half Plate', quantity: 1, equipped: true, armor: { kind: 'medium', base: 15, stealthDisadvantage: true } };
  const loud = { ...plate, armor: { ...plate.armor, stealthDisadvantage: true } };
  const read = (row: unknown, ...mods: Modifier[]) => {
    const data = sheet([row], ...mods);
    return [fifthEditionArmorClassBreakdown(data).total, collectModifiers({ sheet: data }).filter((m) => m.source.kind === 'item' && m.modifier.kind === 'roll').length];
  };
  expect(read(half)).toEqual([17, 1]);
  expect(read(half, eased)).toEqual([18, 0]);
  expect(read(loud, eased)).toEqual([18, 1]);
});

it('the first dice rolled twice keep the higher total', () => {
  const faces = (...values: number[]) => () => (values.shift()! - 1) / 6;
  const higher = rollDice('2d6+1d6', faces(2, 3, 2, 6, 1), undefined, undefined, 'Test Drill');
  expect([higher.total, higher.rolls[0].results, higher.rolls[0].rerolls]).toEqual([9, [2, 6], [{ index: 1, from: 3, to: 6, reason: 'Test Drill' }]]);
  const kept = rollDice('2d6', faces(5, 5, 6, 1), undefined, undefined, 'Test Drill');
  expect([kept.total, kept.rolls[0].rerolls]).toEqual([10, undefined]);
});

it('a second weapon that need not be light gets its off-hand row, no two-handed or ranged one does', () => {
  const rows = (inventory: unknown[], ...mods: Modifier[]) => {
    const data = sheet(inventory, ...mods);
    return deriveAttacks(data, collectModifiers({ sheet: data })).filter((a) => /Off-hand/.test(a.name)).length;
  };
  const any: Modifier = { kind: 'offhandAnyMelee' };
  const both = [weapon('Longsword'), weapon('Battleaxe', { hand: 'off' })];
  expect([rows(both), rows(both, any), rows([...both, shield], any)]).toEqual([0, 1, 0]);
  expect(rows([weapon('Longsword', { hands: 2 }), weapon('Battleaxe', { hand: 'off' })], any)).toBe(0);
  expect(rows([weapon('Greataxe'), weapon('Dagger', { hand: 'off' })], any)).toBe(0);
  expect(rows([weapon('Longsword'), weapon('Hand crossbow', { hand: 'off' })], any)).toBe(0);
});

it('an attack spell reaches twice as far, a touch or a sight spell no farther', () => {
  const mods = collectModifiers({ sheet: sheet([], { kind: 'spellMod', mod: { do: 'doubleRange' } }) });
  expect(['120 feet', '1 mile', 'Touch', 'Sight', null].map((r) => attackSpellRange(r, mods))).toEqual(['240 feet', '2 miles', 'Touch', 'Sight', null]);
  expect(attackSpellRange('120 feet', [])).toBe('120 feet');
});

it('Grappler: advantage on attacks against the creature it grapples, no other and no other grappler', () => {
  const token = (id: string, x: number, characterId?: string) => ({ id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token', characterId }) as unknown as ContextToken;
  const [pc, orc, ogre] = [token('pc', 0, 'c1'), token('orc', 1), token('ogre', 2)];
  const held = (source: Partial<ContextEffect>, more: Partial<ContextEffect> = {}): ContextEffect =>
    ({ effect: { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] }, targetTokenId: 'orc', ...source, ...more });
  const grappled = (target: ContextToken, effect: ContextEffect) => targetContext(pc, target, { feetPerSquare: 5, tokens: [pc, orc, ogre] }, [effect]).tags.includes('vsGrappled');
  expect([grappled(orc, held({ sourceCharacterId: 'c1' })), grappled(orc, held({ sourceTokenId: 'pc' }))]).toEqual([true, true]);
  expect([grappled(ogre, held({ sourceTokenId: 'pc' })), grappled(orc, held({ sourceTokenId: 'ogre' })), grappled(orc, held({})), grappled(orc, held({ sourceTokenId: 'pc' }, { hidden: true }))]).toEqual([false, false, false, false]);

  const data = { featuresAndTraits: [{ name: 'Grappler', description: '', origin: { kind: 'feat', owner: 'Grappler' } }] };
  const reasons = (vsGrappled: boolean) => sheetRollReasons(data, { kind: 'attack' }, collectModifiers({ sheet: data }), { vsGrappled });
  expect([reasons(true), reasons(false)]).toEqual([[{ label: 'Grappler', effect: 'adv' }], []]);
});

describe('what the target and the fight say of an attack', () => {
  const token = (id: string, x: number, more: object = {}) => ({ id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token', type: 'npc', disposition: 'hostile', ...more }) as unknown as ContextToken;
  const pc = token('pc', 0, { characterId: 'c1', type: 'player', disposition: 'friendly' });
  const tags = (target: ContextToken, others: ContextToken[] = [], fight?: object) => targetContext(pc, target, { feetPerSquare: 5, tokens: [pc, target, ...others], fight: fight as never }).tags;

  it('a creature has not acted in the first round while its turn is still to come', () => {
    const fight = (more: object = {}) => ({ active: true, round: 1, currentTokenId: 'pc', combatants: ['wolf', 'pc', 'orc'].map((tokenId) => ({ tokenId })), ...more });
    const has = (id: string, more?: object) => tags(token(id, 3), [], fight(more)).includes('vsNotActed');
    expect([has('orc'), has('wolf'), has('stranger')]).toEqual([true, false, false]);
    // No later round, no fight, and nothing said where the acting creature is hidden from the viewer.
    expect([has('orc', { round: 2 }), has('orc', { active: false }), has('orc', { currentTokenId: null }), tags(token('orc', 3)).includes('vsNotActed')]).toEqual([false, false, false, false]);
  });

  it('surprised, hurt and alone: each only as far as it is sent', () => {
    const fight = { active: true, round: 1, currentTokenId: 'pc', combatants: [{ tokenId: 'pc' }, { tokenId: 'orc', surprised: true }, { tokenId: 'wolf' }] };
    expect([tags(token('orc', 3), [], fight).includes('vsSurprised'), tags(token('wolf', 3), [], fight).includes('vsSurprised'), tags(token('orc', 3), [], { ...fight, active: false }).includes('vsSurprised')]).toEqual([true, false, false]);
    const hurt = (hp?: object) => tags(token('orc', 3, { hp })).includes('vsHurt');
    expect([hurt({ current: 4, max: 9 }), hurt({ current: 9, max: 9 }), hurt(), isHurt(token('orc', 3))]).toEqual([true, false, false, undefined]);
    const alone = (...others: ContextToken[]) => tags(token('orc', 3), others).includes('vsAlone');
    expect([alone(), alone(token('wolf', 5)), alone(token('wolf', 4, { conditions: ['stunned'] })), alone(token('pal', 4, { disposition: 'friendly' }))]).toEqual([true, true, true, true]);
    expect(alone(token('wolf', 4))).toBe(false);
  });

  it('the creature a state names beside the target too, as far as it is sent: a double that flanks', () => {
    const state = { effect: { name: 'Test Double', source: { kind: 'feature', name: 'Test Double' }, modifiers: [], inState: { key: 'test-double', foe: true }, markTargetId: 'double' }, targetCharacterId: 'c1' } as unknown as ContextEffect;
    const withIt = (x: number, double: ContextToken) => targetContext(pc, token('orc', x), { feetPerSquare: 5, tokens: [pc, token('orc', x), double] }, [state]).tags.filter((t) => t === 'withMarked' || t === 'vsMarked');
    expect([withIt(1, token('double', 2)), withIt(2, token('double', 3)), withIt(1, token('double', 3))]).toEqual([['withMarked'], [], []]);
    expect([withIt(1, token('double', 2, { visible: false })), withIt(1, token('double', 2, { obscured: true })), withIt(1, token('other', 2))]).toEqual([[], [], []]);
    expect(targetContext(pc, token('double', 1), { feetPerSquare: 5, tokens: [pc, token('double', 1)] }, [state]).tags).not.toContain('withMarked');
  });

  it('a rider against an unmounted creature smaller than its mount', () => {
    const horse = token('horse', 0, { size: { width: 2, height: 2 } });
    const rider = { ...pc, mountedOn: 'horse' } as ContextToken;
    const from = (target: ContextToken, attacker = rider, others = [horse]) => targetContext(attacker, target, { feetPerSquare: 5, tokens: [attacker, target, ...others] }).tags.includes('vsSmallerThanMount');
    expect([from(token('orc', 3)), from(token('ogre', 3, { size: { width: 2, height: 2 } })), from(token('orc', 3, { mountedOn: 'pony' })), from(token('orc', 3), pc), from(token('orc', 3), rider, [])]).toEqual([true, false, false, false, false]);
  });

  it('knows a melee attack from a shot, and neither where its ranges are not known', () => {
    const melee = (x: number, attack?: { reach?: number; range?: { normal: number; long?: number } }) => targetContext(pc, token('orc', x), { feetPerSquare: 5, tokens: [pc, token('orc', x)] }, [], attack as never).tags.includes('byMelee');
    expect([melee(1, { reach: 5 }), melee(3, { range: { normal: 80 } }), melee(1, { reach: 5, range: { normal: 20 } }), melee(3, { reach: 5, range: { normal: 20 } }), melee(1)]).toEqual([true, false, true, false, false]);
  });

  it('the target alone within 5 feet of the attacker: Sneak Attack by the knack, never with disadvantage', () => {
    const alone = (x: number, ...others: ContextToken[]) => tags(token('orc', x), others).includes('aloneWithTarget');
    const beside = (more: object = {}) => ({ ...token('other', 0), position: { x: 0, y: 1 }, ...more }) as unknown as ContextToken;
    expect([alone(1), alone(2), alone(1, beside()), alone(1, token('far', 4))]).toEqual([true, false, false, true]);
    // An object and a dead creature count for none, a dying character does.
    expect([alone(1, beside({ type: 'object' })), alone(1, beside({ hp: { current: 0, max: 7 } })), alone(1, beside({ characterId: 'c2', hp: { current: 0, max: 7 } }))]).toEqual([true, true, false]);

    const rogue = (knack: boolean) => ({ classes: [{ name: 'Rogue', level: 3 }], ...(knack && { featuresAndTraits: [{ name: 'Test Bravado', description: '', effects: [{ name: 'Test Bravado', source: { kind: 'feature', name: 'Test Bravado' }, modifiers: [{ kind: 'knack', does: 'sneakAlone' }] }] }] }) });
    const ctx = targetContext(pc, token('orc', 1), { feetPerSquare: 5, tokens: [pc, token('orc', 1)] });
    const applies = (knack: boolean, mode?: 'disadvantage') => appliesOnTarget(rogue(knack), ctx, mode).map((f) => f.applies);
    expect([applies(true), applies(false), applies(true, 'disadvantage')]).toEqual([[true], [false], [false]]);
  });

  it('a rider keeps what it needs of the hit, and refuses a need it does not know or one with a slot', () => {
    const rider = { dice: { count: 2, sides: 6 }, oncePer: 'turn', needs: ['surprised', 'firstTurn'] };
    expect(readDamageRider(rider)).toEqual(rider);
    for (const wrong of [{ ...rider, needs: ['tall'] }, { ...rider, needs: [] }, { dice: rider.dice, always: true, needs: ['hurt'] }]) {
      expect(readDamageRider(wrong)).toBeUndefined();
      expect(damageRiderSchema.safeParse(wrong).success).toBe(false);
    }
    expect(damageRiderSchema.parse(rider)).toEqual(rider);
    // A sheet's stored copy from before reads it from the SRD table.
    expect(srdRider('Colossus Slayer', { dice: { count: 1, sides: 8 }, oncePer: 'turn' })).toMatchObject({ needs: ['hurt'] });
  });
});

describe('blocks that count only while a state is on', () => {
  const stance: Effect = { name: 'Test Stance', source: { kind: 'feature', name: 'Test Stance' }, modifiers: [], duration: { rounds: 10 }, inState: { key: 'test-stance' } };
  const wait = { when: ['state:test-stance' as const] };
  const read = (modifier: Modifier, on: boolean) => collectModifiers({ sheet: sheet([], modifier), applied: on ? [stance] : [] });

  it('a bonus action, an opportunity rule and a proficiency', () => {
    const dash: Modifier = { kind: 'bonusAction', does: ['dash'], ...wait };
    expect([true, false].map((on) => bonusActionMoves(read(dash, on)))).toEqual([[{ feature: 'Test Drill', does: ['dash'] }], []]);
    const moving: Modifier = { kind: 'opportunity', rule: { do: 'onMove' }, ...wait };
    expect([true, false].map((on) => read(moving, on).filter((m) => m.modifier.kind === 'opportunity').length)).toEqual([1, 0]);
    const wise: Modifier = { kind: 'proficiency', what: 'save', key: 'wis', level: 'proficient', ...wait };
    expect([true, false].map((on) => grantedProficiencyTerms({ what: 'save', ability: 'wis' }, 'none', read(wise, on), sheet([])).length)).toEqual([1, 0]);
  });

  it('are kept with their state on a sheet, and take nothing else to wait for', () => {
    for (const modifier of [{ kind: 'bonusAction', does: ['dash'] }, { kind: 'opportunity', rule: { do: 'onMove' } }, { kind: 'proficiency', what: 'save', key: 'wis', level: 'proficient' }]) {
      expect(modifierSchema.parse({ ...modifier, ...wait })).toEqual({ ...modifier, ...wait });
      expect(modifierSchema.safeParse({ ...modifier, when: ['inDimLight'] }).success).toBe(false);
    }
  });
});

describe('a bonus for thrown weapons alone', () => {
  const thrown = (target: 'attack.all' | 'damage.all', amount: number): Modifier => ({ kind: 'bonus', target, amount, when: ['thrown'] });
  const rowOf = (name: string) => {
    const data = sheet([weapon(name)], thrown('damage.all', 2), thrown('attack.all', 1));
    return deriveAttacks(data, collectModifiers({ sheet: data }))[0];
  };
  const plain = (name: string) => deriveAttacks(sheet([weapon(name)]), [])[0];

  it('is in a dart\'s numbers, beside a javelin\'s for its throw, and nowhere on a mace or a bow', () => {
    expect([rowOf('Dart').attackBonus - plain('Dart').attackBonus, rowOf('Dart').damageRoll, rowOf('Dart').whenThrown]).toEqual([1, '1d4+5', undefined]);
    expect([rowOf('Javelin').attackBonus, rowOf('Javelin').damageRoll]).toEqual([plain('Javelin').attackBonus, plain('Javelin').damageRoll]);
    expect(rowOf('Javelin').whenThrown).toEqual([{ name: 'Test Drill', toHit: 0, damage: 2, reckless: false }, { name: 'Test Drill', toHit: 1, damage: 0, reckless: false }]);
    for (const name of ['Mace', 'Longbow']) expect(rowOf(name)).toEqual(plain(name));
    expect(attackNotes(rowOf('Javelin'), []).prose).toEqual(['+2 damage when thrown (Test Drill)', '+1 to hit when thrown (Test Drill)']);
  });

  it('is a number on every attack or damage roll', () => {
    expect(modifierSchema.safeParse(thrown('damage.all', 2)).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'bonus', target: 'ac', amount: 1, when: ['thrown'] }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'bonus', target: 'damage.all', dice: { count: 1, sides: 4 }, when: ['thrown'] }).success).toBe(false);
  });
});

describe('a weapon\'s damage of another type', () => {
  const stance: Effect = { name: 'Test Stance', source: { kind: 'feature', name: 'Test Stance' }, modifiers: [], inState: { key: 'test-stance' } };
  const typeOf = (name: string, modifier: Modifier, applied: Effect[] = [stance]) => {
    const data = sheet([weapon('Mace'), weapon('Longbow')], modifier, { kind: 'bonus', target: 'damage.all', amount: 1, damageType: 'bludgeoning' });
    const row = deriveAttacks(data, collectModifiers({ sheet: data, applied })).find((a) => a.name === name)!;
    return [row.damageType, row.damage.total];
  };
  const radiant: Modifier = { kind: 'weaponType', type: 'radiant', when: ['state:test-stance'] };

  it('is its type while the block is on, for what asks for a type too', () => {
    expect(typeOf('Mace', radiant)).toEqual(['radiant', 3]);
    expect(typeOf('Mace', radiant, [])).toEqual(['bludgeoning', 4]);
  });

  it('is of the weapons it names alone, never of an unarmed strike', () => {
    expect(typeOf('Mace', { ...radiant, on: 'ranged' })[0]).toBe('bludgeoning');
    expect(typeOf('Longbow', { ...radiant, on: 'ranged' })[0]).toBe('radiant');
    expect(typeOf('Unarmed Strike', radiant)[0]).toBe('bludgeoning');
    expect(modifierSchema.parse(radiant)).toEqual(radiant);
    expect(modifierSchema.safeParse({ ...radiant, type: 'holy' }).success).toBe(false);
  });
});

it('one named spell has a fixed longer range, never a shorter one, and no other spell has it', () => {
  const far: Modifier = { kind: 'spellMod', mod: { do: 'range', spell: 'eldritch blast', feet: 300 } };
  const mods = collectModifiers({ sheet: sheet([], far) });
  const of = (name: string, range: string, attackType: string | null = 'ranged', more = mods) => spellRangeOf({ name, range, attackType }, more);
  expect([of('Eldritch Blast', '120 feet'), of('Eldritch Blast', 'Touch', null), of('Eldritch Blast', '1 mile'), of('Eldritch Blast', 'Self')]).toEqual(['300 feet', '300 feet', '1 mile', 'Self']);
  expect(of('Fire Bolt', '120 feet')).toBe('120 feet');
  expect(of('Eldritch Blast', '120 feet', 'ranged', collectModifiers({ sheet: sheet([], far, { kind: 'spellMod', mod: { do: 'doubleRange' } }) }))).toBe('600 feet');
  expect(modifierSchema.parse(far)).toEqual(far);
});

it('expertise with every tool doubles the bonus of those the character is proficient with, and of no other skill', () => {
  const data = { ...sheet([], { kind: 'proficiency', what: 'tool', key: '*', level: 'expertise' }), proficiencyBonus: 3 };
  const of = (name: string, more: object) => fifthEditionCustomSkillBonus(data, { name, ability: 'dexterity', ...more });
  expect(of("Smith's tools", { proficient: true })).toBe(9);
  expect(of("Smith's tools", {})).toBe(3);
  expect(of("Smith's tools", { proficient: true, expertise: true })).toBe(9);
  expect(of('Falconry', { proficient: true })).toBe(6);
  const lute = { ...sheet([], { kind: 'proficiency', what: 'tool', key: 'lute', level: 'expertise' }), proficiencyBonus: 3 };
  expect(['Lute', 'Flute'].map((name) => fifthEditionCustomSkillBonus(lute, { name, ability: 'charisma', proficient: true }))).toEqual([6, 3]);
});

it('a creature an effect makes a size larger counts as that size, whatever tells its own', () => {
  const token = (id: string, more: object = {}) => ({ id, position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token', ...more }) as unknown as ContextToken;
  const grown = (steps: 1 | -1, more: object = {}): ContextEffect[] => [{ targetTokenId: 't', effect: { name: 'Test Growth', source: { kind: 'feature', name: 'Test Growth' }, modifiers: [{ kind: 'size', steps }] }, ...more }];
  const sizeOf = (more: object, effects: ContextEffect[] = []) => targetContext(token('a'), token('t', more), { feetPerSquare: 5, diagonalRule: 'flat', tokens: [] }, effects).size;
  const ogre = { statBlock: { creatureType: 'Large giant' }, size: { width: 2, height: 2 } };
  expect([sizeOf(ogre), sizeOf(ogre, grown(1)), sizeOf(ogre, grown(-1)), sizeOf(ogre, grown(1, { pending: true }))]).toEqual(['Large', 'Huge', 'Medium', 'Large']);
  expect(sizeOf({ species: 'Halfling' }, grown(1))).toBe('Medium');
  // A footprint the server has resized already tells the size by itself.
  expect(sizeOf({ size: { width: 2, height: 2 } }, grown(1))).toBe('Large');
});
