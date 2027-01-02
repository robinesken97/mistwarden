// Added for Mistwarden on 2026-12-18.
/**
 * The generic aura without a database (effects/aura.ts): whom it reaches, and
 * each grant as what a creature in it carries, evaluated on that creature's
 * sheet as the zone row would give it. Aura of Devotion (SRD 5.1, Oath of
 * Devotion) is the SRD entry that uses it.
 */

import {
  auraGrantEffect,
  auraReaches,
  collectModifiers,
  defendedDamage,
  featureAuras,
  genericAuraKey,
  hpMaxBonus,
  ridersOf,
  sheetRollReasons,
  type AuraGrants,
  type AuraReach,
  type Effect,
} from '../effects';
import { immuneConditions } from '../../sheetConditions';
import { modifierSchema } from '../../../validators/effects';

const stats = { strength: { score: 14 }, dexterity: { score: 10 }, constitution: { score: 12 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 16 } };
const sheet = (over: Record<string, unknown> = {}) => ({ characterName: 'Ally', level: 5, proficiencyBonus: 3, stats, hp: { current: 30, maximum: 30, temporary: 0 }, ...over });
/** The row a creature in the aura carries, as services/areaZones.ts zoneEffect makes it. */
const row = (grants: AuraGrants, holder: unknown = sheet()): Effect => {
  const g = auraGrantEffect(grants, holder);
  return { name: 'Test Aura', source: { kind: 'area', name: 'Test Aura', id: 'aura:m:t:g-test-aura' }, modifiers: g.modifiers, ...(g.hooks.length && { hooks: g.hooks }) };
};

describe('whom a generic aura reaches', () => {
  const all = { pc: 'party', friend: 'party', foe: 'hostile', villain: 'hostile', merchant: 'neutral' } as const;
  const [pc, villain, merchant] = ['pc', 'villain', 'merchant'] as const;
  const reached = (reach: AuraReach | undefined, holder: keyof typeof all) => (Object.keys(all) as Array<keyof typeof all>).map((t) => auraReaches(reach, all[t], all[holder], t === holder));
  it('allies (the default): its holder and its side, no foe and nobody neutral', () => {
    for (const reach of ['allies', undefined] as const) {
      expect(reached(reach, pc)).toEqual([true, true, false, false, false]);
      expect(reached(reach, villain)).toEqual([false, false, true, true, false]);
      expect(reached(reach, merchant)).toEqual([false, false, false, false, true]);
    }
  });
  it('enemies: the other side only, never its holder nor a neutral creature', () => {
    expect(reached('enemies', pc)).toEqual([false, false, true, true, false]);
    expect(reached('enemies', villain)).toEqual([true, true, false, false, false]);
    expect(reached('enemies', merchant)).toEqual([false, false, false, false, false]);
  });
  it('others: every creature but its holder', () => expect(reached('others', pc)).toEqual([false, true, true, true, true]));
  it('all: every creature, its holder too', () => expect(reached('all', pc)).toEqual([true, true, true, true, true]));
});

