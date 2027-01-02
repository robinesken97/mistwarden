// Added for Mistwarden on 2026-12-25.
/**
 * What a sheet at a table needs around it, whoever draws it: its live updates, the viewer's rights, its rolls (under the
 * public name, for the token, secret where they are), the taps' actions and dialogs, and the editor. Used by the panel
 * (SheetHost), by the play page, which brings its own rolls, and by the window that keeps the other systems
 * (CharacterSheetViewerModal).
 */

import type { Shown } from '@/utils/shown';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { TabId } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterEditor';
import CharacterSheetEditorModal from '@/components/character/CharacterSheetEditorModal';
import { useAskRoll } from './useAskRoll';
import { useSheetRollTerms } from './useSheetRollTerms';
import { useSheetView } from './useSheetView';
import type { PlayRolls } from '@/components/character/play/usePlayRolls';
import { useSheetActions, type SheetActionsOptions } from '@/components/character/useSheetActions';
import type { SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOnRejoin } from '@/hooks/useOnRejoin';
import { useRollFeedback } from '@/hooks/useRollFeedback';
import { rollForResult, rollForTotal, useTableRoll } from '@/hooks/useTableRoll';
import { api } from '@/services/api';
import { canEditCharacter, canEditCharacterIn, canRollAsCharacter } from '@/services/permissions';
import { MessageType, type Campaign, type CampaignMembership, type Character, type DiceRollEvent } from '@/types';
import { tableDieRoll } from '@/utils/dieRolls';
import { errorSummary } from '@/utils/errors';
import { foretoldFromRoll } from '@/utils/foretold';
import { hitDieSpendAtTable } from '@/utils/hitDice';
import { systemSupportsAdvantage } from '@/utils/rollModes';
import { playsSheet, standInNote, useStandIns } from '@/utils/standIns';

interface SheetHostOptions {
  character: Character;
  membership?: CampaignMembership;
  campaign?: Campaign | null;
  /** The name rolls go under, when the sheet was opened from a token that may not be named in front of everyone. */
  publicName?: string;
  /** Rolls go to the GM alone: opened from a token on a map the table is not on. */
  secretRolls?: boolean;
  /** The token the sheet was opened from, on its map: the server names its rolls by it and keeps a hidden token's secret. */
  rollToken?: Pick<DiceRollEvent, 'tokenId' | 'mapId'>;
  onCharacterChanged?: (character: Character) => void;
  /** Whether the sheet can be seen now: one kept in a folded panel leaves death saves to the table's notice. */
  shown?: Shown;
  /** The character where the caller holds it, to read it again itself. */
  state?: [Character, Dispatch<SetStateAction<Character>>];
  /** Rolls of the caller's own, with or without a table (the play page's): they stand in for the socket's. */
  own?: PlayRolls & Pick<SheetActionsOptions, 'logLine' | 'spendHitDie' | 'socket'>;
}

