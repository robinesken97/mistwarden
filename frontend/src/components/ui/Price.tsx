// Added for Mistwarden on 2026-12-14.
// ============================================
// Price: an item's cost as the approved lists show it (mock filters, p14): a
// coin in its metal's colour (themes.ts COIN_HUES), the number in lining
// figures, the unit muted after it. `named`: the coin names its metal in a tooltip.
// The number is priceForRow's (thousands as "12.5k" in list slots) or, with
// `exact`, priceInBrief's (the whole number, "30.000").
// ============================================

import { priceForRow, priceInBrief } from '@/utils/itemCost';
import { cn } from '@/utils/cn';
import Tooltip from './Tooltip';

export type Coin = 'gp' | 'sp' | 'cp' | 'ep' | 'pp';

export const COIN_NAMES: Record<Coin, string> = { gp: 'Gold', sp: 'Silver', cp: 'Copper', ep: 'Electrum', pp: 'Platinum' };

// Whole class names, so Tailwind finds them. A lit face from the metal: lighter at the top left, darker at the rim.
const COIN_FACE: Record<Coin, string> = {
  gp: 'bg-coin-gp bg-[radial-gradient(circle_at_35%_30%,color-mix(in_srgb,var(--color-coin-gp)_30%,white),var(--color-coin-gp)_55%,color-mix(in_srgb,var(--color-coin-gp)_60%,black))]',
  sp: 'bg-coin-sp bg-[radial-gradient(circle_at_35%_30%,color-mix(in_srgb,var(--color-coin-sp)_30%,white),var(--color-coin-sp)_55%,color-mix(in_srgb,var(--color-coin-sp)_60%,black))]',
  cp: 'bg-coin-cp bg-[radial-gradient(circle_at_35%_30%,color-mix(in_srgb,var(--color-coin-cp)_30%,white),var(--color-coin-cp)_55%,color-mix(in_srgb,var(--color-coin-cp)_60%,black))]',
  ep: 'bg-coin-ep bg-[radial-gradient(circle_at_35%_30%,color-mix(in_srgb,var(--color-coin-ep)_30%,white),var(--color-coin-ep)_55%,color-mix(in_srgb,var(--color-coin-ep)_60%,black))]',
  pp: 'bg-coin-pp bg-[radial-gradient(circle_at_35%_30%,color-mix(in_srgb,var(--color-coin-pp)_30%,white),var(--color-coin-pp)_55%,color-mix(in_srgb,var(--color-coin-pp)_60%,black))]',
};

/**
 * A coin, 14 px (12 in a meta line). Beside its unit it is decoration; `named` (a coin on its own, a price outside a row
 * button) names its metal in a tap tooltip. Never named inside a button, which a tab stop and a tap would break.
 */
export function CoinIcon({ coin, size = 14, named = false }: { coin: Coin; size?: 12 | 14; named?: boolean }) {
  const face = (
      <i
        {...(named ? { role: 'img', 'aria-label': COIN_NAMES[coin] } : { 'aria-hidden': true })}
        className={cn(
          'block shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.3),inset_0_0_0_3px_rgb(255_255_255/0.16)]',
          size === 12 ? 'size-3' : 'size-3.5',
          COIN_FACE[coin],
        )}
      />
  );
  return named ? <Tooltip content={COIN_NAMES[coin]} tap>{face}</Tooltip> : face;
}

// Variant D's coins: diameter and letter size (letters from the type set: 11 and 12 px, bold, in the page colour on the metal).
const AROUND = { 20: 'size-5 text-[0.6875rem]', 24: 'size-6 text-xs' } as const;

/** Variant D's coin: the unit's letters inside the coin (pilot). */
export function UnitCoin({ coin, size, named = false, ink = false }: {
  coin: Coin; size: 20 | 24; named?: boolean;
  /** Pilot (/dev/pilot): the letters' whole ink centred (x-height top to the font's descent), not their x-height band. */
  ink?: boolean;
}) {
  const face = (
    <span
      className={cn('grid shrink-0 place-items-center rounded-full font-bold leading-none text-canvas shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.3),inset_0_0_0_3px_rgb(255_255_255/0.16)]', AROUND[size], COIN_FACE[coin])}
    >
      {/* All lowercase: the x-height band centred on the coin (ui rules §3; the cap band sat the letters 1 to 2 px low), the descenders hang below it. */}
      <span className={ink ? '[text-box:trim-both_ex_text]' : '[text-box:trim-both_ex_alphabetic]'}>{coin}</span>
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
  /** Variant D (pilot, canvas G [60280732]): the unit written inside the coin, after the number; the coin's diameter and letter size. */
  around?: 20 | 24;
  className?: string;
}

/** "5000 gp" as coin, number, muted unit; the words on their cap band, centred on the coin. */
export default function Price({ costCp, exact = false, small = false, named = false, around, className }: PriceProps) {
  const text = exact ? priceInBrief(costCp) : priceForRow(costCp);
  if (!text) return null;
  const at = text.lastIndexOf(' ');
  const coin = text.slice(at + 1) as Coin;
  if (around) {
    return (
      <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap [font-variant-numeric:lining-nums_tabular-nums]', className)}>
        <span className="[text-box:trim-both_cap_alphabetic]">{text.slice(0, at)}</span>
        <UnitCoin coin={coin} size={around} named={named} />
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap [font-variant-numeric:lining-nums_tabular-nums]', className)}>
      <CoinIcon coin={coin} size={small ? 12 : 14} named={named} />
      <span className="[text-box:trim-both_cap_alphabetic]">
        {text.slice(0, at)} <span className="text-ink-muted">{coin}</span>
      </span>
    </span>
  );
}
