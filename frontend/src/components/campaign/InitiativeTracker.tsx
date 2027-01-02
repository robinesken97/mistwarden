/**
 * Initiative Tracker
 * Displays and controls combat turn order for all campaign participants.
 *
 * GM sees: full controls (add/remove combatants, set/roll initiative, next turn, end combat)
 * Players see: read-only ordered list with current turn highlighted
 *
 * Architecture:
 * - Server holds canonical CombatState in memory (initiativeState.ts)
 * - Any mutation emits the full updated state back to all campaign members via 'initiative.state'
 * - CampaignPage's useInitiativeSync() owns the subscription and mirrors that
 *   state into the game store; this panel and the map's active-token ring are
 *   both readers. Mutations still emit straight from here.
 */

import Unfold, { UNFOLD_SURFACE } from '@/components/ui/Unfold';
import { HiddenMark } from '@/components/ui/HiddenMark';
import { hitDieSpendAtTable } from '@/utils/hitDice';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useId, useMemo, type ReactNode } from 'react';
import {
  Bomb,
  Check,
  Swords,
  Play,
  SkipForward,
  GripVertical,
  Ellipsis,
  UserPlus,
  PawPrint,
  Castle, CircleX, Zap,
  Clock, Dices, EyeOff, SkipBack, Trophy, Users
} from 'lucide-react';
import TitleTile from '@/components/ui/TitleTile';
import { useStatBlockCards } from './map/statCardSlots';
import { HitPointsControl } from './tokenCard/HitPointsForm';
import { OPEN_ROW } from './HitPointRow';
import ScenesMenu from './ScenesMenu';
import { MORE_DOTS } from './npcEditor/shared';
import { AddLine } from '@/components/sheet/tab-effects/AddRows';
import { DieIcon } from '@/components/ui/DieButton';
import ActionIcon from '@/components/ui/ActionIcon';
import StateIcon from '@/components/ui/StateIcon';
import Tooltip from '@/components/ui/Tooltip';
import { tokenStates, type TokenState } from '@/utils/tokenStates';
import { hpTier } from '@/utils/tokenColours';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTokenListIgnoringMovement, useCombatState, usePeekTokenId, useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { TURN_CARDS_OPEN, type TurnPassAnswer } from '@/services/socket';
import { useToast } from '@/contexts/ToastContext';
import { tokenRollFields, useTableRoll } from '@/hooks/useTableRoll';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import { useLongPress } from '@/hooks/useLongPress';
import { usePending } from '@/hooks/usePending';
import { showRowWhileDraggedByGrip } from '@/utils/rowDrag';
import { api } from '@/services/api';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Modal, { ModalLead } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { Hint } from '@/components/ui/Block';
import StatusPill from '@/components/ui/StatusPill';
import { RowText, RowGroup, Row } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import { groupCreatures } from '@/utils/creatureGroups';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import CharacterContextMenu from '@/components/campaign/CharacterContextMenu';
import type { FlatMenuItem, MenuItem } from '@/components/ui/menu';
import CharacterRollPicker from '@/components/campaign/CharacterRollPicker';
import NpcRollPicker from '@/components/campaign/NpcRollPicker';
import PartySneak from '@/components/campaign/PartySneak';
import PassTime from '@/components/campaign/PassTime';
import AskCheckDialog from '@/components/campaign/AskCheckDialog';
import AwardXp, { type XpCreature } from '@/components/campaign/AwardXp';
import EncounterLine from '@/components/campaign/EncounterLine';
import StealthWindow from '@/components/campaign/StealthWindow';
import TurnLine from '@/components/campaign/TurnLine';
import { HIDE, HIDE_HINT, hideWithStealth, STOP_HIDING, stopHiding } from '@/components/campaign/sneaking';
import { useBeforeFight } from '@/stores/beforeFightStore';
import { openSheet } from '@/stores/openSheetStore';
import { pressTarget, takesCreatures, useTargets } from '@/stores/targetStore';

import type { CombatantEntry, Token } from '@/types';
import type { SurpriseSuggestAck } from '@/types/initiativeTools';
import { CampaignRole, TokenType } from '@/types';
import { tokenDisplayName, tokenPublicName, characterRollPublicName } from '@/utils/tokenDisplayName';
import type { DamageRollPart } from '@/utils/rules/effects/damageParts';
import type { RollTerm } from '@/utils/rules/effects/rollTerms';
import { creatureRollTerms } from '@/components/campaign/npc-stat-blocks/statBlockProficiency';
import { controlsToken } from '@/utils/tokenOwnership';
import { campaignHasCharacter, canRollTokenCharacter } from '@/utils/tokenCharacter';
import { useAskRoll } from '@/components/sheet/useAskRoll';
import { readSheetView, useSheetView } from '@/components/sheet/useSheetView';
import { LOOK_AGAIN } from '@/utils/encounterCard';
import { RING_INK } from '@/utils/spellKinds';
import { resolveCharacterInitiative } from '@/utils/rules/initiative';
import { scrollToRow } from '@/utils/scrollToRow';
import type { TypedRoll } from '@/types';
import { playedGameSystem } from '@/constants/game-systems';
import { useAreasOnScreen } from './map/areasOnScreen';
import type { MapArea } from '@/types/areas';
import CombatantPicture, { combatantDown, DownMark, tokenPictureEntry } from './CombatantPicture';
import { PartsLine } from '@/components/ui/TermParts';
import { tourAnchor } from './tour/tourSteps';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// AddCombatantModal — GM picks a map token to add to initiative
// ---------------------------------------------------------------------------

/** The most tokens one group roll takes (backend validators/initiative.ts). */
const GROUP_ROLL_MAX = 100;

/** What each kind of token is called where a list names it. */
const TOKEN_TYPE_NAMES: Record<TokenType, string> = {
  [TokenType.PLAYER]: 'Player',
  [TokenType.NPC]: 'NPC',
  [TokenType.OBJECT]: 'Object',
};

interface AddCombatantModalProps {
  open: boolean;
  tokens: Token[];
  combatantIds: Set<string>;
  onAdd: (token: Token) => void;
  /** Calls back when the server refuses something; answers with the end of it. */
  onRefusal: (told: () => void) => () => void;
  onClose: () => void;
}

