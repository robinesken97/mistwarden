// Added for Mistwarden on 2026-12-14 (p10 trig-item).
// ============================================
// The DM's trigger cards (mock trig-item 10 to 14): a creature stepped on a
// trigger (`trigger.fired`, backend services/areaTriggers.ts), so the DM is
// asked, in the table notices' place (TableNotice), as a reaction is:
// - the card: who in the accent, the trigger in bold, the spell it holds as a
//   library row (its dice with the type's symbol, the save) with a Hidden
//   pill while the players were not sent it, Resolve and Skip, and the
//   Attack and damage tile that decides what Resolve does;
// - after Resolve, its outcome (`area.damage`, `when: 'trigger'`) as a feed
//   line: taken (auto), to apply (suggest: Apply deals it with its type) or
//   the dice and DC to roll by hand (manual); a once-only trigger says it is
//   gone. Then Done.
// - a trap that attacks, deals two kinds of damage, drops a creature or gives a
//   condition whatever the save says (services/trapAttacks.ts) lists them: a row
//   per attack roll or damage, each with its own Apply, the condition as a chip.
// The server sends the open cards again with the map's `areas:request`, so
// they are kept by id; a card the server no longer holds goes when answered.
// ============================================

import { HiddenMark } from '@/components/ui/HiddenMark';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useOptionalWebSocket, useWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import type { AreaDamageEvent, TriggerFiredEvent, TriggerResolvedEvent } from '@/types/areas';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import { Bomb, Crosshair } from 'lucide-react';
import PromptCard from '@/components/ui/PromptCard';
import { Who, What } from '@/components/ui/FeedLine';
import { Hint } from '@/components/ui/Block';
import AutomationHint from '@/components/ui/AutomationHint';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import AbilityWord, { ICON_ON_CAPS_14, ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import DcPart from '@/components/ui/DcPart';
import RuleText from '@/components/ui/RuleText';
import { DieIcon } from '@/components/ui/DieButton';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, formatModifier } from '@/utils/rules/fifthEdition';
import { cn } from '@/utils/cn';
import StatusPill from '@/components/ui/StatusPill';
import { spellSymbol } from '@/utils/libraryRowContent';
import EffectRow from '@/components/ui/EffectRow';
import StateIcon from '@/components/ui/StateIcon';
import { knownStateIcon } from '@/utils/tokenStates';
import { KIND_RING } from '@/utils/spellKinds';
import type { DamageType, EffectCondition } from '@/utils/rules/effects/model';
import { TableTrapNotices } from './TrapNotices';
import { triggerParts } from './areaWords';

/** The Hidden mark's slot, the same in every card. */
const PILL_SLOT = 72;

export interface TriggerCardState {
  fired: TriggerFiredEvent;
  /** Resolved here or on another DM page: the outcome is on its way. */
  resolved: boolean;
  /** What the server said it dealt, in the order it came: one for a plain trigger, one per hit of a trap that attacks. */
  outcomes: AreaDamageEvent[];
  /** A trap's attack rolls, as the answer told them. */
  attacks?: TriggerResolvedEvent['attacks'];
}

/** Whether resolving it does anything the card can show: deal, attack, drop, or give a condition. */
const acts = (fired: TriggerFiredEvent): boolean => !fired.storedSpell && (fired.tokenId !== null || fired.attack?.targets === 'random')
  && !!(fired.dice || fired.condition || (fired.crossingTurn === undefined && (fired.extra || fired.attack || fired.fallFt || fired.conditionAlways)));

// ── What a resolved card can still apply ──

/** One press of Apply: one hit whole, its amounts by type. */
export interface Share { key: string; outcome: AreaDamageEvent; parts: Array<{ amount: number; type: DamageType | null }>; /** A spell's area dealt it. */ spell?: boolean }

/** What an outcome leaves to apply; none where the server applied it, the DM rolls by hand, or nothing came through. */
function shareOf(outcome: AreaDamageEvent | undefined, key: string, spell = false): Share | undefined {
  if (!outcome || outcome.mode !== 'suggest' || outcome.applied || !((outcome.amount ?? 0) > 0)) return undefined;
  const byType = new Map<DamageType | null, number>();
  for (const p of outcome.parts ?? [{ type: outcome.damageType, amount: outcome.amount }]) if (p.amount) byType.set(p.type, (byType.get(p.type) ?? 0) + p.amount);
  return { key, outcome, parts: [...byType].map(([type, amount]) => ({ type, amount })), ...(spell && { spell }) };
}

