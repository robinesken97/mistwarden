// Added for Mistwarden on 2027-01-01. Duplicated directory: see model.ts.
/**
 * Which triggers a moment without an attack sets off (model.ts Trigger, MOMENTS): a spell cast, a creature brought to 0 hit
 * points. Pure: the server knows the moment, and applies, asks or says what follows (services/moments.ts).
 */

import type { SourcedTrigger } from './evaluate';
import type { SpellMatch, TriggerMoment } from './model';

/** A spell as a trigger asks for it: the level it was cast at, its school, and the classes whose list it is on. */
export interface SpellFacts { level: number; school: string | null; lists: readonly string[] }
/** What happened. `spell`: the one cast, or the one that brought the creature to 0 hit points. */
export interface MomentFacts { on: TriggerMoment; spell?: SpellFacts }

const lower = (text: string | null | undefined): string => (text ?? '').trim().toLowerCase();

/** Whether the spell is one a trigger means. */
export const fitsSpell = (match: SpellMatch, { level, school, lists }: SpellFacts): boolean =>
  level >= (match.least ?? 0) && level <= (match.most ?? 9)
  && (!match.schools || match.schools.some((s) => lower(s) === lower(school)))
  && (!match.list || lists.some((l) => lower(l) === lower(match.list)));

/** Those of `triggers` (evaluate.ts collectTriggers) that this moment sets off. */
export const momentTriggers = (triggers: readonly SourcedTrigger[], facts: MomentFacts): SourcedTrigger[] =>
  triggers.filter(({ trigger: t }) => t.on === facts.on && (!t.spell || (!!facts.spell && fitsSpell(t.spell, facts.spell))));
