// Added for Mistwarden on 2026-12-11.
/**
 * The small editors a 5E sheet opens on a tap (slice 2a): the hit point
 * panel, the conditions and exhaustion editor, a number field with its
 * buttons. Each only calls the sheet's `live` moves; the numbers they send
 * are changes (a delta), applied by the sheet to what is stored now.
 */

import { useEffect, useState } from 'react';
import { clearLastDamageCrit, useLastDamageWasCrit } from '@/utils/critDamage';
import { Footprints, Minus, Plus, Shield } from 'lucide-react';
import Button from '@/components/ui/Button';
import RollEntry from '@/components/ui/RollEntry';
import TermParts from '@/components/ui/TermParts';
import { FIFTH_EDITION_CONDITIONS } from '@/utils/conditions';
import { cn } from '@/utils/cn';
import AbilityWord from '@/components/ui/AbilityWord';
import { DC_ABILITY_GAP } from '@/components/ui/DcPart';
import { CAP, SHEET_CHIP, SHEET_FIELD, SHEET_PILL, SHEET_PILL_OFF, SHEET_PILL_ON, TILE_LABEL } from '../sheetStyle';
import type { ConcentrationCheck, DeathSaveLive, PendingHeal, SheetLive } from '../sheetLive';
import type { Breakdown, EffectiveStat } from '@/utils/rules/fifthEdition';

/** A whole number typed into a field, or null for anything else. */
export const wholeNumber = (text: string): number | null => (/^\s*\d{1,6}\s*$/.test(text) ? Number(text) : null);

const STEP = 'grid size-9 shrink-0 place-items-center rounded-[10px] border border-ink/20 bg-surface-light text-ink hover:bg-ink/10 pointer-coarse:size-11 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';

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
      <button type="button" className={cn(SHEET_CHIP, 'min-h-9 ml-auto')} onClick={onClose}><span className={CAP}>Done</span></button>
      {problem && <p role="alert" className="basis-full text-sm text-danger-ink">{problem}</p>}
    </div>
  );
}

/** "Base 10 + Dexterity 2 + Shield 2 = 15": a worked-out Armor Class or speed, term by term. */
export const statLine = (b: Breakdown): string =>
  `${b.terms.map((t, i) => (i === 0 ? `${t.label} ${t.amount}` : `${t.amount < 0 ? '−' : '+'} ${t.label} ${Math.abs(t.amount)}`)).join(' ')} = ${b.total}`;

/**
 * How Armor Class or speed is worked out, opened from its tile (Mistwarden,
 * 2026-12-12). A number typed by hand shows beside what the sheet works out,
 * with Use computed for whoever may edit.
 */
