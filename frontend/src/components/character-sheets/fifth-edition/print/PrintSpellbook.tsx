/**
 * A 5E character's spells as paper: "Spellcasting" directly over them, then a
 * head a level with its slots to tick, and the spells as cards, three to a
 * row. A card holds its whole text: a long one is two or three columns wide.
 *
 * A spell added from the library prints the library's stats and text, read
 * through the campaign's spell endpoints as this reader: an imported text the
 * server keeps from them prints as a hint instead, never the text. A spell
 * typed by hand, or one whose library row is gone, prints what the sheet
 * holds. Nothing is printed as prepared: paper is ticked by hand.
 *
 * Spells a feature gives without a slot print too, their uses as circles. With
 * more than one source of spells every card says what it is cast with.
 * Styles: styles/print.css.
 */

import { useQueries } from '@tanstack/react-query';
import { ArrowRightFromLine, CircleStar, Clock, Crosshair, Hand, Hourglass, Ruler, ShieldCheck } from 'lucide-react';
import { api } from '@/services/api';
import { useLinkedSpells } from '../components/LibraryLink';
import { innateEntries } from '../components/SpellcastingBlock';
import { joinSections, PrintPages, section, type Section } from './PrintPages';
import { Ability, Circles, Ico, Parts, PrintPicture } from './PrintSymbol';
import Markdown from '@/components/common/Markdown';
import StateIcon from '@/components/ui/StateIcon';
import { ORDINAL } from '@/utils/featureUses';
import {
  classPreparedMax, fifthEditionPreparedMax, fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC, formatModifier,
  hasSpellcasting, slotChips, spellIsToPrepare,
} from '@/utils/rules/fifthEdition';
import { classPicture, spellSymbol } from '@/utils/libraryRowContent';
import { mappingKeyParts } from '@/utils/rules/effects/srdFeatures';
import { castingClasses, spellClass, withSpellAbility } from '@/utils/rules/spellAbility';
import { cardRows, cardSize, collectPrintSpells, otherCastingSheets, type PaperSize, type PrintSpellRow } from '@/utils/printSpells';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';

export interface PrintSpell {
  row: PrintSpellRow;
  /** The library row the link resolves to for this reader; null for a spell typed by hand or one gone. */
  library: SpellSummary | null;
  /** The text; null when there is none to print (typed by hand, kept from this reader, or not read). */
  text: string | null;
  /** The server keeps this spell's text from this reader. */
  withheld: boolean;
  /** What stands at the card's corner: a circle to tick where the class prepares its spells, "Always" for one always prepared. */
  tick?: 'circle' | 'always';
  /** What it is cast with; set on every spell of a sheet with more than one source of spells. */
  cast?: {
    /** The class or the feature; none where the sheet does not say which of its classes. */
    name?: string;
    /** Left out where all of the sheet's spells are cast with one ability. */
    ability?: string;
    dc?: number;
    attack?: number;
    /** How often it can be cast without a slot. */
    uses?: number;
  };
}

export const TEXT_WITHHELD = 'Text available to the DM';

/** The class or feature a spell is from. */
function sourceOf(data: FifthEditionCharacterData, row: PrintSpellRow, lists: readonly string[] | undefined): string | undefined {
  const choice = row.fromChoice && mappingKeyParts(row.fromChoice.feature);
  // A feat's or a species' spell is no class's, though a class list may have it.
  if (!row.class && choice && choice.kind !== 'class' && choice.kind !== 'subclass') return choice.owner.replace(/\b\w/g, (c) => c.toUpperCase());
  if (!row.class && !choice && row.ability) return undefined;
  return spellClass(data, row, lists) ?? row.class ?? (castingClasses(data).length > 1 ? undefined : data.spellcasting?.class);
}

