/**
 * Time of Day (the vibe tracker; code, data and events keep the vibe name)
 *
 * The DM's group "Time of day" of the Session panel and of the top bar's card: the period in force as
 * segments, or as a select where there are more than five, and the period
 * editor (nacht/skizzen/leiste-neu/3a, 2026-12-23). Players read the period in
 * the top bar (DesktopTable). The tint itself is MapCanvas's.
 */

import { useState } from 'react';
import { ChevronRight, Clock, Pencil } from 'lucide-react';
import OpenRow, { ROW_CHEVRON_FLUSH } from '@/components/common/OpenRow';
import { useCampaign } from '@/contexts/CampaignContext';
import { useVibeSwitch } from '@/hooks/useVibeSwitch';
import ConfigureVibeModal from '@/components/campaign/ConfigureVibeModal';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import IconButton from '@/components/ui/IconButton';
import { periodIcon } from '@/utils/periodPicture';
import { cn } from '@/utils/cn';
import { CAP, CHOSEN, SEGMENTS } from './panelList';

/** As many periods as stand side by side as segments. */
const MAX_SEGMENTS = 5;

/** `onPassTime`, from the top bar's card: a row that opens the Pass time window, and the period editor behind a small button in the head. The Session panel has neither. */
export default function VibeTracker({ onPassTime }: { onPassTime?: () => void }) {
  const { campaign, userRole, currentVibe } = useCampaign();
  const [isConfigureOpen, setIsConfigureOpen] = useState(false);
  const { change, isSwitching } = useVibeSwitch(currentVibe);

  if (userRole !== 'GM') return null;

  const periods = (campaign?.vibeSettings?.periods ?? []).filter((p) => p.name); // the old form's plain strings are no periods
  // The server refuses a period change while the tracker is off, and treats a
  // missing flag as on; offering the buttons anyway only produced that refusal.
  const vibeEnabled = campaign?.vibeSettings?.enabled !== false;

  const symbol = (name: string, closed?: boolean) => {
    const Icon = periodIcon(name);
    return <Icon className={closed ? 'size-3.5 shrink-0' : 'size-4 shrink-0'} aria-hidden="true" />;
  };

  return (
    <>
      <RowGroup
        title="Time of day"
        className={onPassTime && '[&_.group-note]:text-center'}
        end={onPassTime && <IconButton ghost size="hit" icon={Pencil} label="Edit times of day" title="Edit times of day" aria-haspopup="dialog" className="-mx-2 -my-2.5" onClick={() => setIsConfigureOpen(true)} />}
        note={vibeEnabled ? undefined : 'Time of day is off for this campaign. Edit the periods and save them to turn it on.'}
      >
        {vibeEnabled && periods.length > MAX_SEGMENTS && (
          <Select
            aria-label="Time of day"
            className="-ml-2 min-h-11 w-max gap-1.5! pl-2! text-sm font-semibold [&>svg:first-child]:text-brand-ink [&>svg:last-child]:ml-0"
            value={currentVibe ?? ''}
            optionIcon={(name, closed) => (name ? symbol(name, closed) : null)}
            disabled={isSwitching}
            onChange={(e) => change(e.target.value)}
          >
            {!currentVibe && <option value="">Not set</option>}
            {periods.map((p) => <option key={p.name} value={p.name}>{p.name.charAt(0).toUpperCase() + p.name.slice(1)}</option>)}
          </Select>
        )}
        {vibeEnabled && periods.length > 0 && periods.length <= MAX_SEGMENTS && (
          <ChoiceSegments
            label="Time of day"
            hideLabel
            wraps
            className={cn(SEGMENTS, 'mt-0 [&_[aria-checked=true]_svg]:text-brand-ink')}
            value={periods.find((p) => p.name === currentVibe)?.name ?? null}
            // The trim sits on the words: the preflight's block svg would stack over them in the segment's own label.
            options={periods.map((p) => [p.name, <span className="flex items-center justify-center gap-1.5">{symbol(p.name)}<span className={cn('capitalize', CAP)}>{p.name}</span></span>] as const)}
            chosenClass={Object.fromEntries(periods.map((p) => [p.name, CHOSEN]))}
            onChange={change}
            disabled={isSwitching}
          />
        )}
        {onPassTime ? (
          <div className={cn('row-list-ruled', vibeEnabled && 'mt-3')}>
            <OpenRow
              title="Pass time"
              line="Rest, hours, travel or downtime"
              label="Pass time"
              lead={<span className="grid size-10 place-items-center rounded-full border border-ink/22"><Clock className="size-5 text-ink-secondary" aria-hidden="true" /></span>}
              trailing={ROW_CHEVRON_FLUSH}
              onOpen={onPassTime}
            />
          </div>
        ) : (
          <button type="button" aria-haspopup="dialog" onClick={() => setIsConfigureOpen(true)}
            // Under the note the group's own gap already stands. The air of its 44 px does not widen the next head's.
            className={cn('-mb-4 flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left text-base text-ink focus-visible:outline-2 focus-visible:outline-brand', vibeEnabled ? 'mt-2' : '-mt-4')}>
            <span className="[text-box:trim-both_cap_alphabetic]">Edit times of day</span>
            <ChevronRight className="size-5 shrink-0 text-ink-secondary" aria-hidden="true" />
          </button>
        )}
      </RowGroup>

      {isConfigureOpen && <ConfigureVibeModal onClose={() => setIsConfigureOpen(false)} />}
    </>
  );
}
