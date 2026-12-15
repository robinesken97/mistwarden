// Added for Mistwarden on 2026-12-15.
// ============================================
// The source-filter mock: the Library's Source filter choosing SEVERAL sources (Robin 15.12.), for the owner to approve
// before it is built (dev-only route /dev/source-filter, App.tsx, never in a production build). Built from the real
// pieces: the Spells tab's search and filter row (LibrarySearchRow, LibraryFilterRow, FilterSelect) in the Library panel's
// width, the shared Select with its opt-in `multiple`, the shared menu, the Apply effect dialog's removable chip. Nothing
// in the app changes. The numbered markers (.mk, magenta) are mock-only; the legend is under each screenshot, outside the
// page. Book names are invented (the pilot page's), other names SRD 5.1.
//   1  one or more checked in every group, for the open menu (search, groups, Clear); first, so the menu opens below it
//   2  nothing checked: "Source" (= every source)
//   3  one book: its tag
//   4  three checked, variant A: the count, a tooltip lists the names
//   5  three checked, variant B: the count, the names as removable chips under the filter row
// ============================================

import { useState } from 'react';
import { X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { LibraryFilterRow, LibrarySearchRow } from '@/components/campaign/LibraryControls';
import { FilterSelect, LibrarySortButton } from '@/components/campaign/LibraryRow';
import { CHIP } from '@/components/campaign/ApplyEffectDialog';
import { importedSourceOptions, SCOPE_WORDS, shortSourceFilter } from '@/utils/libraryRowContent';
import { FILTER_SCOPES, levelInWords, SPELL_SCOPE_LABELS } from '@/utils/spells';
import type { CampaignLibrarySource, LibraryEdition } from '@/types/librarySources';

const CAP = '[text-box:trim-both_cap_alphabetic]';

// The campaign's sources as getCampaignSources sends them: the pilot's invented books, one of them not allowed here.
const book = (tag: string, name: string, edition: LibraryEdition, allowed = true): CampaignLibrarySource => ({
  tag: `custom:${tag}`, name, edition, builtIn: false, importedAt: '2026-12-15T00:00:00.000Z', allowed, isDefault: allowed,
  counts: { creatures: 0, spells: 4, items: 0, classes: 0, subclasses: 0, species: 0, backgrounds: 0, feats: 0 },
});
const SOURCES: CampaignLibrarySource[] = [
  book('lrp', 'Lantern Rules Primer', '2014'), book('chv', 'Codex of the Hollow Vale', '2014'), book('bam', 'Bestiary of the Ashen Marsh', '2014'),
  book('cfc', 'Cinderfen Codex', '2014'), book('gwa', 'Greywater Almanac', '2014'), book('tol', 'Tome of Lanterns', '2014'),
  book('smg', 'Saltmarch Gazetteer', '2024'), book('fgt', 'Field Guide to Thornwood', '2024'), book('tdb', 'The Drowned Bell', '2024'),
  book('nkf', 'Night at Kettle Ford', '2024'), book('tnl', 'The Ninth Lantern', '2024'),
  // Not allowed in this campaign: never in the filter.
  book('rvh', 'Ruins of Varn Hollow', '2024', false),
];
const ALLOWED = SOURCES.filter((s) => s.allowed);
const TITLES = new Map(ALLOWED.map((s) => [s.tag, s.name] as const));
const BOOKS = (edition: LibraryEdition) => importedSourceOptions(ALLOWED.filter((s) => s.edition === edition).map((s) => s.tag), TITLES);
const GROUPS: Array<[string, Array<{ value: string; label: string; short: string; hint?: string }>]> = [
  ['Origin', FILTER_SCOPES.map((k) => ({ value: k, label: SPELL_SCOPE_LABELS[k], short: SCOPE_WORDS[k] }))],
  ['2014 books', BOOKS('2014').map((o) => ({ ...o, hint: o.short }))],
  ['2024 books', BOOKS('2024').map((o) => ({ ...o, hint: o.short }))],
];
const ENTRIES = GROUPS.flatMap(([, list]) => list);
const NAME = new Map(ENTRIES.map((e) => [e.value, e.label] as const));

/** The closed filter's words: "Source" for none (every source), the one pick's short word, else the count ("sources": the picks may mix origins and books). */
const closedWords = (values: string[]) => (values.length === 0 ? 'Source' : values.length === 1 ? shortSourceFilter(values[0], SCOPE_WORDS) : `${values.length} sources`);
/** Every word the closed filter may show, so it keeps one width. */
const WIDEST = ['Source', ...ENTRIES.map((e) => e.short), ...ENTRIES.slice(1).map((_, i) => `${i + 2} sources`)];

const THREE = ['campaign', 'custom:tol', 'custom:gwa'];
const EVERY_GROUP = ['srd', 'custom:tol', 'custom:gwa', 'custom:tnl'];

/** A numbered marker in the card's top right corner, clear of the sort button (mock only). */
const Marker = ({ n }: { n: number }) => (
  <span aria-hidden="true" className="mk pointer-events-none absolute right-0 top-0 z-10 grid size-4 place-items-center rounded-full bg-[rgb(232,40,200)] text-[10px] font-bold text-white">{n}</span>
);

/** The Spells tab's top: search row, then the filter row with Level, Range and the Source filter choosing several. */
function SpellsPanel({ n, initial, variant }: { n: number; initial: string[]; variant?: 'A' | 'B' }) {
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('');
  const [range, setRange] = useState('');
  const [source, setSource] = useState<string[]>(initial);
  const many = source.length > 1;
  return (
    <section data-stage={n} aria-label={`Sample ${n}`} className="relative w-full max-w-md bg-paper-white md:rounded-xl">
      <Marker n={n} />
      <LibrarySearchRow noun="spells" value={search} onChange={setSearch} lead={<LibrarySortButton sort="name" onNext={() => {}} value="level" />} />
      <div className="pb-4">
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
            widest={WIDEST}
            tip={variant === 'A' && many ? source.map((v) => NAME.get(v) ?? v).join('\n') : undefined}
            value={source}
            onChange={(e) => setSource(Array.from(e.target.selectedOptions, (o) => o.value))}
            menuLook={{ search: { label: 'Search sources', air: 12 } }}
            menuAction={source.length > 0 ? <Button variant="soft-ghost" onClick={() => setSource([])}>Clear</Button> : undefined}
          >
            {GROUPS.map(([group, list]) => (
              <optgroup key={group} label={group}>
                {list.map((o) => <option key={o.value} value={o.value} data-short={o.short} data-hint={o.hint}>{o.label}</option>)}
              </optgroup>
            ))}
          </FilterSelect>
        </LibraryFilterRow>
        {variant === 'B' && many && (
          <ul aria-label="Chosen sources" className="flex flex-wrap gap-2 px-4 pt-1">
            {source.map((v) => (
              <li key={v} className={`${CHIP} pr-1.5 pl-4`}>
                <span className={CAP}>{NAME.get(v) ?? v}</span>
                <button type="button" aria-label={`Remove ${NAME.get(v) ?? v}`} onClick={() => setSource((list) => list.filter((x) => x !== v))}
                  className="grid size-8 place-items-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default function SourceFilter() {
  return (
    <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas py-6 text-ink md:px-6">
      <h1 className="sr-only">Source filter: several sources</h1>
      <div className="grid w-full max-w-[60rem] justify-items-center gap-6 md:grid-cols-2">
        <SpellsPanel n={1} initial={EVERY_GROUP} />
        <SpellsPanel n={2} initial={[]} />
        <SpellsPanel n={3} initial={['custom:tol']} />
        <SpellsPanel n={4} initial={THREE} variant="A" />
        <SpellsPanel n={5} initial={THREE} variant="B" />
      </div>
    </main>
  );
}