/** The spells and their texts as this reader may read them; `ready` once every read settled. */
export function usePrintSpells(character: Character): { spells: PrintSpell[]; ready: boolean } {
  const campaignId = character.campaignId ?? null;
  const data = character.data as FifthEditionCharacterData;
  const own = collectPrintSpells(data);
  // The spells a feature gives without a slot, at the level they are cast at; the library knows them by name.
  const innate = innateEntries(data);
  const rows: Array<PrintSpellRow & { byName?: string; from?: string; uses?: number }> = [...own, ...innate.map((i) => ({
    name: i.spell!, level: i.level, prepared: true, alwaysPrepared: false, ritual: false, concentration: i.concentration, byName: i.spell!,
    ability: i.ability, class: i.class, from: i.class ?? i.source, uses: i.uses?.max,
  }))].sort((a, b) => a.level - b.level);
  const { linked: resolved, loading } = useLinkedSpells(campaignId, rows);
  const ids = [...new Set(resolved.flatMap((s) => (s ? [s.id] : [])))];
  // Same key as the library's own detail view, so a text read there is reused.
  const texts = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['campaign-spell', campaignId, id],
      queryFn: () => api.getCampaignSpell(campaignId!, id),
      retry: false,
    })),
  });
  const byId = new Map(ids.map((id, i) => [id, texts[i]]));
  const sources = rows.map((row, i) => row.from ?? sourceOf(data, row, resolved[i]?.classes));
  const sheets = rows.map((row, i) => withSpellAbility(data, row, resolved[i]?.classes));
  // A feature's own spell always says so; else two of classes and feats do.
  const several = innate.length > 0 || new Set([...castingClasses(data).map((c) => c.name), ...sources].filter(Boolean)).size > 1;
  const abilities = new Set(sheets.map((s) => s.spellcasting?.ability)).size > 1;
  const spells = rows.map((row, i): PrintSpell => {
    const library = resolved[i];
    const full = library ? byId.get(library.id)?.data : undefined;
    // Its source's rule says whether it is prepared: a feat is no class that prepares, a feature's own spell nobody's.
    const toPrepare = !row.from && !(row.ability && !sources[i]) && spellIsToPrepare(data, sources[i], library?.classes);
    const sheet = sheets[i]!;
    return {
      row,
      library: library ?? null,
      text: full?.description ?? row.description ?? null,
      withheld: !!full && full.description === null,
      tick: row.level === 0 || row.from ? undefined : row.alwaysPrepared ? 'always' : toPrepare ? 'circle' : undefined,
      cast: several ? {
        name: sources[i],
        ability: abilities ? sheet.spellcasting?.ability : undefined,
        dc: library?.saveAbility ? fifthEditionSpellSaveDC(sheet) : undefined,
        attack: library?.attackType ? fifthEditionSpellAttackBonus(sheet) : undefined,
        uses: row.uses,
      } : undefined,
    };
  });
  // Two sources share one list a level, by name.
  if (several) spells.sort((a, b) => a.row.level - b.row.level || a.row.name.localeCompare(b.row.name));
  const ready = !loading && texts.every((t) => !t.isLoading);
  return { spells, ready };
}

function stats(spell: PrintSpell): Array<[string, string]> {
  const { library: lib, row } = spell;
  const all: Array<[string, string | null | undefined]> = [
    ['Casting time', lib?.castingTime ?? row.castingTime],
    ['Range', lib?.range ?? row.range],
    ['Components', lib?.components ?? row.components],
    ['Duration', lib?.duration ?? row.duration],
  ];
  return all.filter((entry): entry is [string, string] => !!entry[1]);
}

/** The heads of a spell's facts, as the Spells tab's (tab-spells/SpellLine). */
const STAT_ICONS: Record<string, typeof Clock> = { 'Casting time': Clock, Range: Ruler, Components: Hand, Duration: Hourglass };

function Stat({ label, value }: { label: string; value: string }) {
  const Glyph = label === 'Range' && /^(touch|self)/i.test(value) ? ArrowRightFromLine : STAT_ICONS[label]!;
  return <><Glyph aria-hidden="true" className="pp-stat" />{label}</>;
}

/** The spell's own symbol, as its row in the Spells tab shows it. */
function SpellMark({ spell }: { spell: PrintSpell }) {
  const { icon: Icon, src } = spellSymbol(spell.library ?? { name: spell.row.name });
  return Icon ? <Ico><Icon /></Ico> : <PrintPicture src={src} />;
}

const concentrates = (spell: PrintSpell) => spell.library?.concentration ?? spell.row.concentration;
const isRitual = (spell: PrintSpell) => spell.library?.ritual ?? spell.row.ritual;

const CONCENTRATION = <Ico><StateIcon name="concentrating" /></Ico>;
const RITUAL = <Ico><CircleStar /></Ico>;

