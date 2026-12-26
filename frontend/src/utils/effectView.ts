// Added for Mistwarden on 2026-12-12.
/** What the effects list says of a table effect (EffectView): the rounds left, what ends it, where it came from. */

import type { EffectView } from '@/types/effects';
import { effectUntil } from '@/utils/sheetMechanics';
import { ROUNDS_PER_DAY } from '@/utils/rules/effects/chance';

/** "8 rounds", "1 round"; from a day on in days ("7 days"): nobody counts 100800 rounds. */
export function timeSpan(rounds: number): string {
  if (rounds < ROUNDS_PER_DAY) return `${rounds} ${rounds === 1 ? 'round' : 'rounds'}`;
  const days = Math.ceil(rounds / ROUNDS_PER_DAY);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** "10 rounds left", "1 round left"; what a clockless effect lasts until ("until a long rest", "while concentrating"); "until ended" for none. */
export function effectLeft(view: Pick<EffectView, 'remainingRounds' | 'effect'>): string {
  if (view.remainingRounds !== null) return `${timeSpan(view.remainingRounds)} left`;
  const duration = view.effect.duration;
  return effectUntil({ until: duration && 'until' in duration ? duration.until : undefined });
}

/** The grey line under an effect's name, its parts joined by " · ". */
export function effectMeta(view: EffectView): string {
  const source = view.effect.source.name;
  return [view.pending ? 'Waiting for the DM' : effectLeft(view), source !== view.effect.name ? source : ''].filter(Boolean).join(' · ');
}
