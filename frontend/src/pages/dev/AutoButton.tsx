// DRAFT (pictures only, 20.12.): /dev/auto-button, the breakdown of a worked-out attack in three places.
//   ?look=today | a | b | c   one variant (default: the grid of all four)   ?open   the breakdown open
// today: the calculator button under the rolls. a: no button; the breakdown stands in the roll menu (RollPanel, as every other number of the sheet).
// b: the name line opens (chevron at its end). c: an info button at the end of the name line opens a popover.
// The attack blocks are the real AttacksList; `autoLook` and `autoOpen` are props that are off in the app.
import { AttacksList, type AutoLook } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { RollPanel } from '@/components/character-sheets/SheetRollPopup';
import { SHEET_COLUMN, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { derivedAttackLines, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const SHEET = {
  level: 5, proficiencyBonus: 3, speed: 30,
  stats: { strength: { score: 16 }, dexterity: { score: 12 } },
  inventory: [{ name: 'Quarterstaff', quantity: 1, equipped: true }],
  attacks: [],
} as unknown as FifthEditionCharacterData;

const params = new URLSearchParams(window.location.search);
const LOOKS = ['today', 'a', 'b', 'c'] as const;
const one = LOOKS.find((l) => l === params.get('look'));
const noop = () => {};
const card = 'rounded-xl border border-ink/12 bg-surface p-4';

function Cell({ look, open }: { look: (typeof LOOKS)[number]; open: boolean }) {
  const derived = sheetDerivedAttacks(SHEET, [null]);
  const staff = derived.find((d) => d.name === 'Quarterstaff');
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h2 className="text-sm text-ink-muted">{look === 'today' ? 'Today: calculator button' : look === 'a' ? 'A: no button, the breakdown in the roll menu' : look === 'b' ? 'B: the name line opens' : 'C: info button and popover'}{open ? ', open' : ', closed'}</h2>
      <div className={`${card} ${SHEET_COLUMN}`}>
        <AttacksList attacks={[]} derived={derived} onRollAttack={noop} onRollDamage={noop} onMakeManual={noop}
          autoLook={look === 'today' ? undefined : (look as AutoLook)} autoOpen={open && look !== 'a'} />
      </div>
      {look === 'a' && open && staff && (
        <div className="w-[min(25rem,100%)] overflow-hidden rounded-lg border border-ink/10 bg-paper shadow-xl">
          <RollPanel expression={`1d20+${staff.attackBonus}`} purpose={`Attack, ${staff.name} +${staff.attackBonus}`} breakdown={derivedAttackLines(staff).join('\n')}
            gameSystem="FIFTH_EDITION" onRoll={noop} onDone={noop} />
        </div>
      )}
    </div>
  );
}

export default function AutoButton() {
  const open = params.has('open');
  return (
    <main className="min-h-page bg-canvas p-4 text-ink" style={sheetAccentVariables(undefined)}>
      <h1 className="mb-4 text-xl font-semibold">Breakdown button (dev draft)</h1>
      {one ? <Cell look={one} open={open} /> : (
        <div className="grid items-start gap-x-6 gap-y-8 min-[1000px]:grid-cols-2">
          {LOOKS.flatMap((look) => [false, true].map((o) => <Cell key={`${look}-${o}`} look={look} open={o} />))}
        </div>
      )}
    </main>
  );
}
