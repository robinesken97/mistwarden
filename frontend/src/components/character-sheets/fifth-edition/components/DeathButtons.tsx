// Added for Mistwarden on 2026-12-22.
/**
 * Under the Death Saves block, for the owner and the GM (useDeathActions): Stabilize while dying; Revive when dead, which
 * opens the four SRD revival spells with what each gives back and the penalty it leaves.
 */
import { useState } from 'react';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { isDead, isDying, type DeathActions } from '@/components/character/useDeathActions';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { spellSymbol } from '@/utils/libraryRowContent';
import { revival } from '@/utils/rules/effects';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';

const SPELLS = ['Revivify', 'Raise Dead', 'Resurrection', 'True Resurrection'];

export default function DeathButtons({ sheet, actions }: { sheet: Sheet; actions: DeathActions }) {
  const [open, setOpen] = useState(false);
  const dead = isDead(sheet);
  if (!dead && !isDying(sheet)) return null;
  return (
    <div className="mt-3 flex flex-col">
      {dead
        ? <Button variant="soft" aria-expanded={open} onClick={() => setOpen(!open)}>Revive</Button>
        : <Button variant="soft" onClick={actions.stabilize}>Stabilize</Button>}
      {dead && open && (
        <>
          <ul aria-label="Revival spells" className="mt-3">
            {SPELLS.map((name) => {
              const r = revival(name)!;
              return (
                <StaticLibraryRow
                  key={name}
                  symbol={<SymbolDisc {...spellSymbol({ name, school: 'necromancy' })} className="size-10" />}
                  name={name}
                  parts={[r.hp === 'full' ? 'All hit points' : '1 hit point', r.penalty ? `-${r.penalty} to attacks, saves, checks` : 'No penalty', `Dead ${r.within}`]}
                  slots={[{ width: 80, node: <Button variant="soft" aria-label={`Revive with ${name}`} onClick={() => actions.revive(name)} className="w-full">Use</Button> }]}
                />
              );
            })}
          </ul>
          <Hint className="mt-3">A penalty falls by 1 after each long rest.</Hint>
        </>
      )}
    </div>
  );
}
