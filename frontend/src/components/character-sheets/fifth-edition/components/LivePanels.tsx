// Added for Mistwarden on 2026-12-11.
/**
 * The small editors a 5E sheet opens on a tap (slice 2a): the hit point
 * panel, the conditions and exhaustion editor, a number field with its
 * buttons. Each only calls the sheet's `live` moves; the numbers they send
 * are changes (a delta), applied by the sheet to what is stored now.
 */

import { useEffect, useState } from 'react';
import { clearLastDamageCrit, useLastDamageWasCrit } from '@/utils/critDamage';
import { cn } from '@/utils/cn';
import AbilityWord from '@/components/ui/AbilityWord';
import DcPart from '@/components/ui/DcPart';
import { CAP, SHEET_CHIP, SHEET_FIELD, SHEET_PILL, SHEET_PILL_OFF, SHEET_PILL_ON, TILE_LABEL } from '../sheetStyle';
import type { ConcentrationCheck, DeathSaveLive, SheetLive } from '../sheetLive';

/** A whole number typed into a field, or null for anything else. */
export const wholeNumber = (text: string): number | null => (/^\s*\d{1,6}\s*$/.test(text) ? Number(text) : null);

/**
 * Damage, Heal and Temp on an amount, and the maximum; opened from the hit
 * point tile. At 0 hit points a Crit pill marks the damage as a critical hit
 * (two death save failures), pre-set when the newest damage roll at the
 * table followed a natural 20 (utils/critDamage.ts).
 */
export function HitPointPanel({ max, current, live, onClose }: { /** Absent, the maximum is not offered (a form's is its creature's). */ max?: number; /** Current hit points. */ current: number; live: SheetLive; onClose: () => void }) {
  const lastCrit = useLastDamageWasCrit();
  const [crit, setCrit] = useState(lastCrit);
  useEffect(() => setCrit(lastCrit), [lastCrit]);
  const [amount, setAmount] = useState('');
  const [maximum, setMaximum] = useState(String(max ?? ''));
  const [problem, setProblem] = useState<string | null>(null);
  const apply = (kind: 'damage' | 'heal' | 'temp') => {
    const n = wholeNumber(amount);
    if (n === null || n < 1) { setProblem('Enter a whole number, 1 or more.'); return; }
    setProblem(null);
    const critical = kind === 'damage' && current === 0 && crit;
    live.hitPoints(kind, n, critical);
    // Any hit point change ends the crit's pre-set: the next hit is another one.
    clearLastDamageCrit();
    setAmount('');
  };
  const setMax = () => {
    const n = wholeNumber(maximum);
    if (n === null || n < 1) { setProblem('The maximum is a whole number, 1 or more.'); return; }
    setProblem(null);
    live.setMaxHitPoints(n);
  };
  return (
    <div role="group" aria-label="Change hit points" data-hp-panel
      className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3 py-3 text-left"
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
      {/* The tile says HP: the full name stands here, as the Armor Class panel's (touch has no tooltip on a tile that opens this). A whole-pixel height keeps the rows below off half pixels. */}
      <span className={cn(TILE_LABEL, CAP, 'h-2.5 basis-full')}>Hit Points</span>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="hp-amount" className={cn(TILE_LABEL, CAP, 'mr-1')}>Amount</label>
        <input id="hp-amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" autoComplete="off" autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter') apply('damage'); }} className={cn(SHEET_FIELD, 'w-24')} />
        <button type="button" className={cn(SHEET_CHIP, 'min-h-9')} onClick={() => apply('damage')}><span className={CAP}>Damage</span></button>
        {current === 0 && (
          <button type="button" aria-pressed={crit} title="A critical hit at 0 hit points is two death save failures" data-crit-pill
            className={cn(SHEET_PILL, 'min-h-9', crit ? SHEET_PILL_ON : SHEET_PILL_OFF)} onClick={() => setCrit((on) => !on)}><span className={CAP}>Crit</span></button>
        )}
        <button type="button" className={cn(SHEET_CHIP, 'min-h-9')} onClick={() => apply('heal')}><span className={CAP}>Heal</span></button>
        <button type="button" className={cn(SHEET_CHIP, 'min-h-9')} onClick={() => apply('temp')}><span className={CAP}>Temp</span></button>
      </div>
      {max !== undefined && <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="hp-max" className={cn(TILE_LABEL, CAP, 'mr-1')}>Max</label>
        <input id="hp-max" value={maximum} onChange={(e) => setMaximum(e.target.value)} inputMode="numeric" autoComplete="off"
          onKeyDown={(e) => { if (e.key === 'Enter') setMax(); }} className={cn(SHEET_FIELD, 'w-24')} />
        <button type="button" className={cn(SHEET_CHIP, 'min-h-9')} onClick={setMax}><span className={CAP}>Set max</span></button>
      </div>}
      <button type="button" className={cn(SHEET_CHIP, 'hit-44 min-h-9 ml-auto')} onClick={onClose}><span className={CAP}>Done</span></button>
      {problem && <p role="alert" className="basis-full text-sm text-danger-ink">{problem}</p>}
    </div>
  );
}

/**
 * Damage came in while concentrating: the save that keeps it (SRD 5.1, DC 10
 * or half the damage), the roll button, and once rolled how it went. A failed
 * save only offers to end the concentration, unless the campaign's rule is
 * auto, which has already ended it (a stored offer, left from before auto, stays one). Added for Mistwarden on 2026-12-11.
 */
