/**
 * What a sheet holds back as "See Wizard in the class library." (written by
 * the level-up and the builder for an imported book): the library's text,
 * read when shown (FeatureGroups). `PointerText` is a feature's own text,
 * `OriginLink` an origin's header name that opens the origin's description.
 * Where the reader has no right to the text it says so. A sheet in no
 * campaign keeps the plain sentence unless its page may read the instance's
 * library (InstanceLibraryContext).
 */

import { useQuery } from '@tanstack/react-query';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import api from '@/services/api';
import { featureText } from '@/utils/levelUp';
import { IMPORTED_SPELL_PREFIX } from '@/utils/spells';
import { useLibraryReadable } from './LibraryLink';

const LINK = "relative cursor-pointer font-bold leading-none text-(--sheet-accent) underline decoration-dotted underline-offset-2 hover:decoration-solid pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:content-[''] focus-visible:outline-2 focus-visible:outline-(--sheet-accent)";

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
      : found.data?.text ? <span className="prose-notes block"><Markdown>{found.data.text}</Markdown></span>
        : <span className="text-ink-muted">{found.data?.withheld ? 'The GM has not shared this text.' : 'The library has no text for this.'}</span>;
}

/** A group's origin name: a link that opens the origin's own description under it; plain text where the sheet cannot read the library. */
export function OriginLink({ open, onToggle, panelId, label, ...pointer }: Pointer & { open: boolean; onToggle: () => void; panelId: string; /** What the link says; the owner's name without it. */ label?: string }) {
  const readable = useLibraryReadable(pointer.campaignId);
  return readable
    ? <button type="button" className={LINK} aria-expanded={open} aria-controls={panelId} aria-label={`${pointer.owner}: description in the ${pointer.library}`} onClick={onToggle}>{label ?? pointer.owner}</button>
    : <span className="font-bold text-(--sheet-accent)">{label ?? pointer.owner}</span>;
}
