/**
 * What a 5E sheet does at the table besides rolling: rests, inspiration, a
 * feature's uses, spending a hit die, level up and undoing it, and the Roll
 * mode. Lifted out of the sheet viewer so another page that shows a sheet can
 * offer the same with the same rules; it renders `dialogs` (the rest and
 * undo confirmations, the level-up assistant) and spreads `sheetProps` on
 * the sheet (components/sheet/Sheet).
 *
 * Every change is applied to the character as stored now and saved with the
 * version it was read at, one at a time, so two quick taps do not refuse each
 * other. Who may do what is decided by the caller (`canEdit`, `isGm`,
 * `canSpendHitDice`); the server checks it again.
 */

import { abilityList, bonusesStayed } from '@/utils/sheetSaveRefusal';
import type { HitDieRoll } from '@/utils/hitDice';
import { useLayoutEffect, useRef, useState, type Dispatch, type ReactElement, type SetStateAction } from 'react';
import { Heart } from 'lucide-react';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { DieIcon } from '@/components/ui';
import StateIcon from '@/components/ui/StateIcon';
import type { AskLook } from '@/components/sheet/useAskRoll';
import { carriedGlyph } from '@/utils/libraryRowContent';
import { choiceSymbol } from '@/utils/optionIcons';
import { dieForExpression } from '@/utils/rollFormula';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import { CampaignRole } from '@/types';
import type { Campaign, Character, CharacterHpUpdateEvent, InspirationEffect, TypedRoll } from '@/types';
import { useTableCards } from '@/stores/tableCardsStore';
import { longRestHeals } from '@/utils/rules/tableRules';
import type { Advancement } from '@/types/librarySources';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { RollMode } from '@/utils/rollModes';
import { apiErrorMessage, apiErrorCode, apiErrorStatus } from '@/utils/errors';
import type { ChoiceChange } from '@/services/api';
import { HitDice } from '@/components/sheet/tab-sheet/Rest';
import { hitDiceViews } from '@/components/sheet/tab-sheet/rest/model';
import RestWindow from './RestWindow';
import { ChoicePart } from './FeatureChoice';
import { addPicks, withPicks, type FeaturePicks } from '@/utils/featureChoices';
import { restSwaps, sheetChoices } from '@/utils/rules/effects/choices';
import { restNotes, restRows } from '@/utils/restRows';
import LevelUpWizard from '../character-sheets/fifth-edition/levelUp/LevelUpWizard';
import ChangeOriginWindow, { type ChangeDone } from './changeOrigin/ChangeOriginWindow';
import OriginUndoDialog from './changeOrigin/OriginUndoDialog';
import { useUndo, type Taken } from '@/stores/undoStore';
import { undoChange, type UndoAsked, type UndoneChange } from './changeOrigin/undoChange';
import type { OriginChange } from '@/utils/originChange';
import { undoLastLevelUp } from '@/utils/levelUp';
import UndoLevelUpDialog from '@/components/character/UndoLevelUpDialog';
import { setFeatureUsed, takeRest, type RestKind, type RestTable } from '@/utils/featureUses';
import { foretoldFeature, foretoldRolled, spendForetold, withForetoldRolls } from '@/utils/foretold';
import type { DieUse, HeldDie } from '@/utils/featureBlocks';
import { adjustInspiration } from '@/utils/inspiration';
import { setFortuneDice, spendFortuneDie } from '@/utils/fortuneDice';
import { exhaustionRuleOf, readGrantedDice, sameGrantedDie } from '@/utils/rules/fifthEdition';
import { randomId } from '@/utils/uuid';
import { lineText, rollText } from '@/utils/logLine';
import { spellKey } from '@/utils/rules/effects/srdSpells';
import {
  addEffect, awardXp, takeBackXp, castText, changeCoins, exchangeCoins, changeExhaustion, changeHitPoints, concentratesOn, concentrationMode, consumeNamedItem, dropConcentrationSave, endConcentration, endEffect,
  ammoChargesMode, arcaneRecovery, chargedUseRoll, levelName, markSlot, nextLevelXp, recordRiderUses, recoverSlots, resetRiderUse, setMaxHitPoints, sheetAfterSpend, slotsOnCastMode, spendHitDie as countHitDie, spendHitDieAndHeal, takeBackRiderUse, setItemCharges, itemChargesUsed, spendNamedItemCharge, startConcentration,
  xpText,
  equipSlotsMode, pickArmor, pickAttuned, pickHand, pickWorn, takeOffHeld, takenOffLine, followSheet, typeStat, markWeapon, setItemQuantity, addItems, changeItem, removeItem, seenRow, setPrepared, settleDerivedStats, toggleCondition, toggleDeathSave, xpReachesNextLevel, type HandEffectUntil, type SlotPool,
} from '@/utils/sheetMechanics';
import type { SheetRollHandler } from '../character-sheets/useSheetRolls';
import { pickConflict, type CastRequest, type PendingHeal, type SheetLive } from '../character-sheets/fifth-edition/sheetLive';
import type { SheetForetold } from '../character-sheets/fifth-edition/components/ForetoldRolls';
import type socketClient from '@/services/socket';
import { changeHitPointsWithDeathSaves, heldPatch } from '@/utils/sheetMechanics';
import { setInnateUsed } from '@/utils/innateSpells';
import { spellTable, tableHint, tableResult } from '@/utils/rules/effects/srdTables';
import { deathSpellHint } from '@/utils/rules/effects/revival';
import { useDeathSaves, useSheetShowsDeathSaves } from './useDeathSaves';
import type { Shown } from '@/utils/shown';
import { useTokenOf } from './useEscape';
import { useFeaturePools } from './useFeaturePools';
import { useDeathActions } from './useDeathActions';
import { useSheetForm } from './useSheetForm';
import { heldForm, type SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import { concentrationJudged, concentrationSaveRoll, useConcentrationSave } from './useConcentrationSave';
import { DEAD_NOT_HEALED, deathSavesMode, effectiveMaxHitPoints, sheetIsDead } from '@/utils/rules/hitPoints';
import { collectModifiers, hpMaxBonus } from '@/utils/rules/effects/evaluate';
import { castsFreely, withoutConcentration } from '@/utils/rules/effects/spellMods';
import { maximizedDice, OVERCHANNEL, overchannelSelfDamage } from '@/utils/rules/effects/castingOptions';
import type { DamageRollPart } from '@/utils/rules/effects/damageParts';
import { useEffectsOfCharacter, useGameStore, useTokenConditions } from '@/stores/gameStore';
import { casterEffect, marksTarget } from '@/utils/castEffect';
import { isDown } from '@/utils/rules/targetContext';
import { withAutomationDefaults } from '@/constants/automation';
import type { CampaignAutomation } from '@/types/librarySources';
import { mappingsOnSheet } from '@/utils/rules/effects/mappingsOnSheet';
import { mappingName } from '@/utils/rules/effects/resync';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { useAttackTarget } from '../character-sheets/fifth-edition/components/AttacksList';
import { castsThisTurn, castTurnKey, DISPEL_MAGIC, noteCast, noteDispelCast, spellTurnWarning } from '@/utils/spellTurn';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { featureHealOf, healExpression, healSpent } from '@/utils/rules/effects/heal';
import { hitDieHealing } from '@/utils/rules/effects/rest';
import { treatForHitDie } from '@/utils/rules/hitDiceRules';
import { equipChangeOf, equipFootOf } from '@/utils/equipChange';
import { movementRule } from '@/utils/movementCost';
import { equipRulesOf } from '@/utils/rules/equipCosts';
import { castMaterials, withoutMaterials } from '@/utils/rules/effects/castMaterials';
import { lastLongRestOf, longRestSince, longRestTooSoon } from '@/utils/rules/dayRules';
import { restMinutes, restTakes, tableRulesOf, type TableRules } from '@/utils/rules/tableRules';
import { useItemActions, type TellItemCast } from './useItemActions';
import { playedGameSystem } from '@/constants/game-systems';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import { tellCast, type ToldCast } from '@/components/sheet/target/tell';
import { standsInFor } from '@/utils/standIns';

/** Metamagic on a roll or a save, which a cast that is only told has none of: the server refuses it there. */
const ROLLED_OPTIONS: ReadonlySet<string> = new Set(['Careful Spell', 'Empowered Spell', 'Heightened Spell']);


export interface SheetActionsOptions {
  character: Character;
  setCharacter: Dispatch<SetStateAction<Character>>;
  /** The campaign the sheet is read in, for its inspiration and level-up rules; the character's own otherwise. */
  campaign?: Campaign | null;
  /** Owner or GM: rests, uses, inspiration Use, level up and undo. */
  canEdit: boolean;
  /** The campaign's GM: gives and takes inspiration, and levels up without approval. */
  isGm: boolean;
  /** Says no for a sheet kept in a folded or covered panel: the table's notice then shows its death saves. */
  shown?: Shown;
  /** Spends a hit die at the table: the server rolls it and heals (`character.hitdice.spend` with heal); omitted where the sheet cannot roll there. */
  spendHitDie?: (index: number, roll: HitDieRoll) => void | Promise<unknown>;
  /** Off the table (the play page with none joined): the page rolls the die and the spend and healing are a saved change to the sheet. `spendHitDie` wins where given. */
  hitDiceBySave?: boolean;
  /** Says a line in the table chat, never as a roll (a cast); true when it was posted. Omitted where the sheet cannot say it. */
  /** `secret`: the line of a spell that runs hidden, for the DMs only (the chat's `sheet.secret`). */
  logLine?: (text: string, secret?: boolean) => Promise<boolean>;
  /** Rolls at the table (or the page's own log) and gives the total; null when it was not made or not heard. Omitted where the sheet cannot roll. */
  rollTotal?: (expression: string, purpose: string, damageParts?: DamageRollPart[], castEventId?: string) => Promise<number | null>;
  /** Real dice: the player's own total for a roll the sheet acts on; null where they cancel. */
  askTotal?: (expression: string, purpose: string, look: AskLook) => Promise<number | null>;
  /** The same for the saves the table asks alone: a campaign that rolls at the table. */
  askSaves?: (expression: string, purpose: string, look: AskLook) => Promise<number | null>;
  /** Real dice, for a roll the server takes as typed (useAskRoll `typedRoll`). */
  askTyped?: (expression: string, purpose: string, look: AskLook) => Promise<TypedRoll | null>;
  /**
   * Rolls a d20 test with foretold d20 `value` as its d20 (utils/foretold.ts) and spends the value, both checked by the server (at a table in the
   * roll itself, elsewhere by `POST /characters/:id/foretold/spend` before the page rolls); true when it was spent and rolled, false when not. Omitted where the sheet cannot roll.
   */
  rollForetold?: (value: number, expression: string, purpose: string) => Promise<boolean>;
  /** Rolls a roll-menu row that spends a feature (utils/dieRolls.ts), the server paying for it; true when made. Omitted where the sheet cannot roll. */
  rollWithDie?: (use: DieUse, expression: string, purpose: string) => Promise<boolean>;
  /** Rolls `count` d20 for the owner and the GM alone (a secret roll at a table) and gives them; null when not rolled. Omitted where the sheet cannot roll. */
  rollForetoldDice?: (count: number) => Promise<number[] | null>;
  /** This client is the character's owner's: the one that rolls a concentration save by itself in auto mode (a GM who can roll for the character leaves it to the owner). */
  ownsCharacter?: boolean;
  /** Who looks at the sheet: a player casts at the table with a token they control. */
  viewerId?: string;
  /** Told of each version of the character a change saved. */
  onCharacterChanged?: (character: Character) => void;
  /** The joined table's socket: death saves rolled and accepted there. Omitted where none is joined. */
  socket?: typeof socketClient | null;
  /** The token a roll the server makes is for, and a secret roll: as the page's own rolls go (the concentration save). */
  rollContext?: { tokenId?: string; mapId?: string; secret?: boolean };
  /** The name the page files rolls under, with `rollContext` (the dialog at a token; absent: the character's own name, filled in by the server). */
  rollName?: string;
  /** The sheet's own roll, for the dice an item's cast dialog shows. */
  onRoll?: SheetRollHandler;
}

/** The view props these actions fill. */
export interface SheetActionProps {
  rollMode: RollMode;
  onRollModeChange: (mode: RollMode) => void;
  onSpendHitDie?: (index: number, roll: HitDieRoll) => void | Promise<unknown>;
  /** For this class, where one is named. */
  onLevelUp?: (className?: string) => void;
  levelUpDisabled: boolean;
  levelUpHint?: string;
  /** Why no level can be gained with this sheet, which need not be saved yet; undefined where one can. */
  levelUpOff: (sheet: FifthEditionCharacterData) => string | undefined;
  onUndoLevelUp?: () => void;
  /** Opens the window that trades the species, the background or this class for another one. */
  onChangeOrigin?: (what: OriginChange['what'], of?: string) => void;
  /** The DM's yes to the next level, where the campaign asks for it (Campaign.requireLevelUpApproval), and whether it is given. */
  onAllowLevelUp?: (allow: boolean) => void;
  levelUpAllowed?: boolean;
  onSetFeatureUses?: (index: number, name: string, used: number) => void;
  /** Takes in the character a pick of a feature's choice saved (POST /characters/:id/choices); for the owner and the GM, who alone may choose. */
  onChoicesChanged?: (character: Character) => void;
  onRest?: (kind: RestKind) => void;
  /** Whether the campaign tracks what a character carries; off, the sheet hides the weight and capacity. */
  trackEncumbrance: boolean;
  inspirationAsPoints: boolean;
  inspirationEffect?: InspirationEffect;
  onUseInspiration?: () => void;
  onAdjustInspiration?: (delta: number) => void;
  inspirationAllies?: ReadonlyArray<{ id: string; name: string }>;
  onGiveInspiration?: (to: string) => void;
  /** Hit points, slots, casting, items, coins, conditions and XP by tap; for the owner and the GM. */
  live?: SheetLive;
  /** How the campaign levels; absent for a sheet without one, which shows its XP as it always did. */
  advancement?: Advancement;
  /** The campaign's automation and rule parameters, for conditions on rolls and exhaustion on speed, and the conditions on the character's tokens. */
  rollRules: { automation?: unknown; rules?: unknown; tokenConditions?: string[]; secret?: boolean; edition?: string };
  /** The d20s a foretelling feature rolled: used on a roll, spent on another's, rolled again, typed in. For the owner and the GM. */
  foretold?: SheetForetold;
  /** Rolls a row of the roll menu that spends a feature; absent where the sheet cannot roll or the viewer may not spend. */
  rollWithDie?: (use: DieUse, expression: string, purpose: string) => void;
  /** Gives up a granted die whose time is over; for the owner and the GM. */
  onDropDie?: (die: HeldDie) => void;
  /** The form's values while the sheet holds one (useSheetForm.ts). */
  form?: SheetForm;
  onRevertForm?: () => void;
  /** The table's rule: a creature in a form may cast a new spell. */
  castInForm?: boolean;
}

export interface SheetActions {
  /** For Sheet. */
  sheetProps: SheetActionProps;
  rollMode: RollMode;
  setRollMode: (mode: RollMode) => void;
  /** The last change that could not be saved, said where the sheet shows it. */
  sheetProblem: string | null;
  /** A confirmation or the assistant is open: the page's own Escape leaves it to them. */
  dialogOpen: boolean;
  /** Render once, outside the sheet. */
  dialogs: React.ReactNode;
}

/** How often a save is tried again on what is stored now when another client saved first. */
const SAVE_RETRIES = 5;

/** The chosen slot levels that are still spent, as many of each as are. */
function fittingSlots(chosen: readonly number[], spent: ReadonlyArray<{ level: number; expended: number }>): number[] {
  const out: number[] = [];
  for (const level of chosen) {
    if (out.filter((l) => l === level).length < (spent.find((s) => s.level === level)?.expended ?? 0)) out.push(level);
  }
  return out;
}

/** What a player reads after a level-up whose increase the server did not take (`scoreBonusesKept`). */
export const increaseNotTaken = (abilities: readonly string[]): string =>
  `The new level is saved, but not its increase to ${abilityList(abilities)}. Ask your DM to add it.`;

/** The toasts, or nothing where no provider stands (a sheet shown on its own); useToast throws there, after its one hook call. */
function useOptionalToasts(): Partial<ReturnType<typeof useToast>> {
  try { return useToast(); } catch { return {}; }
}
export const useOptionalToast = () => useOptionalToasts().showToast;

/** The undo toasts of each character's changes of class, race or background, the oldest first: they outlive the sheet that showed them. */
const originToasts = new Map<string, string[]>();

const inventoryStays = (isGm: boolean, /** The change traded the gear, and that is not taken back. */ traded = false) => `${isGm ? 'The' : 'Your'} inventory ${traded ? 'was changed since and stays as it is now. The gear from before does not come back.' : 'stays as it is now.'}`;

const saveProblem = (error: unknown, fallback: string) =>
  apiErrorStatus(error) === 409 ? 'The character kept changing meanwhile, so this change was not saved. Try again.'
    : apiErrorMessage(error) ?? (error instanceof Error ? error.message : fallback);

export function useSheetActions({ character, setCharacter, campaign, canEdit, isGm, spendHitDie, hitDiceBySave, logLine, rollTotal, askTotal, askSaves = askTotal, askTyped, rollForetold, rollWithDie, rollForetoldDice, ownsCharacter = false, viewerId, onCharacterChanged, socket, rollContext, rollName, onRoll, shown }: SheetActionsOptions): SheetActions {
  // Mistwarden, 2026-12-06: the level-up assistant and undoing the last level-up.
  const [levelUp, setLevelUp] = useState<{ className?: string } | null>(null);
  const [origin, setOrigin] = useState<{ what: OriginChange['what']; of?: string } | null>(null);
  const [undoOpen, setUndoOpen] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [undoProblem, setUndoProblem] = useState<string | null>(null);
  // Mistwarden, 2026-12-06: a feature's uses and the two rests.
  const [restPicks, setRestPicks] = useState<FeaturePicks>({});
  const [rest, setRest] = useState<RestKind | null>(null);
  const [resting, setResting] = useState(false);
  // The card of the DM's rest this window answers, as it was when the window opened: closed meanwhile (another device took it), the server refuses the save.
  const [restCard, setRestCard] = useState<string | null>(null);
  // The slot levels chosen to come back with the short rest (Arcane Recovery).
  const [restSlots, setRestSlots] = useState<number[]>([]);
  const [sheetProblem, setSheetProblem] = useState<string | null>(null);

  const saves = useRef<Promise<unknown>>(Promise.resolve());
  // Roll mode, for every test a click or a tap rolls on this sheet: held
  // while it is open, Normal each time it opens, and never stored.
  const [rollMode, setRollMode] = useState<RollMode>('normal');

  const inspirationAsPoints = campaign?.inspirationAsPoints ?? character.campaign?.inspirationAsPoints ?? false;
  const trackEncumbrance = campaign?.trackEncumbrance ?? character.campaign?.trackEncumbrance ?? true;
  const inspirationEffect = campaign?.inspirationEffect ?? character.campaign?.inspirationEffect;
  const requireLevelUpApproval = campaign?.requireLevelUpApproval ?? character.campaign?.requireLevelUpApproval ?? false;
  const advancement = campaign?.advancement ?? character.campaign?.advancement;
  const slotsOnCast = slotsOnCastMode(campaign?.automation ?? character.campaign?.automation);
  const concentrationRule = concentrationMode(campaign?.automation ?? character.campaign?.automation);
  const automation = campaign?.automation ?? character.campaign?.automation;
  const rules = campaign?.rules ?? character.campaign?.rules;
  const table = tableRulesOf(rules);
  // A condition set on the token (the GM's Poisoned, an effect such as Blessed) counts on the sheet's rolls as one ticked there.
  const tokenConditions = useTokenConditions(character.id);
  const tableEffects = useEffectsOfCharacter(character.id);
  // As the server decides it (services/dice.ts): a hidden token's roll is secret where the request does not say.
  const secretRoll = useGameStore((s) => rollContext?.secret ?? (rollContext?.tokenId ? s.tokens[rollContext.tokenId]?.visible === false : false));
  // The table's effects in force on the character: what the hit point maximum reads (Aid).
  const inForce = tableEffects.filter((e) => !e.pending && !e.effect.off).map((e) => e.effect);
  const [pendingHeal, setPendingHeal] = useState<PendingHeal | null>(null);
  // The Equipment slots rule: Auto takes off what no longer fits and says so until the next pick.
  const equipSlots = equipSlotsMode(automation);
  const [equipNote, setEquipNote] = useState<string | null>(null);
  // What a change of equipment costs in a fight (the server marks it: economy.equip). Only with a campaign and the table's socket, and only while
  // this character has a combatant in the fight that has started; the count of free weapon changes means something on its own turn alone.
  const combatant = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.characterId === character.id) : undefined));
  const ownTurn = useGameStore((s) => s.combat.active && !!combatant && s.combat.currentTokenId === combatant.tokenId);
  const equipFight = socket && combatant && (campaign ?? character.campaign ?? character.campaignId) ? { socket, tokenId: combatant.tokenId } : null;
  const { showToast, dismissToast, signIn } = useOptionalToasts();
  const signedIn = signIn?.();
  // What a cast's effect on the caster reads (putInForce): the instance's own mappings, and the creature selected on the map for a mark.
  const mappings = useFeatureMappingsQuery(character.id).data;
  const attackTarget = useAttackTarget(character.id);
  // As this viewer is sent it: a player reads `down`, or hit points they may see, and nothing else tells them.
  const targetDown = useGameStore((s) => { const token = s.selectedTokenId ? s.tokens[s.selectedTokenId] : undefined; return !!token && token.type !== 'object' && isDown(token); });
  const levelUpWaitingForGm = !isGm && requireLevelUpApproval && !character.levelUpApproved;
  // Leveling by XP: the owner may level up once the XP reach the next level; the GM at any time.
  const sheetNow = character.data as FifthEditionCharacterData;
  // Who may change the sheet's choices: as the server answers it.
  const builds = canEdit && !standsInFor(viewerId, character.id);
  // The table rule: the owner levels up once the level is trained (Days of downtime); the server checks it.
  const levelUpWaitingForTraining = (sheet: FifthEditionCharacterData) => !isGm && !!character.campaignId && table.levelUpTraining && (character.trainedForLevel ?? 0) <= Math.max(sheet.level, (sheet.classes ?? []).reduce((sum, c) => sum + c.level, 0));
  const levelUpOff = (sheet: FifthEditionCharacterData): string | undefined => {
    if (!character.campaignId) return 'Add the character to a campaign first';
    if (advancement === 'xp' && !isGm && !xpReachesNextLevel(sheet)) {
      const next = nextLevelXp(sheet.level);
      return `Needs ${next ? xpText(next) : 'more'} XP`;
    }
    if (levelUpWaitingForGm) return 'Waiting for your DM';
    return levelUpWaitingForTraining(sheet) ? 'Needs training first' : undefined;
  };
  // Death saves at the table: the turn's prompt worked out from the order, and the outcomes the server says back.
  const deathSaves = useDeathSaves({ socket, characterId: character.id, data: sheetNow, mayRoll: canEdit });
  useSheetShowsDeathSaves(character.id, !!socket && canEdit, shown);


  const keepOwner = (saved: Character) => setCharacter((previous) => ({ ...saved, user: saved.user ?? previous.user }));
  const reload = (lost?: () => void) => { void api.getCharacter(character.id).then(({ character: fresh }) => keepOwner(fresh)).catch(() => lost?.()); };
  // A tap is shown before it is saved. Where neither the save nor the reading again gets through (no connection), what is stored
  // as far as this sheet knows comes back: a tap never looks saved when it is not.
  const unsaved = useRef({ taps: 0, stored: character });
  const putBack = () => reload(() => setCharacter((previous) => ({ ...previous, data: unsaved.current.stored.data, updatedAt: unsaved.current.stored.updatedAt })));
  const tapped = (change: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData, castEventId?: string) => {
    if (unsaved.current.taps++ === 0) unsaved.current.stored = character;
    return saveSheet(change, castEventId ? { castEventId } : undefined).finally(() => { unsaved.current.taps--; });
  };

  // The sheet from before the change comes back whole. Was something changed since, that is asked first, by name (`asked`, with the
  // sheet it was asked about); not saved, the same button is there again, for that sheet is here alone.
  const offerUndo = (said: string, type: 'success' | 'warning' | 'error', saved: Character, done: ChangeDone, asked?: UndoAsked) => {
    // A toast holds that person's sheet: none once they have signed out.
    if (signIn?.() !== signedIn) return;
    const toastId = `origin:${character.id}:${saved.updatedAt}`;
    const up = originToasts.get(character.id) ?? [];
    const undo = async (agreed?: UndoAsked): Promise<Taken> => {
      let undone: UndoneChange;
      try {
        undone = await undoChange((change, onKept) => saveSheet(change, undefined, onKept), done, agreed);
      } catch (error) {
        const status = apiErrorStatus(error), why = (status === 400 || status === 403) && apiErrorMessage(error);
        const problem = why ? `${why}${isGm || /\bDM\b/.test(why) ? '' : ' Ask your DM.'}` : status === 409 ? saveProblem(error, '') : 'Try again.';
        offerUndo(`${done.was} could not be brought back. ${problem}`, 'error', saved, done);
        return { ok: false, error: '' };
      }
      if ('ask' in undone) { offerUndo(said, type, saved, done, undone.ask); return { ok: false, error: '' }; }
      if (signIn?.() !== signedIn) return { ok: true, said: '' };
      const { gear, kept } = undone;
      // The changes made after this one are gone with it, and so are their toasts.
      const all = originToasts.get(character.id) ?? [], at = Math.max(0, all.indexOf(toastId));
      all.slice(at).forEach((id) => dismissToast?.(id));
      originToasts.set(character.id, all.slice(0, at));
      useUndo.getState().forget(all.slice(at));
      showToast?.([`${done.was} is back.`, gear && inventoryStays(isGm), kept.length && bonusesStayed(kept)].filter(Boolean).join(' '), kept.length ? 'warning' : 'success');
      return { ok: true, said: '' };
    };
    if (!up.includes(toastId)) {
      originToasts.set(character.id, [...up, toastId]);
      // At the table the same Undo is a step of the one in the top bar, also once the message is closed.
      if (socket) useUndo.getState().did({ key: toastId, label: done.told.replace(/\.$/, ''), sign: { kind: done.what, name: done.now }, undo: () => undo() });
    }
    showToast?.(said, type, 0, {
      label: 'Undo', waits: true, toastId, onClick: async () => { await undo(); },
      question: asked && <OriginUndoDialog parts={asked.parts} names={asked.names} stays={asked.gear && inventoryStays(isGm, asked.traded)} edition={campaign?.edition} onGoBack={async () => { await undo(asked); }} onKeep={() => offerUndo(said, type, saved, done)} />,
    });
  };

  // A change to the sheet as stored now, saved with the version it was read
  // at through the normal character update (the server checks owner or GM).
  // `change` runs again on every retry, so it must be a pure function of the
  // sheet it is given: no dice, no log, no state. Side effects go after the save.
  // The change, then Armor Class and speed worked out again where they follow the sheet.
  const settled = (sheet: FifthEditionCharacterData, change: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData) =>
    settleDerivedStats(change(sheet));
  const saveSheet = (change: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData, also?: { rest: RestKind; restOffer?: string; healHitPoints?: true } | { castEventId: string }, /** The abilities whose score bonuses the server left as they were. */ onKept?: (abilities: string[]) => void) => {
    const run = saves.current.then(async () => {
      // Another client saved between the read and the write (the server answers 409): the change is applied
      // again to what is stored now, so two people tapping at once both count.
      for (let attempt = 0; ; attempt++) {
        const { character: fresh } = await api.getCharacter(character.id);
        unsaved.current.stored = fresh;
        try {
          const { character: saved, scoreBonusesKept } = await api.updateCharacter(character.id, { data: settled(fresh.data as FifthEditionCharacterData, change), updatedAt: fresh.updatedAt, ...also });
          if (scoreBonusesKept?.length) onKept?.(scoreBonusesKept);
          unsaved.current.stored = saved;
          keepOwner(saved);
          onCharacterChanged?.(saved);
          return saved;
        } catch (error) {
          if (apiErrorStatus(error) !== 409 || attempt >= SAVE_RETRIES) throw error;
        }
      }
    });
    saves.current = run.catch(() => undefined);
    return run;
  };

  // The change is saved first; then the server charges it as the campaign's rules say and marks the turn (no `spend`: the server marks in
  // Auto and Suggest, where the player taps the chip back, and by hand marks nothing; no cost is ever sent). Its answer is a toast
  // only when it has a warning; a refused or lost call leaves the sheet saved and says so.
  const chargeEquipChange = async (fight: { socket: NonNullable<typeof socket>; tokenId: string }, change: ReturnType<typeof equipChangeOf>) => {
    if (!change) return;
    const answer = await fight.socket.equipChange({ tokenId: fight.tokenId, change }).catch((): { ok: false; error: string } => ({ ok: false, error: 'No answer from the server.' }));
    if (!answer.ok) showToast?.(`The change is saved, but the turn was not updated: ${answer.error}`, 'error');
    else if (answer.warning) showToast?.(answer.warning, 'warning');
  };

  const setFeatureUses = (index: number, name: string, used: number) => {
    setSheetProblem(null);
    // Shown at once; the stored sheet follows, or is loaded again if the save is refused.
    setCharacter((previous) => {
      try { return { ...previous, data: setFeatureUsed(previous.data as FifthEditionCharacterData, index, name, used) as unknown as Character['data'] }; } catch { return previous; }
    });
    // Saved as the change from what was shown, applied to the sheet as stored now, so a use on another device counts too.
    const by = used - (collectSheetFeatures(character.data as FifthEditionCharacterData)[index]?.uses?.used ?? 0);
    void tapped((sheet) => setFeatureUsed(sheet, index, name, (collectSheetFeatures(sheet)[index]?.uses?.used ?? 0) + by)).catch((error: unknown) => {
      setSheetProblem(saveProblem(error, 'The uses could not be saved.'));
      putBack();
    });
  };

  // Inspiration given, taken or used: applied to the sheet as stored now, so a
  // GM's give and a player's use at the same time both count.
  const adjustInspirationBy = (delta: number) => {
    setSheetProblem(null);
    const change = (sheet: FifthEditionCharacterData) => ({ ...sheet, inspiration: adjustInspiration(sheet.inspiration, delta, inspirationAsPoints) });
    setCharacter((previous) => ({ ...previous, data: change(previous.data as FifthEditionCharacterData) as unknown as Character['data'] }));
    void tapped(change).catch((error: unknown) => {
      setSheetProblem(saveProblem(error, 'The inspiration could not be saved.'));
      putBack();
    });
  };

  // Handed on (SRD 5.1): the server moves it from one sheet to the other, so neither is written from this page.
  const players = new Set((campaign?.memberships ?? []).filter((m) => m.role === CampaignRole.PLAYER).map((m) => m.userId));
  const inspirationAllies = (campaign?.characters ?? []).filter((c) => c.id !== character.id && c.gameSystem === 'FIFTH_EDITION' && players.has(c.userId)).map(({ id, name }) => ({ id, name }));
  const giveInspiration = (to: string) => {
    setSheetProblem(null);
    void api.giveInspiration(character.id, to).then(({ character: saved }) => keepOwner(saved)).catch((error: unknown) => {
      setSheetProblem(apiErrorMessage(error) ?? 'The Inspiration could not be given.');
      reload();
    });
  };

  // One tap: shown at once; the stored sheet follows (the move applied to it as stored now), or is loaded
  // again if the save is refused. A move the sheet cannot make (a row changed meanwhile) is said without saving.
  const move = (change: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData, failed: string, castEventId?: string): Promise<boolean> => {
    setSheetProblem(null);
    try { change(character.data as FifthEditionCharacterData); } catch (error) {
      setSheetProblem(error instanceof Error ? error.message : failed);
      return Promise.resolve(false);
    }
    setCharacter((previous) => {
      try { return { ...previous, data: settled(previous.data as FifthEditionCharacterData, change) as unknown as Character['data'] }; } catch { return previous; }
    });
    return tapped(change, castEventId).then(() => true, (error: unknown) => {
      setSheetProblem(saveProblem(error, failed));
      putBack();
      return false;
    });
  };

  // Said in the log or chat once a change is saved, never inside it; a refusal is said where the sheet shows its problems, after what already stands there.
  const say = async (text: string, failed = 'The change was saved but could not be posted to the chat.', secret?: boolean) => {
    if (logLine && !(await (secret ? logLine(text, true) : logLine(text)).catch(() => false))) {
      setSheetProblem((before) => (before?.includes(failed) ? before : [before, failed].filter(Boolean).join(' ')));
    }
  };
  const exhaustionRule = exhaustionRuleOf(rules);
  const death = useDeathActions(move, secretRoll ? undefined : say, exhaustionRule);
  const featurePools = useFeaturePools({
    move, say,
    table: socket && character.campaignId ? { socket, campaignId: character.campaignId, characterId: character.id, reload, warn: (text) => showToast?.(text, 'warning') } : undefined,
  });
  const sheetForm = useSheetForm({ character, socket, canEdit, effects: tableEffects, reload, warn: setSheetProblem });
  // In a form (Wild Shape, Polymorph) every change of hit points goes to the server, which meets the form first; a saved sheet would
  // write past the form, to the character's own. Temporary hit points are one field either way and stay a save.
  const inForm = heldForm(character);
  const JOIN_FOR_HP = 'Join the table to change hit points in a form.';
  /** Whether a change reaches the form now; asked before anything is spent for one, and said where it does not. */
  const atTable = () => { if (socket?.isAtTable()) return true; setSheetProblem(JOIN_FOR_HP); return false; };
  // At its campaign's table too: the server alone knows the true maximum (an effect the DM hides may raise it), so a value worked out here could
  // lose hit points. The table of another campaign, where a token of the character was left, would refuse the change.
  const hpByServer = () => !!inForm || (!!character.campaignId && !!socket?.isAtTable(character.campaignId));
  /**
   * Whether the server took the change: nothing is said in the chat before. `unknown`: its answer was lost and the change may have been
   * made, so nothing is offered again; the hint says to check the sheet, which is read again. Its hit points do not settle it: others
   * change them too, and a late request can still land.
   */
  const sendHp = async (delta: number, hit?: Omit<Extract<CharacterHpUpdateEvent, { delta: number }>, 'characterId' | 'delta'>): Promise<{ sent: 'taken' | 'refused' | 'unknown'; regained?: number }> => {
    // After the saves waiting, so what was saved with the change is there first.
    await saves.current;
    if ((inForm && !atTable()) || !socket) return { sent: 'refused' };
    const answer = await socket.changeCharacterHp({ characterId: character.id, delta, ...hit });
    if (answer.ok) return { sent: 'taken', regained: answer.regained };
    setSheetProblem(answer.error);
    if (!('local' in answer)) return { sent: 'refused' };
    reload();
    return { sent: 'unknown' };
  };
  /** The maximum as far as this sheet knows it: the stored one with the effects the viewer is shown. */
  const knownMaximum = (sheet: FifthEditionCharacterData) => effectiveMaxHitPoints(sheet.hp?.maximum ?? 0, hpMaxBonus(sheet, collectModifiers({ sheet, applied: inForce }), exhaustionRule));
  /** Whether healing is refused here, and said: a dead character stays dead, but for the DM. */
  const deadToHealing = () => { if (isGm || !sheetIsDead(sheetNow)) return false; setSheetProblem(DEAD_NOT_HEALED); return true; };
  /** The character regains up to `amount`, and how much of it there was room for: the server's word, else as far as this sheet knows its maximum. */
  const regain = async (amount: number): Promise<{ sent: 'taken' | 'refused' | 'unknown'; regained: number }> => {
    if (deadToHealing()) return { sent: 'refused', regained: 0 };
    const hp = inForm ?? sheetNow.hp;
    const maximum = inForm ? inForm.maximum : knownMaximum(sheetNow);
    const known = Math.min(amount, Math.max(0, maximum - (hp?.current ?? hp?.maximum ?? 0)));
    if (!hpByServer()) {
      const saved = await move((sheet) => changeHitPoints(sheet, 'heal', amount, false, inForce, exhaustionRule, isGm), 'The healing could not be saved.');
      return { sent: saved ? 'taken' : 'unknown', regained: known };
    }
    const { sent, regained = known } = await sendHp(amount);
    return { sent, regained };
  };
  /** The total of a roll the log names, or null where nothing can be rolled. */
  const rolled = (...given: Parameters<NonNullable<typeof rollTotal>>) => (rollTotal ? rollTotal(...given).catch(() => null) : Promise.resolve(null));
  /** A total the sheet acts on: with real dice asked for, else rolled. */
  const needed = (expression: string, purpose: string, look: AskLook) => (askTotal ? askTotal(expression, purpose, look) : rolled(expression, purpose));

  // Foretold d20s (utils/foretold.ts). The server spends a value, under the character's row lock; the sheet shows it gone at once.
  const foretelling = foretoldFeature(sheetNow);
  const shownSpent = (value: number) => setCharacter((previous) => { try { return { ...previous, data: spendForetold(previous.data as FifthEditionCharacterData, value) as unknown as Character['data'] }; } catch { return previous; } });
  const spendForetoldOnRoll = async (value: number, expression: string, purpose: string) => {
    if (!rollForetold) return;
    setSheetProblem(null);
    if (await rollForetold(value, expression, purpose).catch(() => false)) shownSpent(value);
  };
  // A foretold d20 spent on someone else's roll: nothing is rolled, the table is told which d20 it replaces.
  const spendForetoldOnAnother = async (value: number) => {
    setSheetProblem(null);
    try {
      const { character: saved } = await api.spendForetold(character.id, value);
      keepOwner(saved);
      onCharacterChanged?.(saved);
    } catch (error) {
      setSheetProblem(saveProblem(error, 'The foretold roll could not be spent.'));
      reload();
      return;
    }
    await say(lineText('replaces the d20 with', String(value)));
  };
  const foretellAgain = async () => {
    if (!foretelling || !rollForetoldDice) return;
    setSheetProblem(null);
    const values = await rollForetoldDice(foretelling.count).catch(() => null);
    if (!values) { setSheetProblem('The foretold rolls could not be rolled. Enter them by hand.'); return; }
    if (await move((sheet) => withForetoldRolls(sheet, values), 'The foretold rolls could not be saved.')) await say(lineText('rolls', foretoldRolled(foretelling.count)));
  };

  // A spell with a random table (Confusion, Prismatic Spray, Reincarnate) rolls it with the cast and says the row; the Effects rule on manual, or
  // dice at the table, only says the table. Reincarnate is the GM's roll, but the line costs nothing.
  const sayTable = async (spell: string) => {
    const table = spellTable(spell);
    if (!table) return;
    const expression = `1d${table.die}`;
    const total = (automation as { effects?: string } | null | undefined)?.effects === 'manual' ? null : await rolled(expression, `${table.name} (${spell})`);
    const row = total === null ? undefined : tableResult(table, total);
    await say(row ? lineText('rolls', table.name, null, `${rollText(expression, total)}: ${row}`) : lineText('rolls', table.name, null, tableHint(table)));
  };

  // The death spells (Spare the Dying, Revivify, Raise Dead, Resurrection, True Resurrection, Gentle Repose) say what they do to the target, whose sheet is the table's to change.
  const sayDeathSpell = async (spell: string) => {
    const hint = deathSpellHint(spell);
    if (hint) await say(lineText('uses', spell, hint));
  };

  // The effect of a spell that is only ever the caster's own (utils/castEffect.ts), put in force at the table. What went wrong, or null: the slot
  // is spent by then, so the player has to hear of it. By hand (the Effects rule on manual) nothing is put in force; on suggest the cast window
  // asked before (effectAsks).
  const effectsRule = withAutomationDefaults(automation as CampaignAutomation | null | undefined).effects;
  const effectOf = (request: CastRequest) => {
    const effect = effectsRule === 'manual' || request.noEffect ? undefined : casterEffect(request, mappings);
    // A feature may cast it without concentration (rules/effects/spellMods.ts castsFreely).
    return effect?.concentration && castsFreely(collectModifiers({ sheet: sheetNow, applied: inForce }), request.name) ? withoutConcentration(effect) : effect;
  };
  const putInForce = async (request: CastRequest, hidden: boolean): Promise<string | null> => {
    const effect = effectOf(request);
    if (!effect) return null;
    if (!socket) return `${request.name} was cast. No table is joined, so its effect is not applied.`;
    const markTarget = marksTarget(effect) && attackTarget
      ? attackTarget.characterId ? { characterId: attackTarget.characterId } : { tokenId: attackTarget.tokenId! } : undefined;
    const payload = { targets: [{ characterId: character.id }], sourceCharacterId: character.id, effect, ...(hidden && { hidden }), ...(request.castEventId && { castEventId: request.castEventId }) };
    let answer = await socket.emitEffectApply({ ...payload, ...(markTarget && { markTarget }) });
    // The mark may be what was refused (a creature the player may not name): the spell runs without it, and its row asks for a target.
    if (!answer.ok && !answer.local && markTarget) answer = await socket.emitEffectApply(payload);
    if (answer.ok) return null;
    return answer.local ? `${request.name} was cast, but its effect may not have started: ${answer.error} Check the active effects.`
      : `${request.name} was cast, but its effect did not start: ${answer.error.replace(/\.?$/, '.')}`;
  };

  // The DM's spell that runs hidden stays so when cast again: the save ends the old rows first, so the server finds nothing to take it from.
  const runsHidden = (spell: string) => isGm && useGameStore.getState().effects.some((e) => e.hidden
    && (e.concentrationOf ?? e.sourceCharacterId) === character.id && spellKey(e.effect.source.name) === spellKey(spell));

  /** The spell held until now is cast: the turn holds it no more. The server knows by itself where the cast went to it. */
  const endHeld = (request: CastRequest) => {
    const now = useGameStore.getState().combat.combatants.find((c) => c.characterId === character.id);
    const patch = heldPatch(now?.economy, request, request.ritual);
    if (now && patch) void socket?.setEconomy({ tokenId: now.tokenId, patch });
  };

  const cast = (request: CastRequest, told = false) => {
    // Nothing is spent on a cast whose own healing or damage cannot reach the form.
    const reachesSelf = (request.heal?.healsOther && request.heal.selfTerms?.length)
      || (request.overchannel && request.spend && overchannelSelfDamage(request.slotLevel ?? request.spellLevel, sheetNow.overchannelUsed ?? 0));
    if (inForm && reachesSelf && !atTable()) return Promise.resolve(false);
    const held = sheetNow.concentration ?? null;
    const hidden = runsHidden(request.name);
    const endsHidden = !!held && runsHidden(held.spell);
    // The turn's spell rules (utils/spellTurn.ts): a warning, never a refusal.
    const turn = castTurnKey(useGameStore.getState().combat, character.id);
    const turnCast = { level: request.spellLevel, slot: request.slotLevel !== null && !request.ritual, cost: request.cost ?? null };
    // The material the campaign asks for: taken with the cast, by hand only said (the cast window refused or asked before).
    const readMaterial = (sheet: FifthEditionCharacterData) => castMaterials(sheet, request.material!.spell, request.material!.row, table.materialComponents);
    const material = request.material ? readMaterial(sheetNow) : null;
    const usesUp = effectsRule !== 'manual' && !!material?.takes.length;
    const materialSaid = material?.missing ? `${material.missing}.` : material?.takes.length && !usesUp ? `${request.name} uses up its material component: take it off the sheet.` : null;
    const turnWarning = spellTurnWarning(castsThisTurn(character.id, turn), turnCast, (rules as { oneSlotPerTurn?: unknown } | undefined)?.oneSlotPerTurn === true);
    const warning = [turnWarning, materialSaid].filter(Boolean).join(' ') || null;
    setSheetProblem(warning);
    // Concentration starts with the cast (one change with the slot), unless the rule leaves it or the player kept the held spell.
    const startedAt = new Date().toISOString();
    const concentrates = request.concentration && concentrationRule !== 'manual' && !request.keepConcentration ? { ...request.concentration, startedAt } : null;
    const innate = request.innate;
    const spends = request.spend && request.slotLevel !== null;
    const how = innate ? { source: innate.source, ...(innate.level ? { level: innate.level } : {}) }
      : request.slotLevel !== null ? { level: request.slotLevel } : request.ritual ? 'ritual' as const : null;
    // Casting options (rules/effects/castingOptions.ts): Metamagic's sorcery points go with the slot; Overchannel counts its uses to the long rest.
    // Both follow the slot rule as the slot does: spent in auto, when the player said yes in suggest, never in manual (the line still names them).
    const metamagic = request.metamagic ?? [];
    const counts = request.spend;
    const castLevel = request.slotLevel ?? request.spellLevel;
    // Overchannel's uses before this one, read off the sheet each time the change is applied: the stored sheet, the freshest, counts most.
    let overchannelBefore = sheetNow.overchannelUsed ?? 0;
    const options = [...metamagic, ...(request.overchannel ? [OVERCHANNEL] : [])];
    const change = (sheet: FifthEditionCharacterData) => {
      const charged = sheetAfterSpend(sheet, request);
      if (request.overchannel) overchannelBefore = Math.max(overchannelBefore, charged.overchannelUsed ?? 0);
      // Read again on the sheet as stored: gone meanwhile (cast from a second page), it refuses the cast as a slot that is gone does.
      const now = usesUp ? readMaterial(charged) : null;
      if (now?.missing) throw new Error(`${now.missing}.`);
      const used = now ? withoutMaterials(charged, now.takes) : charged;
      return concentrates ? startConcentration(used, concentrates).sheet : used;
    };
    // Overchannel: the cast's own damage roll at its most.
    const damage = request.damage && request.overchannel ? {
      ...request.damage, expression: maximizedDice(request.damage.expression), purpose: `${request.damage.purpose} (${OVERCHANNEL}: most damage)`,
      ...(request.damage.damageParts && { damageParts: request.damage.damageParts.map((p) => ({ ...p, expression: maximizedDice(p.expression) })) }),
    } : request.damage;
    // The slot is spent first: a cast the sheet refuses (no slot left meanwhile) is not rolled or logged.
    // Returned, so the Cast button waits for it (a double click casts once).
    return (spends || concentrates || (innate && request.spend) || (counts && options.length > 0) || usesUp ? move(change, usesUp ? 'The cast could not be saved.' : innate ? 'The use could not be spent.' : 'The spell slot could not be spent.', request.castEventId) : Promise.resolve(true))
      .then(async (done) => {
        if (!done) return false;
        // Counted on the turn once the sheet took the cast (a cast refused for too few points or no slot is no cast).
        noteCast(character.id, turn, turnCast);
        // The effect row's Dispel right after is this cast: it spends no second slot (utils/spellTurn.ts).
        if (spends && request.name === DISPEL_MAGIC) noteDispelCast(character.id, request.slotLevel!);
        // After the save, which ends the effects of the concentration held before (the same spell's too), and before any dice.
        const notInForce = await putInForce(request, hidden);
        // The save cleared what stood there: the cast's own words come back after it.
        if (warning || notInForce) setSheetProblem([warning, notInForce].filter(Boolean).join(' '));
        if (held && concentrates && !concentratesOn(held, request)) await say(lineText('ends concentration on', held.spell), undefined, endsHidden);
        const own = told ? request.castEventId : undefined;
        const total = damage ? await rolled(damage.expression, damage.purpose, damage.damageParts, own) : null;
        const heal = request.heal?.onServer ? undefined : request.heal;
        const healTotal = heal ? await rolled(heal.expression, heal.purpose, undefined, own) : null;
        const rolls = [damage && rollText(damage.expression, total), heal && `heals ${rollText(heal.expression, healTotal)}`].filter(Boolean).join(' · ');
        // The server's event is the log's line of a cast told to it (`castOrTell`); a total typed from real dice stands nowhere else.
        // A total typed from real dice says so, as the table's typed rolls do (services/typedRolls.ts typedWords).
        const byHand = askTotal && rolls ? 'typed' : null;
        if (!told) await say(castText(request.name, how, rolls || null, byHand ? [...options, byHand] : options), 'The cast was saved but could not be posted to the chat.', hidden);
        else if (byHand) await say(lineText('rolls', request.name, byHand, rolls), undefined, hidden);
        // Overchannel after its first use since the long rest: necrotic d12s to the caster, which no resistance reduces (no damage type given),
        // through the hit point path the sheet's own damage takes (death saves as the campaign's rule says; the server notes the concentration
        // save owed for hit points lost, routes/characters.ts withConcentrationSave). Saved here, the use counts in the same change as that damage, so a
        // damage that cannot be saved does not count the use either. By hand, only said.
        const selfDice = request.overchannel ? overchannelSelfDamage(castLevel, overchannelBefore) : null;
        if (request.overchannel && counts) {
          const selfTotal = selfDice ? await needed(selfDice, `${OVERCHANNEL} (necrotic, to the caster)`, { title: OVERCHANNEL, icon: <SymbolGlyph src={choiceSymbol('wizard').src} /> }) : null;
          const untyped = { type: undefined, applied: inForce, rule: exhaustionRule };
          const byServer = hpByServer();
          const hurt = byServer ? 0 : selfTotal ?? 0;
          const used = await move((sheet) => {
            const counted = { ...sheet, overchannelUsed: (sheet.overchannelUsed ?? 0) + 1 };
            return hurt > 0 ? changeHitPointsWithDeathSaves(counted, 'damage', hurt, automation, false, untyped).sheet : counted;
          }, 'The Overchannel use could not be saved.');
          const sent = used && byServer && selfTotal ? (await sendHp(-selfTotal)).sent : 'taken';
          if (used && selfDice) {
            await say(selfTotal === null || sent === 'refused' ? lineText('uses', OVERCHANNEL, `roll ${selfDice} necrotic damage to the caster by hand`)
              : lineText('uses', OVERCHANNEL, sent === 'taken' ? `takes ${selfTotal} necrotic damage` : null, rollText(selfDice, selfTotal)));
          }
        } else if (selfDice) {
          await say(lineText('uses', OVERCHANNEL, `roll ${selfDice} necrotic damage to the caster by hand`));
        }
        // Blessed Healer: the spell healed another creature (the player said so), so the caster regains its terms too, in a line of its own.
        const self = request.heal?.healsOther ? request.heal.selfTerms ?? [] : [];
        const selfHeal = self.reduce((sum, term) => sum + term.amount, 0);
        if (selfHeal > 0 && sheetNow.hp) {
          const { sent, regained } = await regain(selfHeal);
          if (sent === 'taken') {
            await say(lineText('regains', `${regained} HP`, self.map((term) => term.label).join(', ')));
          }
        }
        await sayTable(request.name);
        await sayDeathSpell(request.name);
        endHeld(request);
        return true;
      });
  };

  // "Cast anyway" is pressed later than the cast.
  const latest = useRef({ cast, sheetNow });
  useLayoutEffect(() => { latest.current = { cast, sheetNow }; });

  const ownTokenId = useTokenOf(character.id, viewerId, isGm);
  /** Who a cast is told of, and to whom; null without a socket, a 5E campaign or a token of its own on the map. */
  const toldFor = (spell: string): Pick<ToldCast, 'ctx' | 'ask'> | null => {
    const { tokens, tokensMapId } = useGameStore.getState();
    const own = ownTokenId ? tokens[ownTokenId] : undefined;
    if (!socket || !campaign || playedGameSystem(campaign.gameSystem) !== 'FIFTH_EDITION' || !own || (own.layer ?? 'token') !== 'token' || !tokensMapId) return null;
    return { ctx: { mapId: tokensMapId, actorTokenId: own.id, secret: !!rollContext?.secret || runsHidden(spell) }, ask: (sent) => socket.requestCombat(sent, true) };
  };
  /**
   * The sheet's cast. At the table one that was not sent at targets is told to the server first, for a token the viewer may act with; a reaction's goes by its card.
   * Answers whether the sheet took it, as `cast` does.
   */
  const castOrTell = (request: CastRequest) => {
    const table = toldFor(request.name);
    if (request.castEventId || request.cost === 'reaction' || !table) return cast(request);
    const metamagic = request.metamagic?.filter((option) => !ROLLED_OPTIONS.has(option)) ?? [];
    // The rest of what the chat line of a cast says stands in the event for the log alone.
    const options: NonNullable<NonNullable<ToldCast['said']>['options']> = [...(request.metamagic ?? []).filter((option) => ROLLED_OPTIONS.has(option)), ...(request.overchannel ? [OVERCHANNEL] as const : [])];
    const said = { ...(request.innate && { from: request.innate.source }), ...(options.length > 0 && { options }) };
    // The bar's own answer says only whether it has something left to say, a warning under a cast it took among it.
    let took = false, answered = false;
    return tellCast({
      ...table,
      source: { key: `cast:${request.name}`, name: request.name, symbol: <CastSymbol name={request.name} className="size-5" />, sheet: character.id },
      spell: { id: request.id, name: request.name, level: request.innate ? request.innate.level || null : request.slotLevel },
      ...(metamagic.length > 0 && { casting: { metamagic } }),
      ...(Object.keys(said).length > 0 && { said }),
      turn: request.ritual ? { castFrom: 'ritual' } : request.innate ? { castFrom: 'feature' } : {},
      agreed: request.agreed,
      cast: {
        spell: () => request,
        run: async (told) => {
          const done = await latest.current.cast(told, true);
          if (done !== false) {
            took = true;
            // "Cast anyway", after this cast's answer: whoever waited for it has gone on.
            if (answered) request.takenLater?.();
          }
          return done;
        },
        problem: (asked) => { try { sheetAfterSpend(latest.current.sheetNow, asked); return null; } catch (error) { return (error as Error).message; } },
      },
    }).then(() => { answered = true; return took; });
  };

  /** A cast from an item (useItemActions.tsx), told the same way: what the item spends is its `run`. */
  const tellItemCast: TellItemCast = ({ item, spell, castFrom, run, dropped }) => {
    const table = toldFor(spell.name);
    return table && tellCast({
      ...table, dropped, source: { key: `item:${item}:${spell.name}`, name: spell.name, symbol: <CastSymbol name={spell.name} className="size-5" />, sheet: character.id },
      spell: { name: spell.name, level: spell.level || null }, said: { from: item }, turn: { castFrom },
      cast: { spell: () => ({ name: spell.name, spellLevel: spell.level, slotLevel: spell.level || null, ritual: false, spend: false }), run },
    });
  };

  const stopConcentrating = () => {
    const held = sheetNow.concentration;
    if (!held) return Promise.resolve();
    return move((sheet) => endConcentration(sheet).sheet, 'The concentration could not be ended.')
      .then((done) => (done ? say(lineText('ends concentration on', held.spell)) : undefined));
  };

  // Damage while concentrating (SRD 5.1): the server notes the save owed on the sheet, whoever dealt the damage (useConcentrationSave).
  // Auto rolls it on the owner's page and ends the concentration on a failure; suggest and manual prompt. Without a joined table the
  // page rolls it in its own log and saves the change itself.
  const concentrationSave = useConcentrationSave({
    // With real dice the save is the player's own roll: typed, saved with the sheet, never rolled by itself.
    socket: askSaves ? null : socket, characterId: character.id, concentration: sheetNow.concentration, mayRoll: canEdit, ownsCharacter: !!ownsCharacter, shown, mode: askSaves ? 'suggest' : concentrationRule, rollMode, rollContext,
    local: {
      roll: (rollTotal || askSaves) && (async (save) => {
        const inMode = concentrationSaveRoll(sheetNow, rollMode, character.gameSystem, { automation, rules });
        const look = { title: 'Concentration', icon: <StateIcon name="concentrating" size={20} /> };
        const total = await (askSaves ? askSaves(inMode.expression, inMode.purpose, look) : needed(inMode.expression, inMode.purpose, look));
        if (total === null) return null;
        const passed = total >= save.dc;
        // A held spell goes with its failed save in Suggest too (backend concentration.roll).
        const ends = !passed && (concentrationRule === 'auto' || !!sheetNow.concentration?.holding);
        const held = sheetNow.concentration?.spell;
        const done = await move((sheet) => concentrationJudged(sheet, ends), 'The concentration save could not be saved.');
        if (done && ends && held) await say(lineText('ends concentration on', held));
        return { total, passed };
      }),
      dismiss: () => void move(dropConcentrationSave, 'The concentration save could not be saved.'),
    },
  });

  // An item used: its charge spent (or the item used up), then its roll if it has one, then the line.
  // `n` charges at once roll more (chargedUseRoll); `spend` false rolls without taking them off (the ammoCharges rule said no).
  // A press with no window of its own means the row as the sheet shows it now.
  const rowSeen = (index: number) => seenRow(sheetNow.inventory, index);
  const usedUp = (index: number, name: string) => {
    const seen = rowSeen(index);
    return (sheet: FifthEditionCharacterData) => consumeNamedItem(sheet, index, name, { overrule: isGm, seen });
  };
  const itemUsed = (index: number, name: string, change: (sheet: FifthEditionCharacterData) => FifthEditionCharacterData, verb: 'uses' | 'drinks', n = 1, spend = true) => {
    const row = sheetNow.inventory?.[index];
    // A healing item is not spent where its healing cannot reach the form.
    if (inForm && row?.heals && !atTable()) return;
    const charges = row?.charges ? row.charges.max - row.charges.used - (spend ? n : 0) : null;
    const expression = row ? chargedUseRoll(row, n) : undefined;
    const purpose = `${name}${n > 1 ? `, ${n} charges` : ''}${row?.useRollType ? ` (${row.useRollType})` : ''}`;
    void (async () => {
      // With real dice only a total the sheet acts on is asked for, and before anything is spent: Cancel leaves the potion.
      const typed = askTotal && expression && (row!.heals || verb === 'drinks')
        ? await askTotal(expression, purpose, { title: `${name}${n > 1 ? `, ${n} charges` : ''}`, icon: <SymbolGlyph src={carriedGlyph(row!)} /> }) : undefined;
      if (typed === null) return;
      const done = spend ? await move(change, 'The item could not be saved.') : true;
      if (!done || !row) return;
      // Nothing is said of it here: what two potions do together is the DM's.
      if (verb === 'drinks' && socket && character.campaignId && table.potionMixing) void socket.potionDrunk({ characterId: character.id, itemName: name });
      // Drinking takes the action of one's own turn (SRD 5.1, Use a magic item); the server marks it by the campaign's rule.
      if (verb === 'drinks' && socket && combatant && ownTurn && campaign?.automation?.standardActions !== 'manual') {
        const taken = await socket.takeStandardAction({ tokenId: combatant.tokenId, action: 'useObject' });
        setSheetProblem(taken.ok ? taken.warning ?? null : taken.error);
      }
      const total = askTotal ? typed ?? null : expression ? await rolled(expression, purpose) : null;
      // An item marked as healing is the player's own consent: its roll goes straight onto the hit points, capped at the maximum. A potion not marked
      // offers the roll as Heal n (or Dismiss) for the player to decide; a wand's or another item's roll is no healing and offers nothing.
      let healed: number | null = null;
      if (total !== null && sheetNow.hp && row.heals) {
        const { sent, regained } = await regain(total);
        // Healing the server refused is offered again, as a potion's that is not marked.
        if (sent === 'refused') setPendingHeal({ item: name, amount: total });
        else if (sent === 'taken') healed = regained;
      } else if (total !== null && verb === 'drinks' && !row.heals) setPendingHeal({ item: name, amount: total });
      await say(lineText(verb, name, healed !== null ? `healed ${healed}` : charges !== null ? `${charges} of ${row.charges!.max} charges left` : null, expression ? rollText(expression, total) : null));
    })();
  };

  // Real dice: the server throws a heal's dice and takes none typed, so one's own is asked here and written with the sheet.
  const healByHand = async (index: number, icon: ReactElement) => {
    const entry = collectSheetFeatures(sheetNow)[index];
    const heal = entry && featureHealOf(sheetNow, entry);
    if (!heal?.dice || !askTotal || deadToHealing()) return;
    // As the server judges a healing it rolls itself (services/featureHeal.ts).
    if ((inForm as { mind?: string } | undefined)?.mind === 'form') return setSheetProblem('A creature in that form does not have its own features.');
    const only = mappingsOnSheet(sheetNow, mappings ?? [], (m) => !!m.healsTransformedOnly).some((m) => m.name === mappingName(entry.name));
    if (only && !inForm) {
      setSheetProblem(`${entry.name} is used only while transformed`);
      if (!isGm) return;
    }
    if (inForm && !atTable()) return;
    const expression = healExpression(heal, sheetNow)!;
    const total = await askTotal(expression, entry.name, { icon });
    if (total === null) return;
    const done = await move((sheet) => {
      const after = healSpent(collectSheetFeatures(sheet), index, heal, 1, sheet);
      if ('problem' in after) throw new Error(`${after.problem}.`);
      const { features: _templates, ...rest } = sheet as FifthEditionCharacterData & { features?: unknown };
      return { ...rest, featuresAndTraits: after.features } as FifthEditionCharacterData;
    }, 'The use could not be saved.');
    if (!done) return;
    if (combatant && heal.action && campaign?.automation?.standardActions !== 'manual') void socket?.setEconomy({ tokenId: combatant.tokenId, patch: { [heal.action]: true } }).then((answer) => { if (!answer.ok) setSheetProblem(answer.error); });
    const { sent, regained } = await regain(total);
    if (sent === 'refused') setPendingHeal({ item: entry.name, amount: total });
    else if (sent === 'taken') await say(lineText('uses', entry.name, `healed ${regained}`, rollText(expression, total)));
  };

  const addEffectByHand = (name: string, until: HandEffectUntil) => {
    const effect = { id: randomId(), name: name.trim(), until };
    void move((sheet) => addEffect(sheet, effect, undefined, undefined, inForce), 'The effect could not be saved.');
  };

  /** The log's line for slots a recovery gave back. */
  const sayRecovered = (name: string, pools: readonly SlotPool[]) => {
    const pactLevel = sheetNow.spellcasting?.pactSlots?.level ?? 0;
    const said = [...pools].sort().map((p) => (p === 'pact' ? `pact (${levelName(pactLevel).replace(' level', '')})` : levelName(p).replace(' level', '')));
    return say(lineText('uses', name, `slots back: ${said.join(', ')}`));
  };
  const recover = (pools: SlotPool[]) => {
    const name = arcaneRecovery(sheetNow)?.name ?? 'Arcane Recovery';
    void move((sheet) => recoverSlots(sheet, pools), `${name} could not be saved.`).then(async (done) => {
      if (done) await sayRecovered(name, pools);
    });
  };

  const itemActions = useItemActions({ socket, characterId: character.id, campaignId: character.campaignId, isGm, inFight: !!combatant, rollMode, move, say, reload, sheet: sheetNow, onRoll, typedRoll: askTyped, ...(ownTokenId && { tell: tellItemCast }), filed: rollName === undefined ? undefined : { characterName: rollName, ...rollContext } });

  // Spells held until they go off (backend services/heldSpells.ts): one let go by its reaction, and a casting time of a minute or more.
  const { readied, casting } = combatant?.economy ?? {};
  const fight = combatant && socket ? { tokenId: combatant.tokenId, socket } : null;
  const heldSpells: Pick<SheetLive, 'letGo' | 'castLong' | 'castAnyway' | 'castingDone'> = !fight ? {} : {
    ...(readied?.released && readied.spell && { letGo: readied.spell }),
    ...(casting && casting.done >= casting.rounds && { castingDone: { ...casting.spell, ...(isGm && { dm: true as const }) } }),
    ...(table.longCasting && campaign?.automation?.standardActions !== 'manual' && {
      castLong: async ({ slotLevel, ritual, ...spell }) => {
        const answer = await fight.socket.takeStandardAction({ tokenId: fight.tokenId, action: 'castLong', spell: { ...spell, ...(slotLevel !== null && { slotLevel }) }, ...(ritual && { ritual: true as const }), endsConcentration: true });
        setSheetProblem(answer.ok ? answer.warning ?? null : answer.error);
        return answer.ok;
      },
      ...((isGm || campaign?.automation?.standardActions !== 'auto') && { castAnyway: { ownTurn } }),
    }),
  };

  const live: SheetLive | undefined = canEdit ? {
    featurePools: { ...featurePools, shape: sheetForm.shape },
    death,
    hitPoints: (kind, amount, critical = false, hit) => {
      if (kind === 'heal' && deadToHealing()) return;
      if (kind !== 'temp' && hpByServer()) {
        // The server applies the defenses, and proposes the death saves itself.
        setSheetProblem(null);
        void sendHp(kind === 'heal' ? amount : -amount, kind === 'heal' ? undefined : { ...(critical && { critical }), ...(hit?.type && { damageType: hit.type, magical: hit.magical, silvered: hit.silvered, adamantine: hit.adamantine }) });
        return;
      }
      // The death save rules go with the change as the campaign's mode says: stored (auto), offered (suggest) or said (manual).
      const manual = deathSavesMode(automation) === 'manual';
      // A typed hit meets the character's defenses, the table's effects on it included (utils/rules/effects/res.ts); without a type,
      // the effects still count for the maximum healing stops at (Aid).
      const against = { ...(hit ?? { type: undefined }), applied: inForce, rule: exhaustionRule, mayRevive: isGm };
      const proposal = changeHitPointsWithDeathSaves(sheetNow, kind, amount, manual ? { deathSaves: 'suggest' } : automation, critical, against).deathSave;
      void move((sheet) => changeHitPointsWithDeathSaves(sheet, kind, amount, automation, critical, against).sheet, 'The hit points could not be saved.').then((done) => {
        if (done && proposal && !proposal.applied) {
          deathSaves.proposeLocal(proposal, () => void move((sheet) => ({ ...sheet, deathSaves: proposal.proposed }), 'The death saves could not be saved.'), manual);
        }
      });
    },
    setMaxHitPoints: (maximum) => void move((sheet) => setMaxHitPoints(sheet, maximum, sheet.hp ? knownMaximum({ ...sheet, hp: { ...sheet.hp, maximum } }) - maximum : 0), 'The maximum could not be saved.'),
    toggleDeathSave: (kind, index) => void move((sheet) => toggleDeathSave(sheet, kind, index), 'The death save could not be saved.'),
    clearDeathSaves: () => void move((sheet) => ({ ...sheet, deathSaves: { successes: 0, failures: 0 } }), 'The death save could not be saved.'),
    markSlot: (level, use) => void move((sheet) => markSlot(sheet, level, use), 'The spell slot could not be saved.'),
    setInnateUsed: (key, used) => void move((sheet) => setInnateUsed(sheet, key, used), 'The uses could not be saved.'),
    changeSpells: (change) => void move(change, 'The spell list could not be saved.'),
    cast: castOrTell,
    ...heldSpells,
    slotsOnCast,
    ...(targetDown && { targetDown }),
    ...(table.materialComponents !== 'off' && { materials: { asked: table.materialComponents, rule: effectsRule, dm: isGm } }),
    recordRiders: (uses) => move((sheet) => recordRiderUses(sheet, uses), 'The spell slot could not be saved.'),
    resetRider: (name, turn) => move((sheet) => resetRiderUse(sheet, name, turn), 'The sheet could not be saved.'),
    healByHand: askTotal ? (index, icon) => void healByHand(index, icon) : undefined,
    takeBackRider: (id, pool) => void move((sheet) => takeBackRiderUse(sheet, id, pool), 'The spell slot could not be given back.'),
    concentrationMode: concentrationRule,
    effectAsks: (request) => !!socket && effectsRule === 'suggest' && !!effectOf(request),
    endConcentration: () => void stopConcentrating(),
    concentrationCheck: concentrationSave.check,
    concentrate: (spell) => {
      const at = new Date().toISOString();
      void move((sheet) => startConcentration(sheet, { ...spell, startedAt: at }).sheet, 'The concentration could not be saved.');
    },
    pendingHeal,
    applyHeal: () => {
      const heal = pendingHeal;
      // Kept on offer where it cannot reach the form, and offered again where the server refused it.
      if (!heal || (inForm && !atTable())) return;
      setPendingHeal(null);
      setSheetProblem(null);
      void regain(heal.amount).then(({ sent }) => { if (sent === 'refused') setPendingHeal(heal); });
    },
    dismissHeal: () => setPendingHeal(null),
    rollConSave: concentrationSave.roll,
    dismissConcentrationCheck: concentrationSave.dismiss,
    rowSeen,
    useItem: (index, name, n = 1, spend = true, seen = rowSeen(index)) => itemUsed(index, name, (sheet) => spendNamedItemCharge(sheet, index, name, n, seen), 'uses', n, spend),
    ammoCharges: ammoChargesMode(automation),
    addEffect: addEffectByHand,
    endEffect: (id) => void move((sheet) => endEffect(sheet, id), 'The effect could not be saved.'),
    recoverSlots: recover,
    // As the change from what was shown, applied to the sheet as stored now (as setFeatureUses).
    setCharges: (index, name, used) => {
      const by = used - itemChargesUsed(character.data as FifthEditionCharacterData, index);
      const seen = rowSeen(index);
      void move((sheet) => setItemCharges(sheet, index, name, itemChargesUsed(sheet, index) + by, seen), 'The charges could not be saved.');
    },
    pickEquipment: (place, shownFrom, shownPick, makeRoom = equipSlots === 'auto') => {
      const from = shownFrom && { ...shownFrom, seen: shownFrom.seen ?? rowSeen(shownFrom.index) };
      const pick = shownPick && { ...shownPick, seen: shownPick.seen ?? rowSeen(shownPick.index) };
      const before = (character.data as FifthEditionCharacterData).inventory ?? [];
      const conflict = equipSlots === 'auto' ? pickConflict(before, place, from, pick) : null;
      setEquipNote(null);
      const apply = (sheet: FifthEditionCharacterData) => {
        switch (place) {
          case 'armor': return pickArmor(sheet, from, pick, { makeRoom, overrule: isGm });
          case 'attuned': return pickAttuned(sheet, from, pick, { overrule: isGm, applied: inForce });
          case 'worn': return pickWorn(sheet, from, pick, { overrule: isGm });
          // Past the hands: only ever taken off.
          case 'moreHeld': return from && !pick ? takeOffHeld(sheet, from, { overrule: isGm }) : sheet;
          default: return pickHand(sheet, place, pick, { from, makeRoom, overrule: isGm });
        }
      };
      void move(apply, 'The item could not be saved.').then((saved) => {
        if (!saved) return;
        if (conflict) setEquipNote(takenOffLine(conflict));
        if (equipFight) void chargeEquipChange(equipFight, equipChangeOf(before, apply(character.data as FifthEditionCharacterData).inventory ?? []));
      });
    },
    equipFoot: equipFight ? (changes) => equipFootOf(equipRulesOf(rules), changes, ownTurn ? combatant?.economy?.weaponChanges ?? 0 : 0) : undefined,
    equipSlots,
    equipNote,
    followSheet: (stat) => void move((sheet) => followSheet(sheet, stat), 'The change could not be saved.'),
    typeStat: (stat, value) => void move((sheet) => typeStat(sheet, stat, value), 'The change could not be saved.'),
    setPrepared: (index, name, on) => void move((sheet) => setPrepared(sheet, index, name, on), 'The prepared spell could not be saved.'),
    drinkItem: (index, name) => itemUsed(index, name, usedUp(index, name), 'drinks'),
    items: itemActions.items,
    useUpItem: (index, name) => itemUsed(index, name, usedUp(index, name), 'uses'),
    markWeapon: (index, name, mark, on) => void move((sheet) => markWeapon(sheet, index, name, mark, on), 'The weapon could not be marked.'),
    setItemQuantity: (index, name, quantity, seen = rowSeen(index)) => void move((sheet) => setItemQuantity(sheet, index, name, quantity, seen), 'The quantity could not be saved.'),
    addItems: (add) => move((sheet) => addItems(sheet, add), 'The item could not be added.'),
    changeItem: (index, was, edited, seen) => move((sheet) => changeItem(sheet, index, was, edited, { overrule: isGm, applied: inForce, seen }), 'The item could not be saved.'),
    removeItem: (index, name, seen = rowSeen(index)) => move((sheet) => removeItem(sheet, index, name, { overrule: isGm, seen }), 'The item could not be removed.'),
    changeCoins: (coin, delta) => void move((sheet) => changeCoins(sheet, coin, delta), 'The coins could not be saved.'),
    exchangeCoins: (from, to, amount) => void move((sheet) => exchangeCoins(sheet, from, to, amount), 'The coins could not be saved.'),
    spendFortuneDie: () => void move((sheet) => spendFortuneDie(sheet), 'The fortune die could not be saved.'),
    setFortuneDice: (left) => void move((sheet) => setFortuneDice(sheet, left), 'The fortune dice could not be saved.'),
    // The server alone knows which save was just rolled (backend services/fortuneSave.ts).
    turnDeathSave: socket ? () => void socket.emitTurnDeathSave(character.id).then((answer) => { if (!answer.ok) showToast?.(answer.error, 'warning'); }) : undefined,
    movementCounted: movementRule(automation) === 'auto',
    toggleCondition: (condition) => void move((sheet) => toggleCondition(sheet, condition), 'The condition could not be saved.'),
    changeExhaustion: (delta) => void move((sheet) => changeExhaustion(sheet, delta), 'The exhaustion could not be saved.'),
    awardXp: isGm ? (amount) => void move((sheet) => awardXp(sheet, amount), 'The XP could not be saved.').then((saved) => {
      if (saved) showToast?.(`${xpText(amount)} XP added.`, 'success', undefined, { label: 'Undo', onClick: () => void move((sheet) => takeBackXp(sheet, amount), 'The XP could not be taken back.') });
    }) : undefined,
    deathSave: socket ? {
      // The prompt is the owner's; the GM rolls for an absent player from the roster or by hand.
      due: deathSaves.due && ownsCharacter,
      own: ownsCharacter,
      // With real dice the d20 is typed (rollByHand).
      roll: askSaves ? undefined : deathSaves.roll,
      rollByHand: deathSaves.rollByHand,
      pending: deathSaves.pending,
      dismiss: deathSaves.dismiss,
    } : deathSaves.pending ? { due: false, pending: deathSaves.pending, dismiss: deathSaves.dismiss } : undefined,
  } : undefined;

  const sheetProps: SheetActionProps = {
    form: sheetForm.form,
    onRevertForm: sheetForm.revert,
    castInForm: table.castInForm,
    rollMode,
    onRollModeChange: setRollMode,
    // At a table the server rolls and heals; off it the roll is made here first, and the die is spent only once it is.
    // In a form the saved sheet would write past it: only with real dice, where the die is counted down by a save and the healing goes to the server.
    onSpendHitDie: spendHitDie ?? (hitDiceBySave && canEdit && (rollTotal || askTotal) && (!inForm || askTotal)
      ? async (index, roll) => {
        if (inForm && (!atTable() || deadToHealing())) return;
        const die = dieForExpression(roll.expression);
        const total = await needed(roll.expression, roll.purpose, { title: 'Hit Die', icon: die ? <DieIcon face={die} size={20} /> : Heart });
        if (total === null) return;
        // With real dice at its campaign's table the server counts the die down, under the table's Hit Die rules, and takes the healing.
        if (askTotal && socket && character.campaignId && socket.isAtTable(character.campaignId)) {
          if (!inForm && deadToHealing()) return;
          setSheetProblem(null);
          await saves.current;
          const counted = await socket.emitHitDiceSpend({ characterId: character.id, index });
          if (!counted.ok) { setSheetProblem(counted.error); return; }
          await regain(hitDieHealing(sheetNow, Math.max(0, total)));
          return;
        }
        const treated = (sheet: FifthEditionCharacterData) => {
          const ready = treatForHitDie(sheet, table.healersKitForHitDice, isGm);
          if (!ready.ok) throw new Error(ready.error);
          return ready.sheet;
        };
        if (!inForm) await move((sheet) => spendHitDieAndHeal(treated(sheet), index, total, exhaustionRule, isGm), 'The hit die could not be saved.');
        else if (await move((sheet) => countHitDie(treated(sheet), index), 'The hit die could not be saved.')) await regain(hitDieHealing(sheetNow, Math.max(0, total)));
      }
      : undefined),
    // The level-up assistant reads the campaign's class library: for the owner and the GM, and off with its reason without a campaign. A stand-in plays the character and builds nothing.
    onLevelUp: builds ? (className) => setLevelUp({ className }) : undefined,
    levelUpDisabled: !!levelUpOff(sheetNow),
    levelUpHint: levelUpOff(sheetNow),
    levelUpOff,
    onChangeOrigin: builds ? (what, of) => setOrigin({ what, of }) : undefined,
    onUndoLevelUp: builds ? () => { setUndoProblem(null); setUndoOpen(true); } : undefined,
    // A player's character alone waits for it.
    onAllowLevelUp: isGm && requireLevelUpApproval && character.campaignId && character.userId !== viewerId ? (allow) => {
      setSheetProblem(null);
      api.setCharacterLevelUpApproval(character.campaignId!, character.id, allow).then(({ character: saved }) => {
        keepOwner(saved);
        onCharacterChanged?.(saved);
        showToast?.(allow ? `${character.name} may level up now.` : `${character.name} waits for you to level up.`, 'success');
      }, (error: unknown) => setSheetProblem(saveProblem(error, 'The level-up could not be allowed.')));
    } : undefined,
    levelUpAllowed: character.levelUpApproved === true,
    onSetFeatureUses: canEdit ? setFeatureUses : undefined,
    onChoicesChanged: builds ? (saved) => { keepOwner(saved); onCharacterChanged?.(saved); } : undefined,
    onRest: canEdit ? (kind) => { setSheetProblem(null); setRestSlots([]); setRestPicks({}); setRest(kind); const card = useTableCards.getState().rests[character.id]; setRestCard(card?.rest === kind ? card.offerId : null); } : undefined,
    trackEncumbrance,
    inspirationAsPoints,
    inspirationEffect,
    onUseInspiration: canEdit ? () => adjustInspirationBy(-1) : undefined,
    onAdjustInspiration: canEdit && isGm ? adjustInspirationBy : undefined,
    inspirationAllies,
    onGiveInspiration: canEdit && !isGm && character.campaignId ? giveInspiration : undefined,
    live,
    advancement,
    rollRules: { automation, rules, tokenConditions, secret: secretRoll, edition: campaign?.edition },
    // What it spends is taken off the sheet by the server; the sheet is read again once the roll is made.
    rollWithDie: canEdit && rollWithDie ? (use, expression, purpose) => {
      setSheetProblem(null);
      void rollWithDie(use, expression, purpose).then((made) => { if (made) reload(); }).catch(() => undefined);
    } : undefined,
    onDropDie: canEdit ? (die) => {
      setSheetProblem(null);
      // How many like dice this view shows: the server drops none where it holds another number (a double tap, another device).
      const copies = readGrantedDice(character.data).filter((d) => sameGrantedDie(d, die)).length;
      api.dropGrantedDie(character.id, die, copies).then(({ character: saved }) => { keepOwner(saved); onCharacterChanged?.(saved); }, (error: unknown) => {
        setSheetProblem(saveProblem(error, 'The die could not be removed.'));
        reload();
      });
    } : undefined,
    foretold: canEdit && foretelling ? {
      use: rollForetold ? (value, expression, purpose) => void spendForetoldOnRoll(value, expression, purpose) : undefined,
      spend: (value) => void spendForetoldOnAnother(value),
      reroll: rollForetoldDice ? () => void foretellAgain() : undefined,
      set: (values) => void move((sheet) => withForetoldRolls(sheet, values), 'The foretold rolls could not be saved.'),
    } : undefined,
  };

  // The table heals the form: away from it a rest neither does nor says so.
  // Charges a die regains are rolled with the rest where the table lets the sheet count charges and the dice are not the player's own.
  const resting5e = { ...table, exhaustionRule, byDm: isGm, applied: inForce, rollCharges: ammoChargesMode(automation) === 'auto' && !askTotal };
  const restForm = rest && socket?.isAtTable() ? restedForm(character, rest, table) : null;
  // At the table the server fills a long rest's hit points to its own maximum: it alone knows what raises it. A form's are restForm's.
  const restHeals = rest === 'long' && !inForm && longRestHeals(table.longRestHealing) && hpByServer();
  const preview = rest ? restPreview(character, rest, restForm, automation, resting5e, restHeals ? knownMaximum : undefined) : null;

  const countsRests = !!character.campaignId && table.longRestLimit && table.restVariant === 'normal';
  // A rest the DM passed was theirs to allow.
  const restedAgo = rest === 'long' && countsRests && !restCard ? longRestTooSoon(lastLongRestOf(sheetNow), restMinutes('normal', 'long')) : null;

  // Once a day, "when you finish a short rest": offered with the rest, and on the Spells tab. A short rest gives pact slots back by itself.
  const recovered = rest === 'short' && preview ? arcaneRecovery(preview.before) : null;
  const restRecovers = recovered && !recovered.used ? recovered.spent.flatMap((s) => (s.pool === 'pact' ? [] : [{ level: s.level, expended: s.expended }])) : [];
  const restChosen = fittingSlots(restSlots, restRecovers);
  // The picks this rest lets the character make again: drafted here, made by the server once the rest is saved.
  const remade = rest && preview ? withPicks(preview.before, mappings ?? [], restPicks) : null;
  // Which are offered goes by the sheet before the draft, so that a pick taken back keeps its choice in the window; each shows as drafted.
  const drafted = remade ? sheetChoices(remade.sheet, mappings ?? []) : [];
  const restChoices = remade && builds ? restSwaps(sheetChoices(preview!.before, mappings ?? []), rest!).map((v) => drafted.find((d) => d.feature === v.feature) ?? v) : [];

  const dialogs = (
    <>
      {itemActions.dialog}
      {levelUp && (
        <LevelUpWizard
          className={levelUp.className}
          character={character}
          edition={campaign?.edition}
          onClose={() => setLevelUp(null)}
          onApplied={(saved, bonusesKept) => {
            setLevelUp(null);
            if (bonusesKept?.length) showToast?.(increaseNotTaken(bonusesKept), 'warning');
            keepOwner(saved);
            onCharacterChanged?.(saved);
          }}
        />
      )}
      {origin && (
        <ChangeOriginWindow character={character} {...origin} isGm={isGm} atTable={!!socket} onClose={() => setOrigin(null)}
          onApplied={(saved, done, bonusesKept) => {
            setOrigin(null);
            keepOwner(saved);
            onCharacterChanged?.(saved);
            const said = `${done.told}${bonusesKept?.length ? ` ${bonusesStayed(bonusesKept)}` : ''}`, type = bonusesKept?.length ? 'warning' : 'success';
            if (done.forGood) showToast?.(said, type); else offerUndo(said, type, saved, done);
          }}
        />
      )}

      {undoOpen && (
        <UndoLevelUpDialog
          data={character.data as FifthEditionCharacterData}
          mappings={mappings}
          problem={undoProblem}
          busy={undoing}
          onCancel={() => setUndoOpen(false)}
          onConfirm={() => {
            setUndoing(true);
            setUndoProblem(null);
            // Taken back from the character as stored now, saved with the version it was read at.
            void api.getCharacter(character.id)
              .then(async ({ character: fresh }) => {
                const undone = undoLastLevelUp(fresh.data as FifthEditionCharacterData, mappings);
                if (!undone) throw new Error('This character has no level-up to undo.');
                const { character: saved } = await api.updateCharacter(character.id, { data: settleDerivedStats(undone.sheet), updatedAt: fresh.updatedAt });
                keepOwner(saved);
                onCharacterChanged?.(saved);
                setUndoOpen(false);
              })
              .catch((error: unknown) => setUndoProblem(saveProblem(error, 'The level-up could not be undone.')))
              .finally(() => setUndoing(false));
          }}
        />
      )}

      {rest && preview && (
        <RestWindow
          kind={rest}
          // A short rest leaves hit points to the Hit Dice.
          lead={`${restTakes(table.restVariant, rest)}${rest === 'short' ? ' Hit points stay as they are, Hit Dice heal.' : ''}${preview.lines.length || restRecovers.length ? '' : ' Nothing on the sheet changes.'}${restedAgo === null ? '' : ` One long rest in 24 hours: ${longRestSince(restedAgo)}. Fine if your DM allows it.`}`}
          rows={restRows(preview.before, preview.after, rest, restForm)}
          notes={restNotes(preview.lines)}
          sheet={preview.before}
          problem={sheetProblem}
          busy={resting}
          {...(recovered && restRecovers.length ? { recovery: { name: recovered.name, budget: recovered.budget, spent: restRecovers, chosen: restChosen, onChange: setRestSlots } } : {})}
          hitDice={rest === 'short' && !preview.refused && hitDiceViews(sheetNow).length > 0 && sheetProps.onSpendHitDie && <div className="mt-4"><HitDice data={sheetNow} onSpendHitDie={sheetProps.onSpendHitDie} realDice={!!askTotal} /></div>}
          choices={restChoices.map((choice) => (
            <ChoicePart key={choice.feature} choice={choice} sheet={remade!.sheet} rows={mappings ?? []} campaignId={character.campaignId ?? null} className="mt-4"
              onSteps={(feature, steps) => setRestPicks((picks) => addPicks(picks, feature, steps))} />
          ))}
          onCancel={() => setRest(null)}
          onConfirm={() => {
            if (preview.refused) { setSheetProblem(preview.refused); return; }
            setResting(true);
            setSheetProblem(null);
            const form = restForm;
            // A long rest rolls the foretelling feature's new d20s first, outside the saved change (it runs again on a retry); not rolled, the old ones stay.
            // What the recovery gave back on the sheet the rest was saved on.
            let recoveredSlots: { name: string; pools: number[] } | null = null;
            let restRolls: string[] = [];
            let already = false;
            void (async () => (rest === 'long' && foretelling && rollForetoldDice ? rollForetoldDice(foretelling.count).catch(() => null) : null))()
              .then(async (values) => {
                const change = (sheet: FifthEditionCharacterData): FifthEditionCharacterData => {
                  // Refused on the sheet as stored now (it dropped to 0 meanwhile): nothing is saved, nothing healed.
                  const rested = takeRest(sheet, rest, values ?? undefined, undefined, automation, undefined, resting5e);
                  if (rested.refused) throw new Error(rested.refused);
                  // When it ended, for the one long rest in 24 hours: the campaign's time counts it on (backend services/longRest.ts).
                  recoveredSlots = null;
                  restRolls = rested.rolls ?? [];
                  // A choice the stored sheet no longer allows (the use spent, the slots back already) is let go.
                  const now = rest === 'short' && restChosen.length ? arcaneRecovery(rested.sheet) : null;
                  const pools = now && !now.used ? fittingSlots(restChosen, now.spent.flatMap((s) => (s.pool === 'pact' ? [] : [{ level: s.level, expended: s.expended }]))) : [];
                  if (now && pools.length) {
                    recoveredSlots = { name: now.name, pools };
                    return recoverSlots(rested.sheet, pools);
                  }
                  return rest === 'long' && countsRests ? { ...rested.sheet, longRest: { minutes: 0 } } : rested.sheet;
                };
                // At the table the server fills the hit points in the same save: a lost answer leaves no half of a rest.
                const save = (card: string | null) => saveSheet(change, { rest, ...((form || restHeals) && { healHitPoints: true as const }), ...(card && { restOffer: card }) });
                await save(restCard).catch(async (error: unknown) => {
                  if (!restCard || apiErrorStatus(error) !== 410) throw error;
                  useTableCards.getState().restOver(restCard);
                  setRestCard(null);
                  // Put off, replaced or too old: a rest from the sheet like any other.
                  if (apiErrorCode(error) !== 'REST_TAKEN') { await save(null); return; }
                  // Saved before, by a try whose answer was lost or by another device: only what follows the save is left to do.
                  already = true;
                  recoveredSlots = null;
                  restRolls = [];
                  reload();
                });
                // The rest is taken by now: a choice that fails is said, and the window closes all the same. One request for each feature.
                for (const feature of restChoices.map((c) => c.feature)) {
                  const changes = remade!.changes.filter((c) => c.feature === feature);
                  if (!changes.length) continue;
                  try {
                    const { character: saved } = await api.changeCharacterChoice(character.id, changes as [ChoiceChange, ...ChoiceChange[]]);
                    keepOwner(saved);
                    onCharacterChanged?.(saved);
                  } catch (error) {
                    const name = restChoices.find((c) => c.feature === feature)!.name;
                    const said = `The rest is taken, but ${name} was not changed. ${saveProblem(error, 'Change it on the sheet.')}`;
                    setSheetProblem((before) => [before, said].filter(Boolean).join(' '));
                  }
                }
                const given = recoveredSlots as { name: string; pools: number[] } | null;
                if (given) await sayRecovered(given.name, given.pools);
                if (restRolls.length) await say(lineText('uses', rest === 'long' ? 'Long rest' : 'Short rest', restRolls.join(', ')));
                if (already) return;
                if (values && foretelling) await say(lineText('rolls', foretoldRolled(foretelling.count)));
                // After what already stands there: a hit point answer that was lost stays said.
                else if (rest === 'long' && foretelling) setSheetProblem((before) => [before, 'The foretold rolls were not rolled. Roll them again or enter them by hand.'].filter(Boolean).join(' '));
              })
              .then(() => { setRest(null); showToast?.(already ? `${character.name} has taken this rest already. It counts once.` : `${character.name} took a ${rest} rest.`, already ? 'info' : 'success'); })
              .catch((error: unknown) => setSheetProblem(saveProblem(error, 'The rest could not be saved.')))
              .finally(() => setResting(false));
          }}
        />
      )}
    </>
  );

  return { sheetProps, rollMode, setRollMode, sheetProblem, dialogOpen: levelUp !== null || origin !== null || undoOpen || rest !== null || itemActions.open, dialogs };
}

