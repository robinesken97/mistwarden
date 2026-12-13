/**
 * SpellcastingBlock Component
 *
 * The sheet's Spells tab: the save DC and attack bonus as tiles, a filter,
 * then the cantrips and each spell level with its slots, the spells drawn as
 * the Library draws its rows. A spell linked to the Spell Library takes its
 * school's symbol, its range, area and duration and its casting cost from
 * there; one typed by hand shows its name and tags. Each row opens below
 * itself: the text, the library's details, Place area. Where the tab is
 * narrow, the cost and the tags move into the opened part.
 */

import React, { useState } from 'react';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import { countsAsPrepared, hasSpellcasting, fifthEditionPreparedMax, slotChips, fifthEditionSpellSaveDCBreakdown, fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDC, fifthEditionSpellAttackBonus, isPrepared, type Breakdown } from '@/utils/rules/fifthEdition';
import { SPELL_SLOTS_MAX } from '@/constants/sheetLimits';
import { libraryChanged } from '@/utils/libraryRows';
import { rangeInBrief, spellSymbol } from '@/utils/libraryRowContent';
import { areaInWords } from '@/utils/spells';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { arcaneRecovery, castLevels, type SlotPool, concentrationOnCast, levelName, spendsOnCast } from '@/utils/sheetMechanics';
import { attackPurpose, damagePurpose } from '@/utils/rollPurposes';
import { readHigherLevel, spellDamage, type DamagePart } from '@/utils/spellDice';
import { innateSpells, sheetModifiers, spellTermText, withSpellDamageMods, type InnateSpell, type SourcedModifier } from '@/utils/rules/effects';
import { innateAttack, innateDC } from '@/utils/innateSpells';
import type { SheetRollHandler } from '../../useSheetRolls';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { cn } from '@/utils/cn';
import { PlaceSpellArea } from './PlaceSpellArea';
import { LibraryChangedNotice, useLibraryReadable, useLinkedSpells } from './LibraryLink';
import { UsePips } from './FeatureUses';
import { CAP, EX, LINE_LABEL, ROW_META, ROW_NAME, ROW_PILL, SECTION_HEADING, SECTION_NOTE, SHEET_CHIP, SHEET_PILL, SHEET_PILL_OFF, SHEET_PILL_ON, SHEET_TILE, TILE_LABEL, TILE_NOTE, TILE_PILL, TILE_VALUE } from '../sheetStyle';
import { sheetRoll } from '../../useSheetRolls';
import type { CastRequest, SheetLive } from '../sheetLive';
import type {
  FifthEditionCharacterData,
  FifthEditionConcentration,
  FifthEditionSpellcasting as Spellcasting,
  FifthEditionSpell as Spell,
  FifthEditionSpellSlot as SpellSlot,
} from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';

interface SpellcastingBlockProps {
  spellcasting: Spellcasting;
  /**
   * The whole sheet, so the save DC and attack bonus can be derived rather than
   * read from the stored copy. Both used to be typed in by hand and could sit
   * out of step with the proficiency bonus and ability that define them.
   */
  character?: unknown;
  /** The character's campaign, whose Spell Library a linked spell row reads; null for none. */
  campaignId?: string | null;
  /** The owner's and the GM's taps: slot gems and Cast. Absent, the tab is read-only. */
  live?: SheetLive;
  /** The campaign's edition ("2014" or "2024"): the 2024 rules have no prepared-spell table here, so their maximum is the typed one. */
  edition?: string;
  /** Rolls a spell attack (a d20 test, in the sheet's Roll mode) and a spell's damage; absent where the sheet cannot roll. */
  onRollAttack?: SheetRollHandler;
  onRollDamage?: SheetRollHandler;
}

/**
 * The spells a feature gives without a slot that the Spells tab shows: those with a spell named (a pick made), but not a cantrip
 * cast at will that the sheet already lists.
 */
export function innateEntries(sheet: FifthEditionCharacterData | undefined): InnateSpell[] {
  if (!sheet) return [];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const own = spellRows(sheet.spellcasting ?? {});
  const typed = typedCantrips(sheet.spellcasting ?? {});
  return innateSpells(sheet).filter((i) => i.spell && !(!i.uses && i.level === 0 && (own.some((s) => same(s.name, i.spell!)) || typed.some((name) => same(name, i.spell!)))));
}

/** A stored slot, or null when it is not one with a usable count. */
function readSlot(value: unknown): SpellSlot | null {
  if (typeof value !== 'object' || value === null) return null;
  const { total, expended } = value as Record<string, unknown>;
  if (typeof total !== 'number' || !Number.isFinite(total)) return null;
  return { total, expended: typeof expended === 'number' && Number.isFinite(expended) ? expended : 0 };
}

/** A slot's total and what is left of it, never fewer than none. */
function slotCount(slot: SpellSlot) {
  const total = Math.max(0, slot.total);
  return { total, left: Math.min(total, Math.max(0, total - slot.expended)) };
}

/** Every list is optional on the stored sheet; reading a missing one threw. */
const spellRows = (spellcasting: Spellcasting): Spell[] => (Array.isArray(spellcasting.spells) ? spellcasting.spells : []);
const typedCantrips = (spellcasting: Spellcasting): string[] => (Array.isArray(spellcasting.cantrips) ? spellcasting.cantrips : []);

/** For the tab's label: how many spells, and the slots left of all slots. */
export function spellCounts(spellcasting: Spellcasting | undefined): { spells: number; left: number; total: number } {
  if (!spellcasting) return { spells: 0, left: 0, total: 0 };
  const chips = slotChips({ spellcasting });
  return {
    spells: spellRows(spellcasting).length + typedCantrips(spellcasting).length,
    left: chips.reduce((sum, chip) => sum + chip.total - chip.expended, 0),
    total: chips.reduce((sum, chip) => sum + chip.total, 0),
  };
}

type Cost = 'action' | 'bonus' | 'reaction';
const COST_LABEL: Record<Cost, string> = { action: 'Action', bonus: 'Bonus', reaction: 'Reaction' };

