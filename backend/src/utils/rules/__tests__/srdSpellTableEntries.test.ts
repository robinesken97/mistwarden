// Added for Mistwarden on 2026-12-18.
/**
 * SRD 5.1 spells put in the spell table (effects/srdSpells.ts) on modifiers
 * and turn hooks the engine already reads: every entry parses with the
 * effect schema and names an SRD spell, and one behaviour test per block
 * (TGT: a condition on a failed save with its repeat save; BUFF; MOVE; DIE).
 */
import fixture from '../../../services/__tests__/fixtures/open5eSrdSpells.json';
import { effectSchema } from '../../../validators/effects';
import { collectModifiers, defendedDamage, sheetRollReasons, type Effect } from '../effects';
import { effectIsWholeSpell, SRD_SPELL_EFFECT_NAMES, srdSpellEffect, spellEffectFor, spellTakes } from '../effects/srdSpells';
import { fifthEditionOtherSpeeds, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, fifthEditionSpeed } from '../fifthEdition';

/** The entries this change adds, by table key. */
const ADDED = [
  'hold person', 'hold monster', 'faerie fire', 'sleep', 'blindness/deafness (blinded)', 'blindness/deafness (deafened)', 'fear', 'hypnotic pattern',
  'heat metal', 'enthrall', 'hideous laughter', 'entangle', 'web', 'confusion', 'phantasmal killer', 'weird', 'irresistible dance', 'flesh to stone',
  'power word stun', 'sunburst', 'mislead',
  'bestow curse (strength)', 'bestow curse (dexterity)', 'bestow curse (constitution)', 'bestow curse (intelligence)', 'bestow curse (wisdom)', 'bestow curse (charisma)',
  'fire shield (warm)', 'fire shield (chill)', 'gaseous form', 'pass without trace', "heroes' feast", 'holy aura',
  'ray of frost', 'levitate', 'water breathing', 'water walk',
];

const spell = (name: string): Effect => {
  const effect = srdSpellEffect(name);
  if (!effect) throw new Error(`no row for ${name}`);
  return effect;
};
const scores = { strength: { score: 10 }, dexterity: { score: 14 }, constitution: { score: 12 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 } };
/** Level 1, Dexterity 14 (+2), no armor, speed 30 worked out (not typed). */
const sheet = (extra: Record<string, unknown> = {}) => ({ level: 1, proficiencyBonus: 2, stats: scores, speed: 30, baseSpeed: 30, speedMode: 'computed', hp: { current: 12, maximum: 12, temporary: 0 }, ...extra });
const mods = (data: unknown, ...names: string[]) => collectModifiers({ sheet: data, applied: names.map(spell) });
const labels = (reasons: Array<{ label: string; effect: string }>) => reasons.map((r) => `${r.label}:${r.effect}`);
const srd = new Set(fixture.names.map((n: string) => n.toLowerCase()));
const baseName = (key: string) => key.replace(/\s*\([^)]*\)$/, '');

describe('the new spell table entries: shape', () => {
  it.each(ADDED)('%s is in the table, parses with the effect schema as it is, and names an SRD 5.1 spell', (key) => {
    expect(SRD_SPELL_EFFECT_NAMES).toContain(key);
    const effect = spell(key);
    expect(effectSchema.parse(effect)).toEqual(effect);
    expect(srd.has(baseName(key))).toBe(true);
    expect(srd.has(effect.source.name.toLowerCase())).toBe(true);
  });

  it('every key in the table names an SRD 5.1 spell', () => {
    expect(SRD_SPELL_EFFECT_NAMES.filter((key) => !srd.has(baseName(key)))).toEqual([]);
  });
});

