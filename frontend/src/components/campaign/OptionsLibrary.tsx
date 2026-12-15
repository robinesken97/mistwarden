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
 * Under the shared search row, the scrolling list starts with the segment
 * switch (LibrarySegments), then the filters (Source; Type on Feats), then
 * the rows, drawn as every Library row is (LibraryRow). A row's text is
 * mounted only while it is open.
 */

import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import { preferNonSrd } from '@/utils/preferNonSrd';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import NoticeText from '@/components/common/NoticeText';
import { SRD_ATTRIBUTION, SRD_MODIFIED } from '@/constants/gameContentNotices';
import { CONDITION_TEXTS } from '@/constants/conditionTexts';
import { FIFTH_EDITION_CONDITIONS } from '@/utils/conditions';
import { FILTER_SCOPES, SPELL_SCOPE_LABELS, spellScope } from '@/utils/spells';
import {
  SCOPE_WORDS, classPicture, optionSource, shortSourceFilter,
  type OptionKind, type RowLine, type RowSource,
} from '@/utils/libraryRowContent';
import { CASTER_WORDS, classPrimary, featMeta, speciesSize, speciesSpecial } from '@/utils/libraryRowMeta';
import type { CharacterOptions, FeatRow, SpeciesRow } from '@/types/characterOptions';
import { groupSpecies, subraceAbilities, subraceKeyTrait, subraceTotals, type Subrace } from '@/utils/speciesGroups';
import { traitUnder } from '@/utils/characterBuilder';
import type { ClassListRow } from '@/types/classes';
import LibraryRow, { FilterSelect, ImportedSourceOptions, useLibraryColumns } from './LibraryRow';
import OptionIcon, { optionIcon } from './OptionIcon';
import { LibraryScroll } from './LibraryScroll';
import { LibraryEmpty, LibraryFilterRow, LibrarySearchRow, LibrarySegments, libraryPanelId } from './LibraryControls';

// shortcut: the first 200 matches are drawn, as in the other tabs, so a book of thousands stays light on an old iPad; a virtual list if that is ever too few.
const SHOWN_MAX = 200;

export const OPTION_SEGMENTS = [
  ['species', 'Species'], ['classes', 'Classes'], ['backgrounds', 'Backgrounds'], ['feats', 'Feats'], ['conditions', 'Conditions'],
] as const;
export type OptionSegment = (typeof OPTION_SEGMENTS)[number][0];

const NOUNS: Record<OptionSegment, { noun: string; singular: string; kind: OptionKind }> = {
  species: { noun: 'species', singular: 'species', kind: 'species' },
  classes: { noun: 'classes', singular: 'class', kind: 'class' },
  backgrounds: { noun: 'backgrounds', singular: 'background', kind: 'background' },
  feats: { noun: 'feats', singular: 'feat', kind: 'feat' },
  conditions: { noun: 'conditions', singular: 'condition', kind: 'condition' },
};

/** Each tab's symbol: the one its rows' rings carry (OptionIcon), the kind's own. */
const SEGMENT_ICONS = Object.fromEntries(OPTION_SEGMENTS.map(([segment]) => [segment, optionIcon(NOUNS[segment].kind, '')])) as Record<OptionSegment, ReturnType<typeof optionIcon>>;

const FEAT_TYPES = [['feat', 'Feat'], ['half', 'Half-feat']] as const;

/** One listed option, as a row draws it; `text` is made only while the row is open. */
export interface OptionEntry {
  id: string;
  name: string;
  /** Where it comes from; none (the SRD's own conditions) is drawn as the SRD. */
  from: { source: string; campaignId: string | null };
  line: RowLine;
  /** A picture that replaces the line icon (an administrator's pick for a class). */
  picture?: string;
  /** A condition: a core rule, shown with no source. */
  kind?: 'condition';
  halfFeat?: boolean;
  /** A species row's row, for merging the rows of one name. */
  species?: SpeciesRow;
  /** The row of this species' name that holds its ability bonuses, from any source (a subrace that changes nothing shows them). */
  speciesBase?: SpeciesRow;
  /** A merged species' subrace rows, drawn under its text while it is open. */
  subraces?: Subrace[];
  /** False where this reader may not read the row's text (an imported book's); it then yields to a readable SRD row of its name. */
  readable: boolean;
  text: () => ReactNode;
}

