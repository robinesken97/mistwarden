// Added for Mistwarden on 2026-12-23.
/**
 * The sheet tab's Actions group (sketch bogen-final): Dash, Disengage, Dodge and More as buttons; More opens the other actions as rows.
 * What is left of the turn stands in the sheet's turn line.
 * Out of a fight, or view only, the head's chevron opens a list: each action a row as the Skills have them, with the sheet's own
 * number, that opens to its rule. Shut they stand as names in one line, as in a creature's block (StandardActionParts). Hide alone
 * can be used there too, for who waits in ambush.
 */

import Unfold from '@/components/ui/Unfold';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useTableChrome } from '@/stores/tableChromeStore';
import { reachFt } from '@/components/campaign/map/grapples';
import { Fragment, useId, useState, type FC, type HTMLAttributes, type ReactNode } from 'react';
import { Ellipsis, Footprints, Hourglass } from 'lucide-react';
import { RowGroup } from '@/components/ui/Row';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { Input } from '@/components/ui/Input';
import TotalField from '@/components/ui/TotalField';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import ActionIcon from '@/components/ui/ActionIcon';
import Tooltip from '@/components/ui/Tooltip';
import { escapeWords, holdSymbol, useEscape } from '@/components/character/useEscape';
import { STOP_HIDING } from '@/components/campaign/sneaking';
import MoveButton from '@/components/character/MoveButton';
import { useBonusMoves } from '@/components/character/useBonusMoves';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { itemSymbol } from '@/utils/libraryRowContent';
import type { ActionIconName } from '@/components/campaign/map/actionIconData';
import { HeadToggle } from '@/components/character-sheets/fifth-edition/components/FeaturePointer';
import { PART_ICON } from '@/components/character-sheets/fifth-edition/components/FactList';
import { useAttackTarget } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import { chooseTargets } from '@/stores/targetStore';
import { tableRulesOf } from '@/utils/rules/tableRules';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { applyRollMode, type RollMode } from '@/utils/rollModes';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import type { socketClient } from '@/services/socket';
import type { CombatantEntry } from '@/types';
import type { TurnEconomy } from '@/types/economy';
import type { BonusAction } from '@/utils/bonusMoves';
import { activeUntil, OPTIONAL_ROWS, TURN_ROWS, type TurnRowKey } from '@/utils/turnActions';
import { cn } from '@/utils/cn';
import { typedTotal, TOTAL_WRONG } from '@/utils/typedTotal';
import { d20Floor, totalHint } from '@/components/sheet/askedRoll';
import SheetRow, { ROW_SLOT, SheetRowButton } from '../SheetRow';
import type { TabProps } from '../types';
import { useHiding } from './hiding';
import { useOwnToken } from './ownToken';
import ReadySpellChoice, { type ReadySpell } from './ReadySpellChoice';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { conditionSpeed, fifthEditionSkillBreakdown, formatModifier } from '@/utils/rules/fifthEdition';
import type { SheetCore } from '../model/core';
import { walkSpeed } from '../model/head';
import { combatActions } from '@/components/character-sheets/fifth-edition/combatActions';
import { nameSymbol } from '@/components/ui/nameSymbol';
import RuleText, { SYMBOL } from '@/components/ui/RuleText';
import { skillViews } from './rest/model';

const TRIM = '[text-box:trim-both_cap_alphabetic]';

/** A creature's block and the shut list out of a fight: each action as an inline part, its symbol and name, a short hairline between two, whole parts wrapping; the row's gist is the tooltip, under the word so it never lies on the group's head. */
export function StandardActionParts({ dim }: { dim?: boolean }) {
  return (
    <p className="parts-line text-sm">
      <span data-plain="" className="library-row-parts">
        {TURN_ROWS.map(({ key, name, meta }) => (
          <Tooltip key={key} content={`${meta}.`} side="bottom" tap className={cn('cursor-default whitespace-nowrap', dim ? 'text-ink-muted' : 'text-ink')}>
            <ActionIcon name={key as ActionIconName} size={14} className={cn(PART_ICON, 'text-ink-secondary', dim && 'opacity-[.42]')} />{name}
          </Tooltip>
        ))}
      </span>
    </p>
  );
}

/** What an action's row says: its rule in the opened row, and the sheet's own number with the word that names it. */
interface ActionSaid {
  text: ReactNode;
  value?: { symbol: ReactNode; word: string; figure: string; strong?: boolean };
  /** How real dice are thrown for it, as the server rules the same roll: the two dice it is thrown with, a d20 that counts as more. */
  throws?: { mode?: 'advantage' | 'disadvantage'; floor?: number };
}
type Said = Partial<Record<TurnRowKey, ActionSaid>>;

