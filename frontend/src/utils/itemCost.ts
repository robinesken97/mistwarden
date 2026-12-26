// Added for Mistwarden on 2026-12-05.
// ============================================
// An Item Library item's cost, which the server keeps in copper pieces
// (costCp), as Library › Items shows and edits it: gold, silver and copper
// pieces (1 gp = 10 sp = 100 cp). No cost (null) is not a cost of 0.
// ============================================

/** Whole pieces, grouped by a point from five digits on, whatever the locale (SI-style, Robin 13.12.): 4000 → "4000", 30000 → "30.000". */
export const groupThousands = (n: number) => (n < 10_000 ? String(n) : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'));

export interface Coins {
  gp: string;
  sp: string;
  cp: string;
}

/** The words of an amount below 0 (a debt, a sale): those of the same amount above it, with a minus sign before the first coin. */
const owed = (words: string) => `\u2212${words}`;

/** 520 → "5 gp 2 sp"; −520 → "−5 gp 2 sp"; 0 → "0 gp". */
export function coinsInWords(costCp: number): string {
  if (costCp < 0) return owed(coinsInWords(-costCp));
  const parts = [
    [Math.floor(costCp / 100), 'gp'],
    [Math.floor((costCp % 100) / 10), 'sp'],
    [costCp % 10, 'cp'],
  ] as const;
  const shown = parts.filter(([n]) => n > 0).map(([n, coin]) => `${groupThousands(n)} ${coin}`);
  return shown.length ? shown.join(' ') : '0 gp';
}

/** A Library row's price, in its largest whole coin: 150000 → "1500 gp", 150 → "15 sp", 5 → "5 cp"; no cost, no price. */
export function priceInBrief(costCp: number | null): string {
  if (costCp === null) return '';
  if (costCp < 0) return owed(priceInBrief(-costCp));
  const [n, coin] = costCp % 100 === 0 ? [costCp / 100, 'gp'] : costCp % 10 === 0 ? [costCp / 10, 'sp'] : [costCp, 'cp'];
  return `${groupThousands(n)} ${coin}`;
}

/**
 * A Library row's price slot: priceInBrief below 1000 gp ("400 gp", "15 sp"), then thousands (Robin 15.12.: "1.5k gp", "12.5k gp", "160k gp"), then millions
 * ("1M gp"). The exact cost is in the open row; no cost, no price.
 */
export function priceForRow(costCp: number | null): string {
  if (costCp === null) return '';
  if (costCp < 0) return owed(priceForRow(-costCp));
  const gp = costCp / 100;
  if (gp < 1000) return priceInBrief(costCp);
  // Two decimals below 10k, so 1250 stays itself ("1.25k").
  if (gp < 9995) return `${Math.round(gp / 10) / 100}k gp`;
  // One decimal, ".0" dropped; 999,950 gp and up round to the next unit.
  const compact = (n: number) => String(Math.round(n * 10) / 10);
  const thousands = Math.round(gp / 100) / 10;
  return gp >= 1_000_000 || thousands >= 1000 ? `${compact(gp / 1_000_000)}M gp` : `${compact(thousands)}k gp`;
}

/** The form's three boxes for a cost; empty boxes for none, and for a coin it has none of. */
export function coinsOf(costCp: number | null): Coins {
  if (costCp === null) return { gp: '', sp: '', cp: '' };
  // Free: 0 in the gold box, so it does not read as no cost.
  if (costCp === 0) return { gp: '0', sp: '', cp: '' };
  const box = (n: number) => (n === 0 ? '' : String(n));
  return { gp: box(Math.floor(costCp / 100)), sp: box(Math.floor((costCp % 100) / 10)), cp: box(costCp % 10) };
}

/**
 * The cost the boxes say, in copper: null when all three are empty, 'invalid'
 * when one holds anything but a whole number of pieces.
 */
export function costFromCoins(coins: Coins): number | null | 'invalid' {
  const boxes = [coins.gp, coins.sp, coins.cp].map((b) => b.trim());
  if (boxes.every((b) => b === '')) return null;
  if (boxes.some((b) => b !== '' && !/^\d+$/.test(b))) return 'invalid';
  const [gp, sp, cp] = boxes.map((b) => (b === '' ? 0 : Number(b)));
  return gp * 100 + sp * 10 + cp;
}
