/**
 * SpellcastingBlock Component
 *
 * The sheet's Spells tab: the save DC and attack bonus as tiles, a filter,
 * then the cantrips and each spell level with its slots, the spells as the
 * app's rows (ui/Row) in two columns where the tab is wide, read down the left
 * one first. A spell linked to the Spell Library takes its school's symbol and
 * its facts (time, range, save or attack, damage or healing) from there; one
 * typed by hand shows what was typed. Each row opens below its pair: the cast,
 * the text, the library's details, Place area.
 */

import React, { useId, useState } from 'react';
import { Check, ChevronDown, Heart, Minus, Pencil, Plus, ShieldCheck, Sparkles } from 'lucide-react';
import AbilityWord, { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import AbilityIcon from '@/components/ui/AbilityIcon';
import type { Ability } from '@/utils/levelUp';

const ABILITY_NAMES: readonly string[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
import { KIND_INK } from '@/components/campaign/DiceResult';
import {
  ArmorNoCasting, DamageTypeName, UpcastLine, castBlockOf, castingTimeOf, modifiedDamage, rollHeadline, spellCost, typedPart, upcastParsed, upcastWords, useSpellCast, type CastBlock, type Cost,
} from './useSpellCast';
import { countsAsPrepared, hasSpellcasting, fifthEditionPreparedMax, slotChips, spellcastingAbilityModifier, fifthEditionSpellSaveDCBreakdown, fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDC, fifthEditionSpellAttackBonus, isPrepared, spellIsToPrepare, formatModifier, type BreakdownTerm } from '@/utils/rules/fifthEdition';
import { TermAmount, symbolOf } from '@/components/ui/TermParts';
import { SPELL_SLOTS_MAX } from '@/constants/sheetLimits';
import { libraryChanged } from '@/utils/libraryRows';
import { rangeInBrief, spellSymbol } from '@/utils/libraryRowContent';
import { durationInBrief, lineCoversHigherLevels, readTargetScaling } from '@/utils/spells';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { SheetHead } from './SheetHead';
import { arcaneRecovery, type SlotPool, levelName } from '@/utils/sheetMechanics';
import { attackPurpose, damagePurpose } from '@/utils/rollPurposes';
import { damageAddsUp, readHigherLevel, spellDamage } from '@/utils/spellDice';
import {
  innateSpells, readDamageType, sheetModifiers,
  spellTermText, type InnateSpell, type SourcedModifier,
} from '@/utils/rules/effects';
import Tooltip from '@/components/ui/Tooltip';
import DiceTerm from '@/components/ui/DiceTerm';
import { formatFormula } from '@/utils/rollFormula';
import { BlockHeader, DieIcon, Hint, RollEntry } from '@/components/ui';
import { Row, RowGroup } from '@/components/ui/Row';
import type { SheetRollHandler } from '../../useSheetRolls';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { cn } from '@/utils/cn';
import { ORDINAL } from '@/utils/featureUses';
import { PlaceSpellArea } from './PlaceSpellArea';
import { LibraryChangedNotice, useLibraryReadable, useLinkedSpells } from './LibraryLink';
import { UsePips } from './FeatureUses';
import { CAP, EX, LINE_LABEL, SHEET_CHIP, SHEET_LABEL, SHEET_PILL, SHEET_PILL_OFF, SHEET_PILL_ON, TILE_LABEL, TILE_NOTE, TILE_PILL, TILE_VALUE } from '../sheetStyle';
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
  /** The sheet's modifiers with the table's effects as its rolls count them; the sheet's alone where absent. */
  mods?: readonly SourcedModifier[];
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

/** A box as tall as the line's capitals, on its baseline: what it holds is centred on them and never makes the line taller. */
const OnCaps = ({ width, className, children }: { width: number; className?: string; children: React.ReactNode }) => (
  <span className={cn('relative inline-block h-[.72em] supports-[height:1cap]:h-[1cap]', className)} style={{ width }}>
    <span className="absolute inset-y-0 left-0 flex items-center">{children}</span>
  </span>
);

const TAG = 'grid size-5 place-items-center rounded-full border border-ink/25 text-[11px] font-bold text-ink-secondary';

/** The C and R marks, centred on the name's capitals. */
function Tags({ spell }: { spell: Spell }) {
  const tags = [...(spell.concentration ? ['Concentration'] : []), ...(spell.ritual ? ['Ritual'] : [])];
  return (
    <OnCaps width={tags.length * 24 - 4} className="ml-1.5">
      <span className="flex gap-1">
        {tags.map((tag) => <span key={tag} className={TAG} title={tag}><span aria-hidden="true" className={CAP}>{tag[0]}</span><span className="sr-only">{tag}</span></span>)}
      </span>
    </OnCaps>
  );
}

/** The name, its marks after the last word (never alone on a line). */
function SpellName({ spell }: { spell: Spell }) {
  if (!spell.concentration && !spell.ritual) return <>{spell.name}</>;
  const cut = spell.name.trimEnd().lastIndexOf(' ') + 1;
  return <>{spell.name.slice(0, cut)}<span className="inline-block max-w-full">{spell.name.slice(cut)}<Tags spell={spell} /></span></>;
}

/** An ability in a line of 14 px: 12/16 bold (rules §5), raised by half the difference so both share the middle of their capitals. */
const FACT_ABILITY = 'text-xs leading-none [vertical-align:.06em] supports-[vertical-align:1cap]:[vertical-align:calc(1cap/12)]';

/** A fact's symbol before its figure: 18 px, centred on the capitals. */
const FactSymbol = ({ children }: { children: React.ReactNode }) => <OnCaps width={18} className="mr-1">{children}</OnCaps>;

/** A cast's effect as a row says it: the healing, or each damage with its type's symbol behind it, a fixed one ("20 radiant") too. */
function EffectFact({ heal, damage, fixed }: { heal: string | null; damage: ReadonlyArray<{ expression: string; type: string }>; fixed: string | null | undefined }) {
  if (heal) {
    return <><DiceTerm groups={[{ expression: heal }]} /><OnCaps width={18} className="ml-1"><Tooltip content="Healing." tap><Heart role="img" aria-label="Healing" className="size-4.5 text-success-ink" strokeWidth={1.8} /></Tooltip></OnCaps></>;
  }
  const flat = /^(\d+) ([a-z]+)$/i.exec(fixed ?? '');
  const parts = damage.length || !flat ? damage : [{ expression: flat[1]!, type: flat[2]! }];
  return <DiceTerm groups={parts} size={18} tap={false} />;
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
  const damage = modifiedDamage(spellDamage({ damage: linked?.damage, higherLevel: linked?.higherLevel, scaledDamage: linked?.scaledDamage, spellLevel: spell.level, slotLevel: castLevel, characterLevel }), spell, linked, castLevel ?? spell.level, sheet, mods);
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
        // A known type stands behind the dice above: the line keeps only what that does not say.
        const word = !readDamageType(part.type) && <DamageTypeName type={part.type} />;
        return (
          <RollEntry key={part.expression + part.type} expression={part.expression} headline={rollHeadline(part.expression)} damageType={readDamageType(part.type)}
            label={`Roll Damage ${part.expression}${part.type ? ` ${part.type}` : ''} for ${spell.name}`}
            onRoll={onRollDamage && (() => void onRollDamage(part.expression, damagePurpose(spell.name, added || undefined), typedPart(part)))} dieAttrs={sheetRoll}>
            {word || added ? <>{word}{added && <span className="text-ink-muted">{word ? ` (${added})` : added}</span>}</> : null}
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
        <span className="flex items-center justify-end gap-1.5 text-xs whitespace-nowrap">
          <span className={cn('font-bold uppercase tracking-[.05em]', CAP, KIND_INK.save?.text)}>Save</span><AbilityWord ability={save.ability} className={cn('text-xs', CAP)} />
        </span>
      </span>
      {/* Without a DC the second line stays as an empty box, so the first one keeps the formula's place. */}
      <span aria-hidden={save.dc === undefined || undefined} className="mt-3 flex h-[.72em] items-center justify-end whitespace-nowrap text-ink-secondary supports-[height:1cap]:h-[1cap]">
        {save.dc !== undefined && <><ShieldCheck size={14} aria-hidden="true" className="mr-1" /><span className={CAP}>DC {save.dc}</span></>}
      </span>
    </div>
  );
  const top = (rolls || save) && <div className="flex items-start justify-between gap-4">{rolls ? entries : <span />}{saveFacts}</div>;
  return (
    // The hint and its box are a group of their own: 24 px of ink over the hint (pt-2 on the facts' own 12 px gap).
    // 20 px of ink from the hint to the box and from the box to the description below (Robin 18.12., 01c): the hint's capitals end on
    // its baseline, so the gap is the ink; the description's first line stands 6 px inside its box, so its 12 px gap gets 2 px of padding here.
    <div data-spell-chips className="flex flex-col gap-5 pt-2 pb-0.5">
      {note && <Hint>{note}</Hint>}
      {/* The box of what the spell does (Robin 18.12., 01c): the roll, its save, and under a hairline what a higher slot adds. */}
      <div data-spell-box className="flex flex-col gap-4 rounded-xl border border-hairline p-4">
        {top}
        {top && upcast && <hr className="m-0 border-0 border-t border-hairline" />}
        {upcast && <UpcastLine words={upcast} trim />}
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
  if (step.kind === 'cantrip') return spell.level === 0 ? `Damage grows by ${step.dice === 'die' ? 'one die' : step.dice} at levels 5, 11 and 17` : null;
  // Uneven steps: the spell's own paragraph says them.
  if (step.kind === 'steps') return null;
  return spell.level > 0 ? `At higher levels: +${step.dice} per ${step.every === 2 ? 'two slot levels' : 'slot level'} above ${levelName(spell.level).replace(' level', '')}` : null;
}

/** The prepare pill in the Cast slot: as wide as the slot, 32 px high (44 on a touch screen). */
const PREPARE_PILL = cn(SHEET_PILL, 'w-24 shrink-0 min-h-8 px-1 whitespace-nowrap');
/**
 * The row's last slot: its 44 px overhang a row without a Cast box, so it never sets the row's height. 32 px wide, so the chevron's ink ends on the rows' right line while the box overhangs it by the 12 px the
 * sheet has at its narrowest (never the page); the 44 px target reaches 12 px into the gap before it. In two columns every px of the
 * facts counts: the box stands 8 px closer to Cast and the target reaches past it, into the gutter or the sheet's 24 px.
 */
const SPELL_EXPAND = 'relative -my-1.5 -mr-3 max-sm:-mr-2 grid h-11 w-8 max-sm:w-7 max-sm:after:-right-1 place-items-center rounded-[10px] text-ink-secondary after:absolute after:inset-y-0 after:right-0 after:-left-3 hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-(--sheet-accent) @min-[64.5rem]:-ml-2 @min-[64.5rem]:after:-left-1 @min-[64.5rem]:after:-right-2';

/**
 * Two columns from 64.5 rem of sheet (the full 1100 px sheet, a scrollbar taken off): below it a row with all its facts
 * ("Action | 30 ft | DEX save | 20 radiant | always prepared") would not stay on one line.
 */
/**
 * A level's rows in two columns, read down the left one first (it takes the odd one). The list keeps this order in the document,
 * so one column reads the same; a row's opened part takes the grid row under it, over both columns.
 */
export function columnPlaces(count: number): Array<{ col: 1 | 2; row: number }> {
  const left = Math.ceil(count / 2);
  return Array.from({ length: count }, (_, i) => (i < left ? { col: 1, row: 2 * i + 1 } : { col: 2, row: 2 * (i - left) + 1 }));
}

interface RowContext { castBlock: CastBlock | null; /** The character prepares spells (a caster who knows its spells has none to prepare). */ prepares: boolean; edition?: string; /** Prepare mode: each levelled spell's cast slot is its prepare pill. */ preparing: boolean; campaignId?: string | null; live?: SheetLive; spellcasting: Spellcasting; held: FifthEditionConcentration | null; attackBonus: number; saveDC: number | undefined; characterLevel: number; sheet?: FifthEditionCharacterData; mods: readonly SourcedModifier[]; onRollAttack?: SheetRollHandler; onRollDamage?: SheetRollHandler }

const SpellRow: React.FC<Row & RowContext & { place: { col: 1 | 2; row: number }; first: boolean }> = ({ place, first, spell, linked, index, innate, prepares, edition, preparing, campaignId, live, spellcasting, held, attackBonus, saveDC, characterLevel, sheet, mods, onRollAttack, onRollDamage, castBlock }) => {
  const [open, setOpen] = useState(false);
  const castingTime = castingTimeOf({ spell, linked });
  const cost = castingTime ? spellCost(castingTime)?.label ?? castingTime : null;
  const range = linked?.range ?? spell.range;
  const duration = linked?.duration ?? spell.duration;
  const innateLeft = innate?.uses ? innate.uses.max - innate.uses.used : null;
  const school = linked?.school ?? spell.school;
  const kind = school ? (spell.level === 0 ? `${school} cantrip` : `${levelName(spell.level)} ${school.toLowerCase()}`) : null;
  // A cantrip's growth keeps its own line; a levelled spell says what a higher slot adds in its Upcast line (box and Cast at).
  const higher = spell.level === 0 ? higherLevelLine(spell, linked?.higherLevel) : null;
  const parsedUpcast = upcastParsed(linked);
  const unprepared = spell.level > 0 && prepares && !isPrepared(spell) && spellIsToPrepare(sheet, spell.class, linked?.classes, edition);
  const { button, panel, preview, upcast, offReason, castSheet } = useSpellCast({ spell, linked, innate, spellcasting, sheet, live, held, mods, castBlock, characterLevel, campaignId, open, onRollDamage, unprepared });
  // The row's facts, whole parts with short hairlines between them: time, range, save or attack, damage or healing, then the
  // spell's state. The dice are what a cast at the spell's own level rolls (an innate spell's level where it has one).
  const cast = preview(innate?.level ?? null);
  const effect = cast.heal || cast.damage.length > 0 || /^\d+ [a-z]+$/i.test(linked?.damage ?? '');
  // Entries that are no sum stand as parts of their own, a hairline between two.
  const apart = !cast.heal && cast.damage.length > 1 && !damageAddsUp(spell.name, linked?.damageAddsUp);
  const facts: Array<{ key: string; node: React.ReactNode; whole?: boolean }> = [
    { key: 'time', node: cost && (durationInBrief(cost) ?? cost) },
    { key: 'range', node: range ? rangeInBrief(range) : null },
    { key: 'check', whole: true, node: linked?.saveAbility ? <><AbilityWord ability={linked.saveAbility} className={FACT_ABILITY} /> save</> : linked?.attackType ? <><FactSymbol><DieIcon face={20} size={18} /></FactSymbol>Attack</> : null },
    ...(apart ? cast.damage.map((part) => [part]) : [cast.damage]).map((damage, i) => ({ key: i ? `effect-${i}` : 'effect', whole: true, node: effect ? <EffectFact heal={cast.heal?.expression ?? null} damage={damage} fixed={linked?.damage} /> : null })),
    { key: 'duration', node: !linked && duration ? duration.toLowerCase() : null },
    { key: 'source', node: innate?.source ?? null },
    { key: 'uses', node: innate ? (innateLeft === null ? 'at will' : `${innateLeft} of ${innate.uses!.max} left`) : null },
    { key: 'unprepared', node: unprepared ? 'not prepared' : null },
    // In prepare mode the pill already says it.
    { key: 'always', node: spell.level > 0 && spell.alwaysPrepared && !preparing ? 'always prepared' : null },
  ].filter((fact) => !!fact.node);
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
      <SpellChips upcast={upcast} spell={spell} linked={linked} castLevel={innate?.level} attackBonus={castSheet ? fifthEditionSpellAttackBonus(castSheet) : attackBonus} saveDC={castSheet ? fifthEditionSpellSaveDC(castSheet) : saveDC} characterLevel={characterLevel} sheet={sheet} mods={mods} onRollAttack={onRollAttack} onRollDamage={onRollDamage} />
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
  const prepareSlot = !!live && preparing && spell.level > 0 && index >= 0;
  const cell = { '--col': place.col, '--row': place.row, '--below': place.row + 1 } as React.CSSProperties;
  // Two columns: what a right-column spell opens spans both and starts under the left one, so it names its spell.
  const names = place.col === 2;
  return (
    <>
      <Row
        as="li"
        data-spell-row={spell.name}
        style={cell}
        // A hairline over every row but the first of its column (rules §2); the second column's first row is the list's middle.
        className={cn('border-t border-(--row-rule) @min-[64.5rem]:col-start-(--col) @min-[64.5rem]:row-start-(--row)', first && 'border-t-0!', place.row === 1 && '@min-[64.5rem]:border-t-0!')}
        lead={<SymbolDisc {...spellSymbol({ ...spell, ...linked, school: linked?.school ?? spell.school })} className="size-10" />}
        title={<span className={cn(unprepared && 'text-ink-secondary')}><SpellName spell={spell} /></span>}
        line={facts.length > 0 ? <span className="library-row-parts">{facts.map(({ key, node, whole }) => <span key={key} data-fact={key} className={cn(whole && 'whitespace-nowrap')}>{node}</span>)}</span> : undefined}
        trailing={
          <>
            {/* The buttons are the slot's own children, no wrapper round them: a filled box sets the row's height and keeps 12 px to its hairlines (rules §2). */}
            {prepareSlot ? (
              <button type="button" aria-pressed={isPrepared(spell)} disabled={spell.alwaysPrepared} aria-label={spell.alwaysPrepared ? `${spell.name}: always prepared` : `Prepare ${spell.name}`}
                className={cn(PREPARE_PILL, isPrepared(spell) ? SHEET_PILL_ON : SHEET_PILL_OFF, spell.alwaysPrepared && 'cursor-not-allowed')}
                onClick={() => live?.setPrepared(index, spell.name, !spell.prepared)}>
                <span className={CAP}>{spell.alwaysPrepared ? 'Always' : spell.prepared ? 'Prepared' : 'Prepare'}</span>
              </button>
            ) : button}
            <button type="button" aria-expanded={open} aria-label={`Details of ${spell.name}`} onClick={() => setOpen(!open)} className={cn(SPELL_EXPAND, open && 'bg-ink/10')}>
              <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
            </button>
          </>
        }
      />
      {panel}
      {open && (
        <li data-row-item style={cell} className="@min-[64.5rem]:col-span-2 @min-[64.5rem]:col-start-1 @min-[64.5rem]:row-start-(--below)">
          {/* Under the text column, no frame (ui rules: opened row details start right of the symbol column). */}
          {/* Under a right-column name the first line trims itself: WebKit drops the next gap when a block and its first child both trim the start. */}
          <div className={cn('mb-3 ml-13 space-y-3 pt-1 text-sm text-ink empty:hidden [text-box:trim-both_cap_alphabetic]', names && '@min-[64.5rem]:[text-box:trim-end_cap_alphabetic]')}>
            {names && <p data-opened-name className="hidden text-base font-semibold [text-box:trim-both_cap_alphabetic] @min-[64.5rem]:block">{spell.name}</p>}
            {kind && <p className={cn('text-ink-secondary', names && '@min-[64.5rem]:text-ink-muted @min-[64.5rem]:[text-box:trim-start_cap_alphabetic]')}>{kind}</p>}
            {offReason && <p data-cast-off="" className="text-ink-muted">{offReason}</p>}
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
        </li>
      )}
    </>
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
const gems = (total: number, left: number, onTap?: (use: boolean) => void, name?: string) =>
  Array.from({ length: total }, (_, i) => (onTap ? (
    // A gem to tap: a slot left is marked used, a used one is free again. 22 px wide, so the gems' ink stands 8 px apart; 44 high on touch.
    // The margins leave 1cap of layout, as the words beside it have: the box overhangs the line and never raises it.
    <button key={i} type="button" onClick={() => onTap(i < left)} aria-label={`${name} slot ${i + 1} of ${total}, ${i < left ? 'left: mark it used' : 'used: free it'}`}
      className="my-[calc(.5cap-.875rem)] grid h-7 w-5.5 place-items-center rounded-lg hover:bg-(--sheet-accent-bg) pointer-coarse:my-[calc(.5cap-1.375rem)] pointer-coarse:h-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)">
      <SlotGem left={i < left} slotMark strong />
    </button>
  ) : <SlotGem key={i} left={i < left} slotMark strong />));

/** A level's slots at its head: the gems and "3 of 4", one group, 8 px apart. */
function Slots({ slot, pool, live }: { slot: SpellSlot; pool: SlotPool; live?: SheetLive }) {
  const { total, left } = slotCount(slot);
  const name = pool === 'pact' ? 'Pact' : `Level ${pool}`;
  const words = `${left} of ${total}${pool === 'pact' ? ' pact' : ''}`;
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-5">
      {total <= SPELL_SLOTS_MAX && (
        // A tappable gem's box reaches 4 px past its ink on each side, given back at the group's ends.
        <span role={live ? 'group' : 'img'} aria-label={`${name} slots: ${words} left`} className={cn('inline-flex min-w-0 flex-wrap items-center gap-y-5', live ? '-mx-1' : 'gap-x-1.5 [&>svg]:my-[calc(.5cap-.5625rem)]')}>
          {gems(total, left, live && ((use) => live.markSlot(pool, use)), name)}
        </span>
      )}
      <span data-slots-left className={cn(HEAD_NOTE, CAP, 'whitespace-nowrap tabular-nums')}>{words}</span>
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
export function SlotChip({ level, label, name, left, total, onToggle, onOpen, open = false, plain }: { plain?: boolean; level: number; label?: string; name: string; left: number; total: number; onToggle?: (spend: boolean) => void; onOpen?: () => void; open?: boolean }) {
  const pips = drawsPips(total, label);
  return (
    <div data-slot-chip={label ?? level} {...(onToggle || onOpen ? {} : { role: 'img', 'aria-label': `${name} slots: ${left} of ${total} left` })}
      className={plain ? 'flex shrink-0 items-center gap-1.5' : 'flex h-11 shrink-0 items-center justify-start gap-1.5 rounded-full border border-ink/15 bg-ink/5 px-2.5'}>
      {plain ? (
        <span className="text-sm text-ink"><span className={CAP}>{label ? `${label} ` : ''}{ORDINAL[level - 1]}</span></span>
      ) : label ? (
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
export function SpellSlotStrip({ spellcasting, live, plain }: { spellcasting: Spellcasting; live?: SheetLive; /** One centred line of "1st" and dots, no chips. */ plain?: boolean }) {
  const levels = slotLevels(spellcasting);
  const [stepping, setStepping] = useState<SlotPool | null>(null);
  if (levels.length === 0) return null;
  const open = live ? levels.find((slot) => slot.pool === stepping && !drawsPips(slot.total, slot.label)) : undefined;
  return (
    <div data-slot-strip className={plain ? '@container' : '@container mb-6 pt-6'}>
      <div role="group" aria-label="Spell slots" className={plain ? 'flex flex-wrap justify-center gap-x-4 gap-y-3' : 'flex flex-wrap gap-2'}>
        {levels.map((slot) => (
          <SlotChip key={slot.pool} plain={plain} level={slot.level} {...(slot.label ? { label: slot.label } : {})} name={slot.label ? `${slot.label} level ${slot.level}` : `Level ${slot.level}`} left={slot.left} total={slot.total}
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

/** What stands beside a level's name: BlockHeader's quiet count (16 px regular, muted), cap-trimmed, so both share one baseline. */
const HEAD_NOTE = 'text-base leading-5 font-normal text-ink-muted';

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

interface TileProps { label: React.ReactNode; value: React.ReactNode; note: React.ReactNode }

const TileWords: React.FC<TileProps> = ({ label, value, note }) => (
  <>
    <div data-tile-label className={TILE_LABEL}>{label}</div>
    <div data-tile-value className={cn(TILE_VALUE.replace('leading-[1.38]', 'leading-[31px]'), !!note && 'mt-0.5')}>{value}</div>
    {note ? <div className={cn(TILE_NOTE, 'mt-1')}>{note}</div> : null}
  </>
);

/** A tile that acts takes a whole row: its words pinned to the top, its button in a fixed slot centred on them. */
const ActionTile: React.FC<TileProps & { name: string; action: React.ReactNode }> = ({ name, action, ...words }) => (
  <div data-spell-tile={name} className="col-span-full min-w-0 rounded-xl bg-ink/5 p-4 text-left">
    <div className="flex w-full min-w-0 items-center gap-3">
      <div data-tile-text className="flex min-w-0 flex-1 flex-col items-start gap-0.5"><TileWords {...words} /></div>
      {action ? <div data-tile-slot className="w-24 shrink-0">{action}</div> : null}
    </div>
  </div>
);

/** A number tile of the Spells tab: label, figure and subline, 12 px of ink apart, the same three lines in every tile. */
const SPELL_TILE = 'flex min-w-0 flex-col items-center gap-3 rounded-xl px-1.5 py-4 text-center';
const SpellTileWords: React.FC<TileProps> = ({ label, value, note }) => (
  <>
    <span data-tile-label className={cn(TILE_LABEL, CAP)}>{label}</span>
    <span data-tile-value className={cn(TILE_VALUE, CAP)}>{value}</span>
    {/* A box as tall as the capitals even without a subline, so the tiles stay one height. */}
    <span data-tile-note className={cn(TILE_NOTE, 'flex h-[.72em] w-full items-center justify-center supports-[height:1cap]:h-[1cap]')}>{note}</span>
  </>
);

/** A worked-out figure's terms as symbols and numbers on one line, each term's name in its tooltip and for screen readers. */
function SymbolTerms({ terms }: { terms: readonly BreakdownTerm[] }) {
  return (
    <span className="parts-line parts-center block w-full">
      <span className="library-row-parts flex-nowrap!">
        {terms.map((term, i) => (
          <span key={term.label} data-line-start={i === 0 ? '' : undefined}>
            <Tooltip content={term.label} tap>
              <span data-term={term.kind ?? 'plain'} role="img" aria-label={`${term.label} ${term.base ? term.amount : formatModifier(term.amount)}`} className="whitespace-nowrap">
                {term.kind === 'ability' && term.key ? <AbilityIcon ability={term.key as Ability} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} /> : symbolOf(term)}
                <TermAmount term={term} />
              </span>
            </Tooltip>
          </span>
        ))}
      </span>
    </span>
  );
}

/** The spell held, with End: among the Spells tab's tiles, and on the page of a form, which has no such tab. */
export const ConcentrationTile: React.FC<{ held: FifthEditionConcentration; live?: SheetLive }> = ({ held, live }) => (
  <ActionTile name="concentrating" label="Concentrating" value={<span className="wrap-break-word">{held.spell}</span>}
    note={(held.duration?.replace(/^concentration,?\s*/i, '') || 'until ended').toLowerCase()}
    action={live && <button type="button" className={cn(TILE_PILL, 'w-full')} aria-label={`End concentration on ${held.spell}`} onClick={live.endConcentration}><span className={CAP}>End</span></button>} />
);

const SpellsBody: React.FC<SpellcastingBlockProps & { linked: (SpellSummary | null)[] }> = ({ spellcasting, character, campaignId, linked, live, edition, onRollAttack, onRollDamage, outOfUse, mods }) => {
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
      spell: { ...own, name: own?.name ?? innate.spell!, level: lib?.level ?? own?.level ?? innate.level, prepared: true, ritual: false, concentration: innate.concentration || !!own?.concentration || !!lib?.concentration, alwaysPrepared: undefined, librarySpellId: own?.librarySpellId ?? lib?.id, ability: innate.ability, class: innate.class, fromChoice: undefined },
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
  // The number tiles: save DC, attack, the spellcasting ability and the prepared count (a button: prepare mode). Concentrating and
  // the recovery tile act, so each takes a whole row at every width: text left, its button in a fixed slot on the right.
  const ability = spellcasting.ability?.toLowerCase();
  const signed = (n: number) => (n >= 0 ? `+${n}` : n);
  const tiles: Array<{ key: string; label: React.ReactNode; value: React.ReactNode; note: React.ReactNode }> = casts ? [
    { key: 'dc', label: <><ShieldCheck aria-hidden="true" className={cn('mr-1 inline-block size-3.5', ICON_ON_CAPS_14)} />Spell Save DC</>, value: saveDC, note: character ? <SymbolTerms terms={fifthEditionSpellSaveDCBreakdown(character).terms} /> : null },
    { key: 'attack', label: 'Spell Attack', value: signed(attackBonus), note: character ? <SymbolTerms terms={fifthEditionSpellAttackBreakdown(character).terms} /> : null },
    ...(ability ? [{
      key: 'ability', label: 'Spellcasting',
      value: character ? signed(spellcastingAbilityModifier(character)) : '',
      note: ABILITY_NAMES.includes(ability) ? <AbilityWord ability={ability as Ability} className="text-xs" /> : <span className={CAP}>{spellcasting.ability}</span>,
    }] : []),
  ] : [];
  const tileCount = tiles.length + (limit.prepares ? 1 : 0);
  const preparedWords = {
    label: 'Prepared',
    value: <span className={cn(over && 'text-warning-ink')}>{limit.max === undefined ? prepared : `${prepared} / ${limit.max}`}</span>,
    note: !live ? <span className={CAP}>spells</span> : <span className={cn(SHEET_LABEL, CAP)}>{preparingNow ? <Check className={cn('mr-1 inline-block size-3.5', ICON_ON_CAPS_14)} aria-hidden="true" /> : <Pencil className={cn('mr-1 inline-block size-3.5', ICON_ON_CAPS_14)} aria-hidden="true" />}{preparingNow ? 'Done' : 'Change'}</span>,
  };
  const castBlockId = useId();
  const formNoteId = useId();
  const castBlock = castBlockOf(sheet, live, castBlockId, outOfUse?.off ? { id: formNoteId } : undefined);
  const ctx = { castBlock, edition, prepares: limit.prepares, preparing: preparingNow, campaignId, live, spellcasting, held, attackBonus, saveDC, characterLevel: sheet?.level ?? 1, sheet, mods: mods ?? (sheet ? sheetModifiers(sheet) : []), onRollAttack, onRollDamage };
  // A level with slots keeps them in reach even without a row to show: its head, and a sentence in place of the rows.
  const groups = levels.map((level) => {
    const inLevel = rows.filter((row) => groupOf(row) === level);
    return { level, inLevel: inLevel.length, shown: inLevel.filter(shows), pools: slots.get(level) };
  }).filter((group) => group.shown.length > 0 || group.pools);

  return (
    <section>
      <SheetHead icon={Sparkles}>Spells</SheetHead>
      {outOfUse && <div id={formNoteId} className="mt-4">{outOfUse.note}</div>}
      {castBlock && castBlock.id !== formNoteId && <div className="mt-4"><ArmorNoCasting block={castBlock} /></div>}
      {/* Three tiles on a phone are 106 px wide: 4 px of air beside each hairline of their terms there, or the line does not fit. */}
      {(tileCount > 0 || held || recovery) && (
        <div data-spell-tiles className={cn('mt-4 grid gap-2', tileCount === 3 ? 'grid-cols-3 @max-[34rem]:[&_.library-row-parts>*]:px-1!' : 'grid-cols-2', tileCount === 4 && '@min-[34rem]:grid-cols-4')}>
          {tiles.map(({ key, ...words }) => <div key={key} data-spell-tile={key} className={cn(SPELL_TILE, 'bg-ink/5')}><SpellTileWords {...words} /></div>)}
          {limit.prepares && (live ? (
            <button type="button" data-spell-tile="prepared" aria-expanded={preparingNow} aria-label={`${countText}. ${preparingNow ? 'Close prepare mode' : 'Prepare spells'}`}
              className={cn(SPELL_TILE, 'cursor-pointer hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)', preparingNow ? 'bg-(--sheet-accent-bg)' : 'bg-ink/5')}
              onClick={() => setPreparing(!preparingNow)}>
              <SpellTileWords {...preparedWords} />
            </button>
          ) : <div data-spell-tile="prepared" data-prepared-count className={cn(SPELL_TILE, 'bg-ink/5')}><SpellTileWords {...preparedWords} /></div>)}
          {held && <ConcentrationTile held={held} live={live} />}
          {recovery && (
            <ActionTile name="recovery" label={recovery.name} value={recovery.budget} note={recovery.used ? 'used until long rest' : 'slot levels'}
              action={live && !recovery.used && <button type="button" className={cn(TILE_PILL, 'w-full')} aria-expanded={recovering} disabled={recovery.spent.length === 0} onClick={() => setRecovering(!recovering)}><span className={CAP}>Recover</span></button>} />
          )}
        </div>
      )}
      {recovering && recovery && live && <div className="mt-2"><RecoverPanel recovery={recovery} live={live} onClose={() => setRecovering(false)} /></div>}
      {over && <p data-over-max role="status" className="mt-4 text-[13px] text-warning-ink">Over your maximum. Fine if your DM allows it.</p>}
      {preparingNow && (
        // Closed by the count's tile above, which says Done while this stands.
        <div data-prepare-bar className="mt-4 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) p-3 text-sm text-ink">
          Tap a spell to prepare it or not.{limit.max !== undefined && maxWhy && <span className="block text-[13px] text-ink-secondary">Maximum {limit.max}: {maxWhy}</span>}
        </div>
      )}
      <div role="group" aria-label="Filter spells" className={cn('mt-4 grid grid-cols-3 gap-y-2 rounded-[10px] border border-ink/8 bg-ink/5 p-[3px]', filters.length > 3 && '@min-[34rem]:grid-cols-[repeat(6,auto)] @min-[50rem]:grid-cols-6')}>
        {/* Three equal columns on a phone. Six on one line from 34 rem of the sheet body, each as wide as its word and the rest shared equally (a sixth is too narrow for "Concentration" at the 16 px touch size), equal sixths from 50 rem. Needs the body's `@container` above it. */}
        {filters.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn('inline-flex min-h-8.5 items-center justify-center rounded-md px-1 text-[13px] pointer-coarse:text-base pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-(--sheet-accent)',
              filter === value ? 'bg-(--sheet-fill) font-semibold text-(--sheet-on-fill)' : 'font-medium text-ink-secondary hover:bg-ink/10')}
          >
            <span className={CAP}>{label}</span>
          </button>
        ))}
      </div>
      {groups.map(({ level, inLevel, shown, pools }) => {
        const name = level === 0 ? 'Cantrips' : ordinal(level);
        // Slots stand with the level in the head's middle. One line in every SRD case; a homebrew total (or both pools on a phone) wraps and the head grows.
        const head = (
          <BlockHeader tone="sub" as="h4" end={level === 0 ? <span className={cn(HEAD_NOTE, CAP)}>at will</span> : pools?.map(({ pool, slot }) => <Slots key={pool} slot={slot} pool={pool} live={live} />)}>{name}</BlockHeader>
        );
        if (shown.length === 0) {
          return (
            <RowGroup as="div" key={level} data-spell-level={level}>
              {head}
              <Hint className="group-empty">{inLevel > 0 ? 'No match.' : limit.prepares ? 'No spell prepared.' : 'No spell known.'}</Hint>
            </RowGroup>
          );
        }
        const places = columnPlaces(shown.length);
        return (
          <RowGroup as="div" key={level} data-spell-level={level}>
            {head}
            <ul className="grid grid-cols-1 gap-x-6 @min-[64.5rem]:grid-cols-2">
              {shown.map((entry, i) => <SpellRow key={`${entry.spell.name}-${entry.index}-${i}`} {...entry} {...ctx} place={places[i]} first={i === 0} />)}
            </ul>
          </RowGroup>
        );
      })}
      {rows.length > 0 && groups.length === 0 && <p className="py-4 text-center text-ink-muted">No spell matches.</p>}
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
