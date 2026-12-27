/**
 * The DM's time of day in the top bar: the app's select, ghost, with the
 * campaign's periods and a last row that opens the period editor. Players read
 * the period as plain text (DesktopTable).
 */

import { createElement, useState } from 'react';
import { Pencil, Sun } from 'lucide-react';
import ConfigureVibeModal from '@/components/campaign/ConfigureVibeModal';
import { Select } from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { useVibeSwitch } from '@/hooks/useVibeSwitch';
import { periodIcon } from '@/utils/periodPicture';
import type { Campaign } from '@/types';

/** The row that opens the editor: no period can be named so. */
const EDIT = '\0edit';

const capital = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export default function TimeOfDayMenu({ campaign, className }: { campaign: Campaign; className?: string }) {
  const current = campaign.currentVibe;
  const { change, isSwitching } = useVibeSwitch(current);
  const [editing, setEditing] = useState(false);
  // The server refuses a switch while the tracker is off: the editor alone then (it turns it on).
  const periods = campaign.vibeSettings?.enabled === false ? [] : (campaign.vibeSettings?.periods ?? []).filter((p) => p.name); // the old form's plain strings are no periods
  const name = current ? capital(current) : 'Time of day';

  return (
    <>
      <Tooltip content={current ? `Time of day: ${current}.` : 'Set the time of day.'} side="bottom" className={className}>
        <Select
          aria-label={current ? `Time of day: ${name}` : name}
          className="min-h-11 w-max gap-1.5! pr-2! pl-2! text-sm font-semibold text-ink-secondary [&>svg:last-child]:ml-0 @max-[17.5rem]:w-11 @max-[17.5rem]:px-0! @max-[17.5rem]:[&>svg:last-child]:hidden"
          value={current ?? ''}
          // Not `disabled`, which would drop the focus: the hook ignores a pick while one is under way.
          aria-disabled={isSwitching || undefined}
          onPick={(value) => { if (value === EDIT) setEditing(true); else change(value); }}
          optionIcon={(value, closed) => (closed ? null : createElement(value === EDIT ? Pencil : periodIcon(value), { className: 'size-4 shrink-0', 'aria-hidden': true }))}
          display={(
            <span className="flex items-center gap-1.5 @max-[17.5rem]:justify-center @max-[17.5rem]:gap-0">
              {createElement(current ? periodIcon(current) : Sun, { className: 'size-4 shrink-0', strokeWidth: 1.75, 'aria-hidden': true })}
              <span className="[text-box:trim-both_cap_alphabetic] @max-[17.5rem]:sr-only">{name}</span>
            </span>
          )}
        >
          {periods.map((p) => <option key={p.name} value={p.name}>{capital(p.name)}</option>)}
          <option value={EDIT} data-action="">Edit times of day</option>
        </Select>
      </Tooltip>
      {editing && <ConfigureVibeModal onClose={() => setEditing(false)} />}
    </>
  );
}
