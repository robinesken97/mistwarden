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

import { hitDieSpendAtTable } from '@/utils/hitDice';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useId } from 'react';
import {
  Swords,
  Play,
  SkipForward,
  XCircle,
  Plus,
  Trash2,
  Dices,
  Shield,
  Skull,
  User,
  GripVertical,
  Eye,
  ArrowUp,
  ArrowDown,
  Ellipsis,
  ScrollText,
  UserPlus,
} from 'lucide-react';
import { useStatBlockCards } from './map/statCardSlots';
import { HitPointsControl } from './tokenCard/HitPointsForm';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTokenListIgnoringMovement, useCombatState, usePeekTokenId, useGameStore } from '@/stores/gameStore';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { TURN_CARDS_OPEN, type TurnPassAnswer } from '@/services/socket';
import { useToast } from '@/contexts/ToastContext';
import { tokenRollFields, useTableRoll } from '@/hooks/useTableRoll';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import { useLongPress } from '@/hooks/useLongPress';
import { showRowWhileDraggedByGrip } from '@/utils/rowDrag';
import { api } from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Modal, { ModalLead } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { OnOff } from '@/components/ui/SettingsBlocks';
import StatusPill from '@/components/ui/StatusPill';
import { RowText, RowGroup, Row } from '@/components/ui/Row';
import { Hint } from '@/components/ui/Block';
import { cn } from '@/utils/cn';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import CharacterContextMenu from '@/components/campaign/CharacterContextMenu';
import { MORE_BUTTON, type FlatMenuItem } from '@/components/ui/menu';
import CharacterRollPicker from '@/components/campaign/CharacterRollPicker';
import NpcRollPicker from '@/components/campaign/NpcRollPicker';
import PassTime from '@/components/campaign/PassTime';
import CharacterSheetViewerModal from '@/components/character/CharacterSheetViewerModal';

import type { Character, CombatantEntry, Token } from '@/types';
import { CampaignRole, TokenType } from '@/types';
import { tokenDisplayName, tokenPublicName, characterRollPublicName } from '@/utils/tokenDisplayName';
import type { DamageRollPart } from '@/utils/rules/effects/damageParts';
import { controlsToken } from '@/utils/tokenOwnership';
import { campaignHasCharacter, canRollTokenCharacter } from '@/utils/tokenCharacter';
import { playedGameSystem } from '@/constants/game-systems';
import FramedPicture from '@/components/assets/FramedPicture';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function dispositionColor(entry: CombatantEntry): string {
  if (entry.type === 'player') return 'text-brand-ink';
  if (entry.disposition === 'friendly') return 'text-brand-ink';
  if (entry.disposition === 'hostile') return 'text-danger-ink';
  return 'text-stone-gray';
}

/** As large as the row's symbol (28 px, ctrl mock 12). */
function dispositionIcon(entry: CombatantEntry) {
  if (entry.type === 'player') return <User className="size-7" strokeWidth={1.5} />;
  if (entry.disposition === 'hostile') return <Skull className="size-7" strokeWidth={1.5} />;
  return <Shield className="size-7" strokeWidth={1.5} />;
}

// ---------------------------------------------------------------------------
// AddCombatantModal — GM picks a map token to add to initiative
// ---------------------------------------------------------------------------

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
  onClose: () => void;
}

