// Added for Mistwarden on 2026-12-25.
// ============================================
// What stands under a damage figure, in the log's result column and in the DM's result card alike: one type its symbol, two each their own
// figure and symbol, three or more the word "total" alone. Their types then stand where there is room for them: in the log's opened
// row (its Damage line), in the card's second line.
// ============================================

import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import { cn } from '@/utils/cn';
import type { LogResult } from './model';
import { CAP, Cut, Hidden } from './parts';

export type DamageShare = Extract<LogResult, { kind: 'figure' }>['types'][number];

/** Three types or more: the figure is their sum and says so. */
export const summed = (types: readonly DamageShare[]) => types.length > 2;

/** The word under a figure that is a sum. */
export function TotalWord() {
  return <><Hidden> </Hidden><span className={cn(CAP, 'text-sm font-semibold text-ink-muted')}>total</span></>;
}

export default function DamageShares({ types }: { types: readonly DamageShare[] }) {
  if (types.length === 0) return null;
  if (summed(types)) return <><TotalWord /><Hidden> damage</Hidden></>;
  if (types.length === 1) return <><Cut size={14}><DamageTypeIcon type={types[0].type} size={14} /></Cut><Hidden> {damageTypeName(types[0].type)} damage</Hidden></>;
  return (
    // Two pairs of two figures each still fit the column at 10 px apart.
    <span data-log-split="" className={cn('flex w-max max-w-[calc(100%+0.5rem)] flex-wrap items-center justify-center gap-y-[0.5625rem]', types.every((t) => (t.amount ?? 0) >= 10) ? 'gap-x-2.5' : 'gap-x-3')}>
      {types.map((t, i) => (
        <span key={t.type} className="flex items-center gap-1 text-sm font-bold text-ink">
          {t.amount !== null && <span className={cn(CAP, 'lining-nums')}>{t.amount}</span>}
          <Cut size={12}><DamageTypeIcon type={t.type} size={12} /></Cut>
          <Hidden> {damageTypeName(t.type)}{i === types.length - 1 ? ' damage' : ', '}</Hidden>
        </span>
      ))}
    </span>
  );
}