/** "1 bonus action" → bonus; a longer casting time ("1 minute") has no cost of the three, and keeps its words. */
export function spellCost(castingTime: string | null | undefined): { cost: Cost | null; label: string } | null {
  const text = (castingTime ?? '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  if (/^1 bonus action/.test(lower)) return { cost: 'bonus', label: COST_LABEL.bonus };
  if (/^1 reaction/.test(lower)) return { cost: 'reaction', label: COST_LABEL.reaction };
  if (/^1 action/.test(lower)) return { cost: 'action', label: COST_LABEL.action };
  return { cost: null, label: text.split(',')[0] };
}

type Filter = 'all' | Cost | 'ritual' | 'concentration';

/** One row of the tab: a sheet spell, or a cantrip typed by name alone. */
interface Row { spell: Spell; linked: SpellSummary | null; /** Its place in the sheet's spell list; -1 for a cantrip typed by name alone and for an innate spell. */ index: number; /** Set where a feature gives the spell without a slot (rules/effects/innate.ts). */ innate?: InnateSpell }

const ordinal = levelName;

/** "8 + prof 3 + Int 4": a breakdown's terms as the tile's note. */
function termsInBrief(value: Breakdown): string {
  return value.terms.map((term) => (term.label === 'Base' ? `${term.amount}`
    : `${term.label === 'Proficiency' ? 'prof' : term.label === 'Other' ? 'other' : term.label.slice(0, 3)} ${term.amount}`)).join(' + ');
}

const TAG = 'grid size-5 place-items-center rounded-full border border-ink/25 text-[11px] font-bold text-ink-secondary';

function Tags({ spell }: { spell: Spell }) {
  return (
    <>
      {spell.concentration && <span className={TAG} title="Concentration"><span aria-hidden="true" className={CAP}>C</span><span className="sr-only">Concentration</span></span>}
      {spell.ritual && <span className={TAG} title="Ritual"><span aria-hidden="true" className={CAP}>R</span><span className="sr-only">Ritual</span></span>}
    </>
  );
}

/** The casting time: the library's, else the one typed on the row. */
const castingTimeOf = (row: Pick<Row, 'spell' | 'linked'>) => row.linked?.castingTime ?? row.spell.castingTime;

function CostPill({ castingTime }: { castingTime: string | null | undefined }) {
  const cost = spellCost(castingTime);
  if (!cost) return null;
  return <span className={cn(ROW_PILL, 'w-19 bg-transparent px-1 text-(--sheet-accent)', cost.cost === 'reaction' && 'border-success-ink text-success-ink', cost.cost === 'bonus' && 'border-warning-ink text-warning-ink')}><span className={CAP}>{cost.label}</span></span>;
}

type CastStep = { kind: 'level' } | { kind: 'slot'; level: number } | { kind: 'use' } | { kind: 'concentration'; level: number | null; spend: boolean };

/**
 * "Cast at": the levels a spell can go at with what is left, As ritual where it can, and the questions the rules
 * ask: spend the slot (suggest mode) and end the concentration held (suggest mode, for a concentration spell).
 * A cantrip comes here only for the second question. A spell a feature gives without a slot (`innate`) asks to spend its own
 * use instead of a slot (suggest mode, where it has a count) and then the second question.
 */
function CastPicker({ spell, spellcasting, live, held, build, cantrip, innate, onClose }: {
  spell: Spell; spellcasting: Spellcasting; live: SheetLive; held: FifthEditionConcentration | null;
  build: (slotLevel: number | null, spend: boolean, keepConcentration: boolean) => CastRequest; cantrip: boolean; innate?: { asksUse: boolean }; onClose: () => void;
}) {
  const mode = spendsOnCast(live.slotsOnCast);
  const asksToEnd = !!spell.concentration && concentrationOnCast(live.concentrationMode, held, spell.name) === 'ask';
  const asksOnly = cantrip || (!!innate && !innate.asksUse);
  const [step, setStep] = useState<CastStep>(innate?.asksUse ? { kind: 'use' } : asksOnly ? { kind: 'concentration', level: null, spend: false } : { kind: 'level' });
  const send = (slotLevel: number | null, spend: boolean, keep = false) => { live.cast(build(slotLevel, spend, keep)); onClose(); };
  const afterSlot = (level: number | null, spend: boolean) => (asksToEnd ? setStep({ kind: 'concentration', level, spend }) : send(level, spend));
  const choose = (level: number) => (mode === 'ask' ? setStep({ kind: 'slot', level }) : afterSlot(level, mode === 'spend'));
  return (
    <div data-cast-picker className="@container mb-3 grid gap-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3 text-sm text-ink">
      {step.kind === 'level' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className={LINE_LABEL}>Cast at</span>
            {spell.ritual && <button type="button" className={cn(SHEET_PILL, SHEET_PILL_ON)} onClick={() => afterSlot(null, false)}><span className={CAP}>As ritual</span></button>}
            <button type="button" className={cn(SHEET_CHIP, 'ml-auto')} onClick={onClose}><span className={CAP}>Cancel</span></button>
          </div>
          {/* The levels in one row of equal columns at any count: each the slot strip's gem with what is left under it (beside it from 34 rem). */}
          <div className="grid auto-cols-fr grid-flow-col gap-1">
            {castLevels({ spellcasting }, spell.level).map(({ level, left }) => {
              const blocked = mode !== 'leave' && left === 0;
              const dice = build(level, false, false).damage?.expression;
              return (
                <button key={level} type="button" disabled={blocked} onClick={() => choose(level)}
                  title={blocked ? 'No slot left' : undefined}
                  aria-label={`Cast at ${levelName(level)}${mode === 'leave' ? '' : left === 0 ? ', no slot left' : `, ${left} left`}${dice ? `, rolls ${dice} damage` : ''}`}
                  className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border py-1 enabled:border-(--sheet-accent)/40 enabled:hover:bg-(--sheet-accent-bg) disabled:cursor-not-allowed disabled:border-dashed disabled:border-ink/25 disabled:bg-ink/[.04] @min-[34rem]:flex-row @min-[34rem]:gap-1.5 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">
                  <LevelGem level={level} left={mode === 'leave' || left > 0} soft />
                  {/* A level with no slot left: muted gem and count in colour (not opacity, so the contrast stays), and a dashed edge. The words "no slot" are in the label and the title, not drawn: they did not fit the nine narrow columns, and beside the gem at the wide ones they sat off its line. */}
                  {mode !== 'leave' && <span className={cn(EX, 'text-[13px] whitespace-nowrap tabular-nums')}>
                    <b className={cn('font-semibold', blocked ? 'text-ink-muted' : 'text-ink')}>{left}</b>
                  </span>}
                </button>
              );
            })}
          </div>
        </>
      )}
      {step.kind === 'use' && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={LINE_LABEL}>Spend a use of {spell.name}?</span>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_ON)} onClick={() => afterSlot(null, true)}><span className={CAP}>Spend use</span></button>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_OFF)} onClick={() => afterSlot(null, false)}><span className={CAP}>Just log it</span></button>
          <button type="button" className={cn(SHEET_CHIP, 'ml-auto')} onClick={onClose}><span className={CAP}>Cancel</span></button>
        </div>
      )}
      {step.kind === 'slot' && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={LINE_LABEL}>Spend a {levelName(step.level).replace(' level', '-level')} slot?</span>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_ON)} onClick={() => afterSlot(step.level, true)}><span className={CAP}>Spend slot</span></button>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_OFF)} onClick={() => afterSlot(step.level, false)}><span className={CAP}>Just log it</span></button>
          <button type="button" className={cn(SHEET_CHIP, 'ml-auto')} onClick={() => setStep({ kind: 'level' })}><span className={CAP}>Back</span></button>
        </div>
      )}
      {step.kind === 'concentration' && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={LINE_LABEL}>End concentration on {held?.spell}?</span>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_ON)} onClick={() => send(step.level, step.spend, false)}><span className={CAP}>End it</span></button>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_OFF)} onClick={() => send(step.level, step.spend, true)}><span className={CAP}>Keep it</span></button>
          <button type="button" className={cn(SHEET_CHIP, 'ml-auto')} onClick={() => (asksOnly ? onClose() : innate ? setStep({ kind: 'use' }) : setStep({ kind: 'level' }))}><span className={CAP}>{asksOnly ? 'Cancel' : 'Back'}</span></button>
        </div>
      )}
    </div>
  );
}

