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
 */

import { useCallback, useEffect, useState } from 'react';
import { ScrollText, ChevronDown, ChevronRight, RefreshCw, Pencil, Check, X } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { Row } from '@/components/ui/Row';
import { BlockHeader, Hint } from '@/components/ui/Block';
import IconButton from '@/components/ui/IconButton';
import { Textarea } from '@/components/ui/Input';
import { CAP } from '@/components/ui/SettingsBlocks';
import { formatDuration } from '@/utils/format';
import type { SessionSummary } from '@/types';

/** Matches the server's cap on a session recap. */
const MAX_SESSION_NOTES = 2000;

/** "8 Jan 2026" — short enough for a side panel, unambiguous about the month. */
function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * "3h 30m", or null when a session has no end recorded.
 *
 * Anything under a minute reads "<1m" rather than "0m" — a session ended by
 * accident right after starting is a real thing, and "0m" looks like a bug.
 */
function sessionLength(startedAt: string, endedAt: string | null): string | null {
  if (!endedAt) return null;
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return formatDuration(ms, 'hoursMinutes');
}

export default function SessionHistory() {
  const { campaign, activeSession, userRole } = useCampaign();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  /** The session whose notes are open for editing, and the text being typed. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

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

  // Reload when the campaign changes, and whenever a session starts or ends —
  // ending one is what adds the notes this panel exists to show.
  useEffect(() => {
    void load();
  }, [load, activeSession?.id]);

  /** Save the open draft, replacing the row in place rather than refetching. */
  const saveNotes = async (sessionId: string) => {
    if (!campaignId) return;
    setSavingNotes(true);
    setError(null);
    try {
      const { session } = await api.updateSessionNotes(campaignId, sessionId, draft);
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? session : s)));
      setEditingId(null);
      setDraft('');
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not save those notes.');
    } finally {
      setSavingNotes(false);
    }
  };

  if (!campaignId) return null;

  // Only sessions that have finished. The one in progress has nothing written
  // about it yet, and listing it would read as an empty entry.
  const past = sessions.filter((session) => session.endedAt !== null);

  return (
    <div>
      {/* The head is the title line: its two buttons stand 44 px high around it and add nothing to it (hit-44). */}
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={() => setExpanded((open) => !open)}
          className="hit-44 flex min-w-0 items-center gap-2 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
          aria-expanded={expanded}
        >
          {expanded ? <ChevronDown className="-my-0.5 size-4 shrink-0 text-ink-muted" /> : <ChevronRight className="-my-0.5 size-4 shrink-0 text-ink-muted" />}
          <BlockHeader size={16} bold icon={ScrollText} count={past.length > 0 ? past.length : undefined}>Past sessions</BlockHeader>
        </button>

        <div className="flex h-0 items-center">
          <IconButton
            ghost
            size="hit"
            icon={RefreshCw}
            label="Refresh past sessions"
            title="Refresh"
            onClick={() => void load()}
            disabled={loading}
            className={loading ? '[&_svg]:animate-spin' : undefined}
          />
        </div>
      </div>

      {expanded && (
        <div className="card-body">
          {error && <Hint className="text-danger-ink">{error}</Hint>}

          {!error && past.length === 0 && !loading && (
            <Hint>No finished sessions yet. When the DM ends a session, whatever they write about it appears here.</Hint>
          )}

          {past.map((session) => {
            const duration = sessionLength(session.startedAt, session.endedAt);
            return (
              <article key={session.id} data-row-item="" aria-label={`Session ${session.sessionNumber}`}>
                <Row
                  title={<h4 className="inline font-body">Session {session.sessionNumber}</h4>}
                  line={(
                    <span className="library-row-parts text-sm">
                      <span>{formatDate(session.startedAt)}</span>
                      {duration && <span>{duration}</span>}
                    </span>
                  )}
                  trailing={isGM && editingId !== session.id && (
                    <IconButton
                      ghost
                      size="hit"
                      icon={Pencil}
                      label={`Edit notes for session ${session.sessionNumber}`}
                      title="Edit these notes"
                      onClick={() => {
                        setEditingId(session.id);
                        setDraft(session.notes ?? '');
                      }}
                    />
                  )}
                />

                {editingId === session.id ? (
                  <div className="flex flex-col gap-3 pb-(--row-air)">
                    <Textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      maxLength={MAX_SESSION_NOTES}
                      rows={5}
                      aria-label={`Notes for session ${session.sessionNumber}`}
                      placeholder="What happened this session? Leave empty to clear these notes."
                      className="resize-y text-base"
                    />
                    <div className="flex items-center justify-between gap-3">
                      <Hint>
                        {draft.trim()
                          ? `${draft.length.toLocaleString()} / ${MAX_SESSION_NOTES.toLocaleString()}`
                          : 'Saving empty will clear these notes.'}
                      </Hint>
                      <div className="flex shrink-0 items-center gap-3">
                        <IconButton
                          size="hit"
                          icon={X}
                          label="Cancel editing"
                          title="Cancel"
                          onClick={() => { setEditingId(null); setDraft(''); }}
                          disabled={savingNotes}
                        />
                        {/* active: IconButton's brand tint, the one that tells Save from Cancel (its aria is the label). */}
                        <IconButton
                          size="hit"
                          active
                          icon={Check}
                          label="Save notes"
                          title="Save"
                          onClick={() => void saveNotes(session.id)}
                          disabled={savingNotes}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  // `whitespace-pre-wrap` so the GM's own line breaks survive —
                  // these are usually written as a short list of what happened.
                  <p className={cn('pb-(--row-air) text-sm leading-5 whitespace-pre-wrap wrap-break-word', CAP, session.notes ? 'text-ink' : 'text-ink-muted')}>
                    {session.notes || 'No notes were written.'}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
