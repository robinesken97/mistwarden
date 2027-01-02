// Added for Mistwarden on 2026-12-25.
// A 5E creature's block in the sheet's look: the sheet's own head, the turn line during a fight and three tabs.
// The GM's alone (StatBlockCards).

import { VALUE_WORD } from '@/components/ui/AbilityWord';
import { useState, type HTMLAttributes, type ReactNode } from 'react';
import { FormPages, FormState } from '@/components/sheet/states/FormSwitch';
import { creatureNameOf, sourceNameOf } from '@/utils/effectView';
import { roundsInWords } from '@/utils/spells';
import { Footprints, Info, ScrollText, Shield, Sparkles, Undo2, Zap } from 'lucide-react';
import type { GameSystem, NpcStatBlock, Token } from '@/types';
import { useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { cn } from '@/utils/cn';
import { movementRule } from '@/utils/movementCost';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { ABILITY_LABELS, abilityModifier, formatModifier } from '@/utils/rules/fifthEdition';
import Button from '@/components/ui/Button';
import ActionIcon from '@/components/ui/ActionIcon';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { sheetTabPanel } from '@/components/character-sheets/SheetTabs';
import { RollPartsTip } from '@/components/character-sheets/RollPartsTip';
import { usePartsTipByHand } from '@/components/character-sheets/useRollPartsTip';
import { workingsAttribute } from '@/components/character-sheets/RollWorkings';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import HeadName from '@/components/sheet-head/HeadName';
import HeadHitPoints from '@/components/sheet-head/HeadHitPoints';
import HeadFacts, { type HeadFact } from '@/components/sheet-head/HeadFacts';
import HeadAbilities from '@/components/sheet-head/HeadAbilities';
import PressedTabs from '@/components/sheet-head/PressedTabs';
import HeadTurn from '@/components/sheet-head/HeadTurn';
import { StandardActionParts, TurnActions } from '@/components/sheet/tab-sheet/Actions';
import { turnMovement, type Turn } from '@/components/sheet-head/turnState';
import type { FlatMenuItem, MenuCommand } from '@/components/ui/menu';
import type socketClient from '@/services/socket';
import { npcSpeedOf } from '@/utils/rules/effects/npcStat';
import { STEP_ICON, useMoveMenu } from '@/components/campaign/tokenCard/moveModes';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import PortraitHead, { usePortrait } from '@/components/campaign/TokenPortrait';
import ConditionsSection from '@/components/campaign/tokenCard/ConditionsSection';
import EffectsSection from '@/components/campaign/tokenCard/EffectsSection';
import { proficiencyWorkings, rolledRows } from '@/components/campaign/npc-stat-blocks/statBlockProficiency';
import { useCreatureParts } from '../creatureParts';
import { CreatureFoot } from './CreatureBar';
import { runningAttacks } from './runningSpell';
import { useCreatureAim } from './useCreatureAim';
import BlockTab from './BlockTab';
import SpellGroups from './SpellGroups';
import InfoTab from './InfoTab';
import { useLibraryCreature } from './useLibraryCreature';
import { ABILITY_OF, immuneTypes, initiativeBonus, speedFacts, typeParts } from './model';

type Tab = 'block' | 'effects' | 'info';

interface Props {
  token: Token;
  statBlock: NpcStatBlock;
  gameSystem: GameSystem | null;
  onRoll: (expression: string, purpose: string) => void;
  /** Pin and Close, at the name's end. */
  buttons?: ReactNode;
  /** "Square 3, 4", where another open card has the same name. */
  square?: string;
  /** Opens "Apply effect", which the cards hold: it outlives this block folding. */
  onApply: () => void;
  /** What the head is dragged by; a phone's sheet has none, and scrolls as one. */
  grip?: HTMLAttributes<HTMLDivElement>;
}

const ICON = 'size-3.5';
export const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

/** A figure as it is read, with the real minus the sheet writes; the roll keeps the hyphen. */
const shown = (figure: string) => figure.replace('-', '\u2212');

/** The head's first facts: AC, where the block has a number for it, and each speed. */
export const acAndSpeedFacts = (statBlock: NpcStatBlock): HeadFact[] => [
  ...(statBlock.ac != null ? [{ id: 'ac', figure: statBlock.ac, word: 'AC', icon: <Shield className={ICON} aria-hidden="true" /> }] : []),
  ...speedFacts(statBlock.speed).map(({ kind, word, feet }) => ({
    id: kind, figure: feet, word,
    icon: kind === 'walk' || kind === 'burrow' ? <Footprints className={ICON} aria-hidden="true" /> : <ActionIcon name={kind} size={16} className="shrink-0" />,
  })),
];

/** This creature's turn line while a fight runs, and what a press on a field offers. */
function CreatureTurn({ token }: { token: Token }) {
  const combatant = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.tokenId === token.id) : undefined));
  const counted = movementRule(useOptionalCampaign()?.campaign?.automation) === 'auto';
  const socket = useOptionalWebSocket()?.socket;
  const { showToast } = useToast();
  const set = (patch: Parameters<typeof socketClient.setEconomy>[0]['patch']) => void socket!.setEconomy({ tokenId: token.id, patch }).then((answer) => { if (!answer.ok) showToast(answer.error ?? 'The server refused it', 'error'); });
  const ways = useMoveMenu(token, combatant?.economy?.moving, (mode) => !!npcSpeedOf(token.statBlock?.speed, mode), set, token.statBlock?.abilities?.str);
  if (!combatant) return null;
  const economy = combatant.economy ?? { action: false, bonus: false, reaction: false, movementFt: 0 };
  const left = (spent: boolean) => ({ left: spent ? 0 : 1 });
  const turn: Turn = {
    action: left(economy.action), bonus: left(economy.bonus), reaction: left(economy.reaction),
    ...(counted && { movement: turnMovement(economy.budgetFt, economy.movementFt) }),
  };
  const command = (id: string, label: string, run: () => void, icon?: MenuCommand['icon']): FlatMenuItem => ({ kind: 'command', id, label, run, icon });
  const menu = socket && ((slot: 'action' | 'bonus' | 'reaction' | 'movement'): FlatMenuItem[] => {
    if (slot === 'movement') {
      const moved = economy.movementFt;
      return [command('use', 'Use 5 ft', () => set({ movementFt: moved + 5 }), STEP_ICON), ...(moved > 0 ? [command('undo', 'Undo last', () => set({ movementFt: Math.max(0, moved - 5) }), Undo2)] : []), ...ways];
    }
    return [economy[slot] ? command('undo', 'Undo last', () => set({ [slot]: false })) : command('use', 'Use', () => set({ [slot]: true }))];
  });
  return <HeadTurn turn={turn} menu={menu} creature />;
}

