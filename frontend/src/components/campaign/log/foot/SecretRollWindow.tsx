// The window with the result of your own secret roll (sketch leiste-neu, board 4d). It listens for itself, so it opens wherever the roll was made from.
import { useEffect, useState } from 'react';
import { EyeOff } from 'lucide-react';
import type socketClient from '@/services/socket';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import RolledDie from '@/components/ui/RolledDie';
import { rollLine } from '@/components/campaign/log/rollEntry';
import type { DiceRolledEvent } from '@/types';
import { eventsAwaitingApply, eventsInProgress, useCombatEvents } from '@/stores/combatEventsStore';

const CAP = '[text-box:trim-both_cap_alphabetic]';

interface Props {
  socket: Pick<typeof socketClient, 'onDiceRolled' | 'off'> | null;
  userId: string | undefined;
  gm: boolean;
}

export default function SecretRollWindow({ socket, userId, gm }: Props) {
  const [roll, setRoll] = useState<DiceRolledEvent | null>(null);
  const cardUp = useCombatEvents((s) => gm && (eventsAwaitingApply(s).length > 0 || eventsInProgress(s).some((e) => e.targets.some((t) => t.pending))));
  // The window would cover the DM's save card and its Apply; the roll stands in the log.
  if (cardUp && roll) setRoll(null);

  useEffect(() => {
    if (!socket || !userId) return;
    const show = (data: DiceRolledEvent) => {
      if (data.secret && data.userId === userId) setRoll(data);
    };
    socket.onDiceRolled(show);
    return () => socket.off('dice.rolled', show);
  }, [socket, userId]);

  const line = roll && rollLine(roll);
  const close = () => setRoll(null);

  return (
    <Modal
      open={roll !== null}
      onClose={close}
      title="Secret roll"
      icon={EyeOff}
      subtitle={line ? [line.expression, roll.characterName, roll.purpose].filter((p): p is string => !!p) : undefined}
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
