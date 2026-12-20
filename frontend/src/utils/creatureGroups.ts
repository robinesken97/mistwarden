// ============================================
// Creatures listed in groups: Party, then the rules' words for a creature's attitude (Friendly, Indifferent, Hostile).
// The one helper of the dialogs that list creatures (Bring everyone here, Start Combat), so the order, the words and the
// sort stay the same in both. Those dialogs are the GM's: a player is never sent a disposition they may not know.
// ============================================

import { DISPOSITION_WORDS, tokenKind } from './tokenColours';

export type CreatureGroupKey = 'party' | keyof typeof DISPOSITION_WORDS | 'object';

export interface CreatureGroup<T> {
  key: CreatureGroupKey;
  label: string;
  items: T[];
}

const ORDER: CreatureGroupKey[] = ['party', 'friendly', 'neutral', 'hostile', 'object'];
const LABELS: Record<CreatureGroupKey, string> = { party: 'Party', ...DISPOSITION_WORDS, object: 'Objects' };

/** What a creature is listed by: its kind, its disposition, and the name the list shows. */
export interface CreatureFacts {
  type?: string | null;
  disposition?: string | null;
  name: string;
}

/**
 * The creatures in Party (player characters) and then one group per disposition, names sorted inside (numbers as numbers).
 * An empty group is left out. An object has a group of its own, last; a creature with no disposition stands among the Indifferent.
 */
export function groupCreatures<T>(items: readonly T[], facts: (item: T) => CreatureFacts): CreatureGroup<T>[] {
  const keyOf = (item: T): CreatureGroupKey => {
    const { type, disposition } = facts(item);
    if (type === 'object') return 'object';
    const kind = tokenKind(type, disposition);
    return kind === 'player' ? 'party' : kind === 'object' ? 'neutral' : kind;
  };
  const byName = (a: T, b: T) => facts(a).name.localeCompare(facts(b).name, undefined, { numeric: true, sensitivity: 'base' });
  return ORDER
    .map((key) => ({ key, label: LABELS[key], items: items.filter((item) => keyOf(item) === key).sort(byName) }))
    .filter((group) => group.items.length > 0);
}