const list = (items: string[] | undefined) => (items ?? []).join(', ');
const isHalfFeat = (f: FeatRow) => !!f.data.abilityBonus;

/** Rows for a segment from what the routes sent. */
export function optionEntries(segment: OptionSegment, options: CharacterOptions | undefined, classes: ClassListRow[] | undefined, campaignId: string, readsImported = true): OptionEntry[] {
  switch (segment) {
    case 'species': {
      // A book that only adds subraces (a supplement's Elf) has no walking speed of its own: it shows the speed of the species of its name from another source.
      const speedByName = new Map<string, number>();
      for (const r of options?.species ?? []) if (r.data.speed) speedByName.set(r.name.trim().toLowerCase(), r.data.speed);
      return (options?.species ?? []).map((r) => {
        const speed = r.data.speed || speedByName.get(r.name.trim().toLowerCase());
        return {
        id: r.id, name: r.name, from: r, species: r, readable: r.description !== null,
        // Size | speed | special; an empty speed or special leaves its column empty.
        line: { value: speciesSize(r.data.size), facts: [speed ? `${speed} ft` : '', speciesSpecial(r.data, r.featureTexts)] },
        text: () => <OptionText description={r.description} featureTexts={r.featureTexts} />,
        };
      });
    }
    case 'backgrounds':
      return (options?.backgrounds ?? []).map((r) => {
        const choices = r.data.skillChoices;
        const skills = list(r.data.skills) || (choices ? `${choices.count} ${choices.count === 1 ? 'skill' : 'skills'}` : '');
        return {
          id: r.id, name: r.name, from: r, readable: r.description !== null, line: { value: skills, facts: [] },
          text: () => <OptionText description={r.description} featureTexts={r.featureTexts} />,
        };
      });
    case 'feats':
      return (options?.feats ?? []).map((r) => {
        const half = isHalfFeat(r);
        return {
          id: r.id, name: r.name, from: r, halfFeat: half, readable: r.description !== null, line: { value: featMeta(r.data), facts: [] },
          text: () => <OptionText description={r.description} featureTexts={r.featureTexts} />,
        };
      });
    case 'classes':
      return (classes ?? []).map((r) => ({
        id: r.id, name: r.name, from: r, picture: classPicture(r), readable: readsImported || !r.source.startsWith('custom:'),
        // Hit die | caster kind | primary abilities: the abilities (one to three) last, in the column that takes the rest, so no gap opens before them and no hairline trails.
        line: { value: `d${r.progression.hitDie}`, facts: [CASTER_WORDS[r.progression.casterKind], classPrimary(r)] },
        text: () => <ClassText campaignId={campaignId} row={r} />,
      }));
    case 'conditions':
      return FIFTH_EDITION_CONDITIONS.map((name) => ({
        id: name, name, from: { source: 'srd', campaignId: null }, readable: true, kind: 'condition' as const,
        line: { value: CONDITION_TEXTS[name]?.summary ?? '', facts: [] },
        text: () => <Markdown>{CONDITION_TEXTS[name]?.text ?? ''}</Markdown>,
      }));
  }
}

/** Whether a row's source is what the Source filter says ('' is every source). */
const fromSource = (from: OptionEntry['from'], source: string) => source === '' || spellScope(from) === source || from.source === source;

/**
 * The Species list: one entry per name, merging only the rows the Source filter lets through (groupSpecies).
 * Its line is size | speed | "N subraces", or its special (darkvision, a swim speed) with none.
 */