/** The abilities and skills a rule names, each with its symbol before it; conditions, distances and the rest as in every rules text. */
const NAMED = /\b(STR|DEX|Stealth|Perception|Investigation|Athletics|Acrobatics)\b/;
const ruleWords = (line: string, figures: Record<string, string>) => line.split(NAMED).map((word, i) => {
  if (i % 2 === 0) return <RuleText key={i} text={word} />;
  const ability = word === word.toUpperCase();
  return (
    <span key={i} className="whitespace-nowrap">
      {nameSymbol(word, { what: ability ? 'ability' : 'skill', size: 18, className: SYMBOL })}
      {ability ? <span className="font-bold tracking-[.05em]">{word}</span> : word}
      {figures[word] && <span className="text-ink"> ({figures[word]})</span>}
    </span>
  );
});

/** Each action as the print sheet words it, with the sheet's own number where it has one. */
function useActionSaid(core: SheetCore): Said {
  const campaign = useOptionalCampaign();
  const { speed } = walkSpeed(core);
  const rows = combatActions(core.data, {
    extraAttack: false, casts: false, twoWeapon: false,
    speed: speed === undefined || speed === null ? undefined : conditionSpeed(speed, core.mods.conditions),
    grappleSave: campaign?.campaign?.rules?.grapple === '2024-save',
  });
  const total = (skill: string) => formatModifier(fifthEditionSkillBreakdown(core.data, skill, core.mods.rolled).total).replace('-', '\u2212');
  const { skills } = skillViews(core);
  const ruled = applyRollMode('1d20', '', 'normal', 'FIFTH_EDITION', {
    kind: 'check', ability: 'wisdom', skill: 'perception', conditions: core.mods.conditions, exhaustion: core.data.exhaustionLevel,
    automation: campaign?.campaign?.automation, rules: campaign?.campaign?.rules, sheet: core.data, effects: core.mods.rolled, heavyLoad: core.heavy,
  }).mode;
  const throws = { ...(ruled !== 'normal' && { mode: ruled }), floor: d20Floor(core.data, { kind: 'check', ability: 'wis', skill: 'perception' }, core.mods.rolled) };
  return Object.fromEntries(rows.map(({ symbol, line, skill, feet }): [unknown, ActionSaid] => {
    // Two skills can do it and the row shows one: the opened text says both.
    const text = ruleWords(line, symbol === 'search' ? { Perception: total('perception'), Investigation: total('investigation') } : {});
    if (skill) return [symbol, { text, ...(symbol === 'search' && { throws }), value: { symbol: nameSymbol(skill, { what: 'skill', size: 18 }), word: skill[0]!.toUpperCase() + skill.slice(1), figure: total(skill), strong: ['proficient', 'expertise'].includes(skills.find((s) => s.key === skill)?.mark ?? '') } }];
    return [symbol, { text, ...(feet && { value: { symbol: <Footprints aria-hidden="true" strokeWidth={1.6} className="size-4.5" />, word: 'Speed', figure: `${feet[0]} ft` } }) }];
  }));
}

/** A number in its column as the Skills have it: what it is, then the figure. */
function ActionValue({ symbol, word, figure, strong }: NonNullable<ActionSaid['value']>) {
  return (
    <>
      <span className="flex w-24 items-center gap-1.5 text-sm text-ink-muted">{symbol}<span className={TRIM}>{word}</span></span>
      <span className={cn(TRIM, 'w-13 text-center text-base leading-5 whitespace-nowrap', strong ? 'font-bold text-brand-ink' : 'font-medium text-ink-secondary')}>{figure}</span>
    </>
  );
}
/** The same in a second line, beside a button. */
const inLine = (value: ActionSaid['value']) => value && <><span className={cn('mr-1 inline-block [&>*]:block', ICON_ON_CAPS_18)}>{value.symbol}</span>{value.word} {value.figure}</>;

const opening = (key: TurnRowKey, said: ActionSaid | undefined, openRow: TabProps['openRow']) => ({
  details: said && { text: <span className="block text-pretty">{said.text}</span> }, open: openRow.key === `action:${key}`, onToggle: () => openRow.toggle(`action:${key}`),
});

