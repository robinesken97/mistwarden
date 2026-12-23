// Added for Mistwarden on 2026-12-12.
/**
 * The prompts on the table page for a character of this user's, with no sheet
 * of it open: the death save on its turn at 0 hit points (neither dead nor
 * stable), Roll death save or a d20 rolled by hand, then the outcome; a death
 * save proposal of the suggest mode whenever it comes; a concentration save
 * owed. Worked out from the initiative order and the character as stored
 * (useDeathSaves, useConcentrationSave), so a reload or a reconnect shows
 * them again. The owner's alone; the GM rolls for an absent player from the
 * sheet. The notices stack in one place: the open dock panel's slot, or the
 * host over the map.
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { api } from '@/services/api';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useConcentrationSave } from '@/components/character/useConcentrationSave';
import { concentrationMode, endConcentration } from '@/utils/sheetMechanics';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useDeathSaves, useDeathSavesOnASheet } from '@/components/character/useDeathSaves';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { ConcentrationHint, DeathSaveHint } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { useTableChrome } from '@/stores/tableChromeStore';
import { NOTICE_EDGES_CLASS } from '@/constants/layout';
import { cn } from '@/utils/cn';

// ── The open dock panel's slot (DesktopTable): on a phone or a tablet the prompt goes in the panel, under its header ──

let panelSlot: HTMLElement | null = null;
const slotListeners = new Set<() => void>();

/** The ref of the slot in the dock panel, given only while the panel is open. */
export function setDeathSaveNoticeSlot(element: HTMLElement | null) {
  if (panelSlot === element) return;
  panelSlot = element;
  for (const listener of slotListeners) listener();
}

// ── Otherwise the table's notices stack in one place over the map (TableNoticeHost), so two never cover each other ──

let floatSlot: HTMLElement | null = null;
const setFloatSlot = (element: HTMLElement | null) => {
  if (floatSlot === element) return;
  floatSlot = element;
  for (const listener of slotListeners) listener();
};

/** Where a table notice goes now: the open dock panel's slot, else the stack over the map. */
export function useNoticeSlot(): HTMLElement | null {
  return useSyncExternalStore((listener) => { slotListeners.add(listener); return () => { slotListeners.delete(listener); }; }, () => panelSlot ?? floatSlot);
}

/** A notice in its slot, in the character's accent colour; `null` until the page has a slot. */
export function TableNotice({ themeColor, children, ...data }: { themeColor?: string; children: React.ReactNode } & { [key: `data-${string}`]: boolean | undefined }) {
  const slot = useNoticeSlot();
  if (!slot) return null;
  // Alone in its slot, a card may be held below its height (its rows scroll); several keep theirs and the stack scrolls.
  return createPortal(<div className={cn('flex flex-col only:min-h-0', slot === panelSlot && 'px-3 pt-3')} style={sheetAccentVariables(themeColor)} {...data}>{children}</div>, slot);
}

/**
 * The stack the table's notices (a death save, a concentration save) go in
 * while no dock panel is open: on the body, as the compact layout's panels
 * are (compact/BottomSheet.tsx), mounted after an open panel, so it is in
 * front of it; a dialog opened later is in front of it. Compact: under the
 * header, clear of the bottom bar. Wide: at the foot of the map, clear of the
 * panel, its chat field and the toasts at the top right, 16 px under the
 * header at most. Once it does not fit it scrolls, held at the newest
 * (column-reverse). The scroller is 12 px wider than the cards: its bar lies
 * beside them, and their shadows are not cut at the sides. Mounted once.
 */
export function TableNoticeHost() {
  const cover = useTableChrome((st) => st.mapCover);
  // Where the frame floats over the map (a top cover), the cover already holds the header's and the tabs' room;
  // on a phone and off the table the box keeps its own distance from them.
  const edges = !cover.top ? NOTICE_EDGES_CLASS
    : cn('top-[calc(0.5rem+env(safe-area-inset-top))]', cover.bottom ? 'bottom-2' : 'bottom-[max(1rem,env(safe-area-inset-bottom))]');
  const clear = (px: number) => (px ? `min(${px}px, 50dvh)` : undefined);
  return (
    <FloatingLayer>
      <div
        className={`pointer-events-none fixed inset-x-0 ${edges} z-50 flex items-start justify-center px-3 min-[1024px]:items-end min-[1024px]:justify-end min-[1024px]:pr-[4.75rem] ${cover.top ? 'max-lg:short:bottom-[max(0.5rem,env(safe-area-inset-bottom))] max-lg:short:pl-2 max-lg:short:pr-[max(0.5rem,env(safe-area-inset-right))]' : ''}`}
        style={{ marginTop: clear(cover.top), marginRight: cover.right || undefined, marginBottom: clear(cover.bottom), marginLeft: cover.left || undefined }}
      >
        <div className="pointer-events-auto flex max-h-full w-full max-w-[48rem] flex-col has-[>div>:empty]:hidden min-[1024px]:max-w-[min(48rem,calc(100vw-36rem))]">
          <div className="-mx-3 -mb-3 flex min-h-0 flex-col-reverse overflow-y-auto px-3 pb-3">
            <div ref={setFloatSlot} className="flex flex-col gap-2 has-[>:only-child]:min-h-0" />
          </div>
        </div>
      </div>
    </FloatingLayer>
  );
}

