/**
 * What a sheet holds back as "See Wizard in the class library." (written by
 * the level-up and the builder for an imported book): the library's text,
 * read when shown (FeatureGroups). `PointerText` is a feature's own text,
 * `OriginLink` the info sign in an origin's header that opens the origin's description.
 * Where the reader has no right to the text it says so. A sheet in no
 * campaign keeps the plain sentence unless its page may read the instance's
 * library (InstanceLibraryContext).
 */

import { useContext } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Info } from 'lucide-react';
import Markdown from '@/components/common/Markdown';
import Tooltip from '@/components/ui/Tooltip';
import '@/styles/note-markdown.css';
import api from '@/services/api';
import { featureText, parseFeaturePointer } from '@/utils/levelUp';
import { pickedRow, rowVersions, sameName } from '@/utils/onePerName';
import { shortOf } from '@/utils/featureLines';
import { IMPORTED_SPELL_PREFIX } from '@/utils/spells';
import { cn } from '@/utils/cn';
import { baseFeatureName } from '@/utils/rules/effects';
import { HEAD_GHOST } from '../sheetStyle';
import { SheetCharacterContext, useHeldEntries, withHeld, withHeldOptions } from '@/hooks/useHeldEntries';
import type { HeldEntries } from '@/types/dmOnly';
import { useLibraryReadable } from './LibraryLink';

/** What a group's header says at its right in plain words: "Feat", "Typed by hand". */
export const GROUP_NOTE = 'shrink-0 text-[13px] leading-[18px] text-ink-secondary [text-box:trim-both_cap_alphabetic]';

export type Found = { text: string | null; withheld: boolean; /** The row's own short line of this feature. */ short?: string | null };

/** The rows of one name, an imported book's first: the sentence is only ever written for a book's row, and an SRD row of the same name is listed beside it. */
const bookFirst = <T extends { source: string }>(rows: T[]): T[] => [...rows].sort((a, b) => Number(b.source.startsWith(IMPORTED_SPELL_PREFIX)) - Number(a.source.startsWith(IMPORTED_SPELL_PREFIX)));

/** The feature's text in the library row named `owner`: a class or subclass, or a species, background or feat. A sheet in no campaign reads the instance's library (null). */
async function readText(campaignId: string | null, held: HeldEntries | undefined, library: 'class library' | 'character options', owner: string, feature: string | undefined, source: string | undefined): Promise<Found | null> {
  // The book the feature came from before any other of the name.
  const first = <T extends { source: string }>(rows: T[]): T[] => bookFirst(rows).sort((a, b) => Number(b.source === source) - Number(a.source === source));
  const same = (a: string) => sameName(a, owner);
  if (library === 'class library') {
    const listed = await api.listCampaignClasses(campaignId, true);
    const list = { classes: withHeld(listed.classes, held?.classes), subclasses: withHeld(listed.subclasses, held?.subclasses) };
    const cls = bookFirst(list.classes.filter((c) => same(c.name)))[0];
    // Without a book named, one that has the feature comes before one that does not.
    const has = (s: (typeof list.subclasses)[number]) => s.progression.features.some((f) => baseFeatureName(f.name) === baseFeatureName(feature ?? ''));
    const sub = first(list.subclasses.filter((s) => same(s.name)).sort((a, b) => Number(has(b)) - Number(has(a))))[0];
    // A subclass of the name wins over the class of it only where there is no class of that name.
    const classId = cls?.id ?? list.classes.find((c) => sub && sameName(c.name, sub.className) && c.source === sub.source)?.id ?? list.classes.find((c) => sub && sameName(c.name, sub.className))?.id;
    if (!classId) return null;
    const detail = await api.getCampaignClass(campaignId, classId);
    // Its own book's row, merged into another's or switched off in the campaign as it may be.
    const own = (book: string | undefined) => [...(detail.sameNamed ?? []), ...detail.subclasses.flatMap((r) => rowVersions(r))].find((r) => same(r.name) && r.source === book);
    const row = cls ? detail : own(source) ?? own(sub?.source) ?? pickedRow(detail.subclasses, { name: owner, source: source ?? sub?.source });
    if (feature === undefined) return { text: row?.description ?? null, withheld: row?.description === null };
    const texts = row?.featureTexts;
    return { text: featureText(texts, feature) ?? null, withheld: !texts, short: shortOf(row?.shorts, feature) };
  }
  const options = withHeldOptions(await api.listCampaignCharacterOptions(campaignId, true), held)!;
  const feat = first(options.feats.filter((f) => same(f.name)))[0];
  if (feat) return { text: feat.description, withheld: feat.description === null, short: feature === undefined ? null : shortOf(feat.shorts, feature) };
  // Several books add subspecies to one species, a row each: the one that holds the feature answers.
  const rows = first([...options.species, ...options.backgrounds].filter((r) => same(r.name)));
  // A book's text held back from this reader stays held back, also where the SRD row of the name has one.
  const row = rows[0]?.description === null ? rows[0] : (feature === undefined ? rows.find((r) => r.description) : rows.find((r) => featureText(r.featureTexts, feature))) ?? rows[0];
  if (feature === undefined) return row ? { text: row.description, withheld: row.description === null } : null;
  return row ? { text: featureText(row.featureTexts, feature) ?? null, withheld: !row.featureTexts, short: shortOf(row.shorts, feature) } : null;
}

