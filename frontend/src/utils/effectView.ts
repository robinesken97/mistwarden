// Added for Mistwarden on 2026-12-12.
/** What the effects list says of a table effect (EffectView): the rounds left, what ends it, where it came from. */

import type { EffectView } from '@/types/effects';
import { effectUntil } from '@/utils/sheetMechanics';

/** "10 rounds left", "1 round left"; what a clockless effect lasts until ("until a long rest", "while concentrating"); "until ended" for none. */
export function effectLeft(view: Pick<EffectView, 'remainingRounds' | 'effect'>): string {
  if (view.remainingRounds !== null) return `${view.remainingRounds} ${view.remainingRounds === 1 ? 'round' : 'rounds'} left`;
  const duration = view.effect.duration;
  return effectUntil({ until: duration && 'until' in duration ? duration.until : undefined });
}

/** The grey line under an effect's name, its parts joined by " · ". */
export function effectMeta(view: EffectView): string {
  const source = view.effect.source.name;
  return [view.pending ? 'Waiting for the GM' : effectLeft(view), source !== view.effect.name ? source : ''].filter(Boolean).join(' · ');
}
