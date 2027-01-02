// Added for Mistwarden on 2026-12-25.
/**
 * The light a token carries and the way it faces, folded. The fields and bounds are TokenLightField's (the
 * Token Manager's).
 */

import { lightPresets } from '@/components/campaign/GmLightControls';
import { flickers } from '@/components/campaign/map/layers/fireGlow';
import { presetNameOf } from '@/components/campaign/map/mapControlItems';
import { fitted, LightFields, unlit } from '@/components/campaign/TokenLightField';
import TokenRotationField from '@/components/campaign/TokenRotationField';
import { cn } from '@/utils/cn';
import { facing } from '@/utils/tokenRotation';
import type { CarriedLight } from '@/types/walls';
import type { Token, UpdateTokenRequest } from '@/types';
import FoldHead from './FoldHead';
import Switch from './Switch';

export default function LightFold({ token, feetPerSquare, save }: { token: Token; feetPerSquare: number; save: (changes: UpdateTokenRequest) => void }) {
  const lit = token.light?.enabled === true;
  const light: CarriedLight = token.light ?? unlit(feetPerSquare);
  const change = (next: Partial<CarriedLight>) => save({ light: fitted({ ...light, ...next }) });
  const preset = presetNameOf(lightPresets(feetPerSquare), light.brightRadius, light.dimRadius);
  const turned = facing(token.rotation);
  const summary = [lit ? preset === 'Custom' ? 'Custom light' : preset : 'No light', turned !== 0 && `facing ${turned}`].filter(Boolean).join(', ');
  return (
    <FoldHead title="Light and facing" value={summary}>
      {/* The switch row brings its own 12 px of air, which this column hides from the head (the sketch: 16 to the row). */}
      <div className="-mt-3 flex flex-col gap-6">
        <div className={cn(lit && '-mb-2')}>
          <Switch title="Carries a light" hint="A torch or lamp that moves with it." checked={lit} onChange={(on) => change({ enabled: on })} />
        </div>
        {lit && <LightFields light={light} change={change} feetPerSquare={feetPerSquare} />}
        {lit && <Switch title="Flicker" hint="The glow moves like a flame." checked={flickers(light)} onChange={(flicker) => change({ flicker })} />}
        <TokenRotationField value={token.rotation} onCommit={(rotation) => save({ rotation })} />
      </div>
    </FoldHead>
  );
}