export function ConcentrationHint({ check, live, holding, byHand, name }: {
  check: ConcentrationCheck;
  live: Pick<SheetLive, 'concentrationMode' | 'rollConSave' | 'endConcentration' | 'dismissConcentrationCheck'>;
  /** The sheet still concentrates (a failed save has not ended it). */
  holding: boolean;
  /** The player rolls their own dice (useSheetView): a save whose DC is hidden is the DM's to judge. */
  byHand?: boolean;
  /** Whose it is, on a card that is not of one's own character. */
  name?: string;
}) {
  const { result, dc, damage } = check;
  // A failed save that left the spell running: dismissing it is the word to keep it.
  const offer = !!result && !result.passed && holding && (!!check.offer || live.concentrationMode !== 'auto');
  return (
    <div role="status" data-concentration-hint className="@container flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-(--sheet-accent)/40 bg-surface-light px-3 py-3 text-sm text-ink shadow-lg">
      <p className="min-w-0 flex-1 basis-60">
        {name && <><b className="font-semibold">{name}</b>: </>}<b className="font-semibold">{damage === undefined ? 'Damage' : `${damage} damage`}</b> while concentrating on <b className="font-semibold italic">{check.spell}</b>.{' '}
        {result
          ? <span className={result.passed ? undefined : 'text-danger-ink'}>
            <b className="font-semibold">{result.passed ? 'Held' : 'Broken'}</b>. Constitution save{result.total !== null && ` ${result.total}`}{dc !== undefined && <> against <DcPart save dc={dc} /></>}
            {!result.passed && !offer && live.concentrationMode === 'auto' ? ', concentration ended.' : '.'}
          </span>
          : <span className="text-ink-secondary">{dc !== undefined ? <DcPart save dc={dc} ability="constitution" /> : <AbilityWord ability="constitution" />} save.{byHand && dc === undefined && ' Tell the DM your total.'}</span>}
      </p>
      <span className="inline-grid grid-flow-col gap-2">
        <button type="button" className={SHEET_CHIP} title={offer ? 'Go on concentrating all the same' : 'Close this without rolling: for a save rolled at the table'} onClick={live.dismissConcentrationCheck}><span className={CAP}>{offer ? 'Keep concentration' : 'Dismiss'}</span></button>
        {!result && live.rollConSave && <button type="button" className={cn(SHEET_CHIP, 'border-(--sheet-accent) bg-(--sheet-accent-bg) font-semibold')} onClick={live.rollConSave}><span className={CAP}>Roll CON save</span></button>}
        {offer && <button type="button" className={SHEET_CHIP} onClick={live.endConcentration}><span className={CAP}>End concentration</span></button>}
      </span>
    </div>
  );
}

/**
 * Death saves at the table: on this character's turn at 0 hit points, Roll
 * death save (the server rolls, logged) or a d20 rolled by hand; then the
 * outcome said back, with Accept where it is only proposed. The same panel
 * shows on the table page with no sheet open (DeathSaveTurnNotice).
 */
export function DeathSaveHint({ name, deathSave }: { name: string; deathSave: DeathSaveLive }) {
  const [byHand, setByHand] = useState('');
  const d20 = Number(byHand);
  const valid = Number.isInteger(d20) && d20 >= 1 && d20 <= 20;
  const { due, pending } = deathSave;
  // A phone stacks the controls as a grid that fills the width (the roll, then the d20 field and its button); wider, one row beside the words.
  // As tall as the d20 field (h-9), so the words of a row share one line at every root size.
  const chip = cn(SHEET_CHIP, 'min-h-9 w-full @min-[40rem]:w-auto pointer-coarse:text-base');
  const main = 'border-(--sheet-accent) bg-(--sheet-accent-bg) font-semibold';
  return (
    <div className="@container">
      <div role="status" data-death-save-hint className="grid items-center gap-3 rounded-xl border border-danger/40 bg-surface-light px-3 py-3 text-sm text-ink shadow-lg pointer-coarse:text-base @min-[40rem]:grid-cols-[1fr_auto]">
        <p className="min-w-0">
          {due && <><b className="font-semibold">{name}</b> is at 0 hit points. Roll a death save.</>}
          {due && pending && ' '}
          {pending && <span data-death-save-outcome className={due ? 'text-ink-secondary' : undefined}>{pending.text}</span>}
        </p>
        <div className="grid grid-cols-2 gap-2 @min-[40rem]:flex @min-[40rem]:items-center">
          {due && deathSave.roll && <button type="button" className={cn(chip, main, 'col-span-2')} onClick={deathSave.roll}><span className={CAP}>Roll death save</span></button>}
          {due && deathSave.rollByHand && (
            <form className="col-span-2 grid grid-cols-[4.5rem_1fr] gap-2 @min-[40rem]:flex" onSubmit={(event) => { event.preventDefault(); if (valid) { deathSave.rollByHand!(d20); setByHand(''); } }}>
              <input inputMode="numeric" autoComplete="off" maxLength={2} value={byHand} onChange={(event) => setByHand(event.target.value)}
                aria-label="d20 rolled by hand" placeholder="d20" className={cn(SHEET_FIELD, 'w-full text-center @min-[40rem]:w-[4.5rem]')} />
              <button type="submit" className={chip} disabled={!valid}><span className={CAP}>I rolled it</span></button>
            </form>
          )}
          {pending && <button type="button" className={cn(chip, !pending.accept && 'col-span-2')} onClick={deathSave.dismiss}><span className={CAP}>Dismiss</span></button>}
          {pending?.accept && <button type="button" className={cn(chip, main)} onClick={pending.accept}><span className={CAP}>Accept</span></button>}
        </div>
      </div>
    </div>
  );
}