describe('each grant on a creature in the aura', () => {
  it('resist: halves damage of the listed types, not others; nothing without the row', () => {
    const effect = row({ resist: ['necrotic', 'radiant'] });
    expect(defendedDamage(sheet(), [effect], 10, 'necrotic').amount).toBe(5);
    expect(defendedDamage(sheet(), [effect], 10, 'fire').amount).toBe(10);
    expect(defendedDamage(sheet(), [], 10, 'necrotic').amount).toBe(10);
  });

  it('conditionImmunity: the listed conditions are refused while the row is there', () => {
    const effect = row({ conditionImmunity: ['charmed'] });
    expect(immuneConditions(['charmed', 'frightened'], { sheet: sheet(), applied: [{ effect, hidden: false }] }).map((c) => c.condition)).toEqual(['charmed']);
    expect(immuneConditions(['charmed'], { sheet: sheet(), applied: [] })).toEqual([]);
  });

  it('saveAdvantage all: advantage on every saving throw', () => {
    const mods = collectModifiers({ sheet: sheet(), applied: [row({ saveAdvantage: 'all' })] });
    expect(sheetRollReasons(sheet(), { kind: 'save', ability: 'wis' }, mods)).toEqual([{ label: 'Test Aura', effect: 'adv' }]);
    expect(sheetRollReasons(sheet(), { kind: 'check', ability: 'wis' }, mods)).toEqual([]);
  });

  it('saveAdvantage spells: advantage against spells, conditional until the roll says so', () => {
    const mods = collectModifiers({ sheet: sheet(), applied: [row({ saveAdvantage: 'spells' })] });
    expect(sheetRollReasons(sheet(), { kind: 'save', ability: 'con' }, mods)).toEqual([{ label: 'Test Aura', effect: 'adv', conditional: 'against spells' }]);
    expect(sheetRollReasons(sheet(), { kind: 'save', ability: 'con' }, mods, { vsSpell: true })).toEqual([{ label: 'Test Aura', effect: 'adv' }]);
    expect(sheetRollReasons(sheet(), { kind: 'save', ability: 'con' }, mods, { vsSpell: false })).toEqual([]);
  });

  it('saveAdvantage against listed conditions: one reason per condition', () => {
    const mods = collectModifiers({ sheet: sheet(), applied: [row({ saveAdvantage: ['poisoned', 'stunned'] })] });
    expect(sheetRollReasons(sheet(), { kind: 'save', ability: 'con' }, mods).map((r) => r.conditional)).toEqual(['against being poisoned', 'against being stunned']);
  });

  it('healPrompt: said to the holder alone as its turn starts, the dice read off its sheet', () => {
    const g = auraGrantEffect({ healPrompt: { dice: { count: 2, sides: 6 }, action: 'bonus' } }, sheet());
    expect(g.hooks).toEqual([]);
    expect(g.holderHooks).toEqual([{ at: 'turnStart', of: 'target', action: { prompt: 'As a bonus action, one creature in the aura can regain 2d6 hit points.' } }]);
    expect(auraGrantEffect({ healPrompt: { dice: { count: { ability: 'cha' }, sides: 8 }, action: 'action' } }, sheet()).holderHooks[0].action)
      .toEqual({ prompt: 'As an action, one creature in the aura can regain 3d8 hit points.' });
  });

  it('weaponDie: a rider of its dice and type, on by default', () => {
    const mods = collectModifiers({ sheet: sheet(), applied: [row({ weaponDie: { dice: { count: 1, sides: 4 }, type: 'radiant' } })] });
    expect(ridersOf(mods, sheet())).toEqual([expect.objectContaining({ name: 'Test Aura', type: 'radiant', on: true, damage: expect.objectContaining({ expression: '+1d4', type: 'radiant' }) })]);
    expect(ridersOf(collectModifiers({ sheet: sheet() }), sheet())).toEqual([]);
  });

  it('zeroHpRegain: a turn-start heal for a creature at 0 hit points only, the amount read off the holder', () => {
    expect(row({ zeroHpRegain: 1 }).hooks).toEqual([{ at: 'turnStart', of: 'target', action: { heal: 1 }, atZeroHp: true }]);
    expect(row({ zeroHpRegain: { ability: 'cha' } }).hooks?.[0].action).toEqual({ heal: 3 });
  });

  it('hpMaxKept: a reduction of the hit point maximum counts for nothing; a raise still does', () => {
    const reduced: Effect = { name: 'Drained', source: { kind: 'manual', name: 'Drained' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: -10 }] };
    const raised: Effect = { name: 'Raised', source: { kind: 'manual', name: 'Raised' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }] };
    expect(hpMaxBonus(sheet(), collectModifiers({ sheet: sheet(), applied: [reduced, raised] }))).toBe(-5);
    expect(hpMaxBonus(sheet(), collectModifiers({ sheet: sheet(), applied: [reduced, raised, row({ hpMaxKept: true })] }))).toBe(5);
  });
});

