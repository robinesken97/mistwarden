// Added for Mistwarden on 2026-12-12.
/** What the effects list says of a table effect (EffectView): the rounds left, what ends it, where it came from. */

import type { EffectView } from '@/types/effects';
import { effectUntil } from '@/utils/sheetMechanics';
import { pointsLeft, pointWard } from '@/utils/rules/effects/model';
import { ROUNDS_PER_DAY } from '@/utils/rules/effects/chance';
import { roundsInWords } from '@/utils/spells';
import { tokenDisplayName, type NamedToken } from '@/utils/tokenDisplayName';

/** "8 rounds", "1 round"; from an hour on in hours ("8 hours", as an area's time is said), from a day on in days ("7 days"): nobody counts 4800 rounds. */
export function timeSpan(rounds: number): string {
  // A begun hour or day is said whole.
  if (rounds >= 600 && rounds < ROUNDS_PER_DAY) return roundsInWords(Math.ceil(rounds / 600) * 600);
  if (rounds < ROUNDS_PER_DAY) return `${rounds} ${rounds === 1 ? 'round' : 'rounds'}`;
  const days = Math.ceil(rounds / ROUNDS_PER_DAY);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** "10 rounds left", "1 round left"; what a clockless effect lasts until ("Until a long rest", "While concentrating"); "Until ended" for none. */
export function effectLeft(view: Pick<EffectView, 'remainingRounds' | 'effect'>): string {
  if (view.remainingRounds !== null) return `${timeSpan(view.remainingRounds)} left`;
  const duration = view.effect.duration;
  return effectUntil({ until: duration && 'until' in duration ? duration.until : undefined });
}

/** "9 of 14 points left" of a ward with points of its own; undefined for any other effect, and where the viewer is not sent how many. */
export function wardLeft(effect: Parameters<typeof pointsLeft>[0]): string | undefined {
  const max = pointWard(effect)?.points;
  return typeof max === 'number' ? `${pointsLeft(effect)} of ${max} points left` : undefined;
}

/** The grey line under an effect's name, its parts joined by " · ". */
export function effectMeta(view: EffectView): string {
  const source = view.effect.source.name;
  return [view.pending ? 'Waiting for the DM' : effectLeft(view), source !== view.effect.name ? source : ''].filter(Boolean).join(' · ');
}

/** Who put an effect on the character of this sheet, where this member is told and it is someone else. */
export const sourceNameOf = (view: Pick<EffectView, 'sourceCharacterId' | 'sourceTokenId'>, characterId: string, nameOf: (id: string) => string | undefined): string | undefined =>
  [view.sourceCharacterId, view.sourceTokenId].flatMap((id) => (id && id !== characterId ? [nameOf(id)] : [])).find(Boolean);

/** The name of the creature a token or character id stands for, as the map shows it to this viewer. */
export function creatureNameOf(tokens: Readonly<Record<string, NamedToken & { characterId?: string | null }>>, id: string): string | undefined {
  const token = tokens[id] ?? Object.values(tokens).find((t) => t.characterId === id);
  return token && tokenDisplayName(token);
}
