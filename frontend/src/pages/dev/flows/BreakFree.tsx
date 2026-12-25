// Flow 5: break free. The server stores `escape {dc, ability?}` on the effect (validators/effects.ts) and has no route of
// its own: the page rolls the check and, on a success, ends the effect (effect.end). One entry on the effect row, one
// button among the turn's actions, the result as an ordinary log row.
import { Ellipsis } from 'lucide-react';
import Button from '@/components/ui/Button';
import ActionIcon from '@/components/ui/ActionIcon';
import DcPart from '@/components/ui/DcPart';
import StateIcon from '@/components/ui/StateIcon';
import { RowGroup } from '@/components/ui/Row';
import SheetRow, { SheetRowButton } from '@/components/sheet/SheetRow';
import LogStream from '@/components/campaign/log/LogStream';
import type { LogBlock, LogRow } from '@/components/campaign/log/model';
import type { Token } from '@/types';
import { nothing } from './kit';

/** Actions.tsx BUTTON: not exported there. */
const BUTTON = 'h-11 w-full rounded-[0.625rem] px-3 text-sm font-semibold';
const act = (icon: React.ReactNode, name: string) => (
  <Button type="button" variant="soft" className={BUTTON}>
    <span className="flex items-center gap-2"><span className="flex text-ink-secondary">{icon}</span><span className="[text-box:trim-both_cap_alphabetic]">{name}</span></span>
  </Button>
);

const escapeRow = (key: string, face: number, held: boolean): LogRow => ({
  key, ring: { kind: 'creature', token: { name: 'Maren', type: 'player', disposition: null } as unknown as Token }, name: { text: 'Maren' }, states: [],
  second: [{ kind: 'text', text: 'Escape' }],
  middle: { show: { kind: 'die', die: { faces: 20, value: face }, figure: String(face + 2) }, caption: { text: 'STR check', tone: 'muted' }, mode: null },
  result: { kind: 'word', word: held ? 'Held' : 'Free', tone: held ? 'danger' : 'success', caption: 'DC 10' },
  tint: null,
  details: { kind: 'roll', of: 'roll', roll: { terms: [{ dice: [{ faces: 20, value: face }], bonus: 2, type: null }], total: face + 2, expression: '1d20 + 2', mode: null, reason: null, added: [] }, notes: [] },
});
const LOG: LogBlock[] = [{
  kind: 'group', key: 'g', head: { name: { text: 'Maren' }, ring: { kind: 'creature', token: { name: 'Maren', type: 'player', disposition: null } as unknown as Token }, at: '2026-12-01T20:14:00', dmOnly: false, sum: null },
  entries: [
    { key: 'a', at: '2026-12-01T20:14:00', who: null, dmOnly: false, joined: false, status: null, head: null, rows: [escapeRow('r1', 5, true)] },
    { key: 'b', at: '2026-12-01T20:15:00', who: null, dmOnly: false, joined: false, status: null, head: null, rows: [escapeRow('r2', 14, false)] },
  ],
}];

export default function BreakFree({ state }: { state: string }) {
  return (
    <div className="mx-auto min-h-page w-full max-w-md bg-paper-white px-4 py-4">
      {state === 'turn' && (
        <RowGroup title="Actions">
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">{act(<StateIcon name="restrained" className="size-5" />, 'Escape the net')}</div>
            {act(<ActionIcon name="dash" className="size-5" />, 'Dash')}
            {act(<ActionIcon name="disengage" className="size-5" />, 'Disengage')}
            {act(<ActionIcon name="dodge" className="size-5" />, 'Dodge')}
            {act(<Ellipsis className="size-5" aria-hidden="true" />, 'More')}
          </div>
        </RowGroup>
      )}
      {state === 'log' && <LogStream blocks={LOG} />}
      {state !== 'turn' && state !== 'log' && (
        <RowGroup as="div" title="Conditions">
          <SheetRow tone="harms" title="Restrained" symbol={<StateIcon name="restrained" />} parts={[<DcPart key="dc" dc={10} ability="strength" />, 'Net']}
            trailing={<SheetRowButton onClick={nothing}>Escape</SheetRowButton>} />
          <SheetRow tone="harms" title="Grappled" symbol={<StateIcon name="grappled" />} parts={[<DcPart key="dc" dc={11} />, 'Giant Frog']}
            trailing={<SheetRowButton onClick={nothing}>Escape</SheetRowButton>} />
        </RowGroup>
      )}
    </div>
  );
}
