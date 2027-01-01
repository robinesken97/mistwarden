// Added for Mistwarden on 2026-12-14.
// ============================================
// Price: an item's cost as the approved lists show it (mock filters, p14): a
// coin in its metal's colour (themes.ts COIN_HUES), the number in lining
// figures, the unit muted after it. `named`: the coin names its metal in a tooltip.
// The number is priceForRow's (thousands as "12.5k" in list slots) or, with
// `exact`, priceInBrief's (the whole number, "30.000"). `bare`: a row's second
// line, where the coin says the unit and the word is only read out.
// ============================================

import { coinsInWords, priceForRow, priceInBrief } from '@/utils/itemCost';
import { cn } from '@/utils/cn';
import { VALUE_WORD } from './AbilityWord';
import Tooltip from './Tooltip';

export type Coin = 'gp' | 'sp' | 'cp' | 'ep' | 'pp';

export const COIN_NAMES: Record<Coin, string> = { gp: 'Gold', sp: 'Silver', cp: 'Copper', ep: 'Electrum', pp: 'Platinum' };

// Whole class names, so Tailwind finds them. Flat, with a darker lower edge: one look for every coin, large or small (Robin 15.12.).
const COIN_FACE: Record<Coin, string> = { gp: 'bg-coin-gp', sp: 'bg-coin-sp', cp: 'bg-coin-cp', ep: 'bg-coin-ep', pp: 'bg-coin-pp' };

/**
 * A coin, 14 px (12 in a meta line). Beside its unit it is decoration; `named` (a coin on its own, a price outside a row
 * button) names its metal in a tap tooltip. Never named inside a button, which a tab stop and a tap would break.
 */
export function CoinIcon({ coin, size = 14, named = false }: { coin: Coin; size?: 12 | 14; named?: boolean }) {
  const face = (
      <i
        {...(named ? { role: 'img', 'aria-label': COIN_NAMES[coin] } : { 'aria-hidden': true })}
        className={cn(
          'block shrink-0 rounded-full shadow-[inset_0_-1px_0_rgb(0_0_0/0.25)]',
          size === 12 ? 'size-3' : 'size-3.5',
          COIN_FACE[coin],
        )}
      />
  );
  return named ? <Tooltip content={COIN_NAMES[coin]} tap>{face}</Tooltip> : face;
}

const AROUND = { 20: 'size-5', 24: 'size-6' } as const;

/** The coin with its unit's letters inside, as in the sheet's purse. */
export function UnitCoin({ coin, size, named = false }: { coin: Coin; size: 20 | 24; named?: boolean }) {
  const face = (
    <span
      className={cn('grid shrink-0 place-items-center rounded-full text-[10px] leading-none font-bold text-[#1c1c20] shadow-[inset_0_-2px_0_rgb(0_0_0/0.25)]', AROUND[size], COIN_FACE[coin])}
    >
      <span className="[text-box:trim-both_cap_alphabetic]">{coin.toUpperCase()}</span>
    </span>
  );
  return named ? <Tooltip content={COIN_NAMES[coin]} tap>{face}</Tooltip> : face;
}

export interface PriceProps {
  /** The cost in copper pieces, as the server keeps it; null is no price and draws nothing. */
  costCp: number | null;
  /** The whole number ("30.000 gp") rather than the list slot's short form ("12.5k gp"). */
  exact?: boolean;
  /** 12 px coin, for a price inside a 13 px meta line. */
  small?: boolean;
  /** The coin names its metal in a tap tooltip: only for a price that is not inside a button (a row's). */
  named?: boolean;
  /** The unit for a screen reader only: the coin alone says it (a Library row's second line, rules §5). */
  bare?: boolean;
  /** Variant D (pilot, canvas G [60280732]): the unit written inside the coin, after the number; the coin's diameter and letter size. */
  around?: 20 | 24;
  className?: string;
}

/** "5000 gp" as coin, number, muted unit; the words on their cap band, centred on the coin. */
export default function Price({ costCp, exact = false, small = false, named = false, bare = false, around, className }: PriceProps) {
  const text = exact ? priceInBrief(costCp) : priceForRow(costCp);
  if (!text) return null;
  const at = text.lastIndexOf(' ');
  const coin = text.slice(at + 1) as Coin;
  if (around) {
    // The exact price of a mixed sum keeps its coins ("15 gp 5 sp"), never one sum of the smallest.
    const pairs = exact ? coinsInWords(costCp!).match(/\S+ \S+/g)! : [text];
    return (
      <span className={cn('inline-flex items-center gap-3 whitespace-nowrap [font-variant-numeric:lining-nums_tabular-nums]', className)}>
        {pairs.map((pair) => {
          const [amount, unit] = pair.split(' ') as [string, Coin];
          return (
            <span key={unit} className="inline-flex items-center gap-1.5">
              <span className={cn('[text-box:trim-both_cap_alphabetic]', VALUE_WORD)}>{amount}</span>
              <UnitCoin coin={unit} size={around} named={named} />
            </span>
          );
        })}
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap [font-variant-numeric:lining-nums_tabular-nums]', className)}>
      <CoinIcon coin={coin} size={small ? 12 : 14} named={named} />
      <span className={cn('[text-box:trim-both_cap_alphabetic]', VALUE_WORD)}>
        {text.slice(0, at)} <span className={bare ? 'sr-only' : 'font-normal text-ink-muted'}>{coin}</span>
      </span>
    </span>
  );
}
