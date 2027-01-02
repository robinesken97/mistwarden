// Added for Mistwarden on 2027-01-02.
/** Who is on watch in a long rest, asked in the Pass time window: how many turns the night has, and who is awake in each. Nothing chosen: everybody sleeps. */

import { GHOST_IN_ROW, Select } from '@/components/ui/Input';
import { RowGroup } from '@/components/ui/Row';
import { SettingsRow } from '@/components/ui/SettingsBlocks';
import TogglePill from '@/components/ui/TogglePill';
import type { RestNightEvent } from '@/types/beforeFight';
import { clock } from '@/utils/beforeFight';

/** The server takes as many (backend validators/effects.ts WATCH_TURNS_MAX). */
const MOST = 8;

/** The turns as the server takes them; none where nobody is on watch in any. */
export const watchSent = (watch: string[][]): string[][] => (watch.some((turn) => turn.length > 0) ? watch : []);

export default function NightWatch({ minutes, canWatch, watch, onWatch }: { /** How long the rest takes. */ minutes: number; canWatch: RestNightEvent['canWatch']; watch: string[][]; onWatch: (watch: string[][]) => void }) {
  const toggle = (turn: number, id: string) => onWatch(watch.map((on, i) => (i !== turn ? on : on.includes(id) ? on.filter((one) => one !== id) : [...on, id])));
  return (
    <RowGroup title="Night watch" note="Who is asleep notices nothing. An encounter in the night surprises them.">
      <SettingsRow label="Watches" hint={watch.length === 0 ? 'Everybody sleeps.' : `Each lasts ${clock(minutes / watch.length)}.`}>
        <Select className={GHOST_IN_ROW} aria-label="Watches" value={watch.length} onChange={(e) => onWatch(Array.from({ length: Number(e.target.value) }, (_, i) => watch[i] ?? []))}>
          {Array.from({ length: MOST + 1 }, (_, n) => <option key={n} value={n}>{n || 'None'}</option>)}
        </Select>
      </SettingsRow>
      {watch.map((on, turn) => (
        <SettingsRow key={turn} label={`Watch ${turn + 1}`} hint={on.length === 0 ? 'Everybody sleeps.' : turn === 0 ? 'From the start.' : `After ${clock((minutes / watch.length) * turn)}.`} stacked>
          <span role="group" aria-label={`Awake in watch ${turn + 1}`} className="flex flex-wrap gap-1.5">
            {canWatch.map((c) => <TogglePill key={c.characterId} on={on.includes(c.characterId)} onToggle={() => toggle(turn, c.characterId)}>{c.name}</TogglePill>)}
          </span>
        </SettingsRow>
      ))}
    </RowGroup>
  );
}
