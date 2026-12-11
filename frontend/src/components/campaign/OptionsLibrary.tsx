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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/utils/cn';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/ChoiceSegments';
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
  CLASS_ICON_KEYS, SCOPE_WORDS, classSymbol, featType, optionSource, optionSymbol, partsLine, shortSourceFilter,
  type OptionKind, type RowLine, type RowSource, type RowType,
} from '@/utils/libraryRowContent';
import type { CharacterOptions, FeatRow } from '@/types/characterOptions';
import type { ClassListRow } from '@/types/classes';
import LibraryRow, { FilterSelect, ImportedSourceOptions, useLibraryColumns } from './LibraryRow';
import { SymbolDisc } from './TokenSymbol';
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

const CASTERS = { full: 'Full caster', half: 'Half caster', third: 'Third caster', pact: 'Pact caster', none: '' } as const;
const FEAT_TYPES = [['feat', 'Feat'], ['half', 'Half-feat']] as const;

/** One listed option, as a row draws it; `text` is made only while the row is open. */
export interface OptionEntry {
  id: string;
  name: string;
  /** Where it comes from; none (the SRD's own conditions) is drawn as the SRD. */
  from: { source: string; campaignId: string | null };
  line: RowLine;
  type: RowType | null;
  symbol: { src: string; ring: string };
  halfFeat?: boolean;
  /** False where this reader may not read the row's text (an imported book's); it then yields to a readable SRD row of its name. */
  readable: boolean;
  text: () => ReactNode;
}

const list = (items: string[] | undefined) => (items ?? []).join(', ');
const isHalfFeat = (f: FeatRow) => !!f.data.abilityBonus;