export function StatPanel({ label, stat, statKey, live, onClose, termsLook }: { label: string; stat: EffectiveStat; statKey: 'armorClass' | 'speed'; live?: SheetLive; onClose: () => void; /** DRAFT, pictures only (dev page /dev/auto-button): the figure first, the terms as parts with symbols under it, the stat's symbol in front, without the frame. Off in the app. */ termsLook?: boolean }) {
  const computed = stat.computed;
  if (!computed) return null;
  if (termsLook) {
    const Symbol = statKey === 'armorClass' ? Shield : Footprints;
    return (
      <div role="group" aria-label={`How ${label} is worked out`} data-stat-panel className="flex flex-col items-start gap-4 text-left"
        onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
        {stat.mode === 'manual' && <p className="text-sm text-ink-secondary"><span className={cn(TILE_LABEL, 'mr-1.5')}>Typed by hand</span>{' '}{stat.value}</p>}
        {/* The shape of a roll: the stat's symbol in the die's frame, the figure, under it what it is made of. */}
        <div className="w-full">
          <RollEntry expression="" headline={String(computed.total)} label={label} symbol={<Symbol className="size-6" strokeWidth={1.6} aria-hidden="true" />}>
            <TermParts terms={computed.terms} before={stat.mode === 'manual' ? 'Worked out' : label} />
          </RollEntry>
        </div>
        {stat.incomplete && <p className="text-sm text-ink-muted">Armor in use has no armor data, so the sum leaves it out. Set the armor on the item in the editor.</p>}
        <div className="flex flex-wrap gap-2">
          {stat.mode === 'manual' && live && !stat.incomplete && <Button variant="soft" onClick={() => live.followSheet(statKey)}>Use computed {computed.total}</Button>}
          <Button variant="soft" onClick={onClose}>Done</Button>
        </div>
      </div>
    );
  }
  return (
    <div role="group" aria-label={`How ${label} is worked out`} data-stat-panel
      className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3 py-3 text-left"
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
      <p className="min-w-0 flex-1 basis-60 text-[0.875rem] text-ink wrap-break-word">
        {stat.mode === 'manual' && <><span className={cn(TILE_LABEL, 'mr-1.5')}>Typed by hand</span>{' '}{stat.value}<br /></>}
        <span className={cn(TILE_LABEL, 'mr-1.5')}>{stat.mode === 'manual' ? 'Worked out' : label}</span>{' '}{statLine(computed)}
      </p>
      {stat.incomplete && <p className="basis-full text-[13px] text-ink-secondary">Armor in use has no armor data, so the sum leaves it out. Set the armor on the item in the editor.</p>}
      {stat.mode === 'manual' && live && !stat.incomplete && (
        <button type="button" className={cn(SHEET_CHIP, 'min-h-9')} onClick={() => live.followSheet(statKey)}><span className={CAP}>Use computed {computed.total}</span></button>
      )}
      <button type="button" className={cn(SHEET_CHIP, 'min-h-9 ml-auto')} onClick={onClose}><span className={CAP}>Done</span></button>
    </div>
  );
}

/** The conditions as toggle pills, and exhaustion as a stepper. */
export function ConditionsEditor({ conditions, exhaustion, live }: { conditions: string[]; exhaustion: number; live: SheetLive }) {
  const held = new Set(conditions.map((c) => c.toLowerCase()));
  return (
    <div className="mt-2 grid gap-3 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) p-3" data-conditions-editor>
      <div role="group" aria-label="Conditions" className="flex flex-wrap gap-2">
        {FIFTH_EDITION_CONDITIONS.map((name) => (
          <button key={name} type="button" aria-pressed={held.has(name.toLowerCase())} onClick={() => live.toggleCondition(name)}
            className={cn(SHEET_PILL, held.has(name.toLowerCase()) ? SHEET_PILL_ON : SHEET_PILL_OFF)}><span className={CAP}>{name}</span></button>
        ))}
      </div>
      <div role="group" aria-label="Exhaustion" className="flex items-center gap-2">
        <span className={cn(TILE_LABEL, CAP, 'mr-1')}>Exhaustion</span>
        <button type="button" className={STEP} aria-label="One level of exhaustion less" disabled={exhaustion <= 0} onClick={() => live.changeExhaustion(-1)}><Minus className="size-4" aria-hidden="true" /></button>
        <span className="min-w-8 text-center text-base font-semibold tabular-nums text-ink" aria-live="polite"><span className={CAP}>{exhaustion}</span></span>
        <button type="button" className={STEP} aria-label="One level of exhaustion more" disabled={exhaustion >= 6} onClick={() => live.changeExhaustion(1)}><Plus className="size-4" aria-hidden="true" /></button>
        <span className="text-[13px] text-ink-secondary"><span className={CAP}>of 6</span></span>
      </div>
    </div>
  );
}

