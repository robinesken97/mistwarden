// Added for Mistwarden on 2027-01-01.
/** A place of a travel map: the scene it opens once the party is there, and how much ground stays under the fog while it is hidden. */

import { useId } from 'react';
import { useCampaign } from '@/contexts/CampaignContext';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Hint } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import type { Token, UpdateTokenRequest } from '@/types';
import { isTravelMap } from '@/utils/travelRoute';
import FoldHead from './FoldHead';
import { SELECT_BOX } from './shared';

const GROUND = (['1', '2', '3'] as const).map((n) => [n, n] as const);

export default function PlaceFold({ token, hex, save }: { token: Token; hex: boolean; save: (changes: UpdateTokenRequest) => void }) {
  const { campaign } = useCampaign();
  const sceneId = useId();
  const scenes = (campaign?.maps ?? []).filter((m) => !m.isTemplate && !isTravelMap(m));
  const cells = hex ? 'Hexes' : 'Squares';
  return (
    <FoldHead title="Place" value={scenes.find((m) => m.id === token.sceneId)?.name ?? 'No scene'} startOpen>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <FieldLabel htmlFor={sceneId}>Scene</FieldLabel>
          <Select id={sceneId} value={token.sceneId ?? ''} onChange={(e) => save({ sceneId: e.target.value || null })} className={SELECT_BOX} menuLook={{ search: { label: 'Search scenes', air: 12 } }}>
            <option value="">No scene</option>
            {scenes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
          <Hint>Opens from the Travel card when the party is here.</Hint>
        </div>
        <div className="flex flex-col gap-3">
          <FieldLabel as="div">{cells} kept under the fog</FieldLabel>
          <ChoiceSegments label={`${cells} kept under the fog`} hideLabel value={String(token.hiddenGround ?? 1)} options={GROUND} onChange={(n) => save({ hiddenGround: Number(n) })} />
          <Hint>Round this place, until you show it: its name may be printed on the map. Players can see that the fog stays here.</Hint>
        </div>
      </div>
    </FoldHead>
  );
}
