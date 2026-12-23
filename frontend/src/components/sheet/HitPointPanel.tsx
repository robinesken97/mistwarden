// Added for Mistwarden on 2026-12-23.
/**
 * The panel under the head's hit points (bogen-offen/1-trefferpunkte.png, A): a number, Damage and Heal, then Half,
 * Temp HP and Set max. Each closes it; Enter is damage; at 0 hit points a switch says the hit was critical. The second row
 * is a block of its own, so that it can be folded behind "..." later. Death save marks that are left over (the head shows
 * them only while dying) are corrected here.
 */
import { useState, type FC } from 'react';
import Button from '@/components/ui/Button';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { justShown } from '@/components/character-sheets/fifth-edition/components/justShown';
import { wholeNumber } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { clearLastDamageCrit, useLastDamageWasCrit } from '@/utils/critDamage';
import { DeathMarks } from './states/HeadDown';
import type { SheetCore } from './model/core';
import type { SheetProps } from './types';

const ROW = 'mt-2 grid grid-cols-[5.5rem_1fr_1fr] gap-2';

const HitPointPanel: FC<{ props: SheetProps; core: SheetCore; open: boolean; onClose: () => void }> = ({ props, core, open, onClose }) =>
  // Mounted only while open: each opening starts empty. The own sheet shown in a form has no hit points to change.
  open && props.live && !core.onOwnPage ? <Panel live={props.live} core={core} name={core.data.characterName || props.character.name} onClose={onClose} /> : null;

export default HitPointPanel;

function Panel({ live, core, name, onClose }: { live: SheetLive; core: SheetCore; name: string; onClose: () => void }) {
  const atZero = !core.form && core.data.hp?.current === 0;
  const saves = core.down !== 'Dying' && (core.data.deathSaves?.successes || core.data.deathSaves?.failures) ? core.data.deathSaves : undefined;
  const [text, setText] = useState('');
  const [error, setError] = useState(false);
  // On where the table's last damage roll was a critical hit, until the player says otherwise.
  const rolledCrit = useLastDamageWasCrit();
  const [crit, setCrit] = useState<boolean | null>(null);
  const critical = atZero && (crit ?? rolledCrit);
  const n = wholeNumber(text);
  const half = n === null ? null : Math.floor(n / 2);

  const apply = (kind: 'damage' | 'heal' | 'temp' | 'max', amount: number | null) => {
    if (amount === null || amount < 1) {
      setError(true);
      return;
    }
    if (kind === 'max') live.setMaxHitPoints(amount);
    else live.hitPoints(kind, amount, kind === 'damage' && critical);
    clearLastDamageCrit();
    // What the closing panel uncovers (Stabilize, the death save) must not take the same finger's next press.
    justShown();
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
        <Button variant="soft" className={core.form ? 'col-span-2' : 'px-2!'} onClick={() => apply('temp', n)}>Temp HP</Button>
        {!core.form && <Button variant="soft" className="px-2!" onClick={() => apply('max', n)}>Set max</Button>}
      </div>
      {core.form && <p className="mt-3 text-sm text-ink-muted">{`Damage past 0 goes to ${name}, and the form ends.`}</p>}
      {atZero && (
        <div className="mt-3 flex items-center gap-3">
          <p className="min-w-0 flex-1">
            <span className="block text-base leading-5 font-semibold text-ink">Critical hit</span>
            <span className="block text-sm leading-5 text-ink-muted">Two death save failures, not one.</span>
          </p>
          <OnOff label="Critical hit" checked={critical} onChange={setCrit} />
        </div>
      )}
      {saves && (
        <div role="group" aria-label="Death saves" className="mt-3">
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-base leading-5 font-semibold text-ink">Death saves</p>
            {live.clearDeathSaves && <Button variant="soft" onClick={live.clearDeathSaves}>Clear</Button>}
          </div>
          <div className="mt-3"><DeathMarks saves={saves} onToggle={live.toggleDeathSave} /></div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">Enter a whole number, 1 or more.</p>}
    </div>
  );
}
