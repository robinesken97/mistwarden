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
import { concentrationCheckOf } from '@/components/character/useConcentrationSave';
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
  /** The last save's result of each creature, until it is closed or it concentrates anew. `of`: when the one it was for began. */
  const [results, setResults] = useState<Record<string, ConcentrationCheck & { of?: string }>>({});

  useEffect(() => {
    const said = (event: ConcentrationResultEvent | CreatureConcentrationResultEvent) => {
      if (event.characterId !== undefined) return;
      const { tokenId, spell, dc, damage, total, passed } = event;
      // A failure left to the GM to end stands on the token, not only on this page.
      if (!passed && event.ended === false) { setResults(({ [tokenId]: _open, ...rest }) => rest); return; }
      const of = useGameStore.getState().tokens[tokenId]?.creatureState?.concentration?.startedAt;
      setResults((now) => ({ ...now, [tokenId]: { spell, dc, damage, result: { total, passed }, of } }));
    };
    socket.on('concentration.result', said);
    return () => { socket.off('concentration.result', said); };
  }, [socket]);

  // A result whose End would end a later spell goes for good.
  const stale = Object.keys(results).filter((id) => {
    const held = tokens[id]?.creatureState?.concentration;
    return held && held.startedAt !== results[id].of;
  });
  if (stale.length > 0) setResults((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !stale.includes(id))));

  if (!mapId) return null;
  return (
    <>
      {Object.values(tokens).map((token) => {
        const held = token.creatureState?.concentration;
        const open = concentrationCheckOf(held);
        const offered = !!open?.result;
        const check: ConcentrationCheck | null = offered ? open : results[token.id] ?? open;
        if (!check) return null;
        const name = tokenDisplayName(token);
        const close = () => setResults(({ [token.id]: _closed, ...rest }) => rest);
        const send = (concentration: { end: true } | { save: 'roll' | 'dismiss'; offer?: true }) => void socket.updateCreature({ mapId, tokenId: token.id, concentration });
        const { result } = check;
        return (
          <TableNotice key={token.id} data-concentration-notice>
            <FoldingNotice title="Concentration" icon={<StateIcon name="concentrating" size={20} />} danger
              lead={result ? `${name}: ${result.passed ? 'held' : 'broken'}${result.total === null ? '' : ` with a Constitution save of ${result.total}`}.` : `${name}: ${check.damage} damage while concentrating on ${check.spell}.`}>
              <ConcentrationHint check={check} name={name} holding={held?.spell === check.spell}
                live={{
                  concentrationMode: mode,
                  rollConSave: offered ? undefined : () => send({ save: 'roll' }),
                  endConcentration: () => { close(); send({ end: true }); },
                  dismissConcentrationCheck: () => (result && !offered ? close() : send({ save: 'dismiss', ...(offered && { offer: true as const }) })),
                }} />
            </FoldingNotice>
          </TableNotice>
        );
      })}
    </>
  );
}