/** What only shows (the save DC, or a roll the sheet cannot make): plain text in the chips' row, with no border, so it is not taken for a button. */
const STATIC_CHIP = 'inline-flex min-h-8.5 items-center px-1 text-[13.5px] pointer-coarse:text-base font-medium text-ink-secondary';

/**
 * The dice a spell offers in its detail: the spell attack to roll, the save DC it sets (nothing to roll, so
 * not a button), and each damage entry to roll, a cantrip's grown for the character's level. Each chip
 * rolls through the sheet's roll path; without one they are shown only.
 */
function SpellChips({ spell, linked, castLevel, attackBonus, saveDC, characterLevel, sheet, mods, onRollAttack, onRollDamage }: {
  spell: Spell; linked: SpellSummary | null; /** The level an innate spell goes at where it is not its own. */ castLevel?: number; attackBonus: number; saveDC: number | undefined; characterLevel: number; sheet?: FifthEditionCharacterData; mods: readonly SourcedModifier[]; onRollAttack?: SheetRollHandler; onRollDamage?: SheetRollHandler;
}) {
  const damage = modifiedDamage(spellDamage({ damage: linked?.damage, higherLevel: linked?.higherLevel, spellLevel: spell.level, slotLevel: castLevel, characterLevel }), spell, linked, castLevel ?? spell.level, sheet, mods);
  if (!linked?.attackType && !linked?.saveAbility && damage.length === 0) return null;
  const bonus = `${attackBonus >= 0 ? '+' : ''}${attackBonus}`;
  const chip = 'min-h-8.5';
  return (
    <div data-spell-chips className="flex flex-wrap items-center gap-2">
      {linked?.attackType && (onRollAttack
        ? <button type="button" className={cn(SHEET_CHIP, chip)} aria-label={`Roll spell attack for ${spell.name}, ${bonus}`} onClick={() => void onRollAttack(`1d20${bonus}`, attackPurpose(spell.name))} {...sheetRoll}><span className={CAP}>Attack {bonus}</span></button>
        : <span className={STATIC_CHIP}><span className={CAP}>Attack {bonus}</span></span>)}
      {linked?.saveAbility && saveDC !== undefined && <span className={STATIC_CHIP}><span className={CAP}>Save DC {saveDC} {linked.saveAbility.slice(0, 3).toUpperCase()}</span></span>}
      {damage.map((part) => {
        const text = `Damage ${part.expression}${part.type ? ` ${part.type}` : ''}`;
        const added = part.terms.map(spellTermText).join(', ');
        return onRollDamage
          ? <button key={part.expression + part.type} type="button" className={cn(SHEET_CHIP, chip)} aria-label={`Roll ${text} for ${spell.name}`} title={added || undefined} onClick={() => void onRollDamage(part.expression, damagePurpose(spell.name, added || undefined))} {...sheetRoll}><span className={CAP}>{text}</span></button>
          : <span key={part.expression + part.type} className={STATIC_CHIP}><span className={CAP}>{text}</span></span>;
      })}
    </div>
  );
}

/** A spell's damage with the sheet's spell modifiers in it (Empowered Evocation, Elemental Affinity); each part names what it was given. */
function modifiedDamage(parts: DamagePart[], spell: Spell, linked: SpellSummary | null, level: number, sheet: FifthEditionCharacterData | undefined, mods: readonly SourcedModifier[]) {
  return withSpellDamageMods(parts, sheet, mods, { level, school: linked?.school ?? spell.school, classes: linked?.classes });
}

/** What the library says of a spell above its level or, for a cantrip, as the character grows: the dice, or its text when it is not dice. */
function higherLevelLine(spell: Spell, higherLevel: string | null | undefined): string | null {
  const text = (higherLevel ?? '').trim();
  if (!text) return null;
  const step = readHigherLevel(text);
  if (!step) return `At higher levels: ${text}`;
  if (step.kind === 'cantrip') return spell.level === 0 ? `Damage grows by ${step.dice} at levels 5, 11 and 17` : null;
  return spell.level > 0 ? `At higher levels: +${step.dice} per ${step.every === 2 ? 'two slot levels' : 'slot level'} above ${levelName(spell.level).replace(' level', '')}` : null;
}

/** The mockup's Cast button (118 px by 32, 44 px high on a touch screen) and its 44 px chevron column, the same at every width. */
const CAST_BUTTON = 'inline-flex h-8 w-full items-center justify-center rounded-[9px] border border-ink/20 bg-ink/[.03] px-1 text-[13.5px] pointer-coarse:text-base font-medium text-ink whitespace-nowrap transition-colors hover:bg-(--sheet-accent-bg) pointer-coarse:h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)';
/** The prepare pill in the Cast slot: as wide as the slot, 32 px high (44 on a touch screen). */
const PREPARE_PILL = cn(SHEET_PILL, 'w-full min-h-8 px-1 whitespace-nowrap');
const SPELL_EXPAND = 'grid size-11 place-items-center rounded-[10px] text-ink-secondary hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';

interface RowContext { /** The character prepares spells (a caster who knows its spells has none to prepare). */ prepares: boolean; /** Prepare mode: each levelled spell's cast slot is its prepare pill. */ preparing: boolean; campaignId?: string | null; live?: SheetLive; spellcasting: Spellcasting; held: FifthEditionConcentration | null; attackBonus: number; saveDC: number | undefined; characterLevel: number; sheet?: FifthEditionCharacterData; mods: readonly SourcedModifier[]; onRollAttack?: SheetRollHandler; onRollDamage?: SheetRollHandler }

