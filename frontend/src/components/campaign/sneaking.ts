// Added for Mistwarden on 2027-01-02.
/** The DM rolls Stealth for creatures, or ends their hiding, from the map and from the initiative order; what came of it is said in a message. */
import type socketClient from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import { asSentence } from '@/utils/format';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

export const HIDE = 'Hide with Stealth';
export const STOP_HIDING = 'Stop hiding';

type Say = (message: string, type: 'success' | 'error') => void;

export async function hideWithStealth(socket: Pick<typeof socketClient, 'rollStealthGroup'>, tokenIds: string[], say: Say): Promise<void> {
  const nameOf = (tokenId: string) => { const t = useGameStore.getState().tokens[tokenId]; return t ? tokenDisplayName(t) : 'A creature'; };
  const answer = await socket.rollStealthGroup(tokenIds);
  if (!answer.ok) return say(asSentence(answer.error), 'error');
  if (answer.rolls.length > 0) say(answer.rolls.map((r) => `${nameOf(r.tokenId)}: Stealth ${r.total}.`).join(' '), 'success');
  for (const f of answer.failed) say(`${nameOf(f.tokenId)}: ${asSentence(f.error)}`, 'error');
}

export async function stopHiding(socket: Pick<typeof socketClient, 'clearStealth'>, tokenIds: string[], say: Say): Promise<void> {
  for (const id of tokenIds) {
    const answer = await socket.clearStealth(id);
    if (!answer.ok) say(asSentence(answer.error), 'error');
  }
}
