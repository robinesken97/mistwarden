// Added for Mistwarden on 2026-12-15.
// ============================================
// The source-filter mock: the Library's Source filter choosing SEVERAL sources (Robin 15.12.), for the owner to approve
// before it is built (dev-only route /dev/source-filter, App.tsx, never in a production build). Built from the real
// pieces: the Spells tab's search and filter row (LibrarySearchRow, LibraryFilterRow, FilterSelect) in the Library panel's
// width, the shared Select with its opt-in `multiple`, the shared menu (the pilot's round-2 look plus the one 12 px inset),
// the Apply effect dialog's removable chip, the Spells tab's rows (LibraryRow, SpellDetails). Nothing in the app changes.
// The numbered markers (.mk, magenta) are mock-only; the legend is under each screenshot, outside the page. Book names are
// invented, other names SRD 5.1.
//   1  one or more checked in every group, for the open menu; first, so the menu opens below it
//   2  nothing checked: "Source" (= All sources)
//   3  one book: its tag
//   4  twelve checked (not all) and Range = Ranged, variant A: the count, a tooltip lists the names
//   5  fourteen checked and Range = Ranged, variant B: the count, the tags as removable chips, then the list
//   6  the list: a row opened (the book's full title as its last line), a tooltip on a source pill
// ============================================

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { LibraryFilterRow, LibrarySearchRow } from '@/components/campaign/LibraryControls';
import LibraryRow, { FilterSelect, LibrarySortButton, useLibraryColumns } from '@/components/campaign/LibraryRow';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { CHIP } from '@/components/campaign/ApplyEffectDialog';
import { importedSourceOptions, LEVEL_WORDS, SCHOOL_WORDS, SCOPE_WORDS, shortSourceFilter, spellLine, spellSource, spellSymbol, spellType, withAllSources } from '@/utils/libraryRowContent';
import { FILTER_SCOPES, levelInWords, SPELL_SCOPE_LABELS, spellRangeKind, spellScope } from '@/utils/spells';
import type { CampaignLibrarySource, LibraryEdition } from '@/types/librarySources';
import type { SpellSummary } from '@/types/spells';

const CAP = '[text-box:trim-both_cap_alphabetic]';
const CAMPAIGN = 'dev-source-filter';

// The campaign's sources as getCampaignSources sends them: invented books, one of them not allowed here. 3 origins + 17 books = 20 sources.
const book = (tag: string, name: string, edition: LibraryEdition, allowed = true): CampaignLibrarySource => ({
  tag: `custom:${tag}`, name, edition, builtIn: false, importedAt: '2026-12-15T00:00:00.000Z', allowed, isDefault: allowed,
  counts: { creatures: 0, spells: 4, items: 0, classes: 0, subclasses: 0, species: 0, backgrounds: 0, feats: 0 },
});
const SOURCES: CampaignLibrarySource[] = [
  book('lrp', 'Lantern Rules Primer', '2014'), book('chv', 'Codex of the Hollow Vale', '2014'), book('bam', 'Bestiary of the Ashen Marsh', '2014'),
  book('cfc', 'Cinderfen Codex', '2014'), book('gwa', 'Greywater Almanac', '2014'), book('tol', 'Tome of Lanterns', '2014'),
  book('efg', 'Emberfall Grimoire', '2014'), book('hsl', 'Hearthstone Lexicon', '2014'), book('mgc', 'Mossgate Chronicle', '2014'),
  book('smg', 'Saltmarch Gazetteer', '2024'), book('fgt', 'Field Guide to Thornwood', '2024'), book('tdb', 'The Drowned Bell', '2024'),
  book('nkf', 'Night at Kettle Ford', '2024'), book('tnl', 'The Ninth Lantern', '2024'), book('wca', 'Wyrmcoil Atlas', '2024'),
  book('stc', 'Sable Tide Compendium', '2024'), book('ibt', 'Ironbrook Treatise', '2024'),
  // Not allowed in this campaign: never in the filter.
  book('rvh', 'Ruins of Varn Hollow', '2024', false),
];
const ALLOWED = SOURCES.filter((s) => s.allowed);
const TITLES = new Map(ALLOWED.map((s) => [s.tag, s.name] as const));
const BOOKS = (edition: LibraryEdition) => importedSourceOptions(ALLOWED.filter((s) => s.edition === edition).map((s) => s.tag), TITLES);
// Titles only in the menu (Robin 15.12.); the tag stays the closed word and the search still finds it (data-short).
const GROUPS: Array<[string, Array<{ value: string; label: string; short: string }>]> = [
  ['Origin', FILTER_SCOPES.map((k) => ({ value: k, label: SPELL_SCOPE_LABELS[k], short: SCOPE_WORDS[k] }))],
  ['2014 books', BOOKS('2014')],
  ['2024 books', BOOKS('2024')],
];
const ENTRIES = GROUPS.flatMap(([, list]) => list);
const NAME = new Map(ENTRIES.map((e) => [e.value, e.label] as const));
const SHORT = new Map(ENTRIES.map((e) => [e.value, e.short] as const));
/** A row's source pill names the book in full in its tooltip (the SRD and the server too). */
const TITLE = (s: SpellSummary) => (s.source === 'srd' ? 'System Reference Document 5.1' : TITLES.get(s.source) ?? 'Server');

