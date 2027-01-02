/**
 * 5E Character Sheet
 *
 * Main component that switches between view and edit modes.
 */

import React, { useEffect, useEffectEvent, useState } from 'react';
import { CharacterSheetProps } from '../types';
import type { CharacterData } from '../../../types';
import Sheet from '@/components/sheet/Sheet';
import { FifthEditionCharacterEditor } from './FifthEditionCharacterEditor';

/**
 * FifthEditionCharacterSheet - Mode switcher for 5E character sheet
 */
export const FifthEditionCharacterSheet: React.FC<CharacterSheetProps & { printable?: boolean }> = (props) => {
  const { mode, character, onSave, onDirtyChange, onEditStart, onEditEnd, allowTokenPicture, isDm, printable } = props;
  const [currentMode, setCurrentMode] = useState<'view' | 'edit'>(mode);

  // Each time the editor opens, its form is made from the character passed now.
  const editStarted = useEffectEvent(() => onEditStart?.());
  useEffect(() => {
    if (currentMode === 'edit') editStarted();
  }, [currentMode]);

  const leaveEditor = () => (onEditEnd ? onEditEnd() : setCurrentMode('view'));

  // Handle cancel - return to view mode
  const handleCancel = () => {
    // Discarding the edit leaves nothing outstanding for a host to warn about.
    onDirtyChange?.(false);
    leaveEditor();
  };

  // Saving leaves edit mode only through the editor's onDone, which it calls
  // when nothing was typed while the save was in flight. Going back to the
  // view here, as soon as the save finished, threw that typing away.
  const handleSave = async (data: CharacterData, showToast?: boolean, tokenImageUrl?: string | null) => {
    if (onSave) {
      await onSave(data, showToast, tokenImageUrl);
    }
  };

  // Render based on mode
  if (currentMode === 'edit') {
    return (
      <FifthEditionCharacterEditor
        character={character}
        onSave={handleSave}
        onCancel={handleCancel}
        onDirtyChange={onDirtyChange}
        onDone={leaveEditor}
        allowTokenPicture={allowTokenPicture}
        isTemplate={printable === false}
        isDm={isDm}
      />
    );
  }

  // View mode: the sheet as everywhere else, in its panel's form, with a way back into the editor. It scrolls inside its own box.
  return (
    <div className="mx-auto h-[calc(100dvh-10rem)] min-h-[32rem] max-w-[30rem] overflow-hidden rounded-2xl border border-float-edge">
      <Sheet character={character} printable={printable} onEdit={() => setCurrentMode('edit')} />
    </div>
  );
};

export default FifthEditionCharacterSheet;
