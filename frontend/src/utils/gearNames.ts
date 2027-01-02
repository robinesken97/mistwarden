// Added for Mistwarden on 2027-01-02.
/** A piece of gear found in the Item Library by the name a pack, a class or a person gives it. */
import type { ItemSummary } from '@/types/items';
import { nameKey } from '@/utils/onePerName';

/** A bracket at the end that only measures or bottles a thing: "(50 feet)", "(one sheet)", "(flask)"; not "(everburning)", which makes it another thing. */
const MEASURE = /\s*\((?:\d|one\b|flask|vial|bag\b|bottle)[^()]*\)\s*$/i;
/** "Rope, hempen (50 feet)" and "Hempen rope" are one thing: the words of a name in any order, a measure aside. */
const words = (name: string) => nameKey({ name: name.replace(MEASURE, '') }).trim().split(' ').sort().join(' ');

/** The listed item of that name: the exact one first, case and punctuation aside, then a mundane one of the same words. Never a hidden one, nor one another entry stands for. */
export function gearNamed(items: readonly ItemSummary[], name: string): ItemSummary | undefined {
  const listed = items.filter((i) => !i.sameAs && !i.hidden);
  const [exact, loose] = [nameKey({ name }), words(name)];
  return listed.find((i) => nameKey({ name: i.name }) === exact) ?? (loose ? listed.find((i) => !i.rarity && words(i.name) === loose) : undefined);
}
