/**
 * A 5E character's spells as paper: "Spellcasting" directly over them, then a
 * head a level with its slots to tick, and the spells as cards in rows that
 * fill the width, the cards of a row equally high (utils/printSpells deckRows).
 * A card holds its whole text.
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

import { Fragment, memo, useMemo, type ComponentProps, type ReactNode } from 'react';
import { useQueries } from '@tanstack/react-query';
import { ArrowRightFromLine, BookOpenCheck, CircleStar, Clock, Crosshair, Hand, Hourglass, Ruler, ShieldCheck, WandSparkles } from 'lucide-react';
import { api } from '@/services/api';
import { useLinkedSpells } from '../components/LibraryLink';
import { innateEntries } from '@/utils/sheetSpells';
import { modifiedDamage } from '../components/useSpellCast';
import { PrintCard } from './PrintCard';
import { PrintPages, type PrintBlock, type Section } from './PrintPages';
import { FeatureSymbol } from './PrintFeatures';
import { Flow } from './PrintFlow';
import { Ability, Circles, Ico, Parts, PrintPicture } from './PrintSymbol';
import Markdown from '@/components/common/Markdown';
import AbilityIcon from '@/components/ui/AbilityIcon';
import StateIcon from '@/components/ui/StateIcon';
import { ORDINAL } from '@/utils/featureUses';
import {
  classPreparedMax, fifthEditionPreparedMax, fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC, formatModifier,
  hasSpellcasting, sheetAbilityModifier, slotChips, spellcastingAbilityKey, spellcastingAbilityModifier, spellIsToPrepare,
} from '@/utils/rules/fifthEdition';
import { classPicture, spellSymbol } from '@/utils/libraryRowContent';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { groupFeatures } from '@/utils/featureGroups';
import { originSymbol } from '@/utils/optionIcons';
import { mappingKeyParts } from '@/utils/rules/effects/srdFeatures';
import { castingClasses, spellClass, withSpellAbility } from '@/utils/rules/spellAbility';
import { collectPrintSpells, otherCastingSheets, type CardWidth, type PaperSize, type PrintSpellRow } from '@/utils/printSpells';
import { sheetModifiers } from '@/utils/rules/effects';
import { spellDamage } from '@/utils/spellDice';
import { spellFigures } from '@/utils/spellFigures';
import { spellHeal } from '@/utils/spellHeal';
import type { RuleFigures } from '@/utils/ruleTerms';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';

export interface PrintSpell {
  row: PrintSpellRow;
  /** The library row the link resolves to for this reader; null for a spell typed by hand or one gone. */
  library: SpellSummary | null;
  /** The text; null when there is none to print (typed by hand, kept from this reader, or not read). */
  text: string | null;
  /** The sheet's numbers behind the text's words, as the Spells tab says them. */
  figures: RuleFigures;
  /** The server keeps this spell's text from this reader. */
  withheld: boolean;
  /** What stands at the card's corner: a circle to tick where the class prepares its spells, "Always" for one always prepared. */
  tick?: 'circle' | 'always';
  /** What it is cast with; set on every spell of a sheet with more than one source of spells. */
  cast?: {
    /** The class or the feature; none where the sheet does not say which of its classes. */
    name?: string;
    /** A feat or a species' trait, not a class: it carries that feature's symbol. */
    from?: ReactNode;
    /** Left out where all of the sheet's spells are cast with one ability. */
    ability?: string;
    dc?: number;
    attack?: number;
    /** How often it can be cast without a slot. */
    uses?: number;
    /** The rest that gives the uses back ("long", "short"). */
    per?: string;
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

/** The symbol of the feat or the species' trait a spell is from, as the sheet's feature rows carry it; a class's spell takes the class's. */
function originMark(data: FifthEditionCharacterData, row: PrintSpellRow, name: string | undefined): ReactNode {
  if (!name || classPicture({ name })) return undefined;
  const choice = row.fromChoice && mappingKeyParts(row.fromChoice.feature);
  if (choice && (choice.kind === 'species' || choice.kind === 'feat')) return <PrintPicture src={originSymbol(choice.kind, { name }).src} />;
  const features = collectSheetFeatures(data);
  const group = groupFeatures(data, features).find((g) => g.items.some((item) => features[item.index]?.name === name));
  return <FeatureSymbol name={name} group={group} />;
}

/** Past the 9th, so it sorts last: a feature's spell whose level nothing knows. */
const NO_LEVEL = 10;

/** The spells and their texts as this reader may read them; `ready` once every read settled. */
export function usePrintSpells(character: Character): { spells: PrintSpell[]; ready: boolean } {
  const campaignId = character.campaignId ?? null;
  const data = character.data as FifthEditionCharacterData;
  // A cantrip kept as a bare name has no link: the library knows it by its name.
  const own = collectPrintSpells(data).map((row) => (row.level === 0 && !row.librarySpellId && !row.description ? { ...row, byName: row.name } : row));
  // The spells a feature gives without a slot, at the level they are cast at; the library knows them by name.
  const innate = innateEntries(data);
  const named: Array<Omit<PrintSpellRow, 'level'> & { level?: number; byName?: string; from?: string; uses?: number; per?: string }> = [...own, ...innate.map((i) => ({
    name: i.spell!, level: i.level, prepared: true, alwaysPrepared: false, ritual: false, concentration: i.concentration, byName: i.spell!,
    ability: i.ability, class: i.class, from: `${i.class ?? i.source}${i.cost ? `, ${i.cost.amount} ${i.cost.names[0]}` : ''}`, ...(!i.cost && { uses: i.uses?.max, per: i.uses?.recharge }),
  }))];
  const { linked: resolved, loading } = useLinkedSpells(campaignId, named);
  const rows = named.map((row, i) => ({ ...row, level: row.level ?? resolved[i]?.level ?? NO_LEVEL }));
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
  const mods = sheetModifiers(data);
  const figuresOf = (row: PrintSpellRow, library: SpellSummary | undefined, sheet: FifthEditionCharacterData): RuleFigures => {
    const at = { higherLevel: library?.higherLevel, spellLevel: row.level, slotLevel: null };
    const healed = library?.healing && spellHeal({ ...at, healing: library.healing, abilityMod: spellcastingAbilityModifier(sheet), mods, school: library.school, classes: library.classes, data: sheet });
    const damage = library?.damage ? modifiedDamage(spellDamage({ ...at, damage: library.damage, scaledDamage: library.scaledDamage, characterLevel: data.level ?? 1 }), row, library, row.level, sheet, mods) : [];
    return spellFigures(sheet, library ?? null, healed ? healed.terms : [], damage);
  };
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
      figures: figuresOf(row, library ?? undefined, sheet),
      withheld: !!full && full.description === null,
      tick: row.level === 0 || row.from ? undefined : row.alwaysPrepared ? 'always' : toPrepare ? 'circle' : undefined,
      cast: several ? {
        name: sources[i],
        from: originMark(data, row, sources[i]),
        ability: abilities ? sheet.spellcasting?.ability : undefined,
        dc: library?.saveAbility ? fifthEditionSpellSaveDC(sheet) : undefined,
        attack: library?.attackType ? fifthEditionSpellAttackBonus(sheet) : undefined,
        uses: row.uses,
        per: row.per,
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
  return Icon ? <Ico><Icon className="size-full" /></Ico> : <PrintPicture src={src} />;
}

const concentrates = (spell: PrintSpell) => spell.library?.concentration ?? spell.row.concentration;
const isRitual = (spell: PrintSpell) => spell.library?.ritual ?? spell.row.ritual;

const CONCENTRATION = <Ico><StateIcon name="concentrating" /></Ico>;
const RITUAL = <Ico><CircleStar /></Ico>;

/** The school under the name, with concentration and ritual as their marks. */
function CardLine({ spell }: { spell: PrintSpell }) {
  const school = spell.library?.school ?? spell.row.school;
  return (
    <>
      {school?.toLowerCase()}
      {concentrates(spell) && <span role="img" aria-label="Concentration">{CONCENTRATION}</span>}
      {isRitual(spell) && <span role="img" aria-label="Ritual">{RITUAL}</span>}
    </>
  );
}

/** "[cleric] Cleric | [wis] WIS | [shield] DC 15", at the same place on every card. */
function CastLine({ cast }: { cast: NonNullable<PrintSpell['cast']> }) {
  const mark = cast.from ?? (cast.name ? <PrintPicture src={classPicture({ name: cast.name })} /> : null);
  return (
    <div className="pp-card-cast">
      <Parts parts={[
        cast.name && <strong>{mark}{cast.name}</strong>,
        cast.ability && <Ability name={cast.ability} />,
        cast.dc !== undefined && <><Ico><ShieldCheck /></Ico>DC {cast.dc}</>,
        cast.attack !== undefined && <><Ico><Crosshair /></Ico>{formatModifier(cast.attack)}</>,
        cast.uses !== undefined && <Circles count={Math.min(cast.uses, 9)} label="uses" />,
        cast.uses !== undefined && cast.per,
      ]} />
    </div>
  );
}

/** All a card shows of its spell; the symbol of its source (`from`) goes by the name beside it. */
const cardKey = ({ cast, ...rest }: PrintSpell) => JSON.stringify([rest, cast && { ...cast, from: undefined }]);

/**
 * `span`: the card's width in sixths of the page. Drawn anew only when its spell says something else: a wizard's cards at
 * three widths took seconds at every press of a switch beside the paper.
 */
const SpellCard = memo(function SpellCard({ spell, span }: { spell: PrintSpell; span: CardWidth }) {
  const facts = stats(spell);
  // The same object while its numbers stay: a page is drawn many times while it is measured.
  const figuresKey = JSON.stringify(spell.figures);
  const figures = useMemo(() => JSON.parse(figuresKey) as RuleFigures, [figuresKey]);
  return (
    <PrintCard
      data-spell-card
      span={span}
      tick={spell.tick}
      tickMark={spell.tick === 'circle' ? <Circles count={1} label="prepared, to tick" /> : <span className="pp-muted">Always</span>}
      name={<><SpellMark spell={spell} />{spell.row.name}</>}
      line={<CardLine spell={spell} />}
    >
      {facts.length > 0 && (
        <dl className="pp-card-stats">
          {facts.map(([label, value]) => (
            <div key={label}><dt className="pp-label"><Stat label={label} value={value} /></dt><dd style={{ margin: 0 }}>{value}</dd></div>
          ))}
        </dl>
      )}
      {spell.cast && <CastLine cast={spell.cast} />}
      <div className="pp-card-text">
        {spell.text && (span < 3 ? <Markdown terms figures={figures}>{spell.text}</Markdown> : <Flow terms figures={figures} text={spell.text} always={span === 6} />)}
        {spell.withheld && <em className="pp-muted">{TEXT_WITHHELD}</em>}
      </div>
    </PrintCard>
  );
}, (old, now) => old.span === now.span && (old.spell === now.spell || cardKey(old.spell) === cardKey(now.spell)));

/**
 * Per casting class its ability, save DC, attack and how many spells it may prepare:
 * tiles over the whole width as the abilities have, from three classes on a table. The slots stand in the level heads;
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
        {classes.length < 3 ? classes.map((one, at) => <CastingTiles key={one.name ?? ''} {...one} prepared={prepare(one.name, at)} />) : <CastingTable classes={classes} prepare={prepare} />}
      </div>
      {marks.length > 0 && <p className="pp-marks">{marks.map((mark, i) => <span key={i}>{mark}</span>)}</p>}
    </div>
  );
}

/** The casting ability with its modifier ("CHA +4"), as the Spells tab says it. */
function CastAbility({ sheet, ability }: { sheet: FifthEditionCharacterData; ability: string }) {
  const key = spellcastingAbilityKey(ability);
  return <><Ability name={ability} />{key && ` ${formatModifier(sheetAbilityModifier(sheet, key))}`}</>;
}

/** A casting class in tiles, built as the abilities' are: symbol and label, the figure under it. */
function CastingTiles({ name, ability, sheet, prepared }: { name?: string; ability: string; sheet: FifthEditionCharacterData; prepared?: number }) {
  const key = spellcastingAbilityKey(ability);
  const tile = (icon: ReactNode, label: string, figure: ReactNode) => (
    <div className="pp-ability"><div className="pp-label">{icon}{label}</div><div className="pp-ability-score">{figure}</div></div>
  );
  return (
    <div className="pp-abilities pp-cast-tiles">
      {name && tile(<PrintPicture src={classPicture({ name })} />, 'Class', <span className="pp-cast-name">{name}</span>)}
      {key
        ? tile(<AbilityIcon ability={key as ComponentProps<typeof AbilityIcon>['ability']} />, ability.slice(0, 3).toUpperCase(), formatModifier(sheetAbilityModifier(sheet, key)))
        : ability.trim() && tile(null, 'Ability', <span className="pp-cast-name">{ability}</span>)}
      {tile(<ShieldCheck />, 'Spell Save DC', fifthEditionSpellSaveDC(sheet))}
      {tile(<WandSparkles />, 'Spell Attack', formatModifier(fifthEditionSpellAttackBonus(sheet)))}
      {prepared !== undefined && tile(<BookOpenCheck />, 'Prepare', prepared)}
    </div>
  );
}

/** Three casting classes and more: one row each, the figures in columns. */
function CastingTable({ classes, prepare }: { classes: ReadonlyArray<{ name?: string; ability: string; sheet: FifthEditionCharacterData }>; prepare: (name: string | undefined, at: number) => number | undefined }) {
  const prepared = classes.map(({ name }, at) => prepare(name, at));
  const some = prepared.some((n) => n !== undefined);
  const named = classes.some(({ name }) => name);
  return (
    <table className="pp-table pp-values pp-casting">
      <thead><tr>{named && <th>Class</th>}<th>Ability</th><th><Ico><ShieldCheck /></Ico>Spell Save DC</th><th><Ico><WandSparkles /></Ico>Spell Attack</th>{some && <th>Prepare</th>}</tr></thead>
      <tbody>
        {classes.map(({ name, ability, sheet }, at) => (
          <tr key={name ?? ''}>
            {named && <td className="pp-weapon">{name && <PrintPicture src={classPicture({ name })} />}<strong>{name}</strong></td>}
            <td><CastAbility sheet={sheet} ability={ability} /></td>
            <td>{fifthEditionSpellSaveDC(sheet)}</td>
            <td>{formatModifier(fifthEditionSpellAttackBonus(sheet))}</td>
            {some && <td>{prepared[at]}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const levelName = (level: number) => (level === 0 ? 'Cantrips' : level === NO_LEVEL ? 'Other spells' : `${ORDINAL[level - 1]} level`);

/** A level's head: its name, the slots to tick beside it, a warlock's pact slots apart. */
function levelTitle(level: number, chips: ReturnType<typeof slotChips>) {
  if (level === 0 || level === NO_LEVEL) return levelName(level);
  const name = levelName(level);
  const count = (pact: boolean) => Math.min(9, chips.filter((c) => c.level === level && (c.label === 'Pact') === pact).reduce((sum, c) => sum + c.total, 0));
  return (
    <span className="pp-level">
      <span>{name}</span>
      {count(false) > 0 && <Circles count={count(false)} label={`${name} slots`} />}
      {count(true) > 0 && <span className="pp-pact">Pact <Circles count={count(true)} label="pact slots" /></span>}
    </span>
  );
}

const Head = ({ children }: { children: ReactNode }) => <h2 className="pp-h print-heading">{children}</h2>;

/**
 * The spells' part of the paper: "Spellcasting" directly over a head a level
 * and its cards, which never part (PrintPages keeps a level's head with its
 * first row). A level with slots but no spell is its head alone, such heads in
 * one line. With no spells to print, Spellcasting alone, the slots in it.
 */
export function spellPart(data: FifthEditionCharacterData, spells: PrintSpell[]): Section {
  const casting = hasSpellcasting(data) ? <Casting key="casting" data={data} spells={spells} /> : null;
  const heads: Section['heads'] = new Map();
  if (spells.length === 0) return { blocks: casting ? [casting] : [], heads };
  const chips = slotChips(data);
  const levels = [...new Set([...spells.map((s) => s.row.level), ...chips.map((c) => c.level)])].sort((a, b) => a - b);
  const blocks: PrintBlock[] = [];
  let bare: ReactNode[] = [];
  const bareLine = () => (bare.length > 0 ? <div className="pp-bare print-keep">{bare}</div> : null);
  for (const level of levels) {
    const title = levelTitle(level, chips);
    const at = spells.filter((s) => s.row.level === level);
    if (at.length === 0) {
      bare.push(<Head key={level}>{title}</Head>);
      continue;
    }
    const name = levelName(level);
    blocks.push({
      head: <>{blocks.length === 0 && casting}{bareLine()}<Head>{title}</Head></>,
      // The slots are ticked once: the head over a next page's rows is without them.
      again: <Head><span>{name} <span className="pp-muted pp-small">continued</span></span></Head>,
      cards: at.map((spell) => (width: CardWidth) => <SpellCard spell={spell} span={width} />),
    });
    bare = [];
  }
  if (bare.length > 0) blocks.push({ bare: <Fragment key="bare">{bareLine()}</Fragment> });
  return { blocks, heads };
}

/** The spells alone, on the same pages as the sheet's. */
export function PrintSpellbook({ character, spells, art, paper }: { character: Character; spells: PrintSpell[]; art: boolean; paper: PaperSize }) {
  const data = character.data as FifthEditionCharacterData;
  const { blocks, heads } = spellPart(data, spells);
  const title = <div key="title" className="pp-title">Spellbook of {data.characterName || character.name}</div>;
  const none = spells.length === 0 && <p key="none" className="pp-muted">No spells recorded.</p>;
  return <PrintPages art={art} paper={paper} part="spells" heads={heads} groups={[[title, ...blocks, none]]} />;
}
