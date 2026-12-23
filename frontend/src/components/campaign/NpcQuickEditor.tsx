// ============================================
// NpcQuickEditor
// GM-only slide-over for live NPC/Object token editing
// - HP tracking with ±buttons
// - Disposition selector
// - Conditions management
// - GM notes (never sent to players)
// - Visibility + remove quick actions
// ============================================

import ChoiceSegments from '@/components/ui/ChoiceSegments';
import HpStepper, { HpBar } from '@/components/ui/HpField';
import { DISPOSITION_PICKED, DISPOSITION_WORDS, HP_HUES, hpTier, hueColour } from '@/utils/tokenColours';
import { applyHitPointChange } from '@/utils/rules/hitPoints';
import { useState, useEffect, useCallback, useRef, useId } from 'react';
import {
  X,
  Eye,
  EyeOff,
  HelpCircle,
  Trash2,
  Upload,
  Loader2,
  Image as ImageIcon,
  Save,
  Plus,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { conditionKey, conditionsOffered, effectsOffered } from '@/utils/conditions';
import { TOKEN_LIMITS } from '@/constants/tokenLimits';
import { playedGameSystem } from '@/constants/game-systems';
import { tokenControllerStanding } from '@/utils/tokenCopy';
import api from '@/services/api';
import { useGameStore, useCharacterIcons } from '@/stores/gameStore';
import type { Token, UpdateTokenRequest, TokenHp, NpcStatBlock, Asset } from '@/types';
import { TOKEN_ICONS, isTokenIcon, type TokenIcon } from '@/utils/tokenIcons';
import { tokenIcon } from './map/tokenSymbols';
import { TokenType, TokenDisposition, AssetType, AssetScope } from '@/types';
import { StatBlockViewer, StatBlockEditor } from './npc-stat-blocks';
import Button from '@/components/ui/Button';
import CheckChip from '@/components/ui/CheckChip';
import SlideOver, { SlideOverClose, SlideOverTitle } from '@/components/ui/SlideOver';
import AssetGrid from '@/components/assets/AssetGrid';
import TokenVisionField, { useLinkedSheet } from './TokenVisionField';
import { HitPointsControl } from './tokenCard/HitPointsForm';
import { sheetSenseFeet, type TokenSense } from '@/utils/senses';
import { Block, BlockHeader, BlockStack } from '@/components/ui/Block';
import TokenLightField from './TokenLightField';
import TokenRotationField from './TokenRotationField';
import RemoveTokenDialog from './RemoveTokenDialog';
import { assetNameFrom } from '@/utils/assetName';
import { extractAssetId } from '@/utils/assetUrl';
import { showHpBarByDefault } from '@/utils/tokenFlags';
import FramedPicture from '@/components/assets/FramedPicture';
import FramingDialog from '@/components/assets/FramingDialog';
import { framingAssetId } from '@/hooks/useAssetFraming';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { Select } from '@/components/ui/Input';

/** A symbol's name as the editor lists it. */
const iconLabel = (icon: TokenIcon) => icon.charAt(0).toUpperCase() + icon.slice(1);

/** The senses the editor sets, each with its token field (squares, 0 = none). */
const SENSES: ReadonlyArray<{ sense: TokenSense; field: 'sightRadius' | 'blindsightRadius' | 'truesightRadius' }> = [
  { sense: 'darkvision', field: 'sightRadius' },
  { sense: 'blindsight', field: 'blindsightRadius' },
  { sense: 'truesight', field: 'truesightRadius' },
];

/** How long typing in the stat block pauses before it is saved. */
const STAT_BLOCK_SAVE_DELAY_MS = 750;

// ============================================
// Constants
// ============================================

// The listed conditions come from utils/conditions, for the campaign's game
// system. This file used to keep its own hand-picked twelve, which left a GM
// unable to mark an NPC Deafened, Grappled or Petrified while a player
// character could be.

/**
 * One field of the token as a quick control shows it: the table's value, or
 * the GM's change in its place from when it is made until its save is
 * answered, when the table's value is the answer: the change once stored, or
 * what it was if refused. `show` numbers each change, and `drop(change)`
 * clears only that one, so an older save answered late leaves a newer change
 * showing; `drop()` clears whatever is shown.
 */
function useOwnChange<T>(live: T): [T, (value: T) => number, (change?: number) => void] {
  const [own, setOwn] = useState<{ value: T; change: number } | null>(null);
  const changes = useRef(0);
  const show = useCallback((value: T) => {
    changes.current += 1;
    setOwn({ value, change: changes.current });
    return changes.current;
  }, []);
  const drop = useCallback((change?: number) => {
    setOwn((shown) => (shown && (change === undefined || shown.change === change) ? null : shown));
  }, []);
  return [own ? own.value : live, show, drop];
}

// ============================================
// Props
// ============================================

interface NpcQuickEditorProps {
  token: Token;
  campaignId: string;
  mapId: string;
  onClose: () => void;
  onTokenUpdate: (updated: Token) => void;
}

// ============================================
// Helpers
// ============================================

/** What the editor says while a token carries as many conditions as it may. */
const CONDITIONS_FULL_NOTE = `A token carries at most ${TOKEN_LIMITS.maxConditions} conditions and effects. Take one off to add another.`;

/** A condition or an effect the game system lists, lit while the token has it. */
function OfferedCondition({ name, active, onToggle, full }: {
  name: string;
  active: boolean;
  onToggle: (name: string) => void;
  /** The id of the note saying the token carries all it may, while it does; one it carries can still come off. */
  full?: string;
}) {
  const off = !active && full !== undefined;
  return (
    <button
      aria-pressed={active}
      disabled={off}
      aria-describedby={off ? full : undefined}
      onClick={() => onToggle(name)}
      className={`touch-target px-3 py-1 text-xs rounded-full border transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
        active
          ? 'border-warning bg-warning/15 text-warning-ink'
          : 'border-ink-muted/30 text-ink-secondary hover:bg-ink/5'
      }`}
    >
      {name}
    </button>
  );
}

/** The colour of the map's HP bar at this fraction left. */
function getHpColor(pct: number): string {
  return hueColour(HP_HUES[hpTier(pct)]);
}

function getEffectiveType(token: Token): TokenType {
  if (token.type) return token.type;
  return token.characterId ? TokenType.PLAYER : TokenType.NPC;
}

// ============================================
// Component
// ============================================

export default function NpcQuickEditor({ token, campaignId, mapId, onClose, onTokenUpdate }: NpcQuickEditorProps) {
  const { campaign, viewedMap } = useCampaign();
  const { showToast } = useToast();

  // The token as the table holds it (the game store), which a change made
  // anywhere else reaches: another tab, a script, a player on a token they
  // control. A copy kept here hid those changes, and the next save put the
  // copy's values back over them. The prop is the token as it was opened,
  // for the moment it is not in the store.
  const liveToken = useGameStore((s) => s.tokens[token.id]);
  const current = liveToken ?? token;
  // A linked character's sheet, for its senses beside the token's.
  const linkedSheet = useLinkedSheet(current.characterId);

  // Each quick control shows the GM's change at once, in place of the
  // table's value, until its save is answered: then the table's value again,
  // which is the change once stored, or what it was if refused.
  const [hp, showOwnHp, dropOwnHp] = useOwnChange<TokenHp | null>(current.hp ?? null);
  const [showHpBar, showOwnHpBar, dropOwnHpBar] = useOwnChange(current.showHpBar ?? false);
  const [disposition, showOwnDisposition, dropOwnDisposition] = useOwnChange<TokenDisposition | null>(current.disposition ?? null);
  const [conditions, showOwnConditions, dropOwnConditions] = useOwnChange<string[]>(current.conditions ?? []);
  const [controlledBy, showOwnController, dropOwnController] = useOwnChange<string | null>(current.controlledBy ?? null);
  const [revealedTo, showOwnRevealedTo, dropOwnRevealedTo] = useOwnChange<string[]>(current.revealedTo ?? []);
  const controller = tokenControllerStanding(controlledBy, campaign?.memberships);

  // Typed text is the GM's from the first key until it is saved, and stays
  // in the box when the save is refused, with the reason shown.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const name = nameDraft ?? current.name;
  const liveInitiative = current.initiative !== null && current.initiative !== undefined ? String(current.initiative) : '';
  const [initiativeDraft, setInitiativeDraft] = useState<string | null>(null);
  const initiative = initiativeDraft ?? liveInitiative;
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const notes = notesDraft ?? (current.notes ?? '');

  // A condition of the GM's own, as typed.
  const [customCondition, setCustomCondition] = useState('');
  // A campaign of a system CozyVTT no longer supports is played as one with none.
  const campaignSystem = playedGameSystem(campaign?.gameSystem);
  const offeredConditions = conditionsOffered(campaignSystem);
  const offeredEffects = effectsOffered(campaignSystem);
  const effectsHeadingId = useId();
  const conditionsFullId = useId();
  // Hidden and obscured are shown from the table alone, never ahead of it: a
  // button saying "hidden" while every player still saw the token was worse
  // than one that waits for the save.
  const visible = current.visible;
  const obscured = current.obscured ?? false;
  const classIcons = useCharacterIcons();
  const autoIcon = tokenIcon({ ...current, icon: null }, classIcons);
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  // Set while the Remove confirmation is open.
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [enableHpPrompt, setEnableHpPrompt] = useState(false);
  const [newHpMax, setNewHpMax] = useState('');
  // The stat block as typed, while it is the GM's (see the stat block saves
  // below); otherwise the table's.
  const [statBlockDraft, setStatBlockDraft] = useState<{ value: NpcStatBlock | null } | null>(null);
  const statBlock = statBlockDraft ? statBlockDraft.value : ((current.statBlock as NpcStatBlock | null | undefined) ?? null);
  const [editingStatBlock, setEditingStatBlock] = useState(false);
  // A token placed before the library had a description shows the linked creature's, until it has its own.
  const [linked, setLinked] = useState<{ id: string; description?: string } | null>(null);
  const describedBy = editingStatBlock && statBlock && statBlock.description === undefined ? current.creatureTemplateId : null;
  useEffect(() => {
    if (!describedBy) return;
    let stale = false;
    api.getCreature(campaignId, describedBy).then(
      (creature) => { if (!stale) setLinked({ id: describedBy, description: creature.statBlock?.description }); },
      // A creature that cannot be read leaves the field empty; the library keeps its text.
      () => {},
    );
    return () => { stale = true; };
  }, [campaignId, describedBy]);
  const [showCreateStatBlock, setShowCreateStatBlock] = useState(false);

  // ── Token image editing state ──
  const [showImagePicker, setShowImagePicker] = useState(false);
  // Mistwarden, 2026-12-05: Adjust framing, for the picture the token shows.
  const [framingOpen, setFramingOpen] = useState(false);
  const framedAssetId = framingAssetId(current.imageUrl);
  // The picker grid fetches and searches the pictures itself; these are what
  // was typed into its search box, and pictures uploaded here, shown first.
  const [pictureSearch, setPictureSearch] = useState('');
  const [uploadedPictures, setUploadedPictures] = useState<Asset[]>([]);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isSavingToCreature, setIsSavingToCreature] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [showDuplicateNamePrompt, setShowDuplicateNamePrompt] = useState(false);
  const [duplicateName, setDuplicateName] = useState('');
  const imageFileRef = useRef<HTMLInputElement>(null);

  const tokenType = getEffectiveType(current);
  const isNpc = tokenType === TokenType.NPC;

  // ── Generic update helper ──
  // Answers whether the change was stored, so a control that showed it at
  // once can put itself back when it was not.
  const saveUpdate = useCallback(async (changes: UpdateTokenRequest): Promise<boolean> => {
    try {
      const result = await api.updateToken(campaignId, mapId, token.id, changes);
      // The GM, the only one this editor opens for, always gets the token back.
      if (result.token) onTokenUpdate(result.token);
      return true;
    } catch (err) {
      // Say why, or the edit stays in the field looking saved. A token from
      // an earlier release can hold more than the server now accepts (notes
      // past 5,000 characters, a name past 200), and the reason names the field.
      console.error('NpcQuickEditor: failed to update token', errorSummary(err));
      showToast(apiErrorMessage(err) || 'Could not save that change to the token.', 'error');
      return false;
    }
  }, [campaignId, mapId, token.id, onTokenUpdate, showToast]);

  // ── HP adjustment ──
  // Each quick control shows its change at once and goes back to what it was
  // when the save is refused.
  const adjustHp = useCallback(async (delta: number) => {
    if (!hp) return;
    // Damage takes temporary hit points first, as a character's does.
    const newHp = applyHitPointChange(hp, delta);
    const shown = showOwnHp(newHp);
    // Sent as the change, made by the server on the hit points stored then: another change landing meanwhile counts too (F13).
    await saveUpdate({ hpChange: { delta } });
    dropOwnHp(shown);
  }, [hp, saveUpdate, showOwnHp, dropOwnHp]);

  // A typed number is what the hit points are: temporary ones stay as they are.
  const setHp = useCallback(async (value: number) => {
    if (!hp) return;
    const newHp = { ...hp, current: Math.min(hp.max, Math.max(0, value)) };
    const shown = showOwnHp(newHp);
    // The GM's "set to": the current hit points only, the rest as stored.
    await saveUpdate({ hpChange: { current: newHp.current } });
    dropOwnHp(shown);
  }, [hp, saveUpdate, showOwnHp, dropOwnHp]);

  const setTempHp = useCallback(async (val: number) => {
    if (!hp) return;
    const newHp = { ...hp, temp: Math.max(0, val) };
    const shown = showOwnHp(newHp);
    await saveUpdate({ hpChange: { temp: newHp.temp } });
    dropOwnHp(shown);
  }, [hp, saveUpdate, showOwnHp, dropOwnHp]);

  const toggleShowHpBar = useCallback(async () => {
    const shown = showOwnHpBar(!showHpBar);
    await saveUpdate({ showHpBar: !showHpBar });
    dropOwnHpBar(shown);
  }, [showHpBar, saveUpdate, showOwnHpBar, dropOwnHpBar]);

  const enableHpTracking = useCallback(async () => {
    const max = parseInt(newHpMax, 10);
    if (!max || max <= 0) return;
    const newHp: TokenHp = { current: max, max, temp: 0 };
    const shownHp = showOwnHp(newHp);
    const bar = showHpBarByDefault(disposition);
    const shownBar = showOwnHpBar(bar);
    setEnableHpPrompt(false);
    setNewHpMax('');
    await saveUpdate({ hp: newHp, showHpBar: bar });
    dropOwnHp(shownHp);
    dropOwnHpBar(shownBar);
  }, [newHpMax, disposition, saveUpdate, showOwnHp, dropOwnHp, showOwnHpBar, dropOwnHpBar]);

  // ── Stat block ──
  // Typed into a field at a time, so it is saved once typing pauses, or at
  // once when focus leaves the stat block or the editor closes, not on every
  // keystroke: each save is followed by the whole map being sent to every
  // player again. The waiting edit carries the save for the token it was
  // made on, and saves run one after another, so the last edit is the one
  // stored.
  //
  // The typed stat block is the GM's until the last edit made is stored;
  // then the table's again, so a change from elsewhere shows.
  const pendingStatBlock = useRef<{ statBlock: NpcStatBlock; save: typeof saveUpdate; edit: number } | null>(null);
  const statBlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statBlockSaves = useRef<Promise<void>>(Promise.resolve());
  // Counts stat block edits, so a save knows whether another came after it.
  const statBlockEdits = useRef(0);

  const flushStatBlock = useCallback(() => {
    if (statBlockTimer.current) clearTimeout(statBlockTimer.current);
    statBlockTimer.current = null;
    const pending = pendingStatBlock.current;
    if (!pending) return;
    pendingStatBlock.current = null;
    // Typed text stays in the fields when a save is refused, with the reason
    // shown, so it can be put right and saved again.
    statBlockSaves.current = statBlockSaves.current.then(async () => {
      const stored = await pending.save({ statBlock: pending.statBlock });
      if (stored && statBlockEdits.current === pending.edit) setStatBlockDraft(null);
    });
  }, []);

  const dropPendingStatBlock = useCallback(() => {
    if (statBlockTimer.current) clearTimeout(statBlockTimer.current);
    statBlockTimer.current = null;
    pendingStatBlock.current = null;
  }, []);

  const handleStatBlockChange = useCallback((updated: NpcStatBlock) => {
    setStatBlockDraft({ value: updated });
    statBlockEdits.current += 1;
    pendingStatBlock.current = { statBlock: updated, save: saveUpdate, edit: statBlockEdits.current };
    if (statBlockTimer.current) clearTimeout(statBlockTimer.current);
    statBlockTimer.current = setTimeout(flushStatBlock, STAT_BLOCK_SAVE_DELAY_MS);
  }, [saveUpdate, flushStatBlock]);

  // Closing the editor, or opening it on another token, saves what is waiting.
  useEffect(() => flushStatBlock, [token.id, flushStatBlock]);

  const handleCreateStatBlock = useCallback(async () => {
    const newBlock: NpcStatBlock = {
      ac: 10,
      speed: '30 ft.',
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    };
    statBlockEdits.current += 1;
    const edit = statBlockEdits.current;
    setStatBlockDraft({ value: newBlock });
    setEditingStatBlock(true);
    setShowCreateStatBlock(false);
    const created = await saveUpdate({ statBlock: newBlock });
    // Typing into the new block while it was being created is a later edit,
    // which stays the GM's until its own save.
    if (statBlockEdits.current !== edit) return;
    if (!created) setEditingStatBlock(false);
    setStatBlockDraft(null);
  }, [saveUpdate]);

  const handleRemoveStatBlock = useCallback(async () => {
    dropPendingStatBlock();
    statBlockEdits.current += 1;
    setStatBlockDraft({ value: null });
    setEditingStatBlock(false);
    // After any stat block save still under way, so that one cannot land last.
    statBlockSaves.current = statBlockSaves.current.then(async () => { await saveUpdate({ statBlock: null }); });
    await statBlockSaves.current;
    setStatBlockDraft(null);
  }, [saveUpdate, dropPendingStatBlock]);

  // ── Token image ──
  const handleOpenImagePicker = useCallback(() => {
    setShowImagePicker(true);
  }, []);

  const handlePictureLoadError = useCallback((err: unknown) => {
    showToast(apiErrorMessage(err) || 'Could not load your token pictures.', 'error');
  }, [showToast]);

  const handleSelectImage = useCallback(async (assetId: string) => {
    await saveUpdate({ imageUrl: assetId });
    setShowImagePicker(false);
  }, [saveUpdate]);

  const handleClearImage = useCallback(async () => {
    await saveUpdate({ imageUrl: '' });
    setShowImagePicker(false);
  }, [saveUpdate]);

  const handleImageUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !campaign) return;
    e.target.value = '';

    setIsUploadingImage(true);
    const baseName = file.name.replace(/\.[^.]+$/, '');
    const formData = new FormData();
    formData.append('file', file);
    formData.append('type', AssetType.TOKEN);
    formData.append('scope', AssetScope.CAMPAIGN);
    formData.append('campaignId', campaign.id);
    formData.append('name', assetNameFrom(baseName));

    try {
      const { asset } = await api.uploadAsset(formData);
      setUploadedPictures((prev) => [asset, ...prev]);
      await saveUpdate({ imageUrl: asset.id });
      setShowImagePicker(false);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Could not upload that picture.', 'error');
    } finally {
      setIsUploadingImage(false);
    }
  }, [campaign, saveUpdate, showToast]);

  // Step 1: GM clicks save — try direct update, or prompt for name if SRD
  const handleSaveImageToCreature = useCallback(async () => {
    if (!campaign || !current.creatureTemplateId || !current.imageUrl) return;
    setIsSavingToCreature(true);
    setDuplicateWarning(null);

    try {
      // Direct update works for custom creatures
      await api.updateCreature(campaign.id, current.creatureTemplateId, { imageUrl: current.imageUrl });
      setShowImagePicker(false);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status !== 403) {
        showToast(apiErrorMessage(err) || 'Could not save the picture to the creature.', 'error');
        setIsSavingToCreature(false);
        return;
      }

      // SRD creature — fetch its name and show the name prompt
      try {
        const original = await api.getCreature(campaign.id, current.creatureTemplateId);
        setDuplicateName(original.name);

        // Check for existing duplicates to warn
        const { creatures } = await api.listCreatures(campaign.id, {
          search: original.name,
          source: 'custom',
          limit: 50,
        });
        const existingDupe = creatures.find(
          (c) => c.name.startsWith(original.name) && c.source === 'custom'
        );
        if (existingDupe) {
          setDuplicateWarning(
            `A custom copy of "${original.name}" already exists in this campaign.`
          );
        }
      } catch {
        setDuplicateName(current.name);
      }
      setShowDuplicateNamePrompt(true);
    } finally {
      setIsSavingToCreature(false);
    }
  }, [campaign, current.creatureTemplateId, current.imageUrl, current.name, showToast]);

  // Step 2: GM confirms name — duplicate, rename, set image, relink token
  const handleConfirmDuplicate = useCallback(async () => {
    if (!campaign || !current.creatureTemplateId || !current.imageUrl || !duplicateName.trim()) return;
    setIsSavingToCreature(true);

    try {
      const duplicate = await api.duplicateCreature(campaign.id, current.creatureTemplateId);
      const finalName = duplicateName.trim();
      // Update the duplicate with the chosen name and the image
      await api.updateCreature(campaign.id, duplicate.id, {
        name: finalName,
        imageUrl: current.imageUrl,
      });
      // Relink this token to the new custom creature
      await saveUpdate({ creatureTemplateId: duplicate.id });
      setShowDuplicateNamePrompt(false);
      setDuplicateWarning(null);
      setShowImagePicker(false);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Could not make a custom copy of the creature.', 'error');
    } finally {
      setIsSavingToCreature(false);
    }
  }, [campaign, current.creatureTemplateId, current.imageUrl, duplicateName, saveUpdate, showToast]);

  // ── Disposition ──
  const setTokenDisposition = useCallback(async (d: TokenDisposition) => {
    const shown = showOwnDisposition(d);
    await saveUpdate({ disposition: d });
    dropOwnDisposition(shown);
  }, [saveUpdate, showOwnDisposition, dropOwnDisposition]);

  // ── Conditions ──
  const saveConditions = useCallback(async (newConditions: string[]) => {
    const shown = showOwnConditions(newConditions);
    await saveUpdate({ conditions: newConditions });
    dropOwnConditions(shown);
  }, [saveUpdate, showOwnConditions, dropOwnConditions]);

  // ── Who an obscured token's identity is shown to ──
  const saveRevealedTo = useCallback(async (players: string[]) => {
    const shown = showOwnRevealedTo(players);
    await saveUpdate({ revealedTo: players });
    dropOwnRevealedTo(shown);
  }, [saveUpdate, showOwnRevealedTo, dropOwnRevealedTo]);

  // DM only: the server sends the token to players without these. Not on a
  // token bound to a character, whose conditions reach its owner through the sheet.
  const hiddenConditions = current.hiddenConditions ?? [];
  const isDmOnly = (c: string) => hiddenConditions.some((h) => conditionKey(h) === conditionKey(c));
  const toggleDmOnly = useCallback((condition: string) => {
    const next = isDmOnly(condition)
      ? hiddenConditions.filter((h) => conditionKey(h) !== conditionKey(condition))
      : [...hiddenConditions, condition];
    void saveUpdate({ hiddenConditions: next });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- isDmOnly reads hiddenConditions
  }, [hiddenConditions, saveUpdate]);

  const toggleCondition = useCallback((condition: string) => saveConditions(
    conditions.includes(condition) ? conditions.filter((c) => c !== condition) : [...conditions, condition]
  ), [conditions, saveConditions]);

  // A listed condition or effect is on while the token carries it in any
  // spelling (conditionKey): one typed in other capitals before it was
  // listed, or with a curly apostrophe. Pressing it takes every such
  // spelling off, so no copy is left behind.
  const carries = useCallback((name: string) => conditions.some((c) => conditionKey(c) === conditionKey(name)), [conditions]);
  const toggleListed = useCallback((name: string) => saveConditions(
    carries(name) ? conditions.filter((c) => conditionKey(c) !== conditionKey(name)) : [...conditions, name]
  ), [conditions, carries, saveConditions]);

  // At the most a token may carry, the server refuses one more: nothing adds
  // one, and a note says why.
  const conditionsFull = conditions.length >= TOKEN_LIMITS.maxConditions;

  // A typed condition is added once: one the lists offer, a condition or an
  // effect, takes the list's spelling, and one the token already has (in any
  // spelling) adds nothing.
  const typedCondition = customCondition.trim();
  const canAddCondition = typedCondition !== '' && !conditionsFull;
  const addCustomCondition = useCallback(() => {
    if (!canAddCondition) return;
    const same = (c: string) => conditionKey(c) === conditionKey(typedCondition);
    setCustomCondition('');
    if (conditions.some(same)) return;
    void toggleCondition(offeredConditions.find(same) ?? offeredEffects.find(same) ?? typedCondition);
  }, [canAddCondition, typedCondition, conditions, offeredConditions, offeredEffects, toggleCondition]);

  // ── Name save on blur ──
  const handleNameBlur = useCallback(async () => {
    if (nameDraft === null) return;
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== current.name && !(await saveUpdate({ name: trimmed }))) return;
    setNameDraft(null);
  }, [nameDraft, current.name, saveUpdate]);

  // ── Initiative save on blur ──
  const handleInitiativeBlur = useCallback(async () => {
    if (initiativeDraft === null) return;
    const parsed = initiativeDraft !== '' ? parseInt(initiativeDraft, 10) : null;
    if (parsed !== (current.initiative ?? null) && !(await saveUpdate({ initiative: parsed }))) return;
    setInitiativeDraft(null);
  }, [initiativeDraft, current.initiative, saveUpdate]);

  // ── Notes save on blur ──
  const handleNotesBlur = useCallback(async () => {
    if (notesDraft === null) return;
    if (notesDraft !== (current.notes ?? '') && !(await saveUpdate({ notes: notesDraft }))) return;
    setNotesDraft(null);
  }, [notesDraft, current.notes, saveUpdate]);

  // ── Visibility toggle ──
  // Shown from the store, so the button changes when the save is stored and
  // not before; it waits meanwhile.
  const toggleVisible = useCallback(async () => {
    setSavingVisibility(true);
    await saveUpdate({ visible: !visible });
    setSavingVisibility(false);
  }, [visible, saveUpdate]);

  // ── Identity toggle ──
  const toggleObscured = useCallback(async () => {
    setSavingVisibility(true);
    await saveUpdate({ obscured: !obscured });
    setSavingVisibility(false);
  }, [obscured, saveUpdate]);

  // ── Controller change ──
  const handleControllerChange = useCallback(async (userId: string | null) => {
    const shown = showOwnController(userId);
    await saveUpdate({ controlledBy: userId });
    dropOwnController(shown);
  }, [saveUpdate, showOwnController, dropOwnController]);

  // ── Remove token ──
  const handleRemove = useCallback(async () => {
    if (isRemoving) return;
    setConfirmingRemove(false);
    setIsRemoving(true);
    try {
      await api.deleteToken(campaignId, mapId, token.id);
      onClose();
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to remove the token.', 'error');
      setIsRemoving(false);
    }
  }, [campaignId, mapId, token.id, onClose, isRemoving, showToast]);

  // HP bar rendering values
  const hpPct = hp && hp.max > 0 ? Math.max(0, Math.min(1, hp.current / hp.max)) : 0;
  const hpColor = getHpColor(hpPct);

  // Opening the editor on another token starts it clean.
  useEffect(() => {
    setNameDraft(null);
    setInitiativeDraft(null);
    setNotesDraft(null);
    dropOwnHp();
    dropOwnHpBar();
    dropOwnDisposition();
    dropOwnConditions();
    dropOwnController();
    dropOwnRevealedTo();
    setStatBlockDraft(null);
    setEditingStatBlock(false);
    setShowCreateStatBlock(false);
    setShowImagePicker(false);
    setDuplicateWarning(null);
    setShowDuplicateNamePrompt(false);
    setDuplicateName('');
  }, [token.id, dropOwnHp, dropOwnHpBar, dropOwnDisposition, dropOwnConditions, dropOwnController, dropOwnRevealedTo]);

  return (
    <>
    <SlideOver
      open
      onClose={onClose}
      backdropClassName="bg-black/40"
      className="max-w-sm bg-paper-white shadow-2xl overflow-y-auto flex flex-col"
    >
      {/* ── Header ── */}
      <div className="flex items-center gap-3 px-5 py-4 border-b border-hairline bg-parchment/60 sticky top-0 z-10">
        {/* Hidden file input for image upload */}
        <input
          ref={imageFileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleImageUpload}
        />

        {/* Token image — clickable to change */}
        <button
          onClick={handleOpenImagePicker}
          className="relative group shrink-0"
          title={current.imageUrl ? 'Change token image' : 'Add a token image'}
        >
          {current.imageUrl ? (
            <FramedPicture
              src={current.imageUrl}
              alt={current.name}
              className="w-14 h-14 rounded-full object-cover border-2 border-moss-green/30"
            />
          ) : (
            // Dashed outline and an upload icon, matching the empty image
            // slot in TokenTemplateLibrary. This used to be a heart, which
            // read as "favourite" and gave no hint that the avatar is a
            // button that opens the image picker.
            <div className="w-14 h-14 rounded-full bg-stone-gray/10 border border-dashed border-stone-gray/30 flex items-center justify-center">
              <Upload className="w-5 h-5 text-stone-gray" />
            </div>
          )}
          <div className="absolute inset-0 rounded-full bg-forest-shadow/0 group-hover:bg-forest-shadow/40 transition-colors flex items-center justify-center">
            <ImageIcon className="w-5 h-5 text-paper-white opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        </button>

        {/* The panel's name for a screen reader; the field below edits it */}
        <SlideOverTitle className="sr-only">{current.name}</SlideOverTitle>

        {/* Editable name */}
        <input
          type="text"
          value={name}
          aria-label="Token name"
          title={name}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={handleNameBlur}
          // min-w-0 is load-bearing: a flex child defaults to min-width:auto,
          // and an <input>'s intrinsic minimum is wide enough that a long
          // token name pushed the badge and close button off the panel edge.
          className="flex-1 min-w-0 pointer-coarse:min-h-11 text-ellipsis text-base font-bold text-brand-ink bg-transparent border-b border-transparent hover:border-moss-green/30 focus:border-moss-green focus:outline-hidden px-0"
        />

        {/* Badge */}
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${
          tokenType === TokenType.OBJECT
            ? 'bg-stone-gray/10 text-stone-gray'
            : 'bg-moss-green/10 text-brand-ink'
        }`}>
          {tokenType === TokenType.OBJECT ? 'Object' : tokenType === TokenType.PLAYER ? 'Player' : 'NPC'}
        </span>

        {/* Close */}
        <SlideOverClose title="Close" />
      </div>

      {/* ── Body ── */}
      {/* Sections 24 px apart: the gap before a new group (three-tier rhythm). */}
      <div className="flex-1 overflow-y-auto px-5 pt-4 pb-5 space-y-6 [&>section:first-child>.group-head]:[--sub-above:1rem]">

        {/* ── Token Image Picker ── */}
        {showImagePicker && (
          <section className="glass-panel p-3">
            <div className="group-head-row [--sub-above:1.75rem]">
              <BlockHeader tone="sub">Token image</BlockHeader>
              <div className="flex gap-1">
                <button
                  onClick={() => imageFileRef.current?.click()}
                  disabled={isUploadingImage}
                  className="flex items-center gap-1 text-xs text-brand-ink hover:underline disabled:opacity-40 transition-colors"
                >
                  {isUploadingImage ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Upload className="w-3 h-3" />
                  )}
                  {isUploadingImage ? 'Uploading' : 'Upload'}
                </button>
                <span aria-hidden="true" className="h-4 w-px self-center bg-hairline" />
                {framedAssetId && (<>
                  <button
                    type="button"
                    onClick={() => setFramingOpen(true)}
                    className="touch-hit text-xs text-brand-ink hover:underline rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    Adjust framing
                  </button>
                  <span aria-hidden="true" className="h-4 w-px self-center bg-hairline" />
                </>)}
                <button
                  onClick={() => setShowImagePicker(false)}
                  className="text-xs text-stone-gray hover:text-ink transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>

            <input
              type="search"
              value={pictureSearch}
              onChange={(e) => setPictureSearch(e.target.value)}
              aria-label="Search token pictures"
              placeholder="Search by name or tag"
              className="input-field w-full text-xs mb-2"
            />
            <AssetGrid
              type={AssetType.TOKEN}
              search={pictureSearch}
              prepend={uploadedPictures}
              onLoadError={handlePictureLoadError}
              // imageUrl may hold a bare id or a full /api/assets path.
              selectedId={extractAssetId(current.imageUrl)}
              onSelect={(asset) => (asset ? handleSelectImage(asset.id) : handleClearImage())}
              columns={5}
              gapClass="gap-1.5"
              maxHeightClass="max-h-40"
              leadingItem={
                <button
                  type="button"
                  onClick={handleClearImage}
                  title="Use colored-letter placeholder"
                  className={`relative rounded-ui overflow-hidden border-2 aspect-square transition-all flex items-center justify-center ${
                    !current.imageUrl
                      ? 'border-moss-green ring-1 ring-moss-green/30 bg-ink-muted/25'
                      : 'border-transparent hover:border-moss-green/40 bg-ink-muted/20'
                  }`}
                >
                  <span className="text-sm font-bold text-ink-secondary">?</span>
                  <span className="absolute bottom-0 text-[7px] text-ink-muted">None</span>
                </button>
              }
            />

            {/* Save to creature template option */}
            {current.creatureTemplateId && current.imageUrl && (
              <div className="mt-2 space-y-1.5">
                {showDuplicateNamePrompt ? (
                  <div className="rounded-ui border border-hairline bg-parchment/40 p-2.5 space-y-2">
                    <p className="text-xs text-stone-gray">
                      This is an SRD creature. A custom copy will be created in your campaign library.
                    </p>
                    {duplicateWarning && (
                      <p className="text-xs text-warning-ink bg-warning/10 rounded-sm px-2 py-1">
                        {duplicateWarning}
                      </p>
                    )}
                    <div>
                      <label className="text-xs text-stone-gray block mb-0.5">
                        Name for the custom creature:
                      </label>
                      <input
                        type="text"
                        value={duplicateName}
                        onChange={(e) => setDuplicateName(e.target.value)}
                        placeholder="e.g. Goblin (Forest Variant)"
                        className="input-field w-full text-xs"
                        autoFocus
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={handleConfirmDuplicate}
                        disabled={isSavingToCreature || !duplicateName.trim()}
                        className="flex-1 py-1.5 text-xs rounded-ui bg-moss-green/10 border border-moss-green/30 hover:bg-moss-green/15 text-brand-ink transition-colors font-medium disabled:opacity-40"
                      >
                        {isSavingToCreature ? (
                          <span className="flex items-center justify-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" /> Saving...
                          </span>
                        ) : (
                          'Create & Save Image'
                        )}
                      </button>
                      <button
                        onClick={() => { setShowDuplicateNamePrompt(false); setDuplicateWarning(null); }}
                        className="px-3 py-1.5 text-xs rounded-ui border border-moss-green/20 hover:bg-moss-green/5 text-stone-gray transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={handleSaveImageToCreature}
                    disabled={isSavingToCreature}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 text-xs rounded-ui border border-moss-green/30 hover:bg-moss-green/10 text-brand-ink transition-colors"
                  >
                    {isSavingToCreature ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Save className="w-3 h-3" />
                    )}
                    {isSavingToCreature ? 'Saving' : 'Save image to creature template'}
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {/* A token bound to a sheet keeps no hit points of its own: the sheet's are shown as its bar, which the GM turns on here. */}
        {current.characterId && (
          <section>
            <BlockHeader tone="sub">Hit points</BlockHeader>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-ink-secondary">HP bar for players</span>
              <OnOff label="Show HP bar to players" checked={showHpBar} onChange={() => void toggleShowHpBar()} />
            </div>
          </section>
        )}

        {/* ── HP Section (NPC only, a token's own hit points) ── */}
        {isNpc && !current.characterId && (
          <section>
            <BlockHeader tone="sub">Hit points</BlockHeader>
            {hp && hp.max > 0 ? (
              <>
                <HpBar hp={hp} fill={hpColor} className="mb-2 h-3" />

                {/* −1, the hit points typed over, +1, in one frame; bigger steps are typed */}
                <HpStepper
                  current={hp.current}
                  max={hp.max}
                  temp={hp.temp}
                  label={current.name}
                  onSet={(value) => void setHp(value)}
                  onStep={(delta) => void adjustHp(delta)}
                  className="mb-2"
                />

                {/* Damage with its type and weapon, so the creature's resistances act; Heal and Temp HP by an amount (the token card's block). */}
                <div className="mb-3">
                  <HitPointsControl token={current} mapId={mapId} />
                </div>

                {/* Temp HP and the players' bar: label left, control flush with the stepper's right edge */}
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label htmlFor={`temp-hp-${current.id}`} className="text-sm text-ink-secondary">Temporary HP</label>
                  <input
                    id={`temp-hp-${current.id}`}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={hp.temp}
                    onChange={(e) => setTempHp(parseInt(e.target.value, 10) || 0)}
                    aria-label="Temp HP"
                    className="input-field-number h-9 pointer-coarse:h-11 w-20 rounded-[10px] border border-ink/15 bg-ink/5 text-center text-sm tabular-nums text-ink outline-none focus:border-brand pointer-coarse:text-base"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-ink-secondary">HP bar for players</span>
                  <OnOff label="Show HP bar to players" checked={showHpBar} onChange={() => void toggleShowHpBar()} />
                </div>
              </>
            ) : (
              <div>
                <p className="text-sm text-ink-muted mb-2">No HP tracking</p>
                {enableHpPrompt ? (
                  <div className="flex gap-2 items-center">
                    <input
                      type="number"
                      min={1}
                      value={newHpMax}
                      onChange={(e) => setNewHpMax(e.target.value)}
                      placeholder="Max HP"
                      className="input-field input-field-number text-sm w-24"
                    />
                    <Button
                      onClick={enableHpTracking}
                      className="text-xs py-1 px-3"
                    >
                      Enable
                    </Button>
                    <Button
                      onClick={() => { setEnableHpPrompt(false); setNewHpMax(''); }}
                      variant="secondary" className="text-xs py-1 px-2"
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    onClick={() => setEnableHpPrompt(true)}
                    variant="secondary" className="text-xs"
                  >
                    Enable HP tracking
                  </Button>
                )}
              </div>
            )}
          </section>
        )}

        {/* ── Stat Block (NPC only) ── */}
        {isNpc && (
          <section>
            <div className="group-head-row">
              <BlockHeader tone="sub">Stat block</BlockHeader>
              {statBlock && (
                <div className="flex gap-1">
                  <button
                    onClick={() => {
                      flushStatBlock();
                      setEditingStatBlock(!editingStatBlock);
                    }}
                    className="touch-target inline-flex items-center justify-center text-xs text-brand-ink hover:underline transition-colors"
                  >
                    {editingStatBlock ? 'View' : 'Edit'}
                  </button>
                  <span aria-hidden="true" className="h-4 w-px self-center bg-hairline" />
                  <button
                    onClick={handleRemoveStatBlock}
                    className="touch-target inline-flex items-center justify-center text-xs text-danger-ink hover:text-danger-ink transition-colors"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>

            {statBlock ? (
              editingStatBlock ? (
                <div
                  className="glass-panel p-3 max-h-96 overflow-y-auto"
                  onBlur={(e) => {
                    // Focus moving between the stat block's own fields is still typing.
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) flushStatBlock();
                  }}
                >
                  <StatBlockEditor
                    statBlock={statBlock}
                    onChange={handleStatBlockChange}
                    gameSystem={campaignSystem}
                    inheritedDescription={linked && linked.id === current.creatureTemplateId ? linked.description : undefined}
                  />
                </div>
              ) : (
                <div className="glass-panel p-3 max-h-96 overflow-y-auto">
                  <StatBlockViewer
                    statBlock={statBlock}
                    tokenName={current.name}
                    gameSystem={campaignSystem}
                  />
                </div>
              )
            ) : (
              <div>
                {showCreateStatBlock ? (
                  <div className="flex gap-2 items-center">
                    <Button
                      onClick={handleCreateStatBlock}
                      className="text-xs py-1 px-3"
                    >
                      Create Blank
                    </Button>
                    <Button
                      onClick={() => setShowCreateStatBlock(false)}
                      variant="secondary" className="text-xs py-1 px-2"
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-ink-muted mb-2">No stat block</p>
                    <Button
                      onClick={() => setShowCreateStatBlock(true)}
                      variant="secondary" className="text-xs"
                    >
                      Add Stat Block
                    </Button>
                  </>
                )}
              </div>
            )}
          </section>
        )}

        {/* ── Disposition (NPC only) ── */}
        {isNpc && (
          <Block>
            <FieldLabel as="div">Disposition</FieldLabel>
            <ChoiceSegments
              label="Disposition"
              hideLabel
              value={disposition}
              options={[[TokenDisposition.FRIENDLY, 'Friendly'], [TokenDisposition.NEUTRAL, DISPOSITION_WORDS.neutral], [TokenDisposition.HOSTILE, 'Hostile']]}
              onChange={setTokenDisposition}
              chosenClass={DISPOSITION_PICKED}
            />
          </Block>
        )}

        {/* ── Initiative ── */}
        <Block>
          <FieldLabel htmlFor={`initiative-${current.id}`}>Initiative <span className="font-normal text-ink-muted">(optional)</span></FieldLabel>
          <input
            id={`initiative-${current.id}`}
            type="number"
            value={initiative}
            onChange={(e) => setInitiativeDraft(e.target.value)}
            onBlur={handleInitiativeBlur}
            placeholder="e.g. 14"
            className="input-field input-field-number w-full text-sm"
          />
        </Block>

        {/* ── Sight and senses (objects do not see) ── */}
        {tokenType !== TokenType.OBJECT && (
          <section>
            <BlockStack>
              {/* 16 px to the first field, as under every sub-header; the fields 12 px apart (BlockStack). */}
              <BlockHeader tone="sub" className="[--sub-above:1.5rem] [--sub-has:1.5rem]">Sight and senses</BlockHeader>
              {SENSES.map(({ sense, field }) => (
                <TokenVisionField
                  key={sense}
                  sense={sense}
                  value={current[field] ?? 0}
                  onCommit={(squares) => { void saveUpdate({ [field]: squares }); }}
                  feetPerSquare={viewedMap?.feetPerSquare ?? 5}
                  sheetFeet={linkedSheet === undefined ? undefined : sheetSenseFeet(linkedSheet, sense)}
                />
              ))}
              {/* -mt-1: the first row's 4 px of padding, so the switches start 16 px under the last note, ink to ink. */}
              <div className="-mt-1">
                <SettingsRow label="Vision" hint="Off: its controller sees nothing through it (a familiar, a mount, an unconscious character). The token is still shown." hintId={`${token.id}-vision-help`}>
                  <OnOff label="Vision" checked={current.visionEnabled !== false} onChange={(v) => { if (v !== (current.visionEnabled !== false)) void saveUpdate({ visionEnabled: v }); }} describedBy={`${token.id}-vision-help`} />
                </SettingsRow>
                <SettingsRow label="Sees invisible" hint="Invisible creatures and objects show up." hintId={`${token.id}-invisible-help`}>
                  <OnOff label="Sees invisible" checked={current.seesInvisible === true} onChange={(v) => { if (v !== (current.seesInvisible === true)) void saveUpdate({ seesInvisible: v }); }} describedBy={`${token.id}-invisible-help`} />
                </SettingsRow>
                <SettingsRow label="Ignores magical darkness" hint="Darkvision works in Darkness spells." hintId={`${token.id}-darkness-help`}>
                  <OnOff label="Ignores magical darkness" checked={current.ignoresMagicalDarkness === true} onChange={(v) => { if (v !== (current.ignoresMagicalDarkness === true)) void saveUpdate({ ignoresMagicalDarkness: v }); }} describedBy={`${token.id}-darkness-help`} />
                </SettingsRow>
              </div>
            </BlockStack>
          </section>
        )}

        {/* ── Carried light (a torch or lantern; objects too) ── */}
        <section>
          <BlockHeader tone="sub">Light</BlockHeader>
          <TokenLightField value={current.light} onChange={(light) => { void saveUpdate({ light }); }} />
        </section>

        {/* ── Flying: how high, in feet; shown in the name plate with wings ── */}
        <section>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={`elevation-${current.id}`}>Flying height (ft)</FieldLabel>
            <input
              id={`elevation-${current.id}`}
              key={`elevation-${current.elevation ?? 0}`}
              type="number"
              min={0}
              step={5}
              inputMode="numeric"
              defaultValue={current.elevation ?? 0}
              onBlur={(e) => {
                const feet = Math.max(0, Math.round(Number(e.target.value) || 0));
                if (feet !== (current.elevation ?? 0)) void saveUpdate({ elevation: feet });
              }}
              className="input-field-number h-9 pointer-coarse:h-11 w-20 rounded-[10px] border border-ink/15 bg-ink/5 text-center text-sm tabular-nums text-ink outline-none focus:border-brand pointer-coarse:text-base"
            />
          </div>
        </section>

        {/* ── Facing ── */}
        <Block>
          <FieldLabel as="div">Facing</FieldLabel>
          <TokenRotationField
            value={current.rotation}
            onCommit={(degrees) => { void saveUpdate({ rotation: degrees }); }}
          />
        </Block>

        {/* ── Conditions ── */}
        <section>
          <BlockHeader tone="sub">Conditions</BlockHeader>

          {/* Active conditions */}
          {conditions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {conditions.map((c) => (
                <span key={c} className="inline-flex items-center gap-1">
                  <button
                    onClick={() => toggleCondition(c)}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded-full bg-warning/15 border border-warning/30 text-warning-ink hover:bg-danger/10 hover:border-danger/30 hover:text-danger-ink transition-colors"
                  >
                    {c} <X className="w-3 h-3" />
                  </button>
                  {!current.characterId && (
                    <button
                      type="button"
                      aria-pressed={isDmOnly(c)}
                      aria-label={`DM only: ${c}`}
                      title={isDmOnly(c) ? 'DM only. Show it to the players.' : 'Hide it from the players.'}
                      onClick={() => toggleDmOnly(c)}
                      className={`touch-target inline-flex items-center justify-center rounded-full border px-1.5 py-1 transition-colors ${isDmOnly(c) ? 'border-brand/60 bg-brand/10 text-brand-ink' : 'border-ink-muted/30 text-ink-muted hover:bg-ink/5'}`}
                    >
                      <EyeOff className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}

          {/* Always there, empty until the token is full, so a screen reader
              reads the note out when it appears. */}
          <p id={conditionsFullId} role="status" className={`text-xs text-stone-gray italic ${conditionsFull ? 'mb-2' : ''}`}>
            {conditionsFull ? CONDITIONS_FULL_NOTE : null}
          </p>

          {/* The game system's conditions, then its effects under them */}
          {offeredConditions.length > 0 && (
            <div role="group" aria-label="Conditions" className="flex flex-wrap gap-1 mb-2">
              {offeredConditions.map((c) => (
                <OfferedCondition key={c} name={c} active={carries(c)} onToggle={toggleListed} full={conditionsFull ? conditionsFullId : undefined} />
              ))}
            </div>
          )}
          {offeredEffects.length > 0 && (
            <div role="group" aria-labelledby={effectsHeadingId} className="mb-2">
              <h4 id={effectsHeadingId} className="text-xs font-semibold text-stone-gray mb-1">Effects</h4>
              <div className="flex flex-wrap gap-1">
                {offeredEffects.map((c) => (
                  <OfferedCondition key={c} name={c} active={carries(c)} onToggle={toggleListed} full={conditionsFull ? conditionsFullId : undefined} />
                ))}
              </div>
            </div>
          )}

          {/* A condition of the GM's own, in any game system */}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addCustomCondition();
            }}
          >
            <input
              type="text"
              value={customCondition}
              onChange={(e) => setCustomCondition(e.target.value)}
              maxLength={TOKEN_LIMITS.maxConditionLength}
              placeholder={offeredConditions.length > 0 ? 'Another condition' : 'A condition, such as Frightened 2'}
              aria-label="Add a condition"
              className="input-field flex-1 min-w-0 text-xs"
            />
            <button
              type="submit"
              disabled={!canAddCondition}
              aria-label="Add condition"
              aria-describedby={conditionsFull ? conditionsFullId : undefined}
              className="touch-target px-2 py-1 text-xs rounded-ui border border-moss-green/30 text-brand-ink hover:bg-moss-green/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </form>
        </section>

        {/* ── GM Notes ── */}
        <Block>
          <FieldLabel htmlFor={`dm-notes-${current.id}`}>DM notes <span className="font-normal text-ink-muted">(not shown to players)</span></FieldLabel>
          <textarea
            id={`dm-notes-${current.id}`}
            value={notes}
            onChange={(e) => setNotesDraft(e.target.value)}
            onBlur={handleNotesBlur}
            placeholder="Guard post, special abilities, loot"
            rows={3}
            className="input-field w-full text-sm resize-none"
          />
        </Block>

        {/* ── Symbol and name (Mistwarden, 2026-11-27) ── */}
        <section>
          <BlockHeader tone="sub">Symbol and name</BlockHeader>
          <label htmlFor={`${token.id}-symbol`} className="block text-xs text-stone-gray mb-1">
            Symbol, drawn while the token has no picture
          </label>
          <Select
            id={`${token.id}-symbol`}
            value={isTokenIcon(current.icon) ? current.icon : 'auto'}
            onChange={(e) => { void saveUpdate({ icon: e.target.value === 'auto' ? null : e.target.value as TokenIcon }); }}
            className="w-full text-sm pointer-coarse:h-11"
          >
            <option value="auto">Automatic ({autoIcon ? iconLabel(autoIcon) : 'Letter'})</option>
            {TOKEN_ICONS.map((icon) => <option key={icon} value={icon}>{iconLabel(icon)}</option>)}
          </Select>
          <SettingsRow bare className="mt-3" label="Hide name from players" hint="Players see no name plate and the order calls it an unknown creature." hintId={`${token.id}-name-hidden-help`}>
            <OnOff label="Hide name from players" checked={current.nameHidden ?? false} onChange={(v) => { if (v !== (current.nameHidden ?? false)) void saveUpdate({ nameHidden: v }); }} describedBy={`${token.id}-name-hidden-help`} />
          </SettingsRow>
        </section>

        {/* ── Controlled By ── */}
        <Block>
          <FieldLabel as="div">Controlled by</FieldLabel>
          <Select
            aria-label="Controlled By"
            value={controlledBy ?? 'none'}
            onChange={(e) => handleControllerChange(e.target.value === 'none' ? null : e.target.value)}
            className="w-full text-sm"
          >
            <option value="none">Nobody (DM controls)</option>
            {/* A controller who is no longer a player is shown, so the
                box says who the token names, and cannot be picked again. */}
            {controller.kind === 'not a player' && controlledBy && (
              <option value={controlledBy} disabled>
                {controller.name ?? 'A former member'} (no longer a player)
              </option>
            )}
            {(campaign?.memberships ?? [])
              .filter((m) => m.role === 'PLAYER')
              .map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.user?.displayName ?? m.userId}
                </option>
              ))}
          </Select>
          {controller.kind === 'player' && (
            <p className="text-xs text-stone-gray mt-1">
              This player can move the token on the map.
            </p>
          )}
          {controller.kind === 'not a player' && (
            <p className="text-xs text-warning-ink mt-1">
              {controller.name ?? 'They'} {controller.name ? 'is' : 'are'} no longer a player here, so they cannot move the token. Choose a player, or Nobody.
            </p>
          )}
        </Block>

        {/* ── Quick Actions ── */}
        <section>
          <BlockHeader tone="sub">Quick actions</BlockHeader>

          <div className="flex gap-2">
            <button
              onClick={toggleVisible}
              disabled={savingVisibility}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-xs rounded-ui border transition-all ${
                visible
                  ? 'border-stone-gray/30 hover:border-stone-gray/50 text-stone-gray'
                  : 'border-moss-green/40 bg-moss-green/10 text-brand-ink font-semibold'
              }`}
            >
              {visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {visible ? 'Hide from Players' : 'Show to Players'}
            </button>

            <button
              onClick={toggleObscured}
              disabled={savingVisibility}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-xs rounded-ui border transition-all ${
                obscured
                  ? 'border-moss-green/40 bg-moss-green/10 text-brand-ink font-semibold'
                  : 'border-stone-gray/30 hover:border-stone-gray/50 text-stone-gray'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              {obscured ? 'Reveal Identity' : 'Obscure Identity'}
            </button>

            <button
              onClick={() => setConfirmingRemove(true)}
              disabled={isRemoving}
              className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs rounded-ui border border-danger/30 hover:bg-danger/10 text-danger-ink transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {isRemoving ? 'Removing' : 'Remove'}
            </button>
          </div>

          {/* Shown to some players as it is; everyone else still sees a shape. */}
          {obscured && (
            <div role="group" aria-labelledby={`${token.id}-revealed-label`} className="mt-3">
              <p id={`${token.id}-revealed-label`} className="text-xs text-stone-gray mb-1">
                Show its identity to
              </p>
              <div className="flex flex-wrap gap-2">
                {(campaign?.memberships ?? []).filter((m) => m.role === 'PLAYER').map((m) => (
                  <CheckChip
                    key={m.userId}
                    checked={revealedTo.includes(m.userId)}
                    onChange={(e) => {
                      void saveRevealedTo(e.target.checked ? [...revealedTo, m.userId] : revealedTo.filter((id) => id !== m.userId));
                    }}
                  >
                    {m.user?.displayName ?? m.userId}
                  </CheckChip>
                ))}
              </div>
              <p className="text-xs text-stone-gray mt-1">
                These players see what it is. Everyone else still sees an unknown shape.
              </p>
            </div>
          )}
        </section>

      </div>
    </SlideOver>
    <RemoveTokenDialog
      token={confirmingRemove ? token : null}
      isLoading={isRemoving}
      onConfirm={handleRemove}
      onCancel={() => setConfirmingRemove(false)}
    />
    {framedAssetId && current.imageUrl && (
      <FramingDialog
        open={framingOpen}
        onClose={() => setFramingOpen(false)}
        assetId={framedAssetId}
        src={current.imageUrl}
        name={current.name}
      />
    )}
    </>
  );
}
