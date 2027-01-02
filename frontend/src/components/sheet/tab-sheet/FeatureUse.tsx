// Added for Mistwarden on 2026-12-25.
/**
 * "Use" on a feature the server works out at the table: healing (Lay on Hands, Second Wind, Stillness of Mind, Cleansing Touch), an effect it gives, Turn Undead
 * and Turn the Unholy, Action Surge, Divine Intervention's roll, a state of a feature (Rage, Holy Nimbus), which its button also ends or takes back. Without the table's socket, or a token or a fight where it needs one, no row gets it and
 * the plain use stays, which spends by hand.
 *
 * Who takes the use from the sheet: the server for healing, Turn the Unholy, a percentile roll and a state, this sheet for Turn Undead and Action Surge,
 * once and only on an answer that says it was used.
 */

import { useTableChrome } from '@/stores/tableChromeStore';
import { useSheetView } from '../useSheetView';
import { useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import CombatantPicture, { tokenPictureEntry, type CombatantPictureEntry } from '@/components/campaign/CombatantPicture';
import { EditorField, EditorSwitch } from '@/components/campaign/EditorWindow';
import { NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { BlockStack, Hint } from '@/components/ui/Block';
import { Input } from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import RuleText from '@/components/ui/RuleText';
import { Select } from '@/components/ui/Select';
import { modifierTitle } from '@/utils/itemEffects';
import { Row, RowGroup } from '@/components/ui/Row';
import { useAttackTarget } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import api from '@/services/api';
import type { socketClient } from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import { TokenType, type Token } from '@/types';
import type { FeatureHealTarget } from '@/types/featureHeal';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { collectSheetFeatures, type FeatureEntry } from '@/utils/featureEntries';
import { baseFeatureName } from '@/utils/rules/effects';
import { dieChoices, namedCostAfter, namedLeft, type DieChoice } from '@/utils/rules/effects/dice';
import { collectModifiers, replacedFeatures, sheetStates, switchableStates } from '@/utils/rules/effects/evaluate';
import { effectLeft } from '@/utils/effectView';
import { stateCost } from '@/utils/featureUseBlocks';
import { cn } from '@/utils/cn';
import type { CreatureRef, EffectView } from '@/types/effects';
import { featureChanceOf } from '@/utils/rules/effects/chance';
import { costsNothing, featureHealOf, healAtMost, healPointsLeft, healsNothing } from '@/utils/rules/effects/heal';
import type { FeatureHeal, FeatureTeleport, FeatureTurning } from '@/utils/rules/effects/model';
import { featureTeleportsOf } from '@/utils/rules/effects/teleport';
import { featureTurningOf } from '@/utils/rules/effects/turning';
import { requestTeleport } from '@/utils/spells';
import { gearLeft, usedGearOf } from '@/utils/rules/itemUse';
import { costAmount, costPayerNames, sheetClassLevel } from '@/utils/rules/fifthEdition';
import { chooseTargets } from '@/stores/targetStore';
import { SheetRowButton } from '../SheetRow';
import { EARLIER_COUNTED, sending } from '../target/keptIds';
import type { FeaturePlace } from '../target/useFeatureAim';
import { useOwnToken } from './ownToken';

type Turning = 'Turn Undead' | 'Turn the Unholy';
type TableUse = { kind: 'heal'; heal: FeatureHeal; /** What the same row also turns, with a button of its own. */ turning?: FeatureTurning } | { kind: 'turn'; name: string; turning?: FeatureTurning } | { kind: 'surge' } | { kind: 'chance' } | { kind: 'state'; states: StateOffer[] } | { kind: 'teleport'; teleports: FeatureTeleport[] } | { kind: 'help'; choice: DieChoice };
type StateOffer = ReturnType<typeof switchableStates>[number];

const CHANNEL = 'Channel Divinity';
const TURNINGS: readonly Turning[] = ['Turn Undead', 'Turn the Unholy'];
/** "Channel Divinity: Turn Undead" is Turn Undead. */
const bare = (name: string) => baseFeatureName(name).replace(/^channel divinity:\s*/, '');

/** What the server does with a use of this feature; undefined for one it knows nothing of. */
function tableUseOf(sheet: FifthEditionCharacterData, feature: FeatureEntry, index: number): TableUse | undefined {
  const heal = featureHealOf(sheet, feature);
  if (heal) return { kind: 'heal', heal, turning: featureTurningOf(sheet, feature) };
  if (featureChanceOf(sheet, feature)) return { kind: 'chance' };
  const teleports = featureTeleportsOf(sheet, feature);
  if (teleports.length > 0) return { kind: 'teleport', teleports };
  const name = TURNINGS.find((t) => t.toLowerCase() === bare(feature.name));
  if (name) return { kind: 'turn', name };
  const turning = featureTurningOf(sheet, feature);
  if (turning) return { kind: 'turn', name: feature.name, turning };
  if (bare(feature.name) === 'action surge') return { kind: 'surge' };
  const states = switchableStates(sheet).filter((s) => !s.notBegun && baseFeatureName(s.name) === bare(feature.name));
  if (states.length > 0) return { kind: 'state', states };
  // Added to another creature's roll, or its disadvantage taken off it. A die taken off one is rolled by hand, as before.
  const rolls = feature.die && feature.die.do !== 'reduce' ? feature.die.on : [];
  const choice = dieChoices(sheet, rolls.includes('attack') ? 'attack' : rolls[0], 'other').find((c) => c.index === index);
  return choice && { kind: 'help', choice };
}

/** The turnings a character's classes give it (backend services/turnUndead.ts TURNINGS) that no row of its own stands for: they go with Channel Divinity's. */
function unlistedTurnings(sheet: FifthEditionCharacterData): Turning[] {
  const listed = new Set(collectSheetFeatures(sheet).map((f) => bare(f.name)));
  const replaced = replacedFeatures(sheet);
  const oath = (sheet.classes ?? []).some((c) => /^paladin$/i.test(c.name?.trim() ?? '') && c.subclass?.trim().toLowerCase() === 'oath of devotion');
  const has: Record<Turning, boolean> = {
    'Turn Undead': sheetClassLevel(sheet, 'cleric') >= 2 && !replaced.has('cleric:channel divinity') && !replaced.has('cleric:turn undead'),
    'Turn the Unholy': oath && sheetClassLevel(sheet, 'paladin') >= 3 && !replaced.has('paladin:channel divinity'),
  };
  return TURNINGS.filter((t) => has[t] && !listed.has(t.toLowerCase()));
}

export interface FeatureTable {
  realDice?: boolean;
  characterId: string;
  campaignId: string;
  socket: typeof socketClient;
  isGm: boolean;
  own: { tokenId: string; mapId: string } | null;
  /** The fight it is in counts actions. */
  counts: boolean;
  /** The campaign keeps effects by hand: no use starts a state. */
  effectsByHand: boolean;
}

/** What the features' "Use" needs of the table; null where the sheet is not at one, or its viewer may not use them. */
export function useFeatureTable(characterId: string, campaignId: string | null, may: boolean): FeatureTable | null {
  const socket = useOptionalWebSocket()?.socket;
  const campaign = useOptionalCampaign();
  const own = useOwnToken(characterId);
  const previewing = useTableChrome((s) => s.playerPreview);
  const { realDice } = useSheetView(characterId);
  const fighting = useGameStore((s) => s.combat.active && s.combat.combatants.some((c) => c.characterId === characterId));
  if (!socket || !campaignId || !may) return null;
  return { characterId, campaignId, socket, realDice: !!realDice, isGm: campaign?.userRole === 'GM' && !previewing, own, counts: fighting && campaign?.campaign?.automation?.standardActions !== 'manual', effectsByHand: campaign?.campaign?.automation?.effects === 'manual' };
}

interface UseProps {
  table: FeatureTable;
  sheet: FifthEditionCharacterData;
  index: number;
  feature: FeatureEntry;
  icon: ReactElement;
  /** The table's effects on the character, as this viewer is sent them. */
  views: readonly EffectView[];
  onSetUses: (index: number, name: string, used: number) => void;
  /** Where the sheet stands at the table (target/useWeaponAim.ts); one creature to heal, or one a state names, is chosen on the map there. */
  place?: FeaturePlace | null;
}

/** A healing's button, or an effect's the feature gives; undefined where it is done by hand. */
function healUse(props: UseProps, heal: FeatureHeal): { node: ReactElement; part?: string } | undefined {
  const { table, sheet, feature } = props;
  if (heal.gives && table.effectsByHand) return undefined;
  const spent = !!feature.uses && feature.uses.used >= feature.uses.max;
  // The server rolls a heal's dice and takes no typed ones: with real dice the hit points and the use are tapped by hand.
  if (heal.dice && table.realDice) return undefined;
  const left = heal.cost ? namedLeft(collectSheetFeatures(sheet), costPayerNames(heal.cost), sheet) : heal.points === 'pool' ? healPointsLeft(heal, feature, sheet) : undefined;
  const off = left === 0 || (left === undefined && !costsNothing(heal) && spent);
  const noKit = !!heal.kit && !(sheet.inventory ?? []).some((row) => usedGearOf(row) === 'healersKit' && gearLeft(row) > 0);
  return { node: <HealUse {...props} heal={heal} off={off || noKit} />, part: noKit ? 'No healer\'s kit' : off && heal.cost ? 'No uses left' : heal.points === 'pool' && !feature.pool ? 'No points on the sheet' : undefined };
}

/** The row's control and, with it, a line on why it is off; undefined where the server has no part in this feature here. `forms`: more states than stand beside a name, for the opened row; without a `node` all of them are there. `says`: what the control does, for a row with other buttons too. */
export function featureUse(props: UseProps): { node?: ReactElement; part?: string | string[]; forms?: ReactElement; says?: string[] } | undefined {
  const { table, sheet, feature } = props;
  const use = tableUseOf(sheet, feature, props.index);
  if (!use || ((use.kind === 'turn' || use.kind === 'teleport') && !table.own) || (use.kind === 'surge' && !table.counts) || (use.kind === 'state' && table.effectsByHand)) return undefined;
  const spent = !!feature.uses && feature.uses.used >= feature.uses.max;
  if (use.kind === 'heal') {
    const { heal } = use;
    if (use.turning && table.own) {
      const { turning } = use;
      const other = healUse(props, heal);
      return { node: <><TurnUse {...props} name={feature.name} turning={turning} short word={other && 'Turn'} />{other?.node}</>, part: other?.part };
    }
    return healUse(props, heal);
  }
  if (use.kind === 'help') {
    // The server rolls the die and takes no typed one.
    return use.choice.sides !== undefined && table.realDice ? undefined : { node: <HelpUse {...props} choice={use.choice} /> };
  }
  if (use.kind === 'chance') return { node: <ChanceUse {...props} off={spent} /> };
  if (use.kind === 'teleport') {
    return { node: <>{use.teleports.map((teleport, i) => <TeleportUse key={i} {...props} teleport={teleport} several={use.teleports.length > 1} spent={spent} />)}</> };
  }
  if (use.kind === 'state') {
    // One that goes with another state is offered only while that one is on.
    const now = sheetStates(sheet, props.views.filter((v) => !v.pending && !v.effect.off).map((v) => v.effect));
    const states = use.states.filter((state) => !state.with || now.has(state.with));
    if (states.length === 0) return undefined;
    const on = states.filter((state) => stateNow(props, state));
    const short = states.some((state) => tooLittle(sheet, state));
    // One that is on is the one to end; Awe and Fear are never both. Another of its group may be taken in its place, for no use.
    const changes = on.length > 0 ? states.filter((state) => state.change && !on.includes(state) && on.some((o) => o.group === state.group)) : [];
    const shown = on.length > 0 ? [...on, ...changes] : states;
    const offer = (state: StateOffer, inside?: boolean) => <StateUse key={state.key} {...props} state={state} choice={states.length > 1 && !on.includes(state)} spent={spent && !changes.includes(state)} free={changes.includes(state)} inside={inside} />;
    const many = shown.length > 2;
    const offered = on.length > 0 ? changes : states;
    // What each takes and gives, on a line of its own.
    const says = (state: StateOffer) => `${[stateCost(sheet, feature, state, changes.includes(state)), doesText(sheet, state)].filter(Boolean).join(', ')}.`;
    return {
      node: !many ? <>{shown.map((state) => offer(state))}</> : on.length > 0 ? <>{on.map((state) => offer(state))}</> : undefined,
      forms: many ? (
        <RowGroup as="div" headAs="h4" title={on.length > 0 ? 'Change to' : 'Choose one'}>
          <div data-box="" className={cn('grid gap-2', offered.length > 4 ? 'grid-cols-[repeat(auto-fit,minmax(6rem,1fr))]' : 'auto-cols-fr grid-flow-col')}>{offered.map((state) => offer(state, true))}</div>
          <div className="mt-3 flex flex-col gap-4">{offered.map((state) => <Hint key={state.key}><span className="text-ink">{choiceOf(state) ?? state.name}</span>: <RuleText text={says(state)} /></Hint>)}</div>
        </RowGroup>
      ) : undefined,
      says: on.length > 0 || many ? undefined
        : states.map((state) => `${states.length === 1 ? 'Use' : choiceOf(state) ?? state.name}: ${says(state)}`),
      part: on.length > 0 ? onText(props, on[0], states.length > 1) : short ? 'Too few points left' : undefined,
    };
  }
  if (use.kind === 'surge') return { node: <SurgeUse {...props} off={spent} /> };
  return { node: <TurnUse {...props} name={use.name} turning={use.turning} short /> };
}

/** The row its holder is in the state by: 'hand' where the sheet's own active effects keep it, null while it is off. */
function stateNow({ sheet, views }: Pick<UseProps, 'sheet' | 'views'>, { key }: StateOffer): EffectView | 'hand' | null {
  const inForce = views.filter((v) => !v.pending && !v.effect.off);
  if (!sheetStates(sheet, inForce.map((v) => v.effect)).has(key)) return null;
  return inForce.find((v) => v.effect.inState?.key === key) ?? 'hand';
}
const onText = (props: Pick<UseProps, 'sheet' | 'views'>, state: StateOffer, several: boolean): string[] => {
  const now = stateNow(props, state);
  // Of several forms the one that is on is named: "Cup" beside "87 rounds left".
  const left = now && now !== 'hand' ? effectLeft(now) : '';
  return [(several && choiceOf(state)) || 'On', left].filter(Boolean);
};
/** Whether the feature that pays for it has too little left. Not counted on the sheet is not none left: the server answers then. */
const tooLittle = (sheet: FifthEditionCharacterData, { cost }: StateOffer): boolean =>
  !!cost && (namedLeft(collectSheetFeatures(sheet), costPayerNames(cost), sheet) ?? Infinity) < costAmount(cost, sheet);

/** What this feature's row pays for and no row of its own stands for: Turn Undead and Sacred Weapon in Channel Divinity's opened row, Empty Body in Ki's. */
export function paidUses(props: UseProps): ReactElement[] {
  const { table, sheet, index } = props;
  const features = collectSheetFeatures(sheet);
  const pays = ({ cost }: StateOffer) => !!cost && features.findIndex((f) => costPayerNames(cost).some((name) => baseFeatureName(name) === baseFeatureName(f.name))) === index;
  const states = table.effectsByHand ? [] : switchableStates(sheet).filter((s) => pays(s) && !features.some((f) => bare(f.name) === baseFeatureName(s.name)));
  return [...turnings(props), ...states.map((state) => <StateUse key={state.key} {...props} state={state} spent={false} inside />)];
}

function turnings(props: Omit<UseProps, 'icon'>): ReactElement[] {
  const { table, sheet, index } = props;
  // A sheet that counts it twice has them once, on the one that pays.
  if (!table.own || collectSheetFeatures(sheet).findIndex((f) => baseFeatureName(f.name) === CHANNEL.toLowerCase()) !== index) return [];
  return unlistedTurnings(sheet).map((name) => <TurnUse key={name} {...props} name={name} />);
}

/** One press at a time, and what the server says of it. */
export function useAsked() {
  const { showToast } = useToast();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const once = async (job: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    await job().finally(() => { running.current = false; setBusy(false); });
  };
  return { busy, once, refused: (text: string) => showToast(text, 'error'), told: (text: string) => showToast(sentence(text), 'info') };
}
export const sentence = (text: string) => `${text.replace(/\.$/, '')}.`;

function TurnUse({ table, sheet, feature, name, turning, icon, place, onSetUses, short, word = 'Use' }: Omit<UseProps, 'icon' | 'index'> & {
  name: string; /** A turning the feature's own mapping says (rules/effects/turning.ts). */ turning?: FeatureTurning; icon?: ReactElement; short?: boolean; /** Beside another button of the row. */ word?: string;
}) {
  const { busy, once, refused, told } = useAsked();
  const features = collectSheetFeatures(sheet);
  const selected = useAttackTarget(table.characterId);
  const left = turning ? namedLeft(features, costPayerNames(turning.cost), sheet)
    : namedLeft(features, [CHANNEL], sheet) ?? (feature.uses ? feature.uses.max - feature.uses.used : undefined);
  /** The server takes every other turning's use; Turn Undead's is this sheet's to spend. */
  const spend = () => {
    const after = namedCostAfter(features, [CHANNEL], 1, sheet);
    const payers = 'problem' in after ? [] : after.features;
    const at = payers.findIndex((f, i) => f !== features[i]);
    if (at >= 0 && payers[at].uses) onSetUses(at, payers[at].name, payers[at].uses.used);
    else if (at < 0 && !features.some((f) => baseFeatureName(f.name) === CHANNEL.toLowerCase())) {
      // Counted on the row itself ("Channel Divinity: Turn Undead").
      const own = features.findIndex((f) => bare(f.name) === name.toLowerCase());
      const uses = features[own]?.uses;
      if (uses && uses.used < uses.max) onSetUses(own, features[own].name, uses.used + 1);
    }
  };
  const send = async (target?: string) => {
    const answer = await table.socket.turnUndead({ ...table.own!, ...(name !== 'Turn Undead' && { feature: name }), ...(target && { target }) });
    if (answer.ok && !answer.repeated) {
      if (name === 'Turn Undead') spend();
      told(answer.warning ?? `${name} was used`);
    }
    return answer;
  };
  const press = () => once(async () => {
    if (turning?.one && place) {
      return chooseTargets({
        ...place.ctx, source: { key: `turn:${name}`, name, symbol: icon, sheet: table.characterId }, need: { kind: 'one' }, self: false, side: 'foe', reachFt: { near: 30 }, without: null,
        send: async ([tokenId]) => {
          const answer = await send(tokenId);
          return answer.ok ? { ok: true, eventIds: [] } : { ok: false, error: sentence(answer.error) };
        },
      });
    }
    if (turning?.one && !selected?.tokenId) return refused('Select the creature on the map first.');
    const answer = await send(turning?.one ? selected!.tokenId : undefined);
    if (!answer.ok) refused(answer.error);
  });
  // The DM may turn without a use left, as the server lets them.
  const off = busy || (left === 0 && !table.isGm);
  return short ? <SheetRowButton disabled={off} aria-label={`${word} ${name}`} onClick={() => void press()}>{word}</SheetRowButton>
    : <Button type="button" variant="soft" disabled={off} onClick={() => void press()}>{name}</Button>;
}

function SurgeUse({ table, index, feature, onSetUses, off }: UseProps & { off: boolean }) {
  const { busy, once, refused, told } = useAsked();
  const press = () => once(async () => {
    const answer = await table.socket.takeStandardAction({ tokenId: table.own!.tokenId, action: 'actionSurge' });
    if (!answer.ok) return refused(answer.error);
    // Where nothing was freed the use stays, and the warning says why.
    if (answer.spent && feature.uses) onSetUses(index, feature.name, feature.uses.used + 1);
    if (answer.warning) told(answer.warning);
  });
  return <SheetRowButton disabled={off || busy} aria-label={`Use ${feature.name}`} onClick={() => void press()}>Use</SheetRowButton>;
}

/**
 * A feature's teleport (rules/effects/teleport.ts): the press opens the map's Teleport card for the own token, and the server takes
 * the use and the action when the destination is confirmed there (services/featureTeleport.ts).
 */
function TeleportUse({ table, sheet, index, feature, teleport, several, spent }: UseProps & { teleport: FeatureTeleport; /** One of several: the word says which. */ several: boolean; spent: boolean }) {
  const word = several ? { swap: 'Swap', other: 'Move' }[teleport.who!] ?? 'Use' : 'Use';
  const left = teleport.cost ? namedLeft(collectSheetFeatures(sheet), costPayerNames(teleport.cost), sheet) : undefined;
  const off = left === 0 || (!teleport.cost && spent);
  const press = () => requestTeleport({ tokenId: table.own!.tokenId, name: feature.name, index, teleport });
  return <SheetRowButton disabled={off} aria-label={`${word} ${feature.name}`} onClick={press}>{word}</SheetRowButton>;
}

/**
 * A feature's state at the table (rules/effects/states.ts): "Use" starts it, and the server takes the use, the points and the action
 * (services/featureStates.ts). One that names a creature (`foeWithin`) has it chosen first: on the map, or by hand the target selected there. While it is on the same button takes it back, or ends it once its clock has run.
 */
function StateUse({ table, sheet, views, icon, place, state, choice, spent, free, inside }: UseProps & {
  state: StateOffer; /** It takes the place of another of its group, which took the use already. */ free?: boolean; /** One of several of its feature, named by its choice ("Awe"). */ choice?: boolean; spent: boolean; /** In an opened row, under its own name. */ inside?: boolean;
}) {
  const { busy, once, refused, told } = useAsked();
  const now = stateNow({ sheet, views }, state);
  const view = now === 'hand' ? null : now;
  const selected = useAttackTarget(table.characterId);
  const apply = async (markTarget?: CreatureRef) => {
    const answer = await table.socket.emitEffectApply({
      targets: [{ characterId: table.characterId }], effect: state.effect, sourceCharacterId: table.characterId, dice: table.realDice ? 'hand' : 'screen', ...(markTarget && { markTarget }),
    });
    if (answer.ok && answer.warning) told(answer.warning);
    return answer;
  };
  const start = async () => {
    if (state.foeWithin && place) {
      return chooseTargets({
        ...place.ctx, source: { key: `state:${state.key}`, name: state.name, symbol: icon, sheet: table.characterId }, need: { kind: 'one' }, self: false, side: 'foe', reachFt: { near: state.foeWithin }, without: null,
        send: async ([tokenId]) => {
          const answer = await apply({ tokenId });
          return answer.ok ? { ok: true, eventIds: [] } : { ok: false, error: sentence(answer.error) };
        },
      });
    }
    const foe = state.foeWithin ? selected : undefined;
    if (state.foeWithin && !foe?.tokenId && !foe?.characterId) return refused('Select the creature on the map first.');
    const answer = await apply(foe && (foe.tokenId ? { tokenId: foe.tokenId } : { characterId: foe.characterId! }));
    if (!answer.ok) refused(answer.error);
  };
  // A refusal to end is said by the socket, as everywhere (services/socket.ts emitEffectEnd).
  const stop = async () => { await table.socket.emitEffectEnd(view!.id, view!.canUndo); };
  const word = view ? (view.canUndo ? 'Undo' : 'End') : now ? 'On' : (choice ? choiceOf(state) : undefined) ?? 'Use';
  // The DM may start it with nothing left, as the server lets them; one kept by hand is ended in the Effects tab.
  const off = busy || (view ? !view.canEnd : now === 'hand' || (!table.isGm && !free && (spent || tooLittle(sheet, state))));
  const label = `${view ? word : 'Use'} ${choice || view || inside ? state.name : baseName(state.name)}`;
  const press = () => void once(view ? stop : start);
  return inside ? <Button type="button" variant="soft" disabled={off} aria-label={choice ? label : undefined} onClick={press}>{choice ? word : word === 'Use' ? state.name : `${word} ${state.name}`}</Button>
    : <SheetRowButton disabled={off} aria-label={label} onClick={press}>{word}</SheetRowButton>;
}
/** What a state does while it is on, as far as the app has words for it: what it adds to the sheet's modifiers. */
const doesText = (sheet: unknown, state: StateOffer): string => {
  const without = new Set(collectModifiers({ sheet }).map(({ modifier }) => JSON.stringify(modifier)));
  return collectModifiers({ sheet, applied: [state.effect] }).filter(({ modifier }) => !without.has(JSON.stringify(modifier))).map(({ modifier: m }) => {
    if (m.kind !== 'attack') return modifierTitle(m);
    const { name, die, damageType } = m.attack;
    return [name !== choiceOf(state) && name, typeof die.count === 'number' && typeof die.sides === 'number' && `${die.count}d${die.sides} ${damageType} damage`].filter(Boolean).join(', ');
  }).filter(Boolean).join(', ');
};
/** "Draconic Presence (Awe)" is Awe. */
const choiceOf = ({ name }: { name: string }) => /\(([^)]*)\)\s*$/.exec(name)?.[1];
/** "Draconic Presence (Awe)" is Draconic Presence. */
const baseName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '');

