// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
// ============================================
// NpcQuickEditor
// The DM's editor for a token on the map, in the table's card at the right (Mistwarden, 2026-12-25; sketch
// nacht/skizzen/tisch-panels/zeigen-npc-2): in the fight, conditions, what players see, the folded rest, notes.
// Its parts are in ./npcEditor; the saves are here.
// ============================================

import { creatureParts } from '@/components/campaign/identityParts';
import { useState, useEffect, useCallback, useRef } from 'react';
import { Zap } from 'lucide-react';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { BlockHeader, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { playedGameSystem } from '@/constants/game-systems';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import api from '@/services/api';
import { useGameStore, useCharacterIcons } from '@/stores/gameStore';
import { TokenType, TokenDisposition } from '@/types';
import type { Token, UpdateTokenRequest, TokenHp, NpcStatBlock } from '@/types';
import { printedStatBlock } from '@/utils/companionPrinted';
import { GROWTH_FIELDS } from '@/utils/growthDrafts';
import { boonsOn, boonWords } from '@/utils/rules/effects/summonBuff';
import Switch from './npcEditor/Switch';
import { conditionKey, conditionsOffered, effectsOffered } from '@/utils/conditions';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { applyHitPointChange } from '@/utils/rules/hitPoints';
import { tokenControllerStanding } from '@/utils/tokenCopy';
import { DISPOSITION_WORDS } from '@/utils/tokenColours';
import { showHpBarByDefault } from '@/utils/tokenFlags';
import { tokenIcon } from './map/tokenSymbols';
import { StatBlockViewer, StatBlockEditor } from './npc-stat-blocks';
import type { StatSection } from './npc-stat-blocks/StatBlockEditor';
import RemoveTokenDialog from './RemoveTokenDialog';
import AttitudeGroup from './npcEditor/AttitudeGroup';
import ConditionsGroup, { applyConditionChoices } from './npcEditor/Conditions';
import EditorHead from './npcEditor/EditorHead';
import EditorShell from './npcEditor/EditorShell';
import HitPointsBlock from './npcEditor/HitPointsBlock';
import LightFold from './npcEditor/LightFold';
import ObjectFold from './npcEditor/ObjectFold';
import PlaceFold from './npcEditor/PlaceFold';
import { isTravelMap } from '@/utils/travelRoute';
import PictureWindow from './npcEditor/PictureWindow';
import PlayersGroup from './npcEditor/PlayersGroup';
import SensesFold from './npcEditor/SensesFold';
import StatBlockRow, { type StatBlockOpen } from './npcEditor/StatBlockRow';
import Tile, { FlyingTile } from './npcEditor/Tile';
import TokenFold from './npcEditor/TokenFold';

/** How long typing in the stat block pauses before it is saved. */
const STAT_BLOCK_SAVE_DELAY_MS = 750;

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

interface NpcQuickEditorProps {
  token: Token;
  campaignId: string;
  mapId: string;
  onClose: () => void;
  onTokenUpdate: (updated: Token) => void;
}

function getEffectiveType(token: Token): TokenType {
  if (token.type) return token.type;
  return token.characterId ? TokenType.PLAYER : TokenType.NPC;
}

/** Whether a stat block has numbers that grow: its owner may then be the character of who controls it (backend services/companions.ts ownerOf). */
const grows = (block: Token['statBlock']): boolean => GROWTH_FIELDS.some(([key]) => block?.growth?.[key] !== undefined);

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

  // The editor is for one token of the map on screen: another map, or the
  // token deleted, closes it. A field still being typed in (left first) and
  // what waits in the stat block are written to the map it was opened on.
  const stored = liveToken !== undefined;
  const wasStored = useRef(stored);
  const elsewhere = viewedMap?.id !== mapId;
  useEffect(() => {
    if (elsewhere || (wasStored.current && !stored)) {
      const field = document.activeElement;
      if (elsewhere && field instanceof HTMLElement && field.closest('[data-token-editor]')) field.blur();
      onClose();
    }
    wasStored.current ||= stored;
  }, [elsewhere, stored, onClose]);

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
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const notes = notesDraft ?? (current.notes ?? '');

  // A campaign of a system the app no longer supports is played as one with none.
  const campaignSystem = playedGameSystem(campaign?.gameSystem);
  const offeredConditions = conditionsOffered(campaignSystem);
  const offeredEffects = effectsOffered(campaignSystem);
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
  // The stat block as typed, while it is the GM's (see the stat block saves
  // below); otherwise the table's.
  const [statBlockDraft, setStatBlockDraft] = useState<{ value: NpcStatBlock | null } | null>(null);
  const statBlock = statBlockDraft ? statBlockDraft.value : ((current.statBlock as NpcStatBlock | null | undefined) ?? null);
  const [statOpen, setStatOpen] = useState<StatBlockOpen>(null);
  const statSection = useState<StatSection>('stats');
  const editingStatBlock = statOpen === 'edit';
  // The library creature the token was placed from: its name stands in the stat block's row, and a token placed before
  // the library had a description shows its description, until it has its own.
  const [linked, setLinked] = useState<{ id: string; name?: string; description?: string } | null>(null);
  const linkedId = statBlock ? current.creatureTemplateId : null;
  useEffect(() => {
    if (!linkedId) return;
    let stale = false;
    api.getCreature(campaignId, linkedId).then(
      (creature) => { if (!stale) setLinked({ id: linkedId, name: creature.name, description: creature.statBlock?.description }); },
      // A creature that cannot be read leaves the name and the field empty; the library keeps its text.
      () => {},
    );
    return () => { stale = true; };
  }, [campaignId, linkedId]);
  const creature = linked && linked.id === current.creatureTemplateId ? linked : null;
  // The token's picture window.
  const [showImagePicker, setShowImagePicker] = useState(false);

  const tokenType = getEffectiveType(current);
  const isNpc = tokenType === TokenType.NPC;
  const isObject = tokenType === TokenType.OBJECT;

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

  const enableHpTracking = useCallback(async (max: number) => {
    const newHp: TokenHp = { current: max, max, temp: 0 };
    const shownHp = showOwnHp(newHp);
    const bar = showHpBarByDefault(disposition);
    const shownBar = showOwnHpBar(bar);
    await saveUpdate({ hp: newHp, showHpBar: bar });
    dropOwnHp(shownHp);
    dropOwnHpBar(shownBar);
  }, [disposition, saveUpdate, showOwnHp, dropOwnHp, showOwnHpBar, dropOwnHpBar]);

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

  // A spell's form begun or ended while an edit waited: the edit was of the other creature, and its save would write that one over this.
  const form = current.turned ? current.creatureTemplateId ?? 'form' : null;
  const editedForm = useRef({ token: token.id, form });
  useEffect(() => {
    const before = editedForm.current;
    editedForm.current = { token: token.id, form };
    if (before.token !== token.id || before.form === form) return;
    if (pendingStatBlock.current) showToast('The creature changed its form, so the last edit was not saved.', 'warning');
    dropPendingStatBlock();
    statBlockEdits.current += 1;
    setStatBlockDraft(null);
  }, [token.id, form, dropPendingStatBlock, showToast]);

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
    setStatOpen('edit');
    const created = await saveUpdate({ statBlock: newBlock });
    // Typing into the new block while it was being created is a later edit,
    // which stays the GM's until its own save.
    if (statBlockEdits.current !== edit) return;
    if (!created) setStatOpen(null);
    setStatBlockDraft(null);
  }, [saveUpdate]);

  const handleRemoveStatBlock = useCallback(async () => {
    dropPendingStatBlock();
    statBlockEdits.current += 1;
    setStatBlockDraft({ value: null });
    setStatOpen(null);
    // After any stat block save still under way, so that one cannot land last.
    statBlockSaves.current = statBlockSaves.current.then(async () => { await saveUpdate({ statBlock: null }); });
    await statBlockSaves.current;
    setStatBlockDraft(null);
  }, [saveUpdate, dropPendingStatBlock]);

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

  const closeImagePicker = useCallback(() => setShowImagePicker(false), []);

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
    setStatOpen(null);
    setShowImagePicker(false);
  }, [token.id, dropOwnHp, dropOwnHpBar, dropOwnDisposition, dropOwnConditions, dropOwnController, dropOwnRevealedTo]);

  // Done in the condition window: only what was added or taken off there, on the list as it is now.
  const applyConditions = (added: string[], removed: string[]) => {
    const next = applyConditionChoices(conditions, added, removed);
    if (next.length !== conditions.length || next.some((c, i) => c !== conditions[i])) void saveConditions(next);
  };
  const players = (campaign?.memberships ?? []).filter((m) => m.role === 'PLAYER').map((m) => ({ id: m.userId, name: m.user?.displayName ?? m.userId }));
  // A token bound to a sheet shows the sheet's hit points as its bar; an NPC without one, its own.
  const hasBar = Boolean(current.characterId) || (isNpc && (hp?.max ?? 0) > 0);
  const icon = tokenIcon(current, classIcons);
  const type = tokenType;

  return (
    <>
      <EditorShell
        name={current.name}
        onClose={onClose}
        head={
          <EditorHead
            token={current}
            type={type}
            icon={icon}
            disposition={disposition}
            name={name}
            onName={setNameDraft}
            onNameDone={() => void handleNameBlur()}
            onPicture={() => setShowImagePicker(true)}
            onClose={onClose}
          />
        }
      >
        <BlockHeader tone="sub">In the fight</BlockHeader>
        <div>
          {isNpc && !current.characterId && (
            <HitPointsBlock
              key={token.id}
              token={current}
              mapId={mapId}
              hp={hp}
              onHeal={(amount) => void adjustHp(amount)}
              onTemp={(amount) => void setTempHp(amount)}
              onSet={(value) => void setHp(value)}
              onTrack={(max) => void enableHpTracking(max)}
            />
          )}
          <div className="mt-2 grid grid-cols-2 gap-2 first:mt-0">
            <Tile
              key={`initiative-${token.id}`}
              label="Initiative"
              icon={Zap}
              value={liveInitiative}
              draft={initiativeDraft}
              signed
              title="Press to type the rolled initiative."
              onType={setInitiativeDraft}
              onDone={() => void handleInitiativeBlur()}
            />
            <FlyingTile key={`flying-${token.id}`} elevation={current.elevation ?? 0} onSave={(elevation) => void saveUpdate({ elevation })} />
          </div>
          {isNpc && (
            <div className="mt-6 flex flex-col gap-3">
              <FieldLabel as="div">Disposition</FieldLabel>
              <ChoiceSegments
                label="Disposition"
                hideLabel
                value={disposition}
                options={[[TokenDisposition.FRIENDLY, 'Friendly'], [TokenDisposition.NEUTRAL, DISPOSITION_WORDS.neutral], [TokenDisposition.HOSTILE, 'Hostile']]}
                onChange={setTokenDisposition}
                // The sketch's one lilac for the chosen disposition, 40 px segments with a mouse.
                chosenClass={Object.fromEntries(Object.values(TokenDisposition).map((d) => [d, 'bg-brand/22 font-semibold text-ink']))}
                className="[&_[role=radio]]:font-semibold pointer-fine:[&_[role=radio]]:h-10!"
              />
            </div>
          )}
          {isNpc && (
            <div className="mt-3">
              <StatBlockRow
                key={token.id}
                has={Boolean(statBlock)}
                parts={creatureParts([creature?.name, statBlock?.challengeRating && `CR ${statBlock.challengeRating}`].filter((p): p is string => Boolean(p)))}
                open={statOpen}
                onOpen={(next) => { flushStatBlock(); setStatOpen(next); }}
                onAdd={() => void handleCreateStatBlock()}
                onRemove={() => void handleRemoveStatBlock()}
                // Focus moving between the stat block's own fields is still typing.
                onLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) flushStatBlock(); }}
              >
                {/* A companion is edited as printed; the server grows it again (utils/companionPrinted.ts). */}
                {statBlock && (editingStatBlock ? (
                  <>
                    {printedStatBlock(current.statBlock) !== current.statBlock && <Hint className="my-3 text-center">These are the printed numbers. The table shows them grown with the owner.</Hint>}
                    <StatBlockEditor statBlock={printedStatBlock(statBlock)} onChange={handleStatBlockChange} gameSystem={campaignSystem} inheritedDescription={creature?.description} sectionState={statSection} />
                  </>
                ) : (
                  <StatBlockViewer statBlock={statBlock} tokenName={current.name} gameSystem={campaignSystem} />
                ))}
              </StatBlockRow>
              {statBlock && !current.characterId && (current.summon || current.statBlock?.growth?.owner || (current.controlledBy && grows(current.statBlock))) && (
                <Switch title="Features of its summoner" checked={current.boons === 'on'} onChange={(on) => void saveUpdate({ boons: on ? 'on' : 'off' })}
                  hint={boonsOn(current.statBlock).map((b) => `${b.name}: ${boonWords(b)}.`).join(' ') || 'What a feature or an item of its summoner or owner gives it, such as more hit points.'} />
              )}
            </div>
          )}
        </div>

        <ConditionsGroup
          key={`conditions-${token.id}`}
          conditions={conditions}
          offeredConditions={offeredConditions}
          offeredEffects={offeredEffects}
          isDmOnly={current.characterId ? null : isDmOnly}
          onDmOnly={toggleDmOnly}
          onRemove={(condition) => void saveConditions(conditions.filter((c) => c !== condition))}
          onApply={applyConditions}
        />

        <PlayersGroup
          token={current}
          saving={savingVisibility}
          onVisible={() => void toggleVisible()}
          onNameHidden={(nameHidden) => void saveUpdate({ nameHidden })}
          onObscured={() => void toggleObscured()}
          hpBar={hasBar ? { on: showHpBar, onToggle: () => void toggleShowHpBar() } : null}
          players={players}
          revealedTo={revealedTo}
          onReveal={(ids) => void saveRevealedTo(ids)}
        />

        {!isObject && <SensesFold key={`senses-${token.id}`} token={current} feetPerSquare={viewedMap?.feetPerSquare ?? 5} save={(changes) => void saveUpdate(changes)} />}
        {isObject && !token.party && isTravelMap(viewedMap) && <PlaceFold key={`place-${token.id}`} token={current} hex={viewedMap?.gridType !== 'square'} save={(changes) => void saveUpdate(changes)} />}
        {isObject && !token.characterId && !isTravelMap(viewedMap) && <ObjectFold key={`object-${token.id}`} token={current} feetPerSquare={viewedMap?.feetPerSquare ?? 5} save={(changes) => void saveUpdate(changes)} />}
        <LightFold key={`light-${token.id}`} token={current} feetPerSquare={viewedMap?.feetPerSquare ?? 5} save={(changes) => void saveUpdate(changes)} />
        <TokenFold
          key={`token-${token.id}`}
          icon={current.icon}
          autoIcon={autoIcon}
          onIcon={(next) => void saveUpdate({ icon: next })}
          controlledBy={controlledBy}
          controller={controller}
          players={players}
          onController={(userId) => void handleControllerChange(userId)}
        />

        <BlockHeader tone="sub">DM notes</BlockHeader>
        <div>
          <Hint className="-mt-1 text-center">Not shown to players.</Hint>
          {isNpc && (
            <div className="mt-4">
              <AttitudeGroup value={current.attitude ?? null} disposition={disposition} onChange={(attitude) => void saveUpdate({ attitude })} />
            </div>
          )}
          <textarea
            value={notes}
            onChange={(e) => setNotesDraft(e.target.value)}
            onBlur={() => void handleNotesBlur()}
            aria-label="DM notes (not shown to players)"
            placeholder="Guard post, special abilities, loot"
            rows={3}
            className="mt-6 block h-20 w-full resize-none rounded-[10px] border border-ink/20 bg-surface-dark px-3 py-[11px] text-sm leading-5 text-ink outline-none placeholder:text-ink-muted focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-brand pointer-coarse:text-base"
          />
        </div>

        <div className="mt-4 grid">
          <Button variant="soft" className="text-danger-ink!" disabled={isRemoving} onClick={() => setConfirmingRemove(true)}>{isRemoving ? 'Removing' : 'Remove from map'}</Button>
        </div>
      </EditorShell>
      {showImagePicker && (
        <PictureWindow
          key={token.id}
          token={current}
          campaign={campaign}
          type={type}
          icon={icon}
          disposition={disposition}
          save={saveUpdate}
          onClose={closeImagePicker}
        />
      )}
      <RemoveTokenDialog
        token={confirmingRemove ? token : null}
        isLoading={isRemoving}
        onConfirm={handleRemove}
        onCancel={() => setConfirmingRemove(false)}
      />
    </>
  );
}