/** A number field with its Award button, for the GM's XP. */
export function XpAward({ live, onClose }: { live: SheetLive; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const award = () => {
    const n = wholeNumber(amount);
    if (n === null || n < 1) { setProblem('Enter a whole number, 1 or more.'); return; }
    live.awardXp?.(n);
    onClose();
  };
  return (
    <span className="flex flex-wrap items-center gap-2" data-xp-award>
      <input aria-label="XP to award" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" autoComplete="off" autoFocus
        onKeyDown={(e) => { if (e.key === 'Enter') award(); if (e.key === 'Escape') onClose(); }} className={cn(SHEET_FIELD, 'w-28')} />
      <button type="button" className={SHEET_CHIP} onClick={award}><span className={CAP}>Award</span></button>
      {problem && <span role="alert" className="text-sm text-danger-ink">{problem}</span>}
    </span>
  );
}

/**
 * Damage came in while concentrating: the save that keeps it (SRD 5.1, DC 10
 * or half the damage), the roll button, and once rolled how it went. A failed
 * save only offers to end the concentration, unless the campaign's rule is
 * auto, which has already ended it. Added for Mistwarden on 2026-12-11.
 */
export function ConcentrationHint({ check, live, holding }: {
  check: ConcentrationCheck;
  live: Pick<SheetLive, 'concentrationMode' | 'rollConSave' | 'endConcentration' | 'dismissConcentrationCheck'>;
  /** The sheet still concentrates (a failed save has not ended it). */
  holding: boolean;
}) {
  const { result } = check;
  return (
    <div role="status" data-concentration-hint className="@container flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-(--sheet-accent)/40 bg-surface-light px-3 py-3 text-sm text-ink shadow-lg">
      <p className="min-w-0 flex-1 basis-60">
        <b className="font-semibold">{check.damage} damage</b> while concentrating on <b className="font-semibold italic">{check.spell}</b>.{' '}
        {result
          ? <span className={result.passed ? undefined : 'text-danger-ink'}>
            <b className="font-semibold">{result.passed ? 'Held' : 'Broken'}</b> · Constitution save {result.total} against DC {check.dc}
            {!result.passed && live.concentrationMode === 'auto' ? ', concentration ended.' : '.'}
          </span>
          : <span className="text-ink-secondary">DC {check.dc}{/* A real space for readers and copy, out of the layout (as DcPart): the visible gap is DcPart's own. */}<span className="sr-only">{' '}</span><AbilityWord ability="constitution" className={DC_ABILITY_GAP} /> save.</span>}
      </p>
      <span className="inline-grid grid-flow-col gap-2">
        {!result && live.rollConSave && <button type="button" className={cn(SHEET_CHIP, 'border-(--sheet-accent) bg-(--sheet-accent-bg) font-semibold')} onClick={live.rollConSave}><span className={CAP}>Roll CON save</span></button>}
        {result && !result.passed && holding && live.concentrationMode !== 'auto' && <button type="button" className={SHEET_CHIP} onClick={live.endConcentration}><span className={CAP}>End concentration</span></button>}
        <button type="button" className={SHEET_CHIP} title="Close this without rolling: for a save rolled at the table" onClick={live.dismissConcentrationCheck}><span className={CAP}>Dismiss</span></button>
      </span>
    </div>
  );
}

/** A healing item's roll waiting to be added to the hit points: "Heal 8" adds it (never above the maximum), Dismiss leaves it. */
export function HealHint({ heal, live }: { heal: PendingHeal; live: SheetLive }) {
  return (
    <div role="status" data-heal-hint className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-(--sheet-accent)/40 bg-surface-light px-3 py-3 text-sm text-ink shadow-lg">
      <p className="min-w-0 flex-1 basis-60"><b className="font-semibold">{heal.item}</b> rolled <b className="font-semibold tabular-nums">{heal.amount}</b>.</p>
      <span className="inline-grid grid-flow-col gap-2">
        <button type="button" className={cn(SHEET_CHIP, 'border-(--sheet-accent) bg-(--sheet-accent-bg) font-semibold')} onClick={live.applyHeal}><span className={CAP}>Heal {heal.amount}</span></button>
        <button type="button" className={SHEET_CHIP} onClick={live.dismissHeal}><span className={CAP}>Dismiss</span></button>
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
          {pending?.accept && <button type="button" className={cn(chip, main)} onClick={pending.accept}><span className={CAP}>Accept</span></button>}
          {pending && <button type="button" className={cn(chip, !pending.accept && 'col-span-2')} onClick={deathSave.dismiss}><span className={CAP}>Dismiss</span></button>}
        </div>
      </div>
    </div>
  );
}
