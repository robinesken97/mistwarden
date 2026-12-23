// Added for Mistwarden on 2026-12-23.
/**
 * The panel under the head's hit points (bogen-offen/1-trefferpunkte.png, A): a number, Damage and Heal, then Half and
 * Temp HP. Each closes it; Enter is damage; at 0 hit points a switch says the hit was critical. The second row is a block
 * of its own, so that it can be folded behind "..." later.
 */
import { useState, type FC } from 'react';
import Button from '@/components/ui/Button';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { wholeNumber } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { clearLastDamageCrit, useLastDamageWasCrit } from '@/utils/critDamage';
import type { SheetCore } from './model/core';
import type { SheetProps } from './types';

const ROW = 'mt-2 grid grid-cols-[5.5rem_1fr_1fr] gap-2';

const HitPointPanel: FC<{ props: SheetProps; core: SheetCore; open: boolean; onClose: () => void }> = ({ props, core, open, onClose }) =>
  // Mounted only while open: each opening starts empty.
  open && props.live ? <Panel live={props.live} atZero={!core.form && core.data.hp?.current === 0} onClose={onClose} /> : null;

export default HitPointPanel;

function Panel({ live, atZero, onClose }: { live: SheetLive; atZero: boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(false);
  // On where the table's last damage roll was a critical hit, until the player says otherwise.
  const rolledCrit = useLastDamageWasCrit();
  const [crit, setCrit] = useState<boolean | null>(null);
  const critical = atZero && (crit ?? rolledCrit);
  const n = wholeNumber(text);
  const half = n === null ? null : Math.floor(n / 2);

  const apply = (kind: 'damage' | 'heal' | 'temp', amount: number | null) => {
    if (amount === null || amount < 1) {
      setError(true);
      return;
    }
    live.hitPoints(kind, amount, kind === 'damage' && critical);
    clearLastDamageCrit();
    onClose();
  };

  return (
    <div role="group" aria-label="Change hit points" data-hp-panel="" className="mt-3" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className={`${ROW} mt-0!`}>
        <input autoFocus inputMode="numeric" aria-label="Amount" aria-invalid={error} value={text}
          onChange={(e) => { setText(e.target.value); setError(false); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply('damage', n); } }}
          className="h-11 min-w-0 rounded-[10px] border border-ink/20 bg-surface-dark text-center text-base font-bold text-ink focus-visible:outline-2 focus-visible:outline-brand" />
        <Button variant="soft" onClick={() => apply('damage', n)}>Damage</Button>
        <Button variant="soft" onClick={() => apply('heal', n)}>Heal</Button>
      </div>
      <div className={ROW}>
        <Button variant="soft" className="px-2!" onClick={() => apply('damage', half)}>{half === null ? 'Half' : `Half ${half}`}</Button>
        <Button variant="soft" className="col-span-2" onClick={() => apply('temp', n)}>Temp HP</Button>
      </div>
      {atZero && (
        <div className="mt-3 flex items-center gap-3">
          <p className="min-w-0 flex-1">
            <span className="block text-base leading-5 font-semibold text-ink">Critical hit</span>
            <span className="block text-sm leading-5 text-ink-muted">Two death save failures, not one.</span>
          </p>
          <OnOff label="Critical hit" checked={critical} onChange={setCrit} />
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">Enter a whole number, 1 or more.</p>}
    </div>
  );
}
