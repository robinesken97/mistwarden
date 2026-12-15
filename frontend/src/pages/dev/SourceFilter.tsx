// Added for Mistwarden on 2026-12-15.
// ============================================
// The source-filter mock: the Library's Source filter choosing SEVERAL sources (Robin 15.12.), for the owner to approve
// before it is built (dev-only route /dev/source-filter, App.tsx, never in a production build). Built from the real
// pieces: the Spells tab's search and filter row (LibrarySearchRow, LibraryFilterRow, FilterSelect) in the Library panel's
// width, the shared Select with its opt-in `multiple`, the shared menu (the pilot's round-2 look plus the one 12 px inset,
// right-aligned to its trigger), the Spells tab's rows (LibraryRow, SpellDetails). Nothing in the app changes.
// The numbered markers (.mk, magenta) are mock-only; the legend is under each screenshot, outside the page. Book names are
// invented, other names SRD 5.1.
//   1  one or more checked in every group, for the open menu; first, so the menu opens below it
//   2  nothing checked: "Source" (= All sources)
//   3  one book: its tag
//   4  all 20 checked and Range = Ranged: "Source 20", the widest row
//   5  the list: a row opened (the book's full title as its last line); no source pill (Robin 15.12.: none in any tab)
// ============================================

import { Fragment, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LibraryFilterRow, LibrarySearchRow } from '@/components/campaign/LibraryControls';
import LibraryRow, { FilterSelect, LibrarySortButton, useLibraryColumns } from '@/components/campaign/LibraryRow';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { importedSourceOptions, LEVEL_WORDS, SCHOOL_WORDS, SCOPE_WORDS, shortSourceFilter, spellLine, spellSource, spellSymbol, spellType, withAllSources } from '@/utils/libraryRowContent';
import { FILTER_SCOPES, levelInWords, SPELL_SCOPE_LABELS, spellRangeKind, spellScope } from '@/utils/spells';
import type { CampaignLibrarySource, LibraryEdition } from '@/types/librarySources';
import type { SpellSummary } from '@/types/spells';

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
/** The opened row names its book in full (the SRD and the server too). */
const TITLE = (s: SpellSummary) => (s.source === 'srd' ? 'System Reference Document 5.1' : TITLES.get(s.source) ?? 'Server');

/** The closed filter's words: "Source" for none (All sources), the one pick's short word, else "Source" and the count. */
const closedWords = (values: string[]) => (values.length === 0 ? 'Source' : values.length === 1 ? shortSourceFilter(values[0], SCOPE_WORDS) : `Source ${values.length}`);

// A group's head is a row of its own (Robin 15.12.): it checks or clears its whole group, and is checked while all of it is.
const headOf = (group: string) => `group:${group}`;
const fullGroups = (values: string[]) => GROUPS.filter(([, list]) => list.every((o) => values.includes(o.value))).map(([group]) => headOf(group));
/** The picks after the menu changed `prev` (its full groups' heads checked) into `next`: a head that changed takes its group along. */
function afterMenu(prev: string[], next: string[]): string[] {
  const picks = withAllSources(prev, next.filter((v) => !v.startsWith('group:')));
  const heads = fullGroups(prev);
  const changed = GROUPS.find(([group]) => next.includes(headOf(group)) !== heads.includes(headOf(group)));
  if (!changed) return picks;
  const values = changed[1].map((o) => o.value);
  const rest = picks.filter((v) => !values.includes(v));
  return next.includes(headOf(changed[0])) ? [...rest, ...values] : rest;
}

const pick = (...tags: string[]) => tags.map((t) => (t.includes(':') || FILTER_SCOPES.includes(t as never) ? t : `custom:${t}`));
const EVERY_GROUP = pick('srd', 'tol', 'gwa', 'tnl');
const ALL = ENTRIES.map((e) => e.value);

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
  });
  return (
    <div ref={ref} className="library-rows-typed library-rows-nosource">
      <ul>
        {spells.map((s) => (
          <LibraryRow key={s.id} name={s.name} source={{ ...spellSource(s), own: true }} type={spellType(s.school)} line={spellLine(s)}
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
function SpellsPanel({ n, initial, ranged = false, rows, open }: { n: number; initial: string[]; ranged?: boolean; rows?: boolean; open?: string }) {
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('');
  const [range, setRange] = useState(ranged ? 'ranged' : '');
  const [source, setSource] = useState<string[]>(initial);
  return (
    <section data-stage={n} aria-label={`Sample ${n}`} className="relative w-full max-w-md bg-paper-white md:rounded-xl">
      <Marker n={n} />
      <LibrarySearchRow noun="spells" value={search} onChange={setSearch} lead={<LibrarySortButton sort="name" onNext={() => {}} value="level" />} />
      <div className={rows ? undefined : 'pb-4'}>
        <LibraryFilterRow lines>
          <FilterSelect aria-label="Level" widest="Cantrip" short={level === '' ? 'Level' : level === '0' ? 'Cantrip' : `Lv ${level}`} value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">All levels</option>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
          </FilterSelect>
          <FilterSelect aria-label="Range" widest="Ranged" short={range === '' ? 'Range' : range === 'touch' ? 'Touch' : 'Ranged'} value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="">All ranges</option>
            <option value="touch">Touch</option>
            <option value="ranged">Ranged</option>
          </FilterSelect>
          <FilterSelect
            aria-label="Source"
            widest={`Source ${ENTRIES.length}`}
            multiple
            short={closedWords(source)}
            // Nothing picked: the first row, All sources, is the one checked.
            value={source.length === 0 ? [''] : [...source, ...fullGroups(source)]}
            onChange={(e) => { const next = Array.from(e.target.selectedOptions, (o) => o.value); setSource((prev) => afterMenu(prev, next)); }}
            menuLook={{ compact: true, apart: true, inset: 12, align: 'end', search: { label: 'Search sources', air: 12 } }}
          >
            <option value="">All sources</option>
            {GROUPS.map(([group, list]) => (
              <Fragment key={group}>
                <option value={headOf(group)} data-head="">{group}</option>
                {list.map((o) => <option key={o.value} value={o.value} data-short={o.short}>{o.label}</option>)}
              </Fragment>
            ))}
          </FilterSelect>
        </LibraryFilterRow>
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
      {/* Two columns only where a card keeps the Library panel's 448 px (at 820 two columns made it 374 px, narrower than the panel). */}
      <div className="grid w-full max-w-[60rem] justify-items-center gap-6 lg:grid-cols-2">
        <SpellsPanel n={1} initial={EVERY_GROUP} />
        <SpellsPanel n={2} initial={[]} />
        <SpellsPanel n={3} initial={pick('tol')} />
        <SpellsPanel n={4} initial={ALL} ranged />
        <SpellsPanel n={5} initial={[]} rows open="li" />
      </div>
    </main>
  );
}
