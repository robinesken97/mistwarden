// Added for Mistwarden on 2026-12-14.
/**
 * The hit points a healing spell rolls when cast: the library's `healing`
 * (grown by the slot, utils/spellDice.ts) plus the spellcasting ability
 * modifier where the spell adds it, plus the sheet's healing modifiers
 * (Disciple of Life), with every die at its highest where a feature says so
 * (Supreme Healing). Pure. A cantrip gets no modifiers: they ask for a spell
 * of 1st level or higher.
 */

import type { BreakdownTerm } from './rules/fifthEdition';
import { maximizeDice, maximizesHealing, spellHealTerms, type SourcedModifier } from './rules/effects';
import { spellHealing, type SpellHealingInput } from './spellDice';

export interface SpellHeal {
  /** What to roll: "2d8+3+4", or "16+3+4" with the dice at their highest. */
  expression: string;
  /** What the sheet's features add to the creature healed (Disciple of Life +4), named; the ability modifier is not one. */
  terms: BreakdownTerm[];
  /** The spellcasting ability modifier in the expression; 0 where the spell adds none. */
  abilityMod: number;
  /** The feature that made the dice count at their highest (Supreme Healing). */
  maximizedBy?: string;
  /** What the sheet's features heal the caster as well when the spell heals another creature (Blessed Healer +5), named; empty without one. */
  selfTerms: BreakdownTerm[];
}

export interface SpellHealInput extends SpellHealingInput {
  /** The sheet's spellcasting ability modifier (utils/rules/fifthEdition.ts spellcastingAbilityModifier). */
  abilityMod: number;
  mods: readonly SourcedModifier[];
  school?: string | null;
  classes?: readonly string[] | null;
  /** The caster's sheet, for a modifier's formula. */
  data?: unknown;
  /** The caster is shown the creature healed as down (0 hit points). */
  targetDown?: boolean;
}

const signed = (n: number) => `${n < 0 ? '-' : '+'}${Math.abs(n)}`;

/** The roll a cast of a healing spell makes, or null for a spell that heals nothing. */
export function spellHeal({ abilityMod, mods, school, classes, data, targetDown, ...healing }: SpellHealInput): SpellHeal | null {
  const base = spellHealing(healing);
  if (!base) return null;
  const facts = { level: healing.slotLevel ?? healing.spellLevel, school, classes };
  const terms = spellHealTerms(mods, facts, 'target', data);
  const maximizedBy = /\d+d\d+/.test(base.expression) ? maximizesHealing(mods, targetDown) : undefined;
  const mod = base.addsAbilityMod ? abilityMod : 0;
  const expression = [maximizedBy ? maximizeDice(base.expression) : base.expression, ...(mod ? [signed(mod)] : []), ...terms.map((t) => signed(t.amount))].join('');
  return { expression, terms, abilityMod: mod, ...(maximizedBy ? { maximizedBy } : {}), selfTerms: spellHealTerms(mods, facts, 'caster', data) };
}
