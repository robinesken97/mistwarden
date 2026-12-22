/**
 * Character Sheet Viewer Modal
 */

import { hitDieSpendAtTable } from '@/utils/hitDice';
import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Shield, Play, User as UserIcon } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useAuth } from '@/contexts/AuthContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { rollForResult, rollForTotal, useTableRoll } from '@/hooks/useTableRoll';
import { foretoldFromRoll } from '@/utils/foretold';
import { tableDieRoll } from '@/utils/dieRolls';
import type { SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import { useToast } from '@/contexts/ToastContext';
import { useRollFeedback } from '@/hooks/useRollFeedback';
import { canEditCharacter, canEditCharacterIn, canRollAsCharacter } from '@/services/permissions';
import { api } from '@/services/api';
import { MessageType, type Campaign, type Character, type CampaignMembership, type DiceRollEvent } from '@/types';
import { gameSystemName, isSupportedOrNoSystem } from '@/constants/game-systems';

// Import view components
import { FifthEditionCharacterView } from '../character-sheets/fifth-edition/FifthEditionCharacterView';
import FantasyD20CharacterView from '../character-sheets/fantasy-d20/FantasyD20CharacterView';
import HorrorD100CharacterView from '../character-sheets/horror-d100/HorrorD100CharacterView';
import { FlexibleCharacterSheetView } from '../character-sheets/flexible/FlexibleCharacterSheetView';
import { UnsupportedSystemSheet } from '../character-sheets/UnsupportedSystemSheet';
import { CharacterSheetErrorBoundary } from '../character-sheets/ErrorBoundary';
import { RollModeControl } from '../character-sheets/RollModeControl';
import { systemSupportsAdvantage } from '@/utils/rollModes';
import { PLACE_SPELL_AREA_EVENT } from '@/utils/spells';

// Import editor modal
import CharacterSheetEditorModal from './CharacterSheetEditorModal';
import { SHEET_SHELL_DIALOG, SHEET_SHELL_OVERLAY } from './sheetShell';
import { errorSummary } from '@/utils/errors';
import { useSheetActions } from './useSheetActions';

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
  const isGMEditingOtherCharacter =
    membership?.role === 'GM' && character.userId !== user?.id;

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

  // Rests, inspiration, uses, level up and the Roll mode (useSheetActions.tsx).
  // Spending a hit die follows the same rule as rolling; the server checks it
  // again (owner or GM), so this only decides whether it is offered.
  const actions = useSheetActions({
    character,
    setCharacter,
    campaign,
    canEdit,
    isGm: isGmViewer,
    // The server rolls the die and heals, filed as this sheet files its rolls.
    spendHitDie: canRoll && socket
      ? (index: number) => socket.emitHitDiceSpend(hitDieSpendAtTable(character.id, index, { characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) }))
      : undefined,
    // A cast is said in the chat, never as a roll: no dice log entry, sound, roll mode or secret handling.
    logLine: canRoll && socket
      ? async (text: string, secret?: boolean) => {
        const line = {
          content: `${publicName ?? character.name} ${text}`,
          type: MessageType.PLAYER as const,
          clientId: `cast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        };
        if (!secret) return (await socket.sendChatMessage(line)).ok;
        // A secret line is whispered to the GM and the owner; there is nobody to tell where the GM keeps the sheet.
        const members = campaign?.memberships;
        if (!members) return false;
        const to = members.map((m) => m.userId).filter((id, i) => id !== user?.id && (members[i].role === 'GM' || id === character.userId));
        const sent = await Promise.all(to.map((recipientId) => socket.sendChatMessage({ ...line, clientId: `${line.clientId}-${recipientId}`, recipientId })));
        return sent.every((answer) => answer.ok);
      }
      : undefined,
    ownsCharacter: !!user && character.userId === user.id,
    // A cast's damage, an item's roll and the concentration save say their total in the line; a secret roll's never goes in the chat.
    rollTotal: canRoll && socket
      ? async (expression, purpose, damageParts) => {
        const total = await rollForTotal(socket, tableRoll, { expression, purpose, damageParts, characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) });
        return secretRolls ? null : total;
      }
      : undefined,
    // A foretold d20 of this character as the roll's d20 (the server takes it out of the sheet), and the d20s of a long rest or a re-roll, secret to the owner and the GM.
    rollForetold: canRoll && socket
      ? (value, expression, purpose) => tableRoll(
        { expression, purpose, characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}), foretold: { characterId: character.id, value } },
        (id) => rollFeedback.made(id, purpose || expression),
      )
      : undefined,
    // A feature's die, a granted die or an extra d20 on a roll of this sheet: the server pays and rolls it.
    rollWithDie: canRoll && socket
      ? (use, expression, purpose) => tableRoll(
        { ...tableDieRoll(character.id, use, expression, purpose), characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) },
        (id) => rollFeedback.made(id, purpose || expression),
      )
      : undefined,
    rollForetoldDice: canRoll && socket
      ? async (count) => {
        const rolled = await rollForResult(socket, tableRoll, { expression: `${count}d20`, purpose: 'Foretold rolls', characterName: publicName ?? character.name, secret: true });
        return rolled ? foretoldFromRoll(rolled.breakdown, count) : null;
      }
      : undefined,
    onCharacterChanged,
    // Death saves at the table: rolled and accepted over the campaign's socket.
    socket: canRoll && socket ? socket : null,
    // The concentration save the server rolls goes as this sheet's rolls do: for its token, secret where they are.
    rollContext: { ...rollToken, ...(secretRolls ? { secret: true } : {}) },
  });
  const { rollMode, setRollMode, sheetProblem } = actions;
  // A refused change is also said as a message where the user is: the line in the header is out of sight from a potion or a spell further down.
  const { showToast } = useToast();
  useEffect(() => { if (sheetProblem) showToast(sheetProblem, 'error'); }, [sheetProblem, showToast]);

  // Every open dialog hears Escape, so with the editor open over the sheet
  // the sheet leaves it to the editor.
  const modalRef = useFocusTrap(true, showEditor || actions.dialogOpen ? undefined : onClose);

  // The reroll rules of a 5E sheet's features count (Halfling Lucky); the server refuses the field for another system.
  const rollsFor = character.gameSystem === 'FIFTH_EDITION' ? { characterId: character.id } : {};

  // Handle click-to-roll: rolls at the table, and says so when refused.
  // Named so the panel heads the entry with the character whose sheet this
  // is, not with whoever happens to be reading it.
  // The stat pressed pulses, and the result is said where the Dice log
  // cannot be seen (hooks/useRollFeedback.ts).
  const handleRoll: SheetRollHandler = (expression, purpose, damageParts, weapon) => {
    rollFeedback.sent();
    return tableRoll(
      { expression, purpose, damageParts, ...(weapon && { weapon }), ...rollsFor, characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) },
      (id) => rollFeedback.made(id, purpose || expression),
    );
  };

  // Passed to the sheet views only when this viewer may roll and there is a
  // table to roll at; without it the stats render as plain text. The
  // Characters page has no socket, so its sheets offer no rolls.
  const rollHandler = canRoll && socket ? handleRoll : undefined;

  // An attack rolled for its result, so the 5E sheet can tell a natural 20 (its damage chips then roll the critical hit).
  const rollForAttack = async (expression: string, purpose: string) => {
    let made = false;
    rollFeedback.sent();
    const result = await rollForResult(socket!, async (roll, onMade) => {
      made = await tableRoll(roll, (id) => { rollFeedback.made(id, purpose || expression); onMade?.(id); });
      return made;
    }, { expression, purpose, ...rollsFor, characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) });
    return { made, result };
  };

  // Offered wherever the sheet rolls and its system rolls a d20 twice for
  // advantage: 5E, and Fantasy d20's fortune and misfortune.
  const offersRollMode = !!rollHandler && systemSupportsAdvantage(character.gameSystem);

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
            onRollForResult={rollHandler ? rollForAttack : undefined}
            {...actions.sheetProps}
            // The 5E sheet draws Roll mode in its own header, where it rolls.
            onRollModeChange={offersRollMode ? setRollMode : undefined}
          />
        );
      case 'FANTASY_D20':
        return <FantasyD20CharacterView character={character} onEdit={canEdit ? handleEdit : undefined} onRoll={rollHandler} rollMode={rollMode} trackEncumbrance={actions.sheetProps.trackEncumbrance} />;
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

      {actions.dialogs}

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
