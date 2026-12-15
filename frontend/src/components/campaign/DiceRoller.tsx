import { Fragment, useState, useEffect, useEffectEvent, useLayoutEffect, useRef, useCallback, useMemo, FormEvent, KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTableChrome } from '@/stores/tableChromeStore';
import { motion, AnimatePresence } from 'framer-motion';
import { Dices, Send, AlertCircle, RotateCcw, Trash2, EyeOff, Eye, Plus, ChevronDown, X } from 'lucide-react';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { getDiceRolls } from '@/services/dice.service';
import api from '@/services/api';
import { mayDisplayRoll, visibleRolls } from '@/utils/secretRolls';
import type { Character, DiceRolledEvent, DiceRolledSecretEvent, DiceMacro } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { canEditCharacterIn } from '@/services/permissions';
import { adjustInspiration, inspirationCount, inspirationRerollFields, inspirationRerollPick } from '@/utils/inspiration';
import { rollDice as rollExpression } from '@/utils/dice-parser';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { CampaignStatus } from '@/types';
import DiceResult from './DiceResult';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Row, RowText } from '@/components/ui/Row';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { BlockHeader } from '@/components/ui/Block';
import { DieButton, DieIcon } from '@/components/ui/DieButton';
import { OnOff } from '@/components/ui/SettingsBlocks';
import DiceMacroManager from './DiceMacroManager';
import JumpToNewest from './JumpToNewest';
import { ABILITY_SCORE, SELECT_ROW_BUTTON, SavedRollRows, SavedRollsMenu, type SavedRoll } from './SavedRolls';
import { apiErrorStatus, errorSummary } from '@/utils/errors';
import { rollLabels, savedRollDetail } from '@/utils/savedRolls';
import { MAX_ROLL_CHARACTER_NAME_LENGTH, MAX_ROLL_PURPOSE_LENGTH } from '@/constants/diceLimits';
import { cn } from '@/utils/cn';
import { useDiceLogOnScreen } from '@/utils/diceLogOnScreen';

/**
 * Stable identity for a roll, used to dedupe the live socket stream against
 * history replayed from the server.
 *
 * Stored rolls carry their database id. A roll made while the session is paused
 * never reaches the server and has none, so it falls back to the roller and
 * timestamp — which is what the whole list keyed on before rolls had ids at all.
 */
function rollKey(roll: DiceRolledEvent): string {
  return roll.id ?? `${roll.userId}-${roll.timestamp}`;
}

/**
 * A roll worked out in the browser, for a paused table: no server, no
 * database, no GM visibility. It uses the server's own parser (the same
 * file, byte for byte), so it reads every expression as a running table
 * would. Call it with an expression `diceExpressionProblem` has passed.
 */
function rollLocally(
  expression: string,
  user: { id: string; displayName: string },
  characterName?: string,
  purpose?: string,
): DiceRolledEvent {
  const breakdown = rollExpression(expression);
  return {
    userId: user.id,
    userName: user.displayName,
    characterName: characterName?.trim() || null,
    expression,
    result: breakdown.total,
    breakdown,
    purpose: purpose?.trim() || null,
    timestamp: new Date().toISOString(),
    secret: false,
  };
}

/** The dice, d20 first: the die rolled most. */
const QUICK_ROLLS = [
  { label: 'd20', expression: '1d20' },
  { label: 'd4', expression: '1d4' },
  { label: 'd6', expression: '1d6' },
  { label: 'd8', expression: '1d8' },
  { label: 'd10', expression: '1d10' },
  { label: 'd12', expression: '1d12' },
  { label: 'd100', expression: '1d100' },
];

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

const SPECIAL_ROLLS = [
  { label: 'Adv', expression: '2d20kh1' },
  { label: 'Dis', expression: '2d20kl1' },
  { label: '4d6kh3', expression: '4d6kh3' },
];

/**
 * Looks A and B on the compact layout: the controls' scroll box reaches 14 px past its parts, the room a row's highlight
 * and the plus's hit area need, its hairline still drawn over the parts alone.
 */
const LOOK_SCROLLER = '-mx-3.5 px-3.5 border-transparent! bg-[linear-gradient(var(--row-rule),var(--row-rule))] bg-origin-border bg-no-repeat bg-[length:calc(100%_-_1.75rem)_1px] bg-[position:.875rem_0]';

/** The next d20's mode in look B. */
const MODES = [['normal', 'Normal'], ['adv', 'Advantage'], ['dis', 'Disadvantage']] as const;
type Mode = (typeof MODES)[number][0];
const MODE_ROLL = { adv: '2d20kh1', dis: '2d20kl1' } as const;

/**
 * Dice roller component with carousel navigation and secret rolls.
 *
 * `look`: the controls under review (/dev/rail-dice ?roller=a|b, no page passes it). 'a' shows the saved rolls as rows,
 * 'b' keeps them in a menu and Character, Purpose and Secret Roll in a folded group; left out, today's buttons.
 */