/** The sheet's own switch and state line on a turned creature's head: "Poisonous Snake | Bandit", who cast it and what ends it. */
function TurnedForm({ token, turned, onOwnPage, onPage }: { token: Token; turned: NonNullable<Token['turned']>; onOwnPage: boolean; onPage: (own: boolean) => void }) {
  const effect = useEffectsOfToken(token).find((view) => view.id === turned.effectId);
  const tokens = useGameStore((s) => s.tokens);
  const name = tokenDisplayName(token);
  const figures = (hp: Token['hp']) => (hp ? `${hp.current} / ${hp.max}` : '0 / 0');
  const rounds = effect?.remainingRounds;
  return (
    <div className="@container pb-[0.15625rem]">
      {turned.was.statBlock && (
        <FormPages ring={<span aria-hidden="true" className="flex shrink-0"><TokenSymbolAvatar token={{ ...token, statBlock: turned.was.statBlock }} type={token.type} disposition={token.disposition} className="size-6 text-xs [&>:empty]:size-3.5" /></span>} onOwnPage={onOwnPage} onPage={onPage} className="mt-[0.5875rem]"
          form={{ name: turned.name, hp: figures(token.hp) }} own={{ name, hp: figures(turned.was.hp) }} />
      )}
      <div className="mt-3">
        <FormState form={turned.was.statBlock ? undefined : turned.name} source={turned.source.name}
          caster={effect && sourceNameOf(effect, token.id, (id) => creatureNameOf(tokens, id))} self={effect?.sourceTokenId === token.id}
          timeLeft={turned.permanent || rounds == null ? undefined : `${roundsInWords(rounds)} left`} permanent={turned.permanent} concentration={effect?.concentration} />
      </div>
    </div>
  );
}

