/**
 * Campaign Roster Component
 * Displays campaign members and their assigned characters with click handlers
 * Supports real-time updates via WebSocket
 *
 * The Party tab's first card, on the app's shared blocks (2026-12-20): the card head of the other tabs, then the one row (ui/Row) per
 * character, in groups under an accent sub-header. A member with no character is one row of their own.
 */

import { hitDieSpendAtTable } from '@/utils/hitDice';
import { CREATURE_DISC, HP_HUES, TOKEN_RING_HUES, hpTier, hueColour } from '@/utils/tokenColours';
import { flushSync } from 'react-dom';
import { useState, useEffect, useLayoutEffect, useEffectEvent, useRef, type ReactNode, type SyntheticEvent } from 'react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore, useCharacterHp, useOnlineUserIds } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { characterTokenDrag, characterTokenRequest } from '@/utils/characterTokenDrag';
import { useAuth } from '@/contexts/AuthContext';
import { useTableRoll } from '@/hooks/useTableRoll';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import { useLongPress, type LongPressPoint } from '@/hooks/useLongPress';
import { showRowWhileDraggedByGrip } from '@/utils/rowDrag';
import { api } from '@/services/api';
import { GAME_SYSTEM_SHORT_LABELS, UNSUPPORTED_SYSTEM_LABEL, isGameSystem } from '@/constants/game-systems';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { canRollAsCharacter, canEditCharacter, canRemoveCharacterFromCampaign } from '@/services/permissions';
import { Users, Crown, Gamepad2, Eye, Edit, X, Dices, MapPin, GripVertical, ShieldPlus, LayoutGrid, ChevronDown, ChevronUp } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { hpInPlay, type CharacterHpInfo } from '@/utils/characterHp';
import CharacterSheetViewerModal from '../character/CharacterSheetViewerModal';
import CharacterSheetEditorModal from '../character/CharacterSheetEditorModal';
import GmCharacterOverviewModal from './GmCharacterOverviewModal';
import Button from '@/components/ui/Button';
import StatusPill from '@/components/ui/StatusPill';
import TogglePill from '@/components/ui/TogglePill';
import { clearLastDamageCrit, useLastDamageWasCrit } from '@/utils/critDamage';
import HpStepper, { HpBar, HpFigure } from '@/components/ui/HpField';
import CharacterContextMenu from './CharacterContextMenu';
import CharacterRollPicker from './CharacterRollPicker';
import TemporaryHpDialog from './TemporaryHpDialog';
import { characterTemporaryHp } from '@/utils/temporaryHp';
import Toast, { useToast } from '@/components/Toast';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { Character, RosterMember, User, CampaignMembership } from '@/types';
import type { FlatMenuItem } from '@/components/ui/menu';
import { CampaignRole, TokenLayer } from '@/types';
import { CAMPAIGN_ROLE_LABEL } from '@/utils/campaignRoles';
import { BlockHeader, Hint } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import CombatantPicture from './CombatantPicture';
import { SymbolDisc } from './TokenSymbol';
import { cn } from '@/utils/cn';

/** A character's menu, open at a point. */
interface CharacterMenu { x: number; y: number; characterId: string; characterUserId: string; opening: number }

