/**
 * Material components of SRD 5.1 (Spellcasting, "Material (M)"): what a
 * spell's component line asks for, and whether a character's inventory
 * provides it. A component pouch or a spellcasting focus stands in for
 * materials, but not for one with a cost, which the character must have; a
 * consumed one must be provided for every casting. Where the text speaks of
 * an amount (diamonds, dust, "together worth", a total value), several pieces
 * add up to the price; a single named piece has to be worth it alone. A pair
 * is two pieces. Verbal and somatic
 * components are not looked at, nor whether a hand is free.
 *
 * Asked at a cast through effects/castMaterials.ts, by the campaign's
 * `materialComponents` rule.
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
  /** Each price named, in the order of the text; a pair priced "each" counts twice. */
  pricesCp: number[];
  /** For each entry of `pricesCp`: several pieces may add up to it. */
  addsUp: boolean[];
  /** The text says the spell consumes it. */
  consumed: boolean;
}

/** `off` asks for nothing, `costly` for priced and consumed materials, `all` for every material. */
export type ComponentMode = 'off' | 'costly' | 'all';

/** What is read of an inventory row (a 5E sheet's `inventory`); `value` is in gold pieces, per piece. */
export interface CarriedItem {
  /** A row without a name is no material, pouch or focus. */
  name?: string;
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
  /**
   * The carried pieces that are the material, and how many of each; empty
   * where none was needed or a pouch or focus stood in. With `usedUp` they are
   * the fewest pieces that reach the prices.
   */
  materials: CarriedPiece[];
}

export interface CarriedPiece {
  name: string;
  count: number;
}

const COPPER: Readonly<Record<string, number>> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };

const POUCHES = ['component pouch', 'components pouch'];
const ARCANE = ['arcane focus', 'crystal', 'orb', 'rod', 'staff', 'wand'];
const DRUIDIC = ['druidic focus', 'sprig of mistletoe', 'sprig of holly', 'totem', 'wooden staff', 'yew wand'];
const HOLY = ['holy symbol', 'amulet', 'emblem', 'reliquary'];
/** SRD 5.1, Equipment, the Tools table: the musical instruments, each a bard's focus. */
export const INSTRUMENTS = ['bagpipes', 'drum', 'dulcimer', 'flute', 'lute', 'lyre', 'horn', 'pan flute', 'shawm', 'viol'];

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
  const pricesCp: number[] = [];
  const addsUp: boolean[] = [];
  let from = 0;
  for (const m of text.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)\s*(cp|sp|ep|gp|pp)\b/gi)) {
    const price = Number(m[1].replace(/,/g, '')) * COPPER[m[2].toLowerCase()];
    // What the price is said of: the text since the price before it.
    const of = text.slice(from, m.index).toLowerCase();
    from = m.index + m[0].length;
    const after = text.slice(from);
    const pair = /\bpair of\b/.test(of) && /^\s*each\b/i.test(after);
    for (let i = pair ? 2 : 1; i > 0; i--) {
      pricesCp.push(price);
      addsUp.push(!pair && isAmount(of, after));
    }
  }
  return {
    text,
    costCp: pricesCp.length ? pricesCp.reduce((sum, price) => sum + price, 0) : null,
    pricesCp,
    addsUp,
    consumed: /\bconsum(?:e|es|ed)\b/i.test(text),
  };
}

const isPlural = (word: string | undefined): boolean => !!word && word.length > 3 && /[^su]s$/.test(word);

/**
 * Whether a price is said of an amount, which several pieces make up, rather
 * than of one named piece. `of` is the text before the price, `after` behind it.
 */
function isAmount(of: string, after: string): boolean {
  if (/^\s*each\b/i.test(after)) return false;
  if (/^\s*worth of\b/i.test(after) || /\b(dust|powder|powdered|together worth|total value)\b/.test(of)) return true;
  // "a statuette decorated with gems" is one piece, whatever it is made of.
  if (/\b(made|decorated|constructed)\b/.test(of)) return false;
  const said = of.split(/\bworth\b/)[0].match(/[a-z]+/g) ?? [];
  // "Diamonds worth", or a list that opens with a plural ("Herbs, oils, and incense").
  const first = said.find((word) => word !== 'and' && word !== 'rare');
  return isPlural(said[said.length - 1]) || isPlural(first);
}

