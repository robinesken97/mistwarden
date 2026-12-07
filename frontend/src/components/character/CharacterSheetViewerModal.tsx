/**
 * Character Sheet Viewer Modal
 */

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Shield, User as UserIcon } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useAuth } from '@/contexts/AuthContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useTableRoll } from '@/hooks/useTableRoll';
import { useRollFeedback } from '@/hooks/useRollFeedback';
import { canEditCharacter, canEditCharacterIn, canRollAsCharacter } from '@/services/permissions';
import { api } from '@/services/api';
import type { Campaign, Character, CampaignMembership, DiceRollEvent } from '@/types';
import { gameSystemName, isSupportedOrNoSystem } from '@/constants/game-systems';

// Import view components
import { FifthEditionCharacterView } from '../character-sheets/fifth-edition/FifthEditionCharacterView';
import FantasyD20CharacterView from '../character-sheets/fantasy-d20/FantasyD20CharacterView';
import HorrorD100CharacterView from '../character-sheets/horror-d100/HorrorD100CharacterView';
import { FlexibleCharacterSheetView } from '../character-sheets/flexible/FlexibleCharacterSheetView';
import { UnsupportedSystemSheet } from '../character-sheets/UnsupportedSystemSheet';
import { CharacterSheetErrorBoundary } from '../character-sheets/ErrorBoundary';
import { RollModeControl } from '../character-sheets/RollModeControl';
import { systemSupportsAdvantage, type RollMode } from '@/utils/rollModes';
import { PLACE_SPELL_AREA_EVENT } from '@/utils/spells';

