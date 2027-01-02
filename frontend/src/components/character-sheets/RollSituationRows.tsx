// Added for Mistwarden on 2026-12-14.
// ============================================
// The Situation rows of a roll (approved mock ctx 4 and 12): what the app
// cannot see, told by the table with a switch. Library rows: a 40 px grey
// ring with the condition's symbol, the name, one meta line saying what it
// does, the switch in a 44 px slot. The sheet's roll popup and the campaign's
// roll picker both draw them, so the two never drift apart.
// ============================================

import type { ReactNode } from 'react';
import { Dices } from 'lucide-react';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { OnOff } from '@/components/ui/SettingsBlocks';
import StateIcon from '@/components/ui/StateIcon';
import { nameSymbol } from '@/components/ui/nameSymbol';
import { situationWords, type SituationOffer } from '@/utils/rules/effects/evaluate';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import type { RollSituation } from '@/utils/rules/fifthEdition';
import { KIND_RING } from '@/utils/spellKinds';

/** The mock's grey ring (`.r-gry`): a situation is told by the table, the condition is not in force on the roller's row. */
const GREY_RING = KIND_RING.plain;

type Prone = NonNullable<RollSituation['targetProne']>;

export interface RollSituationRowsProps {
  value: RollSituation;
  onChange: (next: RollSituation) => void;
  /** Offers "Fear source in sight": the roller is frightened. */
  frightened: boolean;
  /** Offers the prone target rows: the roll is an attack. */
  attack: boolean;
  /** Offers "In direct sunlight": a feature of the roller's waits on it (Sunlight Sensitivity-style). */
  sunlight?: boolean;
  /** What the roller's features do in a situation the app cannot know (rules/effects/evaluate.ts situationOffers): a switch each. */
  offers?: readonly SituationOffer[];
  /** The prone row the app switched on from the chosen target: its meta line says so. */
  setByApp?: Prone;
  /** More rows of the same list, after these (the sheet's Inspiration). */
  children?: ReactNode;
}

/** One row: symbol, name, what it does, the switch. */
export function SituationRow({ icon, ring = GREY_RING, name, meta, on, onChange }: { icon: ReactNode; ring?: string; name: string; /** One part, or whole parts with hairlines between them. */ meta: string | string[]; on: boolean; onChange: (next: boolean) => void }) {
  return (
    <StaticLibraryRow
      symbol={<SymbolDisc ring={ring} className="size-10">{icon}</SymbolDisc>}
      name={name}
      parts={typeof meta === 'string' ? [meta] : meta}
      slots={[{ width: 44, node: <OnOff label={name} checked={on} onChange={onChange} /> }]}
    />
  );
}

const symbol = (name: StateIconName) => <StateIcon name={name} size={20} />;

export default function RollSituationRows({ value, onChange, frightened, attack, sunlight = false, offers = [], setByApp, children }: RollSituationRowsProps) {
  const sunlit = !!value.context?.includes('inSunlight');
  const prone = (at: Prone, name: string, meta: string) => (
    <SituationRow
      key={at}
      icon={symbol('prone')}
      name={name}
      meta={setByApp === at && value.targetProne === at ? 'Set by the app' : meta}
      on={value.targetProne === at}
      // The two are one choice: switching one on switches the other off.
      onChange={(on) => onChange({ ...value, targetProne: on ? at : undefined })}
    />
  );
  return (
    <ul aria-label="Situation">
      {frightened && (
        <SituationRow icon={symbol('frightened')} name="Fear source in sight" meta="Disadvantage" on={!!value.fearSourceInSight}
          onChange={(on) => onChange({ ...value, fearSourceInSight: on })} />
      )}
      {sunlight && (
        <SituationRow icon={symbol('sun')} name="In direct sunlight" meta="Your features' sunlight rules count" on={sunlit}
          onChange={(on) => onChange({ ...value, context: on ? [...(value.context ?? []).filter((t) => t !== 'inSunlight'), 'inSunlight'] : (value.context ?? []).filter((t) => t !== 'inSunlight') })} />
      )}
      {offers.map((o) => (
        <SituationRow key={o.key} icon={nameSymbol(o.name, { size: 20 }) ?? <Dices aria-hidden="true" className="size-5" />} name={o.name} meta={`${situationWords(o)}, only ${o.text}`} on={!!value.told?.includes(o.key)}
          onChange={(on) => onChange({ ...value, told: [...(value.told ?? []).filter((k) => k !== o.key), ...(on ? [o.key] : [])] })} />
      ))}
      {attack && prone('within5ft', 'Prone target within 5 ft', 'Melee: advantage')}
      {attack && prone('farther', 'Prone target farther', 'Ranged: disadvantage')}
      {children}
    </ul>
  );
}
