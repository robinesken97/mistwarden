// Added for Mistwarden on 2026-12-13.
// The DM's list of what the AI wrote for players (backstories and session summaries), newest first: one group per
// month, a row per draft with the player's initial, the kind and when under the name, and the text in the opened row.

import { useEffect, useState } from 'react';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { formatRelativeTime } from '@/utils/format';
import { timeGroups } from '@/utils/handouts';
import { RowGroup } from '@/components/ui/Row';
import SheetRow from '@/components/sheet/SheetRow';
import { LibraryScroll } from '@/components/campaign/LibraryScroll';
import { LIST_SCROLL, NONE } from '@/components/campaign/panelList';
import { cn } from '@/utils/cn';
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

  if (error) return <p role="alert" className={cn(NONE, 'text-danger-ink')}>{error}</p>;
  if (!drafts) return <p role="status" className={NONE}>Loading</p>;
  if (drafts.length === 0) return <p className={NONE}>No player has asked for a draft yet. You see every draft the AI writes for a player here.</p>;

  return (
    <LibraryScroll className={LIST_SCROLL}>
      {timeGroups(drafts.map((d) => ({ ...d, date: d.createdAt })), new Date(), { today: false }).map((month) => (
        <RowGroup as="div" key={month.key} title={month.title} count={month.rows.length}>
          <div className="row-list">
            {month.rows.map((d) => (
              <SheetRow
                key={d.id}
                symbol={<span aria-hidden="true" className="text-base font-semibold">{d.user.displayName.charAt(0).toUpperCase()}</span>}
                title={d.user.displayName}
                parts={[KIND_WORD[d.kind], formatRelativeTime(d.createdAt, { words: true, dateAfterDays: 30 })]}
                open={openId === d.id}
                onToggle={() => setOpenId(openId === d.id ? null : d.id)}
                details={{
                  text: (
                    <span className="block [overflow-wrap:anywhere]">
                      {d.label && <span className="mb-1.5 block font-semibold text-ink">{d.label}</span>}
                      <span className="block leading-5 whitespace-pre-wrap">{d.text}</span>
                    </span>
                  ),
                }}
              />
            ))}
          </div>
        </RowGroup>
      ))}
    </LibraryScroll>
  );
}
