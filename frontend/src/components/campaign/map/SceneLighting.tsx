// Added for Mistwarden on 2027-01-01.
// ============================================
// A scene's lighting switches, Dynamic lighting and Global light, at the top
// of the DM tools' Lights and Walls tabs: a new scene starts with dynamic
// lighting off, and then walls and lights change nothing the players see.
// ============================================

import { BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { OnOff } from '@/components/ui/SettingsBlocks';
import type { CampaignMap } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import mapService from '@/services/map.service';
import { GroupHeading } from './cardParts';

export interface SceneLightingProps {
  lightingEnabled: boolean;
  /** Global light as it applies now: everything in line of sight counts as lit. */
  globalIllumination: boolean;
  /** The time-of-day period that turns Global light off while in force (lights decide), or none. */
  lightsDecideBy?: string | null;
  /** What stands on the scene, for the sentence that says it does nothing yet. */
  wallCount: number;
  lightCount: number;
  onLightingEnabledChange: (on: boolean) => void;
  onGlobalIlluminationChange: (on: boolean) => void;
}

/** The sentence while the scene has walls or lights and dynamic lighting is off. */
function idleNote(walls: number, lights: number): string | null {
  const what = [...(walls > 0 ? ['walls'] : []), ...(lights > 0 ? ['lights'] : [])].join(' and ');
  if (walls > 0) return `This scene has ${what}. Until Dynamic lighting is on, the players see only its doors and windows.`;
  return what ? `This scene has ${what}. They change nothing the players see until Dynamic lighting is on.` : null;
}

export default function SceneLighting({ lightingEnabled, globalIllumination, lightsDecideBy = null, wallCount, lightCount, onLightingEnabledChange, onGlobalIlluminationChange }: SceneLightingProps) {
  const idle = lightingEnabled ? null : idleNote(wallCount, lightCount);
  return (
    <>
      <GroupHeading>For everyone on this scene</GroupHeading>
      <BlockRows>
        <BlockRow label="Dynamic lighting" hint={lightingEnabled ? 'Players see only what their tokens can see.' : 'Off. Walls and lights hide nothing.'}>
          <OnOff label="Dynamic lighting" checked={lightingEnabled} onChange={onLightingEnabledChange} />
        </BlockRow>
        {/* Off, lights and darkvision decide, which is when lights matter. */}
        <BlockRow label="Global light" hint={!lightingEnabled || lightsDecideBy ? undefined : globalIllumination ? 'Everything in sight counts as lit.' : 'Off. Lights and darkvision decide.'}>
          <OnOff label="Global light" checked={globalIllumination} disabled={!lightingEnabled || !!lightsDecideBy} onChange={onGlobalIlluminationChange} />
        </BlockRow>
      </BlockRows>
      {idle && <Hint>{idle}</Hint>}
      {lightingEnabled && lightsDecideBy && (
        <Hint>Off while {lightsDecideBy.charAt(0).toUpperCase() + lightsDecideBy.slice(1)} is active: lights decide. The scene&apos;s own setting applies again after it.</Hint>
      )}
      {lightingEnabled && !globalIllumination && lightCount === 0 && (
        <Hint>No lights placed and Global light is off: players see only their darkvision.</Hint>
      )}
    </>
  );
}

type Flag = 'lightingEnabled' | 'globalIllumination';
const REFUSED: Record<Flag, string> = { lightingEnabled: 'Could not change Dynamic lighting.', globalIllumination: 'Could not change Global light.' };

/** Saves one of the switches: shown at once, put back with the reason if refused. */
export async function saveSceneLighting(
  campaignId: string, map: CampaignMap, flag: Flag, on: boolean,
  updateMap: (mapId: string, change: (latest: CampaignMap) => CampaignMap) => void,
  refused: (message: string) => void,
) {
  const before = map[flag];
  updateMap(map.id, (latest) => ({ ...latest, [flag]: on }));
  try {
    await mapService.updateMap(campaignId, map.id, { [flag]: on });
  } catch (err) {
    updateMap(map.id, (latest) => ({ ...latest, [flag]: before }));
    refused(apiErrorMessage(err) || REFUSED[flag]);
  }
}
