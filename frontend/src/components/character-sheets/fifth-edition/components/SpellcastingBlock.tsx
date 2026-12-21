/**
 * SpellcastingBlock Component
 *
 * The sheet's Spells tab: the save DC and attack bonus as tiles, a filter,
 * then the cantrips and each spell level with its slots, the spells drawn as
 * the Library draws its rows. A spell linked to the Spell Library takes its
 * school's symbol, its range, area and duration and its casting cost from
 * there; one typed by hand shows its name and tags. Each row opens below
 * itself: the text, the library's details, Place area. Where the tab is
 * narrow, the tags move into the opened part.
 */

import React, { useId, useState } from 'react';
import { Check, ChevronDown, Minus, Pencil, Plus, Sparkles } from 'lucide-react';
import AbilityWord from '@/components/ui/AbilityWord';
import type { Ability } from '@/utils/levelUp';

const ABILITY_NAMES: readonly string[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
import ElementIcon from '@/components/ui/ElementIcon';
import { KIND_INK } from '@/components/campaign/DiceResult';
import {
  ArmorNoCasting, DamageTypeName, UpcastLine, castBlockOf, castingTimeOf, modifiedDamage, rollHeadline, spellCost, typedPart, upcastParsed, upcastWords, useSpellCast, type CastBlock, type Cost,
} from './useSpellCast';
import { countsAsPrepared, hasSpellcasting, fifthEditionPreparedMax, slotChips, fifthEditionSpellSaveDCBreakdown, fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDC, fifthEditionSpellAttackBonus, isPrepared } from '@/utils/rules/fifthEdition';
import TermParts from '@/components/ui/TermParts';
import { SPELL_SLOTS_MAX } from '@/constants/sheetLimits';
import { libraryChanged } from '@/utils/libraryRows';
import { rangeInBrief, spellSymbol } from '@/utils/libraryRowContent';
import { areaInWords, lineCoversHigherLevels, readTargetScaling } from '@/utils/spells';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { SheetHead } from './SheetHead';
import { arcaneRecovery, type SlotPool, levelName } from '@/utils/sheetMechanics';
import { attackPurpose, damagePurpose } from '@/utils/rollPurposes';
import { readHigherLevel, spellDamage } from '@/utils/spellDice';
import {
  innateSpells, readDamageType, sheetModifiers,
  spellTermText, type InnateSpell, type SourcedModifier,
} from '@/utils/rules/effects';
import Tooltip from '@/components/ui/Tooltip';
import { innateAttack, innateDC } from '@/utils/innateSpells';
import { formatFormula } from '@/utils/rollFormula';
import { BlockHeader, Hint, RollEntry } from '@/components/ui';
import type { SheetRollHandler } from '../../useSheetRolls';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { cn } from '@/utils/cn';
import { PlaceSpellArea } from './PlaceSpellArea';
import { LibraryChangedNotice, useLibraryReadable, useLinkedSpells } from './LibraryLink';
import { UsePips } from './FeatureUses';
import { CAP, EX, HEAD_GHOST, LINE_LABEL, ROW_META, ROW_NAME, SHEET_CHIP, SHEET_PILL, SHEET_PILL_OFF, SHEET_PILL_ON, SHEET_TILE, TILE_LABEL, TILE_NOTE, TILE_PILL, TILE_VALUE } from '../sheetStyle';
import { sheetRoll } from '../../useSheetRolls';
import type { SheetLive } from '../sheetLive';
import type {
  FifthEditionCharacterData,
  FifthEditionConcentration,
  FifthEditionSpellcasting as Spellcasting,
  FifthEditionSpell as Spell,
  FifthEditionSpellSlot as SpellSlot,
} from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';

export { UpcastLine, spellCost, upcastWords };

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
  /** The character is in a form: said once under the title, and whether its Cast buttons are off. */
  outOfUse?: { note: React.ReactNode; off: boolean };
  /** r14h variants of a level's head, set only by the dev harness: `slots` puts the gems close together without text (a styled tooltip says what is left), as one group at the head's right end or right after the level's name; a level is a group, so the default has no accent line under its head, the group break instead (16 / hairline / 16); `line: 'accent'` brings the old line back. */
  levelHead?: { slots?: 'group' | 'after'; line?: 'none' | 'accent'; /** r14h-2: with `slots`, each gem's tap target 32 px wide (touch) instead of 23. */ gems?: 'wide' };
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

type Filter = 'all' | Cost | 'ritual' | 'concentration';

/** One row of the tab: a sheet spell, or a cantrip typed by name alone. */
interface Row { spell: Spell; linked: SpellSummary | null; /** Its place in the sheet's spell list; -1 for a cantrip typed by name alone and for an innate spell. */ index: number; /** Set where a feature gives the spell without a slot (rules/effects/innate.ts). */ innate?: InnateSpell }

const ordinal = levelName;

const TAG = 'grid size-5 place-items-center rounded-full border border-ink/25 text-[11px] font-bold text-ink-secondary';

function Tags({ spell }: { spell: Spell }) {
  return (
    <>
      {spell.concentration && <span className={TAG} title="Concentration"><span aria-hidden="true" className={CAP}>C</span><span className="sr-only">Concentration</span></span>}
      {spell.ritual && <span className={TAG} title="Ritual"><span aria-hidden="true" className={CAP}>R</span><span className="sr-only">Ritual</span></span>}
    </>
  );
}

/**
 * The dice a spell offers in its detail, each a roll entry with its die: the spell attack, and each damage entry, a
 * cantrip's grown for the character's level, with its damage type's symbol. The save DC it sets is a sentence (nothing
 * to roll). Each die rolls through the sheet's roll path; without one they are shown only.
 */
function SpellChips({ spell, linked, castLevel, attackBonus, saveDC, characterLevel, sheet, mods, onRollAttack, onRollDamage, upcast }: {
  /** What a higher slot adds: the box's last line, under a hairline. */ upcast: string | null;
  spell: Spell; linked: SpellSummary | null; /** The level an innate spell goes at where it is not its own. */ castLevel?: number; attackBonus: number; saveDC: number | undefined; characterLevel: number; sheet?: FifthEditionCharacterData; mods: readonly SourcedModifier[]; onRollAttack?: SheetRollHandler; onRollDamage?: SheetRollHandler;
}) {
  const damage = modifiedDamage(spellDamage({ damage: linked?.damage, higherLevel: linked?.higherLevel, spellLevel: spell.level, slotLevel: castLevel, characterLevel }), spell, linked, castLevel ?? spell.level, sheet, mods);
  if (!linked?.attackType && !linked?.saveAbility && damage.length === 0 && !upcast) return null;
  const bonus = `${attackBonus >= 0 ? '+' : ''}${attackBonus}`;
  const rolls = !!linked?.attackType || damage.length > 0;
  const save = linked?.saveAbility ? { ability: linked.saveAbility, dc: saveDC } : null;
  // The save stands in the box (Robin 18.12., 01c): no sentence for it.
  const note = rolls && (onRollAttack || onRollDamage) ? `Tap the die to roll it${spell.level === 0 ? ', a cantrip needs no slot' : ''}.` : '';
  const entries = (
    <div className="flex min-w-0 flex-col gap-4">
      {linked?.attackType && (
        <RollEntry expression={`1d20${bonus}`} headline={formatFormula(`1d20${bonus}`)} label={`Roll spell attack for ${spell.name}, ${bonus}`}
          onRoll={onRollAttack && (() => void onRollAttack(`1d20${bonus}`, attackPurpose(spell.name)))} dieAttrs={sheetRoll}>Spell attack</RollEntry>
      )}
      {damage.map((part) => {
        const added = part.terms.map(spellTermText).join(', ');
        return (
          <RollEntry key={part.expression + part.type} expression={part.expression} headline={rollHeadline(part.expression)} damageType={readDamageType(part.type)}
            label={`Roll Damage ${part.expression}${part.type ? ` ${part.type}` : ''} for ${spell.name}`}
            onRoll={onRollDamage && (() => void onRollDamage(part.expression, damagePurpose(spell.name, added || undefined), typedPart(part)))} dieAttrs={sheetRoll}>
            <DamageTypeName type={part.type} />{added && <span className="text-ink-muted">{` (${added})`}</span>}
          </RollEntry>
        );
      })}
    </div>
  );
  // "SAVE [symbol] DEX" over "[target] DC 15", on the two lines of the roll beside it (RollEntry: the formula's capitals, 12 px, the second line's capitals;
  // the 44 px of the die between them), each line a box as tall as those capitals so the middles line up, as the Dice tab names a save.
  const saveFacts = save && (
    <div data-spell-save role="group" className="flex h-11 shrink-0 flex-col justify-center text-sm" aria-label={`${save.ability} save${save.dc !== undefined ? `, DC ${save.dc}` : ''}`}>
      <span className="flex h-[.72em] items-center justify-end text-xl supports-[height:1cap]:h-[1cap]">
        <span className="flex items-center justify-end gap-1.5 text-sm whitespace-nowrap">
          <span className={cn('font-bold uppercase tracking-[.05em]', CAP, KIND_INK.save?.text)}>Save</span><AbilityWord ability={save.ability} />
        </span>
      </span>
      {/* Without a DC the second line stays as an empty box, so the first one keeps the formula's place. */}
      <span aria-hidden={save.dc === undefined || undefined} className="mt-3 flex h-[.72em] items-center justify-end whitespace-nowrap text-ink-secondary supports-[height:1cap]:h-[1cap]">
        {save.dc !== undefined && <><ElementIcon name="dc" size={14} className="mr-1" /><span className={CAP}>DC {save.dc}</span></>}
      </span>
    </div>
  );
  const top = (rolls || save) && <div className="flex items-start justify-between gap-4">{rolls ? entries : <span />}{saveFacts}</div>;
  return (
    // 20 px of ink from the hint to the box and from the box to the description below (Robin 18.12., 01c): the hint's capitals end on
    // its baseline, so the gap is the ink; the description's first line stands 6 px inside its box, so its 12 px gap gets 2 px of padding here.
    <div data-spell-chips className="flex flex-col gap-5 pb-0.5">
      {note && <Hint>{note}</Hint>}
      {/* The box of what the spell does (Robin 18.12., 01c): the roll, its save, and under a hairline what a higher slot adds. */}
      <div data-spell-box className="flex flex-col gap-4 rounded-xl border border-ink/12 p-4">
        {top}
        {top && upcast && <hr className="m-0 border-0 border-t border-ink/12" />}
        {upcast && <UpcastLine words={upcast} />}
      </div>
    </div>
  );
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

/** The prepare pill in the Cast slot: as wide as the slot, 32 px high (44 on a touch screen). */
const PREPARE_PILL = cn(SHEET_PILL, 'w-full min-h-8 px-1 whitespace-nowrap');
const SPELL_EXPAND = 'grid size-11 place-items-center rounded-[10px] text-ink-secondary hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)';

interface RowContext { castBlock: CastBlock | null; /** The character prepares spells (a caster who knows its spells has none to prepare). */ prepares: boolean; /** Prepare mode: each levelled spell's cast slot is its prepare pill. */ preparing: boolean; campaignId?: string | null; live?: SheetLive; spellcasting: Spellcasting; held: FifthEditionConcentration | null; attackBonus: number; saveDC: number | undefined; characterLevel: number; sheet?: FifthEditionCharacterData; mods: readonly SourcedModifier[]; onRollAttack?: SheetRollHandler; onRollDamage?: SheetRollHandler }

/** `groupEnd` (r14h-2, ?line=none): the last row of a level's list brings the whole 16 px of air to the group hairline in every state, so the block carries no margin of its own. */
const SpellRow: React.FC<Row & RowContext & { groupEnd?: boolean; noLine?: boolean }> = ({ groupEnd, noLine, spell, linked, index, innate, prepares, preparing, campaignId, live, spellcasting, held, attackBonus, saveDC, characterLevel, sheet, mods, onRollAttack, onRollDamage, castBlock }) => {
  const [open, setOpen] = useState(false);
  const castingTime = castingTimeOf({ spell, linked });
  const range = linked?.range ?? spell.range;
  const duration = linked?.duration ?? spell.duration;
  const innateLeft = innate?.uses ? innate.uses.max - innate.uses.used : null;
  // The key facts, whole parts with short hairlines between them (heal-chip mock): the casting time as its short word (Action, Bonus) at every
  // width, range and area; the duration only for a spell typed by hand (a library spell shows it in its details).
  const rest = [
    innate ? innate.source : null,
    innate ? (innateLeft === null ? 'at will' : `${innateLeft} of ${innate.uses!.max} left`) : null,
    range ? rangeInBrief(range) : null,
    linked?.area ? areaInWords(linked.area) : null,
    !linked && duration ? duration.toLowerCase() : null,
    spell.level > 0 && prepares && !isPrepared(spell) ? 'not prepared' : null,
    // In prepare mode the pill already says it.
    spell.level > 0 && spell.alwaysPrepared && !preparing ? 'always prepared' : null,
  ].filter((part): part is string => !!part);
  const hasTags = spell.ritual || spell.concentration;
  const school = linked?.school ?? spell.school;
  const kind = school ? (spell.level === 0 ? `${school} cantrip` : `${levelName(spell.level)} ${school.toLowerCase()}`) : null;
  // A cantrip's growth keeps its own line; a levelled spell says what a higher slot adds in its Upcast line (box and Cast at).
  const higher = spell.level === 0 ? higherLevelLine(spell, linked?.higherLevel) : null;
  const parsedUpcast = upcastParsed(linked);
  const { button, panel, upcast } = useSpellCast({ spell, linked, innate, spellcasting, sheet, live, held, mods, castBlock, characterLevel, campaignId, open, onRollDamage });
  // The description leaves its higher-level paragraph out only where the line above says all of it (the amount the line was read from,
  // in a paragraph of one change, or the paragraph's own words); otherwise the paragraph stays. Worked out from the paragraph the
  // description shows, so it does not wait for the read above.
  const coversParagraph = (paragraph: string) => {
    const step = readHigherLevel(linked?.higherLevel);
    const text = parsedUpcast ? null : paragraph;
    const line = higher ?? (innate ? null : upcastWords(spell.level, linked, text));
    const perTarget = readTargetScaling(text)?.per ?? null;
    const amount = spell.level === 0 ? (step?.kind === 'cantrip' ? step.dice : null)
      : step?.kind === 'slot' ? step.dice : linked?.projectilesPerSlot || perTarget;
    return !!line && lineCoversHigherLevels(paragraph, line, amount);
  };

  // The roll, the Concentrate chip, the higher levels and a sheet's own text: between a library spell's facts and its description.
  const middle = (
    <>
      <SpellChips upcast={upcast} spell={spell} linked={linked} castLevel={innate?.level} attackBonus={innate && sheet ? innateAttack(sheet, innate) : attackBonus} saveDC={innate && sheet ? innateDC(sheet, innate) : saveDC} characterLevel={characterLevel} sheet={sheet} mods={mods} onRollAttack={onRollAttack} onRollDamage={onRollDamage} />
      {/* By hand, in every rule mode: concentrate on the spell without casting it (a spell cast at another table, or the rule left to the player). */}
      {live && spell.concentration && (
        held?.spell === spell.name
          ? <p className="text-ink-secondary">Concentrating on this spell.</p>
          : <button type="button" className={SHEET_CHIP} aria-label={`Concentrate on ${spell.name}`} onClick={() => live.concentrate({ spell: spell.name, ...(spell.librarySpellId ? { librarySpellId: spell.librarySpellId } : {}), ...(duration ? { duration } : {}) })}><span className={CAP}>Concentrate</span></button>
      )}
      {higher && <p className="text-ink-secondary">{higher}</p>}
      {spell.description && <p className="whitespace-pre-wrap">{spell.description}</p>}
    </>
  );
  return (
    <li className={cn('group/spell', groupEnd && !open && 'pb-1')}>
      <div className={cn('grid items-center gap-x-3 border-t border-ink/8 py-3 [--chev:2.75rem] group-first/spell:border-t-0',
        // The Cast slot: 96 px on a phone, 118 px from 40 rem. Slots are set apart by space only (heal-chip mock: no dividers).
        live ? 'grid-cols-[2.5rem_minmax(0,1fr)_6rem_var(--chev)] pointer-coarse:gap-x-1.5 @min-[40rem]:grid-cols-[2.5rem_minmax(0,1fr)_3.25rem_7.375rem_var(--chev)]'
          : 'grid-cols-[2.5rem_minmax(0,1fr)_var(--chev)] @min-[40rem]:grid-cols-[2.5rem_minmax(0,1fr)_3.25rem_var(--chev)]')}>
        <SymbolDisc {...spellSymbol({ ...spell, ...linked, school: linked?.school ?? spell.school })} className="size-10" />
        {/* On touch the slots close up to 6 px, the ring keeps the rows' 12 (--row-lead-gap, §2): 6 of gap + 6 here (Robin 18.12., 01). */}
        <span className={cn('spell-row-text min-w-0', live && 'pointer-coarse:ml-1.5')}>
          <span className={cn(ROW_NAME, 'block spell-row-name', spell.level > 0 && prepares && !isPrepared(spell) && 'text-ink-secondary')}>{spell.name}</span>
          {(castingTime || rest.length > 0) && (
            <span className={cn(ROW_META, 'library-row-parts')}>
              {castingTime && <span>{spellCost(castingTime)?.label ?? castingTime}</span>}
              {rest.map((part) => <span key={part}>{part}</span>)}
            </span>
          )}
        </span>
        <span className="hidden justify-center gap-1 @min-[40rem]:flex"><Tags spell={spell} /></span>
        {live && preparing && spell.level > 0 && index >= 0 ? (
          <button type="button" aria-pressed={isPrepared(spell)} disabled={spell.alwaysPrepared} aria-label={spell.alwaysPrepared ? `${spell.name}: always prepared` : `Prepare ${spell.name}`}
            className={cn(PREPARE_PILL, isPrepared(spell) ? SHEET_PILL_ON : SHEET_PILL_OFF, spell.alwaysPrepared && 'cursor-not-allowed')}
            onClick={() => live.setPrepared(index, spell.name, !spell.prepared)}>
            <span className={CAP}>{spell.alwaysPrepared ? 'Always' : spell.prepared ? 'Prepared' : 'Prepare'}</span>
          </button>
        ) : button}
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Details of ${spell.name}`}
          onClick={() => setOpen(!open)}
          // Prepare mode (pill under 44 px), ?line=none: the ghost chevron's box overhangs by 2 px, so the 40 px ring sets the row's height and the ring is the first and last ink, as the Cast box (44 px) is when not preparing: 16 under the head, 16 above the hairline.
          className={cn(SPELL_EXPAND, open && 'bg-ink/10', noLine && live && preparing && spell.level > 0 && index >= 0 && '-my-0.5')}
        >
          <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>
      {panel}
      {open && (
        // Under the text column, no frame (ui rules: opened row details start right of the symbol column).
        // groupEnd: 16 from the last line's baseline (text-box trim) to the group hairline; the margin collapses through the row.
        <div className={cn('mt-1', groupEnd ? 'mb-4 [text-box:trim-end_cap_alphabetic]' : 'mb-2.5', 'ml-13 space-y-3 text-sm text-ink empty:hidden')}>
          {kind && <p className="text-ink-secondary">{kind}</p>}
          {hasTags && <div className="flex items-center gap-2 @min-[40rem]:hidden"><Tags spell={spell} /></div>}
          {innate?.uses && (
            <div className="flex flex-wrap items-center gap-x-3">
              <span className={LINE_LABEL}>{innate.source}</span>
              <UsePips name={spell.name} uses={innate.uses} onSet={live?.setInnateUsed ? (used) => live.setInnateUsed!(innate.key, used) : undefined} />
            </div>
          )}
          {linked && !innate && libraryChanged(spell, linked) && <LibraryChangedNotice name={spell.name} />}
          {/* A library spell: its head facts first, then the roll and the higher levels, then its description (Robin 18.12.: the description laid out). */}
          {linked ? <SpellDetails campaignId={campaignId ?? null} spell={linked} withoutHigherLevelText={coversParagraph} bare aside={middle} /> : middle}
          <PlaceSpellArea name={spell.name} spellId={spell.librarySpellId} resolved={linked} />
        </div>
      )}
    </li>
  );
};

/** A slot: the mockup's gem, filled in the accent with its facets while it is left, an outline once used. */
const GEM_PATH = 'M7 1 13 5.5 7 15 1 5.5Z';
const GEM_EDGE = 'stroke-[color-mix(in_srgb,var(--sheet-accent),white_35%)]';
/** `strong` (r14h-2, the close-gems variants, which have no text beside them): the used gem's outline is 3.6:1 on the card surface (65 %, was 2.7:1 at 50 %), the 3:1 a graphic needs. */
export function SlotGem({ left, slotMark = false, strong = false }: { left: boolean; slotMark?: boolean; strong?: boolean }) {
  return (
    <svg viewBox="0 0 14 16" aria-hidden="true" data-slot={slotMark ? (left ? 'left' : 'used') : undefined} className="h-4.5 w-4 shrink-0">
      <path d={GEM_PATH} strokeLinejoin="round"
        className={left ? `fill-(--sheet-accent) ${GEM_EDGE}` : cn('fill-none', strong ? 'stroke-(--sheet-accent)/65' : 'stroke-(--sheet-accent)/50')} strokeWidth={left ? 1 : 1.3} />
      {left && <path d="M1 5.5H13M4.3 5.5 7 1 9.7 5.5 7 15 4.3 5.5Z" className="fill-none stroke-[#1c1c20]/35" strokeWidth="1" />}
    </svg>
  );
}

/** One gem per slot up to the most a sheet saves; a total above that, stored before the limit, as a count alone. */
const gems = (total: number, left: number, slotMark = false, onTap?: (use: boolean) => void, name?: string, tight: false | 'close' | 'wide' = false) =>
  total <= SPELL_SLOTS_MAX ? Array.from({ length: total }, (_, i) => (onTap ? (
    // A gem to tap: a slot left is marked used, a used one is free again. 28 px with a mouse, 44 px on a touch screen.
    <button key={i} type="button" onClick={() => onTap(i < left)} aria-label={`${name} slot ${i + 1} of ${total}, ${i < left ? 'left: mark it used' : 'used: free it'}`}
      className={cn('grid h-7 place-items-center rounded-lg hover:bg-(--sheet-accent-bg) pointer-coarse:h-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)', tight === 'wide' ? 'w-8' : tight ? 'w-5.75' : 'w-7 pointer-coarse:w-11')}>
      <SlotGem left={i < left} slotMark={slotMark} strong={!!tight} />
    </button>
  ) : <SlotGem key={i} left={i < left} slotMark={slotMark} strong={!!tight} />)) : null;

function Slots({ slot, pool, live, look, wide = false }: { slot: SpellSlot; pool: SlotPool; live?: SheetLive; look?: 'group' | 'after'; wide?: boolean }) {
  const { total, left } = slotCount(slot);
  const name = pool === 'pact' ? 'Pact' : `Level ${pool}`;
  if (look && total <= SPELL_SLOTS_MAX) {
    // r14h: the gems close together (their ink 8 px apart), no words; what is left is a styled tooltip on the group.
    const note = `${left} of ${total}${pool === 'pact' ? ' pact' : ''} slots left.`;
    return (
      <Tooltip content={note} side="bottom" tap={!live} flash={1500}>
        <span role={live ? 'group' : 'img'} aria-label={`${name} slots: ${note}`} className={cn('inline-flex items-center', !live && (wide ? 'gap-[17.5px]' : 'gap-1.75'))}>
          {gems(total, left, true, live && ((use) => live.markSlot(pool, use)), name, wide ? 'wide' : 'close')}
        </span>
      </Tooltip>
    );
  }
  return (
    <span className={cn('inline-flex flex-wrap items-center justify-end', live ? 'gap-0' : 'gap-1')}>
      {gems(total, left, true, live && ((use) => live.markSlot(pool, use)), name)}
      {/* The head's quiet count, on its cap band beside the gems (Robin round 7: text beside icons centres its cap band). */}
      <span className={cn(HEAD_NOTE, CAP, 'ml-1.5 tabular-nums')}>{left} of {total}{pool === 'pact' ? ' pact' : ''} left</span>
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
    <span className={cn('grid h-5 shrink-0 place-items-center rounded-md border px-1', left ? 'border-(--sheet-accent) bg-(--sheet-accent) text-(--sheet-on-fill)' : 'border-ink/40 text-ink-secondary')}>
      <span className={cn(CAP, 'text-[11px] font-bold tracking-[.04em] whitespace-nowrap lining-nums tabular-nums')}>{word} {level}</span>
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
    <div data-slot-strip className="@container mb-6 pt-6">
      <div role="group" aria-label="Spell slots" className="flex flex-wrap gap-2">
        {levels.map((slot) => (
          <SlotChip key={slot.pool} level={slot.level} {...(slot.label ? { label: slot.label } : {})} name={slot.label ? `${slot.label} level ${slot.level}` : `Level ${slot.level}`} left={slot.left} total={slot.total}
            onToggle={live && drawsPips(slot.total, slot.label) ? (spend) => live.markSlot(slot.pool, spend) : undefined}
            onOpen={live && !drawsPips(slot.total, slot.label) ? () => setStepping(stepping === slot.pool ? null : slot.pool) : undefined} open={stepping === slot.pool} />
        ))}
      </div>
      {live && open && (
        <div role="group" aria-label={`Change ${open.pool === 'pact' ? `pact level ${open.level}` : `level ${open.level}`} slots`} data-slots-stepper className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3 py-2">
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

/**
 * The tab's section heads (Spellcasting, Cantrips, 1st level): the one block header (BlockHeader, 16/20 semibold ink, sentence case;
 * Robin round 7: no uppercase accent heads), what belongs to it on the same cap line at the right (the ability and the prepared count,
 * at will, the slot gems and what is left), a hairline 12 px under it. 20 px above a head, more than the rows' own air.
 */
const HEAD_ROW = 'flex font-body items-center justify-between gap-x-3 border-b border-(--sheet-accent)/45 pb-3';
/** The right side of a head: BlockHeader's quiet count (16 px regular, muted), its words cap-trimmed, so both share one baseline and cap top. */
const HEAD_NOTE = 'text-base leading-5 font-normal text-ink-muted';
/** A group's head right under a section's line (Spellcasting): no line of its own, 12 px of ink under the section's line, 16 to the first control. */
const HEAD_GROUP = 'mt-3! mb-4! border-b-0! pb-0!';
/** r14h `line: 'none'`: HEAD_ROW without its accent line and the margin above, 4 px under it for the group break (the first row brings 12). Overrides, so the head stays `cn(HEAD_ROW, ...)` for the rowPrimitive guard. */
const HEAD_NO_LINE = 'mt-0! mb-1 border-b-0! pb-0!';

/** Arcane Recovery's (or Natural Recovery's) picker: slots chosen one tap at a time from the spent ones of 5th level and below, within half the class level; Recover gives them back. */
function RecoverPanel({ recovery, live, onClose }: { recovery: NonNullable<ReturnType<typeof arcaneRecovery>>; live: SheetLive; onClose: () => void }) {
  const [chosen, setChosen] = useState<SlotPool[]>([]);
  const levelOf = (pool: SlotPool) => recovery.spent.find((s) => s.pool === pool)?.level ?? 0;
  const total = chosen.reduce<number>((sum, pool) => sum + levelOf(pool), 0);
  return (
    <div data-recover-picker className="@container mb-3 grid gap-2 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3 py-3 text-sm text-ink">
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

interface TileProps { label: string; value: React.ReactNode; note: React.ReactNode }

const TileWords: React.FC<TileProps> = ({ label, value, note }) => (
  <>
    <div data-tile-label className={TILE_LABEL}>{label}</div>
    <div data-tile-value className={cn(TILE_VALUE.replace('leading-[1.38]', 'leading-[31px]'), !!note && 'mt-0.5')}>{value}</div>
    {note ? <div className={cn(TILE_NOTE, 'mt-1')}>{note}</div> : null}
  </>
);

/** A tile that acts takes a whole row: its words pinned to the top, its button in a fixed slot centred on them. */
const ActionTile: React.FC<TileProps & { name: string; action: React.ReactNode }> = ({ name, action, ...words }) => (
  <div data-spell-tile={name} className="col-span-2 min-w-0 rounded-xl bg-ink/5 p-4 text-left">
    <div className="flex w-full min-w-0 items-center gap-3">
      <div data-tile-text className="flex min-w-0 flex-1 flex-col items-start gap-0.5"><TileWords {...words} /></div>
      {action ? <div data-tile-slot className="w-24 shrink-0">{action}</div> : null}
    </div>
  </div>
);

/** The spell held, with End: among the Spells tab's tiles, and on the page of a form, which has no such tab. */
export const ConcentrationTile: React.FC<{ held: FifthEditionConcentration; live?: SheetLive }> = ({ held, live }) => (
  <ActionTile name="concentrating" label="Concentrating" value={<span className="wrap-break-word">{held.spell}</span>}
    note={(held.duration?.replace(/^concentration,?\s*/i, '') || 'until ended').toLowerCase()}
    action={live && <button type="button" className={cn(TILE_PILL, 'w-full')} aria-label={`End concentration on ${held.spell}`} onClick={live.endConcentration}><span className={CAP}>End</span></button>} />
);

const SpellsBody: React.FC<SpellcastingBlockProps & { linked: (SpellSummary | null)[] }> = ({ spellcasting, character, campaignId, linked, live, edition, onRollAttack, onRollDamage, levelHead, outOfUse }) => {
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
  const tiles: Array<{ key: string; label: string; value: React.ReactNode; note: React.ReactNode }> = [
    ...(casts ? [
      { key: 'dc', label: 'Spell Save DC', value: saveDC, note: character ? <TermParts terms={fifthEditionSpellSaveDCBreakdown(character).terms} className="text-xs" center /> : null },
      { key: 'attack', label: 'Spell Attack', value: attackBonus >= 0 ? `+${attackBonus}` : attackBonus, note: character ? <TermParts terms={fifthEditionSpellAttackBreakdown(character).terms} className="text-xs" center /> : null },
    ] : []),
  ];
  const castBlockId = useId();
  const formNoteId = useId();
  const noLine = levelHead?.line !== 'accent';
  let drawn = 0;
  const castBlock = castBlockOf(sheet, live, castBlockId, outOfUse?.off ? { id: formNoteId } : undefined);
  const ctx = { castBlock, prepares: limit.prepares, preparing: preparingNow, campaignId, live, spellcasting, held, attackBonus, saveDC, characterLevel: sheet?.level ?? 1, sheet, mods: sheet ? sheetModifiers(sheet) : [], onRollAttack, onRollDamage };

  return (
    <section>
      <SheetHead icon={Sparkles}>Spells</SheetHead>
      {outOfUse && <div id={formNoteId} className="mb-6">{outOfUse.note}</div>}
      {/* A container of its own: under 22 rem (a 360 px phone) the ability word drops out, so "Intelligence" and the count never wrap;
          the tiles below still say it (Wis 3). Between word and count a short hairline, never a middle dot (ui rules). */}
      <h3 className={cn(HEAD_ROW, HEAD_GROUP, '@container')}>
        <BlockHeader tone="sub" as="div">Spellcasting</BlockHeader>
        <span className={cn(HEAD_NOTE, 'flex items-center gap-2')}>
          {spellcasting.ability && <span className={cn(CAP, '@max-[16rem]:hidden')}>{ABILITY_NAMES.includes(spellcasting.ability.toLowerCase()) ? <AbilityWord ability={spellcasting.ability.toLowerCase() as Ability} inherit /> : spellcasting.ability}{limit.prepares ? ' ' : ''}</span>}
          {spellcasting.ability && limit.prepares && <span aria-hidden="true" className="h-3.5 w-px bg-ink/18 @max-[16rem]:hidden" />}
          {limit.prepares && (live
            ? (
              <button type="button" aria-expanded={preparingNow} aria-label={`${countText}. ${preparingNow ? 'Close prepare mode' : 'Prepare spells'}`}
                className={cn(HEAD_GHOST, 'tabular-nums', over ? 'font-semibold text-warning-ink' : preparingNow && 'font-semibold text-ink')}
                onClick={() => setPreparing(!preparingNow)}>
                <span className={CAP}>{countText}</span>
                {preparingNow ? <Check className="-my-1 size-4" aria-hidden="true" /> : <Pencil className="-my-1 size-4" aria-hidden="true" />}
              </button>
            )
            : <span data-prepared-count className={cn('tabular-nums', over && 'font-semibold text-warning-ink')}>{countText}</span>)}
        </span>
      </h3>
      {castBlock && castBlock.id !== formNoteId && <ArmorNoCasting block={castBlock} />}
      {over && <p data-over-max role="status" className="mb-2 text-[13px] text-warning-ink">Over your maximum. Fine if your DM allows it.</p>}
      {preparingNow && (
        <div data-prepare-bar className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3 py-2 text-sm text-ink">
          <span className="min-w-0">Tap a spell to prepare it or not.{limit.max !== undefined && maxWhy && <span className="block text-[13px] text-ink-secondary">Maximum {limit.max}: {maxWhy}</span>}</span>
          <button type="button" className={cn(SHEET_PILL, SHEET_PILL_ON, 'shrink-0')} onClick={() => setPreparing(false)}><span className={CAP}>Done</span></button>
        </div>
      )}
      {(tiles.length > 0 || held || recovery) && <div className={cn('mt-2 grid grid-cols-2 gap-2', recovering && recovery && live ? 'mb-2' : 'mb-3')}>
        {tiles.map(({ key, ...words }) => <div key={key} data-spell-tile={key} className={SHEET_TILE.replace('pb-2.5', words.note ? 'pb-4' : 'pb-2')}><TileWords {...words} /></div>)}
        {held && <ConcentrationTile held={held} live={live} />}
        {recovery && (
          <ActionTile name="recovery" label={recovery.name} value={recovery.budget} note={recovery.used ? 'used until long rest' : 'slot levels'}
            action={live && !recovery.used && <button type="button" className={cn(TILE_PILL, 'w-full')} aria-expanded={recovering} disabled={recovery.spent.length === 0} onClick={() => setRecovering(!recovering)}><span className={CAP}>Recover</span></button>} />
        )}
      </div>}
      {recovering && recovery && live && <RecoverPanel recovery={recovery} live={live} onClose={() => setRecovering(false)} />}
      <div role="group" aria-label="Filter spells" className={cn('grid grid-cols-[repeat(3,auto)] gap-y-2 rounded-[10px] border border-ink/8 bg-ink/5 p-[3px] @min-[26rem]:grid-cols-3', filters.length > 3 && '@min-[50rem]:grid-cols-6')}>
        {/* Under 26 rem of the sheet body (a phone) the columns are as wide as their longest word and the rest is shared equally: every word has the same air, "Concentration" at least 8 px at 360 (equal thirds left it 4 px from the edge). From 26 rem equal thirds (a third still leaves "Concentration" 8 px at the 16 px touch size), six filters from 50 rem. Needs the body's `@container` above it. */}
        {filters.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn('inline-flex min-h-8.5 items-center justify-center rounded-md px-2 text-[13px] pointer-coarse:text-base pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)',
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
        const first = drawn++ === 0;
        const slotsLook = levelHead?.slots;
        const wideGems = !!slotsLook && levelHead?.gems === 'wide';
        return (
          // line 'none' (r14h): the group break of ROWS instead of the accent line: 16 of ink above the hairline (under the filter, or the last row's own 16: groupEnd), 16 under it to the head's caps.
          <div key={level} className={noLine ? cn('border-t border-ink/12 pt-4', first && 'mt-4') : undefined}>
            {/* The overrides (!) keep HEAD_ROW's own classes literal here: no line and 4 px under it for the group break; the gems right behind the words. */}
            <h4 className={cn(HEAD_ROW, 'mt-5', noLine && HEAD_NO_LINE, slotsLook === 'after' && 'justify-start!')}>
              <BlockHeader tone="sub" as="div">{level === 0 ? 'Cantrips' : ordinal(level)}</BlockHeader>
              {level === 0 ? <span className={cn(HEAD_NOTE, CAP, 'ml-auto')}>at will</span> : pools && (
                // The gems' buttons (28 px, 44 on a touch screen) overhang the head, as any head button.
                <span className={cn('-my-2 inline-flex flex-wrap items-center justify-end gap-x-3 pointer-coarse:-my-4', slotsLook === 'after' ? (wideGems ? '-ml-[9.5px]' : '-ml-1.25') : slotsLook && (wideGems ? '-mr-[8.5px]' : '-mr-1'))}>{pools.map(({ pool, slot }) => <Slots key={pool} slot={slot} pool={pool} live={live} look={slotsLook} wide={wideGems} />)}</span>
              )}
            </h4>
            <ul>
              {shown.map((entry, index) => <SpellRow key={index} {...entry} {...ctx} noLine={noLine} groupEnd={noLine && index === shown.length - 1} />)}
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
