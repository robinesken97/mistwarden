// Added for Mistwarden on 2026-12-23.
/**
 * The campaign's log as one list, for a member as the server sends it to them: dice rolls, combat events and messages, live and from the
 * history. Nothing is hidden here that was sent, but what the member's own closed eye hides, and nothing is worked out that was not.
 *
 * Everything held belongs to one campaign, one role and one member: another one starts empty and reads anew, so a DM made a player keeps
 * nothing of the DM's. A read still on its way then, or while the dice history is cleared, is thrown away.
 * What it holds and how that changes: components/campaign/log/held.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CampaignLogPage, DiceRolledEvent, DiceRolledSecretEvent, Token } from '@/types';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { api } from '@/services/api';
import type { LogViewer } from '@/components/campaign/log/eventEntry';
import { logBlocks } from '@/components/campaign/log/logBlocks';
import {
  NOTHING_HELD, datedLast, drawnIn, eventArrived, historyCleared, needsRereading, newestRead, nextOf, olderRead, reaches, rollArrived, sinceOf, withinCap,
  type HeldLog,
} from '@/components/campaign/log/held';
import { newClientId } from '@/utils/chatMessages';
import { LOGGED_KINDS, loggedEvents, mergeEventRolls } from '@/utils/combatEventRows';
import { eventsWithoutSecret, rollKey } from '@/utils/diceLog';
import { errorMessage, errorSummary } from '@/utils/errors';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { mayDisplayRoll, visibleRolls } from '@/utils/secretRolls';
import { controlsToken } from '@/utils/tokenOwnership';

const PAGE_SIZE = 50;
/** A read goes on until it brought this many entries to draw, but over no more than MAX_SHORT_PAGES pages. */
const ENOUGH = 20;
const MAX_SHORT_PAGES = 5;
/** How many pages a rejoin reads back over what is held. Past it the list starts again from what was read. */
const MAX_RESYNC_PAGES = 10;
/** How many pages are read again when the list at the newest outgrew its cap without an older page to let go. */
const CAP_PAGES = 4;

/** `of`: which read failed, so which one to try again (`reload` or `loadOlder`). */
export interface LogError { of: 'newest' | 'older'; text: string }
/** What came last, live or from this browser: another `key` each time. */
export interface LogLatest { key: string; own: boolean }

interface LogState {
  /** The campaign, role and member it is held for. */
  scope: string | null;
  held: HeldLog;
  loading: boolean;
  loadingOlder: boolean;
  error: LogError | null;
  /** Counts the older pages put in, so that the list can put the reader back where they were. */
  olderCount: number;
  latest: (LogLatest & { secret: boolean }) | null;
}
const startOf = (scope: string | null): LogState => ({ scope, held: NOTHING_HELD, loading: true, loadingOlder: false, error: null, olderCount: 0, latest: null });

/** All of a token but where it stands: the log shows its picture, and a drag must not build the list anew. */
const looksSame = (a: Token, b: Token) => a === b || (Object.keys({ ...a, ...b }) as Array<keyof Token>).every((k) => k === 'position' || a[k] === b[k]);

/** The scene's tokens, the same record until one looks different. */
function useTokenLooks(): Record<string, Token> {
  const select = useMemo(() => {
    let last: Record<string, Token> = {};
    return ({ tokens }: { tokens: Record<string, Token> }) => {
      const ids = Object.keys(tokens);
      const same = tokens === last || (ids.length === Object.keys(last).length && ids.every((id) => last[id] && looksSame(last[id], tokens[id])));
      if (!same) last = tokens;
      return last;
    };
  }, []);
  return useGameStore(select);
}