// Import editor modal
import CharacterSheetEditorModal from './CharacterSheetEditorModal';
import { SHEET_SHELL_DIALOG, SHEET_SHELL_OVERLAY } from './sheetShell';
import { apiErrorMessage, apiErrorStatus, errorSummary } from '@/utils/errors';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import LevelUpWizard from '../character-sheets/fifth-edition/levelUp/LevelUpWizard';
import { undoLastLevelUp } from '@/utils/levelUp';
import { setFeatureUsed, takeRest, type RestKind } from '@/utils/featureUses';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { adjustInspiration } from '@/utils/inspiration';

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
}: CharacterSheetViewerModalProps) {
  const { user } = useAuth();
  // Optional: this modal opens both from the campaign roster, where there is a
  // websocket, and from the character gallery, where there is not. Live updates
  // and click-to-roll are a bonus in the first case rather than a requirement.
  const ws = useOptionalWebSocket();
  const socket = ws?.socket;
  const tableRoll = useTableRoll(socket);
  const rollFeedback = useRollFeedback(socket);
  const [character, setCharacter] = useState(initialCharacter);
  const [showEditor, setShowEditor] = useState(false);
  // Mistwarden, 2026-12-06: the level-up assistant and undoing the last level-up.
  const [showLevelUp, setShowLevelUp] = useState(false);
  const [undoOpen, setUndoOpen] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [undoProblem, setUndoProblem] = useState<string | null>(null);
  // Mistwarden, 2026-12-06: a feature's uses and the two rests.
  const [rest, setRest] = useState<RestKind | null>(null);
  const [resting, setResting] = useState(false);
  const [sheetProblem, setSheetProblem] = useState<string | null>(null);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  // Roll mode, for every test a click or a tap rolls on this sheet: held
  // while it is open, Normal each time it opens, and never stored.
  const [rollMode, setRollMode] = useState<RollMode>('normal');

  // The owner's name comes with the character: GET /api/characters/:id names
  // its owner to anyone who may read it. Asking GET /api/users/:id instead was
  // refused for anyone but the owner and an admin.
  const ownerName = character.userId === user?.id
    ? 'You'
    : character.user?.displayName ?? 'Unknown Player';

  // A spell's Place area opens the map's AoE tool, which the sheet would cover.
  useEffect(() => {
    window.addEventListener(PLACE_SPELL_AREA_EVENT, onClose);
    return () => window.removeEventListener(PLACE_SPELL_AREA_EVENT, onClose);
  }, [onClose]);

  // Listen for character updates via WebSocket
  useEffect(() => {
    if (!socket) return;

    const handleCharacterUpdate = (data: { characterId: string; character?: Character }) => {
      // The same event is also sent to campaigns that merely hold a token for
      // this character, and those carry no sheet — reading it is not something
      // membership of *that* campaign entitles you to. Nothing to refresh here.
      if (!data.character) return;
      if (data.characterId === character.id) {
        console.log('Character updated - refreshing viewer');
        // A live update carries no owner; keep the one already loaded.
        const updated = data.character;
        setCharacter((previous) => ({ ...updated, user: updated.user ?? previous.user }));
      }
    };

    // Hit points changed at the table (the roster's +/- buttons) arrive as
    // `character.hp.updated`, carrying only the numbers. The character is
    // loaded again, so the sheet shows them and an edit opened from here
    // starts from the current version.
    const handleHpUpdate = (data: { characterId: string }) => {
      if (data.characterId !== character.id) return;
      api
        .getCharacter(character.id)
        .then(({ character: fresh }) => setCharacter(fresh))
        .catch((error: unknown) => console.error('Error refreshing character after an HP change:', errorSummary(error)));
    };

    socket.on('character.updated', handleCharacterUpdate);
    socket.on('character.hp.updated', handleHpUpdate);

    return () => {
      socket.off('character.updated', handleCharacterUpdate);
      socket.off('character.hp.updated', handleHpUpdate);
    };
  }, [socket, character.id]);

  // Check if user can edit
  const canEdit = user
    ? (membership ? canEditCharacter(user, character, membership) : canEditCharacterIn(user, character, campaign))
    : false;
  // Reading someone else's sheet is deliberate — the server lets any campaign
  // member do it. Rolling from it is not: those are their modifiers.
  const canRoll = user ? canRollAsCharacter(user, character, membership) : false;
  // The values a Horror d100 character held before its sheet was rebuilt are
  // shown to its owner and to the campaign's GM. The server sends them to
  // every reader, as it sent the old sheet's, so this decides only what is
  // shown. The role is read as canEditCharacterIn reads it.
  const viewerRole = membership?.role ?? campaign?.userRole ?? campaign?.memberships?.find((m) => m.userId === user?.id)?.role;
  const isGmViewer = viewerRole === 'GM';
  const showOriginalValues = character.userId === user?.id || isGmViewer;
  const requireLevelUpApproval = campaign?.requireLevelUpApproval ?? character.campaign?.requireLevelUpApproval ?? false;
  const levelUpWaitingForGm = !isGmViewer && requireLevelUpApproval && !character.levelUpApproved;
  const isGMEditingOtherCharacter =
    membership?.role === 'GM' && character.userId !== user?.id;

  // A change to the sheet as stored now, saved with the version it was read
  // at through the normal character update (the server checks owner or GM).
  // One at a time, so two quick taps do not refuse each other.
  const saveSheet = (change: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData) => {
    const run = saves.current.then(async () => {
      const { character: fresh } = await api.getCharacter(character.id);
      const { character: saved } = await api.updateCharacter(character.id, { data: change(fresh.data as FifthEditionCharacterData), updatedAt: fresh.updatedAt });
      setCharacter((previous) => ({ ...saved, user: saved.user ?? previous.user }));
      onCharacterChanged?.(saved);
    });
    saves.current = run.catch(() => undefined);
    return run;
  };
  const saveProblem = (error: unknown, fallback: string) =>
    apiErrorStatus(error) === 409 ? 'The character was changed meanwhile. Try again.'
      : apiErrorMessage(error) ?? (error instanceof Error ? error.message : fallback);

  const setFeatureUses = (index: number, name: string, used: number) => {
    setSheetProblem(null);
    // Shown at once; the stored sheet follows, or is loaded again if the save is refused.
    setCharacter((previous) => {
      try { return { ...previous, data: setFeatureUsed(previous.data as FifthEditionCharacterData, index, name, used) as unknown as Character['data'] }; } catch { return previous; }
    });
    void saveSheet((sheet) => setFeatureUsed(sheet, index, name, used)).catch((error: unknown) => {
      setSheetProblem(saveProblem(error, 'The uses could not be saved.'));
      void api.getCharacter(character.id).then(({ character: fresh }) => setCharacter((previous) => ({ ...fresh, user: fresh.user ?? previous.user }))).catch(() => undefined);
    });
  };

  // Inspiration given, taken or used: applied to the sheet as stored now, so a
  // GM's give and a player's use at the same time both count.
  const inspirationAsPoints = campaign?.inspirationAsPoints ?? character.campaign?.inspirationAsPoints ?? false;
  const adjustInspirationBy = (delta: number) => {
    setSheetProblem(null);
    const change = (sheet: FifthEditionCharacterData) => ({ ...sheet, inspiration: adjustInspiration(sheet.inspiration, delta, inspirationAsPoints) });
    setCharacter((previous) => ({ ...previous, data: change(previous.data as FifthEditionCharacterData) as unknown as Character['data'] }));
    void saveSheet(change).catch((error: unknown) => {
      setSheetProblem(saveProblem(error, 'The inspiration could not be saved.'));
      void api.getCharacter(character.id).then(({ character: fresh }) => setCharacter((previous) => ({ ...fresh, user: fresh.user ?? previous.user }))).catch(() => undefined);
    });
  };

  // Handle edit - open editor modal
  const handleEdit = () => {
    setShowEditor(true);
  };

  // Handle editor save - refresh character data
  const handleEditorSaved = async () => {
    try {
      const { character: updatedCharacter } = await api.getCharacter(character.id);
      setCharacter(updatedCharacter);
      onCharacterChanged?.(updatedCharacter);
    } catch (error) {
      console.error('Error refreshing character after save:', errorSummary(error));
    }
  };

  // Close editor modal
  const handleCloseEditor = () => {
    setShowEditor(false);
  };

  // Every open dialog hears Escape, so with the editor open over the sheet
  // the sheet leaves it to the editor.
  const modalRef = useFocusTrap(true, showEditor || showLevelUp || undoOpen || rest ? undefined : onClose);

  // Handle click-to-roll: rolls at the table, and says so when refused.
  // Named so the panel heads the entry with the character whose sheet this
  // is, not with whoever happens to be reading it.
  // The stat pressed pulses, and the result is said where the Dice log
  // cannot be seen (hooks/useRollFeedback.ts).
  const handleRoll = (expression: string, purpose: string) => {
    rollFeedback.sent();
    return tableRoll(
      { expression, purpose, characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) },
      (id) => rollFeedback.made(id, purpose || expression),
    );
  };

  // Passed to the sheet views only when this viewer may roll and there is a
  // table to roll at; without it the stats render as plain text. The
  // Characters page has no socket, so its sheets offer no rolls.
  const rollHandler = canRoll && socket ? handleRoll : undefined;

  // Offered wherever the sheet rolls and its system rolls a d20 twice for
  // advantage: 5E, and Fantasy d20's fortune and misfortune.
  const offersRollMode = !!rollHandler && systemSupportsAdvantage(character.gameSystem);

  // Spending follows the same rule as rolling. The server checks it again
  // (owner or GM), so this only decides whether the control is offered.
  const spendHitDie = canRoll && socket
    ? (index: number) => socket.emitHitDiceSpend({ characterId: character.id, index })
    : undefined;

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
            onEdit={canEdit ? handleEdit : undefined}
            onRoll={rollHandler}
            rollMode={rollMode}
            onSpendHitDie={spendHitDie}
            // The level-up assistant reads the campaign's class library: for the owner and the GM of a character in a campaign.
            onLevelUp={canEdit && character.campaignId ? () => setShowLevelUp(true) : undefined}
            levelUpDisabled={levelUpWaitingForGm}
            levelUpHint={levelUpWaitingForGm ? 'Waiting for your GM' : undefined}
            onUndoLevelUp={canEdit ? () => { setUndoProblem(null); setUndoOpen(true); } : undefined}
            onSetFeatureUses={canEdit ? setFeatureUses : undefined}
            onRest={canEdit ? (kind) => { setSheetProblem(null); setRest(kind); } : undefined}
            inspirationAsPoints={inspirationAsPoints}
            inspirationEffect={campaign?.inspirationEffect ?? character.campaign?.inspirationEffect}
            onUseInspiration={canEdit ? () => adjustInspirationBy(-1) : undefined}
            onAdjustInspiration={canEdit && isGmViewer ? adjustInspirationBy : undefined}
          />
        );
      case 'FANTASY_D20':
        return <FantasyD20CharacterView character={character} onEdit={canEdit ? handleEdit : undefined} onRoll={rollHandler} rollMode={rollMode} />;
      case 'HORROR_D100':
        return <HorrorD100CharacterView character={character} onEdit={canEdit ? handleEdit : undefined} onRoll={rollHandler} showOriginalValues={showOriginalValues} />;
      default:
        return <FlexibleCharacterSheetView character={character} onEdit={canEdit ? handleEdit : undefined} />;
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
        className={sheetNamesItself ? `${SHEET_SHELL_DIALOG.replace('max-w-6xl', 'max-w-[1040px]')}` : SHEET_SHELL_DIALOG}
      >
        {sheetNamesItself ? (
          <>
        {/* The 5E sheet names itself in its own header, so its dialog has no
            title bar: the title is for a screen reader alone, the close button
            sits in a slim strip above the sheet, with the GM's banner or Roll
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
                  You are viewing <strong>{ownerName}'s</strong> character as GM
                </p>
              </div>
            )}
            {offersRollMode && (
              <RollModeControl
                mode={rollMode}
                onChange={setRollMode}
                gameSystem={character.gameSystem}
                className="mr-auto"
              />
            )}
            {sheetProblem && <p role="alert" className="mr-auto text-sm text-danger-ink">{sheetProblem}</p>}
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
        <div data-sheet-shell="header" className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 p-3 sm:p-6 short:p-3 border-b border-moss-green/20 bg-parchment/30">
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
                  You are viewing <strong>{ownerName}'s</strong> character as GM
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
        <div data-sheet-shell="content" className={`flex-1 overflow-y-auto p-3 sm:p-6 short:p-3 ${sheetNamesItself ? 'pt-1 sm:pt-1 short:pt-1' : ''}`} onClickCapture={rollFeedback.onClickCapture}>
          <CharacterSheetErrorBoundary key={character.id} resetKey={character.updatedAt}>
            {renderCharacterSheet()}
          </CharacterSheetErrorBoundary>
        </div>

        {/* Footer. The 5E dialog closes from its corner and with Escape. */}
        {!sheetNamesItself && (
        <div data-sheet-shell="footer" className="flex items-center justify-end gap-3 p-2 sm:p-4 short:p-2 border-t border-moss-green/20 bg-parchment/30">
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

      {showLevelUp && (
        <LevelUpWizard
          character={character}
          onClose={() => setShowLevelUp(false)}
          onApplied={(saved) => {
            setShowLevelUp(false);
            setCharacter((previous) => ({ ...saved, user: saved.user ?? previous.user }));
            onCharacterChanged?.(saved);
          }}
        />
      )}

      {undoOpen && (
        <ConfirmDialog
          isOpen
          title="Undo level-up?"
          message={undoMessage(character)}
          confirmLabel="Undo level-up"
          variant="warning"
          isLoading={undoing}
          onCancel={() => setUndoOpen(false)}
          onConfirm={() => {
            setUndoing(true);
            setUndoProblem(null);
            // Taken back from the character as stored now, saved with the version it was read at.
            void api.getCharacter(character.id)
              .then(async ({ character: fresh }) => {
                const undone = undoLastLevelUp(fresh.data as FifthEditionCharacterData);
                if (!undone) throw new Error('This character has no level-up to undo.');
                const { character: saved } = await api.updateCharacter(character.id, { data: undone.sheet, updatedAt: fresh.updatedAt });
                setCharacter((previous) => ({ ...saved, user: saved.user ?? previous.user }));
                onCharacterChanged?.(saved);
                setUndoOpen(false);
              })
              .catch((error: unknown) => setUndoProblem(
                apiErrorStatus(error) === 409 ? 'The character was changed meanwhile. Try again.'
                  : apiErrorMessage(error) ?? (error instanceof Error ? error.message : 'The level-up could not be undone.'),
              ))
              .finally(() => setUndoing(false));
          }}
        >
          {undoProblem && <p role="alert" className="mt-2 text-sm text-danger-ink">{undoProblem}</p>}
        </ConfirmDialog>
      )}

      {rest && (
        <ConfirmDialog
          isOpen
          title={rest === 'short' ? 'Take a short rest?' : 'Take a long rest?'}
          message={restChanges(character, rest).length ? 'This changes:' : 'Nothing on the sheet changes.'}
          confirmLabel={rest === 'short' ? 'Short rest' : 'Long rest'}
          variant="info"
          isLoading={resting}
          onCancel={() => setRest(null)}
          onConfirm={() => {
            setResting(true);
            setSheetProblem(null);
            void saveSheet((sheet) => takeRest(sheet, rest).sheet)
              .then(() => setRest(null))
              .catch((error: unknown) => setSheetProblem(saveProblem(error, 'The rest could not be saved.')))
              .finally(() => setResting(false));
          }}
        >
          {restChanges(character, rest).length > 0 && (
            <ul className="mt-2 flex flex-col gap-1.5 text-sm text-ink">
              {restChanges(character, rest).map((line) => (
                <li key={line} className="grid grid-cols-[0.875rem_minmax(0,1fr)] gap-1.5">
                  <span className="mt-[0.4375rem] size-2 rounded-full bg-brand" aria-hidden="true" />
                  <span className="min-w-0">{line}</span>
                </li>
              ))}
            </ul>
          )}
          {sheetProblem && <p role="alert" className="mt-2 text-sm text-danger-ink">{sheetProblem}</p>}
        </ConfirmDialog>
      )}

      {/* Character Editor Modal */}
      {showEditor && (
        <CharacterSheetEditorModal
          character={character}
          onClose={handleCloseEditor}
          onSaved={handleEditorSaved}
        />
      )}
    </>
  );
}

/** What undoing the last level-up will do, said before it is done: fields changed by hand since stay. */
function undoMessage(character: Character): string {
  const data = character.data as FifthEditionCharacterData;
  const last = data.levelUps?.[data.levelUps.length - 1];
  const undone = undoLastLevelUp(data);
  if (!last || !undone) return 'This character has no level-up to undo.';
  const kept = undone.kept.length ? ` These fields were changed since and stay as they are: ${undone.kept.join(', ')}.` : '';
  return `This takes back level ${last.level} (${last.className} ${last.classLevel}): every field it wrote goes back to what it held before.${kept}`;
}

/** What a rest will change on the sheet as shown, said before it is taken. */
function restChanges(character: Character, kind: RestKind): string[] {
  return takeRest(character.data as FifthEditionCharacterData, kind).changes;
}