/** The school under the name, with concentration and ritual as their marks. */
function CardLine({ spell }: { spell: PrintSpell }) {
  const school = spell.library?.school ?? spell.row.school;
  return (
    <div className="pp-muted pp-card-line">
      {school?.toLowerCase()}
      {concentrates(spell) && <span role="img" aria-label="Concentration">{CONCENTRATION}</span>}
      {isRitual(spell) && <span role="img" aria-label="Ritual">{RITUAL}</span>}
    </div>
  );
}

/** "[cleric] Cleric | [wis] WIS | [shield] DC 15", at the same place on every card. */
function CastLine({ cast }: { cast: NonNullable<PrintSpell['cast']> }) {
  const picture = cast.name ? classPicture({ name: cast.name }) : undefined;
  return (
    <div className="pp-card-cast">
      <Parts parts={[
        cast.name && <strong><PrintPicture src={picture} />{cast.name}</strong>,
        cast.ability && <Ability name={cast.ability} />,
        cast.dc !== undefined && <><Ico><ShieldCheck /></Ico>DC {cast.dc}</>,
        cast.attack !== undefined && <><Ico><Crosshair /></Ico>{formatModifier(cast.attack)}</>,
        cast.uses !== undefined && <Circles count={Math.min(cast.uses, 9)} label="uses" />,
      ]} />
    </div>
  );
}

function SpellCard({ spell, span, tall }: { spell: PrintSpell; span: number; tall: boolean }) {
  const facts = stats(spell);
  return (
    <article className="pp-card" data-spell-card data-span={span} data-tick={spell.tick}>
      {spell.tick === 'circle' && <span className="pp-tick"><Circles count={1} label="prepared, to tick" /></span>}
      {spell.tick === 'always' && <span className="pp-tick pp-muted">Always</span>}
      <div className="pp-card-head">
        <div className="pp-card-name"><SpellMark spell={spell} />{spell.row.name}</div>
        <CardLine spell={spell} />
      </div>
      {facts.length > 0 && (
        <dl className="pp-card-stats">
          {facts.map(([label, value]) => (
            <div key={label}><dt className="pp-label"><Stat label={label} value={value} /></dt><dd style={{ margin: 0 }}>{value}</dd></div>
          ))}
        </dl>
      )}
      {spell.cast && <CastLine cast={spell.cast} />}
      <div className="pp-card-text" style={span > 1 && !tall ? { columnCount: span } : undefined}>
        {spell.text && <Markdown>{spell.text}</Markdown>}
        {spell.withheld && <em className="pp-muted">{TEXT_WITHHELD}</em>}
      </div>
    </article>
  );
}

/** One level's cards in rows of three columns; a card longer than a page stands loose, so that it can run on. */
function cardBlocks(spells: PrintSpell[]) {
  const sizes = spells.map((s) => cardSize(s.text ?? '', stats(s).find(([label]) => label === 'Components')?.[1], s.cast ? 1 : 0));
  return cardRows(sizes.map((s) => s.span)).map((row, i) => (
    <div key={i} className={row.some((at) => sizes[at]!.tall) ? 'pp-card-loose' : 'pp-card-row print-keep'}>
      {row.map((at) => <SpellCard key={at} spell={spells[at]!} {...sizes[at]!} />)}
    </div>
  ));
}

/**
 * Per casting class its ability, save DC, attack and how many spells it may
 * prepare, two classes beside each other. The slots stand in the level heads;
 * only where no spells are printed do they stand here (`slots`).
 */
