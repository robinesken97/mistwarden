// Added for Mistwarden on 2026-12-19.
/**
 * Which spells of the effects table (utils/rules/effects/srdSpells.ts) a combat event puts on a target that fails its save
 * or is hit (services/combatEvents.ts). The rule is a heuristic, the table having no field for "the target's, not the
 * caster's": this test lists every table spell that asks a save or an attack (SRD 5.1) and where each one goes, so a spell
 * that drops out, or a new one in the table, is seen here and not by a table that finds nothing on its target.
 */

import { GM_JUDGES, harmsItsTarget } from '../combatEvents';
import { SRD_SPELL_EFFECT_NAMES, spellEffectFor, srdSpellEffect, srdSpellVariants } from '../../utils/rules/effects/srdSpells';

/** The spells of the table that ask a saving throw or a spell attack of a target (SRD 5.1), by the spell's own name. */
const WITH_SAVE_OR_ATTACK = [
  'bane', 'bestow curse', 'blindness/deafness', 'charm person', 'confusion', 'delayed blast fireball', 'dominate beast', 'dominate monster',
  'dominate person', 'enlarge/reduce', 'enthrall', 'entangle', 'faerie fire', 'fear', 'flesh to stone', 'heat metal', 'hideous laughter',
  'hold monster', 'hold person', 'hypnotic pattern', 'irresistible dance', 'phantasmal killer', 'power word stun', 'ray of frost', 'sleep',
  'slow', 'spiritual weapon', 'sunburst', 'web', 'weird',
];

const tableName = (name: string) => SRD_SPELL_EFFECT_NAMES.some((n) => n === name || n.startsWith(`${name} (`));

describe('what a combat event puts on a target, by spell', () => {
  it('names only spells the table holds', () => {
    expect(WITH_SAVE_OR_ATTACK.filter((n) => !tableName(n))).toEqual([]);
  });

  it('puts the effect on for every spell below, Faerie Fire and Bane included', () => {
    const puts = WITH_SAVE_OR_ATTACK.filter((n) => !GM_JUDGES.has(n) && !!spellEffectFor(n) && harmsItsTarget(srdSpellEffect(n)!));
    expect(puts).toEqual([
      'bane', 'charm person', 'confusion', 'enthrall', 'entangle', 'faerie fire', 'fear', 'flesh to stone', 'hideous laughter', 'hold monster',
      'hold person', 'hypnotic pattern', 'irresistible dance', 'phantasmal killer', 'power word stun', 'ray of frost', 'sleep', 'slow', 'sunburst', 'web', 'weird',
    ]);
  });

  it('leaves a spell whose effect is the caster\'s own: the bead of Delayed Blast Fireball, the weapon of Spiritual Weapon', () => {
    const own = WITH_SAVE_OR_ATTACK.filter((n) => !GM_JUDGES.has(n) && !!spellEffectFor(n) && !harmsItsTarget(srdSpellEffect(n)!));
    expect(own).toEqual(['delayed blast fireball', 'spiritual weapon']);
  });

  it('leaves to the GM what only they can judge (who keeps the object, who controls the creature), and a spell of several effects, whose request names none', () => {
    expect(WITH_SAVE_OR_ATTACK.filter((n) => GM_JUDGES.has(n))).toEqual(['dominate beast', 'dominate monster', 'dominate person', 'heat metal']);
    const several = WITH_SAVE_OR_ATTACK.filter((n) => !spellEffectFor(n));
    expect(several).toEqual(['bestow curse', 'blindness/deafness', 'enlarge/reduce']);
    for (const name of several) expect(srdSpellVariants(name).length).toBeGreaterThan(1);
  });

  it('takes Charm Person by its condition (the table gives it no tone) and Invisibility, which has one, by neither', () => {
    expect(harmsItsTarget(srdSpellEffect('charm person')!)).toBe(true);
    expect(harmsItsTarget(srdSpellEffect('invisibility')!)).toBe(false);
  });
});