export default function CampaignRoster() {
  const { campaign, viewedMap, userRole } = useCampaign();
  const characterHpCache = useCharacterHp();
  const { socket } = useWebSocket();
  const tableRoll = useTableRoll(socket);
  const { user } = useAuth();
  const { toast, showToast, hideToast } = useToast();
  const [roster, setRoster] = useState<RosterMember[]>([]);
  // Who is connected right now, shown as a dot beside each member. This is
  // what replaced the "X has joined / has left" chat messages. Kept in the
  // game store by usePresenceSync, which the campaign page mounts.
  const onlineUserIds = useOnlineUserIds();
  const [loading, setLoading] = useState(true);
  // The last load failed, so an empty list is not an empty campaign.
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedCharacter, setSelectedCharacter] = useState<Character | null>(null);
  const [editorCharacter, setEditorCharacter] = useState<Character | null>(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [_viewerLoading, setViewerLoading] = useState(false);
  // `opening` counts the menus opened, so each is a menu of its own, placed
  // at its point: a long-press on another row brings no mousedown to close
  // the one open.
  const [contextMenu, setContextMenu] = useState<CharacterMenu | null>(null);
  const menuOpenings = useRef(0);
  const [rollPicker, setRollPicker] = useState<{ x: number; y: number; characterId: string } | null>(null);
  // The character whose Temporary HP... dialog is open.
  const [temporaryHpFor, setTemporaryHpFor] = useState<string | null>(null);
  // The character Remove from Campaign asks about. Kept apart from the menu,
  // which closes as soon as the item is chosen.
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  // The characters whose hit point stepper is open: a row shows the figure, minus and plus stand in the opened row.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  // The tab closed: its rows close too, and a number typed but never applied goes with them.
  const shown = useTableChrome((s) => s.partyShown);
  if (!shown && opened.size > 0) setOpened(new Set());

  // Each fetch is numbered and only the newest answer is shown: two
  // refetches can answer out of order.
  const rosterSeq = useRef(0);

  // Fetch roster data. "Loading roster..." is for the first load only; a
  // refetch keeps the list on screen, so a drag or hover on it carries on.
  const fetchRoster = async () => {
    if (!campaign?.id) return;
    const seq = ++rosterSeq.current;

    try {
      const response = await api.getCampaignCharacters(campaign.id);
      if (seq !== rosterSeq.current) return;
      setRoster(response.roster);
      setLoadFailed(false);

      // Seed the HP cache so MapCanvas can render HP bars: the sheets listed,
      // and NPC sheets whose hit points a token sent to this member carries.
      const hpEntries = [
        ...response.roster.flatMap((m) => m.characters.map((c) => ({ id: c.id, hp: c.hp }))),
        ...(response.tokenSheets ?? []),
      ];
      useGameStore.getState().seedCharacterHp(hpEntries);
      useGameStore.getState().seedCharacterIcons(response.roster.flatMap((m) => m.characters));
    } catch (error) {
      if (seq !== rosterSeq.current) return;
      setLoadFailed(true);
      showToast(apiErrorMessage(error) || 'Could not load the roster.', 'error');
    } finally {
      if (seq === rosterSeq.current) setLoading(false);
    }
  };

  const refetchRoster = useEffectEvent(() => {
    fetchRoster();
  });

  useEffect(() => {
    refetchRoster();
  }, [campaign?.id]);

  // Listen for roster updates via WebSocket
  useEffect(() => {
    if (!socket || !campaign?.id) return;

    const handleRosterUpdate = () => {
      console.log('Roster updated - refetching...');
      refetchRoster();
    };

    socket.on('roster.updated', handleRosterUpdate);

    return () => {
      socket.off('roster.updated', handleRosterUpdate);
    };
  }, [socket, campaign?.id]);

  // Handle character click - fetch full character and open viewer
  const handleCharacterClick = async (characterId: string) => {
    try {
      setViewerLoading(true);
      const { character } = await api.getCharacter(characterId);
      setSelectedCharacter(character);
    } catch (error) {
      showToast(apiErrorMessage(error) || 'Could not open that character sheet.', 'error');
    } finally {
      setViewerLoading(false);
    }
  };

  // Close character viewer
  const handleCloseViewer = () => {
    setSelectedCharacter(null);
  };

  // Get user's membership in campaign
  const userMembership = campaign?.memberships?.find(m => m.userId === user?.id);

  // A character's menu, opened at a point by a right-click or a long-press
  const handleCharacterMenu = (at: LongPressPoint, characterId: string, characterUserId: string) => {
    menuOpenings.current += 1;
    setContextMenu({
      x: at.clientX,
      y: at.clientY,
      characterId,
      characterUserId,
      opening: menuOpenings.current,
    });
  };
  // A finger's drags start from a grip on a touch screen, so a long-press
  // elsewhere on the row is free to open its menu.
  const coarsePointer = useCoarsePointer();

  // Close context menu
  const handleCloseContextMenu = () => {
    setContextMenu(null);
  };

  // Handle context menu actions
  const handleViewCharacterSheet = async () => {
    if (contextMenu) {
      await handleCharacterClick(contextMenu.characterId);
    }
  };

  const handleEditCharacterSheet = async () => {
    if (contextMenu) {
      try {
        const { character } = await api.getCharacter(contextMenu.characterId);
        setEditorCharacter(character);
      } catch (error) {
        showToast(apiErrorMessage(error) || 'Failed to load character for editing.', 'error');
      }
    }
  };

  // Close editor modal
  const handleCloseEditor = () => {
    setEditorCharacter(null);
  };

  // Handle editor save - refresh roster
  const handleEditorSaved = async () => {
    await fetchRoster();
  };

  // Emit HP delta via WebSocket — optimistic update happens via the broadcast echo
  const handleHpSet = (characterId: string, current: number) => {
    socket?.emitCharacterHpUpdate({ characterId, current });
  };

  const handleHpDelta = (characterId: string, delta: number, critical = false) => {
    socket?.emitCharacterHpUpdate({ characterId, delta, ...(critical && { critical }) });
  };

  /**
   * Put a character on the map from the roster.
   *
   * The drag works too, but only if you can see both the roster and the map at
   * once — and it is the only way there was, so a GM with the roster open over
   * the map had no way to place anyone. Placed at the centre of the map, the
   * same as the creature library, because a menu click has no cursor position.
   */
  const handleAddTokenToMap = async () => {
    if (!contextMenu || !campaign || !viewedMap) return;
    const character = roster
      .flatMap((member) => member.characters)
      .find((c) => c.id === contextMenu.characterId);
    handleCloseContextMenu();
    if (!character) return;

    const position = {
      x: Math.floor(viewedMap.width / 2),
      y: Math.floor(viewedMap.height / 2),
    };

    try {
      const result = await api.addToken(
        campaign.id,
        viewedMap.id,
        characterTokenRequest(
          characterTokenDrag({
            id: character.id,
            name: character.name,
            tokenImageUrl: character.tokenImageUrl,
            userId: character.userId,
          }),
          position,
          TokenLayer.TOKEN,
        ),
      );
      useGameStore.getState().addToken(result.token, viewedMap.id);
      showToast(`${character.name} placed on the map`, 'success');
    } catch (error) {
      showToast(apiErrorMessage(error) || 'Could not place that character on the map.', 'error');
    }
  };

  /**
   * What Temporary HP... would grant this viewer on a roster character, with
   * the hit points the roster shows, or null (utils/temporaryHp).
   */
  const temporaryHpOf = (characterId: string, viewer: User, membership: CampaignMembership) => {
    const character = roster.flatMap((member) => member.characters).find((c) => c.id === characterId);
    if (!character) return null;
    return characterTemporaryHp(character, characterHpCache[character.id] ?? character.hp, { userId: viewer.id, role: membership.role });
  };

  /** What a character's menu offers this viewer, in order. */
  const characterMenuItems = (menu: CharacterMenu, viewer: User, membership: CampaignMembership): FlatMenuItem[] => {
    const owner = { userId: menu.characterUserId };
    const items: FlatMenuItem[] = [{ kind: 'command', id: 'view-sheet', icon: Eye, label: 'View Character Sheet', run: handleViewCharacterSheet }];
    // Rolling uses the sheet's modifiers, so it follows character
    // ownership, like Edit and Remove below — not `true`, which let
    // any member roll anyone's character.
    if (canRollAsCharacter(viewer, owner, membership)) {
      items.push({
        kind: 'command', id: 'roll', icon: Dices, label: 'Roll...',
        run: () => {
          setRollPicker({ x: menu.x, y: menu.y, characterId: menu.characterId });
          handleCloseContextMenu();
        },
      });
    }
    if (temporaryHpOf(menu.characterId, viewer, membership)) {
      items.push({
        kind: 'command', id: 'temporary-hp', icon: ShieldPlus, label: 'Temporary HP...',
        run: () => {
          setTemporaryHpFor(menu.characterId);
          handleCloseContextMenu();
        },
      });
    }
    if (canEditCharacter(viewer, owner, membership)) {
      items.push({ kind: 'command', id: 'edit-sheet', icon: Edit, label: 'Edit Character Sheet', run: handleEditCharacterSheet });
    }
    if (membership.role === 'GM' && viewedMap) {
      items.push({ kind: 'command', id: 'add-to-map', icon: MapPin, label: 'Add to Map', run: handleAddTokenToMap });
    }
    // "Reassign to Player" used to sit here. It never did anything —
    // it popped "not yet available" — and there is no endpoint behind
    // it either: /characters/:id/assign moves a character between
    // *campaigns*, not between owners. Better absent than advertised.
    // It comes back when the endpoint does.
    if (canRemoveCharacterFromCampaign(viewer, owner, membership)) {
      items.push({ kind: 'command', id: 'remove', icon: X, label: 'Remove from Campaign', tone: 'danger', run: handleRemoveFromCampaign });
    }
    return items;
  };

  const handleRemoveFromCampaign = () => {
    if (!contextMenu || !campaign) return;
    setConfirmRemove(contextMenu.characterId);
  };

  const removingName = roster.flatMap((m) => m.characters).find((c) => c.id === confirmRemove)?.name ?? 'this character';

  const handleConfirmRemove = async () => {
    const characterId = confirmRemove;
    setConfirmRemove(null);
    if (!characterId || !campaign) return;
    try {
      await api.assignCharacterToCampaign(characterId, null);
      await fetchRoster();
    } catch (error) {
      console.error('Error removing character from campaign:', errorSummary(error));
      showToast(apiErrorMessage(error) || 'Failed to remove character from campaign.', 'error');
    }
  };

  // Group members by role
  const groupedRoster = {
    GM: roster.filter((m) => m.role === 'GM'),
    PLAYER: roster.filter((m) => m.role === 'PLAYER'),
    SPECTATOR: roster.filter((m) => m.role === 'SPECTATOR'),
  };
  const groups = [
    { key: 'GM', label: CAMPAIGN_ROLE_LABEL[CampaignRole.GM], members: groupedRoster.GM },
    { key: 'PLAYER', label: 'Players', members: groupedRoster.PLAYER },
    { key: 'SPECTATOR', label: 'Spectators', members: groupedRoster.SPECTATOR },
  ].filter((group) => group.members.length > 0);

  const toggleOpened = (characterId: string) => setOpened((set) => {
    const next = new Set(set);
    if (!next.delete(characterId)) next.add(characterId);
    return next;
  });
  const env: RowsEnv = {
    isGM: userRole === 'GM',
    currentUserId: user?.id ?? '',
    // A player may adjust their own characters' hit points; a spectator may not.
    canAdjustOwn: userMembership?.role === 'PLAYER',
    coarsePointer,
    campaignSystem: campaign?.gameSystem ?? null,
    characterHpCache,
    opened,
    onToggleOpened: toggleOpened,
    onCharacterClick: handleCharacterClick,
    onCharacterMenu: handleCharacterMenu,
    onHpDelta: handleHpDelta,
    onHpSet: handleHpSet,
  };

  return (
    <>
    <div data-tour="roster">
      {/* A flat section, as the other tabs' first section is (no card): the head is the title line, and its ghost button stands 44 px high round it and adds nothing to it (-my-4); its words end on the right line. */}
      <div className="flex items-center justify-between gap-3">
        <BlockHeader as="h3" icon={Users} size={16} bold>Campaign Roster</BlockHeader>
        {userRole === 'GM' && campaign && (
          <Button type="button" variant="soft-ghost" icon={LayoutGrid} className="-my-4 -mr-4" onClick={() => setOverviewOpen(true)}>Overview</Button>
        )}
      </div>

      <div className="card-body">
        {loading ? (
          <Hint>Loading roster.</Hint>
        ) : roster.length === 0 && loadFailed ? (
          <div className="flex flex-col items-start gap-3">
            <Hint>The roster could not be loaded.</Hint>
            <Button type="button" variant="soft" onClick={() => { void fetchRoster(); }}>Try again</Button>
          </div>
        ) : roster.length === 0 ? (
          <Hint>No members yet.</Hint>
        ) : (
          groups.map((group) => (
            <RowGroup
              key={group.key}
              as="div"
              headAs="h4"
              title={group.label}
              // One Dungeon Master needs no count.
              count={group.key === 'GM' ? undefined : group.members.length}
            >
              {group.members.map((member) => (
                <MemberRows key={member.userId} member={member} env={env} isOnline={onlineUserIds.has(member.userId)} />
              ))}
            </RowGroup>
          ))
        )}
      </div>
    </div>

      {/* Character Viewer Modal */}
      {selectedCharacter && userMembership && campaign && (
        <CharacterSheetViewerModal
          character={selectedCharacter}
          campaignId={campaign.id}
          campaign={campaign}
          membership={userMembership}
          onClose={handleCloseViewer}
        />
      )}

      {/* GM Character Overview Modal */}
      {userRole === 'GM' && campaign && (
        <GmCharacterOverviewModal
          open={overviewOpen}
          campaignId={campaign.id}
          requireLevelUpApproval={campaign.requireLevelUpApproval}
          inspirationAsPoints={campaign.inspirationAsPoints}
          automation={campaign.automation}
          rules={campaign.rules}
          onClose={() => setOverviewOpen(false)}
          onOpenCharacter={(characterId) => {
            setOverviewOpen(false);
            void handleCharacterClick(characterId);
          }}
        />
      )}

      {/* Character Context Menu */}
      {contextMenu && user && userMembership && (
        <CharacterContextMenu
          key={contextMenu.opening}
          x={contextMenu.x}
          y={contextMenu.y}
          items={characterMenuItems(contextMenu, user, userMembership)}
          onClose={handleCloseContextMenu}
          title={roster.flatMap((member) => member.characters).find((c) => c.id === contextMenu.characterId)?.name}
        />
      )}

      {/* Roll Picker */}
      {rollPicker && (
        <CharacterRollPicker
          characterId={rollPicker.characterId}
          onSpendHitDie={(index, roll) =>
            socket?.emitHitDiceSpend(hitDieSpendAtTable(rollPicker.characterId, index, { characterName: roll.characterName }))
          }
          anchorX={rollPicker.x}
          anchorY={rollPicker.y}
          onRoll={(expression, purpose, characterName, damageParts) => tableRoll({ expression, purpose, sheetId: rollPicker.characterId, characterName, damageParts })}
          onClose={() => setRollPicker(null)}
        />
      )}

      {/* Temporary HP..., from a character's menu */}
      {temporaryHpFor && user && userMembership && (() => {
        const target = temporaryHpOf(temporaryHpFor, user, userMembership);
        const name = roster.flatMap((member) => member.characters).find((c) => c.id === temporaryHpFor)?.name;
        if (!target || target.kind !== 'character' || name === undefined) return null;
        return (
          <TemporaryHpDialog
            name={name}
            current={target.current}
            system={target.system}
            onTake={(temporary) => socket?.emitCharacterTemporaryHp({ characterId: target.characterId, temporary })}
            onClose={() => setTemporaryHpFor(null)}
          />
        );
      })()}

      {/* Character Editor Modal */}
      {editorCharacter && (
        <CharacterSheetEditorModal
          character={editorCharacter}
          onClose={handleCloseEditor}
          onSaved={handleEditorSaved}
        />
      )}

      <Toast message={toast.message} type={toast.type} show={toast.show} onClose={hideToast} />

      {/* Named, so a menu opened on the wrong row cannot remove someone unseen. */}
      <ConfirmDialog
        isOpen={confirmRemove !== null}
        title="Remove from Campaign"
        message={`Remove ${removingName} from the campaign? They go back to their player's own list.`}
        confirmLabel="Remove"
        variant="danger"
        onConfirm={handleConfirmRemove}
        onCancel={() => setConfirmRemove(null)}
      />
    </>
  );
}

