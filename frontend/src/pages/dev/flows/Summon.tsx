// Flow 4: after a summoning or raising spell, pick how many and which creature, then place them one after the other.
// Server: POST /maps/:id/summons takes all creatures at once (validators/tokens.ts SummonCastSchema), so the squares
// stay on the page until "Done" and "Undo last" costs nothing. Options and highest CR: utils/rules/effects/summons.ts.
import { useState } from 'react';
import { Check, PawPrint, X } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Row, RowGroup } from '@/components/ui/Row';
import { Footer, nothing, ring } from './kit';

const beast = (name: string) => ring(name, 'friendly', 'monster');
const OPTIONS = [['1', '1'], ['2', '2'], ['4', '4'], ['8', '8']] as const;
const MAX_CR: Record<string, string> = { 1: '2', 2: '1', 4: '1/2', 8: '1/4' };
const BEASTS: Record<string, [string, string][]> = {
  1: [['Giant Elk', 'CR 2'], ['Rhinoceros', 'CR 2']],
  2: [['Brown Bear', 'CR 1'], ['Dire Wolf', 'CR 1'], ['Giant Spider', 'CR 1']],
  4: [['Black Bear', 'CR 1/2'], ['Crocodile', 'CR 1/2'], ['Warhorse', 'CR 1/2']],
  8: [['Elk', 'CR 1/4'], ['Giant Badger', 'CR 1/4'], ['Wolf', 'CR 1/4']],
};

export default function Summon({ state }: { state: string }) {
  const [count, setCount] = useState('8');
  const [pick, setPick] = useState('Wolf');
  if (state === 'window') {
    return (
      <Modal open onClose={nothing} title="Conjure Animals" icon={PawPrint} size="sm" phoneSheet fitContent
        footer={<Footer primary={`Place ${count}`} />}>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pb-1.5">
          <ChoiceSegments label="How many" value={count} options={OPTIONS} onChange={(c) => { setCount(c); setPick(BEASTS[c][0][0]); }} />
          <RowGroup title={`Beasts up to CR ${MAX_CR[count]}`}>
            {BEASTS[count].map(([name, line]) => (
              <Row key={name} as="button" type="button" className="w-full text-left" aria-pressed={pick === name} onClick={() => setPick(name)}
                lead={beast(name)} title={name} line={line} trailing={<Check className={pick === name ? 'size-5 text-brand-ink' : 'size-5 invisible'} aria-hidden="true" />} />
            ))}
          </RowGroup>
        </div>
      </Modal>
    );
  }
  const placed = state === 'start' ? 0 : state === 'all' ? 8 : 3;
  return <Table placed={placed} />;
}

/** The squares already chosen, on a stand-in for the map; the bar at the foot is the sketch bogen-final/ablauf.png. */
function Table({ placed }: { placed: number }) {
  const spots = [[2, 2], [3, 2], [4, 2], [2, 3], [4, 3], [2, 4], [3, 4], [4, 4]];
  const all = placed === 8;
  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col bg-surface-dark">
      <div className="relative min-h-0 flex-1 bg-[size:48px_48px] bg-[image:linear-gradient(to_right,color-mix(in_srgb,var(--color-ink)_8%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_srgb,var(--color-ink)_8%,transparent)_1px,transparent_1px)]">
        <span className="absolute" style={{ left: 3 * 48 + 4, top: 3 * 48 + 4 }}>{ring('Maren')}</span>
        {spots.slice(0, placed).map(([x, y]) => <span key={`${x}-${y}`} className="absolute" style={{ left: x * 48 + 4, top: y * 48 + 4 }}>{beast('Wolf')}</span>)}
      </div>
      <div className="flex flex-col gap-3 border-t border-hairline bg-paper-white p-4">
        <Row lead={beast('Wolf')} title="Wolf"
          line={all ? '8 of 8 placed.' : `${placed} of 8 placed. Click a square.`}
          trailing={<IconButton ghost icon={X} label="Place none" onClick={nothing} />} />
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="soft" disabled={placed === 0}>Undo last</Button>
          <Button type="button" variant={all ? 'soft-accent' : 'soft'} disabled={placed === 0}>Done</Button>
        </div>
      </div>
    </div>
  );
}