function Casting({ data, spells }: { data: FifthEditionCharacterData; spells: PrintSpell[] }) {
  const classes = [
    { name: data.spellcasting?.class, ability: data.spellcasting?.ability ?? '', sheet: data },
    ...otherCastingSheets(data),
  ];
  const limit = fifthEditionPreparedMax(data);
  // A typed maximum is of all classes together: it stands with the first that prepares.
  const typedAt = Math.max(0, classes.findIndex((c) => c.name && classPreparedMax(data, c.name) !== undefined));
  const prepare = (name: string | undefined, at: number) => {
    if (!limit.prepares) return undefined;
    if (limit.mode === 'manual') return at === typedAt ? limit.max : undefined;
    return name ? classPreparedMax(data, name) : undefined;
  };
  const slots = spells.length > 0 ? [] : slotChips(data);
  const marks = [
    spells.some((s) => s.tick === 'circle') && <><Circles count={1} label="prepared" /> Prepared</>,
    spells.some(concentrates) && <>{CONCENTRATION} Concentration</>,
    spells.some(isRitual) && <>{RITUAL} Ritual</>,
  ].filter(Boolean);
  return (
    <div className="print-keep pp-flowroot">
      <h2 className="pp-h print-heading">Spellcasting</h2>
      <div className="pp-mid">
        {slots.length > 0 && (
          <p className="pp-slots"><strong>Slots </strong><Parts parts={slots.map((chip) => {
            const level = chip.label === 'Pact' ? `Pact (${chip.level})` : ORDINAL[chip.level - 1];
            return <>{level} <Circles count={Math.min(chip.total, 9)} label={`${level} level slots`} /></>;
          })} /></p>
        )}
        <div className={classes.length > 1 ? 'pp-casters' : undefined}>
          {classes.map(({ name, ability, sheet }, at) => (
            <p key={name ?? ''}>
              {name && <span className="pp-castline"><strong><PrintPicture src={classPicture({ name })} />{name}</strong></span>}{' '}
              <Parts parts={[
                <>{classes.length === 1 && 'Ability '}<Ability name={ability} /></>,
                <><Ico><ShieldCheck /></Ico>Save DC {fifthEditionSpellSaveDC(sheet)}</>,
                <><Ico><Crosshair /></Ico>Attack {formatModifier(fifthEditionSpellAttackBonus(sheet))}</>,
                prepare(name, at) !== undefined && `Prepare ${prepare(name, at)}`,
              ]} />
            </p>
          ))}
        </div>
      </div>
      {marks.length > 0 && <p className="pp-marks">{marks.map((mark, i) => <span key={i}>{mark}</span>)}</p>}
    </div>
  );
}

/** A level's head: its name, the slots to tick beside it, a warlock's pact slots apart. */
function levelTitle(level: number, chips: ReturnType<typeof slotChips>) {
  if (level === 0) return 'Cantrips';
  const name = `${ORDINAL[level - 1]} level`;
  const count = (pact: boolean) => Math.min(9, chips.filter((c) => c.level === level && (c.label === 'Pact') === pact).reduce((sum, c) => sum + c.total, 0));
  return (
    <span>
      {name}
      {count(false) > 0 && <> <Circles count={count(false)} label={`${name} slots`} /></>}
      {count(true) > 0 && <span className="pp-pact">Pact <Circles count={count(true)} label="pact slots" /></span>}
    </span>
  );
}

/**
 * The spells' part of the paper: "Spellcasting" directly over a head a level
 * and its cards, as one first block so that the two never part. A level with
 * slots but no spell has its head too. With no spells to print, Spellcasting
 * alone, the slots in it.
 */
export function spellPart(data: FifthEditionCharacterData, spells: PrintSpell[]): Section {
  const casting = hasSpellcasting(data) ? <Casting key="casting" data={data} spells={spells} /> : null;
  if (spells.length === 0) return { blocks: casting ? [casting] : [], heads: new Map() };
  const chips = slotChips(data);
  const levels = [...new Set([...spells.map((s) => s.row.level), ...chips.map((c) => c.level)])].sort((a, b) => a - b);
  const part = joinSections(levels.map((level) => {
    const at = spells.filter((s) => s.row.level === level);
    return section(`spells-${level}`, levelTitle(level, chips), at.length > 0
      ? cardBlocks(at)
      : [<p key="none" className="pp-muted pp-mid">Slots for spells cast at a higher level.</p>], undefined, 1);
  }));
  if (casting) part.blocks[0] = <div key="casting" className="print-keep pp-flowroot">{casting}{part.blocks[0]}</div>;
  return part;
}

/** The spells alone, on the same pages as the sheet's. */
export function PrintSpellbook({ character, spells, art, paper }: { character: Character; spells: PrintSpell[]; art: boolean; paper: PaperSize }) {
  const data = character.data as FifthEditionCharacterData;
  const { blocks, heads } = spellPart(data, spells);
  const title = <div key="title" className="pp-title">Spellbook of {data.characterName || character.name}</div>;
  const none = spells.length === 0 && <p key="none" className="pp-muted">No spells recorded.</p>;
  return <PrintPages art={art} paper={paper} part="spells" heads={heads} groups={[[title, ...blocks, none]]} />;
}
