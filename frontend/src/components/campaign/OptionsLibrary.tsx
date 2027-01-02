// Added for Mistwarden on 2026-12-11.
/**
 * OptionsLibrary: Library › Options, for every member
 *
 * What the character builder offers, to browse at the table without opening
 * it: species, classes, backgrounds, feats and the 5E conditions. Read-only,
 * for the GM and the players alike. The lists are the builder's own (the
 * campaign's character options and classes, read through the same routes and
 * cache keys), so a book the GM imported shows here as it does there; an
 * imported row's text reaches a player only where the GM lets players read
 * imported texts, as for spells. A class's text is read when its row opens.
 * The conditions are the rules' own (constants/conditionTexts.ts).
 *
 * Under the shared search row the filter track holds the category, then Type
 * (Feats) and Source; the rows are the sheet's (SheetRow) in one group. A
 * row's text is mounted only while it is open.
 */

import { originWords, type OriginWords } from '@/utils/originWords';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { createElement, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import { preferNonSrd } from '@/utils/preferNonSrd';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import AbilityWord from '@/components/ui/AbilityWord';
import CasterWord from '@/components/ui/CasterWord';
import { DieWord } from '@/components/ui/DieButton';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import NoticeText from '@/components/common/NoticeText';
import { SRD_ATTRIBUTION, SRD_MODIFIED } from '@/constants/gameContentNotices';
import { CONDITION_TEXTS } from '@/constants/conditionTexts';
import { FIFTH_EDITION_CONDITIONS } from '@/utils/conditions';
import { FILTER_SCOPES, spellScope } from '@/utils/spells';
import {
  classPicture, dmOnlyNote, fromSources, itemSourceTitle, optionSource,
  type OptionKind,
} from '@/utils/libraryRowContent';
import { classPrimary, featMeta, speciesSize, speciesSpecial } from '@/utils/libraryRowMeta';
import type { BackgroundRow, CharacterOptions, FeatRow, SpeciesRow } from '@/types/characterOptions';
import { nameKey, onePerName, rowVersions, sameName, type OnePerName } from '@/utils/onePerName';
import { subraceAbilities, subraceKeyTrait, subraceTotals, type Subrace } from '@/utils/speciesGroups';
import { BooksOf } from '@/hooks/useBookTitle';
import { useRowsNear } from '@/hooks/useRowsNear';
import { traitUnder } from '@/utils/characterBuilder';
import type { ClassListRow } from '@/types/classes';
import VersionSelect from '@/components/character/builder/VersionSelect';
import { FilterSelect, SourceFilter, useLibrarySources } from './LibraryRow';
import { optionIcon, SymbolGlyph } from './OptionIcon';
import { originSymbol } from '@/utils/optionIcons';
import { LibraryScroll } from './LibraryScroll';
import { LibraryFilterRow, LibrarySearch, LibraryStatus, OpenedRowActions } from './LibraryControls';
import { useShownEntry } from './useShownEntry';
import { LIST_SCROLL, NONE } from './panelList';
import { Row, RowGroup } from '@/components/ui/Row';
import SheetRow, { SheetRowButton } from '@/components/sheet/SheetRow';
import type { DmOnlyMark, ShownEntryKind } from '@/types/dmOnly';
import { PartsLine } from '@/components/ui/TermParts';
import StateIcon from '@/components/ui/StateIcon';
import { conditionState } from '@/utils/tokenStates';
import { cn } from '@/utils/cn';

// shortcut: the first 200 matches are drawn, as in the other tabs, so a book of thousands stays light on an old iPad; a virtual list if that is ever too few.
const SHOWN_MAX = 200;

export const OPTION_SEGMENTS = [
  // Named by the edition (utils/originWords.ts).
  ['species', 'Species'], ['classes', 'Classes'], ['backgrounds', 'Backgrounds'], ['feats', 'Feats'], ['conditions', 'Conditions'],
] as const;
export type OptionSegment = (typeof OPTION_SEGMENTS)[number][0];

const NOUNS: Record<OptionSegment, { noun: string; kind: OptionKind }> = {
  species: { noun: 'species', kind: 'species' },
  classes: { noun: 'classes', kind: 'class' },
  backgrounds: { noun: 'backgrounds', kind: 'background' },
  feats: { noun: 'feats', kind: 'feat' },
  conditions: { noun: 'conditions', kind: 'condition' },
};

const FEAT_TYPES = [['feat', 'Feat'], ['half', 'Half-feat']] as const;

/** One listed option, as a row draws it; `text` is made only while the row is open. */
export interface OptionEntry {
  id: string;
  name: string;
  /** Where it comes from; none (the SRD's own conditions) is drawn as the SRD. */
  from: { source: string; campaignId: string | null; pinned?: boolean; playersChoose?: boolean };
  line: { value: ReactNode; facts: ReactNode[] };
  /** The row's drawing in place of the line icon: a species', a feat's, or a class's. */
  picture?: string;
  /** Whether the row is DM only, where this reader is told. */
  mark?: DmOnlyMark;
  /** A condition: a core rule, shown with no source. */
  kind?: 'condition';
  halfFeat?: boolean;
  /** The other books' entries of this name that say something different (utils/onePerName.ts). */
  versions?: OptionEntry[];
  /** The row of this species' name that holds its ability bonuses, from any source (a subrace that changes nothing shows them). */
  speciesBase?: SpeciesRow;
  /** A merged species' subrace rows, drawn under its text while it is open. */
  subraces?: Subrace[];
  /** False where this reader may not read the row's text (an imported book's); it then yields to a readable SRD row of its name. */
  readable: boolean;
  /** `shown`: Show or Hide of a DM only entry beside it, for the DM. */
  text: (shown?: ShownButton) => ReactNode;
  /** Its texts are the SRD's, shown to a reader who may not read the book's own. */
  srdTexts?: boolean;
}

/** The DM's Show or Hide for a DM only entry; nothing for any other. */
type ShownButton = (kind: ShownEntryKind, entry: DmOnlyMark & { id: string; name: string }) => ReactNode;

const isHalfFeat = (f: FeatRow) => !!f.data.abilityBonus;

/** An entry per row, the row's versions as entries of their own under it. */
function entriesOf<T extends object>(rows: Array<OnePerName<T>> | undefined, entry: (row: T) => OptionEntry): OptionEntry[] {
  return (rows ?? []).map((r) => ({ ...entry(r), ...(r.versions && { versions: rowVersions<T>(r).slice(1).map(entry) }) }));
}

/** Rows for a segment from what the routes sent. */
export function optionEntries(segment: OptionSegment, options: CharacterOptions | undefined, classes: ClassListRow[] | undefined, campaignId: string, readsImported = true): OptionEntry[] {
  switch (segment) {
    case 'species': {
      // A book that only adds subraces (a supplement's Elf) has no walking speed of its own: it shows the speed of the species of its name from another source.
      const speedByName = new Map<string, number>();
      for (const r of options?.species ?? []) if (r.data.speed) speedByName.set(nameKey(r), r.data.speed);
      return entriesOf(options?.species, (r) => {
        const speed = r.data.speed || speedByName.get(nameKey(r));
        return {
        id: r.id, name: r.name, from: r, mark: r, picture: originSymbol('species', r).src, readable: r.description !== null,
        // Size | speed | special; an empty speed or special leaves its column empty.
        line: { value: speciesSize(r.data.size), facts: [speed ? `${speed} ft` : '', speciesSpecial(r.data, r.featureTexts)] },
        text: () => <OptionText description={r.description} featureTexts={r.featureTexts} />,
        };
      });
    }
    case 'backgrounds':
      return entriesOf(options?.backgrounds, (r) => {
        const choices = r.data.skillChoices;
        const [first = '', ...more] = r.data.skills?.length ? r.data.skills : choices ? [`${choices.count} ${choices.count === 1 ? 'skill' : 'skills'}`] : [];
        return {
          id: r.id, name: r.name, from: r, mark: r, readable: r.description !== null, line: { value: first, facts: more },
          text: () => <OptionText description={r.description} featureTexts={r.featureTexts} />,
        };
      });
    case 'feats':
      return entriesOf(options?.feats, (r) => {
        const half = isHalfFeat(r);
        return {
          id: r.id, name: r.name, from: r, mark: r, picture: originSymbol('feat', r).src, halfFeat: half, readable: r.description !== null, line: { value: featMeta(r.data), facts: [] },
          text: () => <OptionText description={r.description} featureTexts={r.featureTexts} />,
        };
      });
    case 'classes':
      return (classes ?? []).map((r) => ({
        id: r.id, name: r.name, from: r, mark: r, picture: classPicture(r), readable: readsImported || !r.source.startsWith('custom:'),
        // Hit die | caster kind | primary abilities: the abilities (one to three) last, in the column that takes the rest, so no gap opens before them and no hairline trails.
        line: { value: <DieWord die={r.progression.hitDie} />, facts: [<CasterWord kind={r.progression.casterKind} />, ...classPrimary(r).map((a) => <AbilityWord ability={a} inherit />)] },
        text: (shown) => <ClassText campaignId={campaignId} row={r} shown={shown} />,
      }));
    case 'conditions':
      return FIFTH_EDITION_CONDITIONS.map((name) => ({
        id: name, name, from: { source: 'srd', campaignId: null }, readable: true, kind: 'condition' as const,
        line: { value: CONDITION_TEXTS[name]?.summary ?? '', facts: [] },
        text: () => <Markdown terms>{CONDITION_TEXTS[name]?.text ?? ''}</Markdown>,
      }));
  }
}

/**
 * The Species list: one entry per name (utils/onePerName.ts), merging only the rows the Source filter lets through.
 * Its line is size | speed | "N subraces", or its special (darkvision, a swim speed) with none; a supplement alone
 * under its own filter takes size, speed and bonuses from the species of its name in any book.
 */
export function speciesEntries(options: CharacterOptions | undefined, sources: readonly string[], words = originWords()): OptionEntry[] {
  const all = options?.species ?? [];
  return entriesOf(onePerName(all.filter((r) => fromSources(r, sources))), (main) => {
    const same = [main, ...all.filter((r) => sameName(r.name, main.name))];
    const speed = same.find((r) => r.data.speed)?.data.speed;
    const subraces: Subrace[] = (main.data.subspecies ?? []).map((sub) => ({ sub, row: sub.from ?? main }));
    return {
      id: main.id, name: main.name.trim(), from: main, mark: main, species: main, picture: originSymbol('species', main).src, readable: main.description !== null, srdTexts: main.textsOf === 'srd',
      speciesBase: same.find((r) => r.data.abilityBonuses?.length),
      line: { value: speciesSize(same.find((r) => r.data.size)?.data.size), facts: [speed ? `${speed} ft` : '', subraces.length ? `${subraces.length} ${subraces.length === 1 ? words.subOne : words.subMany}` : speciesSpecial(main.data, main.featureTexts)] },
      text: () => <OptionText description={main.description} featureTexts={main.featureTexts} omit={subraceKeys(main)} />,
      subraces,
    };
  });
}

/** The feature texts of a book's subraces (their names and their own traits, unless the species has a trait of that name too). */
function subraceKeys(row: SpeciesRow): Set<string> {
  const own = new Set(row.data.traits ?? []);
  return new Set(row.data.subspecies.filter((s) => !s.from).flatMap((s) => [s.name, ...(s.traits ?? []).filter((t) => !own.has(t))]));
}

export default function OptionsLibrary({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <SlideOver open={isOpen} onClose={onClose} side="left" backdropClassName="bg-black/40" className="max-w-md bg-paper-white shadow-2xl flex flex-col">
      <OptionsLibraryContent />
    </SlideOver>
  );
}

/** The library while it is open: only then does it ask the server for anything. */
function OptionsLibraryContent() {
  const { campaign, userRole } = useCampaign();
  const words = originWords(campaign?.edition);
  const { user } = useAuth();
  const campaignId = campaign?.id ?? null;
  const isGM = userRole === 'GM';
  // As the server decides it: the GM, an administrator, or anyone where the GM lets players read imported texts.
  const readsImported = isGM || user?.platformRole === 'ADMIN' || !!campaign?.playersReadImportedTexts;
  const { titles } = useLibrarySources(campaignId);
  const [segment, setSegment] = useState<OptionSegment>('species');
  const [search, setSearch] = useState('');
  const [picks, setPicks] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);

  // The builder's own queries, asking for every row (an SRD row beside a book's of one name too): the Source filter decides which shows. Keys extend the builder's, so one invalidation reaches both.
  const optionsQuery = useQuery({
    queryKey: ['character-options', campaignId, 'all'],
    queryFn: () => api.listCampaignCharacterOptions(campaignId!, true),
    enabled: !!campaignId && segment !== 'classes' && segment !== 'conditions',
  });
  const classesQuery = useQuery({
    queryKey: ['campaign-classes', campaignId, 'all'],
    queryFn: () => api.listCampaignClasses(campaignId!, true),
    enabled: !!campaignId && segment === 'classes',
  });
  const query = segment === 'classes' ? classesQuery : segment === 'conditions' ? null : optionsQuery;

  // The filters and the open row belong to the segment they were set on.
  useEffect(() => { setPicks([]); setTypeFilter(''); setOpenId(null); }, [segment]);

  // Every row, for the Source filter's choices; the list itself is one species per name from the rows the filter lets through.
  const rows = useMemo(
    () => optionEntries(segment, optionsQuery.data, classesQuery.data?.classes, campaignId ?? '', readsImported),
    [segment, optionsQuery.data, classesQuery.data, campaignId, readsImported],
  );
  const entries = useMemo(() => {
    if (segment === 'species') return speciesEntries(optionsQuery.data, picks, words);
    const options = optionsQuery.data;
    if (!options || (segment !== 'backgrounds' && segment !== 'feats')) return rows;
    const listed = <T extends FeatRow | BackgroundRow>(all: T[]) => onePerName(all.filter((r) => fromSources(r, picks)));
    return optionEntries(segment, { ...options, backgrounds: listed(options.backgrounds), feats: listed(options.feats) }, undefined, campaignId ?? '');
  }, [segment, optionsQuery.data, picks, rows, campaignId, words]);
  const shown = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    const keep = new Set(preferNonSrd(entries.map((e) => ({ id: e.id, name: e.name, source: e.from.source, unreadable: !e.readable })), picks.join()).map((e) => e.id));
    return entries.filter((e) =>
      keep.has(e.id) &&
      (!wanted || e.name.toLowerCase().includes(wanted))
      && fromSources(e.from, picks)
      && (typeFilter === '' || (typeFilter === 'half') === !!e.halfFeat));
  }, [entries, search, picks, typeFilter]);

  const { toggle } = useShownEntry(campaignId);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const shownButton: ShownButton = (entryKind, entry) => (isGM && entry.dmOnly ? (
    <SheetRowButton
      aria-label={`${entry.shownToPlayers ? 'Hide' : 'Show'} ${entry.name}`}
      onClick={() => void toggle(entryKind, entry).then((text) => setMessage({ ok: true, text }), (err) => setMessage({ ok: false, text: apiErrorMessage(err) ?? 'Could not change who sees the entry.' }))}
    >
      {entry.shownToPlayers ? 'Hide' : 'Show'}
    </SheetRowButton>
  ) : null);

  const srd = segment === 'conditions' || entries.some((e) => e.srdTexts) || [...entries.map((e) => e.from), ...entries.flatMap((e) => (e.subraces ?? []).map((r) => r.row))].some((from) => optionSource(from).label === 'SRD');
  const kind = NOUNS[segment].kind;
  const noun = segment === 'species' ? words.many : NOUNS[segment].noun;
  const loading = query?.isLoading ?? false;
  const segments = OPTION_SEGMENTS.map(([value, label]) => [value, value === 'species' ? words.Many : label] as const);
  const category = segments.find(([v]) => v === segment)![1];
  const sources = rows.map((e) => e.from);
  const scopes = FILTER_SCOPES.filter((k) => sources.some((from) => spellScope(from) === k));
  const versionOf = (e: OptionEntry) => ({ id: e.id, source: e.from.source, playersChoose: e.from.playersChoose, dmOnly: e.mark?.dmOnly, shownToPlayers: e.mark?.shownToPlayers });
  /** The opened entry as the chosen book has it. */
  const versionShown = (e: OptionEntry) => e.versions?.find((x) => x.id === versionId) ?? e;
  // The opened entry as the chosen book tells it.
  const entryDetails = (e: OptionEntry) => {
    const v = versionShown(e);
    return {
      actions: (
        <>
          <BooksOf.Provider value={campaignId}>
            <div className="fields-mid mt-2 mb-4 empty:hidden"><VersionSelect id="library-version" entry={{ ...versionOf(e), versions: e.versions?.map(versionOf) }} value={v.id} onChange={(x) => setVersionId(x.id)} /></div>
          </BooksOf.Provider>
          <div className={PROSE}>{v.text(shownButton)}</div>
          {!!v.subraces?.length && <SubraceList words={words} subraces={v.subraces} species={v.speciesBase} name={v.name} picture={v.picture} sourceOf={sourceOf} shown={shownButton} />}
        </>
      ),
      source: v.kind === 'condition' ? undefined : sourceOf(v.from),
      note: v.mark && dmOnlyNote(v.mark),
    };
  };
  const sourceOf = (from: OptionEntry['from']) => (from.source === 'srd' && from.campaignId === null ? 'SRD 5.1' : itemSourceTitle(from, titles));
  const near = useRowsNear(Math.min(shown.length, SHOWN_MAX), JSON.stringify([segment, search, picks, typeFilter]));

  return (
    <>
      <SlideOverHeader icon={ScrollText} title="Character Options" />
      <LibraryStatus message={message} />

      <LibraryScroll className={LIST_SCROLL} of={segment} head={(
        <LibrarySearch
          noun={noun}
          value={search}
          onChange={setSearch}
          filters={(
            <LibraryFilterRow>
              <FilterSelect plain aria-label="Category" widest={['Backgrounds', 'Conditions']} short={category} value={segment} onChange={(e) => setSegment(e.target.value as OptionSegment)}>
                {segments.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </FilterSelect>
              {segment === 'feats' && rows.length > 0 && (
                <FilterSelect aria-label="Type" widest={['Half-feat']} short={typeFilter === '' ? 'Type' : typeFilter === 'half' ? 'Half-feat' : 'Feat'} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                  <option value="">All types</option>
                  {FEAT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </FilterSelect>
              )}
              {/* Conditions are core rules with one source: no Source filter. */}
              {segment !== 'conditions' && sources.length > 0 && <SourceFilter campaignId={campaignId} scopes={scopes} sources={sources.map((from) => from.source)} picks={picks} onPicks={setPicks} />}
            </LibraryFilterRow>
          )}
        />
      )}>
        {loading && <p className={NONE}>Loading {noun}.</p>}
        {query?.isError && <p className={cn(NONE, 'text-danger-ink')}>{apiErrorMessage(query.error) ?? `Could not load the ${noun}.`}</p>}
        {!loading && !query?.isError && entries.length === 0 && <p className={NONE}>No {noun} yet. An administrator imports the SRD&apos;s with + in the Spells tab, and books in the Library tab of the Admin Panel.</p>}
        {entries.length > 0 && shown.length === 0 && <p className={NONE}>No {noun} match.</p>}
        {shown.length > 0 && (
          <div key={segment}>
            <RowGroup as="div" title={search.trim() ? 'Results' : `All ${noun}`} count={shown.length}>
              {shown.slice(0, near.drawn).map((e) => (
                <SheetRow
                  key={e.id}
                  title={e.name}
                  symbol={e.kind === 'condition' ? <StateIcon name={conditionState(e.name).icon} /> : <OptionSymbol kind={kind} name={e.name} picture={e.picture} />}
                  tone={e.kind === 'condition' ? conditionState(e.name).ring : undefined}
                  parts={lineParts(e.line.value, ...e.line.facts)}
                  open={openId === e.id}
                  onToggle={() => setOpenId(openId === e.id ? null : e.id)}
                  details={entryDetails(e)}
                  trailing={openId === e.id && segment !== 'conditions' && isGM && versionShown(e).mark?.dmOnly ? <OpenedRowActions>{shownButton(segment, { ...versionShown(e).mark, id: versionShown(e).id, name: e.name })}</OpenedRowActions> : undefined}
                />
              ))}
            </RowGroup>
            {near.drawn < Math.min(shown.length, SHOWN_MAX) && <div ref={near.end} />}
            {shown.length > SHOWN_MAX && <p className="pb-4 pt-2 text-xs text-ink-muted">Showing {SHOWN_MAX} of {shown.length}. Search to narrow the list.</p>}
          </div>
        )}
        {/* They have no "+": the DM is told where more come from. */}
        {isGM && segment !== 'conditions' && entries.length > 0 && (
          <p className="pb-4 pt-2 text-xs text-ink-muted">More {noun} come from books. An administrator imports books in the Library tab of the Admin Panel.</p>
        )}
        {srd && (
          // The credit the SRD's CC BY 4.0 licence asks for wherever its material is shown.
          <div className="mt-4 space-y-1 border-t border-hairline py-2">
            <NoticeText text={SRD_ATTRIBUTION} className="text-xs text-ink-muted" />
            <NoticeText text={SRD_MODIFIED} className="text-xs text-ink-muted" />
          </div>
        )}
      </LibraryScroll>
    </>
  );
}

const PROSE = 'prose-notes text-sm leading-5 text-ink! empty:hidden [&_p]:my-3 [&>:first-child]:mt-0 [&>:last-child]:mb-0';

/** A line's facts as a row's parts: what one string joins with a middle dot stands on its own too. */
const lineParts = (...facts: ReactNode[]) => facts.flatMap((f) => (typeof f === 'string' ? f.split(/\s*\u00b7\s*/) : [f])).filter(Boolean);

/** An option's symbol inside the row's grey ring: its drawing, else the line icon of its kind. */
function OptionSymbol({ kind, name, picture }: { kind: OptionKind; name: string; picture?: string }) {
  if (picture) return <SymbolGlyph src={picture} />;
  return createElement(optionIcon(kind, name), { className: 'size-5', strokeWidth: 1.8 });
}

/** An option's description and its features' texts; null texts are an imported book's, which this reader may not read. */
function OptionText({ description, featureTexts, omit }: { description: string | null; featureTexts: Record<string, string> | null; omit?: Set<string> }) {
  if (description === null) return <p className="text-ink-muted">Description available to the DM</p>;
  const features = Object.entries(featureTexts ?? {}).filter(([name, text]) => text.trim() !== '' && !omit?.has(name));
  if (!description.trim() && features.length === 0) return null;
  return (
    <>
      {description.trim() !== '' && <Markdown terms>{description}</Markdown>}
      {features.map(([name, text]) => <Markdown key={name} terms>{`**${name}.** ${text}`}</Markdown>)}
    </>
  );
}

/** A class's text, read when its row opens: the list holds numbers and feature names only. */
function ClassText({ campaignId, row, shown }: { campaignId: string; row: ClassListRow; shown?: ShownButton }) {
  const { id } = row;
  const full = useQuery({ queryKey: ['campaign-class', campaignId, id], queryFn: () => api.getCampaignClass(campaignId, id) });
  if (full.isLoading) return <p className="text-stone-gray">Loading description.</p>;
  if (full.isError || !full.data) return <p className="text-danger-ink">{apiErrorMessage(full.error) ?? 'Could not load the class.'}</p>;
  const { subclasses } = full.data;
  return (
    <>
      <OptionText description={full.data.description} featureTexts={full.data.featureTexts ?? null} />
      {subclasses.length > 0 && <PartsLine spoken className="text-ink-muted" parts={subclasses.map((s, i) => (i ? s.name : `Subclasses: ${s.name}`))} />}
      {/* The DM only ones are shown one by one: each has its own button. */}
      {subclasses.flatMap((s) => rowVersions(s)).filter((s) => s.dmOnly).map((s) => <Row key={s.id} title={s.name} line={dmOnlyNote(s)} trailing={shown?.('subclasses', s)} />)}
    </>
  );
}

/**
 * A species' subraces under its text, a group of their own: a row each (the bonuses in all, then the key trait) that opens its
 * own texts, one at a time.
 */
function SubraceList({ words, subraces, species, name, picture, sourceOf, shown }: { words: OriginWords; subraces: Subrace[]; species?: SpeciesRow; name: string; picture?: string; sourceOf: (from: OptionEntry['from']) => string; shown: ShownButton }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <RowGroup as="div" headAs="h4" title={words.SubMany} count={subraces.length}>
      {subraces.map((r) => {
        const key = `${r.row.id}:${r.sub.name}`;
        // The bonuses a character of this subrace gets in all (species plus subrace); one that changes nothing says so.
        const plain = !subraceAbilities(r.sub) && !subraceKeyTrait(r.sub);
        const ability = subraceAbilities(subraceTotals(r.sub, species?.data));
        return (
          <SheetRow
            key={key}
            title={r.sub.name}
            symbol={<OptionSymbol kind="species" name={name} picture={picture} />}
            parts={[ability, plain ? `As the ${words.one}` : subraceKeyTrait(r.sub)].filter(Boolean)}
            open={open === key}
            onToggle={() => setOpen(open === key ? null : key)}
            details={{ actions: <div className={PROSE}><SubraceText r={r} /></div>, source: sourceOf(r.row), note: dmOnlyNote(r.row) }}
            trailing={open === key && r.row.dmOnly ? <OpenedRowActions>{shown('species', r.row)}</OpenedRowActions> : undefined}
          />
        );
      })}
    </RowGroup>
  );
}

/** A subrace's own texts: its intro under its name, then each of its traits; the book it is from decides whether this reader may read them. */
function SubraceText({ r }: { r: Subrace }) {
  const { row, sub } = r;
  if (!row.featureTexts) return <p className="text-ink-muted">Description available to the DM</p>;
  const parts = [sub.name, ...(sub.traits ?? []).filter((t) => t !== sub.name)]
    .map((key) => [traitUnder(sub.name, key), row.featureTexts?.[key]?.trim() ?? ''] as const)
    .filter(([, text]) => text !== '');
  if (parts.length === 0) return row.textsOf === 'srd' ? <p className="text-ink-muted">Description available to the DM</p> : null;
  return <>{parts.map(([name, text]) => <Markdown key={name} terms>{`**${name}.** ${text}`}</Markdown>)}</>;
}
