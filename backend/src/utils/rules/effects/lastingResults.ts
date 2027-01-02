// Added for Mistwarden on 2027-01-02. Duplicated directory: see model.ts.
/** On its own, without an import that runs: lasting.ts and srdSpells.ts both read it as they load, and each reaches the other through fifthEdition.ts. */

import type { AbilityKey, Modifier } from './model';

/** What a failed save against a spell leaves on a character's sheet, as no table effect lowers a score: the spell's name, what it does, and the save repeated every `days`. */
export const LASTING_RESULTS = {
  feeblemind: {
    name: 'Feeblemind', ability: 'int', days: 30,
    modifiers: [{ kind: 'set', target: 'score.int', value: 1 }, { kind: 'set', target: 'score.cha', value: 1 }, { kind: 'knack', does: 'noCasting' }] as Modifier[],
  },
} as const satisfies Record<string, { name: string; ability: AbilityKey; days: number; modifiers: Modifier[] }>;
