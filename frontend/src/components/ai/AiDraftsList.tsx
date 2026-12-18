// Added for Mistwarden on 2026-12-13.
// The DM's list of what the AI wrote for players (backstories and session
// summaries), newest first, as library rows: a ring symbol, the player's name,
// the kind and what it was for under it, and the text on request.

import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { formatRelativeTime } from '@/utils/format';
import { IconButton } from '@/components/ui';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import type { AiDraftSummary } from '@/types/aiHelp';

const KIND_WORD: Record<AiDraftSummary['kind'], string> = { backstory: 'Backstory', 'session-summary': 'Summary' };

export default function AiDraftsList({ campaignId }: { campaignId: string }) {
  const [drafts, setDrafts] = useState<AiDraftSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.listAiDrafts(campaignId).then((r) => { if (live) setDrafts(r.drafts); }, (err) => { if (live) setError(apiErrorMessage(err) ?? 'Could not load the drafts.'); });
    return () => { live = false; };
  }, [campaignId]);

  if (error) return <p role="alert" className="px-1 text-sm text-danger-ink">{error}</p>;
  if (!drafts) return <p className="px-1 text-sm text-ink-muted">Loading</p>;
  if (drafts.length === 0) return <p className="px-1 pt-4 text-center text-sm text-ink-muted">No player has asked for a draft yet. You see every draft the AI writes for a player here.</p>;

  return (
    <ul aria-label="Drafts" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {drafts.map((d) => {
        const open = openId === d.id;
        return (
          <Fragment key={d.id}>
            <StaticLibraryRow
              symbol={<span aria-hidden="true" className="grid size-full place-items-center rounded-full border border-ink/20 text-ink-muted"><Sparkles className="size-5" /></span>}
              name={d.user.displayName}
              line={`${KIND_WORD[d.kind]} | ${formatRelativeTime(d.createdAt, { words: true, dateAfterDays: 30 })}`}
              pill={null}
              action={
                <IconButton icon={open ? ChevronUp : ChevronDown} label={open ? 'Hide the draft' : 'Show the draft'} title={open ? 'Hide the draft' : 'Show the draft'} aria-expanded={open} onClick={() => setOpenId(open ? null : d.id)} />
              }
            />
            {open && (
              <li className="px-3 pb-3 text-sm leading-5 text-ink-secondary [overflow-wrap:anywhere]">
                {d.label && <p className="mb-1.5 font-semibold text-ink">{d.label}</p>}
                <p className="whitespace-pre-wrap">{d.text}</p>
              </li>
            )}
          </Fragment>
        );
      })}
    </ul>
  );
}
