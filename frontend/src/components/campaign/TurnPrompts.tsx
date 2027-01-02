// Added for Mistwarden on 2026-12-14 (p07 act).
/**
 * The turn's cards on the table page (act mock cards 6 to 14), in the table
 * notices' place (TableNotice: the stack over the map), so the target's player and the DM see them with no sheet
 * open:
 * - a reaction card (`reaction.offer`) on PromptCard: an opportunity attack
 *   with the reactor's melee weapon as a library row, Attack (spends the
 *   reaction, then rolls the attack) and Skip; a readied action with Use and
 *   Skip; a combat event that hits the reactor (Shield, Parry) with the
 *   reaction it can take as the row, Use and Skip; of several one is picked first, and a spell's slot where it has more than one level. With a time to react the seconds left count down in the head. In
 *   suggest mode, and for the DM where a player answers, it waits folded as
 *   one button until tapped.
 * - a Grapple or Shove contest (`contest.state`): the sides as library rows
 *   with their totals in the ring, the side this member rolls for as a roll
 *   block (the target picks Athletics or Acrobatics), then the result on the
 *   target as chips, Release for a grapple in force, and Done (Close while
 *   it is open: the server drops an unfinished contest without a word).
 * - the saves of a combat event (combat/CombatPrompts.tsx): the asked player's save prompt, the GM's saves still to come and the result to apply.
 * - the table's other cards (combat/TableCards.tsx): checks the DM asks for, the DM's own rules, a lair's turn, legendary actions, Turn Undead.
 * - a push card after Thunderwave, Gust of Wind or Repelling Blast (PushPrompts.tsx, P8).
 * - the DM's own drop past the speed of the creature whose turn it is
 *   (`token.move.refused`): the token is back where it stood, Place anyway
 *   sends the drop again, uncounted. A player reads the reason as a message.
 * The reaction cards are read from stores/combatEventsStore (useCombatEventsSync
 * listens for them), so other screens read them too. Asks for the open cards,
 * contests, save prompts and combat events again on mount and each rejoin
 * (`reactions.request_state`); useCombatEventsSync empties the store on each join.
 */