/** What every row of the roster reads from the card: who looks, how hit points change, and what a row does. */
interface RowsEnv {
  isGM: boolean;
  currentUserId: string;
  /** The viewer is a player, so may adjust their own characters' hit points; a spectator may not. */
  canAdjustOwn: boolean;
  /** The primary pointer is a finger: a character drags by its grip only. */
  coarsePointer: boolean;
  /** The campaign's system: a character's pill shows only where its own differs. */
  campaignSystem: string | null;
  characterHpCache: Record<string, CharacterHpInfo>;
  /** The characters whose stepper is open. */
  opened: ReadonlySet<string>;
  onToggleOpened: (characterId: string) => void;
  onCharacterClick: (characterId: string) => void;
  /** Open a character's menu at a point: a right-click, or a finger's long-press. */
  onCharacterMenu: (at: LongPressPoint, characterId: string, characterUserId: string) => void;
  /** `critical`: a critical hit, two death save failures at 0 hit points (5E). */
  onHpDelta: (characterId: string, delta: number, critical?: boolean) => void;
  onHpSet: (characterId: string, current: number) => void;
}

/**
 * The in-session dot and its words, the first part of a row's second line. The dot is the ONLY thing carrying this meaning here, so colour
 * alone would fail WCAG 1.4.1: it is named for a screen reader and in a tooltip. It is as tall as the digits' capitals (10 px at 14 px text),
 * so it does not pull the text block down. No pulse: a roster can show many at once. This replaced the "X has joined / has left" chat messages.
 */
