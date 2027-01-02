/**
 * Campaign Roster Component
 * Displays campaign members and their assigned characters with click handlers
 * Supports real-time updates via WebSocket
 *
 * The Party tab (sketch tisch-panels/1-party): the one row (ui/Row) per character, in groups under a lined group head; a member with no
 * character is one row of their own. The DM's Overview stands in the panel's head.
 */

import Unfold, { UNFOLD_SURFACE } from '@/components/ui/Unfold';
import { hitDieSpendAtTable } from '@/utils/hitDice';
import { spotOnScreen } from './map/placeSpot';
import { CREATURE_DISC, HP_HUES, hpTier, hueColour, tokenRing } from '@/utils/tokenColours';
import { createPortal, flushSync } from 'react-dom';
import { useState, useEffect, useEffectEvent, useMemo, useRef, type HTMLAttributes, type ReactNode, type SyntheticEvent } from 'react';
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
import { Crown, Gamepad2, Eye, Edit, X, Dices, MapPin, GripVertical, ShieldPlus, LayoutGrid, Trash2, Undo2, UserMinus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { hpInPlay, type CharacterHpInfo } from '@/utils/characterHp';
import { openSheet } from '@/stores/openSheetStore';
import CharacterSheetEditorModal from '../character/CharacterSheetEditorModal';
import GmCharacterOverviewModal from './GmCharacterOverviewModal';
import Button from '@/components/ui/Button';
import StatusPill from '@/components/ui/StatusPill';
import { clearLastDamageCrit, useLastDamageWasCrit } from '@/utils/critDamage';
import { HpBar, HpFigure } from '@/components/ui/HpField';
import { CAP, OnOff } from '@/components/ui/SettingsBlocks';
import HitPointRow, { OPEN_ROW } from './HitPointRow';
import { InvitePlayerButton } from './CampaignInfo';
import HandOverDialog from './HandOverDialog';
import RemoveMemberDialog, { removedWords } from './RemoveMemberDialog';
import { NONE, RowMore } from './panelList';
import CharacterContextMenu from './CharacterContextMenu';
import CharacterRollPicker from './CharacterRollPicker';
import CampaignScores from './CampaignScores';
import TemporaryHpDialog from './TemporaryHpDialog';
import { characterTemporaryHp } from '@/utils/temporaryHp';
import Toast, { useToast } from '@/components/Toast';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { Character, RosterMember, User, CampaignMembership } from '@/types';
import type { FlatMenuItem } from '@/components/ui/menu';
import { CampaignRole, TokenLayer } from '@/types';
import { CAMPAIGN_ROLE_LABEL, CAMPAIGN_ROLE_SHORT, isCampaignOwner } from '@/utils/campaignRoles';
import { Hint } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { classFacts } from '@/components/character/characterFacts';
import { facts } from '@/components/common/rowParts';
import CombatantPicture from './CombatantPicture';
import { SymbolDisc } from './TokenSymbol';
import { sheetClassLevels } from '@/utils/rules/fifthEdition';
import { cn } from '@/utils/cn';
import { useStandIns } from '@/utils/standIns';

/** Where a menu opens: a press's point, or under a row's "..." with that button's top. */
type MenuPoint = LongPressPoint & { above?: number };
/** The menu of a member with no character, open at a point. */
interface MemberMenu { x: number; y: number; above?: number; userId: string; byKeyboard: boolean; opening: number }

/** A character's menu, open at a point. */
interface CharacterMenu { x: number; y: number; above?: number; characterId: string; characterUserId: string; byKeyboard: boolean; opening: number }

export default function CampaignRoster({ standIn }: {
  /** The DM's stand-in actions on a player's character (useStandInMenu); without them the menu has none. */
  standIn?: { choose: (characterId: string) => void; takeBack: (characterId: string) => void };
}) {
  const { campaign, viewedMap, userRole, refreshCampaign } = useCampaign();
  const characterHpCache = useCharacterHp();
  const { socket } = useWebSocket();
  const tableRoll = useTableRoll(socket);
  const { user } = useAuth();
  const { toast, showToast, hideToast } = useToast();
  const [listed, setRoster] = useState<RosterMember[]>([]);
  // Who is connected right now, shown as a dot beside each member. This is
  // what replaced the "X has joined / has left" chat messages. Kept in the
  // game store by usePresenceSync, which the campaign page mounts.
  const onlineUserIds = useOnlineUserIds();
  // With who stands in now, by name.
  const standIns = useStandIns((s) => s.held);
  const members = campaign?.memberships;
  const roster = useMemo(() => listed.map((member) => ({
    ...member,
    characters: member.characters.map((c) => {
      const userId = standIns[c.id]?.userId;
      return userId ? { ...c, standIn: { name: members?.find((m) => m.userId === userId)?.user?.displayName ?? 'Unknown', online: onlineUserIds.has(userId) } } : c;
    }),
  })), [listed, standIns, members, onlineUserIds]);
  const [loading, setLoading] = useState(true);
  // The last load failed, so an empty list is not an empty campaign.
  const [loadFailed, setLoadFailed] = useState(false);
  const [editorCharacter, setEditorCharacter] = useState<Character | null>(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  // `opening` counts the menus opened, so each is a menu of its own, placed
  // at its point: a long-press on another row brings no mousedown to close
  // the one open.
  const [contextMenu, setContextMenu] = useState<CharacterMenu | null>(null);
  const menuOpenings = useRef(0);
  const [rollPicker, setRollPicker] = useState<{ x: number; y: number; characterId: string } | null>(null);
  // The character whose temporary hit points dialog is open.
  const [temporaryHpFor, setTemporaryHpFor] = useState<string | null>(null);
  const [temporaryHpStart, setTemporaryHpStart] = useState<number>();
  // The character Remove from Campaign asks about. Kept apart from the menu,
  // which closes as soon as the item is chosen.
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [memberMenu, setMemberMenu] = useState<MemberMenu | null>(null);
  // The member the DM's seat would go to, while it is asked.
  const [seatFor, setSeatFor] = useState<string | null>(null);
  const [memberOut, setMemberOut] = useState<CampaignMembership | null>(null);
  // The characters whose hit point stepper is open: a row shows the figure, minus and plus stand in the opened row.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  // The tab closed: its rows close too, and a number typed but never applied goes with them.
  const shown = useTableChrome((s) => s.partyShown);
  const head = useTableChrome((s) => (s.panelHeader?.tab === 'party' ? s.panelHeader.el : null));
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

  /** Whether a listed character's row has another name, class or level than its sheet now. */
  const rowIsOld = useEffectEvent((sheet: Character) => {
    const row = listed.flatMap((member) => member.characters).find((c) => c.id === sheet.id);
    if (!row) return false;
    const said = (of: readonly { name: string; level: number }[] = []) => of.map((c) => `${c.name} ${c.level}`).join();
    return row.name !== sheet.name || (sheet.gameSystem === 'FIFTH_EDITION' && said(row.classes) !== said(sheetClassLevels(sheet.data)));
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
    // A sheet saved elsewhere: only what its row says counts, or every hit would read the whole list.
    const handleCharacterUpdate = (change: { character?: Character }) => {
      if (change?.character && rowIsOld(change.character)) refetchRoster();
    };
    socket.on('character.updated', handleCharacterUpdate);

    return () => {
      socket.off('roster.updated', handleRosterUpdate);
      socket.off('character.updated', handleCharacterUpdate);
    };
  }, [socket, campaign?.id]);

  const handleCharacterClick = (characterId: string) => openSheet({ characterId });

  // Get user's membership in campaign
  const userMembership = campaign?.memberships?.find(m => m.userId === user?.id);

  // A character's menu, opened at a point by its row's "...", a right-click or a long-press
  const handleCharacterMenu = (at: MenuPoint, characterId: string, characterUserId: string, byKeyboard = false) => {
    menuOpenings.current += 1;
    setContextMenu({
      x: at.clientX,
      y: at.clientY,
      above: at.above,
      characterId,
      characterUserId,
      byKeyboard,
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
  const handleViewCharacterSheet = () => {
    if (contextMenu) {
      handleCharacterClick(contextMenu.characterId);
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
   * the map had no way to place anyone. Placed in the middle of what the screen
   * shows, as from the creature library, because a menu click has no cursor position.
   */
  const handleAddTokenToMap = async () => {
    if (!contextMenu || !campaign || !viewedMap) return;
    const character = roster
      .flatMap((member) => member.characters)
      .find((c) => c.id === contextMenu.characterId);
    handleCloseContextMenu();
    if (!character) return;

    const position = spotOnScreen(viewedMap, { width: 1, height: 1 });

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
   * What Temporary hit points would grant this viewer on a roster character, with
   * the hit points the roster shows, or null (utils/temporaryHp).
   */
  const temporaryHpOf = (characterId: string, viewer: User, membership: CampaignMembership) => {
    const character = roster.flatMap((member) => member.characters).find((c) => c.id === characterId);
    if (!character) return null;
    return characterTemporaryHp(character, characterHpCache[character.id] ?? character.hp, { userId: viewer.id, role: membership.role });
  };

  /** "Make DM", last in a member's menu, for the DM and the campaign's owner (the server's rule, canTransferGM): anyone but the DM, a spectator too. */
  const seatItems = (userId: string): FlatMenuItem[] => {
    const member = campaign?.memberships?.find((m) => m.userId === userId);
    if (!member || member.role === CampaignRole.GM || !(userRole === 'GM' || isCampaignOwner(campaign, user?.id))) return [];
    return [{ kind: 'command', id: 'make-dm', icon: Crown, label: `Make ${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}`, run: () => setSeatFor(userId) }];
  };

  /** The menu of a member without a character: the seat, and last the way out, for the DM (the server's rule: not the DM, not the owner). */
  const memberItems = (userId: string): FlatMenuItem[] => {
    const seat = seatItems(userId);
    const member = campaign?.memberships?.find((m) => m.userId === userId);
    if (userRole !== 'GM' || !member || member.role === CampaignRole.GM || userId === campaign?.ownerId) return seat;
    return [...seat, ...(seat.length > 0 ? [{ kind: 'separator' as const, id: 'remove-sep' }] : []), { kind: 'command', id: 'remove-member', icon: UserMinus, label: 'Remove from campaign', tone: 'danger', run: () => setMemberOut(member) }];
  };

  const handleRemoveMember = async () => {
    const member = memberOut;
    setMemberOut(null);
    if (!member || !campaign) return;
    try {
      const { inviteLinkEnded } = await api.removeCampaignMember(campaign.id, member.userId);
      await refreshCampaign();
      showToast(removedWords(member, inviteLinkEnded), 'success');
      await fetchRoster();
    } catch (error) {
      showToast(apiErrorMessage(error) || 'Failed to remove member.', 'error');
    }
  };

  const handleHandOver = async () => {
    const userId = seatFor;
    // Closed before the seat moves: the question lists who holds it now.
    setSeatFor(null);
    if (!userId || !campaign) return;
    const name = campaign.memberships?.find((m) => m.userId === userId)?.user?.displayName ?? 'The member';
    try {
      await api.transferGM(campaign.id, userId);
      await refreshCampaign();
      showToast(`${name} is now the ${CAMPAIGN_ROLE_LABEL[CampaignRole.GM]}.`, 'success');
      await fetchRoster();
    } catch (error) {
      showToast(apiErrorMessage(error) || `The ${CAMPAIGN_ROLE_LABEL[CampaignRole.GM]} role could not be handed over.`, 'error');
    }
  };

  /** What a character's menu offers this viewer, in order. */
  const characterMenuItems = (menu: CharacterMenu, viewer: User, membership: CampaignMembership): FlatMenuItem[] => {
    const owner = { id: menu.characterId, userId: menu.characterUserId };
    const items: FlatMenuItem[] = [{ kind: 'command', id: 'view-sheet', icon: Eye, label: 'View character sheet', run: handleViewCharacterSheet }];
    // Rolling uses the sheet's modifiers, so it follows character
    // ownership, like Edit and Remove below — not `true`, which let
    // any member roll anyone's character.
    if (canRollAsCharacter(viewer, owner, membership)) {
      items.push({
        kind: 'command', id: 'roll', icon: Dices, label: 'Roll',
        run: () => {
          setRollPicker({ x: menu.x, y: menu.y, characterId: menu.characterId });
          handleCloseContextMenu();
        },
      });
    }
    if (temporaryHpOf(menu.characterId, viewer, membership)) {
      items.push({
        kind: 'command', id: 'temporary-hp', icon: ShieldPlus, label: 'Temporary hit points',
        run: () => {
          setTemporaryHpFor(menu.characterId);
          handleCloseContextMenu();
        },
      });
    }
    if (canEditCharacter(viewer, owner, membership)) {
      items.push({ kind: 'command', id: 'edit-sheet', icon: Edit, label: 'Edit character sheet', run: handleEditCharacterSheet });
    }
    if (membership.role === 'GM' && viewedMap) {
      items.push({ kind: 'command', id: 'add-to-map', icon: MapPin, label: 'Add to map', run: handleAddTokenToMap });
    }
    const played = roster.flatMap((member) => member.characters).find((c) => c.id === menu.characterId)?.standIn;
    if (standIn && membership.role === 'GM') {
      // Only a player's character gets one; one it has stays when its owner becomes a spectator.
      if (campaign?.memberships?.find((m) => m.userId === menu.characterUserId)?.role === CampaignRole.PLAYER) items.push({ kind: 'command', id: 'stand-in', icon: Gamepad2, label: played ? 'Change stand-in' : 'Stand-in', note: 'Someone else plays this character.', run: () => { standIn.choose(menu.characterId); handleCloseContextMenu(); } });
      if (played) items.push({ kind: 'command', id: 'take-back', icon: Undo2, label: 'End stand-in', run: () => { standIn.takeBack(menu.characterId); handleCloseContextMenu(); } });
    }
    const npc = membership.role === 'GM' ? campaign?.characters?.find((c) => c.id === menu.characterId)?.npc : undefined;
    if (npc !== undefined) {
      items.push({ kind: 'separator', id: 'npc-sep' }, { kind: 'choice', id: 'npc', label: 'Kind of character', value: npc ? 'npc' : 'pc', options: [['pc', 'Player character'], ['npc', 'NPC']], choose: (value) => void markNpc(menu.characterId, value === 'npc') });
    }
    // "Reassign to Player" used to sit here. It never did anything —
    // it popped "not yet available" — and there is no endpoint behind
    // it either: /characters/:id/assign moves a character between
    // *campaigns*, not between owners. Better absent than advertised.
    // It comes back when the endpoint does.
    const seat = seatItems(menu.characterUserId);
    if (seat.length > 0) items.push({ kind: 'separator', id: 'seat-sep' }, ...seat);
    // Last, as every entry that removes something.
    if (canRemoveCharacterFromCampaign(viewer, owner, membership)) {
      items.push({ kind: 'separator', id: 'sep' }, { kind: 'command', id: 'remove', icon: X, label: 'Remove character from campaign', tone: 'danger', run: handleRemoveFromCampaign });
    }
    return items;
  };

  const markNpc = async (characterId: string, npc: boolean) => {
    try {
      await api.setCharacterNpc(characterId, npc);
      await Promise.all([refreshCampaign(), fetchRoster()]);
    } catch (error) {
      showToast(apiErrorMessage(error) || 'Failed to change the character.', 'error');
    }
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
  const isGM = userRole === 'GM';
  const groups = [
    { key: 'GM', label: CAMPAIGN_ROLE_LABEL[CampaignRole.GM], members: groupedRoster.GM },
    { key: 'PLAYER', label: 'Players', members: groupedRoster.PLAYER },
    { key: 'SPECTATOR', label: 'Spectators', members: groupedRoster.SPECTATOR },
  // The DM's Invite player is the last row of Players, so that group stands even with nobody in it.
  ].filter((group) => group.members.length > 0 || (isGM && group.key === 'PLAYER'));

  const toggleOpened = (characterId: string) => setOpened((set) => {
    const next = new Set(set);
    if (!next.delete(characterId)) next.add(characterId);
    return next;
  });
  const env: RowsEnv = {
    isGM,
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
    characterMenuOf: contextMenu?.characterId ?? null,
    hasMemberMenu: (userId) => memberItems(userId).length > 0,
    memberMenuOf: memberMenu?.userId ?? null,
    onMemberMenu: (at, userId, byKeyboard) => {
      menuOpenings.current += 1;
      setMemberMenu({ x: at.clientX, y: at.clientY, above: at.above, userId, byKeyboard, opening: menuOpenings.current });
    },
    onHpDelta: handleHpDelta,
    onHpSet: handleHpSet,
    mayTemporary: (characterId) => Boolean(user && userMembership && temporaryHpOf(characterId, user, userMembership)),
    // The dialog asks for a missing number, and whether to keep the ones already there.
    onTemporary: (characterId, temporary) => {
      const target = user && userMembership ? temporaryHpOf(characterId, user, userMembership) : null;
      if (temporary && !(target?.kind === 'character' && target.current > 0)) socket?.emitCharacterTemporaryHp({ characterId, temporary });
      else {
        setTemporaryHpStart(temporary || undefined);
        setTemporaryHpFor(characterId);
      }
    },
  };

  const overview = isGM && campaign && (
    <button
      type="button"
      aria-label="Party overview"
      title="Party overview."
      onClick={() => setOverviewOpen(true)}
      className={cn('inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-2 text-sm font-semibold text-ink-secondary hover:bg-fill hover:text-ink', FOCUS_RING)}
    >
      <LayoutGrid className="size-4 shrink-0" aria-hidden="true" />
      <span className="[text-box:trim-both_cap_alphabetic]">Overview</span>
    </button>
  );

  return (
    <>
    <div data-tour="roster" className="[&>.row-group:first-child>.group-head]:[--sub-above:1.5rem]">
      {/* In the panel's head; a view without one (a sheet of its own) keeps it over the list. */}
      {overview && (head ? createPortal(overview, head) : <div className="flex justify-end">{overview}</div>)}

      {loading ? (
        <Hint>Loading roster.</Hint>
      ) : roster.length === 0 && loadFailed ? (
        <div className="flex flex-col items-start gap-3">
          <Hint>The roster could not be loaded.</Hint>
          <Button type="button" variant="soft" onClick={() => { void fetchRoster(); }}>Try again</Button>
        </div>
      ) : roster.length === 0 ? (
        <p className={cn(NONE, CAP)}>No members yet.</p>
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
            {group.key === 'PLAYER' && isGM && <InvitePlayerButton row />}
          </RowGroup>
        ))
      )}

      <CampaignScores />

    </div>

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
            handleCharacterClick(characterId);
          }}
        />
      )}

      {/* Character Context Menu */}
      {contextMenu && user && userMembership && (
        <CharacterContextMenu
          key={contextMenu.opening}
          x={contextMenu.x}
          y={contextMenu.y}
          above={contextMenu.above}
          autoFocus={contextMenu.byKeyboard}
          items={characterMenuItems(contextMenu, user, userMembership)}
          onClose={handleCloseContextMenu}
          title={roster.flatMap((member) => member.characters).find((c) => c.id === contextMenu.characterId)?.name}
        />
      )}

      {/* The menu of a member with no character */}
      {memberMenu && (
        <CharacterContextMenu
          key={memberMenu.opening}
          x={memberMenu.x}
          y={memberMenu.y}
          above={memberMenu.above}
          autoFocus={memberMenu.byKeyboard}
          items={memberItems(memberMenu.userId)}
          onClose={() => setMemberMenu(null)}
          title={roster.find((m) => m.userId === memberMenu.userId)?.userName}
          leading={seatDisc(roster.find((m) => m.userId === memberMenu.userId)?.role)}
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
          onRoll={(expression, purpose, characterName, damageParts, terms) => tableRoll({ expression, purpose, characterId: rollPicker.characterId, sheetId: rollPicker.characterId, characterName, damageParts, terms })}
          onClose={() => setRollPicker(null)}
        />
      )}

      {/* Temporary hit points, from a character's menu */}
      {temporaryHpFor && user && userMembership && (() => {
        const target = temporaryHpOf(temporaryHpFor, user, userMembership);
        const name = roster.flatMap((member) => member.characters).find((c) => c.id === temporaryHpFor)?.name;
        if (!target || target.kind !== 'character' || name === undefined) return null;
        return (
          <TemporaryHpDialog
            name={name}
            current={target.current}
            system={target.system}
            start={temporaryHpStart}
            onTake={(temporary) => socket?.emitCharacterTemporaryHp({ characterId: target.characterId, temporary })}
            onClose={() => { setTemporaryHpFor(null); setTemporaryHpStart(undefined); }}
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
        title="Remove character from campaign"
        icon={Trash2}
        message={`Remove ${removingName} from the campaign? They go back to their player's own list.`}
        confirmLabel="Remove"
        variant="danger"
        onConfirm={handleConfirmRemove}
        onCancel={() => setConfirmRemove(null)}
      />

      {campaign && (
        <>
        <RemoveMemberDialog campaign={campaign} member={memberOut} onConfirm={() => void handleRemoveMember()} onCancel={() => setMemberOut(null)} />
        <HandOverDialog
          campaign={campaign}
          member={campaign.memberships?.find((m) => m.userId === seatFor) ?? null}
          viewerId={user?.id}
          onConfirm={() => void handleHandOver()}
          onCancel={() => setSeatFor(null)}
        />
        </>
      )}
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
  /** Open a character's menu at a point: its row's "...", a right-click, or a finger's long-press; and whose is open. */
  onCharacterMenu: (at: MenuPoint, characterId: string, characterUserId: string, byKeyboard?: boolean) => void;
  characterMenuOf: string | null;
  /** Whether a member with no character has a menu for this viewer, whose is open, and opening it at a point. */
  hasMemberMenu: (userId: string) => boolean;
  memberMenuOf: string | null;
  onMemberMenu: (at: MenuPoint, userId: string, byKeyboard: boolean) => void;
  /** `critical`: a critical hit, two death save failures at 0 hit points (5E). */
  onHpDelta: (characterId: string, delta: number, critical?: boolean) => void;
  onHpSet: (characterId: string, current: number) => void;
  /** Whether this viewer may give the character temporary hit points. */
  mayTemporary: (characterId: string) => boolean;
  /** Take `temporary` hit points, or with null ask for the number. */
  onTemporary: (characterId: string, temporary: number | null) => void;
}

/**
 * The in-session dot and its words, the first part of a row's second line. The dot is the ONLY thing carrying this meaning here, so colour
 * alone would fail WCAG 1.4.1: it is named for a screen reader and in a tooltip. It is as tall as the digits' capitals (10 px at 14 px text),
 * so it does not pull the text block down. No pulse: a roster can show many at once. This replaced the "X has joined / has left" chat messages.
 */
function PresenceLine({ userName, online, children }: { userName: string; online: boolean; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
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
  [CampaignRole.PLAYER]: { icon: Gamepad2, ring: tokenRing('player') },
  [CampaignRole.SPECTATOR]: { icon: Eye, ring: 'rgb(var(--rgb-ink) / 0.4)' },
};
const seatDisc = (role: CampaignRole | undefined) => role && <SymbolDisc ring={SEAT[role].ring} {...CREATURE_DISC} icon={SEAT[role].icon} className="size-10" />;

/** What a click, a press or a right-click on a control inside a row does to the row: nothing. */
const OWN_EVENTS = {
  onClick: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerDown: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerMove: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerUp: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerCancel: (e: SyntheticEvent) => e.stopPropagation(),
  onContextMenu: (e: SyntheticEvent) => e.stopPropagation(),
};

/** The column of figures (72 px, sketch .hpc): one width, so every figure of the card stands on one centre line. */
const FIGURE_COLUMN = '-mx-1 flex min-h-11 w-18 shrink-0 flex-col items-center justify-center';

const FOCUS_RING = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

/** A member row's place in its group: 12 px over the first under its head and under the last, so the next head keeps its 28 px. */
const MEMBER_ROW = '[.group-head+&>.row]:pt-3! [&:last-child>.row]:pb-3!';

/** A member's rows: one per character, and for a member with no character one row of their own (the DM's always, with the crown). */
function MemberRows({ member, env, isOnline }: { member: RosterMember; env: RowsEnv; isOnline: boolean }) {
  const inSession = isOnline ? 'In session' : 'Not in session';
  const own = member.role === 'GM' || member.characters.length === 0;
  const hasMenu = own && env.hasMemberMenu(member.userId);
  const longPress = useLongPress((at) => env.onMemberMenu(at, member.userId, false));
  return (
    <>
      {own && (
        <div data-row-item="" className={MEMBER_ROW}>
          <Row
            {...(hasMenu && {
              onPointerDown: longPress.onPointerDown,
              onPointerMove: longPress.onPointerMove,
              onPointerUp: longPress.onPointerUp,
              onPointerCancel: longPress.onPointerCancel,
              onContextMenu: (e) => {
                if (longPress.takeContextMenu(e)) return;
                e.preventDefault();
                env.onMemberMenu({ clientX: e.clientX, clientY: e.clientY }, member.userId, false);
              },
            } satisfies HTMLAttributes<HTMLElement>)}
            trailing={hasMenu && (
              // Its 44 px take no height: 12 px over and under the ring.
              <span className="-my-2 flex"><RowMore
                name={member.userName}
                menuKey={member.userId}
                open={env.memberMenuOf === member.userId}
                onPress={(from) => {
                  const rect = from.getBoundingClientRect();
                  env.onMemberMenu({ clientX: rect.left, clientY: rect.bottom, above: rect.top }, member.userId, true);
                }}
              /></span>
            )}
            lead={seatDisc(member.role)}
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
 * row's text; a press on the figure opens the one-row hit point panel in the row.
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

  const open = canAdjust && shownHp !== null && env.opened.has(character.id);
  const panelId = `roster-hp-${character.id}`;
  // A tap on the figure opens the row and puts the caret in the field in the same tap: iOS raises the keyboard only for a focus inside the tap itself,
  // so the row is drawn at once (flushSync) and the field focused before the handler returns.
  const toggleHitPoints = (e: SyntheticEvent) => {
    e.stopPropagation();
    flushSync(() => env.onToggleOpened(character.id));
    if (!open) document.getElementById(panelId)?.querySelector('input')?.focus();
  };
  const figure = !shownHp ? undefined
    : !canAdjust ? <div className={FIGURE_COLUMN}><HpFigure hp={shownHp} /></div> : (
      <button type="button" {...OWN_EVENTS} onClick={toggleHitPoints} aria-expanded={open} aria-controls={panelId} title="Change hit points" className={cn(FIGURE_COLUMN, 'rounded-sm', FOCUS_RING)}>
        <HpFigure hp={shownHp} />
        <span className="sr-only">, {open ? 'close' : 'change'} hit points of {character.name}</span>
      </button>
    );

  const trailing = (
    <span className="flex shrink-0 items-center">
      {figure}
      <span {...OWN_EVENTS}>
        <RowMore
          name={character.name}
          menuKey={character.id}
          open={env.characterMenuOf === character.id}
          onPress={(from) => {
            const rect = from.getBoundingClientRect();
            env.onCharacterMenu({ clientX: rect.left, clientY: rect.bottom, above: rect.top }, character.id, character.userId, true);
          }}
        />
      </span>
    </span>
  );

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
  // An opened row has an edge there: the grip stands inside it, under the ring and beside the hit points' boxes.
  const showGrip = canDrag && env.coarsePointer;
  const grip = showGrip && (
    <span
      data-drag-grip
      draggable
      title={dragTitle}
      aria-hidden="true"
      className={cn('absolute z-10 inline-flex h-11 cursor-grab items-center rounded-sm text-ink-secondary active:cursor-grabbing', open ? 'top-full left-0 mt-4 w-10 justify-center' : 'inset-y-0 -left-[1.875rem] my-auto w-[1.875rem] justify-end')}
    >
      <GripVertical className="size-4" />
    </span>
  );

  return (
    <div data-row-item="" className={cn(UNFOLD_SURFACE, open ? cn(OPEN_ROW, '[.group-head+&]:mt-4') : MEMBER_ROW)}>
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
          UNFOLD_SURFACE,
          // An opened row has no hairline: its 1 px joins the 12 over the name.
          open && 'relative pt-[0.8125rem]! pb-0!',
          rowDrags && 'active:cursor-grabbing',
        )}
        fill={open ? undefined : 'hover:before:bg-moss-green/5'}
        lead={showGrip ? <span className={open ? undefined : 'relative'}>{grip}{picture}</span> : rowDrags ? <span title={dragTitle}>{picture}</span> : picture}
        title={held?.dead ? <>{character.name}<span className="ml-2 text-sm font-semibold text-ink-muted">Dead</span></>
          : downed ? <>{character.name}<span className="ml-2 text-sm font-semibold text-danger-ink">Down</span></> : character.name}
        pill={differs && <StatusPill size="md" tone="muted">{systemLabel}</StatusPill>}
        line={(
          <span className="parts-line flex flex-col">
            {facts(<PresenceLine userName={userName} online={isOnline}>{userName}</PresenceLine>, ...classFacts(character.classes))}
            {character.standIn && <span className="mt-3"><PresenceLine userName={character.standIn.name} online={character.standIn.online}>{character.standIn.name} stands in</PresenceLine></span>}
            {/* In the colours and tiers of the map's bars, 12 px under the line's lowest ink: a class symbol hangs 3 px under the words. */}
            {shownHp && <HpBar hp={shownHp} fill={hueColour(HP_HUES[hpTier(Math.max(0, Math.min(1, shownHp.current / shownHp.max)))])} className={cn('h-1.5 bg-fill!', character.classes?.length && !character.standIn ? 'mt-[.9375rem]' : 'mt-3')} />}
          </span>
        )}
        trailing={trailing}
      />
      {shownHp && (
        <Unfold open={open}>
        {/* Under the row's text, 16 px below the bar. */}
        <div id={panelId} {...OWN_EVENTS} className="pt-4 pl-13">
          <HitPointRow
            needsAmount
            label={`Hit points of ${character.name}`}
            onDamage={(amount) => step(-amount)}
            onHeal={step}
            items={(amount, clear) => {
              const half = Math.floor((amount ?? 0) / 2);
              return [
                { kind: 'command', id: 'half', label: half > 0 ? `Half damage ${half}` : 'Half damage', disabled: half < 1, run: () => { step(-half); clear(); } },
                ...(env.mayTemporary(character.id) ? [{ kind: 'command' as const, id: 'temporary', label: 'Temporary hit points', run: () => { env.onTemporary(character.id, amount); clear(); } }] : []),
                { kind: 'command', id: 'set', label: 'Set hit points', disabled: amount === null, run: () => { if (amount !== null) env.onHpSet(character.id, Math.min(amount, shownHp.max)); clear(); } },
              ];
            }}
          >
            {downed && (
              <div data-crit className="mt-3 flex items-center gap-3">
                <span className="flex min-w-0 flex-1 flex-col gap-3">
                  <span className="text-base font-semibold text-ink [text-box:trim-both_cap_alphabetic]">Critical hit</span>
                  <span className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">Two death save failures, not one.</span>
                </span>
                <OnOff label="Critical hit" checked={crit} onChange={setCrit} />
              </div>
            )}
          </HitPointRow>
        </div>
        </Unfold>
      )}
    </div>
  );
}
