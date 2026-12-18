// Added for Mistwarden on 2026-12-11.
/**
 * The ruleset picker's presets (2014, 2024) and Custom, which is whatever the
 * values say when they match neither. Mirrors the server's RULE_DEFAULTS and
 * policies (backend validators/campaigns.ts); only stored and shown so far.
 */

import type { ContentPolicy, LibraryEdition, RuleParams } from '@/types/librarySources';

export type Ruleset = LibraryEdition | 'custom';

export const RULES_2014: RuleParams = {
  exhaustion: '2014-levels', surprise: '2014-skip-turn', grapple: '2014-contest', oneSlotPerTurn: false, heroicInspiration: false, bloodied: false,
};
export const RULES_2024: RuleParams = {
  exhaustion: '2024-stacking', surprise: '2024-disadvantage-initiative', grapple: '2024-save', oneSlotPerTurn: true, heroicInspiration: true, bloodied: true,
};

/**
 * What picking a ruleset saves: its edition, its rule parameters and its content policy (2024 keeps 2014 books as the fallback).
 * The five equipment cost settings (utils/rules/equipCosts.ts) are house settings, no part of an edition, and are left
 * out of the presets on purpose: the server merges the rules one level deep, so a preset that carried them would put
 * their defaults over what the table set when it is picked.
 */
export const RULESET_PRESETS: Record<LibraryEdition, { edition: LibraryEdition; rules: RuleParams; contentPolicy: ContentPolicy }> = {
  '2014': { edition: '2014', rules: RULES_2014, contentPolicy: '2014-only' },
  '2024': { edition: '2024', rules: RULES_2024, contentPolicy: '2024-legacy-fallback' },
};
// Keep the 2024 policy as the server's defaultContentPolicy (backend validators/campaigns.ts).

/** A campaign's parameters as stored: one left out has its 2014 value. */
export const withDefaults = (rules?: Partial<RuleParams>): RuleParams => ({ ...RULES_2014, ...rules });

// The preset's own keys: a stored house setting is not compared.
const same = (a: RuleParams, b: RuleParams) => (Object.keys(b) as (keyof RuleParams)[]).every((k) => a[k] === b[k]);

/** The ruleset the values make: a preset when edition and every edition parameter match it, else Custom. */
export function derivePreset(edition: LibraryEdition, rules?: Partial<RuleParams>): Ruleset {
  return same(withDefaults(rules), RULESET_PRESETS[edition].rules) ? edition : 'custom';
}

export const CONTENT_POLICY_OPTIONS = [['2014-only', '2014 only'], ['2024-strict', '2024 only'], ['2024-legacy-fallback', '2024 + 2014']] as const;

export const CONTENT_POLICY_NOTES: Record<ContentPolicy, string> = {
  '2014-only': 'Only 2014 books are listed.',
  '2024-strict': 'Only 2024 books are listed, plus any 2014 book you allow below.',
  '2024-legacy-fallback': 'Both are listed. Where two books define one name, the 2024 one wins and the 2014 one fills the gaps.',
};

/** A parameter's label, its choices (the first is the 2014 one) and a short line, for the rows of the Rules tab and the create dialog. */
export const RULE_CHOICES = [
  { key: 'exhaustion', label: 'Exhaustion', note: 'Six levels, or a stacking penalty', options: [['2014-levels', 'Levels'], ['2024-stacking', 'Stacking']] },
  { key: 'surprise', label: 'Surprise', note: 'Skip a turn, or roll with disadvantage', options: [['2014-skip-turn', 'Skip turn'], ['2024-disadvantage-initiative', 'Disadvantage']] },
  { key: 'grapple', label: 'Grapple', note: 'An opposed check, or a saving throw', options: [['2014-contest', 'Contest'], ['2024-save', 'Save']] },
] as const;

export const RULE_SWITCHES = [
  { key: 'oneSlotPerTurn', label: 'One spell slot per turn', note: 'One spell cast with a slot each turn' },
  { key: 'heroicInspiration', label: 'Heroic inspiration', note: 'A reroll the character keeps' },
  { key: 'bloodied', label: 'Bloodied marker', note: 'Shown at half hit points or fewer' },
] as const;