/** Lower case words without punctuation or a plural s, so "Diamonds" and "diamond" are one word. */
function words(text: string): string {
  return text.toLowerCase().replace(/(\d),(?=\d)/g, '$1').replace(/(\d)([a-z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .join(' ');
}

/** An item's name as it is compared: without what stands in parentheses ("Diamond (300 gp)"). */
const nameOf = (item: CarriedItem): string => words(String(item.name ?? '').replace(/\([^)]*\)/g, ' '));

/** Whether the item's whole name stands in the material text. */
const namedIn = (item: CarriedItem, text: string): boolean => {
  const name = nameOf(item);
  return name.length > 2 && ` ${words(text)} `.includes(` ${name} `);
};

const isOneOf = (item: CarriedItem, names: readonly string[]): boolean => {
  const name = nameOf(item);
  return names.some((n) => words(n) === name);
};

/** Carried pieces of one row and what each is worth, in copper pieces. */
interface Stock {
  name: string;
  worth: number;
  left: number;
}

/**
 * Takes one price from the stock and returns what is not covered. One piece
 * has to be worth it, the cheapest that is. Where pieces add up: the fewest
 * that reach it, the last one the cheapest that still does.
 */
function pay(stock: Stock[], price: number, addsUp: boolean, used: Map<Stock, number>): number {
  const take = (piece: Stock, count: number) => {
    piece.left -= count;
    used.set(piece, (used.get(piece) ?? 0) + count);
  };
  let due = price;
  // `stock` is sorted from the cheapest piece up.
  while (due > 0) {
    const one = stock.find((piece) => piece.left > 0 && piece.worth >= due);
    if (one) {
      take(one, 1);
      return 0;
    }
    if (!addsUp) return price;
    const dearest = [...stock].reverse().find((piece) => piece.left > 0 && piece.worth > 0);
    if (!dearest) return due;
    const count = Math.min(dearest.left, Math.ceil(due / dearest.worth) - 1) || 1;
    take(dearest, count);
    due -= count * dearest.worth;
  }
  return 0;
}

/**
 * Whether a cast may go on, for the class the spell is cast as (a focus
 * serves only its own class's spells). Priced materials: carried pieces named
 * in the text; a piece covers one price only, and a row without a value is
 * worth nothing.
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
  const has = (materials: CarriedPiece[]): ComponentAnswer => ({ ok: true, missing: null, usedUp: material.consumed, materials });
  const lacks = (costCp: number | null, pouchOrFocus: boolean): ComponentAnswer =>
    ({ ok: false, missing: { text: material.text, costCp, pouchOrFocus }, usedUp: false, materials: [] });
  const firstNamed = (): CarriedPiece[] => [{ name: String(named[0].name), count: 1 }];

  if (material.pricesCp.length) {
    const stock: Stock[] = named
      .map((item) => ({ name: String(item.name), worth: Math.round((item.value ?? 0) * 100), left: item.quantity ?? 1 }))
      .sort((a, b) => a.worth - b.worth);
    const used = new Map<Stock, number>();
    let short = 0;
    // Single pieces first, the dearest price first; amounts take what is left.
    const prices = material.pricesCp.map((price, i) => ({ price, addsUp: material.addsUp[i] }))
      .sort((a, b) => Number(a.addsUp) - Number(b.addsUp) || b.price - a.price);
    for (const { price, addsUp } of prices) short += pay(stock, price, addsUp, used);
    return short ? lacks(short, false) : has([...used].map(([piece, count]) => ({ name: piece.name, count })));
  }
  if (material.consumed) return named.length ? has(firstNamed()) : lacks(null, false);
  if (mode !== 'all') return none;
  const focus = CLASS_FOCUS[(className ?? '').trim().toLowerCase()] ?? [];
  if (carried.some((item) => isOneOf(item, POUCHES) || isOneOf(item, focus))) return none;
  return named.length ? { ...none, materials: firstNamed() } : lacks(null, true);
}