/** A feature that helps another creature's roll (services/lateHelp.ts): the last attack in sight, on its card, else a line in the log for the DM. */
function HelpUse({ table, index, feature, choice }: UseProps & { choice: DieChoice }) {
  const { busy, once, refused, told } = useAsked();
  const press = () => once(async () => {
    const kind = choice.action.on.includes('attack') ? 'attack' : choice.action.on[0];
    const answer = await table.socket.rollDice({ expression: '1d20', kind, purpose: `Another creature's ${kind}`, characterId: table.characterId, dieAction: { characterId: table.characterId, featureIndex: index, featureName: feature.name, other: true } });
    if (!answer.ok) return refused(answer.error);
    if (answer.warning) told(answer.warning);
  });
  return <SheetRowButton disabled={busy || !!choice.problem} aria-label={`Use ${feature.name}`} onClick={() => void press()}>Use</SheetRowButton>;
}

function ChanceUse({ table, index, feature, off }: UseProps & { off: boolean }) {
  const { busy, once, refused, told } = useAsked();
  const press = () => once(async () => {
    const kept = sending(JSON.stringify(['feature.chance', table.characterId, index, feature.name]), []);
    const answer = await table.socket.chanceByFeature({ requestId: kept.id, characterId: table.characterId, featureIndex: index, featureName: feature.name });
    kept.answered({ lost: !answer.ok && 'local' in answer && !!answer.local, taken: answer.ok });
    if (!answer.ok) return refused(answer.error);
    told([answer.repeated && EARLIER_COUNTED, `${feature.name}: ${answer.success ? 'success' : 'no success'}${answer.rolled === undefined ? '' : `, ${answer.rolled} on ${answer.atMost} or lower`}`, answer.warning].filter(Boolean).join('. '));
  });
  return <SheetRowButton disabled={off || busy} aria-label={`Use ${feature.name}`} onClick={() => void press()}>Use</SheetRowButton>;
}