/** The closed filter's words: "Source" for none (All sources), the one pick's short word, else "Source" and the count. */
const closedWords = (values: string[]) => (values.length === 0 ? 'Source' : values.length === 1 ? shortSourceFilter(values[0], SCOPE_WORDS) : `Source ${values.length}`);

const pick = (...tags: string[]) => tags.map((t) => (t.includes(':') || FILTER_SCOPES.includes(t as never) ? t : `custom:${t}`));
const EVERY_GROUP = pick('srd', 'tol', 'gwa', 'tnl');
const TWELVE = pick('campaign', 'srd', 'lrp', 'chv', 'bam', 'cfc', 'gwa', 'tol', 'smg', 'fgt', 'tdb', 'tnl');
const FOURTEEN = [...TWELVE, ...pick('efg', 'wca')];

// Spells for the rows (SRD names, the books invented): what a pick filters.
const spell = (id: string, name: string, level: number, school: string, range: string, source: string): SpellSummary => ({
  id, name, source, gameSystem: null, campaignId: null, level, school, castingTime: '1 action', range, components: 'V, S', duration: 'Instantaneous',
  concentration: false, ritual: false, area: null, element: null, updatedAt: '2026-12-15T00:00:00.000Z',
} as unknown as SpellSummary);
const SPELLS: SpellSummary[] = [
  spell('fb', 'Fire Bolt', 0, 'evocation', '120 feet', 'srd'), spell('li', 'Light', 0, 'evocation', 'Touch', 'custom:tol'),
  spell('mm', 'Magic Missile', 1, 'evocation', '120 feet', 'custom:gwa'), spell('sl', 'Sleep', 1, 'enchantment', '90 feet', 'custom:tol'),
  spell('sh', 'Shield', 1, 'abjuration', 'Self', 'custom:mgc'),
];
/** The rows the filters leave, as SpellLibrary filters (source: any pick; range: its kind). */
const shownSpells = (values: string[], range: string) => SPELLS.filter((s) =>
  (values.length === 0 || values.includes(s.source) || values.includes(spellScope(s))) && (range === '' || spellRangeKind(s.range) === range));

/** A numbered marker in the card's top right corner, clear of the sort button (mock only). */
const Marker = ({ n }: { n: number }) => (
  <span aria-hidden="true" className="mk pointer-events-none absolute right-0 top-0 z-10 grid size-4 place-items-center rounded-full bg-[rgb(232,40,200)] text-[10px] font-bold text-white">{n}</span>
);

/** The Spells tab's rows, as SpellLibrary draws them: the columns measured, a row opened with its details. */
function Rows({ spells, open }: { spells: SpellSummary[]; open?: string }) {
  const [openId, setOpenId] = useState(open ?? null);
  const ref = useLibraryColumns<HTMLDivElement>({
    line2: [LEVEL_WORDS],
    types: SCHOOL_WORDS,
    sources: [...new Set(SPELLS.map(spellSource).filter((src) => !src.own).map((src) => src.label))],
  });
  return (
    <div ref={ref} className="library-rows-typed">
      <ul>
        {spells.map((s) => (
          <LibraryRow key={s.id} name={s.name} source={spellSource(s)} sourceTitle={TITLE(s)} type={spellType(s.school)} line={spellLine(s)}
            expanded={openId === s.id} onToggle={() => setOpenId(openId === s.id ? null : s.id)}
            symbol={<SymbolDisc {...spellSymbol(s.school)} className="size-10" />}>
            {openId === s.id && <SpellDetails campaignId={CAMPAIGN} spell={s} sourceTitle={TITLE(s)} />}
          </LibraryRow>
        ))}
      </ul>
    </div>
  );
}