/** What can be used out of a fight, each in its action's place. */
type Usable = Partial<Record<TurnRowKey, ReactNode>>;
/** Out of a fight or view only: every action a row that opens to its rule. */
function ActionRows({ id, said, dim, usable, openRow }: { id: string; said: Said; dim: boolean; usable: Usable; openRow: TabProps['openRow'] }) {
  // Pulled up to its head and into the next one as the Skills are: the same rows. Opened, the first and the last keep an opened row's air to the heads.
  return (
    <div id={id} className="-mt-[2.25px] -mb-[1.25px] has-[>[data-open]:first-child]:mt-0 [&>[data-open]:first-child]:mt-4 [&>[data-open]:last-child]:mb-7">
      {TURN_ROWS.map(({ key, name }) => (usable[key] ? <Fragment key={key}>{usable[key]}</Fragment>
        : <SheetRow key={key} slim symbol={<ActionIcon name={key as ActionIconName} size={18} />} title={name} dim={dim} {...opening(key, said[key], openRow)}
            trailing={said[key]?.value && <ActionValue {...said[key].value} />} />))}
    </div>
  );
}

/** The buttons of the sketch; every other action is behind More. */
const FRONT = ['dash', 'disengage', 'dodge'] as const;
const isFront = (key: TurnRowKey) => (FRONT as readonly string[]).includes(key);
/** The checks Fast Hands takes as the bonus action (SRD 5.1); the check itself is rolled from the skill as any. */
const CHECKS = [
  { key: 'sleightOfHand', name: 'Sleight of Hand', symbol: <SKILL_ICONS.sleightOfHand aria-hidden="true" className="size-5" /> },
  { key: 'thievesTools', name: 'Thieves\' Tools', symbol: <SymbolGlyph src={itemSymbol('tool', { name: 'Thieves\' Tools' }).src} className="size-5" /> },
] as const;
/** The sketch's `.btn`: 44 px, radius 10, 600, a 20 px symbol 8 px before the word. */
const BUTTON = 'h-11 w-full rounded-[0.625rem] px-3 text-sm font-semibold';

/** What the player rolls with real dice for a contest (backend services/turnEconomy.ts). */
function contestTerm({ data, mods }: SheetCore): string {
  const bonus = fifthEditionSkillBreakdown(data, 'athletics', mods.rolled).total;
  return `Athletics d20 ${formatModifier(bonus)}${mods.bonusDice('skill.athletics', 'check.str', 'check.all').replace(/([+-])/g, ' $1 ')} against Athletics or Acrobatics`;
}

/** At 0 hit points the symbol steps back and the word is muted; the button's fill stays (sketch bogen-zustaende). */
const face = (icon: ReactNode, name: string, dim: boolean) => (
  <span className="flex items-center gap-2">
    <span className={cn('flex text-ink-secondary', dim && 'opacity-[.42]')}>{icon}</span>
    <span className={cn('[text-box:trim-both_cap_alphabetic]', dim && 'text-ink-muted')}>{name}</span>
  </span>
);

const Actions: FC<TabProps> = ({ props, core, openRow }) => {
  const characterId = props.character.id;
  const combatant = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.characterId === characterId) : undefined));
  const socket = useOptionalWebSocket()?.socket;
  const own = useOwnToken(characterId);
  const said = useActionSaid(core);
  const list = useId();
  const fights = combatant && socket && props.onRoll;
  // The list stands open where the page has the room: on four columns and on a phone. Three columns or one on a tablet would run
  // longer than with the names alone. Opened or shut by hand it stays so.
  const four = useMediaQuery('(min-width: 1360px)');
  const phone = useMediaQuery('(max-width: 639px)');
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? (phone || (!!props.wide && four));
  const mapId = useOptionalCampaign()?.viewedMap?.id;
  const rows = (usable: Usable = {}) => (open ? <ActionRows id={list} said={said} openRow={openRow} dim={!!core.down} usable={usable} />
    : (
      <>
        {/* A row as the last of every group: what stands under it keeps the same air. */}
        <div data-row-item=""><div className="py-3"><StandardActionParts dim={!!core.down} /></div></div>
        {usable.help}{usable.hide}
      </>
    ));
  return (
    <RowGroup title="Actions" data-sheet-actions="" data-toggled={fights || chosen === null ? undefined : ''}
      end={!fights && <HeadToggle open={open} onToggle={() => setChosen(!open)} panelId={list} label="Actions: what each one does" />}>
      {fights
        ? <Turn characterId={characterId} combatant={combatant} socket={socket} dim={!!core.down} rollMode={props.rollMode} byHand={props.realDice ? contestTerm(core) : undefined} sheet={core.data} campaignId={props.character.campaignId} said={said} openRow={openRow} />
        : own && socket && props.onRoll
          ? <Hiding key={own.tokenId} {...own} socket={socket} rollMode={props.rollMode}>{(hiding) => rows({
              hide: <HideRow hiding={hiding} dim={!!core.down} idle={inLine(said.hide?.value)} row={opening('hide', said.hide, openRow)} />,
              // Who is helped is chosen on the map.
              ...(mapId === own.mapId && { help: <HelpRow {...own} characterId={characterId} socket={socket} dim={!!core.down} row={opening('help', said.help, openRow)} /> }),
            })}</Hiding>
          : rows()}
    </RowGroup>
  );
};

