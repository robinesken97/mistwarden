// Added for Mistwarden on 2027-01-02.
/**
 * The party sneaks: one press asks every character on the map for Stealth, each on its player's secret card, and who hides stands
 * here with the total. The DM's alone, in the Initiative tab and in the DM tools.
 */
import { Users } from 'lucide-react';
import { RingSymbol } from '@/components/common/ChangeList';
import Button from '@/components/ui/Button';
import { RowGroup } from '@/components/ui/Row';
import type socketClient from '@/services/socket';
import { useBeforeFight } from '@/stores/beforeFightStore';
import { useGameStore } from '@/stores/gameStore';
import { TokenType } from '@/types';
import { tooFast } from '@/utils/beforeFight';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { CreatureSymbol, useAsk } from './combat/TableCards';
import { StaticLibraryRow } from './LibraryRow';

export default function PartySneak({ socket, byHand = false }: {
  socket: Pick<typeof socketClient, 'askPartyStealth' | 'stopPartyStealth'>;
  /** The campaign applies nothing by itself (automation standardActions): the travel pace stops nobody. */
  byHand?: boolean;
}) {
  const { hiding, pace } = useBeforeFight();
  const tokens = useGameStore((s) => s.tokens);
  const { busy, ask } = useAsk();
  // A total on a map that is not on this screen has no creature here to name.
  const hidden = hiding.hidden.flatMap(({ tokenId, total }) => (tokens[tokenId] ? [{ token: tokens[tokenId], total }] : []));
  const party = hidden.filter((h) => h.token.type === TokenType.PLAYER);
  const stopped = byHand ? undefined : tooFast(pace);
  return (
    <RowGroup as="div" title="Sneaking" count={hidden.length || undefined} note={stopped ?? 'Every character rolls Stealth. Only you and its player see the total.'}>
      <ul>
        <StaticLibraryRow
          symbol={<RingSymbol><Users /></RingSymbol>} name="The party" parts={[]}
          slots={[{ width: 128, node: party.length > 0
            ? <Button variant="soft" className="w-full px-0!" loading={busy} onClick={() => void ask(socket.stopPartyStealth())}>Stop sneaking</Button>
            : <Button variant="soft" className="w-full px-0!" loading={busy} disabled={!!stopped} onClick={() => void ask(socket.askPartyStealth())}>Sneak</Button> }]}
        />
        {[...party, ...hidden.filter((h) => !party.includes(h))].map(({ token, total }) => (
          <StaticLibraryRow
            key={token.id} symbol={<CreatureSymbol tokenId={token.id} name={tokenDisplayName(token)} />} name={tokenDisplayName(token)} parts={[]}
            slots={[{ width: 128, center: true, node: <span className="text-base leading-5 tabular-nums" aria-label={`Stealth ${total}`}>{total}</span> }]}
          />
        ))}
      </ul>
    </RowGroup>
  );
}
