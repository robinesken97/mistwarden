/**
 * The scene's lighting switches where walls and lights are made: a new scene
 * starts with dynamic lighting off, and the Walls tab said nothing of it.
 */

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignMap } from '@/types';
import { switchOf, turn } from '@/test/railCards';

const save = vi.hoisted(() => vi.fn());
vi.mock('@/services/map.service', () => ({ default: { updateMap: save } }));

import GmWallControls, { type GmWallControlsProps } from '../../GmWallControls';
import { saveSceneLighting, type SceneLightingProps } from '../SceneLighting';

const lighting: SceneLightingProps = {
  lightingEnabled: false, globalIllumination: true, wallCount: 3, lightCount: 0, onLightingEnabledChange: vi.fn(), onGlobalIlluminationChange: vi.fn(),
};
const walls = (over: Partial<GmWallControlsProps> = {}) => render(
  <GmWallControls lighting={lighting} wallMode={null} onWallModeChange={vi.fn()} wallType="wall" onWallTypeChange={vi.fn()} snapToGrid onSnapToGridChange={vi.fn()}
    snapToEndpoint={false} onSnapToEndpointChange={vi.fn()} wallCount={3} onClearAll={vi.fn()} wallColor="#f97316" onWallColorChange={vi.fn()} {...over} />,
);

describe('the Walls tab', () => {
  it('has both switches, and says the walls do nothing for the players yet', () => {
    walls();
    expect(screen.getByText('This scene has walls. Until Dynamic lighting is on, the players see only its doors and windows.')).toBeInTheDocument();
    // True with fog of war on, too, which hides what it hides whatever the lighting does.
    expect(screen.getByText('Off. Walls and lights hide nothing.')).toBeInTheDocument();
    expect(switchOf('Global light')).toBeDisabled();
    turn('Dynamic lighting', true);
    expect(lighting.onLightingEnabledChange).toHaveBeenCalledWith(true);
  });

  it('is about the chosen wall alone while one is chosen', () => {
    walls({ wallMode: 'wall-select', selectedCount: 1, selectedSegmentType: 'wall' });
    expect(screen.queryByRole('switch', { name: 'Dynamic lighting' })).toBeNull();
  });
});

describe('saving a switch', () => {
  const map = { id: 'map-a', lightingEnabled: false, name: 'Crypt' } as CampaignMap;
  let shown: CampaignMap;
  const updateMap = (_id: string, change: (latest: CampaignMap) => CampaignMap) => { shown = change(shown); };
  beforeEach(() => { shown = map; save.mockReset(); });

  it('shows it at once and saves that one field', async () => {
    save.mockResolvedValue({});
    const saving = saveSceneLighting('c', map, 'lightingEnabled', true, updateMap, vi.fn());
    expect(shown.lightingEnabled).toBe(true);
    await saving;
    expect(save).toHaveBeenCalledWith('c', 'map-a', { lightingEnabled: true });
    expect(shown.lightingEnabled).toBe(true);
  });

  it('puts it back and says why when refused', async () => {
    save.mockRejectedValue(new Error('offline'));
    const refused = vi.fn();
    await saveSceneLighting('c', map, 'lightingEnabled', true, updateMap, refused);
    expect(shown.lightingEnabled).toBe(false);
    expect(refused).toHaveBeenCalledTimes(1);
  });
});