/** The server's question before the use is spent ("nothing to cure in sight", which spell ends), with what was asked. */
interface Question { text: string; targets?: FeatureHealTarget[]; /** Which spell ends, asked with what was answered before it. */ spells?: Array<{ id: string; name: string }>; anyway?: true }

function HealUse({ table, sheet, index, feature, icon, heal, off, place }: UseProps & { heal: FeatureHeal; off: boolean }) {
  const { busy, once, refused, told } = useAsked();
  const [choosing, setChoosing] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Only on its user, and nothing to choose: Second Wind, Stillness of Mind.
  const plain = heal.to === 'self' && heal.points === undefined;
  // One creature is chosen on the map, or the several an amount reaches; `listed` is "Without target", the window's own list.
  const [listed, setListed] = useState(false);
  const atMost = healAtMost(heal, sheet);
  const onMap = (heal.to === 'one' || !!atMost) && !!place && !listed;
  const close = () => { setChoosing(false); setQuestion(null); setProblem(null); setListed(false); };
  const heals = async (targets?: FeatureHealTarget[], anyway?: true, spell?: string) => {
    // Sent again after no answer came, the same use has the same id: the server gives its first answer.
    const kept = sending(JSON.stringify(['feature.heal', table.characterId, index, feature.name]), [targets, anyway, spell]);
    const answer = await table.socket.healByFeature({
      requestId: kept.id, characterId: table.characterId, featureIndex: index, featureName: feature.name, ...(targets && { targets }), ...(anyway && { anyway }), ...(spell && { spell }),
    });
    const lost = !answer.ok && 'local' in answer && !!answer.local;
    kept.answered({ lost, taken: answer.ok });
    if (answer.ok && answer.repeated) told(`${EARLIER_COUNTED}${answer.points ? `: ${answer.points.left} left` : ''}.`);
    return { answer, lost };
  };
  /** The window's points and cure, for the creature pressed on the map. */
  const chooseOnMap = ([what]: FeatureHealTarget[]) => {
    const { characterId: _id, tokenId: _token, ...given } = { characterId: undefined, tokenId: undefined, ...what };
    close();
    chooseTargets({
      ...place!.ctx, source: { key: `feature:${index}:${feature.name}`, name: feature.name, symbol: icon, sheet: table.characterId },
      need: atMost ? { kind: 'several', max: atMost } : { kind: 'one' }, self: !heal.others, side: 'ally', reachFt: { near: heal.feet ?? 5 }, anywayWord: 'Use anyway',
      without: () => { setListed(true); setChoosing(true); },
      send: async (tokenIds, _area, how) => {
        const targets = tokenIds.map((tokenId) => ({ ...given, tokenId }));
        const { answer, lost } = await heals(targets, how?.anyway);
        // The creature is chosen; which of its spells ends is asked in the window.
        if (!answer.ok && answer.ask === 'spell') {
          setQuestion({ text: sentence(answer.error), targets, spells: answer.spells, ...(how?.anyway && { anyway: true }) });
          return { ok: true, eventIds: [] };
        }
        if (!answer.ok) return { ok: false, error: sentence(answer.error), ...(lost && { lost: true }), ...(answer.ask && { anyway: true }) };
        if (answer.warning) told(answer.warning);
        return { ok: true, eventIds: [] };
      },
    // Other points for a choice that is open start it anew; pressed again from the row it ends.
    }, Object.keys(given).length > 0);
  };
  const send = (targets?: FeatureHealTarget[], anyway?: true, spell?: string) => once(async () => {
    setProblem(null);
    const { answer } = await heals(targets, anyway, spell);
    if (answer.ok) {
      close();
      if (answer.warning) told(answer.warning);
    } else if (answer.ask) setQuestion({ text: sentence(answer.error), targets, ...(answer.ask === 'spell' && { spells: answer.spells }), ...(anyway && { anyway }) });
    else if (choosing || question) setProblem(sentence(answer.error));
    else refused(answer.error);
  });
  return (
    <>
      <SheetRowButton disabled={off || busy} aria-label={`Use ${feature.name}`} onClick={() => (plain ? void send() : onMap && heal.points === undefined && (heal.cure === undefined || heal.cure === 'spell') ? chooseOnMap([{}]) : setChoosing(true))}>Use</SheetRowButton>
      {(choosing || question) && (
        <HealWindow table={table} sheet={sheet} feature={feature} heal={heal} icon={icon} busy={busy} choosing={choosing} question={question} problem={problem}
          onMap={onMap} onBack={() => setQuestion(null)} onClose={close} onSend={(targets, anyway, spell) => (onMap && !question ? chooseOnMap(targets!) : void send(targets, anyway, spell))} />
      )}
    </>
  );
}