const HIDE = TURN_ROWS.find((row) => row.key === 'hide')!;
const hideLine = (total: number | null, idle: ReactNode = HIDE.meta) => (total === null ? idle : <span className="text-brand-ink">Stealth {total}</span>);
const StopHiding = ({ onStop }: { onStop: () => void }) => <SheetRowButton className="w-32!" onClick={onStop}>{STOP_HIDING}</SheetRowButton>;

/** Around the whole list, since its row is another one as the list opens or shuts: the number window stays with what is typed, and goes with its token or as a fight starts. */
function Hiding({ children, ...of }: Omit<Parameters<typeof useHiding>[0], 'say'> & { children: (hiding: ReturnType<typeof useHiding>) => ReactNode }) {
  const { showToast } = useToast();
  const hiding = useHiding({ ...of, say: (problem) => showToast(problem, 'error') });
  return <>{hiding.dialog}{children(hiding)}</>;
}

/** Hide out of a fight: the roll alone, no action is counted. */
function HideRow({ hiding, dim, idle, row }: { hiding: ReturnType<typeof useHiding>; dim: boolean; idle: ReactNode; row: ReturnType<typeof opening> }) {
  return (
    <SheetRow slim {...row} symbol={<ActionIcon name="hide" size={18} />} title={HIDE.name} dim={dim} parts={[hideLine(hiding.total, idle)]} rowProps={{ 'data-turn-action': 'hide' } as HTMLAttributes<HTMLDivElement>}
      trailing={hiding.total === null ? <SheetRowButton aria-label="Use Hide" onClick={() => void hiding.roll()}>Use</SheetRowButton> : <StopHiding onStop={() => void hiding.stop()} />} />
  );
}

const HELP = TURN_ROWS.find((row) => row.key === 'help')!;
/** What Help opens on the map. */
const helpChoice = (tokenId: string, mapId: string, characterId: string) => ({
  mapId, actorTokenId: tokenId, secret: false, need: { kind: 'one' } as const, self: false,
  source: { key: `help:${tokenId}`, name: HELP.name, symbol: <ActionIcon name="help" size={20} />, sheet: characterId || tokenId },
});

/** Help with a task out of a fight: no action is counted, the ally's next ability check is rolled with advantage. */
function HelpRow({ tokenId, mapId, characterId, socket, dim, row }: { tokenId: string; mapId: string; characterId: string; socket: typeof socketClient; dim: boolean; row: ReturnType<typeof opening> }) {
  const { showToast } = useToast();
  const choose = () => chooseTargets({
    ...helpChoice(tokenId, mapId, characterId), reachFt: null, words: { line: 'Choose who you help.', done: '' }, without: null,
    send: async ([ally]) => {
      const answer = await socket.takeStandardAction({ tokenId, action: 'help', help: 'check', targetTokenId: ally });
      if (!answer.ok) return { ok: false, error: answer.error };
      const helped = useGameStore.getState().tokens[ally];
      showToast(answer.warning ?? `${helped ? tokenDisplayName(helped) : 'Your ally'} rolls two d20 on the next ability check, the higher counts.`, answer.warning ? 'info' : 'success');
      return { ok: true, eventIds: [] };
    },
  });
  return (
    <SheetRow slim {...row} symbol={<ActionIcon name="help" size={18} />} title={HELP.name} dim={dim} parts={['Help somebody with a task.']} rowProps={{ 'data-turn-action': 'help' } as HTMLAttributes<HTMLDivElement>}
      trailing={<SheetRowButton aria-label="Use Help" onClick={choose}>Use</SheetRowButton>} />
  );
}

/** The optional actions wear the symbol of the action nearest to them. */
const OPTIONAL_ICONS: Partial<Record<TurnRowKey, ActionIconName>> = { disarm: 'grapple', overrun: 'dash', mark: 'search' };
const actionIcon = (key: TurnRowKey): ActionIconName => OPTIONAL_ICONS[key] ?? (key as ActionIconName);