export function speciesEntries(options: CharacterOptions | undefined, source: string): OptionEntry[] {
  const all = options?.species ?? [];
  return groupSpecies(all, all.filter((r) => fromSource(r, source))).map((g) => {
    const { main, subraces } = g;
    return {
      id: main.id, name: main.name.trim(), from: main, species: main, readable: main.description !== null,
      speciesBase: [main, ...all.filter((r) => r.name.trim().toLowerCase() === main.name.trim().toLowerCase())].find((r) => r.data.abilityBonuses?.length),
      line: { value: g.size, facts: [g.speed ? `${g.speed} ft` : '', subraces.length ? `${subraces.length} ${subraces.length === 1 ? 'subrace' : 'subraces'}` : speciesSpecial(main.data, main.featureTexts)] },
      text: () => <OptionText description={main.description} featureTexts={main.featureTexts} omit={subraceKeys(main)} />,
      subraces,
    };
  });
}

/** The feature texts of a book's subraces (their names and their own traits, unless the species has a trait of that name too). */
function subraceKeys(row: SpeciesRow): Set<string> {
  const own = new Set(row.data.traits ?? []);
  return new Set(row.data.subspecies.flatMap((s) => [s.name, ...(s.traits ?? []).filter((t) => !own.has(t))]));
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
  const { user } = useAuth();
  const campaignId = campaign?.id ?? null;
  // As the server decides it: the GM, an administrator, or anyone where the GM lets players read imported texts.
  const readsImported = userRole === 'GM' || user?.platformRole === 'ADMIN' || !!campaign?.playersReadImportedTexts;
  const id = useId();
  const [segment, setSegment] = useState<OptionSegment>('species');
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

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
  useEffect(() => { setSource(''); setTypeFilter(''); setOpenId(null); }, [segment]);

  // Every row, for the Source filter's choices; the list itself is one species per name from the rows the filter lets through.
  const rows = useMemo(
    () => optionEntries(segment, optionsQuery.data, classesQuery.data?.classes, campaignId ?? '', readsImported),
    [segment, optionsQuery.data, classesQuery.data, campaignId, readsImported],
  );
  const entries = useMemo(() => (segment === 'species' ? speciesEntries(optionsQuery.data, source) : rows), [segment, optionsQuery.data, source, rows]);
  const shown = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    const keep = new Set(preferNonSrd(entries.map((e) => ({ id: e.id, name: e.name, source: e.from.source, unreadable: !e.readable })), source).map((e) => e.id));
    return entries.filter((e) =>
      keep.has(e.id) &&
      (!wanted || e.name.toLowerCase().includes(wanted))
      && fromSource(e.from, source)
      && (typeFilter === '' || (typeFilter === 'half') === !!e.halfFeat));
  }, [entries, search, source, typeFilter]);

  const scopes = FILTER_SCOPES.filter((k) => rows.some((e) => spellScope(e.from) === k));
  // A species' subrace rows have pills of their own, in the same column.
  const sources = [...entries.map(optionSourceOf), ...entries.flatMap((e) => (e.subraces ?? []).map((r) => optionSource(r.row)))];
  const feats = segment === 'feats';
  // Every value the columns may show, so a search leaves them where they are; the last column takes the rest of the line.
  const fixed = Math.max(0, ...entries.map((e) => e.line.facts.length));
  const rowsRef = useLibraryColumns<HTMLDivElement>({
    line2: Array.from({ length: fixed }, (_, i) => [...new Set(entries.map((e) => (i === 0 ? e.line.value : e.line.facts[i - 1] ?? '')))]),
    sources: [...new Set(sources.filter((src) => !src.own).map((src) => src.label))],
  });
  const { noun, singular, kind } = NOUNS[segment];
  const loading = query?.isLoading ?? false;

  return (
    <>
      <SlideOverHeader title="Character Options" count={shown.length} countLabel={`${shown.length} ${shown.length === 1 ? singular : noun}`} />

      <LibrarySearchRow noun={noun} value={search} onChange={setSearch} />

      <LibraryScroll>
        <LibrarySegments label="Character options" id={id} value={segment} options={OPTION_SEGMENTS} icons={SEGMENT_ICONS} onChange={setSegment} />
        {/* Conditions are core rules with one source: no Source filter. */}
        {segment !== 'conditions' && <LibraryFilterRow>
          {feats && (
            <FilterSelect aria-label="Type" short={typeFilter === '' ? 'Type' : typeFilter === 'half' ? 'Half-feat' : 'Feat'} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">All types</option>
              {FEAT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </FilterSelect>
          )}
          <FilterSelect aria-label="Source" short={shortSourceFilter(source, SCOPE_WORDS)} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All sources</option>
            {scopes.map((k) => <option key={k} value={k}>{SPELL_SCOPE_LABELS[k]}</option>)}
            <ImportedSourceOptions sources={rows.map((e) => e.from.source)} />
          </FilterSelect>
        </LibraryFilterRow>}

        <div
          key={segment}
          ref={rowsRef}
          id={libraryPanelId(id)}
          role="tabpanel"
          aria-label={OPTION_SEGMENTS.find(([v]) => v === segment)![1]}
          className="library-rows-wrap"
        >
          {loading && <p className="px-4 py-6 text-sm text-stone-gray">Loading {noun}...</p>}
          {query?.isError && <p className="px-4 py-6 text-sm text-danger-ink">{apiErrorMessage(query.error) ?? `Could not load the ${noun}.`}</p>}
          {!loading && !query?.isError && entries.length === 0 && (
            <LibraryEmpty icon={BookOpen} title={`No ${noun} yet. An administrator can import the SRD character options.`} />
          )}
          {entries.length > 0 && shown.length === 0 && <LibraryEmpty icon={BookOpen} title={`No ${noun} match.`} />}
          <ul>
            {shown.slice(0, SHOWN_MAX).map((e) => (
              <LibraryRow
                key={e.id}
                name={e.name}
                source={optionSourceOf(e)}
                line={e.line}
                expanded={openId === e.id}
                onToggle={() => setOpenId(openId === e.id ? null : e.id)}
                symbol={<OptionIcon kind={kind} name={e.name} picture={e.picture} />}
              >
                {/* Nothing to read: no details box at all (empty:hidden). */}
                {openId === e.id && <div className="library-row-details prose-notes text-xs text-ink empty:hidden">{e.text()}</div>}
                {openId === e.id && e.subraces && e.subraces.length > 0 && <SubraceList subraces={e.subraces} species={e.speciesBase} />}
              </LibraryRow>
            ))}
          </ul>
          {shown.length > SHOWN_MAX && <p className="px-4 py-2 text-xs text-ink-muted">Showing {SHOWN_MAX} of {shown.length}. Search to narrow the list.</p>}
        </div>
        {(segment === 'conditions' || sources.some((src) => src.label === 'SRD')) && (
          // The credit the SRD's CC BY 4.0 licence asks for wherever its material is shown.
          <div className="space-y-1 border-t border-moss-green/10 px-4 py-2">
            <NoticeText text={SRD_ATTRIBUTION} className="text-xs text-ink-muted" />
            <NoticeText text={SRD_MODIFIED} className="text-xs text-ink-muted" />
          </div>
        )}
      </LibraryScroll>
    </>
  );
}

