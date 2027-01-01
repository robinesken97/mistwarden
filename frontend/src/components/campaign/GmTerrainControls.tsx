// Added for Mistwarden on 2026-12-14 (terrain mock 3 to 6).
// ============================================
// GM tools' Terrain tab: the DM's paint for difficult terrain
// (map/tools/useDifficultTool.ts), moved here from the Measure card. Two
// settings rows under the tab line: Paint difficult terrain (a switch; a tap
// or drag marks squares, a press that starts on a marked one clears), and,
// while any are marked, their count with Clear all, which asks once
// ("Confirm?", as Fog's Reveal all).
// ============================================

import Button from '@/components/ui/Button';
import { BlockRow, BlockRows } from '@/components/ui/Block';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { useAskTwice } from '@/hooks/useAskTwice';
import { GroupHeading } from './map/cardParts';

export interface GmTerrainControlsProps {
  painting: boolean;
  onPaintingChange: (on: boolean) => void;
  /** The map's marked squares. */
  count: number;
  onClearAll: () => void;
}

export default function GmTerrainControls({ painting, onPaintingChange, count, onClearAll }: GmTerrainControlsProps) {
  const clear = useAskTwice(onClearAll);
  return (
    <>
    <GroupHeading>Difficult terrain</GroupHeading>
    <BlockRows>
      <BlockRow label="Paint difficult terrain" hint="Tap or drag. Marked squares clear.">
        <OnOff label="Paint difficult terrain" checked={painting} onChange={onPaintingChange} />
      </BlockRow>
      {count > 0 && (
        <BlockRow label={`${count} ${count === 1 ? 'square' : 'squares'} marked`} hint="Everyone sees the hatch.">
          <Button
            variant="soft"
            className="px-2!"
            onClick={clear.press}
            onBlur={clear.reset}
            title={clear.asking ? 'Press again to confirm: clear every difficult square.' : 'Clear all: every difficult square of this scene.'}
          >
            {clear.asking ? 'Confirm?' : 'Clear all'}
          </Button>
        </BlockRow>
      )}
    </BlockRows>
    </>
  );
}