/** The Spells tab's top: search row, then the filter row with Level, Range and the Source filter choosing several. */
function SpellsPanel({ n, initial, ranged = false, variant, rows, open }: { n: number; initial: string[]; ranged?: boolean; variant?: 'A' | 'B'; rows?: boolean; open?: string }) {
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('');
  const [range, setRange] = useState(ranged ? 'ranged' : '');
  const [source, setSource] = useState<string[]>(initial);
  const many = source.length > 1;
  return (
    <section data-stage={n} aria-label={`Sample ${n}`} className="relative w-full max-w-md bg-paper-white md:rounded-xl">
      <Marker n={n} />
      <LibrarySearchRow noun="spells" value={search} onChange={setSearch} lead={<LibrarySortButton sort="name" onNext={() => {}} value="level" />} />
      <div className={rows ? undefined : 'pb-4'}>
        <LibraryFilterRow>
          <FilterSelect aria-label="Level" short={level === '' ? 'Level' : level === '0' ? 'Cantrip' : `Lv ${level}`} value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">All levels</option>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
          </FilterSelect>
          <FilterSelect aria-label="Range" short={range === '' ? 'Range' : range === 'touch' ? 'Touch' : 'Ranged'} value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="">All ranges</option>
            <option value="touch">Touch</option>
            <option value="ranged">Ranged</option>
          </FilterSelect>
          <FilterSelect
            aria-label="Source"
            multiple
            short={closedWords(source)}
            tip={variant === 'A' && many ? source.map((v) => NAME.get(v) ?? v).join('\n') : undefined}
            // Nothing picked: the first row, All sources, is the one checked.
            value={source.length === 0 ? [''] : source}
            onChange={(e) => { const next = Array.from(e.target.selectedOptions, (o) => o.value); setSource((prev) => withAllSources(prev, next)); }}
            menuLook={{ compact: true, apart: true, subGap: 16, inset: 12, search: { label: 'Search sources', air: 12 } }}
          >
            <option value="">All sources</option>
            {GROUPS.map(([group, list]) => (
              <optgroup key={group} label={group}>
                {list.map((o) => <option key={o.value} value={o.value} data-short={o.short}>{o.label}</option>)}
              </optgroup>
            ))}
          </FilterSelect>
        </LibraryFilterRow>
        {variant === 'B' && many && (
          <ul aria-label="Chosen sources" className="flex flex-wrap gap-2 px-4 pt-1 pb-4">
            {source.map((v) => (
              <li key={v} className={`${CHIP} pr-1.5 pl-4`}>
                <span className={CAP}>{SHORT.get(v) ?? v}</span>
                <button type="button" aria-label={`Remove ${NAME.get(v) ?? v}`} onClick={() => setSource((list) => list.filter((x) => x !== v))}
                  className="grid size-8 place-items-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {rows && <Rows spells={shownSpells(source, range).slice(0, 3)} open={open} />}
    </section>
  );
}

export default function SourceFilter() {
  const client = useQueryClient();
  // The opened row's description, answered from the sample (no server on a dev page).
  useState(() => SPELLS.forEach((s) => client.setQueryData(['campaign-spell', CAMPAIGN, s.id], { ...s, description: 'A mote of light hangs where you point: bright light in a 20-foot radius.' })));
  return (
    <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas py-6 text-ink md:px-6">
      <h1 className="sr-only">Source filter: several sources</h1>
      <div className="grid w-full max-w-[60rem] justify-items-center gap-6 md:grid-cols-2">
        <SpellsPanel n={1} initial={EVERY_GROUP} />
        <SpellsPanel n={2} initial={[]} />
        <SpellsPanel n={3} initial={pick('tol')} />
        <SpellsPanel n={4} initial={TWELVE} ranged variant="A" />
        <SpellsPanel n={5} initial={FOURTEEN} ranged variant="B" rows />
        <SpellsPanel n={6} initial={[]} rows open="li" />
      </div>
    </main>
  );
}