/** Rows for a segment from what the routes sent. */
export function optionEntries(segment: OptionSegment, options: CharacterOptions | undefined, classes: ClassListRow[] | undefined, campaignId: string, readsImported = true): OptionEntry[] {
  const kind = NOUNS[segment].kind;
  switch (segment) {
    case 'species':
      return (options?.species ?? []).map((r) => ({
        id: r.id, name: r.name, from: r, type: null, symbol: optionSymbol(kind), readable: r.description !== null,
        line: partsLine(r.data.size, r.data.speed ? `${r.data.speed} ft` : ''),
        text: () => <OptionText description={r.description} featureTexts={r.featureTexts} />,
      }));
    case 'backgrounds':
      return (options?.backgrounds ?? []).map((r) => {
        const choices = r.data.skillChoices;
        const skills = list(r.data.skills) || (choices ? `${choices.count} ${choices.count === 1 ? 'skill' : 'skills'}` : '');
        return {
          id: r.id, name: r.name, from: r, type: null, symbol: optionSymbol(kind), readable: r.description !== null, line: partsLine(skills),
          text: () => <OptionText description={r.description} featureTexts={r.featureTexts} />,
        };
      });
    case 'feats':
      return (options?.feats ?? []).map((r) => {
        const half = isHalfFeat(r);
        return {
          id: r.id, name: r.name, from: r, type: featType(half), halfFeat: half, readable: r.description !== null, symbol: optionSymbol(kind, half), line: partsLine(r.data.prerequisite),
          text: () => <OptionText description={r.description} featureTexts={r.featureTexts} />,
        };
      });
    case 'classes':
      return (classes ?? []).map((r) => ({
        id: r.id, name: r.name, from: r, type: null, symbol: classSymbol(r), readable: readsImported || !r.source.startsWith('custom:'),
        line: partsLine(`d${r.progression.hitDie} hit die`, r.progression.savingThrows.map((a) => a.charAt(0).toUpperCase() + a.slice(1, 3).toLowerCase()).join(' · '), CASTERS[r.progression.casterKind]),
        text: () => <ClassText campaignId={campaignId} row={r} />,
      }));
    case 'conditions':
      return FIFTH_EDITION_CONDITIONS.map((name) => ({
        id: name, name, from: { source: 'srd', campaignId: null }, type: null, symbol: optionSymbol(kind), readable: true,
        line: partsLine(CONDITION_TEXTS[name]?.summary),
        text: () => <Markdown>{CONDITION_TEXTS[name]?.text ?? ''}</Markdown>,
      }));
  }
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

  const entries = useMemo(
    () => optionEntries(segment, optionsQuery.data, classesQuery.data?.classes, campaignId ?? '', readsImported),
    [segment, optionsQuery.data, classesQuery.data, campaignId, readsImported],
  );
  const shown = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    const keep = new Set(preferNonSrd(entries.map((e) => ({ id: e.id, name: e.name, source: e.from.source, unreadable: !e.readable })), source).map((e) => e.id));
    return entries.filter((e) =>
      keep.has(e.id) &&
      (!wanted || e.name.toLowerCase().includes(wanted))
      && (source === '' || spellScope(e.from) === source || e.from.source === source)
      && (typeFilter === '' || (typeFilter === 'half') === !!e.halfFeat));
  }, [entries, search, source, typeFilter]);

  const scopes = FILTER_SCOPES.filter((k) => entries.some((e) => spellScope(e.from) === k));
  const sources = entries.map(optionSourceOf);
  const typed = segment === 'feats';
  // Every value the columns may show, so a search leaves them where they are.
  const fixed = Math.max(0, ...entries.map((e) => e.line.facts.length));
  const rowsRef = useLibraryColumns<HTMLDivElement>({
    line2: Array.from({ length: fixed }, (_, i) => [...new Set(entries.map((e) => (i === 0 ? e.line.value : e.line.facts[i - 1] ?? '')))]),
    types: typed ? FEAT_TYPES.map(([, label]) => label) : undefined,
    sources: [...new Set(sources.filter((src) => !src.own).map((src) => src.label))],
  });
  const { noun, singular } = NOUNS[segment];
  const loading = query?.isLoading ?? false;

  return (
    <>
      <SlideOverHeader title="Character Options" count={shown.length} countLabel={`${shown.length} ${shown.length === 1 ? singular : noun}`} />

      <LibrarySearchRow noun={noun} value={search} onChange={setSearch} />

      <LibraryScroll>
        <LibrarySegments label="Character options" id={id} value={segment} options={OPTION_SEGMENTS} onChange={setSegment} />
        <LibraryFilterRow>
          {typed && (
            <FilterSelect aria-label="Type" short={typeFilter === '' ? 'Type' : typeFilter === 'half' ? 'Half-feat' : 'Feat'} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">All types</option>
              {FEAT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </FilterSelect>
          )}
          <FilterSelect aria-label="Source" short={shortSourceFilter(source, SCOPE_WORDS)} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All sources</option>
            {scopes.map((k) => <option key={k} value={k}>{SPELL_SCOPE_LABELS[k]}</option>)}
            <ImportedSourceOptions sources={entries.map((e) => e.from.source)} />
          </FilterSelect>
        </LibraryFilterRow>

        <div
          key={segment}
          ref={rowsRef}
          id={libraryPanelId(id)}
          role="tabpanel"
          aria-label={OPTION_SEGMENTS.find(([v]) => v === segment)![1]}
          className={`library-rows-wrap border-t border-moss-green/10 ${typed ? 'library-rows-typed' : ''}`}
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
                type={e.type}
                line={e.line}
                expanded={openId === e.id}
                onToggle={() => setOpenId(openId === e.id ? null : e.id)}
                symbol={<SymbolDisc {...e.symbol} className="size-10" />}
              >
                {openId === e.id && <div className="space-y-2 pb-3 pl-[68px] pr-4 text-sm"><div className="prose-notes text-xs text-ink">{e.text()}</div></div>}
              </LibraryRow>
            ))}
          </ul>
          {shown.length > SHOWN_MAX && <p className="px-4 py-2 text-xs text-ink-muted">Showing {SHOWN_MAX} of {shown.length}. Search to narrow the list.</p>}
        </div>
        {sources.some((src) => src.label === 'SRD') && (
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

const optionSourceOf = (e: OptionEntry): RowSource => optionSource(e.from);

/** An option's description and its features' texts; null texts are an imported book's, which this reader may not read. */
function OptionText({ description, featureTexts }: { description: string | null; featureTexts: Record<string, string> | null }) {
  if (description === null) return <p className="italic text-stone-gray">Description available to the GM</p>;
  const features = Object.entries(featureTexts ?? {}).filter(([, text]) => text.trim() !== '');
  if (!description.trim() && features.length === 0) return <p className="italic text-stone-gray">No description.</p>;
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
      <ClassIconPicker campaignId={campaignId} row={row} />
    </>
  );
}

/** An administrator's pick of a class's symbol: "Auto" (the name's own), or one of the class symbols; saved at once. */
function ClassIconPicker({ campaignId, row }: { campaignId: string; row: ClassListRow }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (icon: string | null) => api.setClassIcon(row.id, icon),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ['campaign-classes', campaignId] }),
      queryClient.invalidateQueries({ queryKey: ['campaign-class', campaignId, row.id] }),
    ]),
    onError: (e) => setError(apiErrorMessage(e) ?? 'Could not save the icon.'),
  });
  if (user?.platformRole !== 'ADMIN') return null;
  const current = row.icon && (CLASS_ICON_KEYS as readonly string[]).includes(row.icon) ? row.icon : null;
  const pill = 'flex size-8 pointer-coarse:size-11 items-center justify-center rounded-lg text-xs transition-[color,background-color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60';
  const choose = (icon: string | null) => { setError(null); save.mutate(icon); };
  return (
    <div className="pt-2">
      <div id={`icon-${row.id}`} className="mb-1 text-xs font-medium text-ink-muted">Icon</div>
      <div role="radiogroup" aria-labelledby={`icon-${row.id}`} className="flex flex-wrap gap-1">
        <button type="button" role="radio" aria-checked={current === null} disabled={save.isPending} onClick={() => choose(null)} className={cn(pill, current === null ? SEGMENT_ON : SEGMENT_OFF)}>Auto</button>
        {CLASS_ICON_KEYS.map((key) => (
          <button key={key} type="button" role="radio" aria-checked={current === key} aria-label={key} disabled={save.isPending} onClick={() => choose(key)} className={cn(pill, current === key ? SEGMENT_ON : SEGMENT_OFF)}>
            <SymbolDisc {...classSymbol({ name: '', icon: key })} className="size-6" />
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-1 text-danger-ink">{error}</p>}
    </div>
  );
}
