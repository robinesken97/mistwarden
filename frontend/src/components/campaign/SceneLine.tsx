// Added for Mistwarden on 2026-12-25.
// ============================================
// The conditions of the scene on screen that the players know of (rain, a hot
// day), in the table's top bar beside the time of day: a symbol and their
// names, what each does in the tooltip. One the DM keeps is in Edit scene
// alone, for the DM too: this line reads the same on every screen.
// ============================================

import { CloudSun } from 'lucide-react';
import type { CampaignMap } from '@/types';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/utils/cn';

type SceneCondition = NonNullable<CampaignMap['sceneConditions']>[number];

const EFFECT_WORDS: Record<SceneCondition['effects'][number], string> = {
  rangedDisadvantage: 'ranged attacks have disadvantage',
  sightPerceptionDisadvantage: 'Perception by sight has disadvantage',
  hearingPerceptionDisadvantage: 'Perception by hearing has disadvantage',
  hotWeather: 'hot weather on a travel day',
  strongWind: 'ranged attacks and Perception by hearing have disadvantage',
  extremeHeat: 'a save against the heat every hour',
  extremeCold: 'a save against the cold every hour',
  highAltitude: 'an hour of travel counts as two toward a forced march',
};

/** "Rain: ranged attacks have disadvantage, Perception by sight has disadvantage." */
export const sceneSentence = ({ label, effects }: Pick<SceneCondition, 'label' | 'effects'>): string =>
  `${label}${effects.length > 0 ? `: ${effects.map((e) => EFFECT_WORDS[e]).join(', ')}` : ''}.`;

export default function SceneLine({ conditions, narrowHidden = false, parts = false }: { conditions: CampaignMap['sceneConditions']; /** Away where the card has no room beside the title (the DM's, whose card is the narrowest). */ narrowHidden?: boolean; /** Each condition's words as a part of its own, which a crowded card takes away whole (CampaignName). */ parts?: boolean }) {
  const shown = (conditions ?? []).filter((c) => c.shown !== false);
  if (shown.length === 0) return null;
  const names = shown.map((c) => c.label).join(', ');
  return (
    <Tooltip content={shown.map(sceneSentence).join(' ')} side="bottom" tap>
      <span className={cn('ml-1 inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-ink-secondary', narrowHidden && '@max-[15.5rem]:hidden')}>
        <CloudSun className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="sr-only">Scene: {parts && names}</span>
        {parts ? (
          <span aria-hidden="true" className="whitespace-pre [&:not(:has(>:not([hidden])))]:hidden [&>:not([hidden])~:not([hidden])]:before:content-[',_']">
            {shown.map((c) => <span key={c.id} data-scene-part="">{c.label}</span>)}
          </span>
        ) : <span className="max-w-40 truncate @max-[24rem]:sr-only">{names}</span>}
      </span>
    </Tooltip>
  );
}