/** `sending`, then `applied`; `unsure` where no answer came, so the change may have been made and is not offered again. */
type ShareState = 'sending' | 'applied' | 'unsure';

/** What was applied. Kept by the table above its cards, which go and come back with the player preview. */
type Dealt = ReturnType<typeof useDealt>;
function useDealt() {
  const [states, setStates] = useState<Record<string, ShareState>>({});
  // Read before the state has rendered, so a double tap deals one hit.
  const taken = useRef(new Set<string>());
  return { states, setStates, taken };
}

/** Applies shares, each once: a refusal says so and offers it again. */
type Dealing = ReturnType<typeof useDealing>;
function useDealing({ states, setStates, taken }: Dealt) {
  const socket = useOptionalWebSocket()?.socket;
  const { showToast } = useToast();
  const apply = async ({ key, outcome, parts, spell }: Share): Promise<boolean> => {
    if (!socket || taken.current.has(key)) return false;
    // Nothing was sent, so nothing was made: it stays on offer.
    if (!socket.isConnected()) { showToast('Not connected to server', 'error'); return false; }
    taken.current.add(key);
    setStates((s) => ({ ...s, [key]: 'sending' }));
    const made = { magical: outcome.magical !== false, ...(outcome.attack === false && { attack: false }), ...(outcome.when === 'trigger' && { trap: true }), ...(spell && { spell }), ...(outcome.shareId && { shareId: outcome.shareId }) };
    const typed = parts.map((p) => ({ amount: p.amount, ...(p.type && { type: p.type }) }));
    const answer: { ok: true } | { ok: false; error: string; local?: true } = outcome.characterId
      ? await socket.changeCharacterHp({ characterId: outcome.characterId, ...(typed.length > 1 ? { parts: typed } : { delta: -typed[0].amount, ...(typed[0].type && { damageType: typed[0].type }) }), ...made, ...(outcome.critical && { critical: true }) })
      : await socket.emitTokenDamage({ mapId: outcome.mapId, tokenId: outcome.tokenId, parts: typed, ...made });
    const unsure = !answer.ok && !!answer.local;
    // A character's refusal is said by the table already (its `error` event).
    if (!answer.ok && (unsure || !outcome.characterId)) showToast(answer.error, 'error');
    if (!answer.ok && !unsure) taken.current.delete(key);
    setStates(({ [key]: _was, ...rest }) => (answer.ok ? { ...rest, [key]: 'applied' } : unsure ? { ...rest, [key]: 'unsure' } : rest));
    return answer.ok;
  };
  return { states, apply };
}

/**
 * The save as a line of parts, as the cast's second line in the log (Robin 18.12., trap card: "format it properly"): "[target] DC 14 [DEX]"
 * (or the ability alone), "[d20] 9", the outcome word in its colour (rules 6: no pill). The rows' line of parts (index.css .library-row-parts):
 * a short hairline between two, whole parts wrap.
 */
function SaveParts({ save }: { save: NonNullable<AreaDamageEvent['save']> }) {
  const ability = FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(save.ability)];
  const rolled = save.total !== undefined && save.total !== null;
  const parts = [
    save.dc !== null ? <DcPart save dc={save.dc} ability={ability} /> : <AbilityWord ability={ability} />,
    rolled && <span data-plain="" className="whitespace-nowrap"><DieIcon face={20} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{save.total}</span>,
    rolled && <span className={cn('font-bold', save.passed ? 'text-success-ink' : 'text-danger-ink')}>{save.passed ? 'Success' : 'Fail'}</span>,
  ].filter(Boolean);
  return <span className="library-row-parts" data-save-parts="">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;
}

const verbOf = (fired: TriggerFiredEvent) => (fired.crossingTurn !== undefined ? 'crossed' : 'set off');

