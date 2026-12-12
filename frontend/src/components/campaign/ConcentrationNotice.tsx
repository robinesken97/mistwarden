// Added for Mistwarden on 2026-12-12.
/**
 * The concentration save prompt on the table page, with no sheet open: for
 * each 5E character of this user's that owes a Constitution save for damage
 * taken while concentrating (the server notes it on the sheet), Roll CON save
 * or Dismiss, then how it went. Worked out from the character as stored
 * (useConcentrationSave), so a reload shows it again; in the campaign's auto
 * mode it rolls by itself as soon as it shows. The owner's alone: the GM
 * rolls for an absent player from the sheet. A sheet of the character open
 * at the table shows it there instead.
 */

import { useEffect, useState } from 'react';
import { api } from '@/services/api';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useConcentrationSave } from '@/components/character/useConcentrationSave';
import { useDeathSavesOnASheet } from '@/components/character/useDeathSaves';
import { ConcentrationHint } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import { concentrationMode, endConcentration } from '@/utils/sheetMechanics';
import { TableNotice } from './DeathSaveTurnNotice';

export function ConcentrationNotice({ userId, mine }: { userId: string; /** Ids of this user's characters in the campaign. */ mine: ReadonlySet<string> }) {
  return <>{[...mine].map((id) => <OneConcentrationNotice key={id} characterId={id} userId={userId} />)}</>;
}

function OneConcentrationNotice({ characterId, userId }: { characterId: string; userId: string }) {
  const { socket } = useWebSocket();
  const automation = useOptionalCampaign()?.campaign?.automation;
  const [character, setCharacter] = useState<Character | null>(null);

  // The character as stored, read now and again when its sheet or hit points change.
  useEffect(() => {
    let cancelled = false;
    const read = () => { void api.getCharacter(characterId).then(({ character: fresh }) => { if (!cancelled) setCharacter(fresh); }).catch(() => undefined); };
    read();
    const changed = (data: { characterId?: string }) => { if (data?.characterId === characterId) read(); };
    socket.on('character.updated', changed);
    socket.on('character.hp.updated', changed);
    return () => { cancelled = true; socket.off('character.updated', changed); socket.off('character.hp.updated', changed); };
  }, [socket, characterId]);

  const shown = character?.userId === userId && character.gameSystem === 'FIFTH_EDITION' ? character : null;
  const data = shown?.data as FifthEditionCharacterData | undefined;
  const mode = concentrationMode(automation as Parameters<typeof concentrationMode>[0]);
  const save = useConcentrationSave({ socket, characterId, concentration: data?.concentration, mayRoll: !!shown, ownsCharacter: !!shown, mode });
  const onASheet = useDeathSavesOnASheet(shown?.id);
  if (!shown || onASheet || !save.check) return null;

  // A failed save in suggest or manual: the player ends it here, as on the sheet.
  const end = () => {
    void api.getCharacter(characterId).then(({ character: fresh }) =>
      api.updateCharacter(characterId, { data: endConcentration(fresh.data as FifthEditionCharacterData).sheet, updatedAt: fresh.updatedAt }),
    ).catch(() => undefined);
  };
  return (
    <TableNotice themeColor={data?.themeColor} data-concentration-notice>
      <ConcentrationHint check={save.check} holding={!!data?.concentration}
        live={{ concentrationMode: mode, rollConSave: save.roll, endConcentration: end, dismissConcentrationCheck: save.dismiss }} />
    </TableNotice>
  );
}