/** A condition is a core rule: no source pill (Robin 14.12.); its row runs to the right edge, as the campaign's own. */
const NO_SOURCE: RowSource = { label: '', own: true };
const optionSourceOf = (e: OptionEntry): RowSource => (e.kind === 'condition' ? NO_SOURCE : optionSource(e.from));

/** An option's description and its features' texts; null texts are an imported book's, which this reader may not read. */
function OptionText({ description, featureTexts, omit }: { description: string | null; featureTexts: Record<string, string> | null; omit?: Set<string> }) {
  if (description === null) return <p className="italic text-stone-gray">Description available to the DM</p>;
  const features = Object.entries(featureTexts ?? {}).filter(([name, text]) => text.trim() !== '' && !omit?.has(name));
  if (!description.trim() && features.length === 0) return null;
  return (
    <>
      {description.trim() !== '' && <Markdown>{description}</Markdown>}
      {features.map(([name, text]) => <Markdown key={name}>{`**${name}.** ${text}`}</Markdown>)}
    </>
  );
}

/** A class's text, read when its row opens: the list holds numbers and feature names only. */
function ClassText({ campaignId, row }: { campaignId: string; row: ClassListRow }) {
  const { id } = row;
  const full = useQuery({ queryKey: ['campaign-class', campaignId, id], queryFn: () => api.getCampaignClass(campaignId, id) });
  if (full.isLoading) return <p className="text-stone-gray">Loading description...</p>;
  if (full.isError || !full.data) return <p className="text-danger-ink">{apiErrorMessage(full.error) ?? 'Could not load the class.'}</p>;
  const { subclasses } = full.data;
  return (
    <>
      <OptionText description={full.data.description} featureTexts={full.data.featureTexts ?? null} />
      {subclasses.length > 0 && <p className="text-ink-muted">Subclasses: {subclasses.map((s) => s.name).join(', ')}</p>}
    </>
  );
}

