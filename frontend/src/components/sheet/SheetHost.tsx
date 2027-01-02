// Added for Mistwarden on 2026-12-25.
/**
 * The table's character sheet: mounted once (pages/CampaignPage.tsx), it shows the character `openSheet` asked for
 * (stores/openSheetStore.ts), else the one last open here, else a player's own first. A character of another system opens
 * in its window (CharacterSheetViewerModal), from the same callers.
 *
 * Under which name its rolls go, and to whom, is worked out here from the token it was opened from: "Unknown creature"
 * while that may not be named in front of everyone, the GM alone while its map is not the table's, and the token itself
 * for the server, which keeps a hidden one's rolls to the GM.
 */

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import CharacterSheetViewerModal from '@/components/character/CharacterSheetViewerModal';
import { CharacterSheetErrorBoundary } from '@/components/character-sheets/ErrorBoundary';
import Button from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { tokenRollFields } from '@/hooks/useTableRoll';
import { api } from '@/services/api';
import { useGameStore, useSelectedTokenId } from '@/stores/gameStore';
import { useOpenSheet, type SheetRef } from '@/stores/openSheetStore';
import { useTableCards } from '@/stores/tableCardsStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { TokenType, type Campaign, type Character } from '@/types';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import type { Shown as SeenNow } from '@/utils/shown';
import { optionalStorage } from '@/utils/optionalStorage';
import { playsSheet, standsInFor, useStandIns } from '@/utils/standIns';
import { tokenKind, tokenRing } from '@/utils/tokenColours';
import { characterRollPublicName } from '@/utils/tokenDisplayName';
import Sheet from './Sheet';
import SheetChooser from './SheetChooser';
import { sheetPicture, tokenOf, useRepainted } from './sheetPicture';
import { useSheetHost } from './useSheetHost';

const FIFTH = 'FIFTH_EDITION';

interface Shown {
  ref: SheetRef;
  character: Character;
  /** Whose it was in the campaign's list when it was opened; undefined where the list did not have it. */
  owner?: string;
  /** The viewer stood in for its owner when it was opened: it closes when that ends. */
  stoodIn: boolean;
}

/** The sheet last open in this campaign, with its token: a reload never makes a secret sheet's rolls public. */
function storedRef(key: string): SheetRef | null {
  try {
    const saved: unknown = JSON.parse(optionalStorage.getItem(key) ?? 'null');
    if (typeof saved !== 'object' || saved === null) return null;
    const { characterId, tokenId, mapId } = saved as Record<string, unknown>;
    if (typeof characterId !== 'string') return null;
    return { characterId, ...(typeof tokenId === 'string' && { tokenId }), ...(typeof mapId === 'string' && { mapId }) };
  } catch {
    return null;
  }
}

/** How a sheet's rolls go out, from the token it was opened from. */
function useRollContext(ref: SheetRef) {
  const { currentMap, userRole } = useCampaign();
  const { user } = useAuth();
  const { tokenId, mapId } = ref;
  // Its name alone, in a list while the token is there: each step of a walking token would draw the sheet again.
  const onScreen = useGameStore(useShallow((s) => (tokenId && s.tokens[tokenId] ? [characterRollPublicName(s.tokens[tokenId], user?.id)] : undefined)));
  if (!tokenId || !mapId) return {};
  const away = mapId !== currentMap?.id;
  // A player's own sheet stays theirs when the table moves on to another map: it only forgets the token.
  if (away && userRole !== 'GM') return {};
  const token = onScreen ? undefined : currentMap?.tokens?.find((t) => t.id === tokenId);
  return {
    publicName: onScreen ? onScreen[0] : characterRollPublicName(token, user?.id),
    // A token the GM no longer finds may have been a hidden one: its sheet's rolls stay with the GM.
    secretRolls: away || (userRole === 'GM' && !onScreen && !token),
    rollToken: tokenRollFields(tokenId, mapId),
  };
}