describe('featureAuras with a generic aura', () => {
  const devotion = (level: number) => sheet({ level, classes: [{ name: 'Paladin', level }], features: [{ name: 'Aura of Devotion' }] });
  // A paladin has Aura of Protection from 6th level as well: only the generic ones here.
  const auras = (data: unknown, applied: Effect[] = []) => featureAuras(collectModifiers({ sheet: data, applied }), data).filter((a) => a.effect === 'aura');

  it('Aura of Devotion (SRD 5.1, Oath of Devotion): none before 7th level, 10 feet from 7th, 30 from 18th; can\'t be charmed', () => {
    expect(auras(devotion(6))).toEqual([]);
    expect(auras(devotion(7))).toEqual([{ effect: 'aura', key: 'g-aura-of-devotion', feet: 10, name: 'Aura of Devotion', reach: 'allies', grants: { conditionImmunity: ['charmed'] } }]);
    expect(auras(devotion(18))[0].feet).toBe(30);
  });

  it('comes from an effect in force on the holder (a spell cast on itself), with its reach and grants', () => {
    const spell: Effect = { name: 'Warding Ring', source: { kind: 'spell', name: 'Warding Ring' }, concentration: true, modifiers: [{ kind: 'aura', feet: 30, reach: 'enemies', grants: { saveAdvantage: 'all' } }] };
    expect(auras(sheet(), [spell])).toEqual([{ effect: 'aura', key: 'g-warding-ring', feet: 30, name: 'Warding Ring', reach: 'enemies', grants: { saveAdvantage: 'all' } }]);
    expect(genericAuraKey('  !!  ')).toBe('g-aura');
  });
});

