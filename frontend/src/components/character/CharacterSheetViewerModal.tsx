/**
 * Character Sheet Viewer Modal
 */

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Shield, Play, User as UserIcon } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { type Campaign, type Character, type CampaignMembership, type DiceRollEvent } from '@/types';
import { gameSystemName, isSupportedOrNoSystem } from '@/constants/game-systems';

// Import view components
import { FifthEditionCharacterView } from '../character-sheets/fifth-edition/FifthEditionCharacterView';
import FantasyD20CharacterView from '../character-sheets/fantasy-d20/FantasyD20CharacterView';
import HorrorD100CharacterView from '../character-sheets/horror-d100/HorrorD100CharacterView';
import { FlexibleCharacterSheetView } from '../character-sheets/flexible/FlexibleCharacterSheetView';
import { UnsupportedSystemSheet } from '../character-sheets/UnsupportedSystemSheet';
import { CharacterSheetErrorBoundary } from '../character-sheets/ErrorBoundary';
import { RollModeControl } from '../character-sheets/RollModeControl';
import { PLACE_SPELL_AREA_EVENT } from '@/utils/spells';

import { useSheetHost } from '../sheet/useSheetHost';
import { SHEET_SHELL_DIALOG, SHEET_SHELL_OVERLAY } from './sheetShell';

interface CharacterSheetViewerModalProps {
  character: Character;
  /**
   * Campaign context, when the sheet was opened from inside a campaign. Absent
   * when opened from the character gallery, where a character is always your
   * own; there `campaign`, the character's campaign as your campaign list
   * gives it, says whether you are a spectator in it and so may not edit.
   */
  campaignId?: string;
  membership?: CampaignMembership;
  campaign?: Campaign | null;
  /**
   * The name rolls go under in the dice log, when the sheet was opened from a
   * token that may not be named in front of everyone. The character's name
   * otherwise.
   */
  publicName?: string;
  /**
   * Rolls from this sheet go to the GM alone: it was opened from a token on
   * a map the table is not on.
   */
  secretRolls?: boolean;
  /**
   * The token the sheet was opened from, on its map: its rolls name it, so
   * the server names them by it and keeps a hidden token's roll secret.
   */
  rollToken?: Pick<DiceRollEvent, 'tokenId' | 'mapId'>;
  onClose: () => void;
  /**
   * Called with the character as stored, each time the sheet loads it again
   * after its editor closes: after a save, or after a save refused because the
   * character had changed. For a page that keeps its own copy and has no live
   * updates to follow, such as the character gallery.
   */
  onCharacterChanged?: (character: Character) => void;
  /** Offers Play on a 5E sheet: the character's play page. For the character gallery. */
  onPlay?: () => void;
}

