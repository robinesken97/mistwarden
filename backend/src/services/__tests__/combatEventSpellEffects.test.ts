// Added for Mistwarden on 2026-12-19.
/**
 * Which spells of the effects table (utils/rules/effects/srdSpells.ts) a combat event puts on a target that fails its save
 * or is hit (services/combatEvents.ts). The rule is a heuristic, the table having no field for "the target's, not the
 * caster's": this test sorts EVERY spell of the table into one of three lists (puts the effect on; left to the GM, with the
 * reason; asks no save or attack of a target), so a spell that drops out, or a new one in the table, fails here and is not
 * found by a table that gets nothing on its target.
 */

import { GM_JUDGES, harmsItsTarget } from '../combatEvents';
import { SRD_SPELL_EFFECT_NAMES, spellEffectFor, srdSpellEffect, srdSpellVariants } from '../../utils/rules/effects/srdSpells';

/** Spells whose effect on a target a failed save or a hit puts on, by the spell's own name (SRD 5.1): the rule takes them. */
const PUT_ON = [
  'bane', 'charm person', 'confusion', 'enthrall', 'entangle', 'faerie fire', 'fear', 'feeblemind', 'flesh to stone', 'geas', 'hideous laughter', 'hold monster',
  'hold person', 'hypnotic pattern', 'irresistible dance', 'levitate', 'phantasmal killer', 'power word stun', 'ray of frost', 'sleep', 'slow', 'sunburst', 'web', 'weird',
];
/** Spells that ask a save or an attack and are left to the GM, each with its reason. */
const LEFT_TO_THE_GM: Record<string, string> = {
  'delayed blast fireball': 'the table\'s effect is the caster\'s bead',
  'spiritual weapon': 'the table\'s effect is the caster\'s weapon',
  'heat metal': 'only who keeps the object is touched',
  'dominate beast': 'the row must hand over control, and the request names nobody',
  'dominate person': 'the row must hand over control, and the request names nobody',
  'dominate monster': 'the row must hand over control, and the request names nobody',
  'blindness/deafness': 'a spell of variants: the request names none',
  'bestow curse': 'a spell of variants: the request names none',
  'contagion': 'a spell of variants: the request names none',
  'enlarge/reduce': 'a spell of variants: the request names none (an unwilling creature saves against it)',
};
/** Every other spell of the table: no save and no attack against a target (a willing creature, the caster, a place), so nothing for a failed save to put on. */
const NO_SAVE_OR_ATTACK = [
  'protection from energy', 'enhance ability', 'fire shield', 'false life', 'mind blank', 'protection from poison', 'stoneskin', 'heroism', 'blink',
  'regenerate', 'time stop', 'aid', 'bless', 'darkvision', 'haste', 'barkskin', 'longstrider', 'mage armor', 'hunter\'s mark', 'divine favor', 'branding smite',
  'shield of faith', 'shield', 'invisibility', 'greater invisibility', 'blur', 'sanctuary', 'spider climb', 'true seeing', 'fly', 'foresight', 'beacon of hope',
  'protection from evil and good', 'warding bond', 'mislead', 'gaseous form', 'pass without trace', 'heroes\' feast', 'holy aura', 'water breathing', 'water walk', 'etherealness',
];

const BASE_NAMES = [...new Set(SRD_SPELL_EFFECT_NAMES.map((n) => n.replace(/ \(.*\)$/, '')))];
/** What a combat event puts on for a spell, by the rule: the effect the table gives, if it harms its target and the GM does not judge it. */
const putsOn = (name: string) => !GM_JUDGES.has(name) && !!spellEffectFor(name) && harmsItsTarget(srdSpellEffect(name)!);

describe('what a combat event puts on a target, by spell', () => {
  it('sorts every spell of the table into one of three lists, so a new one, or one the rule drops, is seen here', () => {
    const all = [...PUT_ON, ...Object.keys(LEFT_TO_THE_GM), ...NO_SAVE_OR_ATTACK];
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...BASE_NAMES].sort());
  });

  it('puts the effect on for each spell of the first list, Faerie Fire and Bane included', () => {
    expect(PUT_ON.filter((n) => !putsOn(n))).toEqual([]);
  });

  it('puts nothing on for a spell left to the GM, whatever the reason', () => {
    expect(Object.keys(LEFT_TO_THE_GM).filter((n) => putsOn(n))).toEqual([]);
    const several = Object.entries(LEFT_TO_THE_GM).filter(([, why]) => why.startsWith('a spell of variants')).map(([n]) => n);
    expect(several.filter((n) => !!spellEffectFor(n))).toEqual([]);
    for (const name of several) expect(srdSpellVariants(name).length).toBeGreaterThan(1);
  });

  it('puts nothing on for a spell that asks no save or attack of a target, as the rule reads the table', () => {
    expect(NO_SAVE_OR_ATTACK.filter((n) => putsOn(n))).toEqual([]);
  });

  it('takes Charm Person by its condition (the table gives it no tone) and Invisibility, which has one, by neither', () => {
    expect(harmsItsTarget(srdSpellEffect('charm person')!)).toBe(true);
    expect(harmsItsTarget(srdSpellEffect('invisibility')!)).toBe(false);
  });
});
