// Added for Mistwarden on 2026-12-25.
// The token card's actions: what a summoned creature can do, for the player who controls it (utils/tokenMask.ts
// `statActions`; no stat block is sent to them). The rows are the creature block's own (map/creature/BlockTab.tsx).

import type { NpcStatBlock } from '@/types';
import BlockTab from '../map/creature/BlockTab';
import type { TokenCardSlotProps } from './slotProps';

const NONE = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

export default function ActionsSlot({ token, interactive, onRoll }: TokenCardSlotProps) {
  if (!interactive || !onRoll || !token.statActions?.length) return null;
  const of = (kind: string) => token.statActions!.filter((a) => a.kind === kind);
  const statBlock: NpcStatBlock = { ac: 0, speed: '', abilities: NONE, actions: of('action'), bonusActions: of('bonus'), reactions: of('reaction') };
  return <div className="empty:hidden"><BlockTab statBlock={statBlock} onRoll={onRoll} /></div>;
}
