// Added for Mistwarden on 2027-01-02.
/** Who is on watch in a long rest, asked in the Pass time window: how many turns the night has, and who is awake in each. Nothing chosen: everybody sleeps. */

import { useQuery } from '@tanstack/react-query';
import { GHOST_IN_ROW, Select } from '@/components/ui/Input';
import { RowGroup } from '@/components/ui/Row';
import { SettingsRow } from '@/components/ui/SettingsBlocks';
import TogglePill from '@/components/ui/TogglePill';
import api from '@/services/api';
import type { RestNightEvent } from '@/types/beforeFight';
import { clock } from '@/utils/beforeFight';

/** The server takes as many (backend validators/effects.ts WATCH_TURNS_MAX). */
const MOST = 8;
/** The random table the server rolls as time passes, by its name (backend services/timePassing.ts ENCOUNTER_TABLE_NAME). */
const ENCOUNTERS = 'Random encounters';

/** The turns as the server takes them; none where nobody is on watch in any. */
export const watchSent = (watch: string[][]): string[][] => (watch.some((turn) => turn.length > 0) ? watch : []);

export default function NightWatch({ campaignId, minutes, canWatch, watch, onWatch }: { campaignId: string; /** How long the rest takes. */ minutes: number; canWatch: RestNightEvent['canWatch']; watch: string[][]; onWatch: (watch: string[][]) => void }) {
  const toggle = (turn: number, id: string) => onWatch(watch.map((on, i) => (i !== turn ? on : on.includes(id) ? on.filter((one) => one !== id) : [...on, id])));
  const tables = useQuery({ queryKey: ['campaign-tables', campaignId], queryFn: () => api.listCampaignTables(campaignId) });
  const rolled = tables.data?.some((t) => t.name.trim().toLowerCase() === ENCOUNTERS.toLowerCase());
  return (
    <RowGroup title="Night watch" note={`Whoever is asleep notices nothing. An encounter in the night surprises them.${rolled ? ` Your table "${ENCOUNTERS}" is rolled every 4 hours: an encounter on it breaks the rest off.` : ''}`}>
      <SettingsRow label="Watches" hint={watch.length === 0 ? 'Nobody is on watch. Everybody sleeps.' : `Each lasts ${clock(minutes / watch.length)}.`}>
        <Select className={GHOST_IN_ROW} aria-label="Watches" value={watch.length} onChange={(e) => onWatch(Array.from({ length: Number(e.target.value) }, (_, i) => watch[i] ?? []))}>
          {Array.from({ length: MOST + 1 }, (_, n) => <option key={n} value={n}>{n === 0 ? 'None' : n === 1 ? '1 watch' : `${n} watches`}</option>)}
        </Select>
      </SettingsRow>
      {watch.map((on, turn) => (
        <SettingsRow key={turn} label={`Watch ${turn + 1}`} hint={on.length === 0 ? 'Everybody sleeps.' : turn === 0 ? 'From the start.' : `After ${clock((minutes / watch.length) * turn)}.`} stacked>
          <span role="group" aria-label={`Awake in watch ${turn + 1}`} className="flex flex-wrap gap-2">
            {canWatch.map((c) => <TogglePill key={c.characterId} on={on.includes(c.characterId)} onToggle={() => toggle(turn, c.characterId)}>{c.name}</TogglePill>)}
          </span>
        </SettingsRow>
      ))}
    </RowGroup>
  );
}