function AddCombatantModal({ open, tokens, combatantIds, onAdd, onRefusal, onClose }: AddCombatantModalProps) {
  // Who was in the order as it opened stays out of the list. Who joins while it is open keeps its row, marked: the next press is for the next creature.
  const [before, setBefore] = useState<ReadonlySet<string>>(new Set());
  const [pressed, setPressed] = useState<ReadonlySet<string>>(new Set());
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    setBefore(new Set(combatantIds));
    setPressed(new Set());
  }
  // A refusal names no request: whoever is not in the order by then can be pressed again.
  useEffect(() => (open ? onRefusal(() => setPressed(new Set())) : undefined), [open, onRefusal]);
  const available = tokens.filter((t) => !before.has(t.id) && t.visible);

  return (
    <Modal icon={UserPlus} open={open} onClose={onClose} title="Add combatant" size="sm" footer={<Button onClick={onClose}>Done</Button>}>
      {/* No scroll area of its own: the dialog scrolls, as Start Combat's does. */}
      <div>
        {available.length === 0 ? (
          <ModalLead>Every token that is not hidden is in the order. Add a hidden one from its menu on the map.</ModalLead>
        ) : (
          // Party first, then Friendly, Indifferent, Hostile and Objects with their counts, as Start Combat lists them (one group alone has no head).
          groupCreatures(available, (t) => ({ type: t.type, disposition: t.disposition, name: t.name })).map((group, _i, groups) => (
            <RowGroup key={group.key} as="div" title={groups.length > 1 ? group.label : undefined} count={groups.length > 1 ? group.items.length : undefined}>
              {group.items.map((token) => (
                <div key={token.id} data-row-item="">
                  <button
                    type="button"
                    aria-disabled={combatantIds.has(token.id) || pressed.has(token.id) || undefined}
                    onClick={() => {
                      if (combatantIds.has(token.id) || pressed.has(token.id)) return;
                      setPressed((now) => new Set(now).add(token.id));
                      onAdd(token);
                    }}
                    className="row row-lead row-fill w-full text-left hover:before:bg-moss-green/10"
                  >
                    <span className="row-ring">
                      <CombatantPicture entry={tokenPictureEntry(token)} token={token} down={false} slot decorative />
                    </span>
                    <RowText
                      title={token.name}
                      // The group head says what it is; the kind word stays only where one group alone has no head.
                      tag={groups.length > 1 ? undefined : TOKEN_TYPE_NAMES[token.type ?? TokenType.NPC]}
                    />
                    {combatantIds.has(token.id) && <Check role="img" aria-label="In the order" className="size-4 shrink-0 text-brand-ink" />}
                  </button>
                  {/* No initiative is shown here on purpose: a combatant joins as "—" and takes its place when something rolls. */}
                </div>
              ))}
            </RowGroup>
          ))
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// CombatantRow
// ---------------------------------------------------------------------------

/** The name's cap trim inside its button, so its second line is 12 px of ink below it (the button's 44 px overhang: touch-hit). */
const NAME_TRIM = '[text-box:trim-both_cap_alphabetic]';
const TRIM = NAME_TRIM;

/** The row whose turn it is (sketch tisch-panels 4): the lighter surface, no hairline against it. First in the list: 8 px from the head's word to it. */
const ACTIVE_ROW = 'mx-[-0.5rem] my-0.5 rounded-xl bg-fill-on px-2 first:mt-1 [--turn-gap:var(--color-fill-on)] [--row-rule:transparent] [&+[data-row-item]]:[--row-rule:transparent]';

/** Green over half, amber from a quarter, red below, as the sketch's dot before the hit points. */
const TIER_DOT = { full: 'bg-success-ink', good: 'bg-success-ink', low: 'bg-warning-ink', critical: 'bg-danger-ink' } as const;

/** Behind the name: up to three state symbols, Surprised the first of them, the rest as a count (Robin 23.12.). */
function StateMarks({ states, surprised }: { states: TokenState[]; surprised: boolean }) {
  if (states.length === 0 && !surprised) return null;
  const room = surprised ? 2 : 3;
  const rest = states.slice(room);
  return (
    <span className="inline-flex items-center gap-1" data-states="">
      {surprised && <ActionIcon name="surprised" size={16} label="Surprised" className={RING_INK.harms} />}
      {states.slice(0, room).map((state) => <StateIcon key={`${state.icon}:${state.name}`} name={state.icon} size={16} label={state.name} className={RING_INK[state.ring]} />)}
      {rest.length > 0 && <Tooltip content={rest.map((s) => s.name).join(', ')} tap><span className={cn('text-sm font-normal text-ink-muted', TRIM)}>+{rest.length}</span></Tooltip>}
    </span>
  );
}

/** What moved a combatant one place, which keeps the cursor after the move. */
type MoveControl = 'grip' | 'menu';

interface CombatantRowProps {
  /** The token on screen, for its symbol; absent for a combatant on another map. */
  token?: Token;
  entry: CombatantEntry;
  isActive: boolean;
  /** This token is being pointed at — from this list, or from the map. */
  isPeeked: boolean;
  isGM: boolean;
  /** The primary pointer is a finger: the GM drags the row by its grip only. */
  coarsePointer: boolean;
  /**
   * Whether this viewer may roll initiative for this combatant. True for the GM
   * on every row, and for a player only on a token they control — so a player
   * sees one die, beside their own name.
   */
  canRoll: boolean;
  /** A press on the die opens the value's box: the player types the total of real dice. */
  /** A player's roll with real dice (the character's switch), as they typed it. */
  onTyped: (tokenId: string, typed: TypedRoll) => void;
  isDragOver: boolean;
  /** Id of the hidden hint that tells a keyboard user how the grip moves a row. */
  reorderHintId: string;
  onSetInitiative: (tokenId: string, value: number | null) => void;
  onRoll: (tokenId: string) => void;
  onDragStart: (e: React.DragEvent, tokenId: string) => void;
  onDragOver: (e: React.DragEvent, tokenId: string) => void;
  onDrop: (e: React.DragEvent, tokenId: string) => void;
  onDragEnd: () => void;
  /** Move this combatant one place up (-1) or down (1), from the control named, which keeps the cursor. */
  onMove: (tokenId: string, step: -1 | 1, from: MoveControl) => void;
  /** Right-clicking the row, or a finger's long-press on it, offers this viewer something: the sheet, rolls, or the GM's actions. */
  hasMenu: boolean;
  /** The menu offers the combatant's character sheet. */
  hasSheet: boolean;
  /** Open the row's menu at a point; `byKeyboard` puts the cursor in it. */
  onOpenMenu: (tokenId: string, x: number, y: number, byKeyboard: boolean, above?: number) => void;
  /** Who controls the creature now through an effect (Dominate Person). */
  controller?: string;
  /** The character this companion stands right behind in the order (told to the GM alone). */
  after?: string;
  states: TokenState[];
  surprised: boolean;
  /** The GM's opened row: the hit points under it, with the row's whole menu behind "...". */
  open: boolean;
  /** Given where a press on the row opens its hit points (the GM, a token with them on this map). */
  onToggle?: () => void;
  /** The rest of the opened row's "..." menu. */
  more: MenuItem[];
  /** The menu's "Set initiative": the value's box opens. */
  editRequested: boolean;
  onEditStarted: () => void;
}

/**
 * Where a right-click opens the menu. One from the keyboard (the menu key, or
 * Shift+F10) has no pointer position, so the menu opens under the element.
 */
function menuPoint(e: React.MouseEvent): { x: number; y: number; byKeyboard: boolean; above?: number } {
  if (e.clientX === 0 && e.clientY === 0) {
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    return { x: rect.left, y: rect.bottom, byKeyboard: true, above: rect.top };
  }
  return { x: e.clientX, y: e.clientY, byKeyboard: false };
}

function CombatantRow({
  token, entry, isActive, isPeeked, isGM, coarsePointer, canRoll, onTyped, isDragOver, reorderHintId,
  onSetInitiative, onRoll, onDragStart, onDragOver, onDrop, onDragEnd, onMove,
  hasMenu, hasSheet, onOpenMenu, controller, after, states, surprised, open, onToggle, more, editRequested, onEditStarted,
}: CombatantRowProps) {
  const [editing, setEditing] = useState(false);
  const [inputVal, setInputVal] = useState(entry.initiative !== null ? String(entry.initiative) : '');
  const inputRef = useRef<HTMLInputElement>(null);
  const valueButtonRef = useRef<HTMLButtonElement>(null);
  // Enter and Escape hand the cursor back to the value; a click elsewhere
  // (the input's blur) leaves it where the click put it.
  const refocusValue = useRef(false);
  const name = tokenDisplayName(entry);
  // With real dice (the character's switch) a player types what the die shows, and the window adds their initiative bonus.
  const { realDice } = useSheetView(entry.characterId ?? '');
  const typesRoll = !isGM && !!entry.characterId && !!realDice;
  const { campaign } = useCampaign();
  const asked = useAskRoll();
  const typeRoll = async () => {
    // Not readable, or in another form: the whole total is typed.
    const sheet = await api.getCharacter(entry.characterId!).then((r) => r.character.data as { hp?: { form?: unknown } }, () => null);
    const known = sheet && !sheet.hp?.form ? resolveCharacterInitiative(campaign?.gameSystem, sheet, campaign ? { automation: campaign.automation, rules: campaign.rules, tokenConditions: token?.conditions, trackEncumbrance: campaign.trackEncumbrance } : undefined) : null;
    // A fixed score rolls nothing, so there is nothing to type.
    if (known?.kind === 'fixed') return onRoll(entry.tokenId);
    const typed = await asked.typedRoll(known && 'expression' in known ? known.expression : null, 'Initiative', { icon: Zap });
    if (typed) onTyped(entry.tokenId, typed);
  };
  // From the hit points this viewer sees, else from what the server says in their place.
  const down = combatantDown(entry);
  const hidden = isGM && token?.visible === false;
  // A finger held on the row opens its menu, as a right-click does; the grip
  // and an input being typed in never long-press.
  const longPress = useLongPress((at) => onOpenMenu(entry.tokenId, at.clientX, at.clientY, false));
  // On a touch screen the row drags by its grip only, so the long-press is
  // free to open the menu: an iPad's own drag would otherwise lift the row
  // at about the same moment.
  const rowDrags = isGM && !coarsePointer;

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
    } else if (refocusValue.current) {
      refocusValue.current = false;
      valueButtonRef.current?.focus();
    }
  }, [editing]);

  useEffect(() => {
    if (!editRequested) return;
    if (typesRoll) void typeRoll();
    else setEditing(true);
    onEditStarted();
    // Only a new request opens it: `typeRoll` is made anew on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequested, onEditStarted]);

  // Sync external changes (e.g. another GM updates value)
  useEffect(() => {
    if (!editing) setInputVal(entry.initiative !== null ? String(entry.initiative) : '');
  }, [entry.initiative, editing]);

  function commitEdit() {
    setEditing(false);
    const parsed = parseInt(inputVal, 10);
    const newVal = isNaN(parsed) ? null : parsed;
    if (newVal !== entry.initiative) {
      onSetInitiative(entry.tokenId, newVal);
    }
  }

  /** Drag handle (GM): shown to a finger, and to a keyboard while it has the focus. Its Up and Down arrow keys move the row one place. */
  const grip = isGM && (
    <button
      type="button"
      data-grip-token={entry.tokenId}
      data-drag-grip
      draggable
      aria-label={`Move ${name}`}
      aria-describedby={reorderHintId}
      title="Drag to reorder."
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          // The map nudges selected walls on these keys at the window.
          e.preventDefault();
          e.stopPropagation();
          onMove(entry.tokenId, e.key === 'ArrowUp' ? -1 : 1, 'grip');
        }
      }}
      className={cn(
        'shrink-0 inline-flex items-center justify-center rounded-sm text-ink-muted cursor-grab active:cursor-grabbing focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand/50',
        coarsePointer ? 'relative z-10 -my-0.5 -ml-4 -mr-5 size-11' : 'absolute inset-y-0 -left-4 w-4 opacity-0 focus-visible:opacity-100',
      )}
    >
      <GripVertical className="size-4" aria-hidden="true" />
    </button>
  );

  // While an action's targets are chosen, a press on the row takes this creature and does nothing else (targetStore.ts).
  const taking = useTargets(takesCreatures);
  const take = () => pressTarget(entry.tokenId);

  const nameButton = (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button
      type="button"
      data-combatant-name={entry.tokenId}
      {...props}
      className="max-w-full touch-hit min-h-0! min-w-0! text-left rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand/50"
    >
      {/* A block of its own, so the cap trim applies (a button's own text box is not trimmed). */}
      <span className={cn('block', NAME_TRIM)}>{name}</span>
    </button>
  );

  const shown = entry.hp && (entry.hp.form ?? entry.hp);
  return (
    <div data-row-item="" data-tour={tourAnchor('turn', name)} className={cn(UNFOLD_SURFACE, open ? cn(OPEN_ROW, 'first:mt-1 [--turn-gap:var(--color-fill-on)]') : isActive && ACTIVE_ROW)}>
    <Row
      draggable={rowDrags}
      onDragStart={isGM ? (e) => {
        showRowWhileDraggedByGrip(e);
        onDragStart(e, entry.tokenId);
      } : undefined}
      onDragOver={isGM ? (e) => onDragOver(e, entry.tokenId) : undefined}
      onDrop={isGM ? (e) => onDrop(e, entry.tokenId) : undefined}
      onDragEnd={isGM ? onDragEnd : undefined}
      onMouseEnter={() => useGameStore.getState().setPeekToken(entry.tokenId, 'tracker')}
      onMouseLeave={() => useGameStore.getState().setPeekToken(null, 'tracker')}
      onPointerDown={hasMenu ? longPress.onPointerDown : undefined}
      onPointerMove={hasMenu ? longPress.onPointerMove : undefined}
      onPointerUp={hasMenu ? longPress.onPointerUp : undefined}
      onPointerCancel={hasMenu ? longPress.onPointerCancel : undefined}
      onClick={taking || onToggle ? (e) => {
        // The value, the die, the grip, a symbol's tooltip and the name keep their own press.
        if (!(e.target as Element).closest('input, button, [role="img"]')) (taking ? take : onToggle)?.();
      } : undefined}
      // With nothing to offer, the browser keeps its own menu, as it does in
      // a value being typed. Android's own long-press is the hook's.
      onContextMenu={hasMenu ? (e) => {
        if ((e.target as Element).closest('input')) return;
        if (longPress.takeContextMenu(e)) return;
        e.preventDefault();
        const at = menuPoint(e);
        onOpenMenu(entry.tokenId, at.x, at.y, at.byKeyboard, at.above);
      } : undefined}
      // No text selection or callout from a held finger; a value being
      // typed stays selectable.
      className={cn(
        'relative select-none [-webkit-touch-callout:none] [&_input]:select-text',
        isDragOver && 'shadow-[inset_0_2px_0_0_var(--color-moss-green)]',
        rowDrags && 'cursor-grab active:cursor-grabbing',
      )}
      aria-current={isActive ? 'true' : undefined}
      fill={isDragOver || open
        ? ''
        : isPeeked
          // Mirrors the map: hovering a token there tints its row here.
          ? 'before:bg-moss-green/10 before:ring-1 before:ring-inset before:ring-moss-green/40'
          : isActive ? '' : 'hover:before:bg-moss-green/5'}
      grip={isGM && coarsePointer}
      lead={(
        <span className="flex items-center gap-3">
          {grip}
          <span className={cn('block rounded-full', hidden && 'opacity-55')}>
            <CombatantPicture entry={entry} token={token} active={isActive} down={down} coarsePointer={coarsePointer} slot />
          </span>
        </span>
      )}
      // The name; a long name wraps, never cut off. Behind it: Down, then the state symbols.
      title={(
        <span className={cn('flex flex-wrap items-center gap-x-2 gap-y-3', hidden && 'text-ink-muted')}>
          {taking ? nameButton({ title: undefined, onClick: take }) : onToggle
            ? nameButton({ 'aria-expanded': open, onClick: onToggle })
            : hasMenu
              // From the keyboard (a click with no mouse button count) the cursor goes into the menu. The second click of a
              // double-click does nothing more.
              ? nameButton({
                title: hasSheet ? 'Click for the sheet and rolls.' : 'Click for rolls.',
                onClick: (e) => {
                  if (e.detail > 1) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  onOpenMenu(entry.tokenId, rect.left, rect.bottom, e.detail === 0, rect.top);
                },
              })
              : <span className={NAME_TRIM}>{name}</span>}
          <DownMark entry={entry} className={TRIM} />
          <StateMarks states={states} surprised={surprised} />
        </span>
      )}
      line={(shown || hidden || controller || after || entry.form) && (
        <span className="library-row-parts">
          {shown && (
            <span title={entry.hp!.form ? `Hit points ${entry.form ? `as ${entry.form}` : 'of the form'}.` : undefined}>
              {entry.hp!.form && <PawPrint aria-hidden="true" className="mr-1.5 inline-block size-3.5 align-[-0.125rem]" />}
              <span aria-hidden="true" className={cn('mr-1.5 inline-block size-2.5 rounded-full', TIER_DOT[hpTier(shown.max > 0 ? shown.current / shown.max : 0)])} />
              {shown.current}{entry.hp!.temp > 0 && <span className="font-semibold text-info-ink"> +{entry.hp!.temp}</span>} / {shown.max}
            </span>
          )}
          {/* A form taken (Wild Shape, Polymorph, a Shapechanger's); the server sends it only where this viewer may know it. */}
          {entry.form && <span>as {entry.form}</span>}
          {/* In a form the character's own hit points are the second part: kept, and not the ones in play. */}
          {entry.hp?.form && <span title={`${name}’s own hit points, kept while the form lasts.`}>Own {entry.hp.current}</span>}
          {hidden && <HiddenMark />}
          {controller && <span>Controlled by {controller}</span>}
          {after && <span>Acts after {after}</span>}
        </span>
      )}
      trailing={(
        <span className="-my-0.5 flex min-h-11 w-11 items-center justify-center">
          {isGM && editing ? (
            <input
              ref={inputRef}
              type="number"
              value={inputVal}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setInputVal(e.target.value)}
              onBlur={commitEdit}
              onKeyDown={(e) => {
                // Else the same press clicks the value it hands the cursor to and opens the field again, empty.
                if (e.key === 'Enter') { e.preventDefault(); refocusValue.current = true; commitEdit(); }
                if (e.key === 'Escape') { e.stopPropagation(); refocusValue.current = true; setEditing(false); }
              }}
              aria-label={`Initiative for ${name}`}
              className="input-field-number h-10 w-11 rounded-lg border-2 border-brand p-0 text-center text-xl font-bold text-ink focus:outline-hidden"
            />
          ) : entry.initiative === null && canRoll ? (
            <button
              ref={valueButtonRef}
              type="button"
              onClick={() => (typesRoll ? void typeRoll() : onRoll(entry.tokenId))}
              aria-label={typesRoll ? `Type the initiative of ${name}` : `Roll initiative for ${name}`}
              title={isGM ? 'Roll initiative for this token.' : 'Roll your initiative.'}
              className="touch-target inline-grid size-9 place-items-center rounded-lg bg-fill hover:bg-hover focus-visible:outline-2 focus-visible:outline-brand"
            >
              <DieIcon face={20} size={24} className="[&]:text-ink" />
            </button>
          ) : isGM ? (
            <button
              ref={valueButtonRef}
              type="button"
              className="touch-target min-h-11 w-11 rounded-sm text-xl font-bold text-ink focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand/50"
              onClick={() => setEditing(true)}
              aria-label={`Initiative for ${name}: ${entry.initiative !== null ? entry.initiative : 'none'}. Edit`}
              title="Click to edit initiative value."
            >
              <span className={cn('block', TRIM)}>{entry.initiative ?? '–'}</span>
            </button>
          ) : (
            <span className={cn('text-xl font-bold', TRIM, entry.initiative === null ? 'font-normal text-ink-muted' : 'text-ink')}>{entry.initiative ?? '–'}</span>
          )}
        </span>
      )}
    />
    {token && <Unfold open={open}><HitPointsControl token={token} mapId={entry.mapId} more={more} /></Unfold>}
    {asked.dialog}
    </div>
  );
}

