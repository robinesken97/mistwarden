// Added for Mistwarden on 2026-12-25.
import bullHorns from './bull-horns.svg?url';
import clawSlashes from './claw-slashes.svg?url';
import fangs from './fangs.svg?url';
import horseshoe from './horseshoe.svg?url';
import reptileTail from './reptile-tail.svg?url';

// An item's name ("Horn of Blasting") is no creature's attack.
const CREATURE_ATTACKS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:bite|fangs)\b/i, fangs],
  [/^claws?\b/i, clawSlashes],
  [/^(?:hoof|hooves)\b(?! of\b)/i, horseshoe],
  [/^horns?\b(?! of\b)/i, bullHorns],
  [/^tail\b(?! of\b)/i, reptileTail],
];

/** The symbol of a creature's own attack by its name (rules §5): the sheet's form and the log draw the same one. */
export const creatureGlyph = (name: string): string | undefined => CREATURE_ATTACKS.find(([called]) => called.test(name.trim()))?.[1];