function PresenceLine({ userName, online, children }: { userName: string; online: boolean; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <span
        role="img"
        aria-label={`${userName} is ${online ? 'in session' : 'not in session'}`}
        title={online ? 'In session' : 'Not in session'}
        className={cn('size-2.5 shrink-0 rounded-full', online ? 'bg-success' : 'bg-ink/55')}
      />
      <span data-presence-text="" className="[text-box:trim-both_cap_alphabetic]">{children}</span>
    </span>
  );
}

/** A member's ring when there is no character picture: the symbol of their seat, as a creature without a picture has its own. */
const SEAT: Record<CampaignRole, { icon: LucideIcon; ring: string }> = {
  [CampaignRole.GM]: { icon: Crown, ring: 'var(--color-brand)' },
  [CampaignRole.PLAYER]: { icon: Gamepad2, ring: hueColour(TOKEN_RING_HUES.player) },
  [CampaignRole.SPECTATOR]: { icon: Eye, ring: 'rgb(var(--rgb-ink) / 0.4)' },
};

/** What a click, a press or a right-click on a control inside a row does to the row: nothing. */
const OWN_EVENTS = {
  onClick: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerDown: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerMove: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerUp: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerCancel: (e: SyntheticEvent) => e.stopPropagation(),
  onContextMenu: (e: SyntheticEvent) => e.stopPropagation(),
};

