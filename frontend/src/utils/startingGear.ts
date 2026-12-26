// Added for Mistwarden on 2026-12-26.
/**
 * A starting-equipment choice as the things in it, one inventory row each, so that each is read by its own name (the
 * SRD's armor, shield and weapons): "Shield and a holy symbol" is a shield and a holy symbol, "Two handaxes" two
 * handaxes. A counted thing takes the name of the item that answers it (the campaign's items first, then the SRD's
 * weapons, armor and ammunition); where none does, the words stay as they are. Only a class's equipment lines are read
 * so: a background's list names one thing an entry. A kind of weapon ("any simple weapon") or "any other musical
 * instrument" stays as words here and carries what may be picked for it (`pick`).
 */

import { libraryWeaponStats, srdWeaponByName } from '@/utils/rules/effects/attacks';
import { srdArmorByName } from '@/utils/rules/fifthEdition';
import { INSTRUMENTS } from '@/utils/rules/spellComponents';
import type { ItemSummary } from '@/types/items';

/** "Two simple melee weapons": two, each a simple melee one. */
export interface WeaponKind { category: 'simple' | 'martial' | 'instrument'; reach?: 'melee' | 'ranged'; count: number }
export interface GearRow { name: string; quantity: number; pick?: WeaponKind }

const COUNTS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, ten: 10 };
// "and" before an article or a count starts another thing; "ball and chain" stays one.
const AND = /\s+and\s+(?=(?:an?|the|two|three|four|five|ten|\d+|quiver)\s)/i;
const AMMUNITION: Record<string, string> = { arrows: 'Arrows', bolts: 'Crossbow bolts', 'crossbow bolts': 'Crossbow bolts' };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const singulars = (name: string) => [[/ves$/i, 'ff'], [/ves$/i, 'f'], [/ies$/i, 'y'], [/es$/i, ''], [/s$/i, '']]
  .flatMap(([end, as]) => ((end as RegExp).test(name) ? [name.replace(end as RegExp, as as string)] : []));

type Named = (name: string) => string | undefined;

const KIND = /^(?:any\s+)?(?:(two|three|four|five|ten|\d+)\s+)?(simple|martial)(?:\s+(melee|ranged))?\s+weapons?$/i;
const INSTRUMENT = /^(?:any\s+)?(?:other\s+)?musical instrument$/i;
const countOf = (word: string) => COUNTS[word.toLowerCase()] ?? Number(word);

/** The item a name stands for: the library's (the name as written, then its singular), else the SRD's. */
function itemsNamed(library: readonly string[]): Named {
  const listed = new Map(library.map((n) => [n.trim().toLowerCase(), n.trim()]));
  const srd = (name: string) => !!(srdWeaponByName(name) || srdArmorByName(name));
  return (name) => {
    const forms = [name, ...singulars(name)];
    const found = forms.map((f) => listed.get(f.toLowerCase())).find(Boolean);
    if (found) return found;
    const ammunition = AMMUNITION[name.toLowerCase()];
    if (ammunition) return ammunition;
    // The SRD's tables answer a plural too, so the singular is asked first.
    const known = [...singulars(name), name].find(srd);
    return known && capital(known);
  };
}

/** One thing of a line, without its article; `named` says whether an item answers it. */
function thingRows(raw: string, item: Named): { rows: GearRow[]; named: boolean } {
  const thing = raw.trim().replace(/^an?\s+/i, '');
  if (!thing) return { rows: [], named: true };
  const quiver = /^quiver of (\d+) arrows$/i.exec(thing);
  if (quiver) return { rows: [{ name: 'Quiver', quantity: 1 }, { name: item('arrows')!, quantity: Number(quiver[1]) }], named: true };
  const rope = /^(\d+) feet of (.+)$/i.exec(thing);
  if (rope) return { rows: [{ name: `${capital(rope[2])} (${rope[1]} feet)`, quantity: 1 }], named: true };
  const kind = KIND.exec(thing);
  if (kind) {
    const pick: WeaponKind = { category: kind[2].toLowerCase() as WeaponKind['category'], ...(kind[3] && { reach: kind[3].toLowerCase() as WeaponKind['reach'] }), count: kind[1] ? countOf(kind[1]) : 1 };
    return { rows: [{ name: capital(thing), quantity: 1, pick }], named: true };
  }
  if (INSTRUMENT.test(thing)) return { rows: [{ name: capital(thing), quantity: 1, pick: { category: 'instrument', count: 1 } }], named: true };
  const counted = /^(two|three|four|five|ten|\d+)\s+(.+)$/i.exec(thing);
  if (!counted) return { rows: [{ name: capital(thing), quantity: 1 }], named: !!item(thing) };
  const name = item(counted[2]);
  return name
    ? { rows: [{ name, quantity: countOf(counted[1]) }], named: true }
    : { rows: [{ name: capital(thing), quantity: 1 }], named: false };
}

export function gearRows(option: string, library: readonly string[] = []): GearRow[] {
  const item = itemsNamed(library);
  const text = option.replace(/\s*\(if proficient\)/gi, '').trim();
  let parts = [text];
  if (/,\s+and\s/i.test(text)) parts = text.split(/,\s+(?:and\s+)?/i);
  else if (text.includes(',')) {
    // Without the serial comma a list parts only where every part names an item: "Rope, hempen" is one thing.
    const all = text.split(/,\s*|\s+and\s+/i);
    if (all.every((part) => thingRows(part, item).named)) parts = all;
  }
  return parts.flatMap((part) => part.split(AND)).flatMap((part) => thingRows(part, item).rows);
}

/** The library's mundane weapons of a kind, by name: what may be picked for it. */
export function weaponsFor(items: readonly ItemSummary[], kind: WeaponKind): ItemSummary[] {
  return items.filter((i) => {
    if (i.kind !== 'weapon' || i.rarity || i.requiresAttunement) return false;
    // A net deals no damage, so the SRD table says what it is.
    const stats = libraryWeaponStats(i) ?? srdWeaponByName(i.name);
    return !!stats && stats.category === kind.category && (!kind.reach || stats.ranged === (kind.reach === 'ranged'));
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** What may be picked for a kind, with the library's item where it has one: the SRD's instruments stand without. */
export function picksFor(items: readonly ItemSummary[], kind: WeaponKind): Array<{ name: string; item?: ItemSummary }> {
  if (kind.category !== 'instrument') return weaponsFor(items, kind).map((item) => ({ name: item.name, item }));
  return INSTRUMENTS.map(capital).map((name) => ({ name, item: items.find((i) => !i.rarity && i.name.toLowerCase() === name.toLowerCase()) }));
}
