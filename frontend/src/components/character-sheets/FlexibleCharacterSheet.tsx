/**
 * Flexible Character Sheet
 */

import React, { useEffect, useEffectEvent, useState } from 'react';
import { CharacterSheetProps } from './types';
import type { CharacterData } from '../../types';
import { FlexibleCharacterSheetView } from './flexible/FlexibleCharacterSheetView';
import { FlexibleCharacterSheetEdit } from './flexible/FlexibleCharacterSheetEdit';
import { useCancelEdit } from './useCancelEdit';

export const FlexibleCharacterSheet: React.FC<CharacterSheetProps> = (props) => {
  const { mode, character, onSave, onDirtyChange, onEditStart, allowTokenPicture } = props;
  const [currentMode, setCurrentMode] = useState<'view' | 'edit'>(mode);

  // Each time the editor opens, its form is made from the character passed now.
  const editStarted = useEffectEvent(() => onEditStart?.());
  useEffect(() => {
    if (currentMode === 'edit') editStarted();
  }, [currentMode]);

  const cancelEdit = useCancelEdit(onDirtyChange, () => setCurrentMode('view'));

  // Saving leaves edit mode only through the editor's onDone, so what was
  // typed while the save was in flight is not thrown away.
  const handleSave = async (data: CharacterData, showToast?: boolean, tokenImageUrl?: string) => {
    if (onSave) {
      await onSave(data, showToast, tokenImageUrl);
    }
  };

  if (currentMode === 'edit') {
    return (
      <>
        <FlexibleCharacterSheetEdit
          character={character}
          onSave={handleSave}
          onCancel={cancelEdit.cancel}
          onDirtyChange={cancelEdit.onDirtyChange}
          onDone={() => setCurrentMode('view')}
          allowTokenPicture={allowTokenPicture}
        />
        {cancelEdit.dialog}
      </>
    );
  }

  return (
    <FlexibleCharacterSheetView
      character={character}
      onEdit={() => setCurrentMode('edit')}
    />
  );
};