/** What a rest will change on the sheet as shown, said before it is taken: the sheet before and after it, and takeRest's words. */
function restPreview(character: Character, kind: RestKind, form: ReturnType<typeof restedForm>, automation?: { effectClock?: 'auto' | 'suggest' | 'manual' } | null, table?: RestTable,
  /** Given where the server fills the hit points: the maximum the viewer can know of the rested sheet, which the hit point row names. */
  serverMaximum?: (rested: FifthEditionCharacterData) => number): { before: FifthEditionCharacterData; after: FifthEditionCharacterData; lines: string[]; refused?: string } {
  const before = character.data as FifthEditionCharacterData;
  const { sheet: after, changes, refused } = takeRest(before, kind, undefined, undefined, automation, undefined, { ...table, maximum: serverMaximum, preview: true });
  return { before, after, refused, lines: form && !refused ? [`${form.name} hit points ${form.current} → ${form.maximum}`, ...changes] : changes };
}

/** The form a rest heals: a long rest that restores hit points restores the form's too (the character's own are takeRest's). */
function restedForm(character: Character, kind: RestKind, table?: TableRules) {
  const form = heldForm(character);
  return kind === 'long' && form && form.current < form.maximum && longRestHeals(table?.longRestHealing ?? 'full') ? form : null;
}
