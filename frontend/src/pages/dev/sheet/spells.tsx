// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S4 for /dev/sheet (./part.ts): the spell rows that stand in until the Spells tab is built. */

import type { FC } from 'react';
import { ArrowRightFromLine, Clock, Hand, Hourglass, Ruler, ShieldCheck } from 'lucide-react';
import SheetRow, { SheetRowButton } from '@/components/sheet/SheetRow';
import type { TabProps } from '@/components/sheet/types';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import StateIcon from '@/components/ui/StateIcon';
import { cn } from '@/utils/cn';
import type { DevPart } from './part';
import Ring from './ring';

// The second line's symbols are 18 px (R8), a sentence's 14 (sketch .det .el).
const ROW = cn('mr-1 inline size-4.5', ICON_ON_CAPS_18);
const IN_TEXT = 'mr-1.5 inline size-3.5 align-[-0.125rem] [stroke-width:1.6] [&>*]:[vector-effect:non-scaling-stroke]';
const dc = <><ShieldCheck viewBox="3.2 0 17.6 24" className={cn(ROW, 'mr-[0.3125rem] w-[0.825rem]')} aria-hidden="true" />DC 19 <AbilityIcon ability="dexterity" size={18} className={ROW} />DEX</>;
const range = (ft: number) => <><Ruler className={ROW} aria-hidden="true" />{ft} ft</>;
const fire = <DiceTerm groups={[{ expression: '8d6', type: 'fire' }]} size={18} tap={false} />;
const dmg = (count: number) => <><b className="font-bold text-ink">{count}</b><span className="font-medium">d6</span> <DamageTypeIcon type="fire" size={14} className="inline align-[-0.125rem]" /></>;

const cast = <SheetRowButton>Cast</SheetRowButton>;
const Spells: FC<TabProps> = ({ openRow }) => (
  <div>
    <SheetRow symbol={<Ring name="Greater Invisibility" />} tone="helps" title="Greater Invisibility" trailing={cast}
      parts={[<><StateIcon name="concentrating" size={14} className="mr-1 inline align-[-0.125rem]" />Concentration</>, <><ArrowRightFromLine className={ROW} aria-hidden="true" />Touch</>]}
      details={{ text: 'You or a creature you touch becomes invisible until the spell ends.', source: 'SRD 5.1' }} open={openRow.key === 'gi'} onToggle={() => openRow.toggle('gi')} />
    <SheetRow symbol={<Ring name="Fireball" />} tone="harms" title="Fireball" trailing={cast} parts={openRow.key === 'Fireball' ? [fire, dc] : [fire, dc, range(150)]}
      open={openRow.key === 'Fireball'} onToggle={() => openRow.toggle('Fireball')}
      details={{
        school: '3rd-level evocation',
        facts: [
          { icon: <Clock aria-hidden="true" />, label: 'Casting Time', value: '1 action' },
          { icon: <Ruler aria-hidden="true" />, label: 'Range', value: '150 feet' },
          { icon: <Hand aria-hidden="true" />, label: 'Components', value: 'V, S, M (a tiny ball of bat guano and sulfur)' },
          { icon: <Hourglass aria-hidden="true" />, label: 'Duration', value: 'Instantaneous' },
        ],
        text: <>A bright streak flashes from your pointing finger to a point you choose within range and then blossoms with a low roar into an explosion of flame. Each creature in a <span className="whitespace-nowrap"><Ruler className={IN_TEXT} aria-hidden="true" />20-foot-radius</span> sphere centered on that point must make a <span className="whitespace-nowrap"><AbilityIcon ability="dexterity" size={14} className={IN_TEXT} />Dexterity</span> saving throw. A target takes {dmg(8)} fire damage on a failed save, or half as much damage on a successful one. The fire spreads around corners. It ignites flammable objects in the area that aren’t being worn or carried.</>,
        higher: <>When you cast this spell using a spell slot of 4th level or higher, the damage increases by {dmg(1)} for each slot level above 3rd.</>,
        source: 'SRD 5.1',
      }} />
    <SheetRow symbol={<Ring name="Counterspell" />} mark="reaction" title="Counterspell" trailing={cast} parts={[range(60)]} />
    <SheetRow symbol={<Ring name="Ice Storm" />} tone="harms" title="Ice Storm" trailing={cast} parts={[<DiceTerm key="d" groups={[{ expression: '2d8', type: 'bludgeoning' }, { expression: '4d6', type: 'cold' }]} size={18} tap={false} />, dc, range(300)]} />
    <SheetRow symbol={<Ring name="Shield of Faith" />} tone="helps" mark="bonus" title="Shield of Faith" trailing={cast} parts={['+2 AC', 'Concentration']} />
    <SheetRow symbol={<Ring name="Mage Armor" />} title="Mage Armor" trailing={cast} parts={['AC 13 + DEX', range(5)]} dim />
  </div>
);

const part: DevPart = { content: { spells: Spells } };

export default part;