describe('a spell that is over once its last effect is (effectIsWholeSpell)', () => {
  const held = [...new Set(SRD_SPELL_EFFECT_NAMES.filter((key) => spell(key).concentration).map((key) => spell(key).source.name))];

  it('of the concentration spells, all but those that go on without a creature in them: a new row must be sorted here', () => {
    expect(held.filter((name) => !effectIsWholeSpell(name)).sort()).toEqual([
      'Branding Smite', 'Entangle', 'Faerie Fire', "Hunter's Mark", 'Mislead', 'Pass without Trace', 'Web',
    ]);
    expect(held.filter(effectIsWholeSpell).sort()).toEqual([
      'Bane', 'Barkskin', 'Beacon of Hope', 'Bestow Curse', 'Bless', 'Blur', 'Confusion', 'Delayed Blast Fireball', 'Divine Favor',
      'Dominate Beast', 'Dominate Monster', 'Dominate Person', 'Enhance Ability', 'Enlarge/Reduce', 'Fear', 'Flesh to Stone', 'Fly', 'Gaseous Form',
      'Greater Invisibility', 'Haste', 'Heroism', 'Hideous Laughter', 'Hold Monster', 'Hold Person', 'Holy Aura', 'Hypnotic Pattern', 'Invisibility',
      'Irresistible Dance', 'Levitate', 'Phantasmal Killer', 'Protection from Energy', 'Protection from Evil and Good', 'Shield of Faith', 'Slow', 'Spider Climb', 'Stoneskin', 'Weird',
    ]);
  });

  it('no spell the table lacks, and none its row does not hold by concentration', () => {
    expect(['Eyebite', 'Telekinesis', 'Heat Metal', 'Mage Armor', ''].filter(effectIsWholeSpell)).toEqual([]);
    expect(effectIsWholeSpell('Hunter\u2019s Mark')).toBe(false);
    expect(effectIsWholeSpell(' hold person ')).toBe(true);
  });
});

describe('TGT: a condition on a failed save', () => {
  it('Hold Person: paralyzed, up to 1 minute, concentration, a Wisdom save at the end of each of its turns ends it', () => {
    expect(spell('Hold Person')).toMatchObject({
      duration: { rounds: 10 }, concentration: true, tone: 'harmful',
      modifiers: [{ kind: 'condition', condition: 'paralyzed' }],
      hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 'sourceSpellDC' }, onSuccess: 'end' } }],
    });
  });

  it('Blindness/Deafness: no concentration, a Constitution save each turn end; Sunburst and Power Word Stun the same save', () => {
    const conSave = { at: 'turnEnd', of: 'target', action: { save: { ability: 'con', dc: 'sourceSpellDC' }, onSuccess: 'end' } };
    expect(spell('Blindness/Deafness (blinded)')).toMatchObject({ duration: { rounds: 10 }, modifiers: [{ kind: 'condition', condition: 'blinded' }], hooks: [conSave] });
    expect(spell('Blindness/Deafness (deafened)').concentration).toBeUndefined();
    expect(spell('Sunburst').hooks).toEqual([conSave]);
    expect(spell('Power Word Stun')).toMatchObject({ duration: { until: 'manual' }, modifiers: [{ kind: 'condition', condition: 'stunned' }], hooks: [conSave] });
  });

  it('Faerie Fire: attack rolls against the outlined creature have advantage, gone with the effect', () => {
    const data = sheet();
    expect(labels(sheetRollReasons(data, { kind: 'attackAgainst' }, mods(data, 'Faerie Fire')))).toEqual(['Faerie Fire:adv']);
    expect(sheetRollReasons(data, { kind: 'attackAgainst' }, mods(data))).toEqual([]);
  });

  it('Bestow Curse (Wisdom): disadvantage on Wisdom checks and saves only; a higher slot lasts longer', () => {
    const data = sheet();
    const m = mods(data, 'Bestow Curse (Wisdom)');
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'wis' }, m))).toEqual(['Bestow Curse:dis']);
    expect(labels(sheetRollReasons(data, { kind: 'check', ability: 'wis', skill: 'perception' }, m))).toEqual(['Bestow Curse:dis']);
    expect(sheetRollReasons(data, { kind: 'save', ability: 'dex' }, m)).toEqual([]);
    expect(spellEffectFor('Bestow Curse (Wisdom)', [], 3)?.duration).toEqual({ rounds: 10 });
    expect(spellEffectFor('Bestow Curse (Wisdom)', [], 4)?.duration).toEqual({ rounds: 100 });
    expect(spellEffectFor('Bestow Curse (Wisdom)', [], 5)?.duration).toEqual({ rounds: 4800 });
    expect(spellEffectFor('Bestow Curse (Wisdom)', [], 6)?.duration).toEqual({ rounds: 4800 });
    expect(spellEffectFor('Bestow Curse (Wisdom)', [], 7)?.duration).toEqual({ rounds: 14400 });
    expect(spellEffectFor('Bestow Curse (Wisdom)', [], 9)?.duration).toEqual({ rounds: 14400 });
  });

  it('Heat Metal: disadvantage on attack rolls and checks until the start of the caster\'s next turn, no hook', () => {
    const data = sheet();
    const m = mods(data, 'Heat Metal');
    expect(labels(sheetRollReasons(data, { kind: 'attack' }, m))).toEqual(['Heat Metal:dis']);
    expect(labels(sheetRollReasons(data, { kind: 'check', ability: 'str', skill: 'athletics' }, m))).toEqual(['Heat Metal:dis']);
    expect(sheetRollReasons(data, { kind: 'save', ability: 'con' }, m)).toEqual([]);
    expect(spell('Heat Metal')).toMatchObject({ duration: { rounds: 1 } });
    expect(spell('Heat Metal').concentration).toBeUndefined();
    expect(spell('Heat Metal').hooks).toBeUndefined();
  });

  it('Phantasmal Killer and Weird: the damage is said as the turn starts, the save that ends it comes at the turn end, nothing after it', () => {
    for (const name of ['Phantasmal Killer', 'Weird']) {
      const hooks = spell(name).hooks!;
      expect(hooks.map((h) => h.at)).toEqual(['turnStart', 'turnEnd']);
      expect(hooks[0].action).toEqual({ prompt: expect.stringContaining('4d10 psychic') });
      expect(hooks[1].action).toEqual({ save: { ability: 'wis', dc: 'sourceSpellDC' }, onSuccess: 'end' });
    }
  });

  it('Irresistible Dance: disadvantage on Dexterity saves and attack rolls, advantage against it, no movement', () => {
    const data = sheet();
    const m = mods(data, 'Irresistible Dance');
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'dex' }, m))).toEqual(['Irresistible Dance:dis']);
    expect(labels(sheetRollReasons(data, { kind: 'attack' }, m))).toEqual(['Irresistible Dance:dis']);
    expect(labels(sheetRollReasons(data, { kind: 'attackAgainst' }, m))).toEqual(['Irresistible Dance:adv']);
    expect(fifthEditionSpeed(data, undefined, m).value).toBe(0);
  });
});

