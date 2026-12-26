/**
 * Session History
 *
 * The notes a GM writes when ending a session, read back.
 *
 * Those notes have always been saved — the end-session dialog said so — but
 * nothing displayed them, so they went into the database and stayed there. This
 * is the panel the dialog was promising. Everyone in the campaign sees it: the
 * notes describe what happened at the table, which is exactly what a player
 * wants before the next game.
 *
 * Which is also why the GM can edit and clear them here. Sessions were being
 * ended with notes for as long as the box has existed, and showing them all at
 * once makes public something a GM may have treated as a private scratchpad.
 * Editing is the way to take that back.
 *
 * Mistwarden, 2026-12-23: the "Sessions" tab of Notes: one group per month, a
 * row per session that opens in place (SheetRow), and the DM edits in it.
 */

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Loader2, RefreshCw } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { RowGroup } from '@/components/ui/Row';
import Button from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Input';
import SheetRow from '@/components/sheet/SheetRow';
import { formatDuration } from '@/utils/format';
import { dayText } from '@/utils/format';
import { timeGroups } from '@/utils/handouts';
import { groupThousands } from '@/utils/itemCost';
import { LibraryScroll } from './LibraryScroll';
import { CAP, LIST_SCROLL, MORE, NONE } from './panelList';
import type { SessionSummary } from '@/types';

/** A button on the opened row's lighter surface is lighter than it: the usual fill is darker there (sketch leiste-neu, .opn .btn). */
const ON_OPEN = 'bg-[color-mix(in_srgb,var(--color-ink)_10%,var(--color-fill-on))]! hover:bg-[color-mix(in_srgb,var(--color-ink)_16%,var(--color-fill-on))]!';
/** Matches the server's cap on a session recap. */
const MAX_SESSION_NOTES = 2000;

/**
 * "3 h 40 min", or undefined when a session has no end recorded.
 *
 * Anything under a minute reads "<1 min" rather than "0 min": a session ended by
 * accident right after starting is a real thing, and "0 min" looks like a bug.
 */
function sessionLength(startedAt: string, endedAt: string | null): string | undefined {
  if (!endedAt) return undefined;
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  return formatDuration(ms, 'words');
}

/** The recaps being written, by session, so that a closed row or another tab loses none. */
export type RecapDrafts = [Record<string, string>, Dispatch<SetStateAction<Record<string, string>>>];

