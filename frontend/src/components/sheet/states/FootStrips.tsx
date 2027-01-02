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
import { INK } from '@/components/sheet-head/types';
import { fifthEditionSaveBreakdown, formatModifier } from '@/utils/rules/fifthEdition';
import Button from '@/components/ui/Button';
import { DieIcon } from '@/components/ui/DieButton';
import IconButton from '@/components/ui/IconButton';
import { PartsLine } from '@/components/ui/TermParts';
import { cn } from '@/utils/cn';
import DcPart from '@/components/ui/DcPart';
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
  // The table ended it, unless the failure is still stored as an offer.
  const ended = failed && !check.offer && live.concentrationMode === 'auto';
  // What the button rolls: the save's bonus and the dice the effects add.
  const conBonus = check && !check.result && live.rollConSave
    ? `${formatModifier(fifthEditionSaveBreakdown(core.data, 'constitution', core.mods.rolled).total)}${core.mods.bonusDice('save.con', 'save.all').replace(/([+-])/g, ' $1 ')}`
    : '';
  return (
    <div data-foot-strips="" data-tour={check ? 'con-save' : undefined} className="sticky bottom-0 z-10 shrink-0">
      {check && (
        <Ask ring="border-spirit-ink text-spirit-ink" symbol={<AbilityIcon ability="constitution" size={20} />} title="CON save"
          parts={check.result
            ? [check.result.passed ? 'Held' : 'Broken', ...(check.dc && check.result.total !== null ? [<span key="vs" data-plain="">{check.result.total} against <DcPart save dc={check.dc} /></span>] : []), ...(ended ? ['concentration ended'] : [])]
            : [check.dc ? <span key="dc" data-plain=""><ShieldCheck aria-hidden="true" className={cn('-ml-[2.5px] mr-[3px] inline-block size-4.5 [&>*]:[vector-effect:non-scaling-stroke]', ICON_ON_CAPS_18)} strokeWidth={1.6} />{`DC ${check.dc} to keep ${check.spell}`}</span> : `Concentrating on ${check.spell}`, ...(check.damage ? [`${check.damage} damage taken`] : [])]}
          // Real dice against a hidden DC: the page cannot judge the total.
          line={props.realDice && !check.result && check.dc === undefined ? 'Tell the DM your total.' : undefined}
          // In every mode: a save rolled with real dice is closed here, also where the page cannot roll.
          onClose={live.dismissConcentrationCheck}>
          {!check.result && live.rollConSave && (
            <Button variant="soft-accent" onClick={live.rollConSave}><DieIcon face={20} size={22} className="text-accent-text" /><span className={INK}>{`Roll ${conBonus}`}</span></Button>
          )}
          {!check.result && holding && (
            <Button variant="soft" className="bg-fill-on!" onClick={() => { live.endConcentration(); live.dismissConcentrationCheck(); }}>Let it end</Button>
          )}
          {failed && holding && !ended && (
            <>
              <Button variant="soft-accent" onClick={live.endConcentration}>End concentration</Button>
              <Button variant="soft" className="bg-fill-on!" onClick={live.dismissConcentrationCheck}>Keep it</Button>
            </>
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
        <Ask ring="border-ink/22 text-ink-secondary" symbol={<DieIcon face={20} size={20} className="text-ink" />} title={pending.title ?? 'Death save'} line={pending.title ? pending.line : pending.text}>
          {pending.accept && <Button variant="soft-accent" onClick={pending.accept}>Accept</Button>}
          <Button variant="soft" className="bg-fill-on!" onClick={deathSave.dismiss}>Dismiss</Button>
        </Ask>
      )}
    </div>
  );
};

export default FootStrips;

/** One question: its ring, what it is, and up to two buttons side by side. */
export function Ask({ ring, symbol, title, parts, line, onClose, closeLabel = 'Dismiss', inResultColumn, children }: {
  ring: string; symbol: ReactNode; title: string; parts?: ReactNode[]; line?: string; onClose?: () => void; closeLabel?: string; children?: ReactNode;
  /** Under an attack's result: the X stands in the column of that one's. */
  inResultColumn?: boolean;
}) {
  return (
    <div role="status" className="flex flex-col gap-4 border-t border-hairline bg-fill p-4">
      <div className="flex items-center gap-3">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] [&>svg]:size-5', ring)}>{symbol}</span>
        {/* Two lines 12 px of ink apart, the block centred on the ring. */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p className={cn('text-base font-semibold text-ink', INK)}>{title}</p>
          {parts && <PartsLine spoken parts={parts} className="text-ink-muted" />}
          {line && <p className={cn('text-sm text-ink-muted', INK)}>{line}</p>}
        </div>
        {/* The sketch's `.ask .hd`: a 44 px line, the glyph 20 px, 4 px from the card's edge; its 44 px overhang the 40 px ring's line, so the card's 16 stay. The wrapper takes the margin: the button's tooltip wraps it. */}
        {onClose && <span className={cn('-my-0.5 flex justify-center', inResultColumn ? '-mr-2 w-8' : '-mr-3 w-11')}><IconButton icon={X} label={closeLabel} size="hit" ghost className="[&>svg]:size-5" onClick={onClose} /></span>}
      </div>
      <div className="grid grid-flow-col gap-2 [grid-auto-columns:minmax(0,1fr)] empty:hidden [&:has(>:only-child>:only-child:empty)]:hidden">{children}</div>
    </div>
  );
}
