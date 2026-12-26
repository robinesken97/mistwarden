// Added for Mistwarden on 2026-12-25.
/**
 * The DM's cards for the concentration saves the creatures on the map owe for damage, and how each went: the character's
 * card (DeathSaveTurnNotice.tsx) with the creature's name. Worked out from the token as the DM is sent it
 * (`creatureState`), so a reload shows them again; the server rolls, secret, and in Auto by itself.
 */

import { useEffect, useState } from 'react';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import type { ConcentrationResultEvent, CreatureConcentrationResultEvent } from '@/types';
import { ConcentrationHint } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import type { ConcentrationCheck } from '@/components/character-sheets/fifth-edition/sheetLive';
import { FoldingNotice } from '@/components/ui/PromptCard';
import StateIcon from '@/components/ui/StateIcon';
import { concentrationMode } from '@/utils/sheetMechanics';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { TableNotice } from './DeathSaveTurnNotice';

export default function CreatureConcentrationNotices() {
  const { socket } = useWebSocket();
  const mode = concentrationMode(useOptionalCampaign()?.campaign?.automation as Parameters<typeof concentrationMode>[0]);
  const tokens = useGameStore((s) => s.tokens);
  const mapId = useGameStore((s) => s.tokensMapId);
  /** The last save's result of each creature, until it is closed. */
  const [results, setResults] = useState<Record<string, ConcentrationCheck>>({});

  useEffect(() => {
    const said = (event: ConcentrationResultEvent | CreatureConcentrationResultEvent) => {
      if (event.characterId !== undefined) return;
      const { tokenId, spell, dc, damage, total, passed } = event;
      setResults((now) => ({ ...now, [tokenId]: { spell, dc, damage, result: { total, passed } } }));
    };
    socket.on('concentration.result', said);
    return () => { socket.off('concentration.result', said); };
  }, [socket]);

  if (!mapId) return null;
  return (
    <>
      {Object.values(tokens).map((token) => {
        const held = token.creatureState?.concentration;
        const owed = held?.pendingSaves?.[0];
        const check: ConcentrationCheck | null = results[token.id] ?? (held && owed ? { spell: held.spell, ...owed } : null);
        if (!check) return null;
        const name = tokenDisplayName(token);
        const close = () => setResults(({ [token.id]: _closed, ...rest }) => rest);
        const send = (concentration: { end: true } | { save: 'roll' | 'dismiss' }) => void socket.updateCreature({ mapId, tokenId: token.id, concentration });
        const { result } = check;
        return (
          <TableNotice key={token.id} data-concentration-notice>
            <FoldingNotice title="Concentration" icon={<StateIcon name="concentrating" size={20} />} danger
              lead={result ? `${name}: ${result.passed ? 'held' : 'broken'}${result.total === null ? '' : ` with a Constitution save of ${result.total}`}.` : `${name}: ${check.damage} damage while concentrating on ${check.spell}.`}>
              <ConcentrationHint check={check} name={name} holding={held?.spell === check.spell}
                live={{
                  concentrationMode: mode,
                  rollConSave: () => send({ save: 'roll' }),
                  endConcentration: () => { close(); send({ end: true }); },
                  dismissConcentrationCheck: () => (result ? close() : send({ save: 'dismiss' })),
                }} />
            </FoldingNotice>
          </TableNotice>
        );
      })}
    </>
  );
}
