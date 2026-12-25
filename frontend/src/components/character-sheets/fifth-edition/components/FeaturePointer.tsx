/**
 * What a sheet holds back as "See Wizard in the class library." (written by
 * the level-up and the builder for an imported book): the library's text,
 * read when shown (FeatureGroups). `PointerText` is a feature's own text,
 * `OriginLink` the ghost button in an origin's header that opens the origin's description.
 * Where the reader has no right to the text it says so. A sheet in no
 * campaign keeps the plain sentence unless its page may read the instance's
 * library (InstanceLibraryContext).
 */

import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ScrollText } from 'lucide-react';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import api from '@/services/api';
import { featureText } from '@/utils/levelUp';
import { IMPORTED_SPELL_PREFIX } from '@/utils/spells';
import { cn } from '@/utils/cn';
import { CAP, HEAD_GHOST } from '../sheetStyle';
import { useLibraryReadable } from './LibraryLink';

/** What a group's header says at its right in plain words: "Feat", "Typed by hand". */
export const GROUP_NOTE = 'shrink-0 text-[13px] leading-[18px] text-ink-secondary [text-box:trim-both_cap_alphabetic]';

type Found = { text: string | null; withheld: boolean };

/** The rows of one name, an imported book's first: the sentence is only ever written for a book's row, and an SRD row of the same name is listed beside it. */
const bookFirst = <T extends { source: string }>(rows: T[]): T[] => [...rows].sort((a, b) => Number(b.source.startsWith(IMPORTED_SPELL_PREFIX)) - Number(a.source.startsWith(IMPORTED_SPELL_PREFIX)));

/** The feature's text in the library row named `owner`: a class or subclass, or a species, background or feat. A sheet in no campaign reads the instance's library (null). */
async function readText(campaignId: string | null, library: 'class library' | 'character options', owner: string, feature: string | undefined): Promise<Found | null> {
  const same = (a: string) => a.trim().toLowerCase() === owner.trim().toLowerCase();
  if (library === 'class library') {
    const list = await api.listCampaignClasses(campaignId, true);
    const cls = bookFirst(list.classes.filter((c) => same(c.name)))[0];
    const sub = bookFirst(list.subclasses.filter((s) => same(s.name)))[0];
    // A subclass of the name wins over the class of it only where there is no class of that name.
    const classId = cls?.id ?? list.classes.find((c) => sub && c.name === sub.className && c.source === sub.source)?.id ?? list.classes.find((c) => sub && c.name === sub.className)?.id;
    if (!classId) return null;
    const detail = await api.getCampaignClass(campaignId, classId);
    const row = cls ? detail : detail.subclasses.find((s) => same(s.name) && (!sub || s.source === sub.source));
    if (feature === undefined) return { text: row?.description ?? null, withheld: row?.description === null };
    const texts = row?.featureTexts;
    return { text: featureText(texts, feature) ?? null, withheld: !texts };
  }
  const options = await api.listCampaignCharacterOptions(campaignId, true);
  const feat = bookFirst(options.feats.filter((f) => same(f.name)))[0];
  if (feat) return { text: feat.description, withheld: feat.description === null };
  const row = bookFirst([...options.species, ...options.backgrounds].filter((r) => same(r.name)))[0];
  if (feature === undefined) return row ? { text: row.description, withheld: row.description === null } : null;
  return row ? { text: featureText(row.featureTexts, feature) ?? null, withheld: !row.featureTexts } : null;
}

type Pointer = { campaignId: string | null; library: 'class library' | 'character options'; owner: string; /** Undefined for the origin's own description. */ feature?: string };

function usePointerText({ campaignId, library, owner, feature }: Pointer, enabled: boolean) {
  const readable = useLibraryReadable(campaignId);
  const found = useQuery({ queryKey: ['feature-pointer', campaignId, library, owner, feature ?? null], queryFn: () => readText(campaignId, library, owner, feature), enabled: enabled && readable, staleTime: 5 * 60_000 });
  return { readable, found };
}

/** The library's text of the feature (or of the origin), under its row; the stored sentence where the sheet cannot read the library. */
export function PointerText({ sentence, ...pointer }: Pointer & { sentence: string }) {
  const { readable, found } = usePointerText(pointer, true);
  if (!readable) return <span className="text-ink-secondary">{sentence}</span>;
  return found.isLoading ? <span className="text-ink-muted">Loading...</span>
    : found.isError ? <span className="text-danger-ink">The library could not be read.</span>
      : found.data?.text ? <span className="prose-notes block"><Markdown terms>{found.data.text}</Markdown></span>
        : <span className="text-ink-muted">{found.data?.withheld ? 'The DM has not shared this text.' : 'The library has no text for this.'}</span>;
}

/**
 * A group's link to its origin's own description: a ghost button naming the kind ("Class", "Subclass"), its 44 px
 * touch area over the line, that opens the description under the group's header; the kind in plain words where the sheet cannot read the library.
 */
export function OriginLink({ open, onToggle, panelId, kind, ...pointer }: Pointer & { open: boolean; onToggle: () => void; panelId: string; /** What the chip says: "Class", "Species". */ kind: string }) {
  const readable = useLibraryReadable(pointer.campaignId);
  return readable
    ? (
      <button type="button" className={cn(HEAD_GHOST, 'text-sm text-ink-secondary pointer-coarse:text-base')} aria-expanded={open} aria-controls={panelId} aria-label={`${pointer.owner}: description in the ${pointer.library}`} onClick={onToggle}>
        <ScrollText className="-my-1 size-4" aria-hidden="true" />
        <span className={CAP}>{kind}</span>
        <ChevronDown className={cn('-my-1 size-4 transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden="true" />
      </button>
    )
    : <span className={GROUP_NOTE}>{kind}</span>;
}
