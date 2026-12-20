// Added for Mistwarden on 2026-12-20.
// ============================================
// What /dev/weapon-attack adds to the app's own parts, as proposals: the target line of the sheet's attack block (step 1 and 2 A), the pick
// on the map (2 B), and the damage question after a hit (5 B). Nothing here is wired to a server.
// ============================================

import { useState, type ReactNode } from 'react';
import { Crosshair, Sword } from 'lucide-react';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import Button from '@/components/ui/Button';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { DieIcon } from '@/components/ui/DieButton';
import { What, Who } from '@/components/ui/FeedLine';
import { PanelHeader } from '@/components/ui/PanelHeader';
import PromptCard from '@/components/ui/PromptCard';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import StateIcon from '@/components/ui/StateIcon';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { damageRiderOptions } from '@/utils/featureBlocks';
import { Dist, Parts, TokenRing } from '../targetPick/parts';
import { BRANN, type Candidate } from './data';

const GREY = '#8d8b96';

/** The line under "Actions": whom the attacks go against, or that they go against nobody. */
export function TargetLine({ target, onChoose }: { target: Candidate | null; onChoose?: () => void }) {
  const prone = target?.token.conditions?.includes('Prone');
  const parts: ReactNode[] = !target ? ['Attacks roll freely.'] : [
    <Dist key="d" ft={target.feet} />,
    target.cover,
    prone && <span key="p" className="whitespace-nowrap"><StateIcon name="prone" size={14} className="mr-1 inline-block [vertical-align:calc(.5cap-7px)]" />Prone: advantage</span>,
  ];
  return (
    <div data-target-line="" className="mb-3">
      <RowGroup as="div" headAs="h4" title="Target">
        <Row
          lead={target ? <TokenRing token={target.token} /> : <SymbolDisc ring={GREY} className="size-10"><Crosshair aria-hidden="true" className="size-5" /></SymbolDisc>}
          title={target ? target.token.name : 'No target'} line={<Parts parts={parts} />}
          trailing={<Button variant="soft" onClick={onChoose} className="w-24">{target ? 'Change' : 'Choose'}</Button>}
        />
      </RowGroup>
    </div>
  );
}

/** Step 2 B: whom the weapon reaches. Choosing attacks at once, so there is Cancel alone. */
export function PickPanel({ weapon, list, normal, long, onAttack }: { weapon: string; list: readonly Candidate[]; normal: number; long: number; onAttack?: (id: string) => void }) {
  const row = (c: Candidate) => (
    <Row key={c.token.id} role="listitem" lead={<TokenRing token={c.token} />} title={c.token.name} off={!!c.blocked}
      line={<Parts parts={[c.blocked, <Dist key="d" ft={c.feet} />, !c.blocked && c.cover]} />}
      trailing={c.blocked ? undefined : <Button variant="soft" className="w-24" aria-label={`Attack ${c.token.name}`} onClick={() => onAttack?.(c.token.id)}>Attack</Button>} />
  );
  const near = list.filter((c) => !c.blocked && !c.long);
  const far = list.filter((c) => !c.blocked && c.long);
  const out = list.filter((c) => c.blocked);
  return (
    <section aria-label={`${weapon}, choose a target`} className="flex min-h-0 flex-1 flex-col" data-card="pick">
      <PanelHeader icon={Sword} title={weapon} subtitle="Choose a target" />
      <div className="min-h-0 overflow-y-auto px-4 pb-4 pt-4" data-scroll="pick">
        <div role="list">
          <RowGroup title="Within range" count={near.length} note={<>Up to <Dist ft={normal} />. Tap a creature here or on the map.</>}>{near.map(row)}</RowGroup>
          <RowGroup title="Long range" count={far.length} note={<>Up to <Dist ft={long} />, with disadvantage.</>}>{far.map(row)}</RowGroup>
          <RowGroup title="Cannot be chosen" count={out.length}>{out.map(row)}</RowGroup>
        </div>
      </div>
      <div className="mt-auto flex shrink-0 flex-col px-4 pb-4 pt-4"><Button variant="soft">Cancel</Button></div>
    </section>
  );
}

/** Step 5 B: the hit stands, the damage is asked for, with what the sheet can add to it (featureBlocks.ts damageRiderOptions). */
export function DamageQuestion() {
  const [smite, setSmite] = useState(false);
  const rider = damageRiderOptions(BRANN.data as FifthEditionCharacterData)[0];
  const dice = rider && 'expression' in rider.damage ? rider.damage.expression.slice(1) : null;
  return (
    <PromptCard
      title="Hit" icon={Sword} leadAir
      lead={<><Who>Brann</Who> hits <What>Goblin Boss</What> with <What>Longsword</What></>}
      note={<>The weapon deals 1d8+3 <DamageTypeIcon type="slashing" size={14} className="inline-block [vertical-align:calc(.5cap-7px)]" /> slashing.</>}
      row={rider && (
        <StaticLibraryRow
          symbol={<SymbolDisc ring={GREY} className="size-10"><DamageTypeIcon type="radiant" size={20} /></SymbolDisc>}
          name={<span className="flex items-center gap-1.5"><DieIcon face={8} size={20} label={dice ?? ''} className="-my-1" /><span className="[text-box:trim-both_cap_alphabetic]">{rider.name}</span></span>}
          parts={[dice, 'Radiant', `Spends a ${rider.slotLevel === 1 ? '1st' : '2nd'}-level slot`]}
          slots={[{ width: 44, node: <OnOff label={rider.name} checked={smite} onChange={setSmite} /> }]}
        />
      )}
      primary={{ label: 'Roll damage', onClick: () => undefined }}
      secondary={{ label: 'Later', onClick: () => undefined }}
      className="mx-auto w-full max-w-[28rem] min-[1024px]:mr-0"
    />
  );
}