function AddCombatantModal({ open, tokens, combatantIds, onAdd, onClose }: AddCombatantModalProps) {
  const available = tokens.filter((t) => !combatantIds.has(t.id) && t.visible);

  return (
    <Modal icon={UserPlus} open={open} onClose={onClose} title="Add Combatant" size="sm">
      <div className="row-list -mx-u8 px-u8 max-h-80 overflow-y-auto">
        {available.length === 0 ? (
          <p className="text-sm text-stone-gray text-center py-4">
            All visible tokens are already in initiative.
          </p>
        ) : (
          available.map((token) => (
            <div key={token.id} data-row-item="">
              <button
                type="button"
                onClick={() => { onAdd(token); onClose(); }}
                className="row row-lead row-fill w-full text-left hover:before:bg-moss-green/10"
              >
                <span className="row-ring">
                  {token.imageUrl ? (
                    <FramedPicture
                      src={token.imageUrl}
                      alt=""
                      className="w-8 h-8 rounded-full object-cover border border-moss-green/20 shrink-0"
                    />
                  ) : (
                    <TokenSymbolAvatar token={token} type={token.type} disposition={token.disposition} />
                  )}
                </span>
                <RowText
                  title={<span className="text-brand-ink">{token.name}</span>}
                  tag={TOKEN_TYPE_NAMES[token.type ?? TokenType.NPC]}
                  line={token.disposition ? <span className="capitalize">{token.disposition}</span> : undefined}
                />
              </button>
              {/*
                No initiative is shown here on purpose. A token keeps its last
                rolled value, but adding it to the order no longer carries that
                value in — a combatant joins as "—" and takes its place when
                something rolls. Advertising the old number on the button that
                adds it promised something the tracker would not deliver.
              */}
            </div>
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

/** The die and the bin: 22 px with a mouse, 44 px under a finger, whose overhang above and below the 40 px ring is given back so the row does not grow. */
const ACTION_BUTTON = 'p-1 touch-target pointer-coarse:-my-0.5 [.finger-controls_&]:-my-0.5 inline-flex items-center justify-center rounded-sm text-stone-gray transition-colors';

/** Whose turn it is, round the picture: 2 px of the row's own fill, then a 2 px ring in the accent. Drawn outside the picture, so a downed fighter's dimmed picture leaves it at full strength. */
const TURN_RING = 'shadow-[0_0_0_2px_var(--color-fill-on),0_0_0_4px_var(--color-accent)]';

/** What moved a combatant one place, which keeps the cursor after the move. */
type MoveControl = 'grip' | 'up' | 'down' | 'menu';

/** From the hit points this viewer sees, else from what the server says in their place. */
function combatantDown(entry: CombatantEntry): boolean {
  return entry.hp ? entry.hp.current <= 0 : entry.down === true;
}

/**
 * A combatant's picture, one block for the combat list and the Start Combat dialog: the token's picture in a round frame, else its symbol,
 * its own ring being the disposition. A downed fighter is dimmed; the turn's ring (TURN_RING) stands outside the picture.
 */
function CombatantPicture({ entry, token, active = false, down, coarsePointer = false }: {
  entry: CombatantEntry; token?: Token; active?: boolean; down: boolean; coarsePointer?: boolean;
}) {
  return entry.imageUrl ? (
    // A flex box, so the picture (an inline <img>) leaves no line-height gap under it: the ring is a circle round the picture.
    <span className={cn('flex rounded-full', active && TURN_RING)}>
      <FramedPicture
        src={entry.imageUrl}
        alt={entry.name}
        // A picture is a drag of its own to a browser: on a touch screen
        // only the grip drags.
        draggable={coarsePointer ? false : undefined}
        className={`w-8 h-8 rounded-full object-cover shrink-0 border-2 border-moss-green/20${down ? ' opacity-50' : ''}`}
      />
    </span>
  ) : (
    // A 28 px symbol in a 32 px box (the picture's size): its own ring is the disposition, the turn's ring stands outside it.
    <div className="rounded-full border-2 border-transparent">
      <span className={cn('block rounded-full', active && TURN_RING)}>
        <TokenSymbolAvatar token={token} type={entry.type} disposition={entry.disposition} characterId={entry.characterId} className={down ? 'w-7 h-7 opacity-50' : 'w-7 h-7'} />
      </span>
    </div>
  );
}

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
  mapId: string | null;
  isDragOver: boolean;
  /** Id of the hidden hint that tells a keyboard user how the grip moves a row. */
  reorderHintId: string;
  onSetInitiative: (tokenId: string, value: number | null) => void;
  onRoll: (tokenId: string) => void;
  onRemove: (tokenId: string) => void;
  onDragStart: (e: React.DragEvent, tokenId: string) => void;
  onDragOver: (e: React.DragEvent, tokenId: string) => void;
  onDrop: (e: React.DragEvent, tokenId: string) => void;
  onDragEnd: () => void;
  /** Move this combatant one place up (-1) or down (1), from the control named, which keeps the cursor. */
  onMove: (tokenId: string, step: -1 | 1, from: MoveControl) => void;
  /** First and last in the order: Up and Down go no further. */
  isFirst: boolean;
  isLast: boolean;
  /** Right-clicking the row, or a finger's long-press on it, offers this viewer something: the sheet, rolls, or both. */
  hasMenu: boolean;
  /** Double-clicking the row opens the combatant's character sheet. */
  hasSheet: boolean;
  /** Open the row's menu at a point; `byKeyboard` puts the cursor in it; `fromMore` is the row's ... button, where the cursor comes back. */
  onOpenMenu: (tokenId: string, x: number, y: number, byKeyboard: boolean, fromMore?: boolean) => void;
  /** On a touch screen the GM's die and bin are one ... button, which opens the row's menu (the tracker's `phoneActions`, 'menu' by default). */
  moreButton: boolean;
  onOpenSheet: (tokenId: string) => void;
  /** Given (the GM, on a creature with a stat block), a press on the name opens its stat block card. */
  onOpenStatBlock?: () => void;
  /** Who controls the creature now through an effect (Dominate Person): a badge after the name (ctrl mock 12). */
  controller?: string;
}

interface MoveButtonsProps {
  tokenId: string;
  name: string;
  isFirst: boolean;
  isLast: boolean;
  onMove: CombatantRowProps['onMove'];
  className: string;
}

/** The grip's Up and Down arrow keys, as buttons. */
function MoveButtons({ tokenId, name, isFirst, isLast, onMove, className }: MoveButtonsProps) {
  return (
    <>
      <button
        type="button"
        data-move-token={tokenId}
        data-move="up"
        onClick={() => onMove(tokenId, -1, 'up')}
        disabled={isFirst}
        aria-label={`Move ${name} up`}
        title="Move up one place"
        className={className}
      >
        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        data-move-token={tokenId}
        data-move="down"
        onClick={() => onMove(tokenId, 1, 'down')}
        disabled={isLast}
        aria-label={`Move ${name} down`}
        title="Move down one place"
        className={className}
      >
        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </>
  );
}

/**
 * Where a right-click opens the menu. One from the keyboard (the menu key, or
 * Shift+F10) has no pointer position, so the menu opens under the element.
 */
function menuPoint(e: React.MouseEvent): { x: number; y: number; byKeyboard: boolean } {
  if (e.clientX === 0 && e.clientY === 0) {
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    return { x: rect.left, y: rect.bottom, byKeyboard: true };
  }
  return { x: e.clientX, y: e.clientY, byKeyboard: false };
}

function CombatantRow({
  token, entry, isActive, isPeeked, isGM, coarsePointer, canRoll, isDragOver, reorderHintId,
  onSetInitiative, onRoll, onRemove,
  onDragStart, onDragOver, onDrop, onDragEnd, onMove, isFirst, isLast,
  hasMenu, hasSheet, onOpenMenu, moreButton, onOpenSheet, onOpenStatBlock, controller,
}: CombatantRowProps) {
  const [editing, setEditing] = useState(false);
  // The GM's hit points by hand under the row, opened from its HP (the token card's form).
  const [hpOpen, setHpOpen] = useState(false);
  const [inputVal, setInputVal] = useState(entry.initiative !== null ? String(entry.initiative) : '');
  const inputRef = useRef<HTMLInputElement>(null);
  const valueButtonRef = useRef<HTMLButtonElement>(null);
  // Enter and Escape hand the cursor back to the value; a click elsewhere
  // (the input's blur) leaves it where the click put it.
  const refocusValue = useRef(false);
  const name = tokenDisplayName(entry);
  const scrollInPadding = /(^|\s)\S{1,9}$/.test(name);
  // From the hit points this viewer sees, else from what the server says in their place.
  const down = combatantDown(entry);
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

  /** Rolling and removing are gated separately: a player may roll for their own combatant, but only the DM decides who is in the fight. */
  const actions = (canRoll || isGM) && (moreButton ? (
    // One button for the GM's whole menu (Move up and down, roll, remove).
    <button
      type="button"
      data-combatant-more={entry.tokenId}
      aria-haspopup="menu"
      aria-label={`Actions for ${name}`}
      title="Move, roll initiative or remove"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        onOpenMenu(entry.tokenId, rect.left, rect.bottom, e.detail === 0, true);
      }}
      className={MORE_BUTTON}
    >
      <Ellipsis className="size-5" aria-hidden="true" />
    </button>
  ) : (
    <>
      {canRoll && (
        <button
          type="button"
          onClick={() => onRoll(entry.tokenId)}
          aria-label={`Roll initiative for ${name}`}
          title={isGM ? 'Roll initiative for this token' : 'Roll your initiative'}
          className={cn(ACTION_BUTTON, 'hover:bg-moss-green/10 hover:text-brand-ink')}
        >
          <Dices className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
      {isGM && (
        <button
          type="button"
          onClick={() => onRemove(entry.tokenId)}
          aria-label={`Remove ${name} from initiative`}
          title="Remove from initiative"
          className={cn(ACTION_BUTTON, 'hover:bg-danger/10 hover:text-danger-ink')}
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </>
  ));

  /** Drag handle (GM). The handle also takes the Up and Down arrow keys, which move the row one place. It drags with every pointer, and is the only part of the row a finger drags. */
  const grip = isGM && (
    <button
      type="button"
      data-grip-token={entry.tokenId}
      data-drag-grip
      draggable
      aria-label={`Move ${name}`}
      aria-describedby={reorderHintId}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          // The map nudges selected walls on these keys at the window.
          e.preventDefault();
          e.stopPropagation();
          onMove(entry.tokenId, e.key === 'ArrowUp' ? -1 : 1, 'grip');
        }
      }}
      // Its box on the row's left line; a finger's 44 px overhang the slot: 15 px past the line on the left, and on the right (-mr)
      // over the gap and 11 px of the picture, which the grip is drawn over, so the dots stand as far from the picture as a mouse's.
      className="-ml-1 pointer-coarse:-ml-[0.9375rem] pointer-coarse:-mr-[0.9375rem] pointer-coarse:relative pointer-coarse:z-10 pointer-coarse:-my-2 [.finger-controls_&]:-my-2 shrink-0 touch-target inline-flex items-center justify-center rounded-sm cursor-grab active:cursor-grabbing focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand/50"
    >
      <GripVertical className="w-3.5 h-3.5 text-stone-gray hover:text-stone-gray transition-colors" aria-hidden="true" />
    </button>
  );

  const nameClasses = isActive ? 'text-accent-ink' : 'text-brand-ink';
  return (
    <div data-row-item="">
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
      // With nothing to offer, the browser keeps its own menu, as it does in
      // a value being typed. Android's own long-press is the hook's.
      onContextMenu={hasMenu ? (e) => {
        if ((e.target as Element).closest('input')) return;
        if (longPress.takeContextMenu(e)) return;
        e.preventDefault();
        const at = menuPoint(e);
        onOpenMenu(entry.tokenId, at.x, at.y, at.byKeyboard);
      } : undefined}
      // The value, the die, the bin and the grip keep their own clicks.
      onDoubleClick={hasSheet ? (e) => {
        if ((e.target as Element).closest('input, button:not([data-combatant-name])')) return;
        onOpenSheet(entry.tokenId);
      } : undefined}
      // No text selection or callout from a held finger; a value being
      // typed stays selectable. "Down" and the hit points stay on one line.
      className={cn(
        'group/combatant select-none [-webkit-touch-callout:none] [&_input]:select-text [&_.row-line]:whitespace-nowrap',
        isDragOver && 'shadow-[inset_0_2px_0_0_var(--color-moss-green)]',
        rowDrags && 'cursor-grab active:cursor-grabbing',
        // The hit points are a control for the GM: 16 px under a finger, the whole line with them, so its air stays 12 px.
        isGM && 'pointer-coarse:[&_.row-line]:text-base',
      )}
      aria-current={isActive ? 'true' : undefined}
      fill={isDragOver
        ? ''
        : isActive
          // Whose turn it is: the whole row on the lighter fill, no tint and no frame; the picture's ring (TURN_RING) and the banner say it too.
          ? 'before:bg-fill-on'
          : isPeeked
            // Mirrors the map: hovering a token there tints its row here.
            ? 'before:bg-moss-green/10 before:ring-1 before:ring-inset before:ring-moss-green/40'
            : 'hover:before:bg-moss-green/5'}
      grip={isGM}
      lead={(
        <div className="flex items-center gap-1">
        {grip}
        {/* Token image. */}
        <div className="relative shrink-0">
          <CombatantPicture entry={entry} token={token} active={isActive} down={down} coarsePointer={coarsePointer} />
          {/* With a mouse, the GM's Up and Down buttons cover the picture while
              a button in the row has the keyboard's focus, so they take no room
              and nothing moves when they show. A mouse click gives a button no
              visible focus, so it brings no arrows; on a touch screen they sit
              beside the die. They stay in the tab order while unseen, and show
              as the Tab key reaches them. */}
          {isGM && !coarsePointer && (
            <div className="absolute inset-x-0 -inset-y-1 z-10 flex flex-col rounded-sm bg-soft-cream opacity-0 pointer-events-none group-has-[button:focus-visible]/combatant:opacity-100 group-has-[button:focus-visible]/combatant:pointer-events-auto">
              <MoveButtons
                tokenId={entry.tokenId}
                name={name}
                isFirst={isFirst}
                isLast={isLast}
                onMove={onMove}
                className="flex-1 inline-flex items-center justify-center rounded-sm text-stone-gray hover:bg-moss-green/10 hover:text-brand-ink transition-colors disabled:opacity-40 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50"
              />
            </div>
          )}
        </div>
        </div>
      )}
      // The name; a long name wraps, never cut off. The active turn shows in the row's lighter fill and the picture's ring (and the banner above the list).
      title={onOpenStatBlock ? (
        // Dotted, with a scroll, so it reads as a way in; its menu stays on a right-click or a long-press.
        <button
          type="button"
          data-combatant-name={entry.tokenId}
          title="Open the stat block"
          onClick={onOpenStatBlock}
          className={`block max-w-full touch-hit min-h-0! text-left rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand/50 ${nameClasses}`}
        >
          {/* The scroll stands in the name's end padding, so it never wraps away from the last word; after a long last word it may
              take the next line instead, as the padding would break that word in a narrow rail. */}
          <span className={`block ${NAME_TRIM}`}>
            <span className={cn('underline decoration-dotted underline-offset-4', scrollInPadding && 'pr-5')}>{name}</span>{!scrollInPadding && ' '}
            <ScrollText className={cn('inline-block w-4 h-4 align-[-0.125rem] text-ink-muted', scrollInPadding && '-ml-4')} aria-hidden="true" />
          </span>
        </button>
      ) : hasMenu ? (
        // A button, so the menu opens from a click, a tap or the keyboard,
        // under the name. From the keyboard (a click with no mouse button
        // count) the cursor goes into the menu. The second click of a
        // double-click opens nothing: the double-click opens the sheet.
        <button
          type="button"
          data-combatant-name={entry.tokenId}
          title={hasSheet ? 'Click for the sheet and rolls, or double-click to open the sheet.' : 'Click for rolls.'}
          onClick={(e) => {
            if (e.detail > 1) return;
            const rect = e.currentTarget.getBoundingClientRect();
            onOpenMenu(entry.tokenId, rect.left, rect.bottom, e.detail === 0);
          }}
          className={`block max-w-full touch-hit min-h-0! text-left rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand/50 ${nameClasses}`}
        >
          {/* A block of its own, so the cap trim applies (a button's own text box is not trimmed). */}
          <span className={`block ${NAME_TRIM}`}>{name}</span>
        </button>
      ) : (
        <span className={nameClasses}>{name}</span>
      )}
      pill={controller && <StatusPill size="md" tone="warn" className="font-semibold">{controller}</StatusPill>}
      // Whole parts (Down, the hit points): one that does not fit beside the other wraps to the next line, never into the symbols.
      line={(down || entry.hp) && (
        <span className="library-row-parts">
          {down && <span className="font-semibold text-danger-ink">Down</span>}
          {entry.hp && <span>{isGM && token ? (
            <button type="button" aria-expanded={hpOpen} onClick={() => setHpOpen(!hpOpen)} title="Damage, heal or temporary hit points"
              className="touch-hit min-h-0! whitespace-nowrap leading-5 [text-box:trim-both_cap_alphabetic] rounded-sm hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand">
              {`HP ${entry.hp.current}/${entry.hp.max}`}
            </button>
          ) : `HP ${entry.hp.current}/${entry.hp.max}`}</span>}
        </span>
      )}
      trailing={(
        <div className="flex items-center">
          {/* Disposition icon */}
          <span className={`shrink-0 ${dispositionColor(entry)}`}>
            {dispositionIcon(entry)}
          </span>

          {/* Initiative value: editable for the GM; 20 px, as large as the side symbol (ctrl mock 12) */}
          <div className="shrink-0 w-8 text-right">
            {isGM && editing ? (
              <input
                ref={inputRef}
                type="number"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                onBlur={commitEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { refocusValue.current = true; commitEdit(); }
                  if (e.key === 'Escape') { refocusValue.current = true; setEditing(false); }
                }}
                aria-label={`Initiative for ${name}`}
                className="input-field-number w-8 text-center text-xl font-bold bg-paper/70 text-ink border border-warm-amber/50 rounded-sm py-0.5 focus:outline-hidden focus:ring-1 focus:ring-warm-amber"
              />
            ) : isGM ? (
              <button
                ref={valueButtonRef}
                type="button"
                className={`touch-hit min-h-0! inline-flex items-center justify-center text-xl font-bold cursor-pointer rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand/50 ${isActive ? 'text-accent-ink' : 'text-stone-gray'}`}
                onClick={() => setEditing(true)}
                aria-label={`Initiative for ${name}: ${entry.initiative !== null ? entry.initiative : 'none'}. Edit`}
                title="Click to edit initiative value."
              >
                {entry.initiative !== null ? entry.initiative : '—'}
              </button>
            ) : (
              <span className={`text-xl font-bold cursor-default ${isActive ? 'text-accent-ink' : 'text-stone-gray'}`}>
                {entry.initiative !== null ? entry.initiative : '—'}
              </span>
            )}
          </div>
        </div>
      )}
      actions={actions}
    />
    {hpOpen && token && (
      // In the text column (the grip, the picture and the gap before it); on a touch screen, where that leaves too little, the row's full width.
      <div className="ml-[3.625rem] pointer-coarse:ml-0 pb-u12">
        <HitPointsControl token={token} startMode="damage" />
      </div>
    )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main InitiativeTracker component
// ---------------------------------------------------------------------------

export default function InitiativeTracker({ phoneActions = 'menu' }: {
  /**
   * Where a touch screen puts the GM's die and bin: in one ... button at the row's end that opens the row's menu ('menu'),
   * or beside the value there as with a mouse ('row'). Both leave the row one line; /dev/combat?look=row shows the second.
   * 'menu' is the app's: at 360 px, 'row' leaves the name about 70 px, so an 18-letter name takes three lines or breaks inside a word.
   */
  phoneActions?: 'row' | 'menu';
} = {}) {
  const { userRole, currentMap, viewedMap, campaign } = useCampaign();
  const { user } = useAuth();
  const { showToast } = useToast();
  // Initiative reads token names/ids, not coordinates — skip move re-renders.
  const tokens = useTokenListIgnoringMovement();
  const { socket } = useWebSocket();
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
  // Start combat (5E 2014 surprise): the dialog's surprised combatants, null while it is closed.
  const [surprisePick, setSurprisePick] = useState<Set<string> | null>(null);
  // The turn this page has asked to end: the button waits for the next turn, so a second tap sends nothing. A refusal,
  // or no answer in time, gives the button back.
  const [endingTurnId, setEndingTurnId] = useState<string | null>(null);
  const [showNextRoundConfirm, setShowNextRoundConfirm] = useState(false);
  // A pass the server refused while a reaction card of the turn is open (TURN_CARDS_OPEN): which one, and the turn it named, to
  // send again with skipCards once the GM confirms. The refused turn, so a turn that passed meanwhile is not the one ended.
  const [skipCardsFor, setSkipCardsFor] = useState<{ pass: 'next' | 'nextRound'; turnId?: string } | null>(null);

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
  const [menu, setMenu] = useState<{ tokenId: string; x: number; y: number; byKeyboard: boolean; fromMore: boolean; opening: number } | null>(null);
  const menuOpenings = useRef(0);
  const [sheet, setSheet] = useState<{ character: Character; tokenId: string } | null>(null);
  const [characterRolls, setCharacterRolls] = useState<{ tokenId: string; characterId: string; x: number; y: number } | null>(null);
  const [creatureRolls, setCreatureRolls] = useState<{ tokenId: string; x: number; y: number } | null>(null);
  const membership = campaign?.memberships?.find((m) => m.userId === user?.id);

  const tokenOf = (tokenId: string): Token | undefined => tokens.find((t) => t.id === tokenId);
  // A creature an effect hands over (Dominate Person): the badge names who controls it now, the DM or a player.
  const effects = useGameStore((s) => s.effects);
  const controllerOf = (entry: CombatantEntry): string | undefined => {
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

  /**
   * What a combatant's menu offers this viewer, in order. A row has a menu
   * when this holds anything, so its right-click, long-press and name open
   * exactly the menus there are. A roll picker opens where the menu is open.
   */
  const combatantMenuItems = (entry: CombatantEntry): FlatMenuItem[] => {
    const items: FlatMenuItem[] = [];
    if (offersSheet(entry)) {
      items.push({ kind: 'command', id: 'view-sheet', icon: Eye, label: 'View Character Sheet', run: () => { void openSheet(entry.tokenId); } });
    }
    const token = tokenOf(entry.tokenId);
    if (token && (offersCharacterRolls(token) || offersCreatureRolls(token))) {
      items.push({
        kind: 'command', id: 'roll', icon: Dices, label: 'Roll...',
        run: () => {
          if (!menu) return;
          const { x, y } = menu;
          if (offersCharacterRolls(token) && token.characterId) {
            setCharacterRolls({ tokenId: token.id, characterId: token.characterId, x, y });
          } else {
            setCreatureRolls({ tokenId: token.id, x, y });
          }
        },
      });
    }
    // Where a finger has no arrows and no mouse to drag with, the GM's row actions too: one menu, as a long-press opens it.
    if (isGM && coarsePointer) {
      const index = combatState.combatants.findIndex((c) => c.tokenId === entry.tokenId);
      if (items.length > 0) items.push({ kind: 'separator', id: 'row-sep' });
      items.push(
        { kind: 'command', id: 'move-up', icon: ArrowUp, label: 'Move up', disabled: index <= 0, run: () => moveCombatant(entry.tokenId, -1, 'menu') },
        { kind: 'command', id: 'move-down', icon: ArrowDown, label: 'Move down', disabled: index === combatState.combatants.length - 1, run: () => moveCombatant(entry.tokenId, 1, 'menu') },
        { kind: 'command', id: 'roll-initiative', icon: Dices, label: 'Roll initiative', run: () => handleRollForToken(entry.tokenId) },
        { kind: 'separator', id: 'remove-sep' },
        { kind: 'command', id: 'remove', icon: Trash2, label: 'Remove from initiative', tone: 'danger', run: () => handleRemove(entry.tokenId) },
      );
    }
    return items;
  };

  /** A combatant's token on the table's map, which the GM keeps while preparing another. */
  const tableTokenOf = (tokenId: string): Token | undefined => currentMap?.tokens?.find((t) => t.id === tokenId);

  const openSheet = async (tokenId: string) => {
    const characterId = combatantOf(tokenId)?.characterId;
    if (!characterId) return;
    try {
      const { character } = await api.getCharacter(characterId);
      setSheet({ character, tokenId });
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Could not open that character sheet.', 'error');
    }
  };

  const closeMenu = () => {
    const opened = menu;
    setMenu(null);
    // From the keyboard, the cursor goes back to the name or the ... button it came from.
    if (opened?.byKeyboard) {
      listRef.current?.querySelector<HTMLElement>(`[${opened.fromMore ? 'data-combatant-more' : 'data-combatant-name'}="${CSS.escape(opened.tokenId)}"]`)?.focus();
    }
  };

  /**
   * Who may roll for a given combatant: the GM for anyone, a player only for a
   * token they control. `controlledBy` is the same field that decides who may
   * move a token, so the die appears exactly where the player already has
   * authority. The server enforces the same rule — this only decides whether to
   * draw the button.
   */
  const canRollFor = useCallback((tokenId: string) => {
    if (isGM) return true;
    // Only before the fight starts: re-rolling re-sorts the order, and the turn
    // pointer walks it by position, so a mid-combat change can skip someone's
    // turn. The server enforces the same rule, and that a spectator controls
    // no token.
    if (combatState.active) return false;
    return tokens.some((t) => t.id === tokenId && controlsToken(t, user?.id, userRole));
  }, [isGM, user, userRole, combatState.active, tokens]);

  /** A player has a combatant of their own that still has no initiative value. */
  const playerNeedsToRoll = !isGM && combatState.combatants.some(
    (c) => c.initiative === null && canRollFor(c.tokenId)
  );

  // ── GM Actions ───────────────────────────────────────────────────────────

  const handleAddToken = useCallback((token: Token) => {
    if (!socket || !viewedMapId) return;
    socket.emitInitiativeAdd({ tokenId: token.id, mapId: viewedMapId });
  }, [socket, viewedMapId]);

  const handleRemove = useCallback((tokenId: string) => {
    if (!socket) return;
    socket.emitInitiativeRemove({ tokenId });
  }, [socket]);

  /**
   * The map a combatant's token is on. An entry follows its token to another
   * map, so the one the table is showing is only the fallback.
   */
  const mapOf = useCallback((tokenId: string): string | null =>
    combatState.combatants.find((c) => c.tokenId === tokenId)?.mapId ?? mapId,
  [combatState.combatants, mapId]);
  /**
   * The rolls of a combatant on a map the table is not on go to the GM
   * alone: its name, or what it rolls, would tell the players of a map
   * being prepared. As the server does with its initiative roll.
   */
  const rollFor = (tokenId: string) => (expression: string, purpose: string, characterName?: string, damageParts?: DamageRollPart[]) =>
    tableRoll({ expression, purpose, characterName, damageParts, ...tokenRollFields(tokenId, mapOf(tokenId)), ...(mapOf(tokenId) !== mapId ? { secret: true } : {}) });

  const handleSetInitiative = useCallback((tokenId: string, value: number | null) => {
    const onMap = mapOf(tokenId);
    if (!socket || !onMap) return;
    socket.emitInitiativeSet({ tokenId, mapId: onMap, value });
  }, [socket, mapOf]);

  const handleRollForToken = useCallback((tokenId: string) => {
    const onMap = mapOf(tokenId);
    if (!socket || !onMap) return;

    // No expression is sent. The server derives initiative from the combatant's
    // character sheet or stat block — it holds both, and this panel holds
    // neither. It also means a roll from here and a roll from the map's
    // right-click menu produce the same number by construction.
    //
    // This used to send a flat `1d20` for everything, so a Dexterity 20 rogue
    // rolled exactly what a Dexterity 8 wizard did.
    const token = tokens.find((t) => t.id === tokenId);
    socket.emitInitiativeRoll({ tokenId, mapId: onMap, characterName: token ? tokenPublicName(token) : undefined });
  }, [socket, mapOf, tokens]);

  // The campaign's surprise rule: the 2014 one (its default) skips a surprised creature's first turn, so the GM marks
  // who is surprised as the fight starts; the 2024 one skips nothing, and the fight starts at once.
  const surpriseSkipsTurn = campaign?.rules?.surprise !== '2024-disadvantage-initiative';

  const handleStart = useCallback(() => {
    if (!socket) return;
    if (surpriseSkipsTurn) {
      setSurprisePick(new Set(combatState.combatants.filter((c) => c.surprised).map((c) => c.tokenId)));
      return;
    }
    socket.emitInitiativeStart();
  }, [socket, surpriseSkipsTurn, combatState.combatants]);

  const handleStartConfirmed = useCallback(() => {
    if (!socket || !surprisePick) return;
    socket.emitInitiativeStart({ surprised: [...surprisePick] });
    setSurprisePick(null);
  }, [socket, surprisePick]);

  /** Ask the GM to skip the turn's open reaction cards where the server refused the pass for them. */
  const askToSkipCards = useCallback((pass: 'next' | 'nextRound', turnId: string | undefined) => (answer: TurnPassAnswer | undefined) => {
    if (answer && !answer.ok && answer.error === TURN_CARDS_OPEN) setSkipCardsFor({ pass, turnId });
  }, []);

  const handleNext = useCallback(() => {
    if (!socket) return;
    void socket.emitInitiativeNext(combatState.turnId)?.then(askToSkipCards('next', combatState.turnId));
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
    else void socket.emitInitiativeNextRound(refused.turnId, true);
  }, [socket, skipCardsFor]);

  const handleEnd = useCallback(() => {
    if (!socket) return;
    setShowEndConfirm(true);
  }, [socket]);

  const handleEndConfirmed = useCallback(() => {
    setShowEndConfirm(false);
    if (!socket) return;
    socket.emitInitiativeEnd();
  }, [socket]);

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
    const button = moved.from === 'grip' || moved.from === 'menu' ? null
      : listRef.current?.querySelector<HTMLButtonElement>(`[data-move-token="${id}"][data-move="${moved.from}"]`);
    const target = button && !button.disabled ? button : listRef.current?.querySelector<HTMLElement>(`[data-grip-token="${id}"]`);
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
  const handleEndTurn = () => {
    if (!socket || !currentCombatant || !combatState.turnId) return;
    const turnId = combatState.turnId;
    setEndingTurnId(turnId);
    void socket.emitInitiativeEndTurn({ tokenId: currentCombatant.tokenId, turnId }).then((answer) => {
      if (!answer.ok) setEndingTurnId((ending) => (ending === turnId ? null : ending));
    });
  };

  // ── Render ───────────────────────────────────────────────────────────────

  const hasCombatants = combatState.combatants.length > 0;
  /** Where the fight is: its round, or how many are ready before it starts. */
  const statusBadges = (
    <>
      {combatState.active && (
        <span className="text-xs font-bold text-accent-ink bg-warm-amber/10 border border-warm-amber/20 rounded-sm px-1.5 py-0.5">
          Round {combatState.round}
        </span>
      )}
      {hasCombatants && !combatState.active && (
        <span className="text-xs text-stone-gray bg-stone-gray/10 rounded-sm px-1.5 py-0.5">
          {combatState.combatants.length} ready
        </span>
      )}
    </>
  );

  return (
    <>
      <div>
        {isGM && (
          <>
            <p id={reorderHintId} className="sr-only">
              Use the Up and Down arrow keys to move this combatant one place in the order.
            </p>
            <p role="status" aria-live="polite" className="sr-only">{moveAnnouncement}</p>
          </>
        )}
        {/* The panel's header names it (DesktopTable); the round, or the
            count ready, stands alone above the list. */}
        {(combatState.active || hasCombatants) && (
          <div className="flex items-center gap-2 pb-3">
            {statusBadges}
            {isGM && combatState.active && (
              <Button
                variant="soft"
                iconOnly
                icon={XCircle}
                className="ml-auto text-danger-ink"
                onClick={handleEnd}
                aria-label="End combat"
              />
            )}
          </div>
        )}

        {(
          <div className="space-y-3">
            {/* Active turn banner */}
            {combatState.active && currentCombatant && (
              <div className="flex items-center gap-2 px-3 py-2 bg-warm-amber/10 border border-warm-amber/30 rounded-lg">
                <div className="w-2 h-2 rounded-full bg-warm-amber animate-pulse shrink-0" />
                <span className="text-xs font-semibold text-accent-ink truncate">
                  {tokenDisplayName(currentCombatant)}'s turn
                </span>
              </div>
            )}

            {/* The player's own End turn: the same pass as the GM's Next */}
            {ownTurn && (
              <Button
                variant="soft-accent"
                icon={SkipForward}
                className="w-full"
                disabled={endingTurnId === combatState.turnId}
                onClick={handleEndTurn}
              >
                End turn
              </Button>
            )}

            {/* Combatant list */}
            {hasCombatants ? (
              <div ref={listRef} className="row-list row-list-note">
                {combatState.combatants.map((entry, index) => (
                  <CombatantRow
                    token={tokenOf(entry.tokenId)}
                    key={entry.tokenId}
                    isFirst={index === 0}
                    isLast={index === combatState.combatants.length - 1}
                    entry={entry}
                    isActive={combatState.active && entry.tokenId === combatState.currentTokenId}
                    isPeeked={entry.tokenId === peekTokenId}
                    isGM={isGM}
                    coarsePointer={coarsePointer}
                    canRoll={canRollFor(entry.tokenId)}
                    mapId={mapId}
                    isDragOver={isGM && dragOverTokenId === entry.tokenId}
                    reorderHintId={reorderHintId}
                    onSetInitiative={handleSetInitiative}
                    onRoll={handleRollForToken}
                    onRemove={handleRemove}
                    onDragStart={handleDragStart}
                    onDragOver={handleDragOver}
                    onDrop={handleDrop}
                    onDragEnd={handleDragEnd}
                    onMove={moveCombatant}
                    hasMenu={combatantMenuItems(entry).length > 0}
                    hasSheet={offersSheet(entry)}
                    onOpenStatBlock={(() => {
                      const combatant = tokenOf(entry.tokenId);
                      return isGM && combatant?.statBlock && !combatant.characterId
                        ? () => useStatBlockCards.getState().open(entry.tokenId) : undefined;
                    })()}
                    moreButton={isGM && coarsePointer && phoneActions === 'menu'}
                    onOpenMenu={(tokenId, x, y, byKeyboard, fromMore = false) => {
                      menuOpenings.current += 1;
                      setMenu({ tokenId, x, y, byKeyboard, fromMore, opening: menuOpenings.current });
                    }}
                    controller={controllerOf(entry)}
                    onOpenSheet={(tokenId) => {
                      // A double-click on the name: its first click opened the menu.
                      setMenu(null);
                      void openSheet(tokenId);
                    }}
                  />
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-4 text-center text-stone-gray">
                <Swords className="w-8 h-8 opacity-30" />
                <div className="flex flex-col gap-3">
                  <Hint>No combatants yet</Hint>
                  {isGM && <Hint>Add tokens from the map to begin.</Hint>}
                </div>
              </div>
            )}

            {/* GM controls */}
            {isGM && (
              <div>
                {(viewedMapId || hasCombatants) && <RowGroup as="div" className="row-group-ruled space-y-2">
                {/* Add combatant */}
                {viewedMapId && (
                  <button
                    onClick={() => setShowAddModal(true)}
                    className="touch-target w-full flex items-center justify-center gap-2 py-1.5 px-3 text-xs font-medium text-brand-ink border border-dashed border-moss-green/30 rounded-lg hover:bg-moss-green/5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Combatant
                  </button>
                )}

                {/* Start, or Next and Next round sharing the width: 44 px buttons. End combat is beside the round, above. */}
                {hasCombatants && (
                  !combatState.active ? (
                    <Button variant="soft-accent" icon={Play} className="w-full" onClick={handleStart}>
                      Start Combat
                    </Button>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <Button variant="soft-accent" className="min-w-0" onClick={handleNext}>
                        Next Turn
                      </Button>
                      <Button variant="soft" className="min-w-0" onClick={handleNextRound}>
                        Next Round
                      </Button>
                    </div>
                  )
                )}

                </RowGroup>}

                {/* Time outside a fight: counts the rounds of the table's effects */}
                <PassTime rules={campaign?.rules} />
              </div>
            )}

            {/* Initiative hint for GM */}
            {isGM && hasCombatants && !combatState.active && (
              // Parts wrap whole and carry no separator, so none can dangle at a line's end or start.
              <Hint className="flex flex-wrap justify-center gap-x-u16 text-center">
                <span>Drag to reorder</span>
                <span>Click a value to edit.</span>
                {coarsePointer && phoneActions === 'menu'
                  // The die is in the row's menu there.
                  ? <span><Ellipsis className="w-3 h-3 inline" /> Actions on a row: move, roll or remove</span>
                  : <span><Dices className="w-3 h-3 inline" /> to roll</span>}
              </Hint>
            )}

            {/* The same nudge for a player who has a combatant of their own and
                has not rolled yet — the die is small and easy to miss. */}
            {!isGM && hasCombatants && !combatState.active && playerNeedsToRoll && (
              <Hint className="text-center">
                <Dices className="w-3 h-3 inline" /> to roll your initiative
              </Hint>
            )}
          </div>
        )}
      </div>

      {/* Add combatant modal */}
      <AddCombatantModal
        open={showAddModal && viewedMapId !== null}
        tokens={tokens}
        combatantIds={combatantIds}
        onAdd={handleAddToken}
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
            autoFocus={menu.byKeyboard}
            items={combatantMenuItems(entry)}
            onClose={closeMenu}
            title={tokenDisplayName(tokenOf(menu.tokenId) ?? entry)}
          />
        );
      })()}

      {sheet && campaign && membership && (
        <CharacterSheetViewerModal
          character={sheet.character}
          campaignId={campaign.id}
          membership={membership}
          // Rolls from it reach the whole table, as from Roll... below,
          // or the GM alone for a combatant on a map the table is not on.
          // Named as the map names the token, read from the table's map
          // when the GM has another on screen.
          publicName={characterRollPublicName(tokenOf(sheet.tokenId) ?? tableTokenOf(sheet.tokenId), user?.id)}
          secretRolls={mapOf(sheet.tokenId) !== mapId}
          rollToken={tokenRollFields(sheet.tokenId, mapOf(sheet.tokenId))}
          onClose={() => setSheet(null)}
        />
      )}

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
          onRollInitiative={canRollFor(characterRolls.tokenId) ? () => handleRollForToken(characterRolls.tokenId) : undefined}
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
        open={surprisePick !== null}
        onClose={() => setSurprisePick(null)}
        title="Start Combat"
        icon={Swords}
        size="sm"
        footer={(
          <>
            <Button variant="soft" onClick={() => setSurprisePick(null)}>Cancel</Button>
            <Button variant="soft-accent" icon={Play} onClick={handleStartConfirmed}>Start Combat</Button>
          </>
        )}
      >
        <ModalLead>A surprised creature cannot move or act on its first turn, and cannot take reactions until that turn ends.</ModalLead>
        <RowGroup as="div">
          {combatState.combatants.map((c) => (
            <Row
              key={c.tokenId}
              // The combat list's picture and masked name; a creature someone else controls (Dominate Person) carries the same badge as there.
              lead={<CombatantPicture entry={c} token={tokenOf(c.tokenId)} down={combatantDown(c)} />}
              title={<span className="text-brand-ink">{tokenDisplayName(c)}</span>}
              pill={controllerOf(c) && <StatusPill size="md" tone="warn" className="font-semibold">{controllerOf(c)}</StatusPill>}
              trailing={(
                <OnOff
                  label={`${tokenDisplayName(c)} surprised`}
                  checked={surprisePick?.has(c.tokenId) ?? false}
                  onChange={(on) => setSurprisePick((pick) => {
                    const next = new Set(pick);
                    if (on) next.add(c.tokenId);
                    else next.delete(c.tokenId);
                    return next;
                  })}
                />
              )}
            />
          ))}
        </RowGroup>
      </Modal>

      {/* Next round: the turns left, passed as Next passes them */}
      <ConfirmDialog
        isOpen={showNextRoundConfirm}
        title="Next Round"
        message={`Pass the ${turnsLeft} ${turnsLeft === 1 ? 'turn' : 'turns'} left and start round ${combatState.round + 1}?`}
        confirmLabel="Next Round"
        variant="warning"
        onConfirm={handleNextRoundConfirmed}
        onCancel={() => setShowNextRoundConfirm(false)}
      />

      {/* A reaction card of the turn is open: the reaction would land in the next turn, so the GM skips it to pass (GM only: the server asks only the GM, and honours skipCards only from the GM) */}
      <ConfirmDialog
        isOpen={skipCardsFor !== null}
        title="Reaction cards open"
        message="Reaction cards are still open. If you pass, they count as Skip: nobody reacts and the attacks and spells waiting on them go on."
        confirmLabel="Skip and pass"
        variant="warning"
        onConfirm={handleSkipCardsConfirmed}
        onCancel={() => setSkipCardsFor(null)}
      />

      {/* End combat confirmation */}
      <ConfirmDialog
        isOpen={showEndConfirm}
        title="End Combat"
        message="End combat and clear initiative order?"
        confirmLabel="End Combat"
        variant="danger"
        onConfirm={handleEndConfirmed}
        onCancel={() => setShowEndConfirm(false)}
      />
    </>
  );
}