/** `dim`: at 0 hit points the buttons and rows step back with the attacks; they stay pressable. */
function Turn({ characterId, combatant, socket, dim = false, rollMode, byHand, sheet, campaignId, said: rules, openRow }: { /** The rows' numbers and rules; a creature's block has none. */ said?: Said; openRow?: TabProps['openRow']; byHand?: string | undefined; /** Its spells can be readied; none for a creature's block. */ sheet?: FifthEditionCharacterData; campaignId?: string | null; characterId: string; combatant: CombatantEntry; socket: typeof socketClient; dim?: boolean; rollMode?: RollMode }) {
  const campaign = useOptionalCampaign();
  const mode = campaign?.campaign?.automation?.standardActions ?? 'suggest';
  const previewing = useTableChrome((s) => s.playerPreview);
  const isGm = campaign?.userRole === 'GM' && !previewing;
  // A creature has no character (''): its effects and its Dodging stand on its token.
  const effects = useEffectsOfToken({ id: combatant.tokenId, characterId });
  const dodging = effects.find((e) => e.effect.name === 'Dodging' && !e.pending);
  const target = useAttackTarget(characterId);
  const { showToast } = useToast();
  const escape = useEscape(combatant.tokenId, ({ text, refused, free }) => showToast(text, refused ? 'error' : free ? 'success' : 'info'));
  const [asking, setAsking] = useState<'ready' | 'shove' | null>(null);
  const table = tableRulesOf(campaign?.campaign?.rules);
  const optional = OPTIONAL_ROWS.filter((row) => table[row.rule]);
  // Real dice in By hand: nothing is rolled here, the action is marked and the DM judges. Else the contest card asks the typed roll.
  const marksOnly = !!byHand && mode === 'manual';
  const [trigger, setTrigger] = useState('');
  const [spell, setSpell] = useState<ReadySpell | null>(null);
  const { casting } = combatant.economy ?? {};
  const [more, setMore] = useState<boolean | null>(null);

  const tokenId = combatant.tokenId;
  const economy: TurnEconomy = combatant.economy ?? { action: false, bonus: false, reaction: false, movementFt: 0 };
  const turn = useBonusMoves({ characterId, tokenId, economy, socket, say: (problem) => showToast(problem, 'error') });
  const hiding = useHiding({ tokenId, mapId: combatant.mapId, socket, rollMode, say: (problem) => showToast(problem, 'error') });
  const said = (answer: { ok: boolean; error?: string; warning?: string }) => { if (!answer.ok) showToast(answer.error ?? 'The server refused it', 'error'); else if (answer.warning) showToast(answer.warning, 'info'); };
  // The action first, then the roll: one the server refuses rolls nothing. A roll refused gives back the slot this press marked.
  const take = async (action: BonusAction, bonus: boolean) => {
    const slot = bonus ? 'bonus' : 'action';
    const before = economy[slot];
    const after = await turn.take(action, bonus);
    if (after && action === 'hide' && !await hiding.roll() && !before && after[slot]) said(await socket.setEconomy({ tokenId, patch: { [slot]: false } }));
  };
  // What this turn's Search came to, or that the DM was told of it: forgotten as the action comes back.
  const [searchText, setSearchText] = useState('');
  const [searched, setSearched] = useState<number | 'asked' | null>(null);
  if (searched !== null && !economy.action) setSearched(null);
  /** The server rolls Search only where it plays the actions itself and the dice are its own. */
  const asksDm = !isGm && (mode === 'suggest' || (mode === 'auto' && !!byHand && !searchText));
  /** Where the server plays the actions itself, real dice go beside the button. */
  const typesSearch = mode === 'auto';
  const tableDice = typesSearch && !isGm && campaign?.campaign?.automation?.dice === 'table';
  const searchTotal = searchText ? typedTotal(searchText) : undefined;
  const search = async () => {
    if (searchTotal === null || (tableDice && searchTotal === undefined)) return;
    const answer = await socket.takeStandardAction({ tokenId, action: 'search', ...(typesSearch && searchTotal !== undefined && { typed: { total: searchTotal } }) });
    said(answer);
    if (answer.ok) setSearchText('');
    if (answer.ok && mode !== 'manual') setSearched(answer.search?.total ?? 'asked');
  };
  const searchLine = searched === 'asked' ? 'The DM was told.' : <span className="text-brand-ink">Perception {searched}</span>;
  // In By hand the server never marks the slot, so a used action does not lock the buttons there.
  const actionGone = economy.action && mode !== 'manual';

  // Help names whom it helps where the map shows them: who first, then the enemy it is against, or a task.
  const help = () => {
    const take = (of?: { help: 'attack' | 'check'; targetTokenId: string; allyTokenId?: string }) => socket.takeStandardAction({ tokenId, action: 'help', ...of });
    if (campaign?.viewedMap?.id !== combatant.mapId) return void take().then(said);
    const choice = helpChoice(tokenId, combatant.mapId, characterId);
    chooseTargets({
      ...choice, reachFt: null, words: { line: 'Choose who you help.', done: '' }, without: () => void take().then(said),
      send: async ([ally]) => {
        const helped = useGameStore.getState().tokens[ally];
        chooseTargets({
          ...choice, reachFt: { near: 5 }, words: { line: `Choose ${helped ? `${tokenDisplayName(helped)}'s` : 'your ally\'s'} enemy, or a task.`, done: '' }, withoutWord: 'A task',
          without: () => void take({ help: 'check', targetTokenId: ally }).then(said),
          send: async ([enemy]) => {
            if (enemy === ally) return { ok: false, error: 'Choose an enemy.', unsent: true };
            const answer = await take({ help: 'attack', targetTokenId: enemy, allyTokenId: ally });
            return answer.ok ? { ok: true, eventIds: [] } : { ok: false, error: answer.error ?? 'The server refused it' };
          },
        }, true);
        return { ok: true, eventIds: [] };
      },
    });
  };

  const use = (key: TurnRowKey, extra: { trigger?: string; shove?: 'prone' | 'push' | 'aside'; spell?: ReadySpell } = {}) => {
    if (key === 'help') return help();
    if (key === 'search') return void search();
    if (marksOnly && (key === 'grapple' || key === 'shove')) return void socket.setEconomy({ tokenId, patch: { action: true } }).then(said);
    if (key === 'grapple' || key === 'shove' || key === 'disarm' || key === 'overrun' || key === 'climb' || key === 'mark') {
      // The creature is chosen on the map as an attack's is; with another map shown it is the one selected.
      const onMap = campaign?.viewedMap?.id === combatant.mapId;
      if (!onMap && (!target?.tokenId || target.tokenId === tokenId)) { showToast('Select the creature on the map first.', 'info'); return; }
      if (key === 'shove' && !extra.shove) { setAsking(asking === 'shove' ? null : 'shove'); return; }
      setAsking(null);
      // An overrun is the bonus action too, once the action is gone.
      const contest = (targetTokenId: string) => (key === 'mark'
        ? socket.takeStandardAction({ tokenId, action: 'mark', targetTokenId })
        : socket.startContest({ tokenId, targetTokenId, mapId: combatant.mapId, kind: key, ...(extra.shove && { shove: extra.shove }), ...(key === 'overrun' && actionGone && { slot: 'bonus' as const }) }));
      const named = [...TURN_ROWS, ...OPTIONAL_ROWS].find((row) => row.key === key)!.name;
      const icon = actionIcon(key);
      if (!onMap) return void contest(target!.tokenId!).then(said);
      const own = useGameStore.getState().tokens[tokenId];
      chooseTargets({
        mapId: combatant.mapId, actorTokenId: tokenId, secret: false, need: { kind: 'one' }, self: false, without: null,
        source: { key: `${key}:${extra.shove ?? ''}:${tokenId}`, name: named, symbol: <ActionIcon name={icon} size={20} />, sheet: characterId || tokenId },
        reachFt: { near: own ? reachFt(own) : 5 },
        send: async ([chosen]) => {
          const answer = await contest(chosen);
          if (!answer.ok) return { ok: false, error: answer.error ?? 'The server refused it' };
          said(answer);
          return { ok: true, eventIds: [] };
        },
      });
      return;
    }
    if (key === 'ready' && !extra.trigger) { setAsking(asking === 'ready' ? null : 'ready'); return; }
    setAsking(null);
    // Those that may be a bonus action too go through the one guard that way has.
    if (key === 'dash' || key === 'disengage' || key === 'hide' || key === 'dodge' || key === 'useObject') { void take(key, false); return; }
    void socket.takeStandardAction({ tokenId, action: key, ...(extra.trigger && { trigger: extra.trigger }), ...(extra.spell && { spell: extra.spell, endsConcentration: true as const }) }).then(said);
  };
  // Active taken back: the flag cleared, Dodging ended.
  const undo = (key: TurnRowKey) => {
    if (key === 'dash') void turn.undo('dash', { dashed: false });
    else if (key === 'disengage') void turn.undo('disengage', { disengaged: false });
    else if (key === 'ready') void socket.setEconomy({ tokenId, patch: { readied: null } }).then(said);
    // With the Dodge on record the server ends Dodging and gives back what it took.
    else if (key === 'dodge' && economy.taken?.some((t) => t.action === 'dodge')) void turn.undo('dodge', {});
    else if (key === 'dodge' && dodging?.canEnd) socket.emitEffectEnd(dodging.id);
  };

  /** One action's button: `label` its face in the grid, none in a row (where it says Use, Active or Fire). */
  const button = (key: TurnRowKey, name: string, label?: ReactNode): ReactNode => {
    const until = activeUntil(key, economy, !!dodging);
    const spent = key === 'mark' ? false : key === 'overrun' ? actionGone && economy.bonus : actionGone;
    const gone = spent || (key === 'ready' && economy.reaction) || (key === 'disengage' && !!until);
    if (key === 'hide' && hiding.total !== null) return <StopHiding onStop={() => void hiding.stop()} />;
    const way = key === 'dash' || key === 'disengage' || key === 'hide' || key === 'dodge' || key === 'useObject' ? key : null;
    const move = way ? turn.moves[way] : undefined;
    const bonusOff = way && move ? turn.why(way) : undefined;
    const back = until && (key === 'dash' || key === 'disengage') ? () => undo(key) : undefined;
    const byBonus = !!back && !!move && turn.byBonus(key as 'dash' | 'disengage');
    const look = label ? BUTTON : cn(ROW_SLOT, 'px-0 text-sm');
    const active = cn(look, 'bg-fill-on! text-brand-ink!');
    // The DM says the trigger happened: the player gets the reaction card (ready.fire).
    if (key === 'ready' && until && isGm && !economy.readied?.released) return <Button variant="soft-accent" aria-label={`Fire ${combatant.name}'s readied action`} onClick={() => void socket.fireReady(tokenId).then(said)} className={look}>Fire</Button>;
    // Two ways and one of them open: the menu. Else what is taken reads Active and a press takes it back.
    if (way && move && (!until || (key !== 'dodge' && (!gone || !bonusOff)))) {
      return <MoveButton name={name} move={move} actionOff={gone} bonusOff={bonusOff} back={back && { word: 'Take back', run: back }} onTake={(bonus) => void take(way, bonus)} className={until && label ? active : look} display={label} />;
    }
    if (until) {
      return (
        <Button variant="soft" aria-pressed="true" title={until} aria-label={`${name}${byBonus ? ' as a bonus action' : ''} is active. Take it back`} onClick={() => undo(key)}
          disabled={key === 'dodge' && !dodging?.canEnd} className={active}>{label ?? 'Active'}</Button>
      );
    }
    const asks = key === 'search' && asksDm;
    return (
      <Button variant="soft" aria-label={asks ? 'Search: ask the DM' : `Use ${name}`} aria-expanded={key === 'ready' || (key === 'shove' && !marksOnly) ? asking === key : undefined}
        disabled={gone || (key === 'search' && (searchTotal === null || (tableDice && searchTotal === undefined)))} onClick={() => use(key)} className={asks ? 'px-3 text-sm' : look}>{label ?? (asks ? 'Ask the DM' : 'Use')}</Button>
    );
  };

  const rest = [...TURN_ROWS.filter((row) => !isFront(row.key)), ...optional];
  const checks = CHECKS.filter((c) => turn.gives.has(c.key));
  // An action in force behind More is shown without a press.
  const open = more ?? (hiding.total !== null || rest.some((row) => activeUntil(row.key, economy, false)));
  return (
    <div data-turn-actions="">
      {hiding.dialog}{escape.dialog}
      <div className="grid grid-cols-2 gap-2">
        {effects.filter(escape.can).map((view) => (
          <div key={view.id} className="col-span-2" data-turn-action="escape">
            <Button variant="soft" disabled={actionGone || escape.pending} onClick={() => escape.escape(view)} className={BUTTON}>{face(holdSymbol(view), escapeWords(view), dim)}</Button>
          </div>
        ))}
        {casting && (
          <div className="col-span-2" data-turn-action="casting">
            <SheetRow symbol={<Hourglass aria-hidden="true" className="size-5" />} title={`Casting ${casting.spell.name}`} dim={dim}
              parts={[casting.done >= casting.rounds ? <span className="text-brand-ink">Done, cast it now</span> : `${casting.done} of ${casting.rounds} turns`]}
              trailing={(
                <span className="flex gap-2">
                  {casting.done < casting.rounds && <SheetRowButton aria-label={`Go on casting ${casting.spell.name}`} disabled={actionGone} onClick={() => void socket.takeStandardAction({ tokenId, action: 'castOn' }).then(said)}>Go on</SheetRowButton>}
                  <SheetRowButton aria-label={`Stop casting ${casting.spell.name}`} onClick={() => void socket.setEconomy({ tokenId, patch: { casting: null } }).then(said)}>Stop</SheetRowButton>
                </span>
              )} />
          </div>
        )}
        {FRONT.map((key) => {
          const name = TURN_ROWS.find((row) => row.key === key)!.name;
          return <div key={key} data-turn-action={key}>{button(key, name, face(<ActionIcon name={key as ActionIconName} size={20} />, name, dim))}</div>;
        })}
        {/* Open, it wears the opened row's lighter surface and lilac edge. */}
        <Button variant="soft" aria-expanded={open} onClick={() => setMore(!open)} className={cn(BUTTON, open && 'bg-hover! shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand-ink)_50%,transparent)]')}>
          {face(<Ellipsis aria-hidden="true" className="size-5" />, 'More', dim)}
        </Button>
      </div>
      {/* The 12 px over the first row stand inside, so they open and close with it. */}
      <Unfold open={open}>
      <div className="pt-3">
      {rest.map(({ key, name, meta }) => {
        const until = activeUntil(key, economy, false);
        return (
          // Each row under a hairline, the first too: the buttons are no group head. The last gives its air to the next head.
          <div key={key} data-turn-action={key} className="border-t border-hairline last:[&_.row]:pb-0!">
            <SheetRow symbol={<ActionIcon name={actionIcon(key)} size={20} />} title={name} dim={dim} {...(openRow && opening(key, rules?.[key], openRow))}
              parts={[until ? <span className="text-brand-ink">{until}</span> : key === 'hide' ? hideLine(hiding.total, inLine(rules?.hide?.value)) : key === 'search' && searched !== null ? searchLine : byHand && (key === 'grapple' || key === 'shove') ? byHand : inLine(rules?.[key]?.value) ?? meta]}
              trailing={key === 'search' && typesSearch && !actionGone ? <span className="flex items-center gap-2"><span className="w-18"><TotalField label="Total of Search" value={searchText} onChange={setSearchText} onEnter={() => void search()} invalid={searchTotal === null} /></span>{button(key, name)}</span> : button(key, name)} />
            {key === 'search' && typesSearch && !actionGone && <Hint className="pb-3 pl-13">{searchTotal === null ? TOTAL_WRONG : totalHint(rules?.search?.throws?.mode, { floor: rules?.search?.throws?.floor, byHand: tableDice || !!byHand, noBonus: !rules?.search?.value })}</Hint>}
            {asking === 'ready' && key === 'ready' && (
              <form className="flex flex-col gap-3 pb-3 pl-13" onSubmit={(e) => { e.preventDefault(); if (trigger.trim()) use('ready', { trigger: trigger.trim(), ...(spell && { spell }) }); }}>
                <span className="flex gap-3">
                  <Input aria-label="Trigger" placeholder="When the door opens" maxLength={200} value={trigger} onChange={(e) => setTrigger(e.target.value)} className="min-h-11 min-w-0 flex-1" autoFocus />
                  <SheetRowButton type="submit" disabled={!trigger.trim()} aria-label="Ready the action with this trigger">Ready</SheetRowButton>
                </span>
                {sheet && <ReadySpellChoice sheet={sheet} campaignId={campaignId ?? null} value={spell} onChange={setSpell} />}
              </form>
            )}
            {asking === 'shove' && key === 'shove' && (
              <div className="grid grid-cols-2 gap-2 pb-3 pl-13">
                {table.shoveAside && <Button variant="soft" className="col-span-2" onClick={() => use('shove', { shove: 'aside' })} aria-label={`Shove ${target?.name ?? 'the target'} aside`}>Aside 5 ft</Button>}
                <Button variant="soft" onClick={() => use('shove', { shove: 'prone' })} aria-label={`Shove ${target?.name ?? 'the target'} prone`}>Prone</Button>
                <Button variant="soft" onClick={() => use('shove', { shove: 'push' })} aria-label={`Shove ${target?.name ?? 'the target'} 5 feet away`}>Push 5 ft</Button>
              </div>
            )}
          </div>
        );
      })}
      {checks.map((c) => (
        <div key={c.key} data-turn-action={c.key} className="border-t border-hairline last:[&_.row]:pb-0!">
          <SheetRow symbol={c.symbol} title={c.name} dim={dim} mark="bonus" parts={['Then roll the check.']}
            trailing={<SheetRowButton aria-label={`Use ${c.name}`} disabled={economy.bonus && mode !== 'manual'} onClick={() => void socket.takeStandardAction({ tokenId, action: c.key, slot: 'bonus' }).then(said)}>Use</SheetRowButton>} />
        </div>
      ))}
      </div>
      </Unfold>
    </div>
  );
}

/** The same buttons under a creature's block. */
export { Turn as TurnActions };
export default Actions;
