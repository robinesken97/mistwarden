// Added for Mistwarden on 2026-12-26.
/** Which of the DM's event prompts (validators/eventPrompts.ts) a moment at the table calls for. Pure. */

import type { EventPrompt } from '../validators/eventPrompts';

type Who = 'character' | 'creature';

/** A change of a creature's own hit points, those of a borrowed form and temporary ones left out, or the end of its turn. */
export type PromptMoment =
  | {
    kind: 'hitPoints'; who: Who; before: number; after: number; max: number;
    /** The damage that reached its own hit points, what went past 0 included; 0 for healing and a typed number. */
    damage: number;
    critical: boolean;
  }
  | { kind: 'turnEnd'; who: Who };

function happened(prompt: EventPrompt, moment: PromptMoment): boolean {
  if (moment.kind === 'turnEnd') return prompt.when === 'turnEnd';
  const { before, after, max, damage, critical } = moment;
  const half = Math.floor(max / 2);
  switch (prompt.when) {
    case 'half': return max > 0 && before > half && after <= half;
    case 'zero': return before > 0 && after <= 0;
    case 'critical': return critical;
    case 'bigHit': return prompt.amount !== undefined && damage >= prompt.amount;
    default: return false;
  }
}

/** The prompts switched on that this moment calls for, in the DM's order. */
export const promptsAfter = (prompts: readonly EventPrompt[], moment: PromptMoment): EventPrompt[] =>
  prompts.filter((p) => p.on && (p.who === 'both' || p.who === `${moment.who}s`) && happened(p, moment));