/** The lair's turn in the order (GM only, SRD 5.1: initiative count 20, losing ties): its own row, no ring, no hit points. */
function LairRow({ names, current }: { names: string[]; current: boolean }) {
  return (
    <div data-row-item="" data-lair-row="" className={cn(current && ACTIVE_ROW)}>
      <Row
        aria-current={current ? 'true' : undefined}
        lead={<span aria-hidden="true" className="grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary"><Castle className="size-5" /></span>}
        title="Lair actions"
        line={<PartsLine spoken parts={names} />}
        trailing={<span className={cn('w-11 text-center text-xl font-bold text-ink', TRIM)}>20</span>}
      />
    </div>
  );
}

/** A trap with a place in the order (GM only, backend services/trapTurns.ts), after everyone of its count: its own row, as the lair's. */
function TrapRow({ area }: { area: MapArea }) {
  const { initiative, actions } = area.turnOrder!;
  return (
    <div data-row-item="" data-trap-row="">
      <Row
        lead={<span aria-hidden="true" className="grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary"><Bomb className="size-5" /></span>}
        title={area.label ?? 'Trap'}
        line={<PartsLine spoken parts={[`${actions} ${actions === 1 ? 'action' : 'actions'}`, ...(area.disabled ? ['Turned off'] : [])]} />}
        trailing={<span className={cn('w-11 text-center text-xl font-bold text-ink', TRIM)}>{initiative}</span>}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main InitiativeTracker component
// ---------------------------------------------------------------------------

// Made out here, and not as callbacks of the panel: those would hold each other's older renders in a chain without an end, a
// link and a list of tokens more each time a token changes and the turn passes (map/mapCallbacks.ts; InitiativeTrackerKeeps.test.tsx counts).

/** Who may roll for a combatant (InitiativeTracker `canRollFor`). */
const mayRollFor = ({ isGM, userId, userRole, active, tokens }: { isGM: boolean; userId: string | undefined; userRole: Parameters<typeof controlsToken>[2]; active: boolean; tokens: readonly Token[] }) => (tokenId: string): boolean => {
  if (isGM) return true;
  // Only before the fight starts: re-rolling re-sorts the order, and the turn
  // pointer walks it by position, so a mid-combat change can skip someone's
  // turn. The server enforces the same rule, and that a spectator controls
  // no token.
  if (active) return false;
  return tokens.some((t) => t.id === tokenId && controlsToken(t, userId, userRole));
};

/** The map a combatant's token is on, or `mapId` (InitiativeTracker `mapOf`). */
const mapAmong = (combatants: readonly CombatantEntry[], mapId: string | null) => (tokenId: string): string | null =>
  combatants.find((c) => c.tokenId === tokenId)?.mapId ?? mapId;

export default function InitiativeTracker() {
  const { userRole, currentMap, viewedMap, campaign } = useCampaign();
  const { user } = useAuth();
  const areas = useAreasOnScreen((s) => s.areas);
  const orderTraps = userRole === 'GM' ? areas.filter((a) => a.kind === 'trigger' && !!a.turnOrder).sort((a, b) => b.turnOrder!.initiative - a.turnOrder!.initiative) : [];
  // Initiative reads token names/ids, not coordinates — skip move re-renders.
  const tokens = useTokenListIgnoringMovement();
  const { socket } = useWebSocket();
  const { showToast } = useToast();
  const hiding = useBeforeFight((s) => s.hiding);
  const tableRoll = useTableRoll(socket);
  // Combat state is mirrored into the game store by useInitiativeSync(), which
  // CampaignPage owns — the map's active-token ring reads the same snapshot,
  // and the subscription no longer dies with this panel.
  const combatState = useCombatState();
  // Cross-highlight: set when a row here is hovered, and when a token is
  // hovered on the map. Either way the matching row tints.
  const peekTokenId = usePeekTokenId();
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [showPassTime, setShowPassTime] = useState(false);
  // The GM's one opened row (its hit points), and the row whose value the menu asked to type.
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [typeValueFor, setTypeValueFor] = useState<string | null>(null);
  const valueTyped = useCallback(() => setTypeValueFor(null), []);
  const [showAskCheck, setShowAskCheck] = useState(false);
  const [showStealth, setShowStealth] = useState(false);
  // The Award XP window's creatures, null while it is closed.
  const [xpFor, setXpFor] = useState<XpCreature[] | null>(null);
  // The creatures of the fight this page has asked to end: once it is over, their XP is offered, here and once.
  const [endedFight, setEndedFight] = useState<XpCreature[] | null>(null);
  const rollingGroups = usePending();
  // Start combat (5E 2014 surprise): the dialog, what the server suggests, and what the GM switched by hand, which no later
  // suggestion changes: `mark` is the combatant's mark as it was then, so one set on the token card since counts again.
  const [startOpen, setStartOpen] = useState(false);
  const [suggested, setSuggested] = useState<SurpriseSuggestAck | null>(null);
  const [surpriseByHand, setSurpriseByHand] = useState<Record<string, { on: boolean; mark: boolean }>>({});
  const surpriseAsked = useRef(0);
  // The turn this page has asked to end: the button waits for the next turn, so a second tap sends nothing. A refusal,
  // or no answer in time, gives the button back.
  const [endingTurnId, setEndingTurnId] = useState<string | null>(null);
  const [showNextRoundConfirm, setShowNextRoundConfirm] = useState(false);
  // A pass the server refused while a reaction card of the turn is open (TURN_CARDS_OPEN): which one, and the turn it named, to
  // send again with skipCards once the GM confirms. The refused turn, so a turn that passed meanwhile is not the one ended.
  const [skipCardsFor, setSkipCardsFor] = useState<{ pass: 'next' | 'previous' | 'nextRound'; turnId?: string } | null>(null);

  // Drag-to-reorder state (GM only)
  const dragTokenId = useRef<string | null>(null);
  const [dragOverTokenId, setDragOverTokenId] = useState<string | null>(null);
  // A move of one place: what the live region last said, and which control
  // of which row takes the cursor back once the list has re-rendered in its
  // new order.
  const [moveAnnouncement, setMoveAnnouncement] = useState('');
  const refocusAfterMove = useRef<{ tokenId: string; from: MoveControl } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const reorderHintId = useId();

  const isGM = userRole === 'GM';
  // The table's map, where a combatant is unless its entry says otherwise,
  // and the map on screen, whose tokens the Add list offers: a GM preparing
  // a map adds its tokens to the order from there.
  const mapId = currentMap?.id ?? null;
  const viewedMapId = viewedMap?.id ?? null;
  const coarsePointer = useCoarsePointer();

  // ── A combatant's sheet and rolls ────────────────────────────────────────
  //
  // What the map's right-click menu offers about a token's character, by the
  // same rules (utils/tokenCharacter), and the GM a creature's rolls. The
  // sheet is found from the combatant's entry, which names its character
  // wherever its token stands; the rolls need the token itself, so only one
  // on the map on screen offers them.

  // `opening` counts the menus opened, so each is a menu of its own, placed
  // at its point: a long-press on another row brings no mousedown to close
  // the one open.
  const [menu, setMenu] = useState<{ tokenId: string; x: number; y: number; above?: number; byKeyboard: boolean; opening: number } | null>(null);
  const menuOpenings = useRef(0);
  const [characterRolls, setCharacterRolls] = useState<{ tokenId: string; characterId: string; x: number; y: number } | null>(null);
  const [creatureRolls, setCreatureRolls] = useState<{ tokenId: string; x: number; y: number } | null>(null);

  const tokenOf = (tokenId: string): Token | undefined => tokens.find((t) => t.id === tokenId);
  // A creature an effect hands over (Dominate Person): the badge names who controls it now, the DM or a player.
  const effects = useGameStore((s) => s.effects);
  // The page holds creatures under the fog too: of one the map does not draw a row says no more than the order does.
  // As the map says who is drawn (stores/targetStore.ts tableSeen); a string, so that a move of a token draws no row again.
  const drawn = useTargets((s) => JSON.stringify(combatState.combatants.map((c) => c.tokenId).filter((id) => s.drawn?.has(id))));
  const asPlayer = useTableChrome((s) => s.playerPreview);
  const isDrawn = (tokenId: string): boolean => (isGM && !asPlayer) || (JSON.parse(drawn) as string[]).includes(tokenId);
  const controllerOf = (entry: CombatantEntry): string | undefined => {
    if (!isDrawn(entry.tokenId)) return undefined;
    const held = effects.find((e) => e.control && !e.pending && (entry.characterId ? e.targetCharacterId === entry.characterId : e.targetTokenId === entry.tokenId));
    if (!held?.control) return undefined;
    return held.control.controlledBy === null ? CAMPAIGN_ROLE_SHORT[CampaignRole.GM] : campaign?.memberships?.find((m) => m.userId === held.control!.controlledBy)?.user?.displayName ?? 'A player';
  };
  const combatantOf = (tokenId: string): CombatantEntry | undefined => combatState.combatants.find((c) => c.tokenId === tokenId);
  const offersSheet = (entry: CombatantEntry | undefined): boolean => !!entry && campaignHasCharacter(campaign, entry.characterId);
  const offersCharacterRolls = (token: Token | undefined): boolean => !!token && canRollTokenCharacter(user, campaign, token);
  // As on the map: a creature's rolls are the GM's, and a token bound to a
  // character rolls from the sheet whatever its type says.
  const offersCreatureRolls = (token: Token | undefined): boolean =>
    !!token && isGM && !token.characterId && (token.type ?? TokenType.NPC) === TokenType.NPC;

  /** Where a roll picker opens: where the menu was, or under the row whose "..." asked. */
  const pickerAt = (tokenId: string): { x: number; y: number } => {
    if (menu?.tokenId === tokenId) return { x: menu.x, y: menu.y };
    const rect = listRef.current?.querySelector(`[data-combatant-name="${CSS.escape(tokenId)}"]`)?.getBoundingClientRect();
    return { x: rect?.left ?? 0, y: rect?.bottom ?? 0 };
  };

  /**
   * What a combatant's menu offers this viewer, in order. A row has a menu
   * when this holds anything, so its right-click and long-press open exactly
   * what the opened row's "..." holds. A roll picker opens where the menu is open.
   */
  const combatantMenuItems = (entry: CombatantEntry): FlatMenuItem[] => {
    const items: FlatMenuItem[] = [];
    const token = tokenOf(entry.tokenId);
    if (isGM && token?.statBlock && !token.characterId) {
      items.push({ kind: 'command', id: 'stat-block', label: 'Stat block', run: () => useStatBlockCards.getState().open(entry.tokenId) });
    }
    if (offersSheet(entry)) {
      items.push({ kind: 'command', id: 'view-sheet', label: 'View character sheet', run: () => viewSheet(entry.tokenId) });
    }
    if (token && (offersCharacterRolls(token) || offersCreatureRolls(token))) {
      items.push({
        kind: 'command', id: 'roll', label: 'Roll attack, check or save',
        run: () => {
          const at = pickerAt(token.id);
          if (offersCharacterRolls(token) && token.characterId) {
            setCharacterRolls({ tokenId: token.id, characterId: token.characterId, ...at });
          } else {
            setCreatureRolls({ tokenId: token.id, ...at });
          }
        },
      });
    }
    if (isGM) {
      const index = combatState.combatants.findIndex((c) => c.tokenId === entry.tokenId);
      items.push(
        { kind: 'command', id: 'move-up', label: 'Move up', disabled: index <= 0, run: () => moveCombatant(entry.tokenId, -1, 'menu') },
        { kind: 'command', id: 'move-down', label: 'Move down', disabled: index === combatState.combatants.length - 1, run: () => moveCombatant(entry.tokenId, 1, 'menu') },
      );
    }
    if (canRollFor(entry.tokenId)) items.push({ kind: 'command', id: 'roll-initiative', label: 'Roll initiative', run: () => handleRollForToken(entry.tokenId) });
    if (isGM) {
      // Who the DM forgot at the start of the fight, or marked by mistake.
      if (combatState.active) items.push({
        kind: 'command', id: 'surprised', label: entry.surprised ? 'Not surprised' : 'Surprised',
        run: () => void socket?.setEconomy({ tokenId: entry.tokenId, patch: { surprised: !entry.surprised } })
          .then((answer) => { if (!answer.ok) showToast(answer.error, 'error'); }),
      });
      if (is5e && token && token.type !== TokenType.OBJECT) {
        const hides = hiding.hidden.some((h) => h.tokenId === token.id);
        items.push({
          kind: 'command', id: 'hide', label: hides ? STOP_HIDING : HIDE, title: hides ? undefined : HIDE_HINT,
          run: () => { if (socket) void (hides ? stopHiding : hideWithStealth)(socket, [token.id], showToast); },
        });
      }
      // The die stands where the value would be: typing one by hand is a row of the menu.
      if (entry.initiative === null) items.push({ kind: 'command', id: 'set-initiative', label: 'Set initiative', run: () => setTypeValueFor(entry.tokenId) });
      items.push(
        { kind: 'separator', id: 'remove-sep' },
        { kind: 'command', id: 'remove', label: 'Remove from initiative', tone: 'danger', run: () => handleRemove(entry.tokenId) },
      );
    }
    return items;
  };

  // Its rolls go out as the map names the token, and to the GM alone for a combatant on a map the table is not on (SheetHost).
  const viewSheet = (tokenId: string) => {
    const characterId = combatantOf(tokenId)?.characterId;
    if (characterId) openSheet({ characterId, tokenId, mapId: mapOf(tokenId) ?? undefined });
  };

  const closeMenu = () => {
    const opened = menu;
    setMenu(null);
    // From the keyboard, the cursor goes back to the name it came from.
    if (opened?.byKeyboard) listRef.current?.querySelector<HTMLElement>(`[data-combatant-name="${CSS.escape(opened.tokenId)}"]`)?.focus();
  };

  /**
   * Who may roll for a given combatant: the GM for anyone, a player only for a
   * token they control. `controlledBy` is the same field that decides who may
   * move a token, so the die appears exactly where the player already has
   * authority. The server enforces the same rule — this only decides whether to
   * draw the button.
   */
  const canRollFor = useMemo(
    () => mayRollFor({ isGM, userId: user?.id, userRole, active: combatState.active, tokens }),
    [isGM, user?.id, userRole, combatState.active, tokens],
  );

  /** A player has a combatant of their own that still has no initiative value. */
  const playerNeedsToRoll = !isGM && combatState.combatants.some(
    (c) => c.initiative === null && canRollFor(c.tokenId)
  );

  // ── GM Actions ───────────────────────────────────────────────────────────

  const handleAddToken = useCallback((token: Token) => {
    if (!socket || !viewedMapId) return;
    socket.emitInitiativeAdd({ tokenId: token.id, mapId: viewedMapId });
  }, [socket, viewedMapId]);

  const onRefusal = useCallback((told: () => void) => {
    socket?.onServerRefusal?.(told);
    return () => { socket?.off('error', told); };
  }, [socket]);

  const handleRemove = useCallback((tokenId: string) => {
    if (!socket) return;
    socket.emitInitiativeRemove({ tokenId });
  }, [socket]);

  /**
   * The map a combatant's token is on. An entry follows its token to another
   * map, so the one the table is showing is only the fallback.
   */
  const mapOf = useMemo(() => mapAmong(combatState.combatants, mapId), [combatState.combatants, mapId]);
  /**
   * The rolls of a combatant on a map the table is not on go to the GM
   * alone: its name, or what it rolls, would tell the players of a map
   * being prepared. As the server does with its initiative roll.
   */
  const rollFor = (tokenId: string) => (expression: string, purpose: string, characterName?: string, damageParts?: DamageRollPart[], terms?: RollTerm[]) =>
    tableRoll({ expression, purpose, characterName, damageParts, terms: terms ?? creatureRollTerms(tokenOf(tokenId), expression, purpose), ...tokenRollFields(tokenId, mapOf(tokenId)), ...(mapOf(tokenId) !== mapId ? { secret: true } : {}) });

  const handleSetInitiative = useCallback((tokenId: string, value: number | null) => {
    const onMap = mapOf(tokenId);
    if (!socket || !onMap) return;
    socket.emitInitiativeSet({ tokenId, mapId: onMap, value });
  }, [socket, mapOf]);

  const handleRollForToken = useCallback((tokenId: string) => {
    const onMap = mapOf(tokenId);
    if (!socket || !onMap) return;
    // A player with real dice: the row's window asks instead, from every way to "Roll initiative".
    const characterId = combatState.combatants.find((c) => c.tokenId === tokenId)?.characterId;
    if (!isGM && characterId && readSheetView(characterId).realDice) return setTypeValueFor(tokenId);

    // No expression is sent. The server derives initiative from the combatant's
    // character sheet or stat block — it holds both, and this panel holds
    // neither. It also means a roll from here and a roll from the map's
    // right-click menu produce the same number by construction.
    //
    // This used to send a flat `1d20` for everything, so a Dexterity 20 rogue
    // rolled exactly what a Dexterity 8 wizard did.
    const token = tokens.find((t) => t.id === tokenId);
    socket.emitInitiativeRoll({ tokenId, mapId: onMap, characterName: token ? tokenPublicName(token) : undefined });
  }, [socket, mapOf, tokens, isGM, combatState.combatants]);

  const handleTyped = useCallback((tokenId: string, typed: TypedRoll) => {
    const onMap = mapOf(tokenId);
    if (socket && onMap) socket.emitInitiativeRoll({ tokenId, mapId: onMap, typed });
  }, [socket, mapOf]);

  // The campaign's surprise rule: the 2014 one (its default) skips a surprised creature's first turn, so the GM marks
  // who is surprised as the fight starts; the 2024 one skips nothing, and the fight starts at once.
  const surpriseSkipsTurn = campaign?.rules?.surprise !== '2024-disadvantage-initiative';

  // Checks, Stealth, XP and the fight's difficulty are 5E's on the server.
  const is5e = campaign?.gameSystem === 'FIFTH_EDITION';

  const handleStart = () => {
    if (!socket) return;
    if (!surpriseSkipsTurn) { socket.emitInitiativeStart(); return; }
    setStartOpen(true);
    setSuggested(null);
    if (!is5e) return;
    const mine = ++surpriseAsked.current;
    void socket.suggestSurprise().then((answer) => { if (mine === surpriseAsked.current) setSuggested(answer); });
  };

  /** Whether the dialog has a combatant surprised: as the GM switched it, else marked before or suggested. */
  const isSurprised = (c: CombatantEntry): boolean => {
    const byHand = surpriseByHand[c.tokenId];
    if (byHand && byHand.mark === !!c.surprised) return byHand.on;
    return !!c.surprised || (!!suggested?.ok && suggested.surprised.includes(c.tokenId));
  };
  /** What the server said of a combatant, under its name. */
  const surpriseReason = (c: CombatantEntry): ReactNode => {
    if (!suggested?.ok) return undefined;
    if (suggested.surprised.includes(c.tokenId)) {
      const [first, ...more] = suggested.reasons ?? [];
      return first ? <PartsLine spoken parts={['Notices no opponent.', `Counted: ${first}`, ...more]} /> : 'Notices no opponent.';
    }
    if (suggested.unknown.includes(c.tokenId)) return 'No passive Perception to judge by.';
    if (suggested.byHearingOnly?.includes(c.tokenId)) return 'Hears an opponent but sees none.';
    return undefined;
  };

  const handleLookAgain = async () => {
    const answer = await socket?.resetEncounters();
    if (answer) showToast(answer.ok ? 'Looked again. An encounter in sight shows at the top of the map while a session runs.' : answer.error, answer.ok ? 'info' : 'error');
  };

  const handleStartConfirmed = () => {
    if (!socket) return;
    socket.emitInitiativeStart({ surprised: combatState.combatants.filter(isSurprised).map((c) => c.tokenId) });
    setStartOpen(false);
    setSurpriseByHand({});
  };

  /** A player's own character, which its player rolls for. */
  const isPartys = (c: CombatantEntry): boolean => {
    if (c.type === 'player') return true;
    const owner = c.characterId && campaign?.characters?.find((ch) => ch.id === c.characterId)?.userId;
    return !!owner && !!campaign?.memberships?.some((m) => m.userId === owner && m.role === CampaignRole.PLAYER);
  };
  /** One roll for identical creatures, for those still without a value: a value rolled or typed stays. One request a map. */
  const unrolled = combatState.combatants.filter((c) => c.initiative === null && !isPartys(c));
  const handleRollGroups = () => void rollingGroups.run('', async () => {
    const byMap = new Map<string, string[]>();
    for (const c of unrolled) byMap.set(c.mapId, [...(byMap.get(c.mapId) ?? []), c.tokenId]);
    for (const [onMap, tokenIds] of byMap) {
      for (let at = 0; at < tokenIds.length; at += GROUP_ROLL_MAX) {
        const answer = await socket.rollInitiativeGroup({ mapId: onMap, tokenIds: tokenIds.slice(at, at + GROUP_ROLL_MAX) });
        if (!answer.ok) { showToast(answer.error, 'error'); return; }
      }
    }
  });

  /** The creatures XP is awarded for: the fight's, the hostile ones on; without a fight the map's, those at 0 hit points on. */
  const givesXp = is5e && campaign?.advancement === 'xp';
  const xpCreatures = (): XpCreature[] => {
    const fighting = combatState.combatants.filter((c) => c.type === 'npc' && !c.characterId);
    if (fighting.length > 0) return fighting.map((c) => ({ tokenId: c.tokenId, on: c.disposition === 'hostile' }));
    return tokens.filter((t) => t.type === TokenType.NPC && !t.characterId).map((t) => ({ tokenId: t.id, on: !!t.hp && t.hp.current <= 0 }));
  };
  if (endedFight && !combatState.active) {
    setEndedFight(null);
    if (isGM && endedFight.length > 0) setXpFor(endedFight);
  }

  /** Ask the GM to skip the turn's open reaction cards where the server refused the pass for them. */
  const askToSkipCards = useCallback((pass: 'next' | 'previous' | 'nextRound', turnId: string | undefined) => (answer: TurnPassAnswer | undefined) => {
    if (answer && !answer.ok && answer.error === TURN_CARDS_OPEN) setSkipCardsFor({ pass, turnId });
  }, []);

  const handleNext = useCallback(() => {
    if (!socket) return;
    void socket.emitInitiativeNext(combatState.turnId)?.then(askToSkipCards('next', combatState.turnId));
  }, [socket, combatState.turnId, askToSkipCards]);

  // One combatant back, nothing undone (the server refuses the fight's first turn).
  const handlePrevious = useCallback(() => {
    if (!socket) return;
    void socket.emitInitiativePrevious(combatState.turnId)?.then(askToSkipCards('previous', combatState.turnId));
  }, [socket, combatState.turnId, askToSkipCards]);

  // Next round passes the turns left in this round (their hooks and clocks run): how many, for the confirmation.
  const currentIndex = combatState.combatants.findIndex((c) => c.tokenId === combatState.currentTokenId);
  const turnsLeft = currentIndex === -1 ? 0 : combatState.combatants.length - currentIndex - 1;

  const handleNextRound = useCallback(() => {
    if (!socket) return;
    if (turnsLeft > 0) { setShowNextRoundConfirm(true); return; }
    void socket.emitInitiativeNextRound(combatState.turnId)?.then(askToSkipCards('nextRound', combatState.turnId));
  }, [socket, combatState.turnId, turnsLeft, askToSkipCards]);

  const handleNextRoundConfirmed = useCallback(() => {
    setShowNextRoundConfirm(false);
    if (!socket) return;
    void socket.emitInitiativeNextRound(combatState.turnId)?.then(askToSkipCards('nextRound', combatState.turnId));
  }, [socket, combatState.turnId, askToSkipCards]);

  const handleSkipCardsConfirmed = useCallback(() => {
    const refused = skipCardsFor;
    setSkipCardsFor(null);
    if (!socket || !refused) return;
    if (refused.pass === 'next') void socket.emitInitiativeNext(refused.turnId, true);
    else if (refused.pass === 'previous') void socket.emitInitiativePrevious(refused.turnId, true);
    else void socket.emitInitiativeNextRound(refused.turnId, true);
  }, [socket, skipCardsFor]);

  const handleEnd = useCallback(() => {
    if (!socket) return;
    setShowEndConfirm(true);
  }, [socket]);

  const handleEndConfirmed = () => {
    setShowEndConfirm(false);
    if (!socket) return;
    if (givesXp && combatState.active) setEndedFight(xpCreatures().filter((c) => combatantOf(c.tokenId)));
    socket.emitInitiativeEnd();
  };

  const handleDragStart = useCallback((_e: React.DragEvent, tokenId: string) => {
    dragTokenId.current = tokenId;
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, tokenId: string) => {
    e.preventDefault();
    setDragOverTokenId(tokenId);
  }, []);

  /**
   * Put one combatant at a new place in the order and send it. A drop and the
   * grip's arrow keys both come here, so both reach the server the same way.
   * Returns the moved entry and where it went, or null when nothing moved.
   */
  const reorderTo = useCallback((tokenId: string, toIndex: number) => {
    if (!socket) return null;
    const current = combatState.combatants;
    const fromIndex = current.findIndex((c) => c.tokenId === tokenId);
    if (fromIndex === -1 || toIndex < 0 || toIndex >= current.length || fromIndex === toIndex) return null;

    const reordered = [...current];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    // Optimistic update — the server's broadcast replaces this moments later.
    useGameStore.getState().setCombatState({ ...combatState, combatants: reordered });
    socket.emitInitiativeReorder({ orderedTokenIds: reordered.map((c) => c.tokenId) });
    return { moved, toIndex, total: reordered.length };
  }, [socket, combatState]);

  const handleDrop = useCallback((_e: React.DragEvent, targetTokenId: string) => {
    const draggedId = dragTokenId.current;
    dragTokenId.current = null;
    setDragOverTokenId(null);
    if (!draggedId || draggedId === targetTokenId) return;
    const toIndex = combatState.combatants.findIndex((c) => c.tokenId === targetTokenId);
    if (toIndex !== -1) reorderTo(draggedId, toIndex);
  }, [combatState.combatants, reorderTo]);

  /** The grip's Up and Down arrow keys, and the Up and Down buttons: one place, through the same path a drop takes. */
  const moveCombatant = useCallback((tokenId: string, step: -1 | 1, from: MoveControl) => {
    const fromIndex = combatState.combatants.findIndex((c) => c.tokenId === tokenId);
    if (fromIndex === -1) return;
    const result = reorderTo(tokenId, fromIndex + step);
    if (!result) return;
    refocusAfterMove.current = { tokenId, from };
    setMoveAnnouncement(`${tokenDisplayName(result.moved)} moved to ${result.toIndex + 1} of ${result.total}`);
  }, [combatState.combatants, reorderTo]);

  // Moving a focused row in the DOM can drop the cursor; put it back on the
  // control that moved the row, or on its grip where that control is now
  // off, at the top or the bottom.
  useLayoutEffect(() => {
    const moved = refocusAfterMove.current;
    if (!moved) return;
    refocusAfterMove.current = null;
    const id = CSS.escape(moved.tokenId);
    const target = listRef.current?.querySelector<HTMLElement>(`[data-grip-token="${id}"]`);
    if (target && document.activeElement !== target) target.focus();
  }, [combatState.combatants]);

  const handleDragEnd = useCallback(() => {
    dragTokenId.current = null;
    setDragOverTokenId(null);
  }, []);

  // ── Derived ──────────────────────────────────────────────────────────────

  const combatantIds = new Set(combatState.combatants.map((c) => c.tokenId));
  const currentCombatant = combatState.combatants.find((c) => c.tokenId === combatState.currentTokenId);
  // A player's own turn: the token whose turn it is is theirs (the server checks the same, canControlToken).
  const currentToken = currentCombatant ? tokenOf(currentCombatant.tokenId) : undefined;
  const ownTurn = !isGM && combatState.active && !!combatState.turnId && !!currentToken && controlsToken(currentToken, user?.id, userRole);
  // Off only while the request is open: a turn that passed has another id by the time of the answer, and one held at the
  // lair's count may stay the player's (the DM's Previous turn), who is never told of the hold.
  const handleEndTurn = () => {
    if (!socket || !currentCombatant || !combatState.turnId) return;
    const turnId = combatState.turnId;
    setEndingTurnId(turnId);
    void socket.emitInitiativeEndTurn({ tokenId: currentCombatant.tokenId, turnId })
      .finally(() => setEndingTurnId((ending) => (ending === turnId ? null : ending)));
  };

  // ── Render ───────────────────────────────────────────────────────────────

  const hasCombatants = combatState.combatants.length > 0;
  const lairStop = isGM ? combatState.lairStop : undefined;
  const lairs = isGM ? combatState.combatants.filter((c) => combatState.lairs?.[c.tokenId]) : [];
  /** Initiative count 20, losing ties: before the first combatant below 20. */
  const lairAt = lairs.length === 0 ? -1 : (() => {
    const below = combatState.combatants.findIndex((c) => c.initiative === null || c.initiative < 20);
    return below === -1 ? combatState.combatants.length : below;
  })();
  /** The DM's traps in the order, each before the first combatant below its count, as the lair; the highest first. */
  const trapsAt = (at: number) => orderTraps.filter(({ turnOrder }) => {
    const below = combatState.combatants.findIndex((c) => c.initiative === null || c.initiative < turnOrder!.initiative);
    return (below === -1 ? combatState.combatants.length : below) === at;
  });
  const activeId = combatState.active && !lairStop ? combatState.currentTokenId : null;

  // A long order scrolls: the row whose turn it is stays in sight, and is there when another tab showed meanwhile.
  useEffect(() => {
    scrollToRow(listRef.current?.querySelector('[aria-current="true"]'));
  }, [combatState.currentTokenId, combatState.lairStop?.turnId]);

  const note = !hasCombatants
    ? (isGM ? 'No combatants yet. Add tokens from the map to begin.' : 'No combatants yet.')
    : combatState.active ? undefined
      : isGM ? 'Drag to reorder. Tap a value to edit it.'
        : playerNeedsToRoll ? 'Tap the die to roll your initiative.' : undefined;

  const lairRow = lairAt >= 0 && <LairRow key="lair" names={lairs.map((c) => tokenDisplayName(c))} current={!!lairStop} />;
  const rows = combatState.combatants.map((entry) => {
    const token = tokenOf(entry.tokenId);
    const items = combatantMenuItems(entry);
    const opens = isGM && !!token && !!entry.hp;
    return (
      <CombatantRow
        token={token}
        key={entry.tokenId}
        entry={entry}
        isActive={entry.tokenId === activeId}
        isPeeked={entry.tokenId === peekTokenId}
        isGM={isGM}
        coarsePointer={coarsePointer}
        canRoll={canRollFor(entry.tokenId)}
        onTyped={handleTyped}
        isDragOver={isGM && dragOverTokenId === entry.tokenId}
        reorderHintId={reorderHintId}
        onSetInitiative={handleSetInitiative}
        onRoll={handleRollForToken}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onDragEnd={handleDragEnd}
        onMove={moveCombatant}
        hasMenu={items.length > 0}
        hasSheet={offersSheet(entry)}
        onOpenMenu={(tokenId, x, y, byKeyboard, above) => {
          menuOpenings.current += 1;
          setMenu({ tokenId, x, y, above, byKeyboard, opening: menuOpenings.current });
        }}
        controller={controllerOf(entry)}
        after={entry.follows && combatState.combatants.find((c) => c.characterId === entry.follows)?.name}
        states={token && isDrawn(token.id) ? tokenStates(token, effects) : []}
        // Before the fight starts it is the DM's to see.
        surprised={!!entry.surprised && (combatState.active || isGM) && isDrawn(entry.tokenId)}
        open={opens && openRow === entry.tokenId}
        onToggle={opens ? () => setOpenRow((now) => (now === entry.tokenId ? null : entry.tokenId)) : undefined}
        more={items}
        editRequested={typeValueFor === entry.tokenId}
        onEditStarted={valueTyped}
      />
    );
  });
  // What is no combatant stands before the one at its place, from the end on so that the places before it stay.
  for (let at = rows.length; at >= 0; at--) {
    const traps = trapsAt(at);
    const row = (area: MapArea) => <TrapRow key={`trap-${area.id}`} area={area} />;
    rows.splice(at, 0, ...traps.filter((a) => a.turnOrder!.initiative > 20).map(row), ...(lairRow && lairAt === at ? [lairRow] : []), ...traps.filter((a) => a.turnOrder!.initiative <= 20).map(row));
  }

  const fightItems: MenuItem[] = [
    ...(combatState.active ? [{ kind: 'command', id: 'previous-turn', icon: SkipBack, label: 'Previous turn', disabled: !lairStop && combatState.round <= 1 && currentIndex <= 0 && !combatState.combatants.some((c) => c.secondTurn?.now), run: handlePrevious } as const] : []),
    ...(combatState.active ? [{ kind: 'command', id: 'next-round', icon: SkipForward, label: 'Next round', run: handleNextRound } as const] : []),
    ...(unrolled.length > 0 ? [{ kind: 'command', id: 'roll-groups', icon: Users, label: 'Roll for all creatures', note: 'Players’ characters are left out.', disabled: rollingGroups.pending(), run: handleRollGroups } as const] : []),
    ...(is5e ? [
      { kind: 'command', id: 'ask-check', icon: Dices, label: 'Ask for a check', run: () => setShowAskCheck(true) } as const,
      { kind: 'command', id: 'stealth', icon: EyeOff, label: 'Compare Stealth', run: () => setShowStealth(true) } as const,
    ] : []),
    ...(is5e && !combatState.active && campaign?.automation?.encounters !== 'off' ? [{ kind: 'command', id: 'encounters', icon: Swords, label: LOOK_AGAIN, note: 'Brings a dismissed one back.', run: () => void handleLookAgain() } as const] : []),
    ...(givesXp ? [{ kind: 'command', id: 'award-xp', icon: Trophy, label: 'Award XP', run: () => setXpFor(xpCreatures()) } as const] : []),
    // With nobody in the order it is the foot's own button.
    ...(hasCombatants ? [{ kind: 'command', id: 'pass-time', icon: Clock, label: 'Pass time', run: () => setShowPassTime(true) } as const] : []),
    ...(combatState.active ? [
      { kind: 'separator', id: 'end-sep' } as const,
      { kind: 'command', id: 'end', icon: CircleX, label: 'End combat', tone: 'danger', run: handleEnd } as const,
    ] : []),
  ];
  const turnName = currentCombatant ? tokenDisplayName(currentCombatant) : '';
  const turnLine = combatState.active && (lairStop
    ? <TurnLine ring={<span className="grid size-8 place-items-center"><Castle className="size-6" /></span>}>Lair’s turn</TurnLine>
    : currentCombatant && (
      <TurnLine ring={<CombatantPicture entry={currentCombatant} token={currentToken} active down={combatantDown(currentCombatant)} decorative />}>
        {ownTurn ? 'Your turn' : `${turnName}’s turn`}
      </TurnLine>
    ));
  const primary = isGM
    ? (combatState.active
      ? <Button variant="soft-accent" className="min-w-0" onClick={handleNext}>Next turn</Button>
      : hasCombatants && <Button variant={combatState.combatants.some((c) => c.initiative === null) ? 'soft' : 'soft-accent'} icon={Play} className="min-w-0" onClick={handleStart}>Start combat</Button>) || <Button variant="soft" data-tour="pass-time" className="min-w-0" onClick={() => setShowPassTime(true)}>Pass time</Button>
    : ownTurn && <Button variant="soft-accent" icon={SkipForward} className="w-full" disabled={endingTurnId === combatState.turnId} onClick={handleEndTurn}>End turn</Button>;
  const foot = isGM
    ? (
      <>
        {turnLine}
        {is5e && campaign && !combatState.active && hasCombatants && <EncounterLine campaignId={campaign.id} tokenIds={combatState.combatants.map((c) => c.tokenId)} />}
        {fightItems.length > 0 ? (
          <div className="grid grid-cols-[minmax(0,1fr)_2.75rem] gap-2">
            {primary}
            <ScenesMenu label="More" title="More" sheetLead={<TitleTile icon={Swords} className="bg-fill-on" />} buttonClassName={cn(MORE_DOTS, 'bg-fill [&]:text-ink')} asPanel items={fightItems}>
              <Ellipsis className="size-[1.125rem]" aria-hidden="true" />
            </ScenesMenu>
          </div>
        ) : <div className="grid">{primary}</div>}
      </>
    )
    : (turnLine || primary) && <>{turnLine}{primary}</>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {isGM && (
        <>
          <p id={reorderHintId} className="sr-only">
            Use the Up and Down arrow keys to move this combatant one place in the order.
          </p>
          <p role="status" aria-live="polite" className="sr-only">{moveAnnouncement}</p>
        </>
      )}
      <div data-initiative-scroll="" className="min-h-0 flex-1 overflow-y-auto scroll-py-u8 px-4 pt-6 pb-4">
        <div className="[&>.row-group:first-child>.group-head]:[--sub-above:1.5rem]">
          <RowGroup as="div" title={combatState.active ? `Round ${combatState.round}` : 'Ready'} count={!combatState.active && hasCombatants ? combatState.combatants.length : undefined} note={note} className={hasCombatants ? undefined : '[&>.group-note]:text-center'}>
            <div ref={listRef} className="row-list row-list-note">
              {rows}
              {isGM && viewedMapId && (
                <div data-row-item="" data-tour="turn-add">
                  <button type="button" className="block w-full py-3 text-left outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand" onClick={() => setShowAddModal(true)}>
                    <AddLine>Add combatant</AddLine>
                  </button>
                </div>
              )}
            </div>
          </RowGroup>
          {/* In a fight only who still hides. */}
          {isGM && is5e && socket && (!combatState.active || hiding.hidden.length > 0) && <PartySneak socket={socket} byHand={campaign?.automation?.standardActions === 'manual'} />}
        </div>
      </div>
      {foot && <div data-initiative-foot="" data-tour="turn-foot" className="shrink-0 border-t border-hairline p-4">{foot}</div>}

      {isGM && <PassTime open={showPassTime} rules={campaign?.rules} onClose={() => setShowPassTime(false)} />}
      {isGM && showAskCheck && <AskCheckDialog onClose={() => setShowAskCheck(false)} />}
      {isGM && showStealth && <StealthWindow onClose={() => setShowStealth(false)} />}
      {isGM && xpFor && campaign && <AwardXp campaignId={campaign.id} creatures={xpFor} onClose={() => setXpFor(null)} />}

      {/* Add combatant modal */}
      <AddCombatantModal
        open={showAddModal && viewedMapId !== null}
        tokens={tokens}
        combatantIds={combatantIds}
        onAdd={handleAddToken}
        onRefusal={onRefusal}
        onClose={() => setShowAddModal(false)}
      />

      {menu && (() => {
        const entry = combatantOf(menu.tokenId);
        if (!entry) return null;
        return (
          <CharacterContextMenu
            key={menu.opening}
            x={menu.x}
            y={menu.y}
            above={menu.above}
            autoFocus={menu.byKeyboard}
            items={combatantMenuItems(entry)}
            onClose={closeMenu}
            title={tokenDisplayName(tokenOf(menu.tokenId) ?? entry)}
          />
        );
      })()}

      {characterRolls && (
        <CharacterRollPicker
          characterId={characterRolls.characterId}
          onSpendHitDie={(index, roll) => socket?.emitHitDiceSpend(hitDieSpendAtTable(characterRolls.characterId, index, {
            characterName: roll.characterName, ...tokenRollFields(characterRolls.tokenId, mapOf(characterRolls.tokenId)), ...(mapOf(characterRolls.tokenId) !== mapId ? { secret: true } : {}),
          }))}
          anchorX={characterRolls.x}
          anchorY={characterRolls.y}
          publicName={characterRollPublicName(tokenOf(characterRolls.tokenId), user?.id)}
          onRoll={rollFor(characterRolls.tokenId)}
          onRollInitiative={canRollFor(characterRolls.tokenId) ? (typed) => (typed ? handleTyped : handleRollForToken)(characterRolls.tokenId, typed!) : undefined}
          onClose={() => setCharacterRolls(null)}
        />
      )}

      {creatureRolls && (() => {
        const token = tokenOf(creatureRolls.tokenId);
        if (!token) return null;
        return (
          <NpcRollPicker
            token={token}
            gameSystem={playedGameSystem(campaign?.gameSystem) ?? 'FIFTH_EDITION'}
            anchorX={creatureRolls.x}
            anchorY={creatureRolls.y}
            onRoll={rollFor(creatureRolls.tokenId)}
            onClose={() => setCreatureRolls(null)}
          />
        );
      })()}

      {/* Start combat: who is surprised (SRD 5.1, Surprise; the campaign's 2014 surprise rule) */}
      <Modal
        open={isGM && startOpen}
        onClose={() => setStartOpen(false)}
        title="Start combat"
        icon={Swords}
        size="sm"
        footer={(
          <>
            <Button variant="soft" onClick={() => setStartOpen(false)}>Cancel</Button>
            <Button variant="soft-accent" icon={Play} onClick={handleStartConfirmed}>Start combat</Button>
          </>
        )}
      >
        <ModalLead>A surprised creature cannot move or act on its first turn, and cannot take reactions until that turn ends.</ModalLead>
        {is5e && !suggested && <Hint role="status" className="mt-4">Comparing Stealth and passive Perception.</Hint>}
        {suggested && !suggested.ok && <Hint role="alert" className="mt-4">{suggested.error}</Hint>}
        {/* Party first, then Friendly, Indifferent and Hostile with their counts (one group alone has no head); the GM's dialog, so the dispositions are theirs to see. */}
        {(() => {
          const groups = groupCreatures(combatState.combatants, (c) => ({ type: c.type, disposition: c.disposition, name: tokenDisplayName(c) }));
          return groups.map((group) => (
            <RowGroup key={group.key} as="div" title={groups.length > 1 ? group.label : undefined} count={groups.length > 1 ? group.items.length : undefined}>
              {group.items.map((c) => (
                <Row
                  key={c.tokenId}
                  // The combat list's picture (at the slot's 40 px) and masked name, brand ink and bold as the list's names; a creature someone else controls (Dominate Person) carries the same badge as there.
                  lead={<CombatantPicture entry={c} token={tokenOf(c.tokenId)} down={combatantDown(c)} slot />}
                  // "Down" behind the name, as in the list: the dimmed picture says why.
                  title={<span className="flex flex-wrap items-center gap-x-2 gap-y-3"><span className={NAME_TRIM}>{tokenDisplayName(c)}</span><DownMark entry={c} className={TRIM} /></span>}
                  pill={controllerOf(c) && <StatusPill size="md" tone="warn" className="font-semibold">{controllerOf(c)}</StatusPill>}
                  line={surpriseReason(c)}
                  trailing={(
                    <OnOff
                      label={`${tokenDisplayName(c)} surprised`}
                      checked={isSurprised(c)}
                      onChange={(on) => setSurpriseByHand((marks) => ({ ...marks, [c.tokenId]: { on, mark: !!c.surprised } }))}
                    />
                  )}
                />
              ))}
            </RowGroup>
          ));
        })()}
      </Modal>

      {/* Next round: the turns left, passed as Next passes them */}
      <ConfirmDialog
        isOpen={showNextRoundConfirm}
        title="Next round"
        icon={SkipForward}
        message={`Pass the ${turnsLeft} ${turnsLeft === 1 ? 'turn' : 'turns'} left and start round ${combatState.round + 1}?`}
        confirmLabel="Next round"
        variant="warning"
        onConfirm={handleNextRoundConfirmed}
        onCancel={() => setShowNextRoundConfirm(false)}
      />

      {/* A reaction card of the turn is open: the reaction would land in the next turn, so the GM skips it to pass (GM only: the server asks only the GM, and honours skipCards only from the GM) */}
      <ConfirmDialog
        isOpen={skipCardsFor !== null}
        title="Reactions open"
        icon={SkipForward}
        message="Reaction cards are still open. If you pass, they count as Skip: nobody reacts and the attacks and spells waiting on them go on."
        confirmLabel="Skip and pass"
        variant="warning"
        onConfirm={handleSkipCardsConfirmed}
        onCancel={() => setSkipCardsFor(null)}
      />

      {/* End combat confirmation */}
      <ConfirmDialog
        isOpen={showEndConfirm}
        title="End combat"
        icon={CircleX}
        message="End combat and clear initiative order?"
        confirmLabel="End combat"
        variant="danger"
        onConfirm={handleEndConfirmed}
        onCancel={() => setShowEndConfirm(false)}
      />
    </div>
  );
}
