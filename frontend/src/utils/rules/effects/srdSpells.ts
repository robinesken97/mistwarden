// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * What an SRD 5.1 spell does, as an effect to put on its targets
 * (`effect.apply`). Keyed by the spell's lower-case name. SRD names only: this
 * is a public repository, a book's spells belong to an instance's data.
 * Only spells with a mechanic the effect model carries are listed.
 *
 * shortcut: no upcasting (False Life's +5 per slot level above 1st), and
 * Heroism does not take its temporary hit points back when it ends. The
 * caller edits the effect it applies, as it does for any hand-made one.
 */

import type { Effect } from './model';

const SRD_SPELL_EFFECTS: Readonly<Record<string, Effect>> = {
  // "1d4 + 4 temporary hit points for the duration" (1 hour).
  'false life': {
    name: 'False Life', source: { kind: 'spell', name: 'False Life' }, duration: { rounds: 600 },
    modifiers: [{ kind: 'tempHp', amount: 4, dice: { count: 1, sides: 4 } }],
  },
  // Immune to being frightened, and "temporary hit points equal to your spellcasting ability modifier at the start of each of its turns"
  // (Charisma on both of the spell's lists, Bard and Paladin). Up to 1 minute, concentration.
  heroism: {
    name: 'Heroism', source: { kind: 'spell', name: 'Heroism' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'conditionImmunity', conditions: ['frightened'] }],
    hooks: [{ at: 'turnStart', of: 'target', action: { tempHp: { ability: 'cha' } } }],
  },
};

/** The names the table holds. */
export const SRD_SPELL_EFFECT_NAMES: readonly string[] = Object.keys(SRD_SPELL_EFFECTS);

/** The effect an SRD spell puts on its targets, as a fresh copy, or undefined for a spell the table lacks. */
export function srdSpellEffect(name: string): Effect | undefined {
  const effect = SRD_SPELL_EFFECTS[name.trim().toLowerCase()];
  return effect ? (JSON.parse(JSON.stringify(effect)) as Effect) : undefined;
}