export default function SheetHost() {
  const { campaign } = useCampaign();
  const { user } = useAuth();
  return campaign && user ? <CampaignSheet key={campaign.id} campaign={campaign} userId={user.id} /> : null;
}

function CampaignSheet({ campaign, userId }: { campaign: Campaign; userId: string }) {
  const { userRole, viewedMap } = useCampaign();
  const { showToast } = useToast();
  const asked = useOpenSheet((s) => s.asked);
  const selectedTokenId = useSelectedTokenId();
  const [open, setOpen] = useState<Shown | null>(null);
  const [windowed, setWindowed] = useState<Shown | null>(null);
  const [failed, setFailed] = useState<SheetRef | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  // The last sheet asked for is the one shown, whichever answer comes last.
  const asking = useRef(0);
  const key = `mistwarden.sheet.${campaign.id}.${userId}`;
  const isGM = userRole === 'GM';
  // Whose panel has a place for a sheet of its own accord: a player's and the GM's, in a 5E campaign.
  const hasPlace = campaign.gameSystem === FIFTH && userRole !== 'SPECTATOR';
  const characters = campaign.characters ?? [];
  // Their own first, then those they stand in for.
  useStandIns((s) => s.held);
  const mine = characters.filter((c) => playsSheet(userId, c) && c.gameSystem === FIFTH)
    .sort((a, b) => Number(a.userId !== userId) - Number(b.userId !== userId));

  const ownerOf = (id: string) => characters.find((c) => c.id === id)?.userId;
  /** `default`: asked for by nobody, so it says no refusal and gives way to a sheet that was. */
  const show = async (ref: SheetRef, how: 'raise' | 'quiet' | 'default') => {
    const byDefault = how === 'default';
    const turn = byDefault ? 0 : ++asking.current;
    let character = open?.character.id === ref.characterId ? open.character : null;
    if (!character) {
      try {
        ({ character } = await api.getCharacter(ref.characterId));
      } catch (error) {
        const status = apiErrorStatus(error);
        if (byDefault) {
          if (status === 403 || status === 404) setRefused(ref.characterId);
          else setFailed(ref);
        } else if (turn === asking.current) showToast(apiErrorMessage(error) || 'Could not open that character sheet.', 'error');
        return;
      }
    }
    const shown: Shown = { ref, character, owner: ownerOf(ref.characterId), stoodIn: standsInFor(userId, ref.characterId) };
    if (byDefault) {
      if (character.gameSystem === FIFTH) setOpen((now) => now ?? shown);
      else setRefused(ref.characterId);
      return;
    }
    if (turn !== asking.current) return;
    if (character.gameSystem !== FIFTH) { setWindowed(shown); return; }
    setFailed(null);
    setOpen(shown);
    if (hasPlace && !shown.stoodIn) optionalStorage.setItem(key, JSON.stringify(ref));
    if (how === 'raise') useOpenSheet.setState((s) => ({ raised: s.raised + 1 }));
  };

  // The ask of this very commit: a press asks and selects in one event.
  const justAsked = useRef<SheetRef | null>(null);
  const onAsked = useEffectEvent(() => {
    justAsked.current = asked;
    if (!asked) return;
    const { quiet, ...ref } = asked;
    void show(ref, quiet ? 'quiet' : 'raise');
  });
  useEffect(() => { onAsked(); }, [asked]);
  useEffect(() => () => useOpenSheet.setState({ asked: null, shown: null, resting: null }), []);

  // A player who selects their own token gets its sheet, with the panel left as it is.
  const onSelected = useEffectEvent(() => {
    const characterId = selectedTokenId ? useGameStore.getState().tokens[selectedTokenId]?.characterId : null;
    if (isGM || !hasPlace || !viewedMap || !mine.some((c) => c.id === characterId)) return;
    // Its turn stands: this quiet one would overtake it, and the panel would never be raised.
    if (justAsked.current?.tokenId === selectedTokenId && justAsked.current?.characterId === characterId) return;
    void show({ characterId: characterId!, tokenId: selectedTokenId!, mapId: viewedMap.id }, 'quiet');
  });
  useEffect(() => { onSelected(); }, [selectedTokenId]);
  // After the two above.
  useEffect(() => { justAsked.current = null; });

  // A character that left the campaign or changed hands is not the one that was opened: it is read again, where it still may be. One the viewer stood in for closes with that.
  const over = (s: Shown | null) => !!s?.stoodIn && !standsInFor(userId, s.character.id);
  if (open && (ownerOf(open.character.id) !== open.owner || over(open))) setOpen(null);
  if (over(windowed)) setWindowed(null);

  // Nothing asked for yet: the one last open here, else a player's own first.
  const last = open || !hasPlace ? null : storedRef(key);
  const standing: SheetRef | null = open || !hasPlace ? null
    : last && last.characterId !== refused && ownerOf(last.characterId) ? last
    : !isGM && mine[0] && mine[0].id !== refused ? { characterId: mine[0].id } : null;
  const standingId = standing?.characterId ?? null;
  const onStanding = useEffectEvent(() => { if (standing) void show(standing, 'default'); });
  useEffect(() => { if (standingId) onStanding(); }, [standingId]);

  const others = isGM ? characters.filter((c) => campaign.memberships?.some((m) => m.userId === c.userId && m.role === 'PLAYER')) : [];
  const chooser = hasPlace && others.some((c) => c.id !== open?.character.id) && (
    // Pressed again, the one shown keeps the token it was opened from.
    <SheetChooser characters={others} chosen={open?.character.id ?? null} onChoose={(id) => { if (id !== open?.character.id) void show({ characterId: id }, 'quiet'); }} />
  );
  return (
    <>
      <div className="flex h-full min-h-0 flex-col bg-surface">
        {chooser}
        <div className="min-h-0 flex-1">
          {open ? (
            <PanelSheet key={open.character.id} shown={open} campaign={campaign} hasPlace={hasPlace}
              own={mine} onSwitch={(id) => void show({ characterId: id }, 'quiet')} />
          ) : failed ? (
            <Empty line="The sheet could not be loaded." action={<Button variant="soft" onClick={() => { setFailed(null); void show(failed, 'default'); }}>Try again</Button>} />
          ) : standing ? null : <NoSheet isGM={isGM} campaignId={campaign.id} />}
        </div>
      </div>
      {windowed && <OtherSystemSheet key={windowed.character.id} shown={windowed} campaign={campaign} onClose={() => setWindowed(null)} />}
    </>
  );
}

