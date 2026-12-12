// Added for Mistwarden on 2026-12-12.
/**
 * Features & Traits, grouped by origin (utils/featureGroups.ts): one header
 * line per origin, its name the link that opens the library's description of
 * it, then one 44-px row per feature: its name, a counter where it has uses
 * or foretold d20s ("1 of 2"), a chevron. A row opens under itself to the
 * feature's text, its uses and its foretold d20s; a feature with nothing to
 * open (a name typed by hand) is a plain row.
 */

import { useId, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { cn } from '@/utils/cn';
import type { FeatureEntry } from '@/utils/featureEntries';
import type { FeatureGroup } from '@/utils/featureGroups';
import { parseFeaturePointer } from '@/utils/levelUp';
import { CAP, ENTRY_NAME, EX } from '../sheetStyle';
import { FeatureUsesTracker } from './FeatureUses';
import { ForetoldRolls, type SheetForetold } from './ForetoldRolls';
import { OriginLink, PointerText } from './FeaturePointer';

const PANEL = 'mt-1.5 mb-1 ml-3 rounded-r-[10px] border-l-2 border-(--sheet-accent) bg-(--sheet-accent-bg) px-3 py-3 text-[14.5px] leading-[1.45] text-ink';

/** "1 of 2": the uses left, or the foretold d20s held, of the most there are. */
export function featureCounter(feature: FeatureEntry, foretoldHeld: number): string | null {
  if (feature.uses) return `${feature.uses.max - feature.uses.used} of ${feature.uses.max}`;
  if (feature.foretold) return `${Math.min(foretoldHeld, feature.foretold.count)} of ${feature.foretold.count}`;
  return null;
}

interface RowProps {
  feature: FeatureEntry;
  index: number;
  campaignId: string | null;
  foretoldValues: number[];
  foretold?: SheetForetold;
  onSetUses?: (index: number, name: string, used: number) => void;
}

function FeatureRow({ feature, index, campaignId, foretoldValues, foretold, onSetUses }: RowProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const counter = featureCounter(feature, foretoldValues.length);
  const pointer = parseFeaturePointer(feature.description);
  const expandable = !!(feature.description || feature.uses || feature.foretold);
  const label = (
    <>
      <span className={cn(ENTRY_NAME, 'min-w-0 wrap-break-word', CAP)}>{feature.name}</span>
      <span className={cn('text-[13px] whitespace-nowrap text-ink-muted tabular-nums', CAP)}>{counter}</span>
      <span aria-hidden="true" className="grid size-6 place-items-center text-ink-muted">
        {expandable && (open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />)}
      </span>
    </>
  );
  const ROW = 'grid min-h-11 w-full grid-cols-[1fr_auto_1.5rem] items-center gap-2.5 pl-3 text-left';
  return (
    <div className="border-t border-ink/10 first:border-t-0">
      {expandable ? (
        <button type="button" className={cn(ROW, 'focus-visible:outline-2 focus-visible:outline-(--sheet-accent)')} aria-expanded={open} aria-controls={panelId}
          aria-label={counter ? `${feature.name}, ${counter}` : feature.name} onClick={() => setOpen(!open)}>{label}</button>
      ) : <div className={ROW}>{label}</div>}
      {open && (
        <div id={panelId} className={PANEL}>
          {feature.description && (pointer
            ? <PointerText campaignId={campaignId} library={pointer.library} owner={pointer.owner} feature={feature.name} sentence={feature.description} />
            : feature.uses || feature.foretold ? <div className="prose-notes"><Markdown>{feature.description}</Markdown></div> : <p className="whitespace-pre-wrap">{feature.description}</p>)}
          {feature.uses && (
            <div className={feature.description ? 'mt-2' : undefined}>
              <FeatureUsesTracker name={feature.name} uses={feature.uses} onSet={onSetUses ? (used) => onSetUses(index, feature.name, used) : undefined} />
            </div>
          )}
          {feature.foretold && (
            <div className={feature.description || feature.uses ? 'mt-2' : undefined}>
              <ForetoldRolls name={feature.name} values={foretoldValues} actions={foretold} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function GroupHeader({ group, campaignId }: { group: FeatureGroup; campaignId: string | null }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (!group.library) return <div className="flex h-6 items-center font-bold text-ink"><span className={EX}>{group.name}</span></div>;
  return (
    <>
      <div className="flex min-h-6 items-center gap-2">
        <span className={cn('min-w-0', EX)}>
          <OriginLink campaignId={campaignId} library={group.library} owner={group.name} label={group.level ? `${group.name} ${group.level}` : undefined} open={open} onToggle={() => setOpen(!open)} panelId={panelId} />
        </span>
        <span className={cn('shrink-0 text-[13px] text-ink-muted', EX)}>{group.kind}</span>
      </div>
      {open && <div id={panelId} className={PANEL}><PointerText campaignId={campaignId} library={group.library} owner={group.name} sentence={`See ${group.name} in the ${group.library}.`} /></div>}
    </>
  );
}

export function FeatureGroups({ groups, campaignId, foretoldValues, foretold, onSetUses }: {
  groups: FeatureGroup[];
  campaignId: string | null;
  foretoldValues: number[];
  foretold?: SheetForetold;
  onSetUses?: (index: number, name: string, used: number) => void;
}) {
  return (
    <div>
      {groups.map((group) => (
        <div key={group.key} role="group" aria-label={group.kind === 'Other' ? 'Other features' : group.kind === 'Feat' ? 'Feats' : `${group.kind}: ${group.name}`} className="border-b border-ink/10 py-2.5 last:border-b-0">
          <GroupHeader group={group} campaignId={campaignId} />
          <div className="mt-1">
            {group.items.map(({ feature, index }) => (
              <FeatureRow key={index} feature={feature} index={index} campaignId={campaignId} foretoldValues={foretoldValues} foretold={foretold} onSetUses={onSetUses} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