/**
 * A species' subraces under its text: a "Subraces" label, then a row each (name, then "+1 DEX · key trait", the book's pill in the species'
 * pill column). The rows share one grid (index.css, .species-subs), so the ability column is as wide as the widest and the dots stand in one
 * column. A tap opens that subrace's own texts, one at a time.
 */
function SubraceList({ subraces, species }: { subraces: Subrace[]; species?: SpeciesRow }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="species-subraces">
      <p className="species-subraces-label text-xs leading-4">Subraces</p>
      <ul className="species-subs">
        {subraces.map((r) => {
          const key = `${r.row.id}:${r.sub.name}`;
          const source = optionSource(r.row);
          // The bonuses a character of this subrace gets in all (species plus subrace); one that changes nothing says so.
          const plain = !subraceAbilities(r.sub) && !subraceKeyTrait(r.sub);
          const ability = subraceAbilities(subraceTotals(r.sub, species?.data));
          const trait = plain ? 'As the species' : subraceKeyTrait(r.sub);
          return (
            <li key={key}>
              <button type="button" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)} className="species-sub">
                <span className="species-sub-name text-base leading-5 font-bold">{r.sub.name}</span>
                <span className="species-sub-ability text-[13px] leading-[18px]">{ability}</span>
                <span className="species-sub-dot text-[13px] leading-[18px]" aria-hidden="true">{ability && trait ? '·' : ''}</span>
                <span className="species-sub-trait text-[13px] leading-[18px]">{trait}</span>
                {source.own ? <span className="sr-only">{source.label}</span> : <span className="library-row-source text-xs leading-[26px]">{source.label}</span>}
              </button>
              {open === key && <div className="species-sub-text prose-notes text-xs text-ink empty:hidden"><SubraceText r={r} /></div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A subrace's own texts: its intro under its name, then each of its traits; the book it is from decides whether this reader may read them. */
function SubraceText({ r }: { r: Subrace }) {
  const { row, sub } = r;
  if (row.description === null) return <p className="italic text-stone-gray">Description available to the DM</p>;
  const parts = [sub.name, ...(sub.traits ?? []).filter((t) => t !== sub.name)]
    .map((key) => [traitUnder(sub.name, key), row.featureTexts?.[key]?.trim() ?? ''] as const)
    .filter(([, text]) => text !== '');
  if (parts.length === 0) return null;
  return <>{parts.map(([name, text]) => <Markdown key={name}>{`**${name}.** ${text}`}</Markdown>)}</>;
}