export default function CreatureSheet({ token, statBlock: current, gameSystem, onRoll, buttons, square, onApply, grip }: Props) {
  const [tab, setTab] = useState<Tab>('block');
  // A creature a spell turned: its own block is a view beside the form's, to read (the GM alone is sent what it was).
  const [ownPage, setOwnPage] = useState<string | null>(null);
  const turned = token.turned;
  const onOwnPage = !!turned?.was.statBlock && ownPage === turned.effectId;
  const statBlock = (onOwnPage && turned.was.statBlock) || current;
  // Temporary hit points stay with the creature in either block.
  const shownToken = onOwnPage ? { ...token, ...turned.was, statBlock, hp: turned.was.hp && { ...turned.was.hp, temp: token.hp?.temp ?? turned.was.hp.temp } } : token;
  /** Only the block it has now is rolled from. */
  const pressed = <T,>(props: T): T | undefined => (onOwnPage ? undefined : props);
  const counted = useCreatureParts(token, gameSystem);
  // What is counted belongs to the creature as it is now.
  const creature = onOwnPage ? undefined : counted;
  const aim = useCreatureAim(token.id);
  const effects = useEffectsOfToken(token);
  const socket = useOptionalWebSocket()?.socket;
  const mapId = useGameStore((s) => s.tokensMapId);
  const combatant = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.tokenId === token.id) : undefined));
  const { ref: panel, more } = useScrollMore<HTMLDivElement>(undefined, 'y');

  const { tip, props: tipProps } = usePartsTipByHand();

  const name = tokenDisplayName(token);
  // The picture the map draws for the block shown (a turned creature's own page: its own), else the library creature's, which the DM alone is shown.
  const library = useLibraryCreature(shownToken.imageUrl ? undefined : shownToken);
  const [picture, pictureFailed] = usePortrait(shownToken.imageUrl || library?.imageUrl);
  const id = `creature-${token.id}`;
  const bonus = initiativeBonus(statBlock);
  const facts = acAndSpeedFacts(statBlock);
  const rolled = combatant?.initiative;
  facts.push({
    id: 'init', figure: rolled ?? shown(formatModifier(bonus)), word: facts.length > 2 ? 'Init.' : 'Initiative', icon: <Zap className={ICON} aria-hidden="true" />,
    buttonProps: pressed({ onClick: () => onRoll(`1d20${formatModifier(bonus)}`, 'Initiative') }),
  });

  const scores = statBlock.abilities;
  const abilities = scores && ABILITY_KEYS.map((key) => {
    const modifier = formatModifier(abilityModifier(scores[key] ?? 10));
    return {
      ability: ABILITY_OF[key], modifier: shown(modifier), score: scores[key] ?? 10,
      buttonProps: pressed({ 'aria-label': `${ABILITY_LABELS[key]} ${modifier}`, onClick: () => onRoll(`1d20${modifier}`, `${ABILITY_LABELS[key]} Check`) }),
    };
  });
  const saves = scores && rolledRows(statBlock, 'saves').map((row) => {
    const figure = formatModifier(row.bonus);
    return {
      ability: ABILITY_OF[row.ability!], bonus: shown(figure), proficient: row.level !== 'none',
      buttonProps: pressed({
        'aria-label': `${row.key.toUpperCase()} save ${figure}`, title: undefined,
        'data-roll-parts': workingsAttribute(proficiencyWorkings(statBlock, 'saves', row)),
        onClick: () => onRoll(`1d20${figure}`, `${ABILITY_LABELS[row.ability!]} Saving Throw`),
      }),
    };
  });

  const slot = { token, gmView: true, interactive: !!socket, docked: false };
  const hp = shownToken.hp;
  const badge = effects.length + (token.conditions?.length ?? 0);
  const tabs = [
    { id: 'block' as const, label: 'Block', icon: ScrollText },
    { id: 'effects' as const, label: 'Effects', icon: Sparkles, ...(badge > 0 && { badge }) },
    { id: 'info' as const, label: 'Info', icon: Info },
  ];
  const max = hp?.max ?? statBlock.hpMax;
  const type = [...typeParts(statBlock), ...(square ? [square] : [])];
  const immune = immuneTypes(statBlock.damageImmunities);

  return (
    <div
      data-creature-sheet=""
      className={cn('flex min-h-0 flex-col rounded-[inherit] select-text', !!grip && 'overflow-y-auto overscroll-contain')}
      {...tipProps}
    >
      <div {...grip} title={grip ? 'Drag to move' : undefined} className={cn('shrink-0 px-4', picture ? 'rounded-[inherit] pt-4' : 'pt-3', grip && 'cursor-grab touch-none select-none active:cursor-grabbing', !combatant && 'pb-1')}>
        {picture ? (
          <PortraitHead src={picture} name={name} token={token} gmView onFail={pictureFailed} buttons={buttons}>
            <HeadName creature name={name} type={type} />
          </PortraitHead>
        ) : (
          <HeadName
            creature
            name={name}
            type={type}
            leading={<TokenSymbolAvatar token={shownToken} type={token.type} disposition={token.disposition} className="size-10 bg-transparent! shadow-none! [&>:empty]:size-5!" />}
            buttons={buttons}
          />
        )}
        {turned && <TurnedForm token={token} turned={turned} onOwnPage={onOwnPage} onPage={(own) => setOwnPage(own ? turned.effectId : null)} />}
        {max != null && (
          <HeadHitPoints
            current={hp?.current ?? max}
            max={max}
            temp={hp?.temp}
            // shortcut: from three types on they stand in Senses and defences alone.
            right={immune.length > 0 && immune.length < 3 && immune.map((type) => (
              <span key={type} title={`Immune to ${type} damage.`} className={cn('flex items-center gap-1.5 text-sm', VALUE_WORD)}>
                <DamageTypeIcon type={type} size={16} />Immune
              </span>
            ))}
          />
        )}
        <HeadFacts facts={facts} />
        {abilities && <HeadAbilities creature abilities={abilities} saves={saves} />}
        <CreatureTurn token={token} />
      </div>
      <PressedTabs id={id} tabs={tabs} active={tab} onSelect={setTab} label={`${name} stat block`} />
      <div ref={panel} {...sheetTabPanel(id, tab)} className={cn('flex-1 px-4 pb-4', grip && cn('min-h-48 overflow-y-auto overscroll-contain', scrollFade(more, { axis: 'y' })))}>
        {tab === 'block' && (
          <BlockTab source={token.id} statBlock={statBlock} creature={creature} onRoll={onOwnPage ? undefined : onRoll} aim={onOwnPage ? null : aim} running={onOwnPage ? [] : runningAttacks(effects, creature?.casting ?? [], statBlock)}
            spells={!!(creature?.casting.length || creature?.unread) && <SpellGroups tokenId={token.id} statBlock={statBlock} creature={creature} onRoll={onRoll} />}
            // As the character sheet: buttons in a fight, else the one line to read.
            standard={!onOwnPage && combatant && socket ? <TurnActions characterId={token.characterId ?? ''} combatant={combatant} socket={socket} /> : <StandardActionParts />}
            standardNote={onOwnPage || combatant ? undefined : 'Add it under Initiative to use Dash, Dodge and so on.'} />
        )}
        {tab === 'info' && <InfoTab token={shownToken} statBlock={statBlock} />}
        {tab === 'effects' && (
          <>
            <ConditionsSection {...slot} stands />
            <EffectsSection
              {...slot}
              effects={effects}
              escapes
              onEnd={(effectId) => socket?.emitEffectEnd(effectId)}
              onAccept={(effectId) => socket?.emitEffectAccept(effectId)}
              onHide={(effectId, hidden) => socket?.emitEffectHide(effectId, hidden)}
              onEndConcentration={mapId ? () => socket?.updateCreature({ mapId, tokenId: token.id, concentration: { end: true } }) : undefined}
            />
            {badge === 0 && !token.creatureState?.concentration && <p className="pt-6 text-center text-sm text-ink-muted">No effects or conditions.</p>}
            <Button variant="secondary" className="mt-4 w-full" onClick={onApply}>Apply effect</Button>
          </>
        )}
      </div>
      <CreatureFoot tokenId={token.id} />
      {tip && <RollPartsTip anchor={tip.el} workings={tip.workings} />}
    </div>
  );
}