describe('BUFF: numbers on the creature', () => {
  it('Pass without Trace: +10 to Stealth, nothing to other skills, gone with the effect', () => {
    const data = sheet();
    const without = fifthEditionSkillBreakdown(data, 'stealth', mods(data)).total;
    expect(fifthEditionSkillBreakdown(data, 'stealth', mods(data, 'Pass without Trace')).total).toBe(without + 10);
    expect(fifthEditionSkillBreakdown(data, 'acrobatics', mods(data, 'Pass without Trace')).total).toBe(fifthEditionSkillBreakdown(data, 'acrobatics', mods(data)).total);
    expect(spell('Pass without Trace')).toMatchObject({ concentration: true, duration: { rounds: 600 } });
  });

  it('Fire Shield: the warm shield resists cold, the chill shield fire, 10 minutes, no concentration', () => {
    const data = sheet();
    expect(defendedDamage(data, [spell('Fire Shield (warm)')], 10, 'cold').amount).toBe(5);
    expect(defendedDamage(data, [spell('Fire Shield (warm)')], 10, 'fire').amount).toBe(10);
    expect(defendedDamage(data, [spell('Fire Shield (chill)')], 10, 'fire').amount).toBe(5);
    expect(spell('Fire Shield (warm)')).toMatchObject({ duration: { rounds: 100 } });
    expect(spell('Fire Shield (warm)').concentration).toBeUndefined();
  });

  it("Heroes' Feast: immune to poison damage, advantage on Wisdom saves", () => {
    const data = sheet();
    expect(defendedDamage(data, [spell("Heroes' Feast")], 10, 'poison').amount).toBe(0);
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'wis' }, mods(data, "Heroes' Feast")))).toEqual(["Heroes' Feast:adv"]);
  });

  it('Holy Aura: advantage on every save, disadvantage on attacks against the creature', () => {
    const data = sheet();
    const m = mods(data, 'Holy Aura');
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'cha' }, m))).toEqual(['Holy Aura:adv']);
    expect(labels(sheetRollReasons(data, { kind: 'attackAgainst' }, m))).toEqual(['Holy Aura:dis']);
  });
});