/** The Sheet tab on the screen (DesktopTable says so). */
const TAB_SHOWN: SeenNow = { now: () => useTableChrome.getState().sheetShown, on: (changed) => useTableChrome.subscribe((s, was) => { if (s.sheetShown !== was.sheetShown) changed(); }) };

function PanelSheet({ shown, campaign, hasPlace, own, onSwitch }: { shown: Shown; campaign: Campaign; hasPlace: boolean; own: Array<{ id: string; name: string }>; onSwitch: (id: string) => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const context = useRollContext(shown.ref);
  const membership = campaign.memberships?.find((m) => m.userId === user?.id);
  const host = useSheetHost({ character: shown.character, membership, campaign, shown: TAB_SHOWN, ...context });
  const { character, actions, offersRollMode, rollHandler } = host;
  // The rail's Sheet entry wears its ring.
  const { id, name } = character;
  const player = campaign.memberships?.some((m) => m.userId === character.userId && m.role === 'PLAYER') ?? false;
  const { userRole } = useCampaign();
  const onMap = useGameStore(useShallow((s) => {
    const t = tokenOf(s.tokens, id, shown.ref.tokenId);
    return t && { imageUrl: t.imageUrl, obscured: t.obscured, type: t.type, disposition: t.disposition };
  }));
  const token = useRepainted(onMap, character.tokenImageUrl);
  const looks = { character, token, insider: userRole === 'GM' || playsSheet(user?.id, character) };
  const portrait = {
    src: sheetPicture(looks), own: sheetPicture({ ...looks, own: true }), gmView: userRole === 'GM',
    token: token ?? { type: player ? TokenType.PLAYER : TokenType.NPC, disposition: null },
  };
  const edge = tokenRing(tokenKind(portrait.token.type, portrait.token.disposition));
  useEffect(() => { useOpenSheet.setState({ shown: { name, player, edge } }); }, [name, player, edge]);
  useEffect(() => () => useOpenSheet.setState({ shown: null }), []);
  // A rest card was accepted: the sheet's own rest window asks, with what comes back.
  const resting = useOpenSheet((s) => s.resting === id);
  const onResting = useEffectEvent(() => {
    useOpenSheet.setState({ resting: null });
    const card = useTableCards.getState().rests[id];
    if (card) actions.sheetProps.onRest?.(card.rest);
  });
  useEffect(() => { if (resting) onResting(); }, [resting]);
  const readOnly = !rollHandler && !actions.sheetProps.live;
  return (
    <div className="flex h-full min-h-0 flex-col" onClickCapture={host.onClickCapture}>
      {actions.sheetProblem && <p role="alert" className="p-4 text-sm text-danger-ink [text-box:trim-both_cap_alphabetic]">{actions.sheetProblem}</p>}
      <div className="min-h-0 flex-1">
        <CharacterSheetErrorBoundary key={character.id} resetKey={character.updatedAt}>
          <Sheet
            character={character}
            printable
            onEdit={host.onEdit}
            onRoll={rollHandler}
            onRollForResult={host.onRollForResult}
            rollTerms={host.rollTerms}
            {...actions.sheetProps}
            tokenId={shown.ref.tokenId}
            viewerId={user?.id}
            onRollModeChange={offersRollMode ? actions.setRollMode : undefined}
            onOpenLarge={readOnly ? undefined : () => navigate(`/characters/${character.id}/play`, { state: { table: campaign.id } })}
            switchTo={hasPlace && own.some((c) => c.id === id) ? own.filter((c) => c.id !== id).map((c) => ({ name: c.name, run: () => onSwitch(c.id) })) : undefined}
            portrait={portrait}
            end={FOLD_SLOT}
          />
        </CharacterSheetErrorBoundary>
      </div>
      {host.dialogs}
    </div>
  );
}

/** Where the panel's fold button stands in the sheet's head (DesktopTable draws it). */
const FOLD_SLOT = <span ref={(el) => { if (el) useTableChrome.setState({ sheetFoldSlot: el }); return () => useTableChrome.setState((s) => (s.sheetFoldSlot === el ? { sheetFoldSlot: null } : s)); }} className="flex" />;

function OtherSystemSheet({ shown, campaign, onClose }: { shown: Shown; campaign: Campaign; onClose: () => void }) {
  const { user } = useAuth();
  return (
    <CharacterSheetViewerModal character={shown.character} campaignId={campaign.id} campaign={campaign}
      membership={campaign.memberships?.find((m) => m.userId === user?.id)} {...useRollContext(shown.ref)} onClose={onClose} />
  );
}

/** No sheet to show: the GM picks a creature, a player brings a character. */
function NoSheet({ isGM, campaignId }: { isGM: boolean; campaignId: string }) {
  const navigate = useNavigate();
  return isGM ? <Empty line="Select a creature on the map." />
    : <Empty line="You have no character in this campaign yet." action={<Button variant="soft" onClick={() => navigate('/characters', { state: { create: true, table: campaignId } })}>Create character</Button>} />;
}

function Empty({ line, action }: { line: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 px-4 pt-6 text-center">
      <p className="text-sm leading-5 text-balance text-ink-muted [text-box:trim-both_cap_alphabetic]">{line}</p>
      {action}
    </div>
  );
}