/** The column of figures: one width for the longest figure ("138 +12 / 144"), so every figure of the card stands on one centre line. */
const FIGURE_COLUMN = 'flex w-[6.75rem] shrink-0 items-center justify-center';

const FOCUS_RING = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

/**
 * The chevron's slot is 30 px: the 16 px icon with 14 px to the figure's column. Its target is 44 px wide and high, the last 14 px of it hang
 * past the row's right line (-mr-3.5), so it touches neither the figure's target nor changes the row's width or height.
 */
const CHEVRON_SLOT = 'w-[1.875rem] shrink-0';
const CHEVRON_BUTTON = cn('flex h-11 w-11 -my-2 -mr-3.5 shrink-0 items-center justify-center rounded-sm', FOCUS_RING);

/** A member's rows: one per character, and for a member with no character one row of their own (the DM's always, with the crown). */
function MemberRows({ member, env, isOnline }: { member: RosterMember; env: RowsEnv; isOnline: boolean }) {
  const seat = SEAT[member.role];
  const inSession = isOnline ? 'In session' : 'Not in session';
  const own = member.role === 'GM' || member.characters.length === 0;
  return (
    <>
      {own && (
        <div data-row-item="">
          <Row
            lead={<SymbolDisc ring={seat.ring} {...CREATURE_DISC} icon={seat.icon} className="size-10" />}
            title={member.userName}
            // A player with no character says so, muted; the DM and a spectator say whether they are here.
            line={(
              <span className="library-row-parts">
                <span><PresenceLine userName={member.userName} online={isOnline}>{member.role === 'PLAYER' ? 'No character yet' : inSession}</PresenceLine></span>
              </span>
            )}
          />
        </div>
      )}
      {member.characters.map((character) => (
        <CharacterLine key={character.id} character={character} userName={member.userName} isOnline={isOnline} env={env} />
      ))}
    </>
  );
}

