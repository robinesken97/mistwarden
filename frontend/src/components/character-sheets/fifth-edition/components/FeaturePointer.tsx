/**
 * A feature whose text the sheet holds back ("See School of Evocation in the
 * class library.", written by the level-up and the builder for an imported
 * book): the row's name is a link that opens the library's text under it,
 * read when opened. Where the reader has no right to the text (a player, with
 * the campaign's player-text switch off) it says so. A sheet in no campaign
 * keeps the plain sentence unless its page may read the instance's library
 * (InstanceLibraryContext).
 */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import api from '@/services/api';
import { featureText } from '@/utils/levelUp';
import { IMPORTED_SPELL_PREFIX } from '@/utils/spells';
import { useLibraryReadable } from './LibraryLink';
import { cn } from '@/utils/cn';

const LINK = "relative cursor-pointer leading-none text-(--sheet-accent) underline decoration-dotted underline-offset-2 hover:decoration-solid pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:content-[''] focus-visible:outline-2 focus-visible:outline-(--sheet-accent)";

type Found = { text: string | null; withheld: boolean };

/** The rows of one name, an imported book's first: the sentence is only ever written for a book's row, and an SRD row of the same name is listed beside it. */
const bookFirst = <T extends { source: string }>(rows: T[]): T[] => [...rows].sort((a, b) => Number(b.source.startsWith(IMPORTED_SPELL_PREFIX)) - Number(a.source.startsWith(IMPORTED_SPELL_PREFIX)));

/** The feature's text in the library row named `owner`: a class or subclass, or a species, background or feat. A sheet in no campaign reads the instance's library (null). */
async function readText(campaignId: string | null, library: 'class library' | 'character options', owner: string, feature: string): Promise<Found | null> {
  const same = (a: string) => a.trim().toLowerCase() === owner.trim().toLowerCase();
  if (library === 'class library') {
    const list = await api.listCampaignClasses(campaignId, true);
    const cls = bookFirst(list.classes.filter((c) => same(c.name)))[0];
    const sub = bookFirst(list.subclasses.filter((s) => same(s.name)))[0];
    // A subclass of the name wins over the class of it only where there is no class of that name.
    const classId = cls?.id ?? list.classes.find((c) => sub && c.name === sub.className && c.source === sub.source)?.id ?? list.classes.find((c) => sub && c.name === sub.className)?.id;
    if (!classId) return null;
    const detail = await api.getCampaignClass(campaignId, classId);
    const texts = cls ? detail.featureTexts : detail.subclasses.find((s) => same(s.name) && (!sub || s.source === sub.source))?.featureTexts;
    return { text: featureText(texts, feature) ?? null, withheld: !texts };
  }
  const options = await api.listCampaignCharacterOptions(campaignId, true);
  const feat = bookFirst(options.feats.filter((f) => same(f.name)))[0];
  if (feat) return { text: feat.description, withheld: feat.description === null };
  const row = bookFirst([...options.species, ...options.backgrounds].filter((r) => same(r.name)))[0];
  return row ? { text: featureText(row.featureTexts, feature) ?? null, withheld: !row.featureTexts } : null;
}

export function FeaturePointer({ campaignId, owner, library, feature, sentence }: {
  campaignId: string | null;
  owner: string;
  library: 'class library' | 'character options';
  feature: string;
  /** The sentence as stored, kept where there is no campaign to read. */
  sentence: string;
}) {
  const [open, setOpen] = useState(false);
  const readable = useLibraryReadable(campaignId);
  const found = useQuery({ queryKey: ['feature-pointer', campaignId, library, owner, feature], queryFn: () => readText(campaignId, library, owner, feature), enabled: open && readable, staleTime: 5 * 60_000 });
  if (!readable) return <>{sentence}</>;
  return (
    <>
      See <button type="button" className={LINK} aria-expanded={open} aria-label={`${feature}: text of ${owner} in the ${library}`} onClick={() => setOpen(!open)}>{owner}</button> in the {library}.
      {open && (
        <span className={cn('mt-1 block rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-2.5 text-sm whitespace-normal')}>
          {found.isLoading ? <span className="text-ink-muted">Loading...</span>
            : found.isError ? <span className="text-danger-ink">The library could not be read.</span>
              : found.data?.text ? <span className="prose-notes block"><Markdown>{found.data.text}</Markdown></span>
                : <span className="text-ink-muted">{found.data?.withheld ? 'The GM has not shared this text.' : 'The library has no text for this.'}</span>}
        </span>
      )}
    </>
  );
}
