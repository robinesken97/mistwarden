// Added for Mistwarden on 2027-01-01.
/** The words of the optional rules kept with the table rules (utils/rules/tableRules.ts), for their rows in the Rules tab (RulesSettings). */

import type { OptionalTableRule } from '@/utils/rules/tableRules';

interface Row { rule: OptionalTableRule; label: string; hint: string; on: string; off: string }

export const OPTIONAL_TABLE_RULE_ROWS: readonly Row[] = [
  { rule: 'lastingInjuries', label: 'Lasting injury prompts', hint: 'A card for you alone as a character takes a critical hit or drops to 0 hit points. A table named Lasting injuries is offered with it.', on: 'You are prompted for lasting injuries now.', off: 'No lasting injury prompts now.' },
  { rule: 'shockPrompts', label: 'Shock prompts', hint: 'A card for you alone as a character takes half their hit point maximum or more at once. A table named Shock effects is offered with it.', on: 'You are prompted for shock saves now.', off: 'No shock prompts now.' },
  { rule: 'potionMixing', label: 'Mixed potions', hint: 'A card for you alone as a character drinks a potion while another may still work. It offers your table Potions mixed.', on: 'You are prompted for mixed potions now.', off: 'Mixed potions bring no prompt now.' },
  { rule: 'scrollMishaps', label: 'Failed scrolls', hint: 'A card for you alone as a Spell Scroll fails. It offers your table Failed scrolls.', on: 'You are prompted for failed scrolls now.', off: 'Failed scrolls bring no prompt now.' },
  { rule: 'fortuneDice', label: 'Fortune dice', hint: '5 plus half the level, new at each level. One adds a d6 to a roll or turns a failed death save.', on: 'Characters have fortune dice now.', off: 'Characters have no fortune dice now.' },
  { rule: 'crowdAttacks', label: 'Crowd attacks', hint: 'A creature’s attack says how many of a crowd hit, and rolls their damage together.', on: 'Crowds hit by their number now.', off: 'Every attack is rolled by itself now.' },
  { rule: 'firearms', label: 'Reloading and spray fire', hint: 'For weapons with the property Reload (6), or another number, and Spray fire.', on: 'Firearms are reloaded now.', off: 'Firearms are not counted now.' },
  { rule: 'rearAdvantage', label: 'Facing', hint: 'An attack from behind the way a token faces has advantage. Square grids only.', on: 'Attacks from behind have advantage now.', off: 'Facing counts for nothing now.' },
];