/** A whole number typed, 0 for nothing, null for anything else. */
const pointsIn = (text: string | undefined) => (!text?.trim() ? 0 : /^\s*\d+\s*$/.test(text) ? Number(text) : null);
const POINTS_FIELD = `${NUMBER_BOX} w-18!`;

interface HealWindowProps extends Pick<UseProps, 'table' | 'sheet' | 'feature' | 'icon'> {
  heal: FeatureHeal;
  busy: boolean;
  /** Whom and how many is asked here; false where only the server's question is. */
  choosing: boolean;
  question: Question | null;
  problem: string | null;
  /** The creature is chosen on the map afterwards: no list here. */
  onMap: boolean;
  onBack: () => void;
  onClose: () => void;
  onSend: (targets?: FeatureHealTarget[], anyway?: true, spell?: string) => void;
}

/**
 * Whom, and how many points. The party as the roster names it to this viewer, and the creature selected on the map, so that
 * no list tells of one that is not in sight.
 */
function HealWindow({ table, sheet, feature, icon, heal, busy, choosing, question, problem, onMap, onBack, onClose, onSend }: HealWindowProps) {
  const { characterId, campaignId } = table;
  const formId = useId();
  const roster = useQuery({ queryKey: ['campaign-roster', campaignId], queryFn: () => api.getCampaignCharacters(campaignId), enabled: heal.to !== 'self' && !onMap });
  const selected = useAttackTarget(characterId);
  const token = useGameStore((s) => (selected?.tokenId ? s.tokens[selected.tokenId] : undefined));
  const members = heal.to === 'self' ? [] : (roster.data?.roster ?? []);
  const party = members.filter((m) => m.role === 'PLAYER').flatMap((m) => m.characters.filter((c) => c.gameSystem === 'FIFTH_EDITION' && c.id !== characterId));
  const character = (id: string, name: string, imageUrl: string | null) => ({ id, name, target: { characterId: id }, token: undefined, picture: { name, imageUrl: imageUrl ?? '', type: TokenType.PLAYER, disposition: null, characterId: id } });
  const choices: Array<{ id: string; name: string; target: FeatureHealTarget; token?: Token; picture: CombatantPictureEntry }> = [
    ...(heal.others ? [] : [character(characterId, sheet.characterName || 'This character', members.flatMap((m) => m.characters).find((c) => c.id === characterId)?.tokenImageUrl ?? null)]),
    ...party.map((c) => character(c.id, c.name, c.tokenImageUrl)),
    ...(heal.to !== 'self' && selected?.tokenId && token && !party.some((c) => c.id === selected.characterId) ? [{ id: selected.tokenId, name: selected.name, target: { tokenId: selected.tokenId }, token, picture: tokenPictureEntry(token) }] : []),
  ];
  const several = heal.to === 'several';
  const atMost = healAtMost(heal, sheet);
  const [picked, setPicked] = useState<string | null>(null);
  // The creature selected on the map is most likely the one meant.
  const chosen = choices.find((c) => c.id === picked) ?? choices.find((c) => c.target.tokenId === selected?.tokenId || c.id === selected?.characterId) ?? (choices[0] as (typeof choices)[number] | undefined);
  const [spell, setSpell] = useState<string | null>(null);
  const ending = question?.spells?.find((s) => s.id === spell) ?? question?.spells?.[0];
  const [points, setPoints] = useState<Record<string, string>>({});
  /** Who gets an amount that reaches several (`atMost`). */
  const [among, setAmong] = useState<readonly string[]>([]);
  const [cure, setCure] = useState(false);

  const left = healPointsLeft(heal, feature, sheet);
  const cureCost = typeof heal.cure === 'number' ? heal.cure : null;
  const cured = cure && cureCost !== null;
  const given = atMost ? choices.filter((c) => among.includes(c.id)).map((c) => ({ ...c, points: 0 })) : several ? choices.map((c) => ({ ...c, points: pointsIn(points[c.id]) })) : chosen ? [{ ...chosen, points: pointsIn(points.one) }] : [];
  const total = given.reduce((sum, c) => sum + (c.points ?? 0), 0) + (cured ? cureCost : 0);
  const wrong = given.some((c) => c.points === null) ? 'Enter whole numbers.' : atMost && given.length > atMost ? `Choose at most ${atMost}.` : left !== null && total > left ? `Only ${left} left.` : null;
  const ready = !wrong && given.length > 0 && (left === null || total > 0);
  const submit = () => {
    if (!ready || busy) return;
    onSend(given.filter((c) => left === null || c.points! > 0 || cured).map((c) => ({ ...c.target, ...(c.points! > 0 && { points: c.points! }), ...(cured && { cures: 1 }) })));
  };
  const field = (id: string, label: string) => (
    <Input aria-label={label} inputMode="numeric" autoComplete="off" value={points[id] ?? ''} placeholder="0" className={POINTS_FIELD} onChange={(e) => setPoints((now) => ({ ...now, [id]: e.target.value }))} />
  );
  const notes = [
    roster.isError && <span key="roster" role="alert" className="block">The characters could not be loaded.</span>,
    heal.to !== 'self' && !onMap && <span key="map" className="block">For another creature, select it on the map.</span>,
    heal.atMostHalf && <span key="half" className="block">It heals nobody above half of their hit points.</span>,
    wrong && <span key="wrong" role="alert" className="block text-danger-ink">{wrong}</span>,
  ].filter(Boolean);
  return (
    <Modal mid open onClose={question && choosing ? onBack : onClose} closeDisabled={busy} icon={icon} title={feature.name} size="sm" phoneSheet
      footer={question ? (
        <>
          <Button type="button" variant="soft" disabled={busy} onClick={choosing ? onBack : onClose}>{choosing ? 'Back' : 'Cancel'}</Button>
          {ending ? <Button type="button" variant="soft-accent" disabled={busy} onClick={() => onSend(question.targets, question.anyway, ending.id)}>End spell</Button>
            : <Button type="button" variant="soft-accent" disabled={busy} onClick={() => onSend(question.targets, true)}>Use anyway</Button>}
        </>
      ) : (
        <>
          <Button type="button" variant="soft" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} variant="soft-accent" disabled={!ready || busy}>{onMap ? 'Choose target' : healsNothing(heal) || heal.temp ? 'Use' : 'Heal'}</Button>
        </>
      )}>
      {problem && <p role="alert" className="mb-3 text-sm text-danger-ink">{problem}</p>}
      {question && <Hint role="alert" className="text-ink">{question.text}</Hint>}
      {ending && (
        <EditorField label="Spell">
          <Select aria-label="Spell" className={SELECT_BOX} value={ending.id} onChange={(e) => setSpell(e.target.value)}>
            {question!.spells!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </EditorField>
      )}
      {/* Stays under a question, so that Back finds what was chosen. */}
      {choosing && (
        <form id={formId} hidden={!!question} onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <RowGroup as="div" title={several ? 'Creatures' : heal.cure === 'spell' ? 'End a spell' : heal.gives ? 'Creature' : 'Healing'} count={atMost ? `${given.length} of ${atMost}` : left === null ? undefined : `${total} of ${left} points`} note={notes.length > 0 ? notes : undefined}>
            {several ? (
              <ul aria-label="Creatures">
                {choices.map((c) => (
                  <li key={c.id} data-row-item="">
                    <Row lead={<CombatantPicture entry={c.picture} token={c.token} down={false} slot decorative />} title={c.name} trailing={atMost
                      ? <OnOff label={c.name} checked={among.includes(c.id)} onChange={(on) => setAmong((now) => (on ? [...now, c.id] : now.filter((id) => id !== c.id)))} />
                      : field(c.id, `Points for ${c.name}`)} />
                  </li>
                ))}
              </ul>
            ) : (
              <BlockStack>
                <div className="field-row flex items-start gap-2">
                  {heal.to === 'one' && !onMap && (
                    <div className="min-w-0 flex-1">
                      <EditorField label="Target">
                        <Select aria-label="Target" className={SELECT_BOX} value={chosen?.id ?? ''} onChange={(e) => setPicked(e.target.value)}>
                          {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </Select>
                      </EditorField>
                    </div>
                  )}
                  {left !== null && <EditorField label="Points">{field('one', 'Points')}</EditorField>}
                </div>
                {cureCost !== null && <EditorSwitch label="End a disease or poison" hint={`Costs ${cureCost} points.`} checked={cure} onChange={setCure} />}
              </BlockStack>
            )}
          </RowGroup>
        </form>
      )}
    </Modal>
  );
}
