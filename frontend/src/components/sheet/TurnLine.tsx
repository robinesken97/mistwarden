// Added for Mistwarden on 2026-12-23.
/** The head's turn line, with its menu where the table's socket can mark it, as StandardActions' TurnCard does. */

import { Undo2 } from 'lucide-react';
import HeadTurn from '@/components/sheet-head/HeadTurn';
import type { Turn, TurnSlotId } from '@/components/sheet-head/turnState';
import { useBonusMoves } from '@/components/character/useBonusMoves';
import { DASH_ICON, STEP_ICON, useMoveMenu, useSheetHasSpeed, useSheetStrength } from '@/components/campaign/tokenCard/moveModes';
import type { FlatMenuItem, MenuCommand } from '@/components/ui/menu';
import { useToast } from '@/contexts/ToastContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import type socketClient from '@/services/socket';
import type { CombatantEntry } from '@/types';
import type { TurnEconomy } from '@/types/economy';

export default function TurnLine({ turn, characterId, canAct }: { turn: Turn; characterId: string; canAct: boolean }) {
  const combatant = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.characterId === characterId) : undefined));
  const socket = useOptionalWebSocket()?.socket;
  return canAct && combatant && socket ? <Markable turn={turn} characterId={characterId} combatant={combatant} socket={socket} /> : <HeadTurn turn={turn} />;
}

function Markable({ turn, characterId, combatant, socket }: { turn: Turn; characterId: string; combatant: CombatantEntry; socket: typeof socketClient }) {
  const { showToast } = useToast();
  const { tokenId } = combatant;
  const economy: TurnEconomy = combatant.economy ?? { action: false, bonus: false, reaction: false, movementFt: 0 };
  const moves = useBonusMoves({ characterId, tokenId, economy, socket, say: (problem) => showToast(problem, 'error') });
  const set = (patch: Parameters<typeof socket.setEconomy>[0]['patch']) => void socket.setEconomy({ tokenId, patch }).then((answer) => { if (!answer.ok) showToast(answer.error ?? 'The server refused it', 'error'); });
  const ways = useMoveMenu({ id: tokenId, characterId }, economy.moving, useSheetHasSpeed(characterId), set, useSheetStrength(characterId));
  const command = (id: string, label: string, run: () => void, icon?: MenuCommand['icon']): FlatMenuItem => ({ kind: 'command', id, label, run, icon });
  const menu = (slot: TurnSlotId): FlatMenuItem[] => {
    if (slot === 'movement') {
      const moved = economy.movementFt;
      return [
        command('use', 'Use 5 ft', () => set({ movementFt: moved + 5 }), STEP_ICON),
        ...(moved > 0 ? [command('undo', 'Undo last', () => set({ movementFt: Math.max(0, moved - 5) }), Undo2)] : []),
        economy.dashed
          ? command('dash', 'Take back Dash', () => void moves.undo('dash', { dashed: false }), DASH_ICON)
          : command('dash', 'Dash', () => void moves.take('dash', false), DASH_ICON),
        ...ways,
      ];
    }
    return economy[slot]
      ? [command('undo', 'Undo last', () => moves.tapField(slot, () => set({ [slot]: false })))]
      : [command('use', 'Use', () => moves.tapField(slot, () => set({ [slot]: true })))];
  };
  return <HeadTurn turn={turn} menu={menu} />;
}
