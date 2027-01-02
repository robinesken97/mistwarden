// Added for Mistwarden on 2026-12-25.
/** A row while its hit point panel is open: the lighter surface with the lilac edge, its fills one step lighter, no hairline against it. */
export const OPEN_ROW = 'mx-[-0.5rem] my-1 rounded-xl bg-fill-on px-2 pb-3 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand-ink)_50%,transparent)] [--color-fill:color-mix(in_srgb,var(--color-ink)_10%,var(--color-fill-on))] [--color-hover:color-mix(in_srgb,var(--color-ink)_16%,var(--color-fill-on))] [&>:first-child]:border-t-0! [&+[data-row-item]>:first-child]:border-t-0! [&_[role=switch][aria-checked=false]>span]:bg-fill!';

/**
 * The one hit point row (kleinfragen/frage-1 B, sketch tisch-panels): number | Damage | Heal | "...". The box is for an
 * amount, empty until something is typed; Enter is damage. What the three words do, and what stands behind "...", is
 * the caller's.
 */
import { useState, type ReactNode } from 'react';
import { Ellipsis, Heart } from 'lucide-react';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import Button from '@/components/ui/Button';
import TitleTile from '@/components/ui/TitleTile';
import type { MenuItem } from '@/components/ui/menu';
import { cn } from '@/utils/cn';
import { MORE_DOTS, NUMBER_BOX } from './npcEditor/shared';

interface HitPointRowProps {
  /** Damage: with nothing typed the amount is 0. `clear` empties the box. */
  onDamage: (amount: number, clear: () => void) => void;
  /** Heal: only with an amount typed. */
  onHeal: (amount: number) => void;
  /** The "..." menu's rows, given the typed amount (null while the box is empty) and a way to empty the box. */
  items: (amount: number | null, clear: () => void) => MenuItem[];
  /** Damage does nothing without an amount and empties the box, where it applies at once. */
  needsAmount?: boolean;
  /** Under the row: what the hit needs said (a critical hit's switch). */
  children?: ReactNode;
  /** The box's name, where the row stands for one of several. */
  label?: string;
}

const digits = (raw: string) => raw.replace(/[^0-9]/g, '').slice(0, 5);

export default function HitPointRow({ onDamage, onHeal, items, needsAmount = false, children, label = 'Hit points' }: HitPointRowProps) {
  const [typed, setTyped] = useState('');
  const amount = typed === '' ? 0 : Number(typed);
  const clear = () => setTyped('');
  const damage = () => {
    if (needsAmount && amount === 0) return;
    onDamage(amount, clear);
    if (needsAmount) clear();
  };

  return (
    <div className="@container">
      {/* On touch the words are 16 px: the number gives way sooner, and a button is never narrower than its word and 8 px on each side. */}
      <div className="grid grid-cols-[5.5rem_minmax(max-content,1fr)_minmax(max-content,1fr)_2.75rem] gap-2 @max-[18.125rem]:grid-cols-[minmax(2.75rem,4rem)_minmax(max-content,1fr)_minmax(max-content,1fr)_2.75rem] pointer-coarse:@max-[19.75rem]:grid-cols-[minmax(2.75rem,4rem)_minmax(max-content,1fr)_minmax(max-content,1fr)_2.75rem]">
        <input
          inputMode="numeric"
          value={typed}
          onChange={(e) => setTyped(digits(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); damage(); }
            // A typed number goes first; with the box empty, Escape is the surrounding window's.
            if (e.key === 'Escape' && typed !== '') { e.preventDefault(); e.stopPropagation(); clear(); }
          }}
          placeholder="0"
          aria-label={label}
          className={cn(NUMBER_BOX, 'rounded-[10px]')}
        />
        <Button variant="soft" className="px-2!" onClick={damage}>Damage</Button>
        <Button variant="soft" className="px-2!" onClick={() => { if (amount > 0) { onHeal(amount); clear(); } }}>Heal</Button>
        <ScenesMenu
          label="More for the hit points"
          title="More for the hit points."
          sheetLead={<TitleTile icon={Heart} />}
          buttonClassName={cn(MORE_DOTS, 'bg-fill text-ink!')}
          asPanel
          items={items(typed === '' ? null : amount, clear)}
        >
          <Ellipsis className="size-[1.125rem]" aria-hidden="true" />
        </ScenesMenu>
      </div>
      {children}
    </div>
  );
}
