// The window with the result of your own secret roll (sketch leiste-neu, board 4d). It listens for itself, so it opens wherever the roll was made from.
import { useEffect, useState } from 'react';
import { EyeOff } from 'lucide-react';
import type socketClient from '@/services/socket';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import RolledDie from '@/components/ui/RolledDie';
import { notSetCards } from '@/components/campaign/combat/CombatCards';
import { rollLine } from '@/components/campaign/log/rollEntry';
import { tourRuns } from '@/components/campaign/tour/tourSteps';
import type { DiceRolledEvent } from '@/types';
import { isHiddenRoll } from '@/utils/secretRolls';
import { cardKey, eventsAwaitingApply, eventsInProgress, useCombatEvents } from '@/stores/combatEventsStore';
import { useTableCards } from '@/stores/tableCardsStore';

const CAP = '[text-box:trim-both_cap_alphabetic]';

/** The GM's cards with their Apply or their saves that stand: those not put away with Later, in the order shown. */
const standingCards = (s: ReturnType<typeof useCombatEvents.getState>) =>
  [...eventsAwaitingApply(s), ...eventsInProgress(s).filter((e) => e.targets.some((t) => t.pending))].filter((e) => !s.later.has(cardKey(e)));
const cardStands = (s: ReturnType<typeof useCombatEvents.getState>) => standingCards(s).length > 0;

interface Props {
  socket: Pick<typeof socketClient, 'onDiceRolled' | 'off'> | null;
  userId: string | undefined;
  gm: boolean;
  campaignId: string | undefined;
}

export default function SecretRollWindow({ socket, userId, gm, campaignId }: Props) {
  const [roll, setRoll] = useState<DiceRolledEvent | null>(null);
  // The window would cover the DM's save card and its Apply: the roll waits until the card is gone.
  const cardUp = useCombatEvents((s) => gm && cardStands(s));
  // A save the shown card lists has been seen: it does not come back once the card is gone. A queued card's has not.
  const onCard = useCombatEvents((s) => {
    const first = gm && roll ? standingCards(s)[0] : undefined;
    // A "not set" card comes before the saves (GmCombatCards): behind it they have not been seen.
    const behind = first?.stage !== 'resolved' && notSetCards(s).some((e) => !s.later.has(cardKey(e)));
    return !behind && !!first?.targets.some((t) => !!t.roll && t.roll.rollId === roll?.id);
  });
  if (onCard) setRoll(null);

  useEffect(() => {
    if (!socket || !userId) return;
    const show = (data: DiceRolledEvent) => {
      if (data.userId !== userId) return;
      // In the tour no window comes up by itself: the step says what to press, and the log keeps the roll.
      const hidden = isHiddenRoll(data);
      if (hidden && campaignId && tourRuns(campaignId)) return;
      if (hidden) { if (!useTableCards.getState().ownRolls) setRoll(data); }
      // An open roll of one's own since: the one that waited is old news.
      else if (gm && cardStands(useCombatEvents.getState())) setRoll(null);
    };
    socket.onDiceRolled(show);
    return () => socket.off('dice.rolled', show);
  }, [socket, userId, gm, campaignId]);

  const line = roll && rollLine(roll);
  const close = () => setRoll(null);

  return (
    <Modal
      open={roll !== null && !cardUp}
      onClose={close}
      title="Secret roll"
      icon={EyeOff}
      subtitle={line ? [line.expression, roll.realName || roll.characterName, roll.purpose].filter((p): p is string => !!p) : undefined}
      panelClassName="w-full max-w-sm p-u16 border-float-edge bg-surface"
      footer={<Button type="button" variant="soft-accent" className="w-full" onClick={close}>Close</Button>}
    >
      {line && (
        <div className="pt-u8">
          <div className="flex flex-col items-center gap-4">
            {line.terms.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-3 text-xl font-bold text-ink">
                {line.terms.map((term, i) => (
                  <span key={i} className="contents">
                    {i > 0 && <span className={CAP}>{term.negative ? '−' : '+'}</span>}
                    {term.dice.map((die, j) => (
                      // 31 px of ink as the sketch's die, in its 44 px place.
                      <span key={j} className="grid size-11 place-items-center"><RolledDie faces={die.faces} value={die.value} state={die.state} size={40} /></span>
                    ))}
                    {term.bonus !== null && <span className={CAP}>{term.bonus < 0 ? `−${-term.bonus}` : `+${term.bonus}`}</span>}
                  </span>
                ))}
              </div>
            )}
            <p className={`text-[2.5rem] font-bold text-ink ${CAP}`}>{line.total}</p>
            <p className={`text-center text-sm text-balance text-ink ${CAP}`}>
              {gm ? 'Hidden from the players.' : 'Hidden from other players. Your DM can still see it.'}
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
