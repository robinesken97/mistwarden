// Added for Mistwarden on 2027-01-02.
/**
 * The party sneaks: one press asks every character on the map for Stealth, each on its player's secret card, and who hides stands
 * here with the total. Other creatures that hide follow, by disposition as in the other lists. The DM's alone, in the Initiative tab and in the DM tools.
 */
import { Users } from 'lucide-react';
import { RingSymbol } from '@/components/common/ChangeList';
import Button from '@/components/ui/Button';
import { RowGroup } from '@/components/ui/Row';
import type socketClient from '@/services/socket';
import { useBeforeFight } from '@/stores/beforeFightStore';
import { useToast } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { TokenType, type Token } from '@/types';
import { tooFast } from '@/utils/beforeFight';
import { tokenKind } from '@/utils/tokenColours';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { CreatureSymbol, useAsk } from './combat/TableCards';
import { StaticLibraryRow } from './LibraryRow';
import { STOP_HIDING, stopHiding } from './sneaking';

const OTHERS = [['friendly', 'Friendly'], ['neutral', 'Neutral'], ['hostile', 'Hostile']] as const;
/** The button's slot, one width for every row. */
const PRESS = 128;

export default function PartySneak({ socket, byHand = false }: {
  socket: Pick<typeof socketClient, 'askPartyStealth' | 'stopPartyStealth' | 'clearStealth'>;
  /** The campaign applies nothing by itself (automation standardActions): the travel pace stops nobody. */
  byHand?: boolean;
}) {
  const { hiding, pace } = useBeforeFight();
  const tokens = useGameStore((s) => s.tokens);
  const { busy, ask } = useAsk();
  const { showToast } = useToast();
  // A total on a map that is not on this screen has no creature here to name.
  const hidden = hiding.hidden.flatMap(({ tokenId, total }) => (tokens[tokenId] ? [{ token: tokens[tokenId], total }] : []));
  const party = hidden.filter((h) => h.token.type === TokenType.PLAYER);
  const stopped = byHand ? undefined : tooFast(pace);
  const others = OTHERS.flatMap(([kind, title]) => {
    const those = hidden.filter((h) => !party.includes(h) && (tokenKind(h.token.type, h.token.disposition) === kind || (kind === 'neutral' && tokenKind(h.token.type, h.token.disposition) === 'object')));
    return those.length > 0 ? [{ title, those }] : [];
  });
  const rows = (those: ReadonlyArray<{ token: Token; total: number }>) => those.map(({ token, total }) => {
    const name = tokenDisplayName(token);
    return (
      <StaticLibraryRow
        key={token.id} symbol={<CreatureSymbol tokenId={token.id} name={name} />} name={name} parts={[]}
        slots={[
          { width: 28, center: true, node: <span className="text-base leading-5 tabular-nums" aria-label={`Stealth ${total}`}>{total}</span> },
          { width: PRESS, node: <Button variant="soft" className="w-full px-0!" aria-label={`${STOP_HIDING}: ${name}`} disabled={busy} onClick={() => void stopHiding(socket, [token.id], showToast)}>{STOP_HIDING}</Button> },
        ]}
      />
    );
  });
  return (<>
    <RowGroup as="div" title="Sneaking" count={party.length || undefined} note={stopped ?? 'Each player rolls Stealth for their character. Only that player and you see the total.'}>
      <ul>
        <StaticLibraryRow
          symbol={<RingSymbol><Users /></RingSymbol>} name="The party" parts={[]}
          slots={[{ width: PRESS, node: party.length > 0
            ? <Button variant="soft" className="w-full px-0!" loading={busy} onClick={() => void ask(socket.stopPartyStealth())}>Stop sneaking</Button>
            : <Button variant="soft" className="w-full px-0!" loading={busy} disabled={!!stopped} onClick={() => void ask(socket.askPartyStealth())}>Sneak</Button> }]}
        />
        {rows(party)}
      </ul>
    </RowGroup>
    {others.map(({ title, those }, i) => (
      <RowGroup key={title} as="div" title={title} count={those.length} note={i === 0 ? 'Hiding. You rolled Stealth for them, and only you see the totals.' : undefined}>
        <ul>{rows(those)}</ul>
      </RowGroup>
    ))}
  </>);
}
