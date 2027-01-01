// Added for Mistwarden on 2026-12-25.
// ============================================
// AttackEditor: the attacks of the sheet editor's Combat tab (Robin 23.12., variant A; nacht/skizzen/bauen, editor2).
// Worked-out attacks are read-only rows whose "..." writes one into the own list. An own attack is an open card with
// every value as a field, on one grid (symbol, field, symbol, field) whose lines run through every row.
// ============================================

import { Fragment, useState, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { Ellipsis, Plus, Ruler, X } from 'lucide-react';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { SymbolDisc, SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { AddLine } from '@/components/sheet/tab-effects/AddRows';
import BackTo from '@/components/ui/BackTo';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { DamageTypeField } from '@/components/ui/DamageTypeSelect';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { DieIcon } from '@/components/ui/DieButton';
import DiceTerm from '@/components/ui/DiceTerm';
import NumberField from '@/components/ui/NumberField';
import { Row, RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import { WeaponFact, weaponSymbol } from '@/components/ui/TermParts';
import Tooltip from '@/components/ui/Tooltip';
import ListLimitNote, { listIsFull } from '../../ListLimitNote';
import { attackSymbol } from './AttacksList';
import {
  FIFTH_EDITION_ATTACK_DAMAGE_ROLLS_MAX,
  FIFTH_EDITION_DAMAGE_ROLL_TEXT_MAX,
  FIFTH_EDITION_DAMAGE_TYPE_MAX,
  FIFTH_EDITION_WEAPON_PROPERTIES_MAX,
  FIFTH_EDITION_WEAPON_PROPERTY_LENGTH_MAX,
  SHEET_SHORT_TEXT_MAX,
} from '@/constants/sheetLimits';
import { dieForExpression } from '@/utils/rollFormula';
import { readDamageType } from '@/utils/rules/effects/res';
import { spellSymbol } from '@/utils/libraryRowContent';
import { addManualAttack } from '@/utils/sheetAttacks';
import type { DerivedAttack } from '@/utils/rules/effects/attacks';
import {
  FIFTH_EDITION_WEAPON_PROPERTIES,
  addCustomWeaponProperty,
  hasWeaponProperty,
  isCanonicalWeaponProperty,
  toggleWeaponProperty,
} from '@/utils/weaponProperties';
import type { FifthEditionAttack, FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { attackAsWorkedOut, attackDiffers, workedOutOf } from '@/utils/sheetDefaults';
import { cn } from '@/utils/cn';

export interface AttackEditorProps {
  data: FifthEditionCharacterData;
  /** The attacks worked out from gear and features. */
  worked: DerivedAttack[];
  /** All of them, those an own attack stands for included: what such a one goes back to. */
  allWorked?: DerivedAttack[];
  errors: Record<string, string>;
  onChange: (path: string, value: unknown) => void;
  /** Marks a row the user has not typed in, which saving leaves out. */
  newRow: <T extends object>(row: T) => T;
}

const BOX = 'flex min-h-11 min-w-0 items-center gap-1.5 rounded-[10px] border border-ink/20 bg-surface-dark px-3 text-base text-ink max-[389px]:px-2 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-brand has-[input[aria-invalid=true]]:border-danger-ink';
const INPUT = 'min-w-0 bg-transparent py-0 outline-none placeholder:font-normal placeholder:text-ink-muted';
const NUMBER = cn(INPUT, 'absolute inset-0 w-full [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none');
const ICON_BUTTON = 'touch-hit inline-flex h-11 w-8 shrink-0 items-center justify-center self-center rounded-[10px] max-[389px]:w-6 text-ink-muted hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand';
/** A foot or list-end command: its own line, at least 44 px. */
const LINE_BUTTON = 'flex min-h-11 items-center rounded-lg text-left hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent';
const CHIP = 'touch-hit inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-ink/10 px-2.5 text-sm hover:bg-ink/15 focus-visible:outline-2 focus-visible:outline-brand [[data-scheme=light]_&]:bg-surface! [[data-scheme=light]_&]:hover:bg-fill!';
const CAP = '[text-box:trim-both_cap_alphabetic]';
// What spans columns must not widen them: only a damage type's own name may.
const SPAN = 'col-span-3 col-start-2 [contain:inline-size]';

/** The symbol column: 40 wide, on the middle of its row, also where a value wraps and the row grows. */
const Symbol = ({ children }: { children?: ReactNode }) => <span className="flex h-11 w-10 items-center justify-center self-center text-ink-secondary">{children}</span>;

/** The die of a damage roll; a d20, dimmed, while the field holds no readable dice. */
function RollSymbol({ roll, label }: { roll: string | undefined; label: string }) {
  const face = dieForExpression(roll ?? '');
  return <Symbol><DieIcon face={face ?? 20} size={24} label={label} className={cn('text-ink-secondary', face === null && 'opacity-40')} /></Symbol>;
}

/** The damage type's symbol beside its field; none for no type or an own one. */
function TypeSymbol({ value }: { value: string | undefined }) {
  const type = readDamageType(value);
  return (
    <Symbol>
      {type && <Tooltip content="Damage type." tap><span className="flex"><DamageTypeIcon type={type} size={20} /></span></Tooltip>}
    </Symbol>
  );
}

/** A number in its field with the word after it: the input takes the width of what it holds. */
function NumberBox({ value, shown, suffix, label, signed, min, onChange }: {
  value: number; shown: string; suffix: string; label: string; signed?: boolean; min?: number; onChange: (value: number) => void;
}) {
  // Too narrow for both (two-digit bonus beside a long type on a 360 phone): the word goes under the number, nothing is cut.
  return (
    <label className={cn(BOX, 'flex-wrap content-center gap-y-0')}>
      <span className="relative min-w-[1ch] font-bold">
        <span aria-hidden="true" className="invisible block whitespace-pre">{shown}</span>
        <NumberField aria-label={label} value={value} min={min} signed={signed} fallback={0} onChange={onChange} className={NUMBER} />
      </span>
      <span className="whitespace-nowrap text-ink-muted">{suffix}</span>
    </label>
  );
}

const capitalise = (property: string) => (isCanonicalWeaponProperty(property) ? property.charAt(0).toUpperCase() + property.slice(1).toLowerCase() : property);

/** Runs `run` as it goes away. In a menu's footer that is the menu closing, however it closes. */
function AsItCloses({ run }: { run: () => void }) {
  const latest = useRef(run);
  useLayoutEffect(() => { latest.current = run; });
  useEffect(() => () => latest.current(), []);
  return null;
}

/** An attack's properties as chips, each removable, and "+ Property": the 11 of the rules (checked = on) and an own one. */
function Properties({ properties, number, onChange }: { properties: string[]; number: number; onChange: (properties: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const [dropped, setDropped] = useState('');
  const change = (next: string[]) => { setDropped(''); onChange(next); };
  const full = listIsFull(properties, FIFTH_EDITION_WEAPON_PROPERTIES_MAX);
  // Refused (blank, too long, already there) leaves the text to be corrected. A full list takes nothing more: said, and not kept.
  const commit = () => {
    if (full) {
      if (draft.trim()) { setDropped(draft.trim()); setDraft(''); }
      return;
    }
    const next = addCustomWeaponProperty(properties, draft);
    if (next.length === properties.length) return;
    onChange(next);
    setDraft('');
  };
  const footer = (
    <div className="mt-1 flex gap-1 border-t border-(--row-rule) pt-1">
      <input type="text" value={draft} disabled={full} maxLength={FIFTH_EDITION_WEAPON_PROPERTY_LENGTH_MAX}
        placeholder="Add your own property" aria-label="Add a custom weapon property"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
        className="h-11 min-w-0 flex-1 rounded-[10px] border border-ink/20 bg-surface-dark px-3 text-base text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50" />
      <Button variant="soft" disabled={full} onClick={commit}>Add</Button>
      {/* What is still typed is added, not lost, when the menu closes. */}
      <AsItCloses run={commit} />
    </div>
  );
  return (
    <>
      <div className={cn(SPAN, 'flex flex-wrap gap-1.5')}>
        {properties.map((property) => (
          <button key={property} type="button" aria-label={`Remove ${capitalise(property)}`} title={`Remove "${property}"`}
            // The next chip, or "+ Property", takes the focus: it would fall to the body with this one.
            onClick={(e) => { (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus(); change(toggleWeaponProperty(properties, property)); }} className={cn(CHIP, 'text-ink')}>
            <span className={CAP}><WeaponFact word={capitalise(property)} /></span>
            <X aria-hidden="true" className="size-3.5" />
          </button>
        ))}
        <Select multiple menuColumns={2} menuFooter={footer} optionIcon={(value, closed) => closed ? null : weaponSymbol(capitalise(value))} aria-label={`Add property to attack ${number}`}
          value={FIFTH_EDITION_WEAPON_PROPERTIES.filter((p) => hasWeaponProperty(properties, p))}
          display={<span className="flex items-center gap-1.5"><Plus aria-hidden="true" className="size-3.5" /><span className={CAP}>Property</span></span>}
          className={cn(CHIP, 'min-h-10 w-auto rounded-xl! bg-ink/10! py-0! pl-2.5! pr-2.5! text-ink-secondary! hover:bg-ink/15! aria-expanded:bg-ink/15! pointer-coarse:min-h-10! pointer-coarse:text-sm! [&>svg:last-child]:hidden')}
          onChange={(e) => {
            const picked = new Set(Array.from(e.target.selectedOptions, (option) => option.value));
            const changed = FIFTH_EDITION_WEAPON_PROPERTIES.find((p) => picked.has(p) !== hasWeaponProperty(properties, p));
            if (changed) change(toggleWeaponProperty(properties, changed));
          }}>
          {FIFTH_EDITION_WEAPON_PROPERTIES.map((p) => <option key={p} value={p} disabled={full && !hasWeaponProperty(properties, p)}>{capitalise(p)}</option>)}
        </Select>
      </div>
      {full && (
        <div className={SPAN}>
          {dropped && <p role="status" className="mt-1 text-xs italic text-ink-secondary [overflow-wrap:anywhere]">"{dropped}" was not added.</p>}
          <ListLimitNote full max={FIFTH_EDITION_WEAPON_PROPERTIES_MAX} />
        </div>
      )}
    </>
  );
}

/** One of the user's own attacks, open with every value as a field. */
function OwnAttack({ attack, index, data, error, back, onChange, onRemove }: {
  attack: FifthEditionAttack; index: number; data: FifthEditionCharacterData; error: string | undefined;
  /** The attack worked out from the gear, where this one says something else. */
  back: DerivedAttack | undefined;
  onChange: (path: string, value: unknown) => void; onRemove: () => void;
}) {
  const at = (field: string) => `attacks.${index}.${field}`;
  const number = index + 1;
  const extra = attack.additionalDamage ?? [];
  const extraFull = listIsFull(extra, FIFTH_EDITION_ATTACK_DAMAGE_ROLLS_MAX);
  // A long type beside its X squeezes the number fields of a phone under 440 px: the card then takes its narrowest layout there.
  const tight = extra.some((entry) => (entry.damageType?.length ?? 0) > 6);
  const symbol = attackSymbol(attack.name || '', attack.derivedFrom?.inventoryIndex, data.inventory ?? [], undefined, attack.properties);
  return (
    <div className={cn('-mx-2 grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem_minmax(min-content,1fr)] gap-x-3 gap-y-2 rounded-xl max-[389px]:gap-x-1 bg-fill-on px-2 pt-3 pb-2 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand-ink)_45%,transparent)]', tight && 'max-[440px]:gap-x-1 max-[440px]:[&_label]:px-2')}>
      <Symbol><Tooltip content="Weapon." tap><span className="flex"><SymbolDisc ring={symbol.ring} className="size-10"><SymbolGlyph src={symbol.src} className="size-6" /></SymbolDisc></span></Tooltip></Symbol>
      <label className={cn(BOX, SPAN)}>
        <input type="text" value={attack.name || ''} onChange={(e) => onChange(at('name'), e.target.value)} placeholder="Attack Name"
          aria-label={`Name of attack ${number}`} aria-invalid={!!error} maxLength={SHEET_SHORT_TEXT_MAX} className={cn(INPUT, 'w-full font-bold')} />
      </label>
      {error && <p className={cn(SPAN, 'text-xs text-danger-ink')}>{error}</p>}

      <Symbol><DieIcon face={20} size={24} label="Attack roll." className="text-ink-secondary" /></Symbol>
      <NumberBox label="Attack Bonus" suffix="to hit" signed value={attack.attackBonus}
        shown={attack.attackBonus >= 0 ? `+${attack.attackBonus}` : String(attack.attackBonus)} onChange={(v) => onChange(at('attackBonus'), v)} />
      <Symbol><Tooltip content="Range." tap><span className="flex"><Ruler aria-hidden="true" className="size-5" /></span></Tooltip></Symbol>
      <NumberBox label="Range (ft)" suffix="ft" min={0} value={attack.range ?? 0} shown={String(attack.range ?? 0)} onChange={(v) => onChange(at('range'), v)} />

      <RollSymbol roll={attack.damageRoll} label="Damage roll." />
      <label className={BOX}>
        <input type="text" value={attack.damageRoll || ''} onChange={(e) => onChange(at('damageRoll'), e.target.value)} placeholder="e.g., 1d8+3"
          aria-label="Damage Roll" maxLength={SHEET_SHORT_TEXT_MAX} className={cn(INPUT, 'w-full font-bold')} />
      </label>
      <TypeSymbol value={attack.damageType} />
      <DamageTypeField aria-label="Damage Type" value={attack.damageType ?? ''} maxLength={SHEET_SHORT_TEXT_MAX} onChange={(v) => onChange(at('damageType'), v)} />

      {extra.map((entry, i) => {
        const of = (field: string) => at(`additionalDamage.${i}.${field}`);
        return (
          <Fragment key={i}>
            {/* An empty row: twice the gap over the next roll, so a "When" reads with the roll above it. */}
            {i > 0 && <span aria-hidden="true" className="col-span-full" />}
            <RollSymbol roll={entry.damageRoll} label="Another damage roll." />
            <label className={BOX}>
              <input type="text" value={entry.damageRoll || ''} onChange={(e) => onChange(of('damageRoll'), e.target.value)} placeholder="e.g., 1d10+3"
                aria-label={`Damage roll ${i + 1}`} maxLength={FIFTH_EDITION_DAMAGE_ROLL_TEXT_MAX} className={cn(INPUT, 'w-full font-bold')} />
            </label>
            <TypeSymbol value={entry.damageType} />
            <div className={cn('flex gap-2 max-[389px]:gap-0', tight && 'max-[440px]:gap-0')}>
              <DamageTypeField aria-label={`Damage type of roll ${i + 1}`} value={entry.damageType ?? ''} maxLength={FIFTH_EDITION_DAMAGE_TYPE_MAX}
                onChange={(v) => onChange(of('damageType'), v)} className="min-[390px]:flex-1 min-[390px]:gap-1.5! min-[390px]:pr-1.5! min-[440px]:gap-2! min-[440px]:pr-3!" />
              <button type="button" aria-label={`Remove damage roll ${i + 1}`} title="Remove this damage roll." className={cn(ICON_BUTTON, tight && 'max-[440px]:w-6')}
                onClick={() => onChange(at('additionalDamage'), extra.filter((_, j) => j !== i))}>
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
            <label className={cn(BOX, SPAN)}>
              <span className="text-ink-muted">When</span>
              <input type="text" value={entry.label || ''} onChange={(e) => onChange(of('label'), e.target.value)} placeholder="e.g., two-handed"
                aria-label={`When damage roll ${i + 1} applies`} maxLength={FIFTH_EDITION_DAMAGE_ROLL_TEXT_MAX} className={cn(INPUT, 'flex-1')} />
            </label>
          </Fragment>
        );
      })}

      <Properties properties={attack.properties ?? []} number={number} onChange={(next) => onChange(at('properties'), next)} />

      <label className={cn(BOX, SPAN)}>
        <input type="text" value={attack.notes || ''} onChange={(e) => onChange(at('notes'), e.target.value)} placeholder="Notes, such as silvered"
          aria-label="Notes" className={cn(INPUT, 'w-full')} />
      </label>

      {/* The worked-out numbers alone: the row, its name and its notes stay the player's. */}
      {back && (
        <div className={SPAN}>
          <BackTo to={`${back.attackBonus >= 0 ? '+' : ''}${back.attackBonus} to hit, ${back.damageRoll}`} label={attack.name || back.name} onClick={() => onChange(`attacks.${index}`, attackAsWorkedOut(attack, back))} />
        </div>
      )}

      <div className="col-span-full mt-1 border-t border-hairline pt-2 [contain:inline-size]">
        {/* The buttons' hover fill keeps 8 px from the limit note. */}
        <div className={cn('flex items-center justify-between gap-2', extraFull && 'mb-1')}>
          <button type="button" aria-label="Add damage roll" disabled={extraFull} className={LINE_BUTTON}
            onClick={() => onChange(at('additionalDamage'), [...extra, { label: '', damageRoll: '', damageType: '' }])}>
            <AddLine>Damage roll</AddLine>
          </button>
          <button type="button" aria-label={`Remove ${attack.name || 'attack'}`} onClick={onRemove}
            className="min-h-11 rounded-lg px-2 text-sm font-semibold text-danger-ink hover:bg-danger/10 focus-visible:outline-2 focus-visible:outline-brand">
            <span className={CAP}>Remove attack</span>
          </button>
        </div>
        <ListLimitNote full={extraFull} max={FIFTH_EDITION_ATTACK_DAMAGE_ROLLS_MAX} />
      </div>
    </div>
  );
}

export default function AttackEditor({ data, worked, allWorked = [], errors, onChange, newRow }: AttackEditorProps) {
  const attacks = data.attacks ?? [];
  const full = listIsFull(attacks);
  return (
    // Where this is the first thing in its container, the first head stands 16 under the top, as the sketch draws it; after other content it has its 28.
    <div className="[&:first-child>:first-child_.group-head]:[--sub-above:0.75rem]">
      {worked.length > 0 && (
        <div data-worked-out-attacks="">
          <RowGroup title="Attacks from gear and features">
            {worked.map((attack) => {
              const symbol = attack.spellAttack
                ? spellSymbol({ name: attack.name })
                : attackSymbol(attack.name, attack.derivedFrom.inventoryIndex, data.inventory ?? [], undefined, attack.properties);
              return (
                <Row key={`${attack.derivedFrom.inventoryIndex ?? attack.derivedFrom.feature}-${attack.name}`}
                  lead={<SymbolDisc {...symbol} className="size-10" />}
                  title={attack.name}
                  line={<span className="library-row-parts">
                    <span>{attack.attackBonus >= 0 ? '+' : ''}{attack.attackBonus} to hit</span>
                    <span><DiceTerm groups={[{ expression: attack.damageRoll, type: attack.damageType }]} size={18} /></span>
                  </span>}
                  trailing={
                    <ScenesMenu label={`More for ${attack.name}`} title="More." sheetTitle={attack.name} sheetLead={<SymbolDisc {...symbol} className="size-10" />} asPanel
                      items={[{ kind: 'command', id: 'own', label: 'Own values', note: 'Writes it into your own attacks, to change by hand.', disabled: full, run: () => onChange('attacks', addManualAttack(data, attack).attacks) }]}
                      buttonClassName="-my-0.5 -mr-[14.5px] inline-flex size-11 items-center justify-center rounded-[10px] text-ink-secondary hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand">
                      <Ellipsis aria-hidden="true" className="size-5" />
                    </ScenesMenu>
                  } />
              );
            })}
          </RowGroup>
        </div>
      )}
      <RowGroup title="Your own attacks">
        {attacks.length === 0 && <Hint>No attacks added yet.</Hint>}
        <div className="space-y-3">
          {attacks.map((attack, index) => {
            const own = workedOutOf(attack, allWorked);
            return <OwnAttack key={`${attacks.length}-${index}`} attack={attack} index={index} data={data} back={own && attackDiffers(attack, own) ? own : undefined} error={errors[`attacks.${index}.name`]} onChange={onChange}
              onRemove={() => onChange('attacks', attacks.filter((_, i) => i !== index))} />;
          })}
        </div>
        <button type="button" disabled={full} className={cn(LINE_BUTTON, 'mt-3 min-h-16 w-full py-3')}
          onClick={() => onChange('attacks', [...attacks, newRow({ name: '', attackBonus: 0, damageRoll: '', damageType: '', range: 0, properties: [], notes: '' })])}>
          <AddLine>Add an attack</AddLine>
        </button>
        <ListLimitNote full={full} />
      </RowGroup>
    </div>
  );
}
