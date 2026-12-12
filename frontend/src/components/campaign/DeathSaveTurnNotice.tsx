// Added for Mistwarden on 2026-12-12.
/**
 * The death save prompt on the table page, with no sheet open: on the turn of
 * a character of this user's at 0 hit points (neither dead nor stable), Roll
 * death save or a d20 rolled by hand, then the outcome. Worked out from the
 * initiative order and the character as stored (useDeathSaves), so a reload
 * or a reconnect shows it again. The owner's alone; the GM rolls for an
 * absent player from the sheet.
 */

import { useEffect, useState } from 'react';
import { api } from '@/services/api';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useCombatState } from '@/stores/gameStore';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useDeathSaves } from '@/components/character/useDeathSaves';
import { DeathSaveHint } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';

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
  if (!shown || !(deathSaves.due || deathSaves.pending)) return null;
  return (
    // Compact: under the header, clear of the bottom bar. Wide: at the foot of the map, clear of the panel, its chat field and the toasts at the top right.
    <div data-death-save-notice className="pointer-events-none fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-40 flex justify-center px-3 min-[1024px]:top-auto min-[1024px]:bottom-[max(1rem,env(safe-area-inset-bottom))] min-[1024px]:justify-end min-[1024px]:pr-[4.75rem]"
      style={sheetAccentVariables(data?.themeColor)}>
      <div className="pointer-events-auto w-full max-w-[48rem] min-[1024px]:max-w-[min(48rem,calc(100vw-36rem))]">
        <DeathSaveHint name={shown.name} deathSave={deathSaves} />
      </div>
    </div>
  );
}