export function useSheetHost({ character: initialCharacter, membership, campaign, publicName, secretRolls = false, rollToken, onCharacterChanged, shown, state, own }: SheetHostOptions) {
  const { user } = useAuth();
  // Optional: this modal opens both from the campaign roster, where there is a
  // websocket, and from the character gallery, where there is not. Live updates
  // and click-to-roll are a bonus in the first case rather than a requirement.
  const ws = useOptionalWebSocket();
  const socket = ws?.socket;
  const tableRoll = useTableRoll(socket);
  const rollFeedback = useRollFeedback(socket);
  const held = useState(initialCharacter);
  const [character, setCharacter] = state ?? held;
  const [showEditor, setShowEditor] = useState(false);
  /** Where the editor opens, for an opener that is about one step. */
  const [editStep, setEditStep] = useState<string>();
  const editorSection = useState<TabId>('character');
  // The owner's name comes with the character: GET /api/characters/:id names
  // its owner to anyone who may read it. Asking GET /api/users/:id instead was
  // refused for anyone but the owner and an admin.
  const ownerName = character.userId === user?.id
    ? 'You'
    : character.user?.displayName ?? 'Unknown Player';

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
  }, [socket, character.id, setCharacter]);

  // What changed while the connection was away is not sent again.
  useOnRejoin(ws?.joinedEpoch ?? 0, () => {
    api.getCharacter(character.id)
      .then(({ character: fresh }) => setCharacter(fresh))
      .catch((error: unknown) => console.error('Error refreshing character after a reconnect:', errorSummary(error)));
  });

  // Check if user can edit
  useStandIns((s) => s.held);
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
  // Looking through a player's eyes, the sheet offers the DM nothing of their own.
  const previewing = useTableChrome((s) => s.playerPreview);
  const showOriginalValues = playsSheet(user?.id, character) || isGmViewer;
  const isGMEditingOtherCharacter =
    membership?.role === 'GM' && character.userId !== user?.id;

  // Handle edit - open editor modal
  const handleEdit = (step?: string) => {
    setEditStep(step);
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
  // Real dice (useSheetView): the actions roll nothing; what the sheet must know is asked for.
  const { realDice } = useSheetView(character.id);
  const asked = useAskRoll();
  const termsOf = useSheetRollTerms(character);
  const actions = useSheetActions({
    character,
    setCharacter,
    campaign,
    canEdit,
    shown,
    // Without a campaign the owner is their own GM: they give themselves inspiration and XP, which the server accepts from the owner.
    isGm: (isGmViewer && !previewing) || (!character.campaignId && character.userId === user?.id),
    // The server rolls the die and heals, filed as this sheet files its rolls.
    spendHitDie: canRoll && socket
      ? (index: number) => socket.emitHitDiceSpend(hitDieSpendAtTable(character.id, index, { characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) }))
      : undefined,
    // A cast is said in the chat, never as a roll: no dice log entry, sound or roll mode. The server names the creature
    // and sends the line where this sheet's rolls go.
    logLine: canRoll && socket
      ? async (text: string, secret?: boolean) => (await socket.sendChatMessage({
        content: text,
        sheet: { characterId: character.id, ...rollToken, ...(secretRolls || secret ? { secret: true } : {}) },
        type: MessageType.PLAYER,
        clientId: `cast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      })).ok
      : undefined,
    ownsCharacter: playsSheet(user?.id, character),
    viewerId: user?.id,
    // A cast's damage, an item's roll and the concentration save say their total in the line; a secret roll's never goes in the chat.
    rollTotal: canRoll && socket
      ? async (expression, purpose, damageParts, castEventId) => {
        const total = await rollForTotal(socket, tableRoll, { expression, purpose, damageParts, ...termsOf(expression, purpose), castEventId, sheetId: character.id, characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) });
        return secretRolls ? null : total;
      }
      : undefined,
    // A foretold d20 of this character as the roll's d20 (the server takes it out of the sheet), and the d20s of a long rest or a re-roll, secret to the owner and the GM.
    rollForetold: canRoll && socket
      ? (value, expression, purpose) => tableRoll(
        { expression, purpose, ...termsOf(expression, purpose), characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}), foretold: { characterId: character.id, value } },
        (id) => rollFeedback.made(id, purpose || expression),
      )
      : undefined,
    // A feature's die, a granted die or an extra d20 on a roll of this sheet: the server pays and rolls it.
    rollWithDie: canRoll && socket
      ? (use, expression, purpose) => tableRoll(
        { ...tableDieRoll(character.id, use, expression, purpose), ...termsOf(expression, purpose), characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) },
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
    rollName: publicName ?? character.name,
    // The sheet's own roll (below): called on a press, never while this renders.
    onRoll: canRoll && socket ? (...roll) => handleRoll(...roll) : undefined,
    // A caller's own rolls say each of these their way; a hit die off the table is rolled here and saved.
    ...(own && {
      hitDiceBySave: true,
      spendHitDie: canRoll ? own.spendHitDie : undefined,
      logLine: own.logLine,
      rollTotal: canRoll ? own.rollTotal : undefined,
      rollForetold: canRoll ? own.rollForetold : undefined,
      rollWithDie: canRoll ? own.rollWithDie : undefined,
      rollForetoldDice: canRoll ? own.rollForetoldDice : undefined,
      socket: canRoll ? own.socket : null,
      onRoll: canRoll ? own.roll : undefined,
    }),
    ...(canRoll && !isGmViewer && campaign?.automation?.dice === 'table' && { askSaves: asked.total }),
    ...(realDice && canRoll && {
      askTotal: asked.total,
      askTyped: asked.typedRoll,
      rollTotal: undefined,
      rollForetold: undefined,
      rollWithDie: undefined,
      rollForetoldDice: asked.dice,
      spendHitDie: undefined,
      hitDiceBySave: true,
      onRoll: undefined,
    }),
  });
  const { sheetProblem, sheetProps: levels } = actions;
  // A refused change is also said as a message where the user is: the line in the header is out of sight from a potion or a spell further down.
  const { showToast } = useToast();
  useEffect(() => { if (sheetProblem) showToast(sheetProblem, 'error'); }, [sheetProblem, showToast]);

  // Whose sheet it is, for the server to name it by. The reroll rules of a 5E sheet's features count (Halfling Lucky); the server refuses the field for another system.
  const rollsFor = { sheetId: character.id, ...(character.gameSystem === 'FIFTH_EDITION' && { characterId: character.id }) };

  // Handle click-to-roll: rolls at the table, and says so when refused.
  // Named so the panel heads the entry with the character whose sheet this
  // is, not with whoever happens to be reading it.
  // The stat pressed pulses, and the result is said where the Dice log
  // cannot be seen (hooks/useRollFeedback.ts).
  const handleRoll: SheetRollHandler = (expression, purpose, damageParts, weapon) => {
    rollFeedback.sent();
    return tableRoll(
      { expression, purpose, damageParts, ...termsOf(expression, purpose), ...(weapon && { weapon }), ...rollsFor, characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) },
      (id) => rollFeedback.made(id, purpose || expression),
    );
  };

  // Passed to the sheet views only when this viewer may roll and there is a
  // table to roll at; without it the stats render as plain text. The
  // Characters page has no socket, so its sheets offer no rolls.
  const rollHandler = canRoll && (own || socket) ? own?.roll ?? handleRoll : undefined;

  // An attack rolled for its result, so the 5E sheet can tell a natural 20 (its damage chips then roll the critical hit).
  const rollForAttack = async (expression: string, purpose: string) => {
    let made = false;
    rollFeedback.sent();
    const result = await rollForResult(socket!, async (roll, onMade) => {
      made = await tableRoll(roll, (id) => { rollFeedback.made(id, purpose || expression); onMade?.(id); });
      return made;
    }, { expression, purpose, ...termsOf(expression, purpose), ...rollsFor, characterName: publicName ?? character.name, ...rollToken, ...(secretRolls ? { secret: true } : {}) });
    return { made, result };
  };

  // Offered wherever the sheet rolls and its system rolls a d20 twice for
  // advantage: 5E, and Fantasy d20's fortune and misfortune.
  const offersRollMode = !!rollHandler && systemSupportsAdvantage(character.gameSystem);

  return {
    character, ownerName, canEdit, showOriginalValues, isGMEditingOtherCharacter,
    actions: { ...actions, sheetProps: { ...actions.sheetProps, offTable: own && !own.atTable, standInNote: standInNote(character, user?.id, campaign?.memberships) } },
    onEdit: canEdit ? handleEdit : undefined,
    rollHandler,
    rollTerms: termsOf,
    onRollForResult: rollHandler ? own?.rollForResult ?? rollForAttack : undefined,
    offersRollMode,
    onClickCapture: own?.onClickCapture ?? rollFeedback.onClickCapture,
    /** One of its dialogs or its editor is open and takes Escape. */
    dialogOpen: showEditor || actions.dialogOpen || !!asked.dialog,
    dialogs: (
      <>
        {actions.dialogs}
        {asked.dialog}
        {showEditor && <CharacterSheetEditorModal character={character} onClose={handleCloseEditor} onSaved={handleEditorSaved} sectionState={editorSection} isDm={isGmViewer}
          edit={{ onLevelUp: levels.onLevelUp, levelUpOff: levels.levelUpOff, onUndoLevelUp: levels.onUndoLevelUp, onChange: levels.onChangeOrigin, step: editStep }} />}
      </>
    ),
  };
}