import { askedRoll, ruledD20 } from '@/components/sheet/askedRoll';
import { useEscape } from '@/components/character/useEscape';
import { typedMark, typedOf, useAskRoll } from '@/components/sheet/useAskRoll';
import { useEffectsOfToken } from '@/stores/gameStore';
import type { TypedRoll } from '@/types';
import { formatFormula } from '@/utils/rollFormula';
import { useEffect, useState } from 'react';
import { ArrowRightFromLine, Crosshair, Dices, Footprints, Hand, Hourglass, Shield, Sparkles, Sword, WandSparkles } from 'lucide-react';
import { useOptionalWebSocket, useWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { tokenRollFields, useTableRoll } from '@/hooks/useTableRoll';
import { useSheetOf, useSheetQuery } from '@/hooks/useSheetOf';
import { useReactionAttack } from '@/components/sheet/target/useReactionAttack';
import { readSheetView, useSheetView } from '@/components/sheet/useSheetView';
import type { NpcStatBlock, Token, TokenMovedEvent, TokenMoveRefusedEvent } from '@/types';
import type { Contest, ContestSide, ContestSkill, ReactionOffer } from '@/types/economy';
import type { CampaignAutomation } from '@/types/librarySources';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import LastingOffers from './LastingOffers';
import { TablePushPrompts } from '@/components/campaign/PushPrompts';
import { TableCards } from '@/components/campaign/combat/TableCards';
import { LogRing } from '@/components/campaign/log/parts';
import { CombatSavePrompts, GmCombatCards } from '@/components/campaign/combat/CombatPrompts';
import PromptCard, { FoldingNotice } from '@/components/ui/PromptCard';
import TitleTile from '@/components/ui/TitleTile';
import StateIcon from '@/components/ui/StateIcon';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import { PartsLine } from '@/components/ui/TermParts';
import RuleText from '@/components/ui/RuleText';
import ElementIcon from '@/components/ui/ElementIcon';
import { Who, What } from '@/components/ui/FeedLine';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import AutomationHint from '@/components/ui/AutomationHint';
import { Select } from '@/components/ui/Select';
import { SELECT_BOX } from './npcEditor/shared';
import Button from '@/components/ui/Button';
import TotalField, { TOTAL_SLOT } from '@/components/ui/TotalField';
import { TOTAL_WRONG, typedTotal } from '@/utils/typedTotal';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { TRACK_SEG } from '@/components/ui/SettingsBlocks';
import RollEntry from '@/components/ui/RollEntry';
import StatusPill from '@/components/ui/StatusPill';
import { extractAttackBonus } from '@/utils/npcRolls';
import { attackPurpose } from '@/utils/rollPurposes';
import { formatModifier, isInspirationDie, skillLabel } from '@/utils/rules/fifthEdition';
import { levelLabel } from '@/utils/combatEventRows';
import { useCreatureAim } from '@/components/campaign/map/creature/useCreatureAim';
import { pressTarget, rollWithoutTarget, useTargets } from '@/stores/targetStore';
import { spellSymbol } from '@/utils/libraryRowContent';
import { CREATURE_DISC, tokenKind, tokenRing } from '@/utils/tokenColours';
import { checkExpression, CONTEST_NAMES, contestBonus, contestSkills } from '@/utils/turnActions';
import { choiceSymbol } from '@/utils/optionIcons';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { blocksOf } from '@/utils/featureUseBlocks';
import { reactionTitle } from '@/utils/itemEffects';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { cn } from '@/utils/cn';
import { ICON_ON_CAPS_14, ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import ActionIcon from '@/components/ui/ActionIcon';
import { INLINE, REACH_INK } from '@/components/campaign/map/creature/entryParts';
import { KIND_RING, spellKind } from '@/utils/spellKinds';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { nameSymbol, slotPart, withSymbol } from '@/components/ui/nameSymbol';
import { glyphByName } from '@/components/sheet/tab-sheet/featureGlyph';
import { playsToken, useStandIns } from '@/utils/standIns';
import { COMBAT_CARD } from './tour/tourSteps';

const CAP = '[text-box:trim-both_cap_alphabetic]';
const GREY_RING = spellSymbol(null).ring;
/** A row's status slot (Rolled, Wins, Waiting). */
const STATUS_SLOT = 80;

/** A creature's first melee weapon attack; a character's come from its sheet (useReactionAttack). */
function creatureMelee(statBlock: NpcStatBlock | null | undefined): { name: string; bonus: number | null; reach: number } | null {
  const action = statBlock?.actions?.find((a) => /melee weapon attack/i.test(a.description));
  if (!action) return null;
  return { name: action.name, bonus: extractAttackBonus(action.description), reach: Number(/reach (\d+) ft/i.exec(action.description)?.[1] ?? 5) };
}

/** Whole seconds until `expiresAt`, ticking; null for no limit. */
function useSecondsLeft(expiresAt: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  return expiresAt === null ? null : Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

/** The reactions that keep harm off somebody. */
const GUARDS = new Set<string>(['ac', 'halve', 'none', 'reduce', 'miss', 'instead', 'normal']);
/** The attack among an opportunity attack's options (backend services/reactions.ts). */
const ATTACK_OPTION = 'attack';
const TIMEOUT_SECONDS: Record<string, number> = { '30s': 30, '60s': 60 };

/** The server's sentence: its rule words carry their symbols, a creature's name ("Frightened Villager") never. */
function ToldOf({ text, names }: { text: string; names: (string | null)[] }) {
  const tokens = useGameStore((s) => s.tokens);
  const known = [...new Set([...names, ...Object.values(tokens).map((t) => t.name)].filter((n): n is string => !!n).flatMap((n) => [n, n.charAt(0).toUpperCase() + n.slice(1)]))]
    .sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Every second part is a name.
  const parts = known.length > 0 ? text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${known.join('|')})(?![\\p{L}\\p{N}])`, 'u')) : [text];
  return <>{parts.map((part, i) => (i % 2 ? <Who key={i}>{part}</Who> : <RuleText key={i} text={part} />))}</>;
}

export function ReactionCard({ offer, isGm }: { offer: ReactionOffer; isGm: boolean }) {
  const socket = useOptionalWebSocket()?.socket;
  const tableRoll = useTableRoll(socket);
  const { showToast } = useToast();
  const automation = useOptionalCampaign()?.campaign?.automation;
  const timeout = automation?.reactionTimeout;
  const diceAtTable = automation?.dice === 'table';
  const reactor = useGameStore((s) => s.tokens[offer.reactorTokenId]) as Token | undefined;
  const sheetQuery = useSheetQuery(reactor?.characterId);
  const sheet = sheetQuery.data;
  const aim = useCreatureAim(offer.reactorTokenId);
  const [weaponPicked, setWeaponPicked] = useState<string | null>(null);
  const asked = useAskRoll();
  const left = useSecondsLeft(offer.expiresAt);
  const readied = useGameStore((s) => s.combat.combatants.find((c) => c.tokenId === offer.reactorTokenId)?.economy?.readied?.spell);
  // The one who answers sees it open in auto; in suggest, and for the DM where a player answers, it waits folded.
  const answersHere = !isGm || !reactor?.controlledBy;
  const [open, setOpen] = useState(answersHere && offer.mode === 'auto');
  const [busy, setBusy] = useState(false);
  const opportunity = offer.kind === 'opportunityAttack';
  const hit = offer.kind === 'event';
  // A feature just used asks in its own name, not as a reaction.
  const own = offer.title ? glyphByName(sheet, offer.title) : null;
  const title = offer.title ?? (opportunity ? 'Opportunity attack' : offer.free ? 'Use it now?' : hit ? 'Reaction' : 'Readied action');
  // The server words it to the reactor ("... hits you."); the DM reads who is hit.
  const hitText = isGm ? offer.text.replace(/\byou\.$/, `${offer.reactorName}.`) : offer.text;
  // Under its own name as the title a feature's card does not say that name again, in the question or its options.
  const untitled = (text: string) => (offer.title && text.startsWith(offer.title) ? text.slice(offer.title.length).replace(/^:?\s*/, '') : text);
  const question = untitled(hitText);
  const trigger = offer.triggerName ?? 'A creature';
  // Words the server alone knows: a feature lets some creatures react to one that enters their reach (backend services/reactions.ts).
  const verb = / enters your reach\.$/.test(offer.text) ? 'enters' : 'leaves';
  const options = offer.options ?? [];
  // Of several, none is taken by a slip: the attack alone stands picked, as the server's own default.
  const [picked, setPicked] = useState<string | null>(() => (options.length === 1 || options.some((o) => o.key === ATTACK_OPTION) ? (options.find((o) => o.key === ATTACK_OPTION) ?? options[0]).key : null));
  const option = options.find((o) => o.key === picked);
  // A die given to it is named with what it does: "Bardic Inspiration: d8 on Armor Class".
  const [named, does] = option?.dice ? option.name.split(': ') : [option?.name];
  // Its own symbol, else its class's; a die of Bardic Inspiration comes from another's sheet.
  const feature = option?.name.split(': ')[0] ?? '';
  // What a feature's reaction does is said on the card, and one that guards has the shield: a class's sign may be a cross in a ring, as a bonus action's is.
  const entry = collectSheetFeatures(sheet).find((f) => f.name === feature);
  const hooks = entry ? blocksOf(sheet, entry, 'reaction').map((m) => m.reaction) : [];
  const reacts = hooks.length === 1 ? reactionTitle(hooks[0]) : null;
  const guards = hooks.length > 0 && hooks.every((hook) => GUARDS.has(hook.do));
  const drawn = own ?? (guards ? <Shield aria-hidden="true" className="size-5" strokeWidth={1.75} /> : null) ?? glyphByName(sheet, feature) ?? (isInspirationDie({ featureName: feature }) ? <SymbolGlyph src={choiceSymbol('Bard').src} /> : null);
  // A mount carries its riders past the reach: the card names each, and the attack is made on the one picked.
  const struckId = option?.key.startsWith(`${ATTACK_OPTION}>`) ? option.key.slice(ATTACK_OPTION.length + 1) : offer.triggerTokenId;
  const melee = useReactionAttack(reactor, sheet, struckId ?? null, !!useSheetView(reactor?.characterId ?? '').realDice);
  const [slotPicked, setSlotPicked] = useState<number | null>(null);
  const slots = option?.slotLevels ?? [];
  // A failed save whose total was typed is rolled again with the same dice: its new total is typed here.
  const [entered, setEntered] = useState('');
  const again = option?.typed ? typedTotal(entered) : undefined;
  const slot = slotPicked !== null && slots.includes(slotPicked) ? slotPicked : slots[0];

  // The card can close while the number is typed (the time runs out, the DM skips it): its window goes with it, so say what was in it.
  const { typing } = asked;
  useEffect(() => () => {
    const typed = typing();
    if (typed !== null) showToast(`The reaction closed before Done was pressed.${typed && ` You had typed ${typed}.`}`, 'info');
  }, [typing, showToast]);

  if (!open) {
    return (
      <Button variant="soft" className="h-auto! min-h-11 w-full py-3 whitespace-normal! [overflow-wrap:anywhere]" onClick={() => setOpen(true)} aria-label={`Open the ${title.toLowerCase().replace('?', '')} card of ${offer.reactorName}`}>
        {opportunity ? `${trigger} ${verb} the reach of ${offer.reactorName}` : hit ? hitText.replace(/\.$/, '') : `${offer.reactorName}'s readied action`}
      </Button>
    );
  }

  // A spell in the attack's place is cast from the sheet.
  const attacks = opportunity && (!option || option.key === ATTACK_OPTION || option.key.startsWith(`${ATTACK_OPTION}>`));
  const creature = reactor?.characterId ? null : creatureMelee(reactor?.statBlock);
  const able = !attacks ? [] : reactor?.characterId ? melee.weapons : creature ? [creature] : [];
  // Where the server names the weapons it may be made with, those alone (a stored attack may be called "Glaive, two hands").
  const called = option?.weapons && able.filter((w) => option.weapons!.some((name) => w.name.toLowerCase().includes(name.toLowerCase())));
  const weapons = called?.length ? called : able;
  // The first stands picked.
  const weapon = weapons.find((w) => w.name === weaponPicked) ?? weapons[0] ?? null;
  // Until the reactor's sheet is read "Attack" would spend the reaction without a roll; a failed read says so instead.
  const unread = melee.unread || (!!reactor?.characterId && sheetQuery.isPending);
  const unreadable = melee.refused || (sheetQuery.isError && !sheet);
  const answer = async (choice: 'use' | 'skip') => {
    if (!socket) return;
    // With the character's switch for real dice its attack is typed, and asked before the reaction is spent.
    const attack = choice === 'use' && weapon && weapon.bonus !== null ? `1d20${formatModifier(weapon.bonus)}` : null;
    let typed: TypedRoll | null = null;
    let faces: number[] | null = null;
    if (attack && weapon && reactor?.characterId && readSheetView(reactor.characterId).realDice) {
      const d20 = struckId ? melee.d20For(weapon.name, struckId) : null;
      if (d20) faces = await asked.faces(d20, attackPurpose(weapon.name), { icon: <Sword aria-hidden="true" className="size-5" /> });
      typed = d20 ? faces && typedOf(d20, faces) : await asked.typedRoll(attack, attackPurpose(weapon.name), { icon: <Sword aria-hidden="true" className="size-5" /> });
      if (!typed) return;
    }
    // Dice the option rolls itself, on the table with that switch or the campaign's.
    const throws = choice === 'use' && !!option?.dice && !!reactor?.characterId && (diceAtTable || !!readSheetView(reactor.characterId).realDice);
    const own = throws ? await asked.typedRoll(option!.dice!, option!.name, { icon: drawn ?? <Dices aria-hidden="true" className="size-5" /> }) : null;
    if (throws && !own) return;
    setBusy(true);
    const done = await (choice === 'use' && option
      ? socket.resolveReaction(offer.id, choice, { option: option.key, ...(slot !== undefined && { slotLevel: slot }), ...(own ? { typed: { total: own.total } } : typeof again === 'number' && { typed: { total: again } }) })
      : socket.resolveReaction(offer.id, choice));
    setBusy(false);
    if (!done.ok) { showToast(typed ? `${done.error} Your roll came to ${typed.total}.` : own ? `${done.error} Your roll came to ${own.total}.` : done.error, 'error'); return; }
    // A readied spell is let go: it is cast from the sheet, without a slot.
    if (choice === 'use' && offer.kind === 'ready' && readied) showToast(`Cast ${readied.name} from the sheet now. It takes no slot.`, 'info');
    // The attack is rolled as any attack is: from here, for the reactor's token.
    if (attack && weapon) {
      const roll = () => void tableRoll({
        expression: typed ? String(typed.total) : attack, purpose: `${attackPurpose(weapon.name)}${typed ? typedMark(typed) : ''}`, characterName: offer.reactorName,
        ...tokenRollFields(offer.reactorTokenId, offer.mapId), ...(reactor?.characterId && { characterId: reactor.characterId }),
      });
      // A character's goes to the mover as its sheet's row would send it: hit against its AC, damage and what follows.
      const struck = struckId ? melee.strike(weapon.name, struckId, faces ?? undefined) : null;
      if (struck) {
        const sent = await struck;
        // The reaction is spent: what is refused is rolled plainly, what the server may have taken is not.
        if (!sent.ok && !sent.lost) {
          showToast(sent.error, 'info');
          return roll();
        }
        const said = sent.ok ? sent.warning : sent.error;
        if (said) showToast(said, sent.ok ? 'info' : 'error');
        return;
      }
      // A creature's attack goes through the target choice, the mover chosen already: the server takes it for the opportunity attack.
      const action = reactor?.characterId ? undefined : reactor?.statBlock?.actions?.find((a) => a.name === weapon.name);
      const key = `reaction:${offer.id}`;
      const entry = action && struckId
        ? aim?.({ key, name: action.name, description: action.description, symbol: <Sword aria-hidden="true" className="size-5" />, passed: struckId, refused: (reason) => showToast(reason, 'info') })
        : null;
      if (!entry) return roll();
      entry.start(roll);
      if (useTargets.getState().choice?.source.key !== key) return;
      pressTarget(struckId!);
      // A mover no longer drawn for this viewer takes no press: rolled plainly.
      const { choice: open, sending } = useTargets.getState();
      if (open?.source.key === key && !sending) rollWithoutTarget();
    }
  };
  const total = TIMEOUT_SECONDS[timeout ?? ''] ?? 0;
  const reach = isGm ? <><What>{offer.reactorName}</What>&apos;s reach</> : 'your reach';
  // Choices that name whom they help are too long, and too many, for segments (backend services/combatEvents.ts, choicesFor).
  const inMenu = (options.some((o) => o.key.includes('>')) && options.length > 1) || options.length > 5;
  /** What the answer is made with; nothing until one of several is picked, nor where the menu has said it all. */
  const price = options.length === 1 ? untitled(options[0].name).replace(/^\((.*)\)$/, '$1') : '';
  const shown = options.length > 1 && (!option || offer.title || offer.free || (inMenu && slot === undefined && !option.typed)) ? null : attacks ? (
    <StaticLibraryRow
      // No slot: the rem grid of slotted rows, so the ring and the text grow together on a wide screen.
      slots={[]}
      symbol={<SymbolDisc ring={GREY_RING} className="size-10"><Sword className="size-5" strokeWidth={1.75} /></SymbolDisc>}
      // Of several the segments above name them: not a second time.
      name={weapons.length > 1 ? 'Melee attack' : weapon?.name ?? 'Melee attack'}
      parts={[
        ...(weapon ? [<span><ArrowRightFromLine aria-hidden="true" {...REACH_INK} className={INLINE} />Reach {weapon.reach} ft</span>] : []),
        ...(weapon && weapon.bonus !== null ? [<span className="text-brand-ink"><Crosshair aria-hidden="true" className={INLINE} />{formatModifier(weapon.bonus)} to hit</span>] : []),
      ]}
    />
  ) : offer.title && slot === undefined && !option?.typed ? (isGm || price) && (
    <StaticLibraryRow
      slots={[]}
      symbol={<LogRing ring={{ kind: 'creature', token: reactor ?? null }} name={offer.reactorName} />}
      name={offer.reactorName}
      parts={price ? [<RuleText text={price} />] : []}
    />
  ) : hit || opportunity ? (
    <StaticLibraryRow
      slots={option?.typed ? [{ width: TOTAL_SLOT, center: true, node: <TotalField label="New total of the save" value={entered} onChange={setEntered} onEnter={() => { if (typeof again === 'number' && !busy) void answer('use'); }} invalid={!!entered && again === null} disabled={busy} /> }] : []}
      symbol={<SymbolDisc ring={KIND_RING[spellKind({ name: option?.name })]} className="size-10">{slot !== undefined ? <WandSparkles className="size-5" strokeWidth={1.75} /> : drawn ?? (offer.free ? nameSymbol(option?.name.replace(/ \(.*$/, '') ?? '', { size: 20 }) ?? <Sparkles aria-hidden="true" className="size-5" strokeWidth={1.75} /> : <ElementIcon name="reaction" size={20} />)}</SymbolDisc>}
      name={named ?? (options.map((o) => o.name).join(' or ') || 'Reaction')}
      parts={[
        ...(does ?? reacts ? [<RuleText text={does ?? reacts!.replace(/^./, (c) => c.toUpperCase())} />] : []),
        ...(isGm ? [offer.reactorName] : []),
        ...(slot !== undefined ? [slotPart(levelLabel(slot))] : []),
      ]}
    />
  ) : (
    <StaticLibraryRow
      // No slot: the rem grid of slotted rows, so the ring and the text grow together on a wide screen.
      slots={[]}
      symbol={<SymbolDisc ring={GREY_RING} className="size-10"><Hourglass className="size-5" strokeWidth={1.75} /></SymbolDisc>}
      name={offer.reactorName}
      parts={[<span className="text-success-ink">Reaction ready</span>]}
    />
  );
  return (
    <PromptCard
      title={title}
      // A reaction has its own symbol (Robin 19.12.), not the Ready action's bell; what costs none has another.
      icon={own ?? (offer.free ? Sparkles : <ElementIcon name="reaction" size={20} />)}
      countdown={left !== null && total > 0 ? { left } : undefined}
      lead={opportunity ? <><Who>{trigger}</Who> {verb} {reach}.</> : <ToldOf text={hit ? question.charAt(0).toUpperCase() + question.slice(1) : offer.text} names={[offer.triggerName, offer.reactorName]} />}
      note={offer.free ? `${options.length > 1 && !/which [^?]+\?$/i.test(question) ? 'Pick one. ' : ''}It costs no reaction.` : attacks && unreadable ? 'Roll it from the sheet.' : opportunity && !attacks ? 'Use spends the reaction. Cast the spell from the sheet.' : opportunity && verb === 'leaves' ? <span>Not asked when the creature took <ActionIcon name="disengage" size={18} className={cn('mr-1 inline-block', ICON_ON_CAPS_18)} />Disengage.</span> : undefined}
      row={(shown || options.length > 1 || weapons.length > 1) && (
        <>
          {options.length > 1 && (
            <li className={cn('list-none pt-3', shown ? 'pb-1' : 'pb-3', inMenu && 'fields-mid')}>
              {inMenu ? (
                <Select aria-label={offer.free ? 'Creature' : 'Reaction'} className={SELECT_BOX} value={picked ?? ''} disabled={busy} onChange={(e) => setPicked(e.target.value || null)}>
                  {!picked && <option value="">{offer.free ? 'Choose a creature' : 'Choose a reaction'}</option>}
                  {options.map((o) => <option key={o.key} value={o.key}>{untitled(o.name)}</option>)}
                </Select>
              ) : <ChoiceSegments label={offer.free ? 'Use it for' : 'Reaction'} hideLabel value={picked} onChange={setPicked} disabled={busy} wraps className={TRACK_SEG} options={options.map((o) => [o.key, untitled(o.name)] as const)} />}
            </li>
          )}
          {weapons.length > 1 && (
            <li className="list-none pt-3 pb-1">
              <ChoiceSegments label="Weapon" hideLabel value={weapon!.name} onChange={setWeaponPicked} disabled={busy} wraps className={TRACK_SEG} options={weapons.map((w) => [w.name, w.name] as const)} />
            </li>
          )}
          {shown}
          {slots.length > 1 && (
            <li className="list-none pb-3">
              <Select aria-label={`Slot for ${option!.name}`} value={String(slot)} disabled={busy} onChange={(e) => setSlotPicked(Number(e.target.value))}>
                {slots.map((level) => <option key={level} value={level}>{`${levelLabel(level)} slot`}</option>)}
              </Select>
            </li>
          )}
        </>
      )}
      primary={{ label: attacks ? 'Attack' : 'Use', onClick: () => void answer('use'), disabled: busy || (options.length > 1 && !option) || (attacks && unread) || again === null }}
      secondary={{ label: 'Skip', onClick: () => void answer('skip'), disabled: busy }}
    >
      {option?.typed && <Hint>{entered && again === null ? TOTAL_WRONG : 'Roll that save again and type its new total with the bonus.'}</Hint>}
      <AutomationHint ruleKey={opportunity ? 'opportunityAttacks' : offer.free ? 'effects' : hit ? 'reactions' : 'standardActions'}>Asked by the app.</AutomationHint>
      {asked.dialog}
    </PromptCard>
  );
}

/** The DM's drop past the creature's speed, put back by the server: leave it, or place the token there uncounted. */
export function MoveRefusedCard({ move, onClose }: { move: TokenMoveRefusedEvent; onClose: () => void }) {
  const socket = useOptionalWebSocket()?.socket;
  // Of several dropped together, the one whose turn it is was held back.
  const name = useGameStore((s) => [move, ...(move.with ?? [])].map((d) => s.tokens[d.tokenId]).find((t) => t && t.id === s.combat.currentTokenId)?.name) || 'The creature';
  const { reason, ...drop } = move;
  return (
    <PromptCard
      title="Movement"
      icon={Footprints}
      lead={<><Who>{name}</Who> stays where it was.</>}
      note={reason}
      primary={{ label: 'Place anyway', onClick: () => { socket?.emitTokenMoveEnd({ ...drop, placeAnyway: true }); onClose(); } }}
      secondary={{ label: 'Leave it', onClick: onClose }}
    >
      <Hint>Place anyway puts it there without counting the feet.</Hint>
      <AutomationHint ruleKey="movement">Stopped by the app.</AutomationHint>
    </PromptCard>
  );
}

const SYMBOL = cn('mr-1.5 inline-block', ICON_ON_CAPS_14);

/** One side of a contest as a library row: the total in its ring (empty until rolled), the skill and bonus, a status pill. */
function SideRow({ side, token, bonus, status }: { side: ContestSide; token: Token | undefined; bonus: number | null; status: 'Rolled' | 'Wins' | 'Waiting' }) {
  const ring = tokenRing(tokenKind(token?.type, token?.disposition));
  const skill = side.skill === 'attack' ? 'Attack' : side.skill ? skillLabel(side.skill) : null;
  return (
    <StaticLibraryRow
      data-contest-side={side.tokenId}
      symbol={<SymbolDisc ring={ring} {...CREATURE_DISC} className="size-10"><span className={cn('text-base font-bold text-ink tabular-nums lining-nums', CAP)}>{side.total ?? ''}</span></SymbolDisc>}
      name={side.name}
      parts={[skill ? (bonus !== null ? `${skill} ${formatModifier(bonus)}` : skill) : 'Has not rolled']}
      slots={[{ width: STATUS_SLOT, node: <StatusPill size="md" tone={status === 'Wins' ? 'brand' : 'muted'} className="w-full justify-center">{status}</StatusPill> }]}
    />
  );
}

export function ContestCard({ contest, isGm, userId, onDone }: { contest: Contest; isGm: boolean; userId: string; onDone: () => void }) {
  const socket = useOptionalWebSocket()?.socket;
  const { showToast } = useToast();
  const tokens = useGameStore((s) => s.tokens);
  const effects = useGameStore((s) => s.effects);
  const attackerToken = tokens[contest.attacker.tokenId] as Token | undefined;
  const targetToken = tokens[contest.target.tokenId] as Token | undefined;
  const attackerSheet = useSheetOf(attackerToken?.characterId);
  const targetSheet = useSheetOf(targetToken?.characterId);
  const [skill, setSkill] = useState<ContestSkill>('athletics');
  const [busy, setBusy] = useState(false);
  const { result } = contest;
  // The contest carries the table's names; the DM reads the creature's own.
  const named = (side: Contest['attacker'], token?: Token) => (isGm && token?.name.trim() ? { ...side, name: token.name } : side);
  const attacker = named(contest.attacker, attackerToken);
  const target = named(contest.target, targetToken);
  const shown = { attacker, target };
  const name = CONTEST_NAMES[contest.kind];
  const verb = { grapple: 'grapples', shove: 'shoves', disarm: 'tries to disarm', overrun: 'tries to overrun', climb: 'tries to climb onto' }[contest.kind];
  // A disarm is an attack roll: the best melee attack to hand.
  const melee = useReactionAttack(attackerToken, attackerSheet ?? undefined, contest.target.tokenId, false);
  const attackBonus = attackerToken?.characterId
    ? melee.weapons.reduce<number | null>((best, w) => (best === null || w.bonus > best ? w.bonus : best), null)
    : creatureMelee(attackerToken?.statBlock)?.bonus ?? null;
  const labelOf = (of: ContestSkill) => (of === 'attack' ? 'Attack' : skillLabel(of));
  const mayRoll = (token: Token | undefined) => isGm || playsToken(userId, token);
  // Each side's own switch for real dice: its total is typed, the app adds what the sheet says.
  const views = { attacker: useSheetView(attackerToken?.characterId ?? ''), target: useSheetView(targetToken?.characterId ?? '') };
  const applied = {
    attacker: useEffectsOfToken({ id: contest.attacker.tokenId, characterId: attackerToken?.characterId }),
    target: useEffectsOfToken({ id: contest.target.tokenId, characterId: targetToken?.characterId }),
  };
  const asked = useAskRoll();
  const escape = useEscape(target.tokenId, ({ text, refused, free }) => showToast(text, refused ? 'error' : free ? 'success' : 'info'));
  const turnOf = useGameStore((s) => (s.combat.active ? s.combat.currentTokenId : null));
  // A character's bonus waits for its sheet (null until then), so a roll never goes out with a +0 it does not have.
  const bonus = (side: 'attacker' | 'target', of: ContestSkill) => {
    const [token, sheet] = side === 'attacker' ? [attackerToken, attackerSheet] : [targetToken, targetSheet];
    if (of === 'attack') return token?.characterId && !sheet ? null : attackBonus ?? 0;
    return token?.characterId && !sheet ? null : contestBonus(of, sheet, token?.statBlock);
  };

  const roll = async (side: 'attacker' | 'target', of: ContestSkill) => {
    if (!socket) return;
    let rolled: { expression: string } | { typed: TypedRoll } = { expression: checkExpression(bonus(side, of)!) };
    if (views[side].realDice) {
      const sheet = side === 'attacker' ? attackerSheet : targetSheet;
      const known = of !== 'attack' && sheet ? askedRoll(sheet, { kind: 'ability', ability: of === 'athletics' ? 'str' : 'dex', skill: of }, applied[side].filter((e) => !e.pending && !e.effect.off).map((e) => e.effect)) : null;
      const typed = await asked.typedRoll(ruledD20(known?.expression ?? rolled.expression, contest[side].d20?.[of]), labelOf(of), { icon: <Dices aria-hidden="true" className="size-5" /> }, known?.floor);
      if (!typed) return;
      rolled = { typed };
    }
    setBusy(true);
    const answer = await socket.rollContest({ contestId: contest.id, side, skill: of, ...rolled });
    setBusy(false);
    if (!answer.ok) showToast(answer.error, 'error');
  };

  /** The side this member rolls for: its header, the target's skill choice, the die. */
  const rollBlock = (side: 'attacker' | 'target') => {
    const who = shown[side];
    const choices = contestSkills(contest.kind, side);
    const of: ContestSkill = choices.includes(skill) ? skill : choices[0];
    const known = bonus(side, of);
    const b = known ?? 0;
    return (
      <Block data-contest-roll={side}>
        <BlockHeader tone="sub" className="[--sub-above:1rem]">{`${who.name} rolls`}</BlockHeader>
        {choices.length > 1 && (
          <>
            <ChoiceSegments label={`${who.name} rolls`} hideLabel value={of} onChange={setSkill} className={TRACK_SEG}
              options={choices.map((k) => { const n = bonus(side, k); return [k, withSymbol(k, n === null ? labelOf(k) : `${labelOf(k)} ${formatModifier(n)}`, 'skill')] as const; })} />
            <Hint>{side === 'target' ? 'The target chooses which skill answers. Higher total wins, a tie keeps the target free.' : 'Choose which skill you use.'}</Hint>
          </>
        )}
        <div className={choices.length > 1 ? 'mt-1' : undefined}>
          <RollEntry expression={checkExpression(b)} headline={formatFormula(`1d20${formatModifier(b)}`)} at={labelOf(of)} label={`Roll ${labelOf(of)} for ${who.name}`}
            onRoll={busy || known === null ? undefined : () => void roll(side, of)}>
            {known === null ? `Reading the bonus of ${who.name}` : views[side].realDice ? `Tap the die to type the roll of ${who.name}` : `Tap the die to roll for ${who.name}`}
          </RollEntry>
        </div>
      </Block>
    );
  };

  const status = (side: 'attacker' | 'target'): 'Rolled' | 'Wins' | 'Waiting' =>
    result?.winner === side ? 'Wins' : contest[side].total !== null ? 'Rolled' : 'Waiting';
  const rolls = (side: 'attacker' | 'target', token: Token | undefined) => contest[side].total === null && !result && mayRoll(token);
  const row = (side: 'attacker' | 'target', token: Token | undefined) =>
    <SideRow side={shown[side]} token={token} bonus={contest[side].skill ? bonus(side, contest[side].skill) : null} status={status(side)} />;
  // Two rows share one list, so a hairline parts them; a side this member rolls for is a roll block instead.
  const sides = !rolls('attacker', attackerToken) && !rolls('target', targetToken)
    ? <ul className="row-list -mt-2!">{row('attacker', attackerToken)}{row('target', targetToken)}</ul>
    : (['attacker', 'target'] as const).map((side) => {
      const token = side === 'attacker' ? attackerToken : targetToken;
      return rolls(side, token) ? <div key={side}>{rollBlock(side)}</div> : <ul key={side} className={cn('row-list', side === 'attacker' ? '-mt-2!' : '-mt-2.5!')}>{row(side, token)}</ul>;
    });

  // The table's Grappled row on the target: who grapples lets go, who is held escapes.
  const held = result?.effect === 'applied' && contest.kind === 'grapple'
    ? effects.find((e) => e.effect.name === 'Grappled'
      && (e.targetTokenId === target.tokenId || (!!targetToken?.characterId && e.targetCharacterId === targetToken.characterId)))
    : undefined;
  const release = held?.canEnd && mayRoll(attackerToken) ? held : undefined;
  const breakFree = held && !release && mayRoll(targetToken) && escape.can(held) ? held : undefined;
  // Escaping takes the target's action, so it waits for its turn in a fight.
  const waits = !!turnOf && turnOf !== target.tokenId;
  const won = result?.winner === 'attacker';
  const state = (name: StateIconName, label: string) => <span key={label}><StateIcon name={name} size={14} className={SYMBOL} />{label}</span>;
  const facts = !result ? [] : !won ? [<span key="free" className="text-success-ink">{`${target.name} stays free`}</span>]
    : result.effect === 'pending' ? [<span key="dm" className="text-warning-ink">Waits for the DM</span>]
    : contest.kind === 'grapple' ? [
      state('grappled', 'Grappled'),
      <span key="speed"><Footprints aria-hidden="true" strokeWidth={1.6} className={cn('size-3.5', SYMBOL)} />Speed 0</span>,
      <span key="by">Grappled by <Who>{attacker.name}</Who></span>,
    ]
    : contest.shove === 'push' ? [<span key="push"><Footprints aria-hidden="true" strokeWidth={1.6} className={cn('size-3.5', SYMBOL)} />Pushed 5 ft</span>]
    : contest.shove === 'aside' ? [<span key="aside"><Footprints aria-hidden="true" strokeWidth={1.6} className={cn('size-3.5', SYMBOL)} />Shoved aside</span>]
    : contest.kind === 'shove' ? [state('prone', 'Prone')]
    : [<span key="did">{result.text}</span>];

  return (
    <FoldingNotice title={name} icon={Hand} lead={`${attacker.name} ${verb} ${target.name}.`}>
      {asked.dialog}{escape.dialog}
      <section aria-label={name} data-contest={contest.id}
        className="flex flex-col gap-4 rounded-[.875rem] border border-float-edge bg-surface p-4 text-ink shadow-[0_12px_32px_rgb(0_0_0/0.4)]">
        <div className="flex h-11 items-center gap-3">
          <TitleTile icon={Hand} />
          <h2 className={cn('m-0 leading-6 lining-nums', CARD_TITLE_CLASS, CAP)}>{name}</h2>
        </div>
        <p className="-mt-2.5 text-sm leading-5 text-ink-muted">
          <Who>{attacker.name}</Who> {verb} <What>{target.name}</What>, contested {contest.kind === 'disarm' ? 'Attack' : contest.kind === 'climb' ? 'Acrobatics' : 'Athletics'}
        </p>
        {sides}
        {!result && <Button variant="soft" onClick={onDone} aria-label={`Close the ${name.toLowerCase()} card`}>Close</Button>}
        {result && (
          <>
            <Block>
              <BlockHeader tone="sub" className="[--sub-above:1rem]">{`Result on ${target.name}`}</BlockHeader>
              <PartsLine spoken plain parts={facts} />
            </Block>
            <div className={cn('grid gap-3', (release || breakFree) && 'grid-cols-2')}>
              {release && (
                <Button variant="soft" icon={Hand} aria-label={`Release ${target.name}`}
                  onClick={() => { socket?.emitEffectEnd(release.id); onDone(); }}>Release</Button>
              )}
              {breakFree && (
                <Button variant="soft" icon={Hand} aria-label={`Escape the grapple of ${attacker.name}`} disabled={waits || escape.pending} onClick={() => escape.escape(breakFree)}>Escape</Button>
              )}
              <Button variant="soft" onClick={onDone} aria-label={`Close the ${name.toLowerCase()} card`}>Done</Button>
            </div>
            {release
              ? <Hint>{`Release ends the grapple on both sides. It also ends when ${target.name} is moved out of reach.`}</Hint>
              : breakFree ? <Hint>Escaping takes an action on your own turn.</Hint>
              : (won && result.effect !== 'applied') && <Hint>{result.text}</Hint>}
            {(result.effect === 'applied' || result.effect === 'pending') && <AutomationHint ruleKey="effects">The conditions are set by the app.</AutomationHint>}
          </>
        )}
      </section>
    </FoldingNotice>
  );
}

/** Every open reaction card and contest of this member, each a table notice. Mounted once on the table page. */
export function TableTurnPrompts({ userId, isGm, automation }: { userId: string; isGm: boolean; /** The campaign's, for the combat event cards. */ automation?: CampaignAutomation }) {
  // The table page always has the socket (as TableCharacterNotices reads it).
  const { socket, joinedEpoch } = useWebSocket();
  const offers = Object.values(useCombatEvents((s) => s.offers));
  const campaignId = useOptionalCampaign()?.campaign?.id;
  const [contests, setContests] = useState<Contest[]>([]);
  const [refusedMove, setRefusedMove] = useState<TokenMoveRefusedEvent | null>(null);
  const currentTokenId = useGameStore((s) => s.combat.currentTokenId);
  // The turn passed: the drop would no longer be held to the speed.
  useEffect(() => setRefusedMove(null), [currentTokenId]);
  useEffect(() => {
    // The correction that puts the token back names no mover; a move that counts does, and the question is over.
    const refused = (move: TokenMoveRefusedEvent) => setRefusedMove(move);
    const moved = ({ tokenId, movedBy }: TokenMovedEvent) => { if (movedBy) setRefusedMove((move) => (move?.tokenId === tokenId ? null : move)); };
    socket.onTokenMoveRefused(refused);
    socket.onTokenMoved(moved);
    return () => {
      socket.off('token.move.refused', refused);
      socket.off('token.moved', moved);
    };
  }, [socket]);
  useEffect(() => {
    const contested = (c: Contest) => setContests((list) => [...list.filter((x) => x.id !== c.id), c]);
    socket.onContestState(contested);
    return () => {
      socket.off('contest.state', contested);
    };
  }, [socket]);
  const standInChanges = useStandIns((s) => s.changes);
  // On the first join, after every rejoin and where the viewer begins or ends to stand in for a player: what was open while away is dropped (useCombatEventsSync empties the
  // store's cards, events and prompts), the server sends what is open now. Asked here, once, where the contest
  // listener is: this mounts after the page's loading, maybe after the join.
  useEffect(() => {
    if (!joinedEpoch) return;
    setContests([]);
    socket.emitReactionsRequestState();
  }, [socket, joinedEpoch, standInChanges]);
  return (
    <>
      {refusedMove && <TableNotice data-move-refused><MoveRefusedCard move={refusedMove} onClose={() => setRefusedMove(null)} /></TableNotice>}
      {offers.map((o) => <TableNotice key={o.id} data-reaction-card data-tour={COMBAT_CARD}><ReactionCard offer={o} isGm={isGm} /></TableNotice>)}
      {isGm ? <GmCombatCards socket={socket} automation={automation} /> : <CombatSavePrompts socket={socket} automation={automation} />}
      <TableCards socket={socket} isGm={isGm} campaignId={campaignId} automation={automation} />
      <TablePushPrompts userId={userId} isGm={isGm} socket={socket} />
      {isGm && <LastingOffers socket={socket} />}
      {contests.map((c) => (
        <TableNotice key={c.id} data-contest-card>
          <ContestCard contest={c} isGm={isGm} userId={userId} onDone={() => setContests((list) => list.filter((x) => x.id !== c.id))} />
        </TableNotice>
      ))}
    </>
  );
}