export function useLogStream(campaignId: string | undefined) {
  const { socket, joinedEpoch } = useWebSocket();
  const { user } = useAuth();
  const { campaign, userRole } = useCampaign();
  const userId = user?.id;
  const isGm = userRole === 'GM';
  const scope = campaignId && userId && userRole && campaign?.id === campaignId ? `${campaignId}|${userRole}|${userId}` : null;

  // The ref is what every change starts from, several before one render too; the state only draws it.
  const log = useRef(startOf(null));
  const [drawn, setDrawn] = useState(log.current);
  const state = drawn.scope === scope ? drawn : startOf(scope);
  const change = useCallback((patch: Partial<LogState>) => {
    log.current = { ...log.current, ...patch };
    setDrawn(log.current);
  }, []);

  /** Moves on when what is held is thrown away: a read begun before that is not put in. */
  const generation = useRef(0);
  const newestReadId = useRef(0);
  /** The join the newest pages were last read in. */
  const readInEpoch = useRef(0);
  const epoch = useRef(joinedEpoch);
  epoch.current = joinedEpoch;
  /** For each read on its way, what came live since it began. */
  const arrivals = useRef(new Set<Set<string>>());
  const atNewest = useRef(true);
  const rereading = useRef(false);

  // What a read brings is many entries at once, which a live region would read out: quiet until a frame after each.
  const [reads, setReads] = useState(0);
  const read = useCallback(async (go: (arrived: ReadonlySet<string>, stands: () => boolean) => Promise<void>) => {
    const begun = generation.current;
    const arrived = new Set<string>();
    arrivals.current.add(arrived);
    setReads((n) => n + 1);
    try {
      await go(arrived, () => generation.current === begun);
    } finally {
      arrivals.current.delete(arrived);
      requestAnimationFrame(() => setReads((n) => n - 1));
    }
  }, []);

  /**
   * Read from the newest down and put it in the place of what is held: far enough to cover that, so a gap or an old copy cannot stay
   * anywhere in it. `few`: only CAP_PAGES, what is older is let go.
   */
  const readNewest = useCallback((few = false) => read(async (arrived, stands) => {
    if (!campaignId) return;
    const id = ++newestReadId.current;
    const last = () => stands() && newestReadId.current === id;
    readInEpoch.current = epoch.current;
    const { held } = log.current;
    const done = (pages: CampaignLogPage[]) => {
      if (few) return pages.length >= CAP_PAGES;
      if (held.pages.length > 0) return pages.length >= MAX_RESYNC_PAGES || reaches(pages[pages.length - 1], sinceOf(held));
      return pages.length >= MAX_SHORT_PAGES || drawnIn(pages) >= ENOUGH;
    };
    const pages: CampaignLogPage[] = [];
    try {
      let cursor: string | null = null;
      do {
        const page: CampaignLogPage = await api.getCampaignLog(campaignId, { limit: PAGE_SIZE, ...(cursor && { cursor }) });
        if (!last()) return;
        pages.push(page);
        cursor = page.pagination.nextCursor;
      } while (cursor && !done(pages));
    } catch (err) {
      console.error('[Log] Failed to load the log:', errorSummary(err));
      if (!last()) return;
      if (pages.length === 0) {
        change({ loading: false, error: { of: 'newest', text: errorMessage(err) || 'Failed to load the log.' } });
        return;
      }
      // What came is good as it is, and "Load older" goes on where it ends.
    }
    change({ held: withinCap(newestRead(log.current.held, pages, arrived), atNewest.current), loading: false, error: null });
  }), [campaignId, change, read]);

  /** Put in what `held` became, within the cap. */
  const hold = useCallback((held: HeldLog, patch: Partial<LogState> = {}) => {
    change({ ...patch, held: withinCap(held, atNewest.current) });
    if (rereading.current || log.current.error || !needsRereading(log.current.held, atNewest.current)) return;
    rereading.current = true;
    void readNewest(true).finally(() => { rereading.current = false; });
  }, [change, readNewest]);

  useEffect(() => {
    const count = generation;
    count.current++;
    atNewest.current = true;
    log.current = startOf(scope);
    setDrawn(log.current);
    if (scope !== null) void readNewest();
    return () => { count.current++; };
  }, [scope, readNewest]);

  // Every join after the read brings what was missed before it: a rejoin, and a first join that came after the page had read.
  useEffect(() => {
    if (scope !== null && joinedEpoch > readInEpoch.current) void readNewest();
  }, [joinedEpoch, scope, readNewest]);

  useEffect(() => {
    if (!socket || scope === null) return;
    const came = (key: string) => arrivals.current.forEach((a) => a.add(key));

    const rolled = (roll: DiceRolledEvent) => {
      // The server sends nobody another's secret roll; one that came all the same is not drawn.
      if (!mayDisplayRoll(roll, userId, isGm)) return;
      const key = rollKey(roll);
      came(key);
      const { held } = log.current;
      const next = rollArrived(held, roll);
      if (next !== held) hold(next, { latest: { key, own: roll.userId === userId, secret: !!roll.secret } });
    };
    const audited = (roll: DiceRolledSecretEvent) => { if (isGm) rolled({ ...roll, secret: true }); };
    const event = (sent: CombatEventSent) => {
      came(sent.id);
      const { held, latest } = log.current;
      const isNew = !held.events[sent.id] && LOGGED_KINDS.has(sent.kind) && sent.createdAt >= sinceOf(held);
      const own = held.rolls.some((r) => r.combatEventId === sent.id && r.userId === userId);
      hold(eventArrived(held, sent), { latest: isNew ? { key: `event:${sent.id}`, own, secret: !!sent.secret } : latest });
    };
    const cleared = () => {
      generation.current++;
      change({ held: historyCleared(log.current.held), loadingOlder: false });
      void readNewest();
    };

    socket.onDiceRolled(rolled);
    socket.onDiceRolledSecret(audited);
    socket.onCombatEvent(event);
    socket.onDiceHistoryCleared(cleared);
    return () => {
      socket.off('dice.rolled', rolled);
      socket.off('dice.rolled.secret', audited);
      socket.off('combat.event', event);
      socket.off('dice.historyCleared', cleared);
    };
  }, [socket, scope, userId, isGm, change, hold, readNewest]);

  /** Read on where the oldest entry stands. A page that failed is asked for again next time. */
  const loadOlder = useCallback(async () => {
    if (!campaignId || log.current.loading || log.current.loadingOlder || nextOf(log.current.held) === null) return;
    change({ loadingOlder: true });
    await read(async (arrived, stands) => {
      try {
        let brought = 0;
        for (let n = 0; n < MAX_SHORT_PAGES && brought < ENOUGH; n++) {
          const from = nextOf(log.current.held);
          if (from === null) break;
          const page = await api.getCampaignLog(campaignId, { limit: PAGE_SIZE, cursor: from });
          if (!stands()) return;
          const { held, olderCount, error } = log.current;
          const next = olderRead(held, page, from, arrived);
          // Let go or read again meanwhile: another press reads from the list as it is.
          if (next === held) break;
          change({ held: next, olderCount: olderCount + 1, error: error?.of === 'older' ? null : error });
          brought += drawnIn([page]);
        }
      } catch (err) {
        console.error('[Log] Failed to load older entries:', errorSummary(err));
        if (stands()) change({ error: { of: 'older', text: errorMessage(err) || 'Failed to load older entries.' } });
      }
      if (stands()) change({ loadingOlder: false });
    });
  }, [campaignId, change, read]);

  /** The list says whether the reader is at its newest entry: scrolled up, what they read is not let go. */
  const onAtNewest = useCallback((at: boolean) => {
    const back = at && !atNewest.current;
    atNewest.current = at;
    if (back) hold(log.current.held);
  }, [hold]);

  /** A roll made in this browser while the session is paused: the server never has it. */
  const addLocalRoll = useCallback((roll: DiceRolledEvent) => {
    const { held } = log.current;
    const kept = { ...roll, clientKey: newClientId(), timestamp: datedLast(held, roll.timestamp) };
    hold(rollArrived(held, kept), { latest: { key: kept.clientKey, own: true, secret: !!roll.secret } });
  }, [hold]);

  // ── What is drawn ──

  const [showSecret, setShowSecret] = useState(true);
  const { held } = state;
  const rolls = useMemo(() => visibleRolls(held.rolls, userId, isGm, true), [held.rolls, userId, isGm]);
  const hasSecret = useMemo(() => rolls.some((r) => r.secret) || Object.values(held.events).some((e) => e.secret), [rolls, held.events]);
  const since = sinceOf(held);
  const items = useMemo(() => {
    const shown = visibleRolls(rolls, userId, isGm, showSecret);
    const events = showSecret ? held.events : eventsWithoutSecret(held.events, rolls);
    return mergeEventRolls({ rolls: shown, order: 'newestFirst', events, rendered: loggedEvents(events, shown, { since }) }).reverse();
  }, [rolls, held.events, since, userId, isGm, showSecret]);

  const tokens = useTokenLooks();
  const viewer = useMemo((): LogViewer => ({ isGm, lookup: (id) => tokens[id], controls: (token) => controlsToken(token, userId, userRole) }), [isGm, tokens, userId, userRole]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys kept belong to one scope's log
  const kept = useMemo(() => new Map<string, string>(), [scope]);
  const blocks = useMemo(() => logBlocks(items, viewer, kept), [items, viewer, kept]);

  const { latest } = state;
  return {
    blocks,
    rolls,
    showSecret,
    setShowSecret,
    hasSecret,
    loading: state.loading,
    error: state.error,
    reload: useCallback(() => void readNewest(), [readNewest]),
    hasOlder: nextOf(held) !== null,
    loadOlder,
    loadingOlder: state.loadingOlder,
    olderCount: state.olderCount,
    /** History is being put in: a live region stays silent. */
    quiet: reads > 0,
    latest: latest && (showSecret || !latest.secret) ? latest : null,
    onAtNewest,
    addLocalRoll,
  };
}