const SpellRow: React.FC<Row & RowContext> = ({ spell, linked, index, innate, prepares, preparing, campaignId, live, spellcasting, held, attackBonus, saveDC, characterLevel, sheet, mods, onRollAttack, onRollDamage }) => {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const castingTime = castingTimeOf({ spell, linked });
  const range = linked?.range ?? spell.range;
  const duration = linked?.duration ?? spell.duration;
  // The casting time has a column of its own from 40 rem; narrower it moves into this line.
  const innateLeft = innate?.uses ? innate.uses.max - innate.uses.used : null;
  const rest = [
    innate ? `${innate.source} · ${innateLeft === null ? 'at will' : `${innateLeft} of ${innate.uses!.max} left`}` : null,
    range ? rangeInBrief(range) : null,
    linked?.area ? areaInWords(linked.area) : null,
    duration ? duration.toLowerCase() : null,
    spell.level > 0 && prepares && !isPrepared(spell) ? 'not prepared' : null,
    // In prepare mode the pill already says it.
    spell.level > 0 && spell.alwaysPrepared && !preparing ? 'always prepared' : null,
  ].filter(Boolean).join(' · ');
  const hasTags = spell.ritual || spell.concentration;
  const school = linked?.school ?? spell.school;
  const kind = school ? (spell.level === 0 ? `${school} cantrip` : `${levelName(spell.level)} ${school.toLowerCase()}`) : null;
  const higher = higherLevelLine(spell, linked?.higherLevel);

  // The cast as the sheet is asked for it: a higher slot rolls the damage it grows to; a concentration spell carries what to concentrate on.
  const build = (slotLevel: number | null, spend: boolean, keepConcentration: boolean): CastRequest => {
    // The level it goes at: the slot's, or for an innate spell the level its feature gives (Hellish Rebuke as a 2nd-level spell).
    const at = innate ? innate.level : slotLevel;
    const raised = at !== null && at > spell.level && linked?.damage
      ? spellDamage({ damage: linked.damage, higherLevel: linked.higherLevel, spellLevel: spell.level, slotLevel: at, characterLevel })[0] : undefined;
    const grown = raised && modifiedDamage([raised], spell, linked, at!, sheet, mods)[0];
    return {
      name: spell.name, spellLevel: spell.level, slotLevel: innate ? null : slotLevel, ritual: !innate && slotLevel === null && spell.level > 0, spend: innate ? spend && !!innate.uses : spend,
      ...(innate ? { innate: { key: innate.key, source: innate.source, level: innate.level } } : {}),
      ...(grown ? { damage: { expression: grown.expression, purpose: damagePurpose(spell.name, [levelName(at!), ...grown.terms.map(spellTermText)].join(', ')) } } : {}),
      ...(spell.concentration ? { concentration: { spell: spell.name, ...(spell.librarySpellId ? { librarySpellId: spell.librarySpellId } : {}), ...(duration ? { duration } : {}) }, keepConcentration } : {}),
    };
  };
  // A cantrip and an innate spell cast at once, unless the rules ask something first: to end the concentration held, or (innate, with a count) whether to spend its use.
  const spendMode = spendsOnCast(live?.slotsOnCast ?? 'auto');
  const innateAsks = !!innate?.uses && spendMode === 'ask';
  const cantripAsks = !!live && (spell.level === 0 || !!innate) && !!spell.concentration && concentrationOnCast(live.concentrationMode, held, spell.name) === 'ask';
  const castsAtOnce = (spell.level === 0 || !!innate) && !cantripAsks && !innateAsks;
  const noUseLeft = !!innate?.uses && innateLeft === 0 && spendMode === 'spend';
  return (
    <li className="border-t border-ink/8 first:border-t-0">
      <div className={cn('grid min-h-16 items-center gap-x-3 py-2 [--chev:2.75rem]',
        // The Cast slot: 96 px on a phone, 118 px from 40 rem, a short separator before it.
        live ? 'grid-cols-[2.5rem_minmax(0,1fr)_1px_6rem_var(--chev)] pointer-coarse:gap-x-1.5 @min-[40rem]:grid-cols-[2.5rem_minmax(0,1fr)_1px_5.25rem_3.25rem_1px_7.375rem_var(--chev)]'
          : 'grid-cols-[2.5rem_minmax(0,1fr)_var(--chev)] @min-[40rem]:grid-cols-[2.5rem_minmax(0,1fr)_1px_5.25rem_3.25rem_var(--chev)]')}>
        <SymbolDisc {...spellSymbol(linked?.school ?? spell.school)} className="size-10" />
        <span className="min-w-0">
          <span className={cn(ROW_NAME, 'block italic', spell.level > 0 && prepares && !isPrepared(spell) && 'text-ink-secondary')}>{spell.name}</span>
          {(castingTime || rest) && (
            <span className={cn(ROW_META, 'block')}>
              {castingTime && <span className="@min-[40rem]:hidden">{castingTime}{rest ? ' · ' : ''}</span>}
              {rest}
            </span>
          )}
        </span>
        <span aria-hidden="true" className="hidden h-7 w-px justify-self-center bg-ink/15 @min-[40rem]:block" />
        <span className="hidden justify-center @min-[40rem]:flex"><CostPill castingTime={castingTime} /></span>
        <span className="hidden justify-center gap-1 @min-[40rem]:flex"><Tags spell={spell} /></span>
        {live && <span aria-hidden="true" className="h-7 w-px justify-self-center bg-ink/15" />}
        {live && preparing && spell.level > 0 && index >= 0 ? (
          <button type="button" aria-pressed={isPrepared(spell)} disabled={spell.alwaysPrepared} aria-label={spell.alwaysPrepared ? `${spell.name}: always prepared` : `Prepare ${spell.name}`}
            className={cn(PREPARE_PILL, isPrepared(spell) ? SHEET_PILL_ON : SHEET_PILL_OFF, spell.alwaysPrepared && 'cursor-not-allowed')}
            onClick={() => live.setPrepared(index, spell.name, !spell.prepared)}>
            <span className={CAP}>{spell.alwaysPrepared ? 'Always' : spell.prepared ? 'Prepared' : 'Prepare'}</span>
          </button>
        ) : live && (
          <button type="button" aria-expanded={!castsAtOnce ? picking : undefined} aria-label={`Cast ${spell.name}`} disabled={noUseLeft} title={noUseLeft ? 'No use left' : undefined}
            className={cn(CAST_BUTTON, picking && 'border-(--sheet-accent) bg-(--sheet-accent-bg)', noUseLeft && 'cursor-not-allowed border-dashed border-ink/25 bg-ink/[.04] text-ink-secondary hover:bg-ink/[.04]')}
            onClick={() => (castsAtOnce ? live.cast(build(null, !!innate && spendMode === 'spend', false)) : setPicking(!picking))}>
            <span className={CAP}>{spell.level > 0 && spell.ritual ? 'Cast · Ritual' : 'Cast'}</span>
          </button>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Details of ${spell.name}`}
          onClick={() => setOpen(!open)}
          className={cn(SPELL_EXPAND, open && 'bg-ink/10')}
        >
          <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>
      {live && picking && <CastPicker spell={spell} spellcasting={spellcasting} live={live} held={held} build={build} cantrip={spell.level === 0} innate={innate ? { asksUse: innateAsks } : undefined} onClose={() => setPicking(false)} />}
      {open && (
        <div className="mb-3 space-y-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3 text-sm text-ink">
          {kind && <p className="text-ink-secondary">{kind}</p>}
          {(spellCost(castingTime) || hasTags) && (
            <div className="flex items-center gap-2 @min-[40rem]:hidden"><CostPill castingTime={castingTime} /><Tags spell={spell} /></div>
          )}
          {innate?.uses && (
            <div className="flex flex-wrap items-center gap-x-3">
              <span className={LINE_LABEL}>{innate.source}</span>
              <UsePips name={spell.name} uses={innate.uses} onSet={live?.setInnateUsed ? (used) => live.setInnateUsed!(innate.key, used) : undefined} />
            </div>
          )}
          <SpellChips spell={spell} linked={linked} castLevel={innate?.level} attackBonus={innate && sheet ? innateAttack(sheet, innate) : attackBonus} saveDC={innate && sheet ? innateDC(sheet, innate) : saveDC} characterLevel={characterLevel} sheet={sheet} mods={mods} onRollAttack={onRollAttack} onRollDamage={onRollDamage} />
          {/* By hand, in every rule mode: concentrate on the spell without casting it (a spell cast at another table, or the rule left to the player). */}
          {live && spell.concentration && (
            held?.spell === spell.name
              ? <p className="text-ink-secondary">Concentrating on this spell.</p>
              : <button type="button" className={SHEET_CHIP} aria-label={`Concentrate on ${spell.name}`} onClick={() => live.concentrate({ spell: spell.name, ...(spell.librarySpellId ? { librarySpellId: spell.librarySpellId } : {}), ...(duration ? { duration } : {}) })}><span className={CAP}>Concentrate</span></button>
          )}
          {higher && <p className="text-ink-secondary">{higher}</p>}
          {spell.description && <p className="whitespace-pre-wrap">{spell.description}</p>}
          {linked && !innate && libraryChanged(spell, linked) && <LibraryChangedNotice name={spell.name} />}
          {linked && <div className="-mx-3.5 -mb-3"><SpellDetails campaignId={campaignId ?? null} spell={linked} withoutHigherLevelText={!!higher} /></div>}
          {!spell.description && !linked && <p className="text-ink-muted">No description.</p>}
          <PlaceSpellArea name={spell.name} spellId={spell.librarySpellId} resolved={linked} />
        </div>
      )}
    </li>
  );
};

/** A slot: the mockup's gem, filled in the accent with its facets while it is left, an outline once used. */
const GEM_PATH = 'M7 1 13 5.5 7 15 1 5.5Z';
const GEM_EDGE = 'stroke-[color-mix(in_srgb,var(--sheet-accent),white_35%)]';
export function SlotGem({ left, slotMark = false }: { left: boolean; slotMark?: boolean }) {
  return (
    <svg viewBox="0 0 14 16" aria-hidden="true" data-slot={slotMark ? (left ? 'left' : 'used') : undefined} className="h-4.5 w-4 shrink-0">
      <path d={GEM_PATH} strokeLinejoin="round"
        className={left ? `fill-(--sheet-accent) ${GEM_EDGE}` : 'fill-none stroke-(--sheet-accent)/50'} strokeWidth={left ? 1 : 1.3} />
      {left && <path d="M1 5.5H13M4.3 5.5 7 1 9.7 5.5 7 15 4.3 5.5Z" className="fill-none stroke-[#1c1c20]/35" strokeWidth="1" />}
    </svg>
  );
}

/** One gem per slot up to the most a sheet saves; a total above that, stored before the limit, as a count alone. */
const gems = (total: number, left: number, slotMark = false, onTap?: (use: boolean) => void, name?: string) =>
  total <= SPELL_SLOTS_MAX ? Array.from({ length: total }, (_, i) => (onTap ? (
    // A gem to tap: a slot left is marked used, a used one is free again. 28 px with a mouse, 44 px on a touch screen.
    <button key={i} type="button" onClick={() => onTap(i < left)} aria-label={`${name} slot ${i + 1} of ${total}, ${i < left ? 'left: mark it used' : 'used: free it'}`}
      className="grid size-7 place-items-center rounded-lg hover:bg-(--sheet-accent-bg) pointer-coarse:size-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">
      <SlotGem left={i < left} slotMark={slotMark} />
    </button>
  ) : <SlotGem key={i} left={i < left} slotMark={slotMark} />)) : null;

function Slots({ slot, pool, live }: { slot: SpellSlot; pool: SlotPool; live?: SheetLive }) {
  const { total, left } = slotCount(slot);
  return (
    <span className={cn('inline-flex flex-wrap items-center justify-end', live ? 'gap-0' : 'gap-1')}>
      {gems(total, left, true, live && ((use) => live.markSlot(pool, use)), pool === 'pact' ? 'Pact' : `Level ${pool}`)}
      {/* Not x-height trimmed: the gem's mass is in its upper half, and the line box puts the words where the mockup does, on the gem's. */}
      <span className="ml-1.5 text-[12.5px] leading-4 font-normal tracking-normal text-ink-secondary normal-case tabular-nums">{left} of {total}{pool === 'pact' ? ' pact' : ''} left</span>
    </span>
  );
}

/** The slot pools a sheet holds (slotChips): each level lowest first, then the pact slots, each with its count. */
function slotLevels(spellcasting: Spellcasting) {
  return slotChips({ spellcasting }).map((chip) => ({
    level: chip.level, pool: chip.label === 'Pact' ? 'pact' as const : chip.level, label: chip.label === 'Pact' ? 'Pact' : undefined, total: chip.total, left: chip.total - chip.expended,
    name: chip.label === 'Pact' ? `Pact slots (level ${chip.level})` : `Level ${chip.level} slots`,
  }));
}

/** A slot level's gem: its digit in a diamond, filled in the accent while a slot of it is left, an outline once none is. */
function LevelGem({ level, left, soft = false, className = 'h-5.5 w-4.75' }: { level: number; left: boolean; className?: string; /** A level with none left, in the picker: a grey gem, so it carries the weight of the others' (and reads as switched off). */ soft?: boolean }) {
  return (
    <svg viewBox="0 0 14 16" aria-hidden="true" className={cn(className, 'shrink-0')}>
      <path d="M7 .8 13.2 5.4 7 15.2.8 5.4Z" strokeWidth=".9" strokeLinejoin="round"
        className={left ? `fill-(--sheet-accent) ${GEM_EDGE}` : soft ? 'fill-ink/30 stroke-ink/50' : 'fill-none stroke-ink/40'} />
      {/* At 7, not the box's middle (8): the point below makes the middle look low, so the number sits on the kite's wide upper body. */}
      <text x="7" y="7" textAnchor="middle" dominantBaseline="central" fontSize="7.5" fontWeight="700"
        className={left ? 'fill-(--sheet-on-fill)' : 'fill-ink-secondary'}>{level}</text>
    </svg>
  );
}

/** In the gem's place for the pact slots: a tag as tall as the gem and drawn like it (filled while a slot is left, an outline once none is), "PACT 3" cap-trimmed in its middle. */
function PactTag({ level, left, word = 'PACT' }: { level: number; left: boolean; word?: string }) {
  return (
    <span className={cn('grid h-5 shrink-0 place-items-center rounded-[5px] border px-1', left ? 'border-(--sheet-accent) bg-(--sheet-accent) text-(--sheet-on-fill)' : 'border-ink/40 text-ink-secondary')}>
      <span className={cn(CAP, 'text-[10.5px] font-bold tracking-[.04em] whitespace-nowrap lining-nums tabular-nums')}>{word} {level}</span>
    </span>
  );
}

/** Whether a chip draws its slots as pips: one row of 44 px targets that fits a column of the phone's grid, four beside a gem and two beside the wider Pact tag. More are the number, with a stepper. */
const drawsPips = (total: number, label?: string) => total <= (label ? 2 : 4);

/**
 * One chip of the strip: the gem with the level's number (or, with `label`, that word in the gem's place: "Pact"), then a pip per slot,
 * up to four (two beside "Pact"); more are "5/6" in the same chip, which `onOpen` makes a button (it opens the stepper). `onToggle` makes the pips buttons:
 * it is told whether the slot tapped is available (spend it) or spent (free it).
 */
export function SlotChip({ level, label, name, left, total, onToggle, onOpen, open = false }: { level: number; label?: string; name: string; left: number; total: number; onToggle?: (spend: boolean) => void; onOpen?: () => void; open?: boolean }) {
  const pips = drawsPips(total, label);
  return (
    <div data-slot-chip={label ?? level} {...(onToggle || onOpen ? {} : { role: 'img', 'aria-label': `${name} slots: ${left} of ${total} left` })}
      className="flex h-11 shrink-0 items-center justify-start gap-1.5 rounded-full border border-ink/15 bg-ink/5 px-2.5">
      {label ? (
        <PactTag level={level} left={left > 0} word={label.toUpperCase()} />
      ) : (
        <LevelGem level={level} left={left > 0} className="h-5 w-4.5" />
      )}
      {pips ? (
        <span className="flex shrink-0 items-center gap-1.25">
          {Array.from({ length: total }, (_, i) => {
            const available = i < left;
            const pip = <span aria-hidden="true" className={cn('block size-2.75 rounded-full border-[1.5px] border-(--sheet-accent)', available && 'bg-(--sheet-accent)')} />;
            return onToggle ? (
              // Spend the slot, or free it: the pip's target reaches past it to 44 px.
              <button key={i} type="button" onClick={() => onToggle(available)}
                aria-label={`${name} slot ${i + 1}, ${available ? 'available' : 'spent'}`}
                className="relative grid size-2.75 cursor-pointer place-items-center rounded-full after:absolute after:-inset-1 after:-inset-y-4 after:content-[''] focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">{pip}</button>
            ) : <span key={i} className="grid size-2.75 place-items-center">{pip}</span>;
          })}
        </span>
      ) : onOpen ? (
        <button type="button" onClick={onOpen} aria-expanded={open} aria-label={`${name} slots: ${left} of ${total} left. Change them`}
          className="relative text-[13px] whitespace-nowrap lining-nums tabular-nums after:absolute after:-inset-x-1 after:-inset-y-4 after:content-[''] focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">
          <span className={CAP}><b className="font-semibold text-ink">{left}</b><span className="text-ink-secondary">/{total}</span></span>
        </button>
      ) : (
        <span className="text-[13px] whitespace-nowrap lining-nums tabular-nums"><span className={CAP}><b className="font-semibold text-ink">{left}</b><span className="text-ink-secondary">/{total}</span></span></span>
      )}
    </div>
  );
}

/**
 * The slots left at a glance, on either tab: a chip per level (44 px, card
 * colour, a 1 px border) holding the level's gem and a pip per slot, filled in
 * the accent while the slot is left and a ring once it is spent. The chips are natural
 * widths (gem plus the level's pips, 10 px padding each side), left-aligned and wrapping, 8 px apart.
 With `live` each pip is a button:
 * a slot left is marked used, a spent one is free again. A level of more than
 * four slots is its number "5/6" in the chip, opening a stepper. The strip
 * sits on a row of its own under the tabs.
 */
export function SpellSlotStrip({ spellcasting, live }: { spellcasting: Spellcasting; live?: SheetLive }) {
  const levels = slotLevels(spellcasting);
  const [stepping, setStepping] = useState<SlotPool | null>(null);
  if (levels.length === 0) return null;
  const open = live ? levels.find((slot) => slot.pool === stepping && !drawsPips(slot.total, slot.label)) : undefined;
  return (
    <div data-slot-strip className="@container pt-3">
      <div role="group" aria-label="Spell slots" className="flex flex-wrap gap-2">
        {levels.map((slot) => (
          <SlotChip key={slot.pool} level={slot.level} {...(slot.label ? { label: slot.label } : {})} name={slot.label ? `${slot.label} level ${slot.level}` : `Level ${slot.level}`} left={slot.left} total={slot.total}
            onToggle={live && drawsPips(slot.total, slot.label) ? (spend) => live.markSlot(slot.pool, spend) : undefined}
            onOpen={live && !drawsPips(slot.total, slot.label) ? () => setStepping(stepping === slot.pool ? null : slot.pool) : undefined} open={stepping === slot.pool} />
        ))}
      </div>
      {live && open && (
        <div role="group" aria-label={`Change ${open.pool === 'pact' ? `pact level ${open.level}` : `level ${open.level}`} slots`} data-slots-stepper className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-2">
          <span className="mr-1 text-sm font-semibold text-ink">{open.pool === 'pact' ? 'Pact' : `Level ${open.level}`}</span>
          <button type="button" className={STEP_SLOT} aria-label={`Spend a ${open.pool === 'pact' ? 'pact' : `level ${open.level}`} slot`} disabled={open.left === 0} onClick={() => live.markSlot(open.pool, true)}><Minus className="size-4" aria-hidden="true" /></button>
          <span className="min-w-12 text-center font-heading text-xl font-semibold tabular-nums text-ink" aria-live="polite">{open.left}/{open.total}</span>
          <button type="button" className={STEP_SLOT} aria-label={`Get a ${open.pool === 'pact' ? 'pact' : `level ${open.level}`} slot back`} disabled={open.left >= open.total} onClick={() => live.markSlot(open.pool, false)}><Plus className="size-4" aria-hidden="true" /></button>
          <button type="button" className={cn(SHEET_CHIP, 'ml-auto min-h-9')} onClick={() => setStepping(null)}><span className={CAP}>Done</span></button>
        </div>
      )}
    </div>
  );
}

const STEP_SLOT = 'grid size-11 shrink-0 place-items-center rounded-[10px] border border-ink/12 bg-surface-light text-ink hover:bg-ink/10 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';

const LEVEL_HEADING = 'mt-3 mb-2 flex font-body flex-wrap items-center justify-between gap-x-3 border-b pb-2 border-(--sheet-accent)/45 text-[13px] leading-[1.2] font-semibold tracking-[.06em] text-(--sheet-accent) uppercase';

/** Arcane Recovery's (or Natural Recovery's) picker: slots chosen one tap at a time from the spent ones of 5th level and below, within half the class level; Recover gives them back. */
function RecoverPanel({ recovery, live, onClose }: { recovery: NonNullable<ReturnType<typeof arcaneRecovery>>; live: SheetLive; onClose: () => void }) {
  const [chosen, setChosen] = useState<SlotPool[]>([]);
  const levelOf = (pool: SlotPool) => recovery.spent.find((s) => s.pool === pool)?.level ?? 0;
  const total = chosen.reduce<number>((sum, pool) => sum + levelOf(pool), 0);
  return (
    <div data-recover-picker className="@container mb-3.5 grid gap-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3 text-sm text-ink">
      <div className="flex flex-wrap items-center gap-2">
        <span className={LINE_LABEL}>Recover slots</span>
        <span className="text-ink-secondary tabular-nums">{total} of {recovery.budget} slot levels</span>
        <button type="button" className={cn(SHEET_CHIP, 'ml-auto')} onClick={onClose}><span className={CAP}>Cancel</span></button>
      </div>
      <div className="grid auto-cols-fr grid-flow-col gap-1">
        {recovery.spent.map(({ pool, level, expended }) => {
          const picked = chosen.filter((p) => p === pool).length;
          const blocked = picked >= expended || total + level > recovery.budget;
          return (
            <button key={pool} type="button" disabled={blocked} onClick={() => setChosen([...chosen, pool])}
              aria-label={`Recover a ${pool === 'pact' ? `pact slot (level ${level})` : `level ${level} slot`}, ${picked} of ${expended} spent chosen`}
              className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border py-1 enabled:border-(--sheet-accent)/40 enabled:hover:bg-(--sheet-accent-bg) disabled:cursor-not-allowed disabled:border-ink/15 @min-[34rem]:flex-row @min-[34rem]:gap-1.5 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">
              {pool === 'pact' ? <PactTag level={level} left={!blocked || picked > 0} /> : <LevelGem level={level} left={!blocked || picked > 0} />}
              <span className={cn(EX, 'text-[13px] whitespace-nowrap tabular-nums')}><b className="font-semibold text-ink">{picked}</b><span className="text-ink-secondary">/{expended}</span></span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={cn(SHEET_PILL, SHEET_PILL_ON)} disabled={chosen.length === 0} onClick={() => { live.recoverSlots(chosen); onClose(); }}><span className={CAP}>Recover</span></button>
        <button type="button" className={cn(SHEET_PILL, SHEET_PILL_OFF)} disabled={chosen.length === 0} onClick={() => setChosen([])}><span className={CAP}>Clear</span></button>
      </div>
    </div>
  );
}

const SpellsBody: React.FC<SpellcastingBlockProps & { linked: (SpellSummary | null)[] }> = ({ spellcasting, character, campaignId, linked, live, edition, onRollAttack, onRollDamage }) => {
  const [filter, setFilter] = useState<Filter>('all');
  const [preparing, setPreparing] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const sheet = character as FifthEditionCharacterData | undefined;
  const held = sheet?.concentration ?? null;
  const recovery = sheet ? arcaneRecovery(sheet) : null;
  const saveDC = character ? fifthEditionSpellSaveDC(character) : spellcasting.spellSaveDC;
  const attackBonus = character ? fifthEditionSpellAttackBonus(character) : (spellcasting.spellAttackBonus ?? 0);
  const spells = spellRows(spellcasting);
  const typed = typedCantrips(spellcasting);
  // Spells a feature gives without a slot, each in the group of the level it goes at. A spell of the sheet's own by that name lends its text and link,
  // else the library's spell of that name is read (the wrapper links them after the sheet's own rows).
  const innateRows: Row[] = innateEntries(sheet).map((innate, k): Row => {
    const at = spells.findIndex((own) => own.name.toLowerCase() === innate.spell!.toLowerCase());
    const own = at >= 0 ? spells[at] : undefined;
    const lib = (at >= 0 ? linked[at] : null) ?? linked[spells.length + k] ?? null;
    return {
      spell: { ...own, name: own?.name ?? innate.spell!, level: lib?.level ?? own?.level ?? innate.level, prepared: true, ritual: false, concentration: innate.concentration || !!own?.concentration || !!lib?.concentration, alwaysPrepared: undefined, librarySpellId: own?.librarySpellId ?? lib?.id },
      linked: lib, index: -1, innate,
    };
  });
  const rows: Row[] = [
    ...spells.map((spell, i) => ({ spell, linked: linked[i] ?? null, index: i })),
    ...typed.map((name) => ({ spell: { name, level: 0, prepared: true, ritual: false, concentration: false }, linked: null, index: -1 })),
    ...innateRows,
  ];
  // Each level's slots, and the pact slots at theirs (kept apart, spent apart).
  const slots = new Map<number, Array<{ pool: SlotPool; slot: SpellSlot }>>();
  const addSlots = (level: number, pool: SlotPool, slot: SpellSlot | null) => {
    if (slot && slot.total > 0) slots.set(level, [...(slots.get(level) ?? []), { pool, slot }]);
  };
  for (const [level, stored] of Object.entries(spellcasting.slots ?? {})) addSlots(Number(level), Number(level), readSlot(stored));
  const pactLevel = spellcasting.pactSlots?.level;
  if (pactLevel) addSlots(pactLevel, 'pact', readSlot(spellcasting.pactSlots));
  const groupOf = (row: Row) => row.innate?.level ?? row.spell.level;
  const levels = [...new Set([...rows.map(groupOf), ...slots.keys()])].sort((a, b) => a - b);
  const costs = rows.some((row) => spellCost(castingTimeOf(row)));
  const filters: Array<[Filter, string]> = [
    ['all', 'All'],
    ...(costs ? [['action', 'Action'], ['bonus', 'Bonus action'], ['reaction', 'Reaction']] as Array<[Filter, string]> : []),
    ['ritual', 'Ritual'],
    ['concentration', 'Concentration'],
  ];
  const shows = (row: Row) => filter === 'all'
    || (filter === 'ritual' ? row.spell.ritual : filter === 'concentration' ? row.spell.concentration : spellCost(castingTimeOf(row))?.cost === filter);
  // The sheet's own save DC, attack and prepared spells only for a character who casts: a fighter with an innate spell has the spell's own (in its opened row).
  const casts = !character || hasSpellcasting(character);
  const limit = { ...fifthEditionPreparedMax(character ?? { spellcasting }, edition), ...(casts ? {} : { prepares: false }) };
  const prepared = spells.filter(countsAsPrepared).length;
  const over = limit.prepares && limit.max !== undefined && prepared > limit.max;
  const countText = `${limit.max === undefined ? prepared : `${prepared} / ${limit.max}`} prepared`;
  const maxWhy = limit.mode === 'computed' && limit.computed ? limit.computed.terms.map((term) => `${term.label} ${term.amount}`).join(' + ') : limit.max !== undefined ? 'typed on the sheet' : null;
  // Prepare mode only where it can be used: the character prepares, and the sheet may be edited.
  const preparingNow = preparing && !!live && limit.prepares;
  // Save DC and Attack are two-up number tiles. Concentrating and the recovery tile act, so each takes a whole row at every width: text left, its button in a fixed slot on the right.
  const tiles: Array<{ key: string; label: string; value: React.ReactNode; note: React.ReactNode; action?: React.ReactNode }> = [
    ...(casts ? [
      { key: 'dc', label: 'Spell Save DC', value: saveDC, note: character ? termsInBrief(fifthEditionSpellSaveDCBreakdown(character)) : null },
      { key: 'attack', label: 'Spell Attack', value: attackBonus >= 0 ? `+${attackBonus}` : attackBonus, note: character ? termsInBrief(fifthEditionSpellAttackBreakdown(character)) : null },
    ] : []),
    ...(held ? [{
      key: 'concentrating', label: 'Concentrating', value: <i className="wrap-break-word">{held.spell}</i>,
      note: (held.duration?.replace(/^concentration,?\s*/i, '') || 'until ended').toLowerCase(),
      action: live && <button type="button" className={cn(TILE_PILL, 'w-full')} aria-label={`End concentration on ${held.spell}`} onClick={live.endConcentration}><span className={CAP}>End</span></button>,
    }] : []),
    ...(recovery ? [{
      key: 'recovery', label: recovery.name, value: recovery.budget,
      note: recovery.used ? 'used until long rest' : 'slot levels',
      action: live && !recovery.used && <button type="button" className={cn(TILE_PILL, 'w-full')} aria-expanded={recovering} disabled={recovery.spent.length === 0} onClick={() => setRecovering(!recovering)}><span className={CAP}>Recover</span></button>,
    }] : []),
  ];
  const ctx = { prepares: limit.prepares, preparing: preparingNow, campaignId, live, spellcasting, held, attackBonus, saveDC, characterLevel: sheet?.level ?? 1, sheet, mods: sheet ? sheetModifiers(sheet) : [], onRollAttack, onRollDamage };

  return (
    <section>
      <h3 className={SECTION_HEADING}>
        <span>Spellcasting</span>
        <span className={cn(SECTION_NOTE, 'flex items-center gap-1.5')}>
          {spellcasting.ability && <span>{spellcasting.ability}{limit.prepares ? ' · ' : ''}</span>}
          {limit.prepares && (live
            ? (
              <button type="button" aria-expanded={preparingNow} aria-label={`${countText}. ${preparingNow ? 'Close prepare mode' : 'Prepare spells'}`}
                className={cn('inline-flex min-h-7 items-center rounded-full border px-2.5 tabular-nums pointer-coarse:min-h-11 pointer-coarse:text-base whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--sheet-accent)',
                  over ? 'border-warning-ink font-semibold text-warning-ink' : preparingNow ? 'border-(--sheet-accent) bg-(--sheet-accent-bg) font-semibold text-ink' : 'border-ink/20 text-ink-secondary hover:bg-ink/5')}
                onClick={() => setPreparing(!preparingNow)}>
                <span className={CAP}>{countText}</span>
              </button>
            )
            : <span data-prepared-count className={cn('tabular-nums', over && 'font-semibold text-warning-ink')}>{countText}</span>)}
        </span>
      </h3>
      {over && <p data-over-max role="status" className="mb-2 text-[12.5px] text-warning-ink">Over your maximum. Fine if your GM allows it.</p>}
      {preparingNow && (
        <div data-prepare-bar className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-2 text-sm text-ink">
          <span className="min-w-0">Tap a spell to prepare it or not.{limit.max !== undefined && maxWhy && <span className="block text-[12.5px] text-ink-secondary">Maximum {limit.max}: {maxWhy}</span>}</span>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_ON, 'shrink-0')} onClick={() => setPreparing(false)}><span className={CAP}>Done</span></button>
        </div>
      )}
      {tiles.length > 0 && <div className={cn('mt-2 grid grid-cols-2 gap-2', recovering && recovery && live ? 'mb-2' : 'mb-3.5')}>
        {tiles.map(({ key, label, value, note, action }) => {
          const text = (
            <>
              <div data-tile-label className={TILE_LABEL}>{label}</div>
              <div data-tile-value className={TILE_VALUE.replace('leading-[1.38]', 'leading-[31px]')}>{value}</div>
              {note ? <div className={TILE_NOTE}>{note}</div> : null}
            </>
          );
          if (key !== 'concentrating' && key !== 'recovery') return <div key={key} data-spell-tile={key} className={SHEET_TILE.replace('pb-2.5', 'pb-2')}>{text}</div>;
          // The text block pins to the top of the tile, the button slot is centred on that block.
          return (
            <div key={key} data-spell-tile={key} className="col-span-2 flex min-h-24 min-w-0 items-start rounded-xl bg-ink/5 px-3 pt-3.5 pb-2 text-left">
              <div className="flex w-full min-w-0 items-center gap-3">
                <div data-tile-text className="flex min-w-0 flex-1 flex-col items-start gap-0.5">{text}</div>
                {action ? <div data-tile-slot className="w-24 shrink-0">{action}</div> : null}
              </div>
            </div>
          );
        })}
      </div>}
      {recovering && recovery && live && <RecoverPanel recovery={recovery} live={live} onClose={() => setRecovering(false)} />}
      <div role="group" aria-label="Filter spells" className={cn('grid grid-cols-3 gap-y-2 rounded-[10px] border border-ink/8 bg-ink/5 p-[3px]', filters.length > 3 ? '@min-[40rem]:grid-cols-6' : '')}>
        {filters.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn('inline-flex min-h-8.5 items-center justify-center rounded-[7px] px-1 text-[13px] pointer-coarse:text-base pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)',
              filter === value ? 'bg-(--sheet-fill) font-semibold text-(--sheet-on-fill)' : 'font-medium text-ink-secondary hover:bg-ink/10')}
          >
            <span className={CAP}>{label}</span>
          </button>
        ))}
      </div>
      {levels.map((level) => {
        const shown = rows.filter((row) => groupOf(row) === level && shows(row));
        const pools = slots.get(level);
        if (shown.length === 0 && (filter !== 'all' || !pools)) return null;
        return (
          <div key={level}>
            <h4 className={LEVEL_HEADING}>
              <span>{level === 0 ? 'Cantrips' : ordinal(level)}</span>
              {level === 0 ? <span className="text-[12.5px] font-normal tracking-normal text-ink-secondary normal-case">at will</span> : pools && (
                <span className="inline-flex flex-wrap items-center justify-end gap-x-3">{pools.map(({ pool, slot }) => <Slots key={pool} slot={slot} pool={pool} live={live} />)}</span>
              )}
            </h4>
            <ul>
              {shown.map((entry, index) => <SpellRow key={index} {...entry} {...ctx} />)}
            </ul>
          </div>
        );
      })}
      {rows.length === 0 && <p className="py-4 text-center text-ink-muted">No spells recorded</p>}
    </section>
  );
};

/** Reads the links only where there are some, so a sheet without a campaign never asks the server. */
const LinkedSpells: React.FC<SpellcastingBlockProps> = (props) => {
  // The sheet's own rows, then the spells its features give without a slot, linked by name (SpellsBody reads them in that order).
  const rows = [...spellRows(props.spellcasting), ...innateEntries(props.character as FifthEditionCharacterData | undefined).map((i) => ({ byName: i.spell! }))];
  const { linked } = useLinkedSpells(props.campaignId ?? null, rows);
  return <SpellsBody {...props} linked={linked} />;
};

export const SpellcastingBlock: React.FC<SpellcastingBlockProps> = (props) =>
  useLibraryReadable(props.campaignId ?? null) && (spellRows(props.spellcasting).some((spell) => spell.librarySpellId) || innateEntries(props.character as FifthEditionCharacterData | undefined).length > 0)
    ? <LinkedSpells {...props} />
    : <SpellsBody {...props} linked={[]} />;