/** The outcome's lead line (mock 14): who in the accent, the trigger and the damage in bold with its type's symbol, the rest muted. The save is its own line under it (SaveParts). */
function OutcomeLine({ fired, outcome }: { fired: TriggerFiredEvent; outcome: AreaDamageEvent }) {
  const verb = verbOf(fired);
  const icon = outcome.damageType && <DamageTypeIcon type={outcome.damageType} size={14} named className="ink-gap mr-1 inline-block [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-7px)]" />;
  if (outcome.mode === 'manual' || outcome.amount === undefined) {
    return <><Who>{fired.tokenName}</Who> {verb} <What>{fired.name}</What>. Roll {icon}<What>{outcome.dice}</What>.</>;
  }
  return (
    <>
      <Who>{fired.tokenName}</Who> {verb} <What>{fired.name}</What> and {outcome.applied ? 'takes' : 'would take'} {icon}<What>{outcome.amount}</What>.
    </>
  );
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

function ConditionChip({ condition, escape }: { condition: EffectCondition; escape?: TriggerFiredEvent['escape'] }) {
  const icon = knownStateIcon(condition);
  return <StatusPill size="md" tone="warn" icon={icon ? <StateIcon name={icon} size={14} /> : undefined}>{capital(condition)}{escape && `, DC ${escape.dc} ${escape.ability.toUpperCase()} to get free`}</StatusPill>;
}

/** A row of what a trap did: an attack roll with what it dealt, or a damage. */
interface TrapRow { key: string; name: string; attack?: NonNullable<TriggerCardState['attacks']>[number]; outcome?: AreaDamageEvent; share?: Share }

/** The rows of a resolved trap: its attacks in order, each hit beside what it dealt, else a row per creature dealt to. */
function trapRows({ fired, attacks, outcomes }: TriggerCardState): TrapRow[] {
  const left = [...outcomes];
  const take = (match: (o: AreaDamageEvent) => boolean) => { const at = left.findIndex(match); return at < 0 ? undefined : left.splice(at, 1)[0]; };
  const rows: TrapRow[] = attacks?.length
    ? attacks.map((attack, i) => ({
      key: `${fired.id}:a${i}`, name: attack.name, attack,
      outcome: attack.outcome !== 'hit' ? undefined
        : take((o) => o.tokenId === attack.tokenId && !!o.critical === (attack.face === 20)) ?? take((o) => o.tokenId === attack.tokenId),
    }))
    // No row where there is nothing to put in it (a crossing the server had no more to say about).
    : fired.attack || !(left[0] || fired.fallFt || fired.conditionAlways) ? [] : [{ key: `${fired.id}:d`, name: fired.tokenName, outcome: left[0] }];
  return rows.map((row) => ({ ...row, share: shareOf(row.outcome, row.key, !!fired.spellId) }));
}

const Amount = ({ amount, type }: { amount: ReactNode; type: DamageType | null }) => (
  <span data-plain="" className="whitespace-nowrap text-ink">{type && <DamageTypeIcon type={type} size={14} named className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />}{amount}</span>
);

/** The numbers of a row, in the order they came about: the roll, whether it hit, the save, the damage. */
function rowParts({ attack, outcome, share }: TrapRow, fired: TriggerFiredEvent, state: ShareState | undefined): ReactNode[] {
  const dealt = share?.parts ?? (outcome?.parts?.length ? outcome.parts : outcome ? [{ type: outcome.damageType, amount: outcome.amount, dice: outcome.dice }] : []);
  return [
    attack && <span data-plain="" className="whitespace-nowrap"><DieIcon face={20} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{attack.total}{attack.ac !== null && ` against AC ${attack.ac}`}</span>,
    attack && (attack.outcome === null ? 'AC not known' : <span className={cn('font-bold', attack.outcome === 'hit' ? 'text-danger-ink' : 'text-ink')}>{attack.outcome === 'miss' ? 'Miss' : outcome?.critical ? 'Critical hit' : 'Hit'}</span>),
    outcome?.save && <SaveParts save={outcome.save} />,
    fired.fallFt && (outcome || !attack) && `Falls ${fired.fallFt} ft`,
    ...dealt.map((p, i) => (p.amount !== undefined ? <Amount key={i} amount={p.amount} type={p.type} /> : 'dice' in p && p.dice ? <Amount key={i} amount={`Roll ${p.dice}`} type={p.type} /> : null)),
    (state === 'applied' || outcome?.applied) && <span className="font-bold text-success-ink">Applied</span>,
    state === 'unsure' && <span className="text-warning-ink">No answer, check the hit points</span>,
  ].filter(Boolean) as ReactNode[];
}

/** A resolved trap that does more than one save and one damage: a row each, Apply on each that waits for the DM. */
function TrapOutcome({ card, title, gone, dealing: { states, apply }, onClose }: { card: TriggerCardState; title: string; gone: ReactNode; dealing: Dealing; onClose: () => void }) {
  const { fired, attacks } = card;
  const rows = trapRows(card);
  const lands = (row: TrapRow) => !row.attack || row.attack.outcome === 'hit';
  const byHand = fired.attack && !attacks?.length;
  return (
    <PromptCard
      title={title}
      icon={Bomb}
      aria-label={`${fired.crossingTurn !== undefined ? title : `Trap ${fired.name}`}, resolved`}
      lead={fired.tokenName ? <><Who>{fired.tokenName}</Who> {verbOf(fired)} <What>{fired.name}</What>.</> : <><What>{fired.name}</What> went off.</>}
      note={gone}
      leadAir
      row={rows.length > 0 ? rows.map((row) => {
        const state = states[row.key];
        const type = (row.share?.parts ?? row.outcome?.parts)?.[0]?.type ?? row.outcome?.damageType ?? null;
        const chips = lands(row) && [
          fired.conditionAlways && <ConditionChip key="always" condition={fired.conditionAlways} escape={fired.escape} />,
          row.outcome?.condition && row.outcome.save?.passed === false && <ConditionChip key="failed" condition={row.outcome.condition} escape={fired.conditionAlways ? undefined : fired.escape} />,
        ].filter(Boolean);
        const { share } = row;
        return (
          <EffectRow
            key={row.key}
            icon={type ? <DamageTypeIcon type={type} size={20} /> : <DieIcon face={20} size={20} />}
            ring={KIND_RING.plain}
            name={row.name}
            parts={rowParts(row, fired, state)}
            chips={chips && chips.length > 0 ? <span className="flex flex-wrap gap-2">{chips}</span> : undefined}
            actions={share && state !== 'applied' && state !== 'unsure' ? [{ label: 'Apply', ariaLabel: `Apply ${share.parts.map((p) => [p.amount, p.type].filter(Boolean).join(' ')).join(' and ')} to ${row.name}`, disabled: state === 'sending', onClick: () => void apply(share) }] : undefined}
          />
        );
      }) : undefined}
      primary={{ label: 'Done', onClick: onClose }}
    >
      {byHand && <Hint>{fired.mode === 'manual' ? <>Roll {attackWords(fired.attack!)}, and the damage of each hit.</> : 'No attack was rolled.'}</Hint>}
      {rows.some((row) => row.share) && <Hint>Each Apply deals its own damage. Resistances count.</Hint>}
    </PromptCard>
  );
}

/** "3 attacks at +8", the crosshair of an attack before its bonus. */
const attackWords = ({ count, bonus }: NonNullable<TriggerFiredEvent['attack']>) => (
  <>{`${count} ${count === 1 ? 'attack' : 'attacks'} at `}<Crosshair aria-hidden="true" strokeWidth={1.6} className={cn('mr-1 inline-block size-4.5', ICON_ON_CAPS_18)} />{formatModifier(bonus)}</>
);

/** The spell a glyph holds, as the card says it: "Hold Person (level 3)". */
function spellWords(spell: NonNullable<TriggerFiredEvent['storedSpell']>): string {
  return spell.level ? `${spell.name} (level ${spell.level})` : spell.name;
}

/** What happened, as the open card's lead says it: walked in, caught in the burst, opened its door, or set off by the DM. */
function FiredLine({ fired }: { fired: TriggerFiredEvent }) {
  if (fired.crossingTurn !== undefined) return <><Who>{fired.tokenName}</Who> passed through it. Resolve if its way led through.</>;
  if (fired.tokenId === null) return <>The <What>{fired.name}</What> went off with nobody there to catch.</>;
  if (fired.acts) return <><Who>{fired.tokenName}</Who> is in the <What>{fired.name}</What>, which acts now{fired.acts.of > 1 && ` (action ${fired.acts.action} of ${fired.acts.of})`}. Skip whom it is not aimed at.</>;
  if (fired.burstFt) return <><Who>{fired.tokenName}</Who> is caught in the <What>{fired.name}</What> burst ({fired.burstFt} ft).</>;
  if (fired.triggerOn === 'door') return <><Who>{fired.tokenName}</Who> opens the door the <What>{fired.name}</What> wards.</>;
  if (fired.triggerOn === 'manual') return <><Who>{fired.tokenName}</Who> sets off the <What>{fired.name}</What>.</>;
  return <><Who>{fired.tokenName}</Who> enters the <What>{fired.name}</What> square.</>;
}

export function TriggerCard({ card, dealt, onClose }: { card: TriggerCardState; /** What was applied already, where it outlives the card. */ dealt?: Dealt; onClose: () => void }) {
  const socket = useOptionalWebSocket()?.socket;
  const { showToast } = useToast();
  const campaignId = useOptionalCampaign()?.campaign?.id ?? null;
  const { fired } = card;
  const outcome = card.outcomes[0] ?? null;
  const own = useDealt();
  const dealing = useDealing(dealt ?? own);
  const { states, apply: applyShare } = dealing;
  const spells = useCampaignSpellsQuery(campaignId, !!campaignId && !!fired.spellId);
  const spell = fired.spellId ? spells.data?.find((s) => s.id === fired.spellId) : undefined;
  const [busy, setBusy] = useState(false);
  const crossing = fired.crossingTurn !== undefined;
  const title = crossing ? `Crossed ${fired.name}` : 'Trap';
  const gone = fired.onceOnly ? <><What>{fired.name}</What> is gone, it was once only.</> : undefined;

  const answer = async (choice: 'resolve' | 'skip') => {
    if (!socket) return;
    setBusy(true);
    const done = await socket.resolveTrigger({ id: fired.id, choice });
    setBusy(false);
    // Answered elsewhere, or dropped by a restart: the server holds it no more.
    if (!done.ok) { showToast(done.error, 'error'); onClose(); }
  };

  if (card.resolved) {
    if (fired.attack || fired.extra || fired.fallFt || fired.conditionAlways || (!fired.dice && fired.condition)) return <TrapOutcome card={card} title={title} gone={gone} dealing={dealing} onClose={onClose} />;
    // Suggest: the damage waits for the DM, dealt with its type as any typed hit is (the target's defenses act on it).
    const share = outcome && shareOf(outcome, `${fired.id}:d`, !!fired.spellId);
    const toApply = share ? outcome!.amount! : null;
    const state = states[`${fired.id}:d`];
    const apply = () => { if (share) void applyShare(share).then((done) => { if (done) onClose(); }); };
    return (
      <PromptCard
        title={title}
      icon={Bomb}
        aria-label={`${crossing ? title : `Trap ${fired.name}`}, resolved`}
        lead={outcome ? <OutcomeLine fired={fired} outcome={outcome} /> : <><Who>{fired.tokenName}</Who> {crossing ? 'crossed' : 'set off'} <What>{fired.name}</What>.</>}
        // The save's line first, then the once-only sentence 12 px of ink under it (the line's own spacing).
        note={outcome?.save ? <><SaveParts save={outcome.save} />{gone && <span className="mt-(--row-l2) block [text-box:trim-both_cap_alphabetic]">{gone}</span>}</> : gone}
        primary={toApply !== null ? { label: 'Apply', onClick: apply, disabled: state !== undefined } : { label: 'Done', onClick: onClose }}
        secondary={toApply !== null ? { label: 'Skip', onClick: onClose } : undefined}
      >
        {state === 'unsure' && <Hint role="alert">No answer came. Check the hit points before you deal it again.</Hint>}
        {toApply !== null && state !== 'unsure' && <Hint>{`Apply deals ${toApply} to ${fired.tokenName}, its resistances count.`}</Hint>}
      </PromptCard>
    );
  }

  // What Resolve rolls: the attacks, the damage, the creature's save.
  const rolled = [fired.attack && 'the attacks', (fired.dice || fired.extra || fired.fallFt) && 'the damage', fired.save && `${fired.tokenName}'s save`].filter(Boolean) as string[];
  const rolls = rolled.length > 1 ? `${rolled.slice(0, -1).join(', ')} and ${rolled[rolled.length - 1]}` : rolled[0];
  const tile = !rolls ? 'Resolve gives the condition.' : fired.mode === 'auto'
    ? `Resolve rolls ${rolls}, and applies ${rolled.length > 1 ? 'them' : 'it'}.`
    : fired.mode === 'suggest'
      ? `Resolve rolls ${rolls}, you apply ${rolled.length > 1 ? 'them' : 'it'}.`
      : fired.save ? 'Resolve tells you the dice and the DC to roll.' : 'Resolve tells you what to roll.';
  const symbol = spellSymbol(spell);
  return (
    <PromptCard
      title={title}
      icon={Bomb}
      aria-label={crossing ? title : `Trap ${fired.name}`}
      lead={<FiredLine fired={fired} />}
      row={(
        <StaticLibraryRow
          symbol={<SymbolDisc {...symbol} className="size-10" />}
          name={spell?.name ?? fired.name}
          parts={[
            fired.attack && <span key="attack">{attackWords(fired.attack)}</span>,
            ...triggerParts(fired.dice, fired.damageType, null),
            ...(fired.extra ? triggerParts(fired.extra.dice, fired.extra.damageType, null) : []),
            fired.fallFt && <RuleText key="fall" text={`Falls ${fired.fallFt} ft`} />,
            ...triggerParts(null, null, fired.save ? { ability: fired.save.ability, dc: fired.save.dc } : null),
            (fired.conditionAlways ?? fired.condition) && capital((fired.conditionAlways ?? fired.condition)!),
          ].filter(Boolean)}
          slots={[{ width: PILL_SLOT, node: fired.hidden && <HiddenMark /> }]}
        />
      )}
      primary={{ label: 'Resolve', onClick: () => void answer('resolve'), disabled: busy }}
      secondary={{ label: 'Skip', onClick: () => void answer('skip'), disabled: busy }}
    >
      {fired.tokenId === null && !acts(fired)
        ? <Hint>Nobody to deal it to. Resolve and Skip only close it.</Hint>
        : fired.storedSpell
        ? <Hint>{`It holds ${spellWords(fired.storedSpell)}: cast it at ${fired.tokenName}, or centred on them, from the spell list. Resolve and Skip only close the card.`}</Hint>
        : acts(fired) ? <AutomationHint ruleKey={crossing ? 'effects' : 'attackDamage'}>{tile}</AutomationHint> : <Hint>The trap has no dice. Resolve and Skip only close it.</Hint>}
      <Hint>Skip lets it pass. You can also roll by hand from the dice tray.</Hint>
    </PromptCard>
  );
}

/** Every open trigger card, each a table notice, and who came near a trap (TrapNotices). Mounted once on the table page, for the DM. */
export function TableTriggerPrompts() {
  const { socket } = useWebSocket();
  const [cards, setCards] = useState<TriggerCardState[]>([]);
  const dealtShares = useDealt();
  // While the DM looks at the map as a player none of this shows; it is all still here afterwards.
  const asPlayer = useTableChrome((s) => s.playerPreview);
  useEffect(() => {
    const fired = (event: TriggerFiredEvent) => setCards((list) => (list.some((c) => c.fired.id === event.id) ? list : [...list, { fired: event, resolved: false, outcomes: [] }]));
    const resolved = ({ id, choice, attacks }: TriggerResolvedEvent) => setCards((list) => list.flatMap((c) => {
      if (c.fired.id !== id) return [c];
      // Skipped, or nothing to show: the card closes; else it waits for the outcome.
      return choice === 'skip' || !acts(c.fired) ? [] : [{ ...c, resolved: true, ...(attacks && { attacks }) }];
    }));
    const dealt = (event: AreaDamageEvent) => {
      if (event.when !== 'trigger') return;
      setCards((list) => {
        // The first card that still waits for this creature: one outcome for a plain trigger, one for each hit of a trap that attacks.
        const at = list.findIndex((c) => c.resolved && c.fired.areaId === event.areaId && (c.attacks
          ? c.attacks.filter((a) => a.tokenId === event.tokenId && a.outcome === 'hit').length > c.outcomes.filter((o) => o.tokenId === event.tokenId).length
          : c.outcomes.length === 0 && c.fired.tokenId === event.tokenId));
        return at < 0 ? list : list.map((c, i) => (i === at ? { ...c, outcomes: [...c.outcomes, event] } : c));
      });
    };
    socket.onTriggerFired(fired);
    socket.onTriggerResolved(resolved);
    socket.onAreaDamage(dealt);
    return () => {
      socket.off('trigger.fired', fired);
      socket.off('trigger.resolved', resolved);
      socket.off('area.damage', dealt);
    };
  }, [socket]);
  return (
    <>
      <TableTrapNotices away={asPlayer} />
      {!asPlayer && cards.map((card) => (
        <TableNotice key={card.fired.id} data-trigger-card>
          <TriggerCard card={card} dealt={dealtShares} onClose={() => setCards((list) => list.filter((c) => c.fired.id !== card.fired.id))} />
        </TableNotice>
      ))}
    </>
  );
}
