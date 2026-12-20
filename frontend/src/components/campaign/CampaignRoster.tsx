/**
 * Campaign Roster Component
 * Displays campaign members and their assigned characters with click handlers
 * Supports real-time updates via WebSocket
 */

import { hitDieSpendAtTable } from '@/utils/hitDice';
import { HP_HUES, hpTier, hueColour } from '@/utils/tokenColours';
import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore, useCharacterHp, useOnlineUserIds } from '@/stores/gameStore';
import { characterTokenDrag, characterTokenRequest } from '@/utils/characterTokenDrag';
import { useAuth } from '@/contexts/AuthContext';
import { useTableRoll } from '@/hooks/useTableRoll';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import { useLongPress, type LongPressPoint } from '@/hooks/useLongPress';
import { showRowWhileDraggedByGrip } from '@/utils/rowDrag';
import { api } from '@/services/api';
import { GAME_SYSTEM_SHORT_LABELS, GAME_SYSTEM_TINTS, UNSUPPORTED_SYSTEM_LABEL, isGameSystem } from '@/constants/game-systems';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { canRollAsCharacter, canEditCharacter, canRemoveCharacterFromCampaign } from '@/services/permissions';
import { Users, Crown, Gamepad2, Eye, Edit, X, Dices, MapPin, GripVertical, ShieldPlus, LayoutGrid } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { hpInPlay, type CharacterHpInfo } from '@/utils/characterHp';
import CharacterSheetViewerModal from '../character/CharacterSheetViewerModal';
import CharacterSheetEditorModal from '../character/CharacterSheetEditorModal';
import GmCharacterOverviewModal from './GmCharacterOverviewModal';
import Button from '@/components/ui/Button';
import TogglePill from '@/components/ui/TogglePill';
import { clearLastDamageCrit, useLastDamageWasCrit } from '@/utils/critDamage';
import HpStepper, { HpBar } from '@/components/ui/HpField';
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
import FramedPicture from '@/components/assets/FramedPicture';
import { BlockHeader } from '@/components/ui/Block';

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

  // Get role icon
  const getRoleIcon = (role: CampaignRole) => {
    switch (role) {
      case 'GM':
        return Crown;
      case 'PLAYER':
        return Gamepad2;
      case 'SPECTATOR':
        return Eye;
      default:
        return Users;
    }
  };

  // Group members by role
  const groupedRoster = {
    GM: roster.filter((m) => m.role === 'GM'),
    PLAYER: roster.filter((m) => m.role === 'PLAYER'),
    SPECTATOR: roster.filter((m) => m.role === 'SPECTATOR'),
  };

  return (
    <>
    <div data-tour="roster" className="glass-panel p-u16 space-y-u16">
      {/* Header */}
      <div className="flex items-center justify-between gap-u8 pb-u8 border-b border-moss-green/20">
        <div className="flex items-center gap-u8 min-w-0">
          <Users className="w-5 h-5 shrink-0 text-brand-ink" aria-hidden="true" />
          <h3 className="text-lg font-semibold text-brand-ink truncate">Campaign Roster</h3>
        </div>
        {userRole === 'GM' && campaign && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={LayoutGrid}
            onClick={() => setOverviewOpen(true)}
            className="shrink-0 whitespace-nowrap"
          >
            Overview
          </Button>
        )}
      </div>

      {loading ? (
        <div className="text-center py-u16">
          <p className="text-sm text-warm-gray">Loading roster...</p>
        </div>
      ) : roster.length === 0 && loadFailed ? (
        <div className="text-center py-u16 space-y-u8">
          <p className="text-sm text-warm-gray">The roster could not be loaded.</p>
          <button
            type="button"
            onClick={() => { void fetchRoster(); }}
            className="text-xs text-brand-ink underline hover:decoration-2"
          >
            Try again
          </button>
        </div>
      ) : roster.length === 0 ? (
        <div className="text-center py-u16">
          <p className="text-sm text-warm-gray">No members yet</p>
        </div>
      ) : (
        <div className="space-y-u16">
          {/* GM Section */}
          {groupedRoster.GM.length > 0 && (
            <div>
              <BlockHeader as="h4" tone="sub" className="mb-(--sub-gap)">{CAMPAIGN_ROLE_LABEL[CampaignRole.GM]}</BlockHeader>
              <div className="space-y-u8">
                {groupedRoster.GM.map((member) => (
                  <MemberCard key={member.userId} member={member} getRoleIcon={getRoleIcon} onCharacterClick={handleCharacterClick} onCharacterMenu={handleCharacterMenu} coarsePointer={coarsePointer} isGM={userRole === 'GM'} currentUserId={user?.id ?? ''} canAdjustOwn={userMembership?.role === 'PLAYER'} characterHpCache={characterHpCache} onHpDelta={handleHpDelta} onHpSet={handleHpSet} isOnline={onlineUserIds.has(member.userId)} />
                ))}
              </div>
            </div>
          )}

          {/* Players Section */}
          {groupedRoster.PLAYER.length > 0 && (
            <div>
              <BlockHeader as="h4" tone="sub" className="mb-(--sub-gap)">Players</BlockHeader>
              <div className="space-y-u8">
                {groupedRoster.PLAYER.map((member) => (
                  <MemberCard key={member.userId} member={member} getRoleIcon={getRoleIcon} onCharacterClick={handleCharacterClick} onCharacterMenu={handleCharacterMenu} coarsePointer={coarsePointer} isGM={userRole === 'GM'} currentUserId={user?.id ?? ''} canAdjustOwn={userMembership?.role === 'PLAYER'} characterHpCache={characterHpCache} onHpDelta={handleHpDelta} onHpSet={handleHpSet} isOnline={onlineUserIds.has(member.userId)} />
                ))}
              </div>
            </div>
          )}

          {/* Spectators Section */}
          {groupedRoster.SPECTATOR.length > 0 && (
            <div>
              <BlockHeader as="h4" tone="sub" className="mb-(--sub-gap)">Spectators</BlockHeader>
              <div className="space-y-u8">
                {groupedRoster.SPECTATOR.map((member) => (
                  <MemberCard key={member.userId} member={member} getRoleIcon={getRoleIcon} onCharacterClick={handleCharacterClick} onCharacterMenu={handleCharacterMenu} coarsePointer={coarsePointer} isGM={userRole === 'GM'} currentUserId={user?.id ?? ''} canAdjustOwn={userMembership?.role === 'PLAYER'} characterHpCache={characterHpCache} onHpDelta={handleHpDelta} onHpSet={handleHpSet} isOnline={onlineUserIds.has(member.userId)} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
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
          onRoll={(expression, purpose, characterName, damageParts) => tableRoll({ expression, purpose, characterName, damageParts })}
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

interface MemberCardProps {
  member: RosterMember;
  getRoleIcon: (role: CampaignRole) => LucideIcon;
  onCharacterClick: (characterId: string) => void;
  /** Open a character's menu at a point: a right-click, or a finger's long-press. */
  onCharacterMenu: (at: LongPressPoint, characterId: string, characterUserId: string) => void;
  /** The primary pointer is a finger: a character drags by its grip only. */
  coarsePointer: boolean;
  isGM: boolean;
  currentUserId: string;
  /** The viewer is a player, so may adjust their own characters' hit points; a spectator may not. */
  canAdjustOwn: boolean;
  characterHpCache: Record<string, CharacterHpInfo>;
  /** `critical`: a critical hit, two death save failures at 0 hit points (5E). */
  onHpDelta: (characterId: string, delta: number, critical?: boolean) => void;
  onHpSet: (characterId: string, current: number) => void;
  /** Has at least one live connection to this campaign right now. */
  isOnline: boolean;
}

/**
 * The roster's hit point stepper; for a 5E character at 0, with a Crit pill
 * beside it: −1 is then a critical hit, two death save failures. Pre-set
 * when the newest damage roll followed a natural 20 (utils/critDamage.ts).
 */
function RosterHp({ hp, label, downed, onSet, onStep }: {
  hp: CharacterHpInfo;
  label: string;
  downed: boolean;
  onSet: (value: number) => void;
  onStep: (delta: -1 | 1, critical: boolean) => void;
}) {
  const lastCrit = useLastDamageWasCrit();
  const [crit, setCrit] = useState(lastCrit);
  useEffect(() => setCrit(lastCrit), [lastCrit]);
  const step = (delta: -1 | 1) => {
    const critical = downed && delta < 0 && crit;
    onStep(delta, critical);
    // Any hit point change ends the crit's pre-set: the next hit is another one.
    clearLastDamageCrit();
  };
  const stepper = <HpStepper current={hp.current} max={hp.max} temp={hp.temp} label={label} onSet={onSet} onStep={step} className={downed ? 'min-w-0 flex-1' : undefined} />;
  if (!downed) return stepper;
  return (
    <div className="flex items-center gap-u4">
      {stepper}
      <TogglePill on={crit} onToggle={() => setCrit((on) => !on)} title="−1 as a critical hit: two death save failures" data-crit-pill>Crit</TogglePill>
    </div>
  );
}

function MemberCard({ member, getRoleIcon, onCharacterClick, onCharacterMenu, coarsePointer, isGM, currentUserId, canAdjustOwn, characterHpCache, onHpDelta, onHpSet, isOnline }: MemberCardProps) {
  const RoleIcon = getRoleIcon(member.role);

  return (
    // -mx-2: the card's own padding is drawn in the roster's, so its
    // avatar stands on the roster's left edge, under the heading's icon.
    <div className="-mx-u8 p-u8 rounded-lg bg-parchment/50 hover:bg-parchment transition-colors">
      {/* Member Info */}
      <div className={`flex items-center gap-u8${member.characters.length > 0 ? ' mb-u8' : ''}`}>
        {/* Presence badge on the role icon. This replaces the "X has joined /
            left the campaign" chat messages, which fired on every refresh and
            every brief disconnect.

            The dot is the ONLY thing carrying this meaning here — unlike the
            header indicators, which sit next to the words "Live"/"Connected" —
            so colour alone would fail WCAG 1.4.1. Hence the label. No pulse
            either: a roster can show many of these at once. */}
        <div className="relative shrink-0">
          <div
            className={`p-1.5 rounded-full ${
              member.role === 'GM' ? 'bg-moss-green/20' : 'bg-spirit-purple/20'
            }`}
          >
            {/* eslint-disable-next-line react-hooks/static-components -- getRoleIcon picks one of two lucide icons; no component is made here */}
            <RoleIcon
              className={`w-4 h-4 ${
                member.role === 'GM' ? 'text-brand-ink' : 'text-spirit-ink'
              }`}
            />
          </div>
          <span
            role="img"
            aria-label={`${member.userName} is ${isOnline ? 'in session' : 'not in session'}`}
            title={isOnline ? 'In session' : 'Not in session'}
            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-parchment ${
              isOnline ? 'bg-success' : 'bg-stone-gray/50'
            }`}
          />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-stone-gray truncate">
            {member.userName}
          </p>
          {member.characters.length > 0 && (
            <p className="text-xs text-warm-gray">
              {member.characters.length} {member.characters.length === 1 ? 'character' : 'characters'}
            </p>
          )}
        </div>
      </div>

      {/* Characters */}
      {/* Not indented on a touch screen, where the hit point buttons are 44
          pixels each and need the room. */}
      {member.characters.length > 0 && (
        <div className="ml-9 pointer-coarse:ml-0 space-y-u4">
          {member.characters.map((character) => {
            // The GM may place any character. This used to also require a token
            // picture, which meant the handle only existed on characters that
            // had one — and the handle was the picture, so a character without
            // one could not be dragged at all. The canvas draws an imageless
            // token as a lettered circle, so there is nothing to gate on.
            const canDrag = isGM;
            return (
            <div
              key={character.id}
              className="rounded-sm bg-paper/50 hover:bg-paper/70 transition-colors"
            >
              <CharacterRow
                character={character}
                canDrag={canDrag}
                coarsePointer={coarsePointer}
                onClick={() => onCharacterClick(character.id)}
                onMenu={(at) => onCharacterMenu(at, character.id, character.userId)}
              />

            {/* HP bar + controls — shown when character has HP data and user can edit */}
            {(() => {
              // In a form (Wild Shape, Polymorph) the form's hit points are the ones in play, and the ones the buttons change.
              const held = characterHpCache[character.id] ?? character.hp;
              const hp = held && hpInPlay(held);
              const canAdjust = isGM || (canAdjustOwn && character.userId === currentUserId);
              if (!hp || hp.max === 0) return null;
              const pct = Math.max(0, Math.min(1, hp.current / hp.max));
              // The tiers and colours of the map's HP bars.
              const barColor = hueColour(HP_HUES[hpTier(pct)]);
              return (
                <div className="mt-u4 px-1.5 pb-1.5 space-y-u4" onClick={(e) => e.stopPropagation()}>
                  <HpBar hp={hp} fill={barColor} className="h-1.5" />
                  {/* HP: −1, the hit points to type over, +1, in one frame. */}
                  {canAdjust && (
                    <RosterHp
                      hp={hp}
                      label={character.name}
                      // A 5E character at 0: a hit can be a critical one.
                      downed={hp.current === 0 && character.gameSystem === 'FIFTH_EDITION'}
                      onSet={(value) => onHpSet(character.id, value)}
                      onStep={(delta, critical) => onHpDelta(character.id, delta, critical)}
                    />
                  )}
                  {/* Read-only HP display for spectators/others who can't adjust */}
                  {!canAdjust && (
                    <p className="text-center text-xs font-semibold text-stone-gray">
                      {hp.current}<span className="font-normal text-warm-gray">/{hp.max}</span>
                      {hp.temp > 0 && <span className="text-info-ink ml-0.5">+{hp.temp}</span>}
                    </p>
                  )}
                </div>
              );
            })()}
          </div>
          ); })}
        </div>
      )}
    </div>
  );
}

interface CharacterRowProps {
  character: RosterMember['characters'][number];
  /** The viewer is the GM, who may drag the character onto the map. */
  canDrag: boolean;
  coarsePointer: boolean;
  onClick: () => void;
  onMenu: (at: LongPressPoint) => void;
}

/**
 * A character's line in the roster: a click or a tap opens the sheet, and a
 * right-click or a finger's long-press the character's menu. The GM drags it
 * onto the map, with a mouse from anywhere on the line and on a touch screen
 * from the grip at its start only, which never long-presses: an iPad's own
 * drag would otherwise lift the line at about the time the menu opens.
 */
function CharacterRow({ character, canDrag, coarsePointer, onClick, onMenu }: CharacterRowProps) {
  const longPress = useLongPress(onMenu);
  const dragTitle = `Drag ${character.name} onto the map`;
  // A code this build does not know is shown as Unsupported system, untinted.
  const system = isGameSystem(character.gameSystem) ? character.gameSystem : null;
  const systemTint = system ? `${GAME_SYSTEM_TINTS[system].bg} ${GAME_SYSTEM_TINTS[system].text}` : 'bg-ink/10 text-ink';
  const systemLabel = system ? GAME_SYSTEM_SHORT_LABELS[system] : UNSUPPORTED_SYSTEM_LABEL;
  const rowDrags = canDrag && !coarsePointer;
  return (
    <div
      onClick={onClick}
      onPointerDown={longPress.onPointerDown}
      onPointerMove={longPress.onPointerMove}
      onPointerUp={longPress.onPointerUp}
      onPointerCancel={longPress.onPointerCancel}
      onContextMenu={(e) => {
        if (longPress.takeContextMenu(e)) return;
        e.preventDefault();
        onMenu({ clientX: e.clientX, clientY: e.clientY });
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
      title={rowDrags ? dragTitle : undefined}
      className={`flex items-center gap-u8 p-1.5 cursor-pointer select-none [-webkit-touch-callout:none] ${rowDrags ? 'active:cursor-grabbing' : ''}`}
    >
      {/* 44 pixels square to a finger, but 24 of the row's width: its
          target reaches 10 pixels into the padding and the gap either side,
          which leaves the name room in a narrow panel. */}
      {canDrag && coarsePointer && (
        <span
          data-drag-grip
          draggable
          title={dragTitle}
          aria-hidden="true"
          className="touch-target inline-flex items-center justify-center shrink-0 -my-1.5 -mx-2.5 rounded-sm text-stone-gray cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="w-4 h-4" />
        </span>
      )}

      {/* Character Token — draggable by GM onto map */}
      {character.tokenImageUrl ? (
        <FramedPicture
          src={character.tokenImageUrl}
          alt={character.name}
          // A picture is a drag of its own to a browser: on a touch screen
          // only the grip drags.
          draggable={coarsePointer ? false : undefined}
          className="w-6 h-6 rounded-full object-cover border border-moss-green/20"
          title={character.name}
        />
      ) : (
        <div className="w-6 h-6 rounded-full bg-moss-green/10 border border-moss-green/20 flex items-center justify-center">
          <span className="text-xs text-brand-ink font-semibold">
            {character.name.charAt(0).toUpperCase()}
          </span>
        </div>
      )}

      {/* Character name and game system badge, side by side; on a touch
          screen, where the grip and the bigger targets take the room, the
          badge goes under the name. */}
      <div className="flex-1 min-w-0 flex items-center gap-u8 pointer-coarse:flex-col pointer-coarse:items-start pointer-coarse:gap-0.5">
        <p className="text-xs font-medium text-stone-gray flex-1 max-w-full truncate">
          {character.name}
        </p>
        {character.gameSystem && (
          <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${systemTint}`}>
            {systemLabel}
          </span>
        )}
      </div>
    </div>
  );
}
