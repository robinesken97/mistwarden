// Added for Mistwarden on 2027-01-02.
/** The DM rolls Stealth for creatures, or ends their hiding, from the map and from the initiative order; what came of it is said in a message. */
import type socketClient from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import { shownOnCard } from '@/stores/tableCardsStore';
import { asSentence } from '@/utils/format';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

export const HIDE = 'Hide (Stealth)';
export const HIDE_HINT = 'Rolls Stealth against who could notice it.';
export const STOP_HIDING = 'Stop hiding';

type Say = (message: string, type: 'success' | 'error') => void;

export async function hideWithStealth(socket: Pick<typeof socketClient, 'rollStealthGroup'>, tokenIds: string[], say: Say): Promise<void> {
  const nameOf = (tokenId: string) => { const t = useGameStore.getState().tokens[tokenId]; return t ? tokenDisplayName(t) : 'A creature'; };
  // The message says the totals: no "Secret roll" window for each creature on top of it.
  const answer = await shownOnCard(socket.rollStealthGroup(tokenIds));
  if (!answer.ok) return say(asSentence(answer.error), 'error');
  const { rolls } = answer;
  if (rolls.length > 3) say(`${rolls.length} creatures rolled Stealth. The Initiative tab shows their totals.`, 'success');
  else if (rolls.length > 0) say(rolls.map((r) => `${nameOf(r.tokenId)}: Stealth ${r.total}.`).join(' '), 'success');
  for (const f of answer.failed) say(`${nameOf(f.tokenId)}: ${asSentence(f.error)}`, 'error');
}

export async function stopHiding(socket: Pick<typeof socketClient, 'clearStealth'>, tokenIds: string[], say: Say): Promise<void> {
  for (const id of tokenIds) {
    const answer = await socket.clearStealth(id);
    if (!answer.ok) say(asSentence(answer.error), 'error');
  }
}
