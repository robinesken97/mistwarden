// Added for Mistwarden on 2026-12-11.
/**
 * What picking an edition (2014, 2024) saves, and the content policy's choices. Mirrors the server's RULE_DEFAULTS and
 * policies (backend validators/campaigns.ts). The six rule parameters are only stored so far: nothing reads them, so no
 * page shows them until something does.
 */

import type { ContentPolicy, LibraryEdition, RuleParams } from '@/types/librarySources';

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

export const CONTENT_POLICY_OPTIONS = [['2014-only', '2014 only'], ['2024-strict', '2024 only'], ['2024-legacy-fallback', '2024 + 2014']] as const;

export const CONTENT_POLICY_NOTES: Record<ContentPolicy, string> = {
  '2014-only': 'Only 2014 books are listed.',
  '2024-strict': 'Only 2024 books are listed, plus any 2014 book you allow.',
  '2024-legacy-fallback': 'Both are listed. Where two books define one name, the 2024 one wins and the 2014 one fills the gaps.',
};
