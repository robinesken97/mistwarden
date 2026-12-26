// Added for Mistwarden on 2026-12-26.
/**
 * A starting-equipment choice as the things in it, one inventory row each, so that each is read by its own name (the
 * SRD's armor, shield and weapons): "Shield and a holy symbol" is a shield and a holy symbol, "Two handaxes" two
 * handaxes. Only a class's equipment lines are read so: a background's list names one thing an entry.
 */

export interface GearRow { name: string; quantity: number }

const COUNTS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, ten: 10 };
// "and" before an article or a count starts another thing; "ball and chain" stays one.
const AND = /\s+and\s+(?=(?:an?|the|two|three|four|five|ten|\d+|quiver)\s)/i;
const AMMUNITION: Record<string, string> = { arrows: 'Arrows', bolts: 'Crossbow bolts' };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function gearRows(option: string): GearRow[] {
  const text = option.replace(/\s*\(if proficient\)/gi, '').trim();
  // A comma parts a list only where it ends in ", and" (the SRD's way): "Rope, hempen" is one thing.
  const listed = /,\s+and\s/i.test(text) ? text.split(/,\s+(?:and\s+)?/i) : [text];
  return listed.flatMap((part) => part.split(AND)).flatMap((raw): GearRow[] => {
    const thing = raw.trim().replace(/^an?\s+/i, '');
    if (!thing) return [];
    const quiver = /^quiver of (\d+) arrows$/i.exec(thing);
    if (quiver) return [{ name: 'Quiver', quantity: 1 }, { name: AMMUNITION.arrows, quantity: Number(quiver[1]) }];
    const counted = /^(two|three|four|five|ten|\d+)\s+(.+)$/i.exec(thing);
    if (!counted) return [{ name: capital(thing), quantity: 1 }];
    const quantity = COUNTS[counted[1].toLowerCase()] ?? Number(counted[1]);
    const what = counted[2];
    return [{ name: AMMUNITION[what.toLowerCase()] ?? capital(what.replace(/s$/i, '')), quantity }];
  });
}
