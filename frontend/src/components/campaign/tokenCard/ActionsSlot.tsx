// Added for Mistwarden on 2026-12-25.
// The token card's actions: what a summoned creature can do, for the player who controls it (utils/tokenMask.ts
// `statActions`; no stat block is sent to them). The rows are the creature block's own (map/creature/BlockTab.tsx).

import type { NpcStatBlock } from '@/types';
import { Hint } from '@/components/ui/Block';
import BlockTab from '../map/creature/BlockTab';
import { CreatureFoot } from '../map/creature/CreatureBar';
import { useCreatureAim } from '../map/creature/useCreatureAim';
import type { TokenCardSlotProps } from './slotProps';

const NONE = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

type Props = Pick<TokenCardSlotProps, 'token'> & { onRoll: NonNullable<TokenCardSlotProps['onRoll']> };

function Actions({ token, onRoll }: Props) {
  const aim = useCreatureAim(token.id);
  const of = (kind: string) => token.statActions!.filter((a) => a.kind === kind);
  const statBlock: NpcStatBlock = { ac: 0, speed: '', abilities: NONE, actions: of('action'), bonusActions: of('bonus'), reactions: of('reaction') };
  return (
    <div className="empty:hidden">
      {token.onCommand && <Hint className="mb-3">It moves, dodges and reacts by itself. Anything else takes its owner&apos;s bonus action.</Hint>}
      <BlockTab statBlock={statBlock} onRoll={onRoll} aim={aim} />
      <CreatureFoot tokenId={token.id} />
    </div>
  );
}

export default function ActionsSlot({ token, interactive, onRoll }: TokenCardSlotProps) {
  // The table is read (useCreatureAim) only for a card that has actions.
  if (!interactive || !onRoll || !token.statActions?.length) return null;
  return <Actions token={token} onRoll={onRoll} />;
}