describe('MOVE: speeds', () => {
  it('Ray of Frost: 10 feet off every speed the creature has until the start of the caster\'s next turn, none it lacks', () => {
    const data = sheet();
    expect(fifthEditionSpeed(data, undefined, mods(data)).value).toBe(30);
    expect(fifthEditionSpeed(data, undefined, mods(data, 'Ray of Frost')).value).toBe(20);
    expect(fifthEditionOtherSpeeds(data, undefined, mods(data, 'Ray of Frost'))).toEqual([]);
    expect(fifthEditionOtherSpeeds(data, undefined, mods(data, 'Fly', 'Ray of Frost'))).toEqual([{ kind: 'fly', feet: 50, sources: ['Fly', 'Ray of Frost'] }]);
    expect(fifthEditionOtherSpeeds(data, undefined, mods(data, 'Gaseous Form', 'Ray of Frost'))).toEqual([{ kind: 'fly', feet: 0, sources: ['Gaseous Form', 'Ray of Frost'] }]);
    expect(spell('Ray of Frost')).toMatchObject({ duration: { rounds: 1 } });
  });

  it('Hypnotic Pattern: speed 0 while charmed and incapacitated', () => {
    const data = sheet();
    expect(fifthEditionSpeed(data, undefined, mods(data, 'Hypnotic Pattern')).value).toBe(0);
    expect(spell('Hypnotic Pattern').modifiers.filter((m) => m.kind === 'condition').map((m) => m.kind === 'condition' && m.condition)).toEqual(['charmed', 'incapacitated']);
  });

  it('Gaseous Form: a flying speed of 10 feet, resistance to nonmagical damage, advantage on Strength saves', () => {
    const data = sheet();
    expect(fifthEditionOtherSpeeds(data, undefined, mods(data, 'Gaseous Form'))).toEqual([{ kind: 'fly', feet: 10, sources: ['Gaseous Form'] }]);
    expect(defendedDamage(data, [spell('Gaseous Form')], 10, 'fire').amount).toBe(5);
    expect(defendedDamage(data, [spell('Gaseous Form')], 10, 'fire', { magical: true }).amount).toBe(10);
    expect(labels(sheetRollReasons(data, { kind: 'save', ability: 'str' }, mods(data, 'Gaseous Form')))).toEqual(['Gaseous Form:adv']);
    expect(fifthEditionSaveBreakdown(data, 'strength', mods(data, 'Gaseous Form')).total).toBe(fifthEditionSaveBreakdown(data, 'strength', mods(data)).total);
  });
});

describe('DIE: a die added to one roll', () => {
  it('Guidance and Resistance stay out of the table: an effect cannot carry a one-roll die yet', () => {
    expect(srdSpellEffect('Guidance')).toBeUndefined();
    expect(srdSpellEffect('Resistance')).toBeUndefined();
  });
});

describe('spellTakes: whom a spell works on', () => {
  it('goes by the creature type; one that is not known, or a limit of another kind, is never enough', () => {
    expect([spellTakes('Hold Person', 'humanoid'), spellTakes('Hold Person', 'beast'), spellTakes('Hold Person', null)]).toEqual([true, false, false]);
    expect([spellTakes('hold monster', 'beast'), spellTakes('Hold Monster', 'undead'), spellTakes('Hold Monster', null)]).toEqual([true, false, false]);
    expect(spellTakes('Hideous Laughter', 'humanoid')).toBe(false);
    expect(spellTakes('Fireball', null)).toBe(true);
  });
});
