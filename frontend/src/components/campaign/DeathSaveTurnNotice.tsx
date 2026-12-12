// Added for Mistwarden on 2026-12-12.
/**
 * The death save prompt on the table page, with no sheet open: on the turn of
 * a character of this user's at 0 hit points (neither dead nor stable), Roll
 * death save or a d20 rolled by hand, then the outcome. Worked out from the
 * initiative order and the character as stored (useDeathSaves), so a reload
 * or a reconnect shows it again. The owner's alone; the GM rolls for an
 * absent player from the sheet.
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { api } from '@/services/api';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useCombatState } from '@/stores/gameStore';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useDeathSaves, useDeathSavesOnASheet } from '@/components/character/useDeathSaves';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { DeathSaveHint } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';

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
  return createPortal(<div className={slot === panelSlot ? 'px-3 pt-3' : undefined} style={sheetAccentVariables(themeColor)} {...data}>{children}</div>, slot);
}

/**
 * The stack the table's notices (a death save, a concentration save) go in
 * while no dock panel is open: on the body, as the compact layout's panels
 * are (compact/BottomSheet.tsx), mounted after an open panel, so it is in
 * front of it; a dialog opened later is in front of it. Compact: under the
 * header, clear of the bottom bar. Wide: at the foot of the map, clear of the
 * panel, its chat field and the toasts at the top right. Mounted once.
 */
export function TableNoticeHost() {
  return (
    <FloatingLayer>
      <div className="pointer-events-none fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-50 flex justify-center px-3 min-[1024px]:top-auto min-[1024px]:bottom-[max(1rem,env(safe-area-inset-bottom))] min-[1024px]:justify-end min-[1024px]:pr-[4.75rem]">
        <div ref={setFloatSlot} className="pointer-events-auto flex w-full max-w-[48rem] flex-col gap-2 empty:hidden min-[1024px]:max-w-[min(48rem,calc(100vw-36rem))]" />
      </div>
    </FloatingLayer>
  );
}

export function DeathSaveTurnNotice({ userId, mine }: { userId: string; /** Ids of this user's characters in the campaign. */ mine: ReadonlySet<string> }) {
  const { socket } = useWebSocket();
  const combat = useCombatState();
  const acting = combat.active ? combat.combatants.find((c) => c.tokenId === combat.currentTokenId) : undefined;
  const characterId = acting?.characterId && mine.has(acting.characterId) ? acting.characterId : null;
  const [character, setCharacter] = useState<Character | null>(null);

  // The character as stored, read when its turn comes and again when its hit points or sheet change.
  useEffect(() => {
    if (!characterId) return;
    let cancelled = false;
    const read = () => { void api.getCharacter(characterId).then(({ character: fresh }) => { if (!cancelled) setCharacter(fresh); }).catch(() => undefined); };
    read();
    const changed = (data: { characterId?: string }) => { if (data?.characterId === characterId) read(); };
    socket.on('character.hp.updated', changed);
    socket.on('character.updated', changed);
    return () => { cancelled = true; socket.off('character.hp.updated', changed); socket.off('character.updated', changed); };
  }, [socket, characterId]);

  const shown = character && character.id === characterId && character.userId === userId && character.gameSystem === 'FIFTH_EDITION' ? character : null;
  const data = shown?.data as FifthEditionCharacterData | undefined;
  const deathSaves = useDeathSaves({ socket, characterId: shown?.id ?? '', data, mayRoll: !!shown });
  // A sheet of the character open at the table says it in its own notice bar.
  const onASheet = useDeathSavesOnASheet(shown?.id);
  if (!shown || onASheet || !(deathSaves.due || deathSaves.pending)) return null;
  // An open panel on a phone or a tablet covers the screen: the prompt goes in it, above its content, so it hides nothing.
  return (
    <TableNotice themeColor={data?.themeColor} data-death-save-notice>
      <DeathSaveHint name={shown.name} deathSave={deathSaves} />
    </TableNotice>
  );
}
