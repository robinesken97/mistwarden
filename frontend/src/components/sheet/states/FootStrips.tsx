// Added for Mistwarden on 2026-12-23.
/**
 * What the sheet asks at its foot (bogen-offen/1 and 5): the Constitution save after damage while concentrating, a
 * potion's hit points, and a death save's outcome to accept or to mark. The same questions as the old sheet's foot
 * (LivePanels). Sticky, so that a sheet that scrolls as a whole keeps them in sight.
 */
import type { FC, ReactNode } from 'react';
import { Heart, ShieldCheck, X } from 'lucide-react';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import Button from '@/components/ui/Button';
import { DieIcon } from '@/components/ui/DieButton';
import IconButton from '@/components/ui/IconButton';
import { PartsLine } from '@/components/ui/TermParts';
import { cn } from '@/utils/cn';
import type { SheetCore } from '../model/core';
import type { SheetRoll } from '../useSheetRoll';
import type { SheetProps } from '../types';

const FootStrips: FC<{ props: SheetProps; core: SheetCore; roll: SheetRoll }> = ({ props, core }) => {
  const live = props.live;
  if (!live) return null;
  const { concentrationCheck: check, pendingHeal: heal, deathSave } = live;
  const pending = deathSave?.pending;
  if (!check && !heal && !pending) return null;
  const holding = !!core.data.concentration;
  const failed = check?.result && !check.result.passed;
  return (
    <div data-foot-strips="" className="sticky bottom-0 z-10 shrink-0">
      {check && (
        <Ask ring="border-spirit-ink text-spirit-ink" symbol={<AbilityIcon ability="constitution" size={20} />} title="CON save"
          parts={check.result
            ? [check.result.passed ? 'Held' : 'Broken', ...(check.dc ? [`${check.result.total} against DC ${check.dc}`] : []), ...(failed && live.concentrationMode === 'auto' ? ['concentration ended'] : [])]
            : [check.dc ? <span key="dc"><ShieldCheck aria-hidden="true" className={cn('-ml-[2.5px] mr-[3px] inline-block size-4.5', ICON_ON_CAPS_18)} strokeWidth={1.6} />{`DC ${check.dc} to keep ${check.spell}`}</span> : `Concentrating on ${check.spell}`, ...(check.damage ? [`${check.damage} damage taken`] : [])]}
          // A save rolled at the table has no button to press: this closes the question without one.
          onClose={live.dismissConcentrationCheck}>
          {!check.result && live.rollConSave && (
            <Button variant="soft-accent" onClick={live.rollConSave}><DieIcon face={20} size={22} className="text-accent-text" />Roll CON save</Button>
          )}
          {!check.result && holding && (
            <Button variant="soft" className="bg-fill-on!" onClick={() => { live.endConcentration(); live.dismissConcentrationCheck(); }}>Let it end</Button>
          )}
          {failed && holding && live.concentrationMode !== 'auto' && (
            <Button variant="soft-accent" onClick={live.endConcentration}>End concentration</Button>
          )}
        </Ask>
      )}
      {heal && (
        <Ask ring="border-ring-help text-ink" symbol={<Heart aria-hidden="true" className="size-5" />} title={`${heal.item} rolled ${heal.amount}`}>
          <Button variant="soft-accent" onClick={live.applyHeal}>{`Heal ${heal.amount}`}</Button>
          <Button variant="soft" className="bg-fill-on!" onClick={live.dismissHeal}>Dismiss</Button>
        </Ask>
      )}
      {pending && (
        <Ask ring="border-ink/22 text-ink-secondary" symbol={<DieIcon face={20} size={20} className="text-ink" />} title="Death save" line={pending.text}>
          {pending.accept && <Button variant="soft-accent" onClick={pending.accept}>Accept</Button>}
          <Button variant="soft" className="bg-fill-on!" onClick={deathSave.dismiss}>Dismiss</Button>
        </Ask>
      )}
    </div>
  );
};

export default FootStrips;

/** One question: its ring, what it is, and up to two buttons side by side. */
function Ask({ ring, symbol, title, parts, line, onClose, children }: {
  ring: string; symbol: ReactNode; title: string; parts?: ReactNode[]; line?: string; onClose?: () => void; children: ReactNode;
}) {
  return (
    <div role="status" className="flex flex-col gap-4 border-t border-hairline bg-fill p-4">
      <div className="flex items-center gap-3">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-full border-[1.5px]', ring)}>{symbol}</span>
        {/* Two lines 12 px of ink apart, a little taller than the ring, as drawn: the margins keep the row at 40. */}
        <div className="-mt-[1.5px] -mb-1.5 min-w-0 flex-1 self-start">
          {/* The X shares the title's line only, so the line under it has the whole width. */}
          <div className="flex items-center justify-between gap-2">
            <p className="text-base leading-5 font-semibold text-ink">{title}</p>
            {/* The wrapper takes the margins: the button's tooltip wraps it. */}
            {onClose && <span className="-my-1.5 -mr-3 flex"><IconButton icon={X} label="Dismiss" size="hit" ghost onClick={onClose} /></span>}
          </div>
          {/* 12 px from the title's ink to the line's; the margin is on a wrapper, the parts line sets its own. */}
          {parts && <div className="mt-2"><PartsLine spoken parts={parts} className="text-ink-muted" /></div>}
          {line && <p className="mt-1 text-sm text-ink-muted">{line}</p>}
        </div>
      </div>
      <div className="grid grid-flow-col gap-2 [grid-auto-columns:minmax(0,1fr)] empty:hidden">{children}</div>
    </div>
  );
}
