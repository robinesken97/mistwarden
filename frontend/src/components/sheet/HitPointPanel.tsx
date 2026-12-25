// Added for Mistwarden on 2026-12-23.
/**
 * The panel under the head's hit points: one row, number | Damage | Heal | "..." (kleinfragen/frage-1, B, as Party's).
 * Behind "..." stand Half damage, Temporary hit points, Set maximum and, where death save marks are left over (the head
 * shows them only while dying), Death saves. Damage, Heal and the menu's hit points close it; Enter is damage; at 0 hit
 * points a switch says the hit was critical.
 */
import { useState, type FC } from 'react';
import { MoreHorizontal } from 'lucide-react';
import CharacterContextMenu from '@/components/campaign/CharacterContextMenu';
import Button from '@/components/ui/Button';
import type { FlatMenuItem } from '@/components/ui/menu';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { justShown } from '@/components/character-sheets/fifth-edition/components/justShown';
import { wholeNumber } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { clearLastDamageCrit, useLastDamageWasCrit } from '@/utils/critDamage';
import { hpMaxBonus } from '@/utils/rules/effects';
import { DeathMarks } from './states/HeadDown';
import type { SheetCore } from './model/core';
import type { SheetProps } from './types';

const HitPointPanel: FC<{ props: SheetProps; core: SheetCore; open: boolean; onClose: () => void }> = ({ props, core, open, onClose }) =>
  // Mounted only while open: each opening starts empty. The own sheet shown in a form has no hit points to change.
  open && props.live && !core.onOwnPage ? <Panel live={props.live} core={core} name={core.data.characterName || props.character.name} onClose={onClose} /> : null;

export default HitPointPanel;

function Panel({ live, core, name, onClose }: { live: SheetLive; core: SheetCore; name: string; onClose: () => void }) {
  const atZero = !core.form && core.data.hp?.current === 0;
  const saves = core.down !== 'Dying' && (core.data.deathSaves?.successes || core.data.deathSaves?.failures) ? core.data.deathSaves : undefined;
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; button: HTMLButtonElement; byKeyboard: boolean } | null>(null);
  const [showSaves, setShowSaves] = useState(false);
  // What effects add to the stored maximum (Aid: +5): the head shows the sum, so a typed maximum is that sum.
  // Exhaustion's half is left out: a maximum typed meanwhile is the one that comes back when it is over.
  const bonus = core.form ? 0 : hpMaxBonus({ ...core.data, exhaustionLevel: 0 }, core.mods.table);
  // On where the table's last damage roll was a critical hit, until the player says otherwise.
  const rolledCrit = useLastDamageWasCrit();
  const [crit, setCrit] = useState<boolean | null>(null);
  const critical = atZero && (crit ?? rolledCrit);
  const n = wholeNumber(text);
  const half = n === null ? null : Math.floor(n / 2);

  const apply = (kind: 'damage' | 'heal' | 'temp' | 'max', amount: number | null) => {
    if (amount === null || amount < 1) return setError('Enter a whole number, 1 or more.');
    if (kind === 'max') {
      if (amount - bonus < 1) return setError(`The maximum is more than the +${bonus} from effects.`);
      live.setMaxHitPoints(amount - bonus);
    } else live.hitPoints(kind, amount, kind === 'damage' && critical);
    clearLastDamageCrit();
    // What the closing panel uncovers (Stabilize, the death save, a roll) must not take the same finger's next press.
    justShown();
    onClose();
  };

  const command = (id: string, label: string, run: () => void): FlatMenuItem => ({ kind: 'command', id, label, run });
  const items = [
    command('half', half === null ? 'Half damage' : `Half damage ${half}`, () => apply('damage', half)),
    command('temp', 'Temporary hit points', () => apply('temp', n)),
    ...(core.form ? [] : [command('max', 'Set maximum', () => apply('max', n))]),
    ...(saves && !showSaves ? [command('saves', 'Death saves', () => { justShown(); setShowSaves(true); })] : []),
  ];
  const closeMenu = () => {
    if (menu?.byKeyboard) menu.button.focus();
    setMenu(null);
  };

  return (
    // With the menu open, Escape is the menu's.
    <div role="group" aria-label="Change hit points" data-hp-panel="" className="mt-3" onKeyDown={(e) => { if (e.key === 'Escape' && !menu) { e.stopPropagation(); onClose(); } }}>
      <div className="grid grid-cols-[5.5rem_1fr_1fr_2.75rem] gap-2">
        <input autoFocus inputMode="numeric" aria-label="Amount" aria-invalid={!!error} value={text}
          onChange={(e) => { setText(e.target.value); setError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply('damage', n); } }}
          className="h-11 min-w-0 rounded-[10px] border border-ink/20 bg-surface-dark text-center text-base font-bold text-ink focus-visible:outline-2 focus-visible:outline-brand" />
        <Button variant="soft" className="px-1!" disabled={n === null || n < 1} onClick={() => apply('damage', n)}>Damage</Button>
        <Button variant="soft" className="px-1!" disabled={n === null || n < 1} onClick={() => apply('heal', n)}>Heal</Button>
        <Button variant="soft" className="px-0!" aria-label="More for the hit points" title="More for the hit points." aria-haspopup="menu" aria-expanded={!!menu}
          onMouseDown={menu ? (e) => e.stopPropagation() : undefined}
          onClick={(e) => {
            if (menu) return setMenu(null);
            // The menu is 16 rem wide (the sketch's), its right edge on the button's, 4 px under it.
            const at = e.currentTarget.getBoundingClientRect();
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
            setMenu({ x: at.right - 16 * rem, y: at.bottom + 4, button: e.currentTarget, byKeyboard: e.detail === 0 });
          }}>
          <MoreHorizontal className="size-4.5" aria-hidden="true" />
        </Button>
      </div>
      {menu && <CharacterContextMenu x={menu.x} y={menu.y} items={items} title="Hit points" autoFocus={menu.byKeyboard} look="panel" className="w-64!" onClose={closeMenu} />}
      {core.form && <p className="mt-3 text-sm text-ink-muted">{`Damage past 0 goes to ${name}, and the form ends.`}</p>}
      {bonus !== 0 && <p className="mt-3 text-sm text-ink-muted">{`Set maximum counts the ${bonus > 0 ? '+' : ''}${bonus} from effects: type the total.`}</p>}
      {atZero && (
        <div className="mt-3 flex items-center gap-3">
          <p className="min-w-0 flex-1">
            <span className="block text-base leading-5 font-semibold text-ink">Critical hit</span>
            <span className="block text-sm leading-5 text-ink-muted">Two death save failures, not one.</span>
          </p>
          <OnOff label="Critical hit" checked={critical} onChange={setCrit} />
        </div>
      )}
      {saves && showSaves && (
        <div role="group" aria-label="Death saves" className="mt-3">
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-base leading-5 font-semibold text-ink">Death saves</p>
            {live.clearDeathSaves && <Button variant="soft" onClick={live.clearDeathSaves}>Clear</Button>}
          </div>
          <div className="mt-3"><DeathMarks saves={saves} onToggle={live.toggleDeathSave} /></div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
    </div>
  );
}