/**
 * A character's row: a click or a tap opens the sheet, and a right-click or a finger's long-press the character's menu. The GM drags it
 * onto the map, with a mouse from anywhere on the row and on a touch screen from the grip at its start only, which never long-presses:
 * an iPad's own drag would otherwise lift the row at about the time the menu opens. The hit points are at the row's end, the bar under the
 * row's text; the stepper stands in the opened row.
 */
function CharacterLine({ character, userName, isOnline, env }: { character: RosterMember['characters'][number]; userName: string; isOnline: boolean; env: RowsEnv }) {
  const longPress = useLongPress((at) => env.onCharacterMenu(at, character.id, character.userId));
  const dragTitle = `Drag ${character.name} onto the map`;
  // A code this build does not know is shown as Unsupported system.
  const system = isGameSystem(character.gameSystem) ? character.gameSystem : null;
  const systemLabel = system ? GAME_SYSTEM_SHORT_LABELS[system] : UNSUPPORTED_SYSTEM_LABEL;
  // A campaign has one system: a pill only where a character's own differs.
  const differs = Boolean(character.gameSystem) && character.gameSystem !== env.campaignSystem;
  // The GM may place any character. The canvas draws an imageless token as a lettered circle, so there is nothing else to gate on.
  const canDrag = env.isGM;
  const rowDrags = canDrag && !env.coarsePointer;

  // In a form (Wild Shape, Polymorph) the form's hit points are the ones in play, and the ones the buttons change.
  const held = env.characterHpCache[character.id] ?? character.hp;
  const hp = held ? hpInPlay(held) : null;
  const shownHp = hp && hp.max > 0 ? hp : null;
  const canAdjust = env.isGM || (env.canAdjustOwn && character.userId === env.currentUserId);
  // A 5E character at 0: a hit can be a critical one (two death save failures), pre-set when the newest damage roll followed a natural 20.
  const downed = hp !== null && hp.current === 0 && character.gameSystem === 'FIFTH_EDITION';
  const lastCrit = useLastDamageWasCrit();
  const [crit, setCrit] = useState(lastCrit);
  useEffect(() => setCrit(lastCrit), [lastCrit]);
  // One step (−1, +1) or a typed amount (−8, +5): the server takes the temporary points first and stops healing at the maximum.
  const step = (delta: number) => {
    env.onHpDelta(character.id, delta, downed && delta < 0 && crit);
    // Any hit point change ends the crit's pre-set: the next hit is another one.
    clearLastDamageCrit();
  };

  const open = canAdjust && env.opened.has(character.id);
  const panelId = `roster-hp-${character.id}`;
  // The stepper stands under the bar in an opened row, where the viewer may change the points.
  const stepper = shownHp && open && (
    <HpStepper
      current={shownHp.current}
      max={shownHp.max}
      temp={shownHp.temp}
      label={character.name}
      onSet={(value) => env.onHpSet(character.id, value)}
      onStep={step}
      onAmount={step}
      className="h-11"
    />
  );
  const critPill = downed && open && (
    <TogglePill hit on={crit} onToggle={() => setCrit((on) => !on)} title="−1 as a critical hit: two death save failures" data-crit-pill>Crit</TogglePill>
  );

  // The figure's column: one x and one width in every row of the card, for all figures and the crit pill alike (a row's bar and stepper never give way to it).
  const toggle = {
    ...OWN_EVENTS,
    onClick: (e: SyntheticEvent) => { e.stopPropagation(); env.onToggleOpened(character.id); },
    'aria-expanded': open,
    'aria-controls': panelId,
  };
  // A tap on the figure opens the row and puts the caret in the field in the same tap: iOS raises the keyboard only for a focus inside the tap itself,
  // so the row is drawn at once (flushSync) and the field focused before the handler returns.
  const typeHitPoints = (e: SyntheticEvent) => {
    e.stopPropagation();
    flushSync(() => env.onToggleOpened(character.id));
    document.getElementById(panelId)?.querySelector('input')?.focus();
  };
  const chevronButton = (
    <button type="button" {...toggle} title="Change hit points" aria-label={`${open ? 'Close' : 'Change'} hit points of ${character.name}`} className={CHEVRON_BUTTON}>
      {open ? <ChevronUp className="size-4 shrink-0 text-ink-muted" aria-hidden="true" /> : <ChevronDown className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />}
    </button>
  );
  const trailing = !shownHp ? undefined
    : !canAdjust ? (
      // A row nobody here may change: the figure in the column, the chevron's slot empty.
      <div className="flex items-center"><div className={FIGURE_COLUMN}><HpFigure hp={shownHp} className="text-base" /></div><span className={CHEVRON_SLOT} aria-hidden="true" /></div>
    ) : open ? (
      // Opened: the figure has moved into the stepper; the column holds the crit pill, if one is due.
      <div className="flex items-center">
        <div {...OWN_EVENTS} className={cn(FIGURE_COLUMN, '-my-2')}>{critPill}</div>
        {chevronButton}
      </div>
    ) : (
      // Closed: two targets of 44 px that do not touch, the figure (opens the row and the keyboard) and the chevron (opens the row alone); -my-2 keeps them from growing the 40 px ring's row.
      <div className="flex items-center">
        <button type="button" {...toggle} onClick={typeHitPoints} title="Type hit points" className={cn(FIGURE_COLUMN, '-my-2 h-11 rounded-sm text-base', FOCUS_RING)}>
          <HpFigure hp={shownHp} />
          <span className="sr-only">, type hit points of {character.name}</span>
        </button>
        {chevronButton}
      </div>
    );

  // The bar stands 12 px of ink under the player's name and 12 px over the hairline: the row's 12 px air counts from the ring, whose bottom hangs
  // a few px under the name's baseline (40 px ring, two centred lines), so the gap is measured and the bar's margin takes up the difference.
  const item = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = item.current;
    if (!el) return undefined;
    const fit = () => {
      const name = el.querySelector<HTMLElement>('[data-presence-text]');
      const bar = el.querySelector<HTMLElement>('.row-details > :first-child');
      if (!name || !bar) return;
      bar.style.marginTop = '0px';
      bar.style.marginTop = `${12 - (bar.getBoundingClientRect().top - name.getBoundingClientRect().bottom)}px`;
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const picture = (
    <CombatantPicture
      entry={{ name: character.name, imageUrl: character.tokenImageUrl ?? '', type: 'player', disposition: null, characterId: character.id }}
      down={downed}
      coarsePointer={env.coarsePointer}
      slot
    />
  );
  // On a touch screen the grip stands in the padding left of the ring and costs the row no width: the rings and texts of every row keep their two lines.
  // Its target is 44 high and 30 wide: it ends where the ring begins, so a tap on the ring opens the sheet.
  const showGrip = canDrag && env.coarsePointer;
  const grip = showGrip && (
    <span
      data-drag-grip
      draggable
      title={dragTitle}
      aria-hidden="true"
      className="absolute inset-y-0 -left-[1.875rem] z-10 my-auto inline-flex h-11 w-[1.875rem] cursor-grab items-center justify-end rounded-sm text-ink-secondary active:cursor-grabbing"
    >
      <GripVertical className="size-4" />
    </span>
  );

  return (
    <div data-row-item="" ref={item}>
      <Row
        onClick={() => env.onCharacterClick(character.id)}
        onPointerDown={longPress.onPointerDown}
        onPointerMove={longPress.onPointerMove}
        onPointerUp={longPress.onPointerUp}
        onPointerCancel={longPress.onPointerCancel}
        onContextMenu={(e) => {
          if (longPress.takeContextMenu(e)) return;
          e.preventDefault();
          env.onCharacterMenu({ clientX: e.clientX, clientY: e.clientY }, character.id, character.userId);
        }}
        draggable={rowDrags}
        onDragStart={canDrag ? (e) => {
          showRowWhileDraggedByGrip(e);
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData('text/plain', JSON.stringify(characterTokenDrag({
            id: character.id,
            name: character.name,
            tokenImageUrl: character.tokenImageUrl,
            userId: character.userId,
          })));
        } : undefined}
        className={cn(
          'cursor-pointer select-none [-webkit-touch-callout:none] [&_input]:select-text',
          rowDrags && 'active:cursor-grabbing',
        )}
        fill="hover:before:bg-moss-green/5"
        lead={showGrip ? <span className="relative">{grip}{picture}</span> : rowDrags ? <span title={dragTitle}>{picture}</span> : picture}
        title={character.name}
        pill={differs && <StatusPill size="md" tone="muted">{systemLabel}</StatusPill>}
        line={<span className="library-row-parts"><span><PresenceLine userName={userName} online={isOnline}>{userName}</PresenceLine></span></span>}
        trailing={trailing}
      />
      {shownHp && (
        // Under the row's text on its full width, as the opened details of a row stand (the text column's left line): the bar 12 px of ink under the
        // player's name (the row's air), in the colours and tiers of the map's bars, and 12 px over the stepper, 44 high, one width in every row.
        <div className="row-details gap-y-3">
          <HpBar hp={shownHp} fill={hueColour(HP_HUES[hpTier(Math.max(0, Math.min(1, shownHp.current / shownHp.max)))])} className="h-1.5" />
          {stepper && <div id={panelId} {...OWN_EVENTS}>{stepper}</div>}
        </div>
      )}
    </div>
  );
}
