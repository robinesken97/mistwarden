/**
 * Material components of SRD 5.1 (Spellcasting, "Material (M)"): what a
 * spell's component line asks for, and whether a character's inventory
 * provides it. A component pouch or a spellcasting focus stands in for
 * materials, but not for one with a cost, which the character must have; a
 * consumed one must be provided for every casting. Verbal and somatic
 * components are not looked at, nor whether a hand is free.
 *
 * Nothing calls this yet: the cast prompt will.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/spellComponents.ts
 *   frontend/src/utils/rules/spellComponents.ts
 * byte for byte. backend/src/utils/rules/__tests__/spellComponents.test.ts
 * compares the two.
 * ---------------------------------------------------------------------------
 */

export interface SpellMaterial {
  /** The text in the parentheses; empty where the line names M and nothing else. */
  text: string;
  /** The prices named in the text, in copper pieces, added up; null where it names none. */
  costCp: number | null;
  /** Each price named, in the order of the text. */
  pricesCp: number[];
  /** The text says the spell consumes it. */
  consumed: boolean;
}

/** `off` asks for nothing, `costly` for priced and consumed materials, `all` for every material. */
export type ComponentMode = 'off' | 'costly' | 'all';

/** What is read of an inventory row (a 5E sheet's `inventory`); `value` is in gold pieces, per piece. */
export interface CarriedItem {
  name: string;
  quantity?: number;
  value?: number;
}

export interface MissingComponent {
  text: string;
  /** What is not covered by any carried item, in copper pieces; null where the material has no price. */
  costCp: number | null;
  /** A component pouch or a focus of the class would do instead. */
  pouchOrFocus: boolean;
}

export interface ComponentAnswer {
  ok: boolean;
  missing: MissingComponent | null;
  /** The cast goes on and uses its material up. */
  usedUp: boolean;
  /** The names of the carried items that are the material; empty where none was needed or a pouch or focus stood in. */
  materials: string[];
}

const COPPER: Readonly<Record<string, number>> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };

const POUCHES = ['component pouch', 'components pouch'];
const ARCANE = ['arcane focus', 'crystal', 'orb', 'rod', 'staff', 'wand'];
const DRUIDIC = ['druidic focus', 'sprig of mistletoe', 'sprig of holly', 'totem', 'wooden staff', 'yew wand'];
const HOLY = ['holy symbol', 'amulet', 'emblem', 'reliquary'];
const INSTRUMENTS = ['bagpipes', 'drum', 'dulcimer', 'flute', 'lute', 'lyre', 'horn', 'pan flute', 'shawm', 'viol'];

/** The focus each class may use; a class not listed (a ranger, among others) has none. */
const CLASS_FOCUS: Readonly<Record<string, readonly string[]>> = {
  sorcerer: ARCANE, warlock: ARCANE, wizard: ARCANE, druid: DRUIDIC, cleric: HOLY, paladin: HOLY, bard: INSTRUMENTS,
};

/** The material of a component line ("V, S, M (a pearl worth at least 100gp)"), or null where it has none. */
export function materialOf(components: string | null | undefined): SpellMaterial | null {
  const line = typeof components === 'string' ? components : '';
  // The letters stand before the parentheses; an M inside them is no component.
  const open = line.indexOf('(');
  if (!/\bM\b/.test(open < 0 ? line : line.slice(0, open))) return null;
  const close = line.lastIndexOf(')');
  const text = open < 0 ? '' : line.slice(open + 1, close > open ? close : line.length).trim();
  const pricesCp = [...text.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)\s*(cp|sp|ep|gp|pp)\b/gi)]
    .map((m) => Number(m[1].replace(/,/g, '')) * COPPER[m[2].toLowerCase()]);
  return {
    text,
    costCp: pricesCp.length ? pricesCp.reduce((sum, price) => sum + price, 0) : null,
    pricesCp,
    consumed: /\bconsum(?:e|es|ed)\b/i.test(text),
  };
}

/** Lower case words without punctuation or a plural s, so "Diamonds" and "diamond" are one word. */
function words(text: string): string {
  return text.toLowerCase().replace(/(\d),(?=\d)/g, '$1').replace(/(\d)([a-z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .join(' ');
}

/** An item's name as it is compared: without what stands in parentheses ("Diamond (300 gp)"). */
const nameOf = (item: CarriedItem): string => words(item.name.replace(/\([^)]*\)/g, ' '));

/** Whether the item's whole name stands in the material text. */
const namedIn = (item: CarriedItem, text: string): boolean => {
  const name = nameOf(item);
  return name.length > 2 && ` ${words(text)} `.includes(` ${name} `);
};

const isOneOf = (item: CarriedItem, names: readonly string[]): boolean => {
  const name = nameOf(item);
  return names.some((n) => words(n) === name);
};

/**
 * Whether a cast may go on, for the class the spell is cast as (a focus
 * serves only its own class's spells). Priced materials: one carried piece,
 * named in the text, worth at least each price; one piece covers one price.
 * A row without a value is worth nothing.
 */
export function componentCheck(
  components: string | null | undefined,
  mode: ComponentMode,
  inventory: readonly CarriedItem[] | null | undefined,
  className: string | null | undefined,
): ComponentAnswer {
  const material = mode === 'off' ? null : materialOf(components);
  const none: ComponentAnswer = { ok: true, missing: null, usedUp: false, materials: [] };
  if (!material) return none;
  const carried = (inventory ?? []).filter((item) => (item.quantity ?? 1) > 0);
  const named = carried.filter((item) => namedIn(item, material.text));
  const has = (materials: string[]): ComponentAnswer => ({ ok: true, missing: null, usedUp: material.consumed, materials });
  const lacks = (costCp: number | null, pouchOrFocus: boolean): ComponentAnswer =>
    ({ ok: false, missing: { text: material.text, costCp, pouchOrFocus }, usedUp: false, materials: [] });

  if (material.pricesCp.length) {
    const pieces = named.flatMap((item) => {
      const worth = Math.round((item.value ?? 0) * 100);
      const count = Math.min(item.quantity ?? 1, material.pricesCp.length);
      return Array.from({ length: count }, () => ({ name: item.name, worth }));
    }).sort((a, b) => a.worth - b.worth);
    const used: string[] = [];
    let short = 0;
    // Dearest price first, each covered by the cheapest piece that is worth it.
    for (const price of [...material.pricesCp].sort((a, b) => b - a)) {
      const at = pieces.findIndex((piece) => piece.worth >= price);
      if (at < 0) short += price;
      else used.push(pieces.splice(at, 1)[0].name);
    }
    return short ? lacks(short, false) : has(used);
  }
  if (material.consumed) return named.length ? has([named[0].name]) : lacks(null, false);
  if (mode !== 'all') return none;
  const focus = CLASS_FOCUS[(className ?? '').trim().toLowerCase()] ?? [];
  if (carried.some((item) => isOneOf(item, POUCHES) || isOneOf(item, focus))) return none;
  return named.length ? { ...none, materials: [named[0].name] } : lacks(null, true);
}