export default function CharacterSheetViewerModal({
  character: initialCharacter,
  campaignId: _campaignId,
  membership,
  campaign,
  publicName,
  secretRolls = false,
  rollToken,
  onClose,
  onCharacterChanged,
  onPlay,
}: CharacterSheetViewerModalProps) {
  const host = useSheetHost({ character: initialCharacter, membership, campaign, publicName, secretRolls, rollToken, onCharacterChanged });
  const { character, ownerName, isGMEditingOtherCharacter, showOriginalValues, actions, onEdit, rollHandler, offersRollMode } = host;
  const { rollMode, setRollMode, sheetProblem } = actions;

  // A spell's Place area opens the map's AoE tool, which the sheet would cover.
  useEffect(() => {
    window.addEventListener(PLACE_SPELL_AREA_EVENT, onClose);
    return () => window.removeEventListener(PLACE_SPELL_AREA_EVENT, onClose);
  }, [onClose]);

  // Every open dialog hears Escape, so with the editor open over the sheet
  // the sheet leaves it to the editor.
  const modalRef = useFocusTrap(true, host.dialogOpen ? undefined : onClose);

  const sheetNamesItself = character.gameSystem === 'FIFTH_EDITION';

  // Render appropriate character sheet view based on game system
  const renderCharacterSheet = () => {
    // A system CozyVTT no longer supports: its data, read-only.
    if (!isSupportedOrNoSystem(character.gameSystem)) {
      return <UnsupportedSystemSheet character={character} />;
    }
    switch (character.gameSystem) {
      case 'FIFTH_EDITION':
        return (
          <FifthEditionCharacterView
            character={character}
            printable
            onEdit={onEdit}
            onRoll={rollHandler}
            onRollForResult={host.onRollForResult}
            {...actions.sheetProps}
            // The 5E sheet draws Roll mode in its own header, where it rolls.
            onRollModeChange={offersRollMode ? setRollMode : undefined}
          />
        );
      case 'FANTASY_D20':
        return <FantasyD20CharacterView character={character} onEdit={onEdit} onRoll={rollHandler} rollMode={rollMode} trackEncumbrance={actions.sheetProps.trackEncumbrance} />;
      case 'HORROR_D100':
        return <HorrorD100CharacterView character={character} onEdit={onEdit} onRoll={rollHandler} showOriginalValues={showOriginalValues} />;
      default:
        return <FlexibleCharacterSheetView character={character} onEdit={onEdit} />;
    }
  };

  // Portaled to the body, as Modal is: it is opened inside the roster, the
  // initiative tracker and the map, where an ancestor with a transform or a
  // backdrop filter would hold a fixed overlay inside itself. On a phone, and
  // on a screen too short for a window (a phone turned sideways), it takes
  // the whole screen; from sm up it is a window.
  return (
    <>
    {createPortal(
    <div className={SHEET_SHELL_OVERLAY}>
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="character-sheet-viewer-title"
        className={sheetNamesItself ? `${SHEET_SHELL_DIALOG.replace('max-w-6xl', 'max-w-[1100px]')}` : SHEET_SHELL_DIALOG}
      >
        {sheetNamesItself ? (
          <>
        {/* The 5E sheet names itself in its own header, so its dialog has no
            title bar: the title is for a screen reader alone, the close button
            sits in a slim strip above the sheet, with the DM's banner or Roll
            mode beside it when there is one. Escape and the button close it. */}
        <div className="sr-only">
          <h2 id="character-sheet-viewer-title">{character.name}</h2>
          <p><span>Player: {ownerName}</span> • <span>{gameSystemName(character.gameSystem)}</span></p>
        </div>
        {/* A strip of its own above the scrolling sheet, so the close button
            never lies over the sheet's boxes or the scrollbar. No rule or tint:
            it reads as the dialog's top margin. */}
        <div data-sheet-shell="header" className="flex flex-wrap items-center justify-end gap-3 px-3 pt-2 sm:px-6 short:px-3">
            {/* GM Edit Banner */}
            {isGMEditingOtherCharacter && (
              <div className="flex items-center gap-2 px-3 py-2 bg-moss-green/10 border border-moss-green/30 rounded-lg">
                <Shield className="w-4 h-4 text-brand-ink" />
                <p className="text-sm text-brand-ink">
                  You are viewing <strong>{ownerName}'s</strong> character as DM
                </p>
              </div>
            )}
            {sheetProblem && <p role="alert" className="mr-auto text-sm text-danger-ink">{sheetProblem}</p>}
            {/* Beside Close, not among the header's chips, so their 2 x 3 grid stays as it is. */}
            {onPlay && (
              <button type="button" onClick={onPlay} title="Play this character on a page of its own"
                className="touch-target inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm text-brand-ink transition-colors hover:bg-stone-gray/10 focus-visible:outline-2 focus-visible:outline-brand">
                <Play className="size-4" aria-hidden="true" />
                <span className="[text-box:trim-both_cap_alphabetic]">Play</span>
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="Close dialog"
              className="touch-target inline-flex size-11 items-center justify-center rounded-lg hover:bg-stone-gray/10 transition-colors"
            >
              <X className="w-5 h-5 text-stone-gray" />
            </button>
        </div>
          </>
        ) : (
          <>
        {/* Header. Below sm, Roll mode takes a line of its own under the name
            and the close button; from sm up it sits in the right column under
            the close button. Either way it is drawn after the close button,
            and comes after it in the document, so Tab reaches them in the
            order they are seen. */}
        <div data-sheet-shell="header" className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 p-3 sm:p-6 short:p-3 border-b border-hairline bg-parchment/30">
          <div className={`min-w-0 ${offersRollMode ? 'sm:row-span-2' : ''}`}>
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 rounded-full bg-moss-green/10">
                <UserIcon className="w-5 h-5 text-brand-ink" />
              </div>
              <div>
                <h2 id="character-sheet-viewer-title" className="text-2xl font-bold text-brand-ink">
                  {character.name}
                </h2>
                <div className="flex flex-wrap items-center gap-x-3 text-sm text-warm-gray">
                  <span>Player: {ownerName}</span>
                  <span>•</span>
                  <span>{gameSystemName(character.gameSystem)}</span>
                </div>
              </div>
            </div>

            {/* GM Edit Banner */}
            {isGMEditingOtherCharacter && (
              <div className="mt-3 flex items-center gap-2 px-3 py-2 bg-moss-green/10 border border-moss-green/30 rounded-lg">
                <Shield className="w-4 h-4 text-brand-ink" />
                <p className="text-sm text-brand-ink">
                  You are viewing <strong>{ownerName}'s</strong> character as DM
                </p>
              </div>
            )}
          </div>

          {/* Actions — close only. Edit lives on the sheet itself, which
              receives handleEdit as onEdit below; rendering it here as well
              produced two working Edit buttons on every character. */}
          <div className="flex items-center gap-2 justify-self-end">
            <button
              onClick={onClose}
              aria-label="Close dialog"
              className="touch-target inline-flex items-center justify-center p-2 rounded-lg hover:bg-stone-gray/10 transition-colors"
            >
              <X className="w-5 h-5 text-stone-gray" />
            </button>
          </div>

          {offersRollMode && (
            <RollModeControl
              mode={rollMode}
              onChange={setRollMode}
              gameSystem={character.gameSystem}
              className="col-span-2 sm:col-span-1 sm:col-start-2 sm:justify-self-end"
            />
          )}
        </div>

          </>
        )}

        {/* Character Sheet Content. A sheet that cannot be drawn fails here,
            inside the dialog, and not across the whole page; a new version of
            the character tries it again. Keyed on the character alone, so a
            sheet that is drawn keeps its open tab through every update. */}
        <div data-sheet-shell="content" className={`flex-1 overflow-y-auto p-3 sm:p-6 short:p-3 ${sheetNamesItself ? 'pt-1 sm:pt-1 short:pt-1' : ''}`} onClickCapture={host.onClickCapture}>
          <CharacterSheetErrorBoundary key={character.id} resetKey={character.updatedAt}>
            {renderCharacterSheet()}
          </CharacterSheetErrorBoundary>
        </div>

        {/* Footer. The 5E dialog closes from its corner and with Escape. */}
        {!sheetNamesItself && (
        <div data-sheet-shell="footer" className="flex items-center justify-end gap-3 p-2 sm:p-4 short:p-2 border-t border-hairline bg-parchment/30">
          <button
            onClick={onClose}
            className="touch-target px-6 py-2 rounded-lg bg-stone-gray/10 text-stone-gray hover:bg-stone-gray/20 transition-colors"
          >
            Close
          </button>
        </div>
        )}
      </div>
    </div>,
    document.body
    )}

      {host.dialogs}
    </>
  );
}