/**
 * The prompts of each of this user's 5E characters, with no sheet of it open:
 * its death save on its turn at 0 hit points, a death save proposal (suggest)
 * or outcome whenever it comes, and a concentration save owed. Worked out
 * from the order and the character as stored (useDeathSaves,
 * useConcentrationSave), so a reload or a reconnect shows them again.
 */
export function TableCharacterNotices({ userId, mine, isGm }: {
  userId: string;
  /** Ids of this user's characters in the campaign. */
  mine: ReadonlySet<string>;
  /** The viewer is the GM: a concentration save of the GM's own character is never rolled by itself (a hidden token's roll is the GM's to make). */
  isGm: boolean;
}) {
  return <>{[...mine].map((id) => <CharacterNotices key={id} characterId={id} userId={userId} isGm={isGm} />)}</>;
}

function CharacterNotices({ characterId, userId, isGm }: { characterId: string; userId: string; isGm: boolean }) {
  const { socket } = useWebSocket();
  const automation = useOptionalCampaign()?.campaign?.automation;
  const [character, setCharacter] = useState<Character | null>(null);

  // The character as stored, read now and again when its hit points or sheet change.
  useEffect(() => {
    let cancelled = false;
    const read = () => { void api.getCharacter(characterId).then(({ character: fresh }) => { if (!cancelled) setCharacter(fresh); }).catch(() => undefined); };
    read();
    const changed = (data: { characterId?: string }) => { if (data?.characterId === characterId) read(); };
    socket.on('character.hp.updated', changed);
    socket.on('character.updated', changed);
    return () => { cancelled = true; socket.off('character.hp.updated', changed); socket.off('character.updated', changed); };
  }, [socket, characterId]);

  const shown = character && character.userId === userId && character.gameSystem === 'FIFTH_EDITION' ? character : null;
  const data = shown?.data as FifthEditionCharacterData | undefined;
  const deathSaves = useDeathSaves({ socket, characterId, data, mayRoll: !!shown });
  // A roll made here goes as the character's token rolls: masked or secret where the token is hidden (services/dice.ts).
  const tokenId = useGameStore((s) => Object.values(s.tokens).find((t) => t.characterId === characterId)?.id);
  const mapId = useGameStore((s) => s.tokensMapId);
  const mode = concentrationMode(automation as Parameters<typeof concentrationMode>[0]);
  const save = useConcentrationSave({
    socket, characterId, concentration: data?.concentration, mayRoll: !!shown, ownsCharacter: !!shown && !isGm, mode,
    rollContext: tokenId && mapId ? { tokenId, mapId } : undefined,
  });
  // A sheet of the character open at the table says it in its own notice bar.
  const onASheet = useDeathSavesOnASheet(shown?.id);
  if (!shown || onASheet) return null;
  // A failed save in suggest or manual: the player ends it here, as on the sheet.
  const end = () => {
    void api.getCharacter(characterId).then(({ character: fresh }) =>
      api.updateCharacter(characterId, { data: endConcentration(fresh.data as FifthEditionCharacterData).sheet, updatedAt: fresh.updatedAt }),
    ).catch(() => undefined);
  };
  // An open panel on a phone or a tablet covers the screen: the prompts go in it, above its content, so they hide nothing.
  return (
    <>
      {(deathSaves.due || deathSaves.pending) && (
        <TableNotice themeColor={data?.themeColor} data-death-save-notice>
          <DeathSaveHint name={shown.name} deathSave={deathSaves} />
        </TableNotice>
      )}
      {save.check && (
        <TableNotice themeColor={data?.themeColor} data-concentration-notice>
          <ConcentrationHint check={save.check} holding={!!data?.concentration}
            live={{ concentrationMode: mode, rollConSave: save.roll, endConcentration: end, dismissConcentrationCheck: save.dismiss }} />
        </TableNotice>
      )}
    </>
  );
}