type Pointer = { campaignId: string | null; library: 'class library' | 'character options'; owner: string; /** Undefined for the origin's own description. */ feature?: string; /** The book the feature's origin names. */ source?: string };

/** Reads a text for the sheet shown, with what it has of DM only entries beside the lists (hooks/useHeldEntries.ts); the key names the sheet only where it has such. */
function useReadText(campaignId: string | null) {
  const characterId = useContext(SheetCharacterContext);
  const held = useHeldEntries();
  const has = !!held && held.classes.length + held.subclasses.length + held.species.length + held.backgrounds.length + held.feats.length > 0;
  return {
    key: ['feature-pointer', campaignId, ...(has ? [characterId] : [])] as const,
    text: (library: 'class library' | 'character options', owner: string, feature: string | undefined, source: string | undefined) => readText(campaignId, has ? held : undefined, library, owner, feature, source),
  };
}

function usePointerText({ campaignId, library, owner, feature, source }: Pointer, enabled: boolean) {
  const readable = useLibraryReadable(campaignId);
  const read = useReadText(campaignId);
  const found = useQuery({ queryKey: [...read.key, library, owner, feature ?? null, source ?? null], queryFn: () => read.text(library, owner, feature, source), enabled: enabled && readable, staleTime: 5 * 60_000 });
  return { readable, found };
}

const WITHHELD = 'The DM has not shared this text.';
const NO_TEXT = 'The library has no text for this.';

/** What paper says for a feature: the library's answer where it is a pointer, else what the sheet stores (also where the library cannot be read). */
export function paperText(found: Found | null | undefined, stored: string): string {
  return found ? found.text || (found.withheld ? WITHHELD : NO_TEXT) : stored;
}

/** `usePointerText` for a whole sheet, as paper prints it: one answer per feature, undefined where it is no pointer or could not be read. */
export function usePointerTexts(campaignId: string | null, features: ReadonlyArray<{ name: string; description?: string; origin?: { source?: string } }>): { found: Array<Found | null | undefined>; loading: boolean } {
  const read = useReadText(campaignId);
  const readable = useLibraryReadable(campaignId);
  const pointers = features.flatMap((feature, at) => {
    const pointer = parseFeaturePointer(feature.description);
    return pointer ? [{ ...pointer, feature: feature.name, source: feature.origin?.source, at }] : [];
  });
  const results = useQueries({
    queries: pointers.map(({ library, owner, feature, source }) => ({ queryKey: [...read.key, library, owner, feature, source ?? null], queryFn: () => read.text(library, owner, feature, source), enabled: readable, staleTime: 5 * 60_000, retry: false })),
  });
  const found: Array<Found | null | undefined> = features.map(() => undefined);
  pointers.forEach(({ at }, i) => { found[at] = results[i]!.data; });
  return { found, loading: results.some((result) => result.isLoading) };
}