export default function SessionHistory({ headSlot, drafts }: { headSlot?: HTMLElement | null; drafts?: RecapDrafts } = {}) {
  const { campaign, activeSession, userRole } = useCampaign();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const own = useState<Record<string, string>>({});
  const [draftById, setDrafts] = drafts ?? own;
  const [savingId, setSavingId] = useState<string | null>(null);

  const campaignId = campaign?.id;
  const isGM = userRole === 'GM';

  const load = useCallback(async () => {
    if (!campaignId) return;
    setLoading(true);
    setError(null);
    try {
      const { sessions: fetched } = await api.listSessions(campaignId);
      setSessions(fetched);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not load past sessions.');
    } finally {
      setLoading(false);
    }
  }, [campaignId]);

  // Reload when the campaign changes, and whenever a session starts or ends:
  // ending one is what adds the notes this panel exists to show.
  useEffect(() => {
    void load();
  }, [load, activeSession?.id]);

  const dropDraft = (sessionId: string) => setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== sessionId)));

  /** Save the open draft, replacing the row in place rather than refetching. */
  const saveNotes = async (sessionId: string) => {
    if (!campaignId) return;
    setSavingId(sessionId);
    setError(null);
    try {
      const { session } = await api.updateSessionNotes(campaignId, sessionId, draftById[sessionId] ?? '');
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? session : s)));
      dropDraft(sessionId);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not save those notes.');
    } finally {
      setSavingId(null);
    }
  };

  if (!campaignId) return null;

  // Only sessions that have finished. The one in progress has nothing written
  // about it yet, and listing it would read as an empty entry.
  const past = sessions.filter((session) => session.endedAt !== null).map((session) => ({ ...session, date: session.startedAt }));

  const refresh = (
    <button type="button" aria-label="Refresh past sessions" title="Refresh." disabled={loading} onClick={() => { void load(); }} className={MORE}>
      <RefreshCw className={cn('size-5', loading && 'animate-spin')} aria-hidden="true" />
    </button>
  );

  const row = (session: (typeof past)[number]) => {
    const n = session.sessionNumber;
    const draft = draftById[session.id];
    const duration = sessionLength(session.startedAt, session.endedAt);
    const editing = draft !== undefined;
    return (
      // An opened row (sketch 2d): its surface 16 px under a group head too, and no hairline under it.
      <article key={session.id} data-row-item="" aria-label={`Session ${n}`} className="first:[&>[data-open]]:mt-3! [&:has([data-open])+article>:first-child]:border-t-transparent!">
        <SheetRow
          symbol={<CalendarDays aria-hidden="true" />}
          title={`Session ${n}`}
          parts={[dayText(session.startedAt), ...(duration ? [duration] : [])]}
          open={openId === session.id}
          onToggle={() => setOpenId(openId === session.id ? null : session.id)}
          details={{
            // The GM's own line breaks survive: these are usually written as a short list of what happened.
            text: editing ? undefined : session.notes
              ? <span className={cn('mt-px block leading-5 whitespace-pre-wrap wrap-break-word', CAP)}>{session.notes}</span>
              : <span className={cn('mt-px block text-ink-muted', CAP)}>No notes were written.</span>,
            // The buttons and the field take the opened box's width, not the text column's.
            actions: editing ? (
              <div className="mr-1 -ml-12 flex flex-col gap-3">
                <Textarea
                  value={draft}
                  onChange={(e) => { const { value } = e.target; setDrafts((all) => ({ ...all, [session.id]: value })); }}
                  maxLength={MAX_SESSION_NOTES}
                  aria-label={`Notes for session ${n}`}
                  placeholder="What happened this session? Leave empty to clear these notes."
                  className="h-37 resize-none rounded-[10px]! border-ink/20! bg-surface-dark! p-3! text-base leading-6"
                />
                <p className={cn('text-sm text-ink-muted', CAP)}>
                  {draft.trim() ? `${groupThousands(draft.length)} / ${groupThousands(MAX_SESSION_NOTES)}` : 'Saving empty will clear these notes.'}
                </p>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <Button variant="soft" className={ON_OPEN} aria-label="Cancel editing" onClick={() => dropDraft(session.id)} disabled={savingId === session.id}>Cancel</Button>
                  <Button variant="soft-accent" aria-label="Save notes" onClick={() => { void saveNotes(session.id); }} loading={savingId === session.id}>Save</Button>
                </div>
              </div>
            ) : isGM ? (
              <div className="mr-1 -ml-12 grid pt-[5px]">
                <Button variant="soft" className={ON_OPEN} aria-label={`Edit notes for session ${n}`} onClick={() => setDrafts((all) => ({ ...all, [session.id]: session.notes ?? '' }))}>Edit</Button>
              </div>
            ) : undefined,
          }}
        />
      </article>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {headSlot ? createPortal(refresh, headSlot) : <div className="flex justify-end px-4 pt-2">{refresh}</div>}
      {error && <p role="alert" className={cn('mx-4 mt-6 text-center text-sm leading-5 text-danger-ink text-balance', CAP)}>{error}</p>}
      <LibraryScroll className={LIST_SCROLL}>
        {past.length === 0 ? (
          loading ? (
            <p role="status" className={cn(NONE, 'flex items-center justify-center gap-2')}><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading</p>
          ) : !error && <p className={cn(NONE, CAP)}>No finished sessions yet. When the DM ends a session, whatever they write about it appears here.</p>
        ) : timeGroups(past, new Date(), { today: false }).map((month) => (
          <RowGroup as="div" key={month.key} title={month.title} count={month.rows.length}>
            <div className="row-list">{month.rows.map(row)}</div>
          </RowGroup>
        ))}
      </LibraryScroll>
    </div>
  );
}