describe('the stored shape (validators/effects.ts)', () => {
  const ok = (m: unknown) => modifierSchema.safeParse(m).success;
  it('takes a generic aura with every grant', () => {
    expect(ok({ kind: 'aura', feet: 10, reach: 'all', grants: {
      resist: ['fire'], conditionImmunity: ['charmed'], saveAdvantage: ['poisoned'], healPrompt: { dice: { count: 2, sides: 6 }, action: 'bonus' },
      weaponDie: { dice: { count: 1, sides: 4 }, type: 'radiant' }, zeroHpRegain: 1, hpMaxKept: true,
    } })).toBe(true);
    expect(ok({ kind: 'aura', feet: 10, grants: { saveAdvantage: 'spells' } })).toBe(true);
    expect(ok({ kind: 'aura', effect: 'protection', feet: 10 })).toBe(true);
    expect(ok({ kind: 'hpMaxKept' })).toBe(true);
    expect(ok({ kind: 'aura', feet: 10, reach: 'enemies', grants: { attackedAdvantage: { melee: true, notOwn: true }, attackOthersDisadvantage: true, onlyIf: 'frightened' } })).toBe(true);
  });
  it('takes a limited save disadvantage, one modifier for each ability and type, and refuses one without a limit', () => {
    const saveDisadvantage = { abilities: ['wis' as const], ofHolder: true as const, damage: ['fire' as const, 'cold' as const] };
    expect(ok({ kind: 'aura', feet: 10, grants: { saveDisadvantage } })).toBe(true);
    expect([{ abilities: ['wis'] }, {}].map((d) => ok({ kind: 'aura', feet: 10, grants: { saveDisadvantage: d } }))).toEqual([false, false]);
    expect(auraGrantEffect({ saveDisadvantage }, null)).toMatchObject({ harmful: true, modifiers: ['fire', 'cold'].map((t) => ({ kind: 'roll', on: { kind: 'save', ability: 'wis' }, mode: 'dis', when: ['vsAuraHolder', `vsDamage:${t}`] })) });
    expect(auraGrantEffect({ saveDisadvantage: 'all' }, null).modifiers).toEqual([{ kind: 'roll', on: { kind: 'save' }, mode: 'dis' }]);
  });
  it('takes a save disadvantage against spells alone, and with damage types against spells that deal them', () => {
    expect(ok({ kind: 'aura', feet: 60, grants: { saveDisadvantage: { spells: true } } })).toBe(true);
    expect(auraGrantEffect({ saveDisadvantage: { spells: true } }, null).modifiers).toEqual([{ kind: 'roll', on: { kind: 'save' }, mode: 'dis', when: ['vsSpell'] }]);
    expect(auraGrantEffect({ saveDisadvantage: { spells: true, damage: ['fire', 'radiant'] } }, null).modifiers)
      .toEqual(['fire', 'radiant'].map((t) => ({ kind: 'roll', on: { kind: 'save' }, mode: 'dis', when: ['vsSpell', `vsDamage:${t}`] })));
  });
  it('takes a condition that comes from the holder, and whom it spares', () => {
    const of = (limit: object) => ok({ kind: 'aura', feet: 10, grants: { speed: 0, ...limit } });
    expect([{ onlyIf: { condition: 'frightened', ofHolder: true } }, { spares: { immuneTo: 'frightened' } }, { spares: { unaware: true } }].map(of)).toEqual([true, true, true]);
    // Only a charm and a fear have a source.
    expect([{ onlyIf: { condition: 'prone', ofHolder: true } }, { onlyIf: { condition: 'frightened' } }, { spares: {} }].map(of)).toEqual([false, false, false]);
    expect(ok({ kind: 'aura', feet: 10, grants: { spares: { unaware: true } } })).toBe(false);
  });
  it('takes a save that is asked on entering, and carries it with its DC worked out', () => {
    const save = { ability: 'wis' as const, dc: 13, gives: 'frightened' as const, immuneRounds: 14400 };
    for (const on of ['enter', 'both'] as const) {
      expect(ok({ kind: 'aura', feet: 10, grants: { save: { ...save, on } } })).toBe(true);
      expect(auraGrantEffect({ save: { ...save, on } }, null).hooks).toEqual([{ at: 'turnStart', of: 'target', action: { auraSave: { ...save, on } } }]);
    }
    expect(ok({ kind: 'aura', feet: 10, grants: { save: { ...save, on: 'leave' } } })).toBe(false);
  });
  it('takes half cover, and no other', () => {
    expect(['half', 'threeQuarters'].map((cover) => ok({ kind: 'aura', feet: 10, grants: { cover } }))).toEqual([true, false]);
    expect(auraGrantEffect({ cover: 'half' }, null)).toMatchObject({ modifiers: [{ kind: 'cover', level: 'half' }] });
  });
  it('refuses a limit that limits nothing, and a condition alone', () => {
    expect(ok({ kind: 'aura', feet: 10, grants: { attackedAdvantage: {} } })).toBe(false);
    expect(ok({ kind: 'aura', feet: 10, grants: { onlyIf: 'frightened' } })).toBe(false);
    expect(ok({ kind: 'aura', feet: 10, grants: { speed: 0, onlyIf: 'afraid' } })).toBe(false);
  });
  it('refuses an aura with both an effect and grants, or neither, empty grants, a reach without grants, an unknown condition or die', () => {
    expect(ok({ kind: 'aura', effect: 'protection', feet: 10, grants: { hpMaxKept: true } })).toBe(false);
    expect(ok({ kind: 'aura', feet: 10 })).toBe(false);
    expect(ok({ kind: 'aura', feet: 10, grants: {} })).toBe(false);
    expect(ok({ kind: 'aura', effect: 'courage', feet: 10, reach: 'all' })).toBe(false);
    expect(ok({ kind: 'aura', feet: 10, grants: { saveAdvantage: ['prone'] } })).toBe(false);
    expect(ok({ kind: 'aura', feet: 10, grants: { weaponDie: { dice: { count: 1, sides: 20 }, type: 'radiant' } } })).toBe(false);
  });
});