/**
 * The library's text of each feature `wanted` picks that a class or subclass gave, to tell the rules' own words from a player's:
 * the text the level-up and the builder write onto the sheet. Undefined for every other, and where it cannot be read.
 */
export function useOriginTexts(
  campaignId: string | null, features: ReadonlyArray<{ name: string; origin?: { kind?: string; owner?: string; source?: string } }>, wanted: (name: string) => boolean,
): { texts: Array<string | null | undefined>; loading: boolean } {
  const read = useReadText(campaignId);
  const readable = useLibraryReadable(campaignId);
  const asked = features.flatMap((feature, at) => {
    const { kind, owner, source } = feature.origin ?? {};
    return owner && (kind === 'class' || kind === 'subclass') && wanted(feature.name) ? [{ at, owner, source, feature: feature.name }] : [];
  });
  const results = useQueries({
    queries: asked.map(({ owner, feature, source }) => ({ queryKey: [...read.key, 'class library', owner, feature, source ?? null], queryFn: () => read.text('class library', owner, feature, source), enabled: readable, staleTime: 5 * 60_000, retry: false })),
  });
  const texts: Array<string | null | undefined> = features.map(() => undefined);
  asked.forEach(({ at }, i) => { texts[at] = results[i]!.data?.text; });
  return { texts, loading: results.some((result) => result.isLoading) };
}

/** The library's text of the feature (or of the origin), under its row; the stored sentence where the sheet cannot read the library. */
export function PointerText({ sentence, ...pointer }: Pointer & { sentence: string }) {
  const { readable, found } = usePointerText(pointer, true);
  if (!readable) return <span className="text-ink-secondary">{sentence}</span>;
  return found.isLoading ? <span className="text-ink-muted">Loading.</span>
    : found.isError ? <span className="text-danger-ink">The library could not be read.</span>
      : found.data?.text ? <span className="prose-notes block"><Markdown terms>{found.data.text}</Markdown></span>
        : <span className="text-ink-muted">{found.data?.withheld ? WITHHELD : NO_TEXT}</span>;
}

/** The chevron right after a group head's word that opens and shuts what the head has: its 44 px touch area hangs over the line. */
export function HeadToggle({ open, onToggle, panelId, label }: { open: boolean; onToggle: () => void; panelId: string; label: string }) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <button type="button" className={cn(HEAD_GHOST, 'text-ink-muted')} aria-expanded={open} aria-controls={open ? panelId : undefined} aria-label={label} onClick={onToggle}>
      {/* As FoldHead's: its drawing stands 6 px from the word (the head's gap is 8) and 12 from the line. */}
      <Chevron strokeWidth={2.75} className={cn('size-3.5', open ? '-ml-[.34375rem] -mr-[.21875rem]' : '-ml-[.453125rem] -mr-[.28125rem]')} aria-hidden="true" />
    </button>
  );
}

/** A group's info sign (the one of "About Mistwarden") that opens its origin's own text under the head, no chevron: the rows below stay as they are. None where the sheet cannot read the library. */
export function OriginLink({ open, onToggle, panelId, ...pointer }: Pointer & { open: boolean; onToggle: () => void; panelId: string }) {
  return useLibraryReadable(pointer.campaignId) ? (
    <Tooltip content={`About ${pointer.owner}.`}>
      <button type="button" className={cn(HEAD_GHOST, open ? 'text-brand-ink' : 'text-ink-muted')} aria-expanded={open} aria-controls={open ? panelId : undefined} aria-label={`${pointer.owner}: description in the ${pointer.library}`} onClick={onToggle}>
        {/* Its drawing stands 6 px from the word and 12 from the line, as the chevron's. */}
        <Info className="-my-1 -ml-[.16667rem] -mr-[.04167rem] size-4" aria-hidden="true" />
      </button>
    </Tooltip>
  ) : null;
}
