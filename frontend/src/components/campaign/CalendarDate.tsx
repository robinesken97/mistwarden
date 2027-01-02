// Added for Mistwarden on 2027-01-01.
/**
 * The campaign's in-game date (utils/calendar.ts): the line everyone reads, and, for the DM in the Pass time window, the
 * fields that start, set or stop the calendar.
 */

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { cn } from '@/utils/cn';
import { Select } from '@/components/ui/Select';
import { useCampaign } from '@/contexts/CampaignContext';
import { MONTHS, datePartsOf, dateWords, dayOf, gameDateOf, moonPhaseOf, seasonOf, type GameDate } from '@/utils/calendar';
import { useCampaignSave } from './useCampaignSave';

/** "Spring, waxing crescent". */
export const skyWords = (date: GameDate): string => `${seasonOf(date.day)}, ${moonPhaseOf(date.day).toLowerCase()}`;

const BOX = 'h-11 w-full min-w-0 rounded-[10px] border border-ink/20 bg-surface-dark text-center text-base font-bold text-ink tabular-nums focus:outline-2 focus:-outline-offset-1 focus:outline-brand';

function DateFields({ from, onSet, onCancel }: { from: GameDate; onSet: (date: GameDate) => void; onCancel: () => void }) {
  const start = datePartsOf(from.day);
  const [year, setYear] = useState(String(start.year));
  const [month, setMonth] = useState(String(start.month));
  const [date, setDate] = useState(String(start.date));
  const [time, setTime] = useState(`${String(Math.floor(from.minute / 60)).padStart(2, '0')}:${String(from.minute % 60).padStart(2, '0')}`);
  const set = () => {
    const [hours, minutes] = time.split(':').map(Number);
    onSet({ day: dayOf(Number(year), Number(month), Number(date)), minute: Math.min(1439, (hours || 0) * 60 + (minutes || 0)) });
  };
  return (
    <form className="mt-2 grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); set(); }}>
      <input aria-label="Day of the month" inputMode="numeric" value={date} onChange={(e) => setDate(e.target.value.replace(/\D/g, '').slice(0, 2))} className={BOX} />
      <Select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} className="min-w-0">
        {MONTHS.map(([name], i) => <option key={name} value={i + 1}>{name}</option>)}
      </Select>
      <input aria-label="Year" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 5))} className={BOX} />
      <input aria-label="Time of day" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={BOX} />
      <Button type="button" variant="soft" onClick={onCancel}>Back</Button>
      <Button type="submit" variant="soft-accent">Set date</Button>
    </form>
  );
}

/** The DM's block of the Pass time window. */
export default function CalendarDate() {
  const { campaign } = useCampaign();
  const { save } = useCampaignSave();
  const [editing, setEditing] = useState(false);
  const date = gameDateOf(campaign?.calendar);
  const set = (next: GameDate | null) => { setEditing(false); void save({ calendar: next }, 'Could not change the date.'); };
  return (
    <div role="group" aria-label="Date">
      {date && (
        <>
          <p className="text-base font-bold [text-box:trim-both_cap_alphabetic]">{dateWords(date)}</p>
          <Hint className="mt-3">{skyWords(date)}</Hint>
        </>
      )}
      {editing ? <DateFields from={date ?? { day: 0, minute: 8 * 60 }} onSet={set} onCancel={() => setEditing(false)} /> : (
        <div className={cn('flex gap-2', date && 'mt-4')}>
          <Button type="button" variant="soft" size="sm" onClick={() => setEditing(true)}>{date ? 'Change date' : 'Keep a calendar'}</Button>
          {date && <Button type="button" variant="soft" size="sm" onClick={() => set(null)}>Stop the calendar</Button>}
        </div>
      )}
    </div>
  );
}