export default function DiceRoller({ look }: { look?: 'a' | 'b' }) {
  const { socket, joinedEpoch, status } = useWebSocket();
  // Joins after the first; see the history load below.
  const rejoins = Math.max(0, joinedEpoch - 1);
  const { user } = useAuth();
  const { userRole, campaign } = useCampaign();
  const isPaused = campaign?.status === CampaignStatus.PAUSED && userRole !== 'GM';
  // A spectator watches the dice; the server refuses their rolls, and so does this.
  const isSpectator = userRole === 'SPECTATOR';

  /**
   * Which campaign members are GMs, so a roll made on someone else's behalf can
   * say so. Taken from the campaign's membership list rather than sent with the
   * roll — the roller does not get to assert their own role.
   */
  const gmUserIds = useMemo(
    () => new Set((campaign?.memberships ?? []).filter((m) => m.role === 'GM').map((m) => m.userId)),
    [campaign?.memberships]
  );

  // Form state
  const [expression, setExpression] = useState('');
  const [characterName, setCharacterName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [isSecret, setIsSecret] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * The compact layout's footer: Roll beside the expression, and the rest,
   * the seven dice first, behind More options, so in a short sheet the log
   * keeps its room.
   */
  const compact = useCompactLayout();
  // On the wide layout the panel's header names the dice and takes Secret and Clear.
  const panelHeader = useTableChrome((st) => st.panelHeader);
  const wideHeader = panelHeader?.tab === 'dice' ? panelHeader.el : null;
  const [moreOptions, setMoreOptions] = useState(false);
  // Look B: the d20 button's mode, for one roll, and whether Details is open.
  const [mode, setMode] = useState<Mode>('normal');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const expressionRef = useRef<HTMLInputElement>(null);

  // Roll history state
  const [rolls, setRolls] = useState<DiceRolledEvent[]>([]);
  const [isRolling, setIsRolling] = useState(false);

  /**
   * Whether this viewer wants their own secret rolls in the list.
   *
   * A preference, not a permission — it only hides rolls this viewer is already
   * entitled to see, and turning it on cannot reveal anybody else's. Local to
   * the browser and to this person: nothing about it is sent anywhere or
   * affects what another player sees.
   */
  const [showSecretRolls, setShowSecretRolls] = useState(true);

  /** Scroll anchor, so a new roll brings the list to the bottom. */
  const rollsEndRef = useRef<HTMLDivElement>(null);
  const rollsContainerRef = useRef<HTMLDivElement>(null);
  // A roll from a character sheet says its result while this log is off the screen.
  useDiceLogOnScreen(rollsContainerRef);
  const wasAtBottomRef = useRef(true);
  /** Rolls that arrived live while the history was being read, by key. */
  const liveDuringRead = useRef<Set<string> | null>(null);
  /** A roll arrived below while the reader was scrolled up. */
  const [newBelow, setNewBelow] = useState(false);

  /**
   * End the "Rolling…" state. The roll coming back as `dice.rolled` ends it,
   * and so does the server's answer to the roll, which also comes when the
   * roll was refused or never answered (see `rollDice` in the socket client),
   * so the button cannot stay disabled.
   */
  const clearPendingRoll = useCallback(() => {
    setIsRolling(false);
  }, []);

  // A pending roll cannot be answered while the socket is down.
  useEffect(() => {
    if (status !== 'connected') clearPendingRoll();
  }, [status, clearPendingRoll]);

  // Confirm clear history
  const [confirmClear, setConfirmClear] = useState(false);

  /**
   * Saved rolls, shown as a third row of buttons.
   *
   * Held in the order the server returns them — oldest first — because that is
   * the order of the buttons, and people aim at these without looking. Loaded
   * once when the campaign is known; the dice tab stays mounted, so this does
   * not refetch on tab switches.
   */
  const [macros, setMacros] = useState<DiceMacro[]>([]);
  const [isMacroManagerOpen, setIsMacroManagerOpen] = useState(false);

  // Secret roll popup state
  const [secretRollResult, setSecretRollResult] = useState<DiceRolledEvent | null>(null);
  // The roll list announces new rolls only once the history is in: it
  // arrives as up to 50 rolls at once, which a live region would read out.
  const [historyIn, setHistoryIn] = useState(false);

  // Rate limit state
  const [rateLimitCooldown, setRateLimitCooldown] = useState(0);
  const isInCooldown = useRef(false);

  // ============================================
  // WebSocket Event Handlers
  // ============================================

  /**
   * Load roll history from the server on mount, and again after the page
   * rejoins the campaign: not on the transport's reconnect, which comes
   * before the socket is back in the room, so a roll sent in that gap would
   * be missed by a read made then.
   *
   * Rolls have always been stored server-side; nothing read them back, so this
   * panel started empty after every refresh even though the rolls still
   * existed. Mirrors ChatPanel's load-then-resync pattern.
   *
   * Secret rolls are kept: the server has already scoped them — a GM gets every
   * one, anyone else gets only their own — so a roll that arrives here is one
   * this viewer is entitled to. `mayDisplayRoll` re-checks rather than trusting
   * that blindly, because a display bug here would be indistinguishable from a
   * leak. They used to be dropped for everyone but the GM, which meant a player
   * lost sight of their own secret rolls the moment they refreshed.
   */
  useEffect(() => {
    if (!campaign?.id) return;
    let cancelled = false;
    const isRejoin = rejoins > 0;
    liveDuringRead.current = new Set();

    const loadHistory = async () => {
      setHistoryIn(false);
      try {
        const fetched = await getDiceRolls(campaign.id, 50);
        if (cancelled) return;
        const visible = fetched.filter((r) => mayDisplayRoll(r, user?.id, userRole === 'GM'));
        const arrivedLive = liveDuringRead.current ?? new Set<string>();
        liveDuringRead.current = null;

        setRolls((prev) => {
          // Merged, not replaced, on the first load: a roll can land live
          // between mount and this response, and it must not be lost or
          // duplicated. On a rejoin the server's list is the history: a clear
          // made while this page was away reached only the pages online, and
          // merging kept every cleared roll. Kept beside it are the rolls that
          // arrived while it was being read, and rolls made in this browser
          // during a pause, which the server never had.
          const held = isRejoin ? prev.filter((r) => !r.id || arrivedLive.has(rollKey(r))) : prev;
          const seen = new Set(held.map(rollKey));
          const merged = [...held, ...visible.filter((r) => !seen.has(rollKey(r)))];
          merged.sort(
            (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
          );
          return merged.slice(0, 50);
        });
      } catch (err) {
        console.error('[DiceRoller] Failed to load roll history:', errorSummary(err));
        // Non-fatal — live rolls still arrive over the socket.
      } finally {
        // A frame later, so the history is drawn before the list goes live.
        requestAnimationFrame(() => { if (!cancelled) setHistoryIn(true); });
      }
    };

    loadHistory();
    return () => { cancelled = true; };
  }, [campaign?.id, userRole, rejoins, user?.id]);

  // Saved rolls for this campaign. Failure is quiet on purpose: macros are a
  // convenience on top of a dice panel that works without them, and an error
  // banner over the roll history would be louder than the problem.
  useEffect(() => {
    if (!campaign?.id) return;
    let cancelled = false;
    api
      .listDiceMacros(campaign.id)
      .then(({ macros: fetched }) => {
        if (!cancelled) setMacros(fetched);
      })
      .catch(() => {
        /* leave the row empty; the manager reports the error when opened */
      });
    return () => {
      cancelled = true;
    };
  }, [campaign?.id]);

  // The role at the moment a roll arrives, which a GM handover can change
  // while the listener below stays bound.
  const viewerIsGm = useEffectEvent(() => userRole === 'GM');

  useEffect(() => {
    if (!socket) return;

    console.log('[DiceRoller] Setting up dice.rolled listener');

    const handleDiceRolled = (data: DiceRolledEvent) => {
      console.log('[DiceRoller] Received dice.rolled event:', data);

      const isMine = !!user && data.userId === user.id;

      // Any reply to my own roll ends the pending state, whatever kind of roll
      // it was. Deciding this once up front closes a hole in the old branching:
      // a secret roll arriving while `user` was momentarily unset matched none
      // of the three branches, so the flag was never cleared and the button
      // stayed on "Rolling…".
      if (isMine) {
        clearPendingRoll();
      }

      // My own secret roll still gets its popup — a secret roll is deliberately
      // undramatic in the shared list, and the popup is the confirmation that it
      // landed. It now also joins the list, so it survives being dismissed.
      if (data.secret && isMine) {
        setSecretRollResult(data);
      }

      // Someone else's secret roll is not mine to see. The server does not send
      // them, so reaching this is already wrong; drop it rather than draw it.
      if (!mayDisplayRoll(data, user?.id, viewerIsGm())) return;
      liveDuringRead.current?.add(rollKey(data));

      // Newest first in state; the list renders oldest-first, chat style.
      // A roll already listed (sent twice, or loaded with the history while
      // it was on its way) is not added again.
      setRolls((prev) => (prev.some((r) => rollKey(r) === rollKey(data)) ? prev : [data, ...prev].slice(0, 50)));
    };

    socket.onDiceRolled(handleDiceRolled);

    return () => {
      console.log('[DiceRoller] Cleaning up dice.rolled listener');
      socket.off('dice.rolled', handleDiceRolled);
    };
  }, [socket, user, clearPendingRoll]);

  // GM Audit: Listen for secret rolls by other players
  useEffect(() => {
    if (!socket || userRole !== 'GM') return;

    console.log('[DiceRoller] Setting up dice.rolled.secret listener for DM audit');

    const handleSecretRollAudit = (data: DiceRolledSecretEvent) => {
      console.log('[DiceRoller] DM received secret roll audit:', data);

      // Add to history with audit marker (convert to DiceRolledEvent format)
      const auditRoll: DiceRolledEvent = {
        ...data,
        secret: true, // Keep secret flag for styling
      };
      liveDuringRead.current?.add(rollKey(auditRoll));

      setRolls((prev) => (prev.some((r) => rollKey(r) === rollKey(auditRoll)) ? prev : [auditRoll, ...prev].slice(0, 50)));
    };

    socket.onDiceRolledSecret(handleSecretRollAudit);

    return () => {
      console.log('[DiceRoller] Cleaning up dice.rolled.secret listener');
      socket.off('dice.rolled.secret', handleSecretRollAudit);
    };
  }, [socket, userRole]);

  // Countdown timer for rate limit cooldown
  useEffect(() => {
    if (rateLimitCooldown <= 0) {
      isInCooldown.current = false;
      return;
    }

    const timer = setInterval(() => {
      setRateLimitCooldown((prev) => {
        if (prev <= 1) {
          setError(null);
          isInCooldown.current = false;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [rateLimitCooldown]);

  // Listen for dice history cleared event
  useEffect(() => {
    if (!socket) return;

    const handleHistoryCleared = () => {
      console.log('[DiceRoller] Dice history cleared by DM');
      setRolls([]);
    };

    socket.onDiceHistoryCleared(handleHistoryCleared);

    return () => {
      socket.off('dice.historyCleared', handleHistoryCleared);
    };
  }, [socket]);

  // ============================================
  // Roll Handlers
  // ============================================

  /** `saved` is the saved roll whose button was pressed; see rollLabels for what it changes. Says whether the roll went out. */
  const rollDice = (expr: string, saved?: SavedRoll): boolean => {
    const { characterName: rollCharacter, purpose: rollPurpose } = rollLabels({ characterName, purpose }, saved);
    if (isSpectator) {
      setError('Spectators watch the dice; they cannot roll.');
      return false;
    }
    // When session is paused, roll entirely client-side — no server, no DB, no GM visibility
    if (isPaused) {
      if (!user) return false;
      const validationError = diceExpressionProblem(expr);
      if (validationError) { setError(validationError); return false; }
      setError(null);
      setIsRolling(true);
      const localResult = rollLocally(expr, user, rollCharacter, rollPurpose);
      setRolls((prev) => [localResult, ...prev]);
      clearPendingRoll();
      return true;
    }

    // Normal online roll via WebSocket
    if (rateLimitCooldown > 0) {
      return false;
    }

    if (!socket?.isConnected()) {
      setError('Not connected to server');
      return false;
    }

    const validationError = diceExpressionProblem(expr);
    if (validationError) {
      setError(validationError);
      return false;
    }

    setError(null);
    setIsRolling(true);

    console.log('[DiceRoller] Rolling dice:', expr, 'secret:', isSecret);

    // Only the answer to this roll is this panel's to show: it used to take
    // every `error` on the socket as a refused roll, chat and token refusals
    // included.
    void socket
      .rollDice({
        expression: expr.trim(),
        characterName: rollCharacter || undefined,
        purpose: rollPurpose || undefined,
        secret: isSecret,
      })
      .then((answer) => {
        clearPendingRoll();
        if (answer.ok) return;
        setError(answer.error);
        // The server's flood ceiling: wait it out before rolling again.
        if (answer.error.startsWith('Rate limit exceeded') && !isInCooldown.current) {
          isInCooldown.current = true;
          setRateLimitCooldown(20);
        }
      });

    // Reset secret roll checkbox after rolling
    if (isSecret) {
      setIsSecret(false);
    }
    return true;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    rollDice(expression);
  };

  const handleQuickRoll = (expr: string, saved?: SavedRoll) => {
    setExpression(expr);
    return rollDice(expr, saved);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Enter while an input method is composing confirms the candidate.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      rollDice(expression);
    }
  };

  const handleClear = () => {
    setExpression('');
    setCharacterName('');
    setPurpose('');
    setError(null);
  };

  /**
   * The rolls actually drawn: what this viewer is entitled to, minus anything
   * their own "show secret rolls" preference hides.
   */
  const shownRolls = visibleRolls(rolls, user?.id, userRole === 'GM', showSecretRolls);

  // "Reroll (Inspiration)" under my newest roll, for a 5E character of mine
  // (or, for the GM, any) that holds inspiration, when the campaign's
  // inspiration effect rerolls. The list carries no sheets, so that
  // character's inspiration is loaded and kept current here.
  const rerollPick = user && !isPaused && !isSpectator && (campaign?.inspirationEffect ?? 'reroll') !== 'advantage'
    ? inspirationRerollPick(rolls, user.id, (campaign?.characters ?? []).filter((c) => c.gameSystem === 'FIFTH_EDITION' && canEditCharacterIn(user, c, campaign)))
    : null;
  const rerollCharacterId = rerollPick?.character.id;
  const [rerollInspiration, setRerollInspiration] = useState<{ id: string; count: number } | null>(null);
  useEffect(() => {
    if (!rerollCharacterId) return;
    let live = true;
    const take = (character: Character) => {
      if (live) setRerollInspiration({ id: character.id, count: inspirationCount((character.data as FifthEditionCharacterData | undefined)?.inspiration) });
    };
    api.getCharacter(rerollCharacterId).then(({ character }) => take(character)).catch(() => undefined);
    const onUpdated = (data: { characterId: string; character?: Character }) => {
      if (data.characterId === rerollCharacterId && data.character?.data) take(data.character);
    };
    socket?.on('character.updated', onUpdated);
    return () => { live = false; socket?.off('character.updated', onUpdated); };
  }, [rerollCharacterId, socket]);
  const rerollRollId = rerollPick && rerollInspiration?.id === rerollPick.character.id && rerollInspiration.count > 0 ? rerollPick.roll.id : undefined;

  /**
   * Spend one inspiration through the normal character update, then roll my newest roll again as it was. Spent first,
   * so two tabs (or a sheet change in between) never reroll twice on one inspiration; a roll that fails gives it back.
   */
  const rerolling = useRef(false);
  const rerollWithInspiration = async () => {
    if (!rerollPick || !socket || rerolling.current) return;
    const { roll, character } = rerollPick;
    const asPoints = campaign?.inspirationAsPoints ?? false;
    // The change applied to the sheet as stored now, again on a 409 (another write in between); null where none is left.
    const adjustBy = async (delta: number): Promise<number | null> => {
      for (let attempt = 0; ; attempt++) {
        const { character: fresh } = await api.getCharacter(character.id);
        const sheet = fresh.data as FifthEditionCharacterData;
        if (delta < 0 && inspirationCount(sheet.inspiration) < -delta) return null;
        const inspiration = adjustInspiration(sheet.inspiration, delta, asPoints);
        try {
          await api.updateCharacter(character.id, { data: { ...sheet, inspiration }, updatedAt: fresh.updatedAt });
          return inspirationCount(inspiration);
        } catch (e) {
          if (apiErrorStatus(e) !== 409 || attempt >= 4) throw e;
        }
      }
    };
    rerolling.current = true;
    setError(null);
    try {
      const left = await adjustBy(-1);
      if (left === null) {
        setRerollInspiration({ id: character.id, count: 0 });
        return;
      }
      setRerollInspiration({ id: character.id, count: left });
      setIsRolling(true);
      const answer = await socket.rollDice({
        expression: roll.expression,
        characterName: roll.characterName ?? undefined,
        ...inspirationRerollFields(roll),
        secret: roll.secret,
      });
      clearPendingRoll();
      if (!answer.ok) {
        setError(answer.error);
        const back = await adjustBy(1);
        if (back !== null) setRerollInspiration({ id: character.id, count: back });
      }
    } catch (e) {
      setError(`The inspiration could not be spent: ${errorSummary(e)}`);
    } finally {
      rerolling.current = false;
    }
  };

  /** Any secret roll this viewer could see — decides whether to offer the toggle. */
  const hasSecretRolls = rolls.some(
    (roll) => roll.secret && mayDisplayRoll(roll, user?.id, userRole === 'GM')
  );

  /**
   * Follow new rolls to the bottom, unless the reader has scrolled up to look
   * at something; a roll of their own brings them down anyway, as the chat
   * panel does for a message they send. Keyed on the newest roll, not the
   * count: the list keeps 50, so once full its length no longer changes.
   *
   * The jump is instant and made before the browser paints. A smooth scroll
   * passes through positions short of the bottom, and while the oldest roll
   * drops off the top the browser shifts the view to hold the reader's place;
   * either looked like the reader scrolling up, so two rolls arriving together
   * left the list one roll short. Scrolls the container rather than using
   * scrollIntoView, which would drag the whole sidebar with it — same reason
   * the chat panel does.
   */
  const newestRoll = shownRolls[0];
  const newestRollKey = newestRoll ? rollKey(newestRoll) : null;
  const newestIsMine = newestRoll !== undefined && newestRoll.userId === user?.id;
  useLayoutEffect(() => {
    const container = rollsContainerRef.current;
    if (!container || newestRollKey === null) return;
    if (!wasAtBottomRef.current && !newestIsMine) {
      setNewBelow(true);
      return;
    }
    container.scrollTo({ top: container.scrollHeight });
    wasAtBottomRef.current = true;
    setNewBelow(false);
  }, [newestRollKey, newestIsMine]);

  /**
   * A reader at the newest roll stays there as the log's box changes size: a
   * window made shorter, or on a phone the Dice sheet made full height and
   * half again. The browser keeps the scroll position, which put the newest
   * rolls below the view. The chat panel does the same.
   */
  useEffect(() => {
    const container = rollsContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (wasAtBottomRef.current) container.scrollTo({ top: container.scrollHeight });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const jumpToNewest = () => {
    rollsContainerRef.current?.scrollTo({ top: rollsContainerRef.current.scrollHeight });
    wasAtBottomRef.current = true;
    setNewBelow(false);
  };

  /**
   * Only scrolling up leaves the bottom, so a position short of it that the
   * reader did not scroll up to (the list growing under them) keeps them there.
   */
  const lastScrollTopRef = useRef(0);
  const handleRollsScroll = () => {
    const container = rollsContainerRef.current;
    if (!container) return;
    const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 50;
    if (atBottom) {
      wasAtBottomRef.current = true;
      setNewBelow(false);
    } else if (container.scrollTop < lastScrollTopRef.current) {
      wasAtBottomRef.current = false;
    }
    lastScrollTopRef.current = container.scrollTop;
  };

  const handleClearHistory = () => {
    setConfirmClear(true);
  };

  const handleConfirmClear = () => {
    setConfirmClear(false);
    void socket?.clearDiceHistory().then((answer) => {
      if (!answer.ok) setError(answer.error);
    });
  };

  // ============================================
  // Render
  // ============================================

  // The footer's controls, laid out below in one of two ways: the desktop's,
  // and the compact layout's, which leaves the log its room in a short sheet.
  // Each die is the approved square die button (ui/DieButton) named by its die, so d20 stays "d20"; a d100 has no solid, so
  // it takes the same square with its words.
  const quickRollButtons = QUICK_ROLLS.map((btn) => (
    <DieButton
      key={btn.label}
      expression={btn.expression}
      text={btn.label === 'd100' ? btn.label : undefined}
      mode={btn.label === 'd20' && mode !== 'normal' ? mode : undefined}
      aria-label={btn.label}
      title={btn.label}
      aria-description={btn.label === 'd20' && mode !== 'normal' ? `With ${mode === 'adv' ? 'advantage' : 'disadvantage'}` : undefined}
      onClick={() => {
        if (btn.label !== 'd20' || mode === 'normal') handleQuickRoll(btn.expression);
        // Look B: the mode counts for one d20, then falls back; a roll that did not go out keeps it.
        else if (handleQuickRoll(MODE_ROLL[mode])) setMode('normal');
      }}
      disabled={isRolling}
      className="touch-target disabled:cursor-not-allowed disabled:opacity-50"
    />
  ));

  /**
   * The seven dice, one row of 44 px squares, flush at both edges, d20 first, on every layout. On the compact layout (Robin,
   * 4.12.) they wait behind More options, so the half-height sheet shows a whole roll.
   */
  const diceRow = (
    <div key="dice" role="group" aria-label="Dice" className="grid grid-cols-[repeat(7,2.75rem)] justify-between">
      {quickRollButtons}
    </div>
  );

  // One soft button each; a long name wraps inside its button, never cut (its tooltip names the expression too).
  const presetButton = 'max-w-full whitespace-normal! py-2! h-auto! min-h-11 text-center leading-5';

  const specialRollButtons = SPECIAL_ROLLS.map((btn) => (
    <Button
      key={btn.label}
      type="button"
      variant="soft"
      onClick={() => handleQuickRoll(btn.expression)}
      disabled={isRolling}
      className={compact ? 'shrink-0' : undefined}
    >
      {btn.label}
    </Button>
  ));

  const savedRollButtons = macros.map((macro) => (
    <Button
      key={macro.id}
      type="button"
      variant="soft"
      onClick={() => handleQuickRoll(macro.expression, macro)}
      disabled={isRolling}
      title={[`${macro.name} — ${macro.expression}`, savedRollDetail(macro)].filter(Boolean).join(', ')}
      className={presetButton}
    >
      {macro.name}
    </Button>
  ));

  const savedButton = (
    <Button
      type="button"
      variant="soft"
      icon={Plus}
      onClick={() => setIsMacroManagerOpen(true)}
      title="Saved rolls — add, edit or delete"
      aria-label="Manage saved rolls"
      className={compact ? 'shrink-0' : undefined}
    >
      Saved
    </Button>
  );

  const expressionInput = (
    <Input
      ref={expressionRef}
      id="expression"
      type="text"
      value={expression}
      onChange={(e) => setExpression(e.target.value)}
      onKeyDown={handleKeyDown}
      placeholder="2d6+3"
      aria-label="Dice expression"
      // Read-only while a roll is on its way: disabled, it threw keyboard
      // focus to the page after every roll.
      readOnly={isRolling}
      aria-disabled={isRolling}
      className={cn('h-11 min-w-0 px-3 font-mono text-base read-only:opacity-50 read-only:cursor-not-allowed', compact ? 'flex-1 touch-target' : 'flex-1', look && 'w-full pr-11!')}
    />
  );

  const characterAndPurpose = (
    <div className="grid grid-cols-2 gap-3">
      <Input
        id="characterName"
        type="text"
        value={characterName}
        onChange={(e) => setCharacterName(e.target.value)}
        placeholder="Character"
        aria-label="Character name"
        // The longest name and purpose the server stores with a roll.
        maxLength={MAX_ROLL_CHARACTER_NAME_LENGTH}
        // Read-only while a roll is on its way: disabled, it threw keyboard
        // focus to the page after every roll.
        readOnly={isRolling}
        aria-disabled={isRolling}
        className={cn('h-11 min-w-0 px-3 text-base read-only:opacity-50 read-only:cursor-not-allowed', compact && 'touch-target')}
      />

      <Input
        id="purpose"
        type="text"
        value={purpose}
        onChange={(e) => setPurpose(e.target.value)}
        placeholder="Purpose"
        aria-label="Purpose"
        maxLength={MAX_ROLL_PURPOSE_LENGTH}
        readOnly={isRolling}
        aria-disabled={isRolling}
        className={cn('h-11 min-w-0 px-3 text-base read-only:opacity-50 read-only:cursor-not-allowed', compact && 'touch-target')}
      />
    </div>
  );

  // Closed, More options names what the next roll still carries that it hides.
  const optionsInUse = [
    ...(characterName.trim() ? ['Character'] : []),
    ...(purpose.trim() ? ['Purpose'] : []),
    ...((compact || look === 'a') && isSecret ? ['Secret'] : []),
    ...(mode === 'adv' ? ['Advantage'] : mode === 'dis' ? ['Disadvantage'] : []),
  ];
  const moreOptionsLabel = !moreOptions && optionsInUse.length > 0 ? `More options: ${optionsInUse.join(', ')}` : 'More options';

  // Not "only you": the server sends every secret roll to the GM as well,
  // deliberately, for audit and dispute resolution. Saying otherwise promises
  // a privacy the app does not provide.
  const secretRoll = (
    <Row
      flush
      title="Secret Roll"
      line="Hidden from other players"
      trailing={<OnOff label="Secret Roll" checked={isSecret} onChange={setIsSecret} disabled={isRolling} />}
    />
  );

  const rollButton = (
    <Button
      type="submit"
      variant="soft-accent"
      disabled={isRolling || !expression.trim() || rateLimitCooldown > 0}
      className="shrink-0"
    >
      {isRolling ? (
        <>
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
          >
            <Dices className="size-4 shrink-0" aria-hidden="true" />
          </motion.div>
          <span className={CAP}>Rolling...</span>
        </>
      ) : (
        <>
          {/* Looks A and B give its room to the field, which holds the clear button. */}
          {!look && <Send className="size-4 shrink-0" aria-hidden="true" />}
          <span className={CAP}>Roll</span>
        </>
      )}
    </Button>
  );

  const clearFieldsButton = (
    <Button
      type="button"
      variant="soft"
      iconOnly
      icon={RotateCcw}
      onClick={handleClear}
      disabled={isRolling}
      className="shrink-0"
      title="Clear all fields"
      aria-label="Clear all fields"
    />
  );

  const moreOptionsButton = (
    <Button
      type="button"
      variant="soft"
      onClick={() => setMoreOptions((open) => !open)}
      aria-expanded={moreOptions}
      aria-controls="dice-more-options"
      aria-label={moreOptionsLabel}
      title={moreOptionsLabel}
      className="shrink-0"
    >
      <ChevronDown className={cn('size-4 shrink-0 transition-transform', moreOptions && 'rotate-180')} aria-hidden="true" />
      {/* Short, to share the row; what it hides that the next roll carries is counted, and named in its name. */}
      <span className={CAP}>{!moreOptions && optionsInUse.length > 0 ? `More (${optionsInUse.length})` : 'More'}</span>
    </Button>
  );

  // Only worth offering once there is a secret roll to hide. Purely a view
  // preference over rolls this person may already see. A ghost icon button (a head's action; on the compact layout it
  // stands with Clear under the controls), named by its word, its tooltip saying what it does; accent ink while the
  // secret rolls are hidden.
  const secretRollsToggle = hasSecretRolls && (
    <IconButton
      ghost
      icon={showSecretRolls ? Eye : EyeOff}
      label="Secret"
      onClick={() => setShowSecretRolls((show) => !show)}
      aria-pressed={showSecretRolls}
      className={showSecretRolls ? undefined : 'bg-fill text-brand-ink'}
      title={
        showSecretRolls
          ? 'Hide secret rolls in this list (only affects your view)'
          : 'Show secret rolls in this list (only affects your view)'
      }
    />
  );

  // GM only. A ghost icon button too, danger ink on the pointer.
  const clearHistoryButton = userRole === 'GM' && rolls.length > 0 && (
    <IconButton
      ghost
      tone="danger"
      icon={Trash2}
      label="Clear"
      onClick={handleClearHistory}
      title="Clear all roll history"
    />
  );

  // ── Looks A and B: one order at every width, the field first; on the compact layout all but that row waits behind More. ──
  const savedRolls = {
    rolls: [ABILITY_SCORE, ...macros],
    onRoll: (roll: SavedRoll) => { handleQuickRoll(roll.expression, roll); },
    onManage: () => setIsMacroManagerOpen(true),
    disabled: isRolling,
  };
  /** Clears the expression, Character and Purpose, as ever; an X in the field, only while a formula is typed. */
  const fieldWithClear = (
    <div className="relative min-w-0 flex-1">
      {expressionInput}
      {expression && (
        <IconButton
          ghost
          size="box"
          icon={X}
          label="Clear all fields"
          title="Clear all fields"
          onClick={() => { handleClear(); expressionRef.current?.focus(); }}
          disabled={isRolling}
          className="absolute right-0 top-0 hover:bg-transparent!"
        />
      )}
    </div>
  );
  // pb: the switch's hit area overhangs its row, which made the short controls scroll.
  const details = <>{characterAndPurpose}<div className="pb-1.5">{secretRoll}</div></>;
  const detailsSet = [characterName.trim(), purpose.trim(), isSecret && 'Secret'].filter((part): part is string => !!part);
  const lookControls = look && (
    <>
      <div key="expression" className="flex gap-u8">
        {fieldWithClear}
        {rollButton}
        {(compact || look === 'a') && moreOptionsButton}
      </div>
      <div
        key="more"
        id={compact ? 'dice-more-options' : undefined}
        hidden={compact && !moreOptions}
        onFocus={compact ? () => setMoreOptions(true) : undefined}
        className={cn('[&>*+*]:mt-3', compact && !moreOptions && 'hidden')}
      >
        {diceRow}
        {look === 'a' ? (
          <>
            <div className="grid grid-cols-2 gap-u8">
              {([['Advantage', MODE_ROLL.adv], ['Disadvantage', MODE_ROLL.dis]] as const).map(([label, expr]) => (
                <Button key={label} type="button" variant="soft" onClick={() => handleQuickRoll(expr)} disabled={isRolling} className="px-2!">
                  <DieIcon face={20} size={20} />
                  <span className={CAP}>{label}</span>
                </Button>
              ))}
            </div>
            <SavedRollRows {...savedRolls} />
            <div id={compact ? undefined : 'dice-more-options'} hidden={!moreOptions} onFocus={() => setMoreOptions(true)} className={cn('row-group row-group-ruled mt-0! [&>*+*]:mt-3', !moreOptions && 'hidden')}>{details}</div>
          </>
        ) : (
          <>
            <ChoiceSegments label="Next d20" hideLabel fit value={mode} options={MODES} onChange={setMode} disabled={isRolling} />
            {/* Two rows of one kind, a line that opens something: the saved rolls' menu, the details. Ruled, as every list. */}
            <div className="row-group row-group-ruled mt-u16!">
              {/* Not .select-rows: its line goes away under an open or hovered row, and these two stay ruled. */}
              <ul className="[&>li+li]:border-t [&>li+li]:border-(--row-rule)">
                <li>
                  <SavedRollsMenu {...savedRolls} row label="Saved rolls" className="-mt-3">
                    <span className="min-w-0 flex-1">
                      <RowText title={<>Saved rolls<span className="ml-2 font-normal text-ink-muted">{savedRolls.rolls.length}</span></>} />
                    </span>
                  </SavedRollsMenu>
                </li>
                <li>
                  <button
                    type="button"
                    aria-expanded={detailsOpen}
                    aria-controls="dice-details"
                    onClick={() => setDetailsOpen((open) => !open)}
                    className={SELECT_ROW_BUTTON}
                  >
                    <span className="min-w-0 flex-1">
                      <RowText
                        title="Details"
                        line={!detailsOpen && detailsSet.length > 0
                          ? <span className="library-row-parts text-sm">{detailsSet.map((part, i) => <span key={i}>{part}</span>)}</span>
                          : 'Character, purpose, secret roll'}
                      />
                    </span>
                    <ChevronDown aria-hidden="true" className={cn('size-5 shrink-0 text-ink-muted transition-transform', detailsOpen && 'rotate-180')} />
                  </button>
                  {/* As More options: a box here with the keyboard stays in sight when a tablet is turned. */}
                  <div id="dice-details" hidden={!detailsOpen} onFocus={() => setMoreOptions(true)} className={cn('[&>*+*]:mt-3', !detailsOpen && 'hidden')}>{details}</div>
                </li>
              </ul>
            </div>
          </>
        )}
        {/* Where no panel header holds them, as today. */}
        {compact && !wideHeader && (secretRollsToggle || clearHistoryButton) && (
          <div className="flex items-center justify-end gap-u8">{secretRollsToggle}{clearHistoryButton}</div>
        )}
      </div>
    </>
  );

  return (
    <>
    {campaign?.id && (
      <DiceMacroManager
        isOpen={isMacroManagerOpen}
        onClose={() => setIsMacroManagerOpen(false)}
        campaignId={campaign.id}
        initialExpression={expression}
        onMacrosChanged={setMacros}
      />
    )}

    <ConfirmDialog
      isOpen={confirmClear}
      title="Clear Roll History"
      message="Clear all roll history for everyone? This cannot be undone."
      confirmLabel="Clear History"
      variant="danger"
      onConfirm={handleConfirmClear}
      onCancel={() => setConfirmClear(false)}
    />
    <div className="h-full flex flex-col relative">
      {/* Header. The compact layout's sheet names the panel already, so
          there the log starts at the top, and Secret and Clear go under the
          controls. */}
      {wideHeader && createPortal(<>{secretRollsToggle}{clearHistoryButton}</>, wideHeader)}
      {!compact && !wideHeader && (
      <div className="shrink-0 pb-4">
        <div className="flex items-center justify-between">
          <BlockHeader as="h3" icon={Dices} size={16} bold>Dice Roller</BlockHeader>
          <div className="flex items-center gap-u8">
          {secretRollsToggle}
          {clearHistoryButton}
          </div>
        </div>
      </div>
      )}

      {/* Roll list — a running log, oldest first, like the chat beside it.
          It takes the room the controls leave and is the panel's one scroll
          area; on the compact layout the controls keep their own height. */}
      {/* -mb-3: the last row's own 12 px of air is the log's end, so the controls' hairline stands 16 px of ink under it. */}
      <div className="relative flex-1 min-h-0 flex flex-col -mb-3">
      <div
        ref={rollsContainerRef}
        onScroll={handleRollsScroll}
        role="log"
        aria-live={historyIn ? 'polite' : 'off'}
        aria-label="Dice rolls"
        aria-relevant="additions"
        className="flex-1 overflow-y-auto min-h-0"
      >
        {rolls.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 h-full text-center p-4">
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-full ring-2 ring-inset ring-ink-muted">
              <Dices className="size-5 text-ink-muted" />
            </span>
            <p className={cn('text-sm leading-5 text-ink-muted', CAP)}>
              No rolls yet. Roll some dice to get started!
            </p>
          </div>
        ) : (
          // Oldest at the top, newest at the bottom, like the chat panel beside
          // it. `shownRolls` is newest-first in state, so this reverses a copy
          // rather than mutating it. The rows are the app's (ui/Row) in a ruled
          // list: 12 px of air over and under each, a hairline between, and the
          // first and last rows' air given back. One total column for the log.
          <div className="row-list" style={{ '--roll-total': `${Math.max(2, ...shownRolls.map((r) => String(r.result).length))}ch` } as React.CSSProperties}>
            {[...shownRolls].reverse().map((roll) => (
              <Fragment key={rollKey(roll)}>
              <DiceResult
                roll={roll}
                isCurrentUser={user?.id === roll.userId}
                rollerIsGM={roll.userId !== null && gmUserIds.has(roll.userId)}
                dense
              />
              {roll.id !== undefined && roll.id === rerollRollId && (
                <div className="flex justify-end pt-u4 pb-u12">
                  <Button
                    type="button"
                    variant="soft"
                    icon={RotateCcw}
                    onClick={() => void rerollWithInspiration()}
                    disabled={isRolling || rateLimitCooldown > 0}
                  >
                    Reroll (Inspiration)
                  </Button>
                </div>
              )}
              </Fragment>
            ))}
            {shownRolls.length === 0 && (
              <p className="text-sm leading-5 text-ink-muted text-center py-6">
                Secret rolls are hidden. Use the eye button to show them.
              </p>
            )}
            <div ref={rollsEndRef} />
          </div>
        )}
      </div>
      {newBelow && <JumpToNewest onClick={jumpToNewest} />}
      </div>

      {/* Input Area: a block of its own under a hairline (the app's ruled group, index.css ROWS), 16 px of ink on each side
          of it. The controls never scroll as they are; only More options open on a very short half sheet can take them
          past four fifths of the panel. Its parts are 12 px apart. */}
      <div className={cn('row-group row-group-ruled shrink-0', compact && 'max-h-[80%] overflow-y-auto overscroll-contain', look && compact && LOOK_SCROLLER, '[&>*+*]:mt-3')}>
        {/* Paused notice: rolls still work, but only in this browser */}
        {isPaused && (
          <p className="text-sm leading-5 text-warning-ink">
            Session paused: rolls from this tab stay on your own screen.
          </p>
        )}
        {isSpectator && (
          <p className="text-sm leading-5 text-ink-muted">
            You are watching this campaign: the dice are the players' to roll.
          </p>
        )}
        {/* Error Message */}
        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-start gap-2 text-danger-ink text-sm leading-5"
            >
              <AlertCircle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* On the desktop the seven dice stand over the expression; on the
            compact layout they are the first thing behind More options. */}
        {!look && !compact && diceRow}

        {/* The expression, Roll and More options, then what More options hides.
            The two arrangements put the same parts in different places; each
            part has a key, so a change of arrangement keeps its element and
            the keyboard (a turned tablet once put the focus from Character on
            Secret Roll). */}
        <form onSubmit={handleSubmit} className="[&>*+*]:mt-3">
          {lookControls || (<>
          <div key="expression" className="flex gap-u8">
            {expressionInput}
            {rollButton}
            {compact ? moreOptionsButton : clearFieldsButton}
          </div>
          {!compact && (
            // The other rolls stay in sight on the desktop. Each row fills the
            // width, flush at both edges: the buttons share it equally (one
            // wider than its share keeps its words and wraps inside).
            <div key="chips" className="flex flex-wrap gap-u8 *:flex-auto *:justify-center">
              {specialRollButtons}
              {savedRollButtons}
              {savedButton}
              {moreOptionsButton}
            </div>
          )}
          {!compact && (
            <div key="secret">{secretRoll}</div>
          )}
          <div
            key="more"
            id="dice-more-options"
            hidden={!moreOptions}
            // A box here with the keyboard opens More options, so a turn of a
            // tablet leaves the box being typed in on screen.
            onFocus={() => setMoreOptions(true)}
            className={cn('[&>*+*]:mt-3', !moreOptions && 'hidden')}
          >
            {compact && diceRow}
            {compact && (
              <div className="flex flex-wrap gap-u8 *:flex-auto *:justify-center">
                {specialRollButtons}
                {savedRollButtons}
                {savedButton}
              </div>
            )}
            <Fragment key="character-and-purpose">{characterAndPurpose}</Fragment>
            {compact && (
              <>
                {secretRoll}
                <div className="flex items-center justify-end gap-u8">
                  {clearFieldsButton}
                  {/* Unless the panel's header holds them. */}
                  {!wideHeader && secretRollsToggle}
                  {!wideHeader && clearHistoryButton}
                </div>
              </>
            )}
          </div>
          </>)}
        </form>

        {/* The countdown after too many rolls. */}
        {rateLimitCooldown > 0 && (
          <div className="text-sm leading-5 text-danger-ink">
            You may roll again in: {rateLimitCooldown} second{rateLimitCooldown !== 1 ? 's' : ''}
          </div>
        )}
      </div>

      {/* Secret roll popup: the confirmation that my own secret roll landed */}
      <Modal
        open={secretRollResult !== null}
        onClose={() => setSecretRollResult(null)}
        title="Secret Roll"
        icon={EyeOff}
        size="sm"
        footer={
          <Button type="button" variant="soft-accent" onClick={() => setSecretRollResult(null)}>
            Close
          </Button>
        }
      >
        <p className="text-sm leading-5 text-ink-muted -mt-4 mb-4">
          {userRole === 'GM' ? 'Hidden from the players' : 'Hidden from other players — your DM can still see it'}
        </p>
        {secretRollResult && (
          <DiceResult
            roll={secretRollResult}
            isCurrentUser={true}
            rollerIsGM={userRole === 'GM'}
          />
        )}
      </Modal>
    </div>
    </>
  );
}
