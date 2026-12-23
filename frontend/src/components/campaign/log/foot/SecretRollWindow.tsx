// The window with the result of your own secret roll (sketch leiste-neu, board 4d). It listens for itself, so it opens wherever the roll was made from.
import { useEffect, useState } from 'react';
import { EyeOff } from 'lucide-react';
import type socketClient from '@/services/socket';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import RolledDie from '@/components/ui/RolledDie';
import { rollLine } from '@/components/campaign/log/rollEntry';
import type { DiceRolledEvent } from '@/types';

const CAP = '[text-box:trim-both_cap_alphabetic]';

interface Props {
  socket: Pick<typeof socketClient, 'onDiceRolled' | 'off'> | null;
  userId: string | undefined;
  gm: boolean;
}

export default function SecretRollWindow({ socket, userId, gm }: Props) {
  const [roll, setRoll] = useState<DiceRolledEvent | null>(null);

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
      footer={<Button type="button" variant="soft-accent" className="w-full text-sm!" onClick={close}>Close</Button>}
    >
      {line && (
        <div className="-mx-u16 -mt-u8 border-t border-hairline px-u16 pt-u24">
          <div className="flex flex-col items-center gap-4">
            {line.terms.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-3 text-xl font-bold text-ink">
                {line.terms.map((term, i) => (
                  <span key={i} className="contents">
                    {i > 0 && <span className={CAP}>{term.negative ? '−' : '+'}</span>}
                    {term.dice.map((die, j) => <RolledDie key={j} faces={die.faces} value={die.value} state={die.state} size={44} />)}
                    {term.bonus !== null && <span className={CAP}>{term.bonus < 0 ? `−${-term.bonus}` : `+${term.bonus}`}</span>}
                  </span>
                ))}
              </div>
            )}
            <p className={`text-[2.5rem] font-bold text-ink ${CAP}`}>{line.total}</p>
            <p className={`text-center text-sm text-ink ${CAP}`}>
              {gm ? 'Hidden from the players.' : 'Hidden from other players. Your DM can still see it.'}
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
