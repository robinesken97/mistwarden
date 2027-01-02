// Added for Mistwarden on 2027-01-01.
// How much ground one square or hex is, in New map and Edit map: feet for a battle map, miles for a travel map. Stored in feet
// either way (utils/travelRoute.ts isTravelMap reads which it is).
import { useState } from 'react';
import { MAP_LIMITS } from '@/constants/mapLimits';
import { Block, Hint } from '@/components/ui/Block';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { FieldLabel, SCENE_SEG } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';
import { feetPerSquareWithinLimits } from '@/utils/mapSize';
import { FEET_PER_MILE, isTravelMap, milesWords } from '@/utils/travelRoute';
import { NUMBER_BOX } from './npcEditor/shared';

const CHOICES = [['5', '5 ft'], ['10', '10 ft'], ['custom', 'Custom'], ['miles', 'Miles']] as const;
type Choice = (typeof CHOICES)[number][0];
/** A quarter mile to the hex, the usual valley map. */
const START_MILES = 0.25;
const MILES = { min: 0.05, max: 30 };

const choiceOf = (feet: number): Choice => (isTravelMap({ feetPerSquare: feet }) ? 'miles' : feet === 5 ? '5' : feet === 10 ? '10' : 'custom');

export default function GridScaleField({ feet, onFeet, hex }: { feet: number; onFeet: (feet: number) => void; hex: boolean }) {
  /** Custom can stand at 5 or 10 feet too, so the choice is kept beside the number. */
  const [custom, setCustom] = useState(false);
  const choice = custom ? 'custom' : choiceOf(feet);
  /** As typed ("0." on the way to 0.25); null shows the map's own. */
  const [typed, setTyped] = useState<string | null>(null);
  const pick = (next: Choice) => {
    setCustom(next === 'custom');
    setTyped(null);
    if (next === 'miles') onFeet(START_MILES * FEET_PER_MILE);
    else if (next !== 'custom') onFeet(parseInt(next));
    else if (choice === 'miles') onFeet(5);
  };
  const one = hex ? 'hex' : 'square';
  return (
    <Block>
      <FieldLabel as="div">Grid scale</FieldLabel>
      <div className="flex flex-wrap justify-center gap-u12 items-center">
        <ChoiceSegments label="Grid scale" hideLabel value={choice} options={CHOICES} onChange={pick} className={cn(SCENE_SEG, 'flex-[1_1_17rem]')} />
        {choice === 'custom' && (
          <input type="number" aria-label={`Feet per ${one}`} value={feet} onChange={(e) => onFeet(feetPerSquareWithinLimits(e.target.value))}
            min={MAP_LIMITS.minFeetPerSquare} max={MAP_LIMITS.maxBattleFeetPerSquare} className={cn(NUMBER_BOX, 'w-18!')} placeholder="ft" />
        )}
        {choice === 'miles' && (
          <input type="number" aria-label={`Miles per ${one}`} value={typed ?? feet / FEET_PER_MILE} step="any" min={MILES.min} max={MILES.max}
            onChange={(e) => {
              setTyped(e.target.value);
              const miles = parseFloat(e.target.value);
              if (miles > 0) onFeet(Math.round(Math.min(MILES.max, Math.max(MILES.min, miles)) * FEET_PER_MILE));
            }}
            onBlur={() => setTyped(null)} className={cn(NUMBER_BOX, 'w-18!')} />
        )}
      </div>
      <Hint>{choice === 'miles' ? `1 ${one} is ${milesWords(feet / FEET_PER_MILE)}. This is a travel map: the party is one token and walks a route.` : `How many feet each ${one} is. Miles makes it a travel map.`}</Hint>
    </Block>
  );
}
