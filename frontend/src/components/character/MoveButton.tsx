// Added for Mistwarden on 2026-12-22.
/**
 * The one "Use" of a move that has two ways (the turn card, the token card): as the action, or as the bonus action of
 * Cunning Action or Step of the Wind. It opens a menu with what each costs; a way that cannot be taken is grey with why.
 * The last one taken is taken back from the menu's last row.
 */
import { useRef } from 'react';
import { Select } from '@/components/ui/Select';
import type { BonusMove } from '@/utils/bonusMoves';

/** The menu that has just opened takes no press: both taps of a double tap report `detail` 1, so by time. */
const JUST_OPENED_MS = 350;
const CAP = '[text-box:trim-both_cap_alphabetic]';

export default function MoveButton({ name, move, actionOff, bonusOff, back, onTake, className }: {
  /** "Dash". */
  name: string;
  move: BonusMove;
  /** The action way is used. */
  actionOff: boolean;
  /** Why the bonus action way cannot be taken (useBonusMoves `why`), undefined while it can. */
  bonusOff?: string;
  back?: { word: 'Take back' | 'Undo'; run: () => void };
  onTake: (bonus: boolean) => void;
  className?: string;
}) {
  const openedAt = useRef(0);
  const cost = bonusOff ?? (move.ki ? `1 ki, ${move.ki.left} left` : '');
  const values: Record<string, string> = { action: actionOff ? 'Used' : '', bonus: cost };
  return (
    <Select asButton aria-label={`Use ${name}`} display="Use" value="" className={className}
      disabled={actionOff && bonusOff === 'Used' && !back}
      note={move.ki ? 'Step of the Wind also doubles your jump distance.' : undefined}
      optionValue={(way) => values[way] && <span className={CAP}>{values[way]}</span>}
      onClick={() => { openedAt.current = Date.now(); }}
      onChange={() => undefined}
      onPick={(way) => {
        if (Date.now() - openedAt.current < JUST_OPENED_MS) return;
        if (way === 'back') back?.run();
        else onTake(way === 'bonus');
      }}>
      <option value="action" disabled={actionOff}>Action</option>
      <option value="bonus" disabled={!!bonusOff}>Bonus action</option>
      {back && <option value="back" data-action="">{back.word}</option>}
    </Select>
  );
}
