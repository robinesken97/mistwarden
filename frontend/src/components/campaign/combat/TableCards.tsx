// Added for Mistwarden on 2026-12-25.
// ============================================
// The table's other cards, each on PromptCard in a table notice (TurnPrompts.tsx mounts them), read from stores/tableCardsStore:
// - CheckPromptCard: a check or save the DM asks of a player's creature. Roll, or the total of real dice typed in the row beside it.
//   Where the campaign rolls its dice at the table, or the character's switch says real dice, the total alone.
// - RestOfferCard: the DM's rest, for one character: its sheet's rest window, or not now.
// - CheckRequestCard: the DM's running request: a line a creature, a die to roll for one, End and Withdraw, then the result.
// - EventCard: a moment of the DM's own rules: its label and whom it concerns, Ask for save, Roll on table, Close. One about summoned creatures: what a feature gives them, Apply.
// - SavesDueCard: the saves diseases and poisons ask for now, a row each: Roll, Roll all, or the result by hand. BurnCard: a light about to go out or burned out, for its holder and the DM.
// - FallCard: a fall that waits for the DM: the app rolls its damage, or the total of real dice is typed.
// - LairCard: a lair's turn at initiative count 20: its actions, the one of the round before marked. LegendaryLine: who has legendary actions left.
// - TurningCard: Turn Undead or Turn the Unholy: the creatures to roll for. TurnedCard: what came of it, for whoever was sent it.
// They show what the event carried and nothing worked out here. A refusal is a toast, and the card stays.
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDownToLine, BellRing, Dices, FlameKindling, Landmark, Moon, PawPrint, ShieldCheck, Sun, X, Zap } from 'lucide-react';
import { OutcomeWord } from '@/components/campaign/DiceResult';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { LeadWithDc, listed, PLACE, STATUS_SLOT, TargetList } from '@/components/campaign/combat/CombatCards';
import { CheckFindings, SearchCard, type OutcomeSocket } from '@/components/campaign/combat/CheckOutcomes';
import { findingsOf, outcomeOf, usedWords } from '@/components/campaign/checkPurposes';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import { CheckList, CheckRow, default as RadioRow, RadioList } from '@/components/character/RadioRow';
import AbilityWord from '@/components/ui/AbilityWord';
import { Hint } from '@/components/ui/Block';
import { creatureParts } from '@/components/campaign/identityParts';
import { symbolPart } from '@/components/ui/nameSymbol';
import RuleText from '@/components/ui/RuleText';
import Button from '@/components/ui/Button';
import { HiddenMark } from '@/components/ui/HiddenMark';
import DcPart from '@/components/ui/DcPart';
import { What, Who } from '@/components/ui/FeedLine';
import { Input } from '@/components/ui/Input';
import NumberField from '@/components/ui/NumberField';
import PromptCard from '@/components/ui/PromptCard';
import TotalField, { TOTAL_SLOT } from '@/components/ui/TotalField';
import TogglePill from '@/components/ui/TogglePill';
import { Row } from '@/components/ui/Row';
import { useToast } from '@/contexts/ToastContext';
import type socketClient from '@/services/socket';
import { api } from '@/services/api';
import { checkKey, shownOnCard, turningKey, useTableCards, type DueSave, type ToldEvent } from '@/stores/tableCardsStore';
import RollSituationRows from '@/components/character-sheets/RollSituationRows';
import { addedWords, askedRoll, modeWords, ruledD20, totalHint } from '@/components/sheet/askedRoll';
import { openRest } from '@/stores/openSheetStore';
import { useSheetView } from '@/components/sheet/useSheetView';
import { useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import { TokenType, type Character, type Token, type TypedRoll } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { CampaignAutomation } from '@/types/librarySources';
import type { TableRoll } from '@/types/rollTables';
import { appliedWords, doesWords } from '@/utils/tableResults';
import { restWords } from '@/utils/beforeFight';
import { aOrAn, asSentence } from '@/utils/format';
import type { CheckOutcome, CheckPrompt, CheckState, EventAsks, EventPromptCard, LairNotice, LegendaryNotice, RestOffer, UndeadTurnCard, UndeadTurned } from '@/types/tableCards';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { diceSpan, typedDice, typedTotal, TOTAL_WRONG } from '@/utils/typedTotal';
import { heldGrantedDice } from '@/utils/featureBlocks';
import { knowsSpell } from '@/utils/rules/effects/choices';
import { spellDie } from '@/utils/rules/effects/dice';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, FIFTH_EDITION_SKILLS, grantedDieFits, withGrantedDie, type RollSituation } from '@/utils/rules/fifthEdition';
import { withTold } from '@/utils/rules/effects/evaluate';
import type { AbilityKey } from '@/utils/rules/effects/model';
import type { Ability } from '@/utils/levelUp';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

/** What the cards send (services/socket.ts). */
export type TableCardSocket = Pick<typeof socketClient, 'requestCheck' | 'answerCheck' | 'closeCheck' | 'declineRest' | 'closeEventPrompt' | 'markLairAction' | 'resolveTurning' | 'grantDie' | 'advanceAffliction' | 'fall' | 'on' | 'off'> & OutcomeSocket;

export const CARD = cn(PLACE, 'max-w-[28rem]');
export const WIDE_CARD = cn(PLACE, 'max-w-[36rem]');
const CAP = '[text-box:trim-both_cap_alphabetic]';
const abilityOf = (key: AbilityKey) => FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(key)].toLowerCase() as Ability;
export const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Sends one thing at a time and says a refusal as a toast; resolves with the answer, or null where it was refused. */
export function useAsk() {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const ask = async <A extends { ok: true } | { ok: false; error: string }>(work: Promise<A>, onRefused?: (error: string) => void): Promise<Extract<A, { ok: true }> | null> => {
    setBusy(true);
    const answer = await work;
    setBusy(false);
    if (answer.ok) return answer as Extract<A, { ok: true }>;
    showToast(answer.error, 'error');
    onRefused?.(answer.error);
    return null;
  };
  return { busy, ask };
}

/** The broken long rest goes on from where it was: the night's strip and card, and the travel card. */
export function useGoOnResting(socket: Pick<typeof socketClient, 'emitTimePass'>) {
  const { showToast } = useToast();
  const { busy, ask } = useAsk();
  const resume = () => void ask(socket.emitTimePass({ rest: 'long', resume: true })).then((answer) => {
    const came = answer && restWords(answer);
    if (came) showToast(came, 'success');
  });
  return { resting: busy, resume };
}

/** A creature's symbol: its token's, or its name's letter where the token is not on this screen. */
export function CreatureSymbol({ tokenId, name, className = 'size-10' }: { tokenId: string | null; name: string; className?: string }) {
  const token = useGameStore((s) => (tokenId ? s.tokens[tokenId] : undefined)) as Token | undefined;
  return <TokenSymbolAvatar token={token} name={name} type={token?.type ?? TokenType.NPC} disposition={token?.disposition} className={className} />;
}

export const Word = ({ children, tone = 'text-ink-muted' }: { children: string; tone?: string }) => <span className={cn('text-base leading-5 font-bold whitespace-nowrap', tone, CAP)}>{children}</span>;
/** A row scrolled to stands clear of the list's 48 px fades. */
const CLEAR_OF_FADE = 'scroll-my-12';
export const inSlot = (node: ReactNode) => ({ width: STATUS_SLOT, center: true, node });

// ---- the DM's rest ----

export function RestOfferCard({ offer, socket }: { offer: RestOffer; socket: Pick<TableCardSocket, 'declineRest'> }) {
  const { busy, ask } = useAsk();
  const title = offer.rest === 'short' ? 'Short rest' : 'Long rest';
  const close = () => useTableCards.getState().restOver(offer.offerId);
  return (
    <PromptCard
      title={title}
      icon={offer.rest === 'short' ? FlameKindling : Moon}
      lead={<>The party takes a {offer.rest} rest. Does <What>{offer.name}</What> rest too?</>}
      note="You see what comes back before you confirm."
      // The card stays until the rest is taken: a window closed without resting loses nothing.
      primary={{ label: title, onClick: () => openRest(offer.characterId), disabled: busy }}
      // Refused is closed already, by another device.
      secondary={{ label: 'Not now', onClick: () => void ask(socket.declineRest(offer.offerId), (error) => { if (/^No rest is offered/.test(error)) close(); }).then((done) => { if (done) close(); }), disabled: busy }}
      className={CARD}
    />
  );
}

// ---- a check asked for ----

/** The character's sheet as it is now, for the dice it holds: loaded once, then as `character.updated` brings it. */
function useLiveSheet(characterId: string | null, socket: Pick<TableCardSocket, 'on' | 'off'>): FifthEditionCharacterData | null {
  const [sheet, setSheet] = useState<FifthEditionCharacterData | null>(null);
  useEffect(() => {
    if (!characterId) return;
    let live = true;
    const take = (character: Pick<Character, 'data'> | undefined) => { if (live && character?.data) setSheet(character.data as FifthEditionCharacterData); };
    api.getCharacter(characterId).then((r) => take(r.character), () => undefined);
    const updated = (data: { characterId: string; character?: Character }) => { if (data.characterId === characterId) take(data.character); };
    socket.on('character.updated', updated);
    return () => { live = false; socket.off('character.updated', updated); };
  }, [characterId, socket]);
  return sheet;
}

export function CheckPromptCard({ prompt, socket, atTable }: { prompt: CheckPrompt; socket: TableCardSocket; /** The campaign rolls its dice at the table: the total is typed, nothing is rolled here. */ atTable: boolean }) {
  const { showToast } = useToast();
  const { busy, ask } = useAsk();
  const [entered, setEntered] = useState('');
  const [situation, setSituation] = useState<RollSituation>({});
  // The creature's own switch: a creature without a sheet has none.
  const { realDice } = useSheetView(prompt.characterId ?? '');
  const effects = useEffectsOfToken({ id: prompt.tokenId ?? prompt.creatureId, characterId: prompt.characterId });
  const sheet = useLiveSheet(prompt.characterId, socket);
  const [pickedDie, setPickedDie] = useState<number | null>(null);
  const byHand = atTable || realDice;
  const total = entered ? typedTotal(entered) : undefined;
  const { requestId, creatureId, name, check, offers = [] } = prompt;
  const on = offers.filter((o) => situation.told?.includes(o.key));
  const save = check.kind === 'save';
  const close = () => useTableCards.getState().checkAnswered(requestId, creatureId);
  const diceHeld = sheet ? heldGrantedDice(sheet).filter((d) => grantedDieFits(d, save ? 'save' : 'check')) : [];
  // Once spent elsewhere its place may be another's: the server refuses one that is not as it was.
  const die = diceHeld.find((d) => d.index === pickedDie);
  // The cantrip for this roll, where the creature knows it itself: the die then stands among its held dice.
  const cantrip = spellDie(save ? 'Resistance' : 'Guidance')!;
  const canCast = sheet !== null && prompt.characterId !== null && knowsSpell(sheet as unknown as Record<string, unknown>, cantrip.name) && !diceHeld.some((d) => d.featureName === cantrip.name);
  const cast = async () => { const done = await ask(socket.grantDie({ fromCharacterId: prompt.characterId!, toCharacterId: prompt.characterId!, spell: cantrip.name })); if (done?.warning) showToast(asSentence(done.warning), 'warning'); };
  const send = async (rolled: { typed?: TypedRoll }) => {
    // Over, or answered elsewhere: no event comes to close it.
    const done = await ask(socket.answerCheck({
      requestId, creatureId, ...rolled,
      ...(die && { die: { index: die.index, die: die.die, from: die.from, featureName: die.featureName } }),
      ...(on.length > 0 && { told: on.map((o) => o.key) }),
    }), (error) => { if (/^No check is asked/.test(error)) close(); });
    if (!done) return;
    close();
    // Only where the server says how it went: with the DC shown, or where a condition decided the save without a roll.
    if (typeof done.success === 'boolean') showToast(`${name}: ${prompt.label}, ${done.total === null ? '' : `${done.total}, `}${done.success ? 'success' : 'fail'}.`, done.success ? 'success' : 'info');
  };
  const withDie = (expression: string) => (die ? withGrantedDie(expression, die.die) : expression);
  // What is added to real dice, as the server adds it to its own.
  const known = sheet && askedRoll(sheet, check, effects.filter((e) => !e.pending && !e.effect.off).map((e) => e.effect));
  const ruling = on.some((o) => o.does === 'adv') ? prompt.d20Told : prompt.d20;
  const added = known ? addedWords(withDie(ruledD20(withTold(known.expression, '', on).expression, ruling))) : die && `Add 1d${die.die}`;
  const notes = [
    ...[usedWords(check, (key) => FIFTH_EDITION_SKILLS.find((s) => s.key === key)?.label ?? key) ?? []].flat(),
    ...(check.sight ? ['It needs sight.'] : []),
    ...(prompt.helped ? ['Helped: roll two d20, the higher counts.'] : []),
    ...[modeWords(ruling?.mode, known?.reasons) ?? []].flat(),
    // The server keeps every Stealth total from the others.
    ...(check.skill === 'stealth' ? ['Only you and the DM see the total.'] : []),
  ];
  const roll = () => { if (!busy && total !== null && (!byHand || total !== undefined)) void send(total === undefined ? {} : { typed: { total } }); };
  return (
    <PromptCard
      title={save ? 'Saving throw' : 'Check'}
      icon={save ? ShieldCheck : Dices}
      lead={<LeadWithDc dc={prompt.dc ?? null} ability={check.ability} save={save} beside>You are asked for {aOrAn(prompt.label)} <What>{prompt.label}</What></LeadWithDc>}
      row={<>
        <StaticLibraryRow
          symbol={<CreatureSymbol tokenId={prompt.tokenId} name={name} />}
          name={name}
          parts={added ? [<span key="added" data-plain="">{added}</span>] : []}
          slots={[{ width: TOTAL_SLOT, center: true, node: <TotalField label={`Total of ${name}`} value={entered} onChange={setEntered} onEnter={roll} invalid={total === null} /> }]}
        />
        {(diceHeld.length > 0 || canCast) && (
          <li className="flex list-none flex-wrap items-center gap-2 pt-1 pb-3" role="group" aria-label="Dice to add" data-held-dice>
            {diceHeld.map((d) => (
              <TogglePill key={d.index} on={d.index === die?.index} title={`From ${d.from}. Adds 1d${d.die} to this roll and is used up.`} onToggle={() => setPickedDie(d.index === die?.index ? null : d.index)}>{`${d.featureName} +1d${d.die}`}</TogglePill>
            ))}
            {canCast && <Button variant="soft" disabled={busy} title={`Adds 1d${cantrip.die} to one roll. It needs your concentration.`} onClick={() => void cast()}>{`Cast ${cantrip.name}`}</Button>}
          </li>
        )}
        {/* Over the button: what is switched on counts in the roll. */}
        {offers.length > 0 && <li className="list-none border-t border-hairline"><RollSituationRows value={situation} onChange={setSituation} frightened={false} attack={false} offers={offers} /></li>}
      </>}
      note={notes.length > 0 ? notes.join(' ') : undefined}
      primary={{ label: byHand || entered ? 'Use total' : 'Roll', onClick: roll, disabled: busy || total === null || (byHand && total === undefined) }}
      className={CARD}
    >
      <Hint>{total === null ? TOTAL_WRONG : totalHint(ruling?.mode, { said: prompt.helped, floor: known?.floor, byHand, noBonus: sheet ? !known : !prompt.characterId, die })}</Hint>
    </PromptCard>
  );
}

/** A creature's side of a contest in a word. */
const CONTEST_WORD = { won: ['Wins', 'text-success-ink'], lost: ['Loses', 'text-danger-ink'], tie: ['Tie', 'text-ink-muted'] } as const;

export function CheckRequestCard({ request, socket, campaignId }: { request: CheckState; socket: TableCardSocket; campaignId?: string }) {
  const { busy, ask } = useAsk();
  // A creature whose bonus the server cannot read: the DM gives it.
  const [unread, setUnread] = useState<string | null>(null);
  const [bonus, setBonus] = useState(0);
  const { requestId, creatures, missing, dc, check, status, successes, verdict } = request;
  const open = status === 'open';
  const held = useTableCards((s) => s.held[requestId]);
  const areas = useAreasOnScreen((s) => s.areas);
  const outcomes = creatures.map((c) => outcomeOf(c, held, request, areas));
  const contests = outcomes.flatMap((o, i) => (o?.kind === 'contest' ? [{ name: creatures[i].name, ...o }] : []));
  // One against one says who wins; of several the rows do.
  const duel = contests.length === 1 && creatures.length === 2 ? contests[0] : undefined;
  /** Whether its check succeeded; null: nothing says so, and the total stands alone. */
  const successOf = (c: CheckState['creatures'][number], outcome: CheckOutcome | undefined) => (outcome?.kind === 'hidden' && outcome.creatures.length > 0 ? outcome.found : c.result!.success);
  const contested = (c: CheckState['creatures'][number], outcome: CheckOutcome | undefined) => outcome?.kind === 'contest' || (!!c.against && !!duel);
  const resultOf = (c: CheckState['creatures'][number], outcome: CheckOutcome | undefined): ReactNode => {
    if (outcome?.kind === 'contest') { const [word, tone] = CONTEST_WORD[outcome.result]; return <Word tone={tone}>{word}</Word>; }
    if (c.against && duel) { const [word, tone] = CONTEST_WORD[duel.result === 'won' ? 'lost' : duel.result === 'lost' ? 'won' : 'tie']; return <Word tone={tone}>{word}</Word>; }
    const success = successOf(c, outcome);
    return success === null ? <Word tone="text-ink">{String(c.result!.total)}</Word> : <OutcomeWord outcome={success ? 'success' : 'fail'} />;
  };
  const nobodyHides = !open && outcomes.length > 0 && outcomes.every((o) => o?.kind === 'hidden' && o.creatures.length === 0);
  const waiting = creatures.filter((c) => missing.includes(c.creatureId));
  // The server drops an old request without a word: the first refusal takes its card away.
  const ifOver = (error: string) => { if (/request is over/.test(error)) useTableCards.getState().requestClosed(requestId); };
  const roll = async (creatureId: string, given?: number) => {
    const done = await ask(shownOnCard(socket.answerCheck({ requestId, creatureId, ...(given !== undefined && { bonus: given }) })), (error) => { ifOver(error); if (/has no bonus to read/.test(error)) { setUnread(creatureId); setBonus(0); } });
    if (done) setUnread(null);
  };
  const done = () => {
    // A disarm nobody has sent waits on the server for the DMs' pages to have again: put away here, it is there too.
    if (creatures.some((c) => c.outcome?.kind === 'disarm' && c.outcome.disarm)) void socket.closeCheck(requestId);
    useTableCards.getState().requestClosed(requestId);
  };
  const inWords = `${creatures.length - waiting.length} of ${creatures.length} ${creatures.length - waiting.length === 1 ? 'has' : 'have'} rolled${successes !== null ? `, ${successes} with success` : ''}.`;
  return (
    <PromptCard
      title={request.label}
      icon={check.kind === 'save' ? ShieldCheck : Dices}
      lead={<LeadWithDc dc={dc} ability={check.ability} save={check.kind === 'save'} beside>{duel ? (duel.result === 'tie' ? <><Who>{duel.name}</Who> and <Who>{duel.against.name}</Who> tie, nothing changes</> : <><Who>{duel.result === 'won' ? duel.name : duel.against.name}</Who> wins against <Who>{duel.result === 'won' ? duel.against.name : duel.name}</Who></>) : verdict ? <>The group <What>{verdict === 'success' ? 'succeeds' : 'fails'}</What></> : open && request.byApp ? <><Who>{creatures[0].name}</Who> rolls real dice and is asked for {aOrAn(request.label)} <What>{request.label}</What></> : open ? <>You asked for {aOrAn(request.label)} <What>{request.label}</What></> : 'The request has ended'}</LeadWithDc>}
      note={open && waiting.length > 0 ? `${inWords} Waiting for ${listed(waiting.map((c) => c.name))}.` : `${inWords}${nobodyHides ? ' Nobody is hiding there.' : ''}`}
      row={(
        <TargetList results={creatures.filter((c) => c.result).map((c) => c.creatureId)}>
          <ul>
            {creatures.map((c, i) => (
              <StaticLibraryRow key={c.creatureId} data-check-creature={c.creatureId} data-result={c.result ? c.creatureId : undefined} className={CLEAR_OF_FADE}
                symbol={<CreatureSymbol tokenId={c.tokenId} name={c.name} />}
                name={c.name}
                parts={[...(c.label && c.label !== request.label ? [c.label] : []), ...(c.helped ? ['Helped'] : []), ...(c.result ? successOf(c, outcomes[i]) === null && !contested(c, outcomes[i]) ? [] : [c.result.total === null ? ((c.check ?? check).kind === 'save' ? 'Decided by a condition' : 'Automatic success') : `Rolled ${c.result.total}${c.result.byRule ? ', automatic success' : ''}`] : open && c.label && c.label !== request.label ? [] : ['Has not rolled'])]}
                slots={[inSlot(c.result ? resultOf(c, outcomes[i]) : open
                  && <Button variant={waiting.length === 1 ? 'soft-accent' : 'soft'} className="w-full" aria-label={`Roll for ${c.name}`} disabled={busy} onClick={() => void roll(c.creatureId, c.creatureId === unread ? bonus : undefined)}>Roll</Button>)]}>
                {/* The card's full width, as what a save came to (SavesDueCard); the field stands under the button it is for. */}
                {open && !c.result && c.creatureId === unread && (
                  <form className="flex items-center gap-3 pb-3" onSubmit={(e) => { e.preventDefault(); void roll(c.creatureId, bonus); }}>
                    <Hint role="status" className="min-w-0 flex-1">The app cannot read this bonus. Type it, then roll.</Hint>
                    <NumberField aria-label={`Bonus of ${c.name}`} value={bonus} onChange={setBonus} signed fallback={0} className="input-field input-field-number min-h-11 w-24 shrink-0 text-center" />
                  </form>
                )}
              </StaticLibraryRow>
            ))}
          </ul>
          <CheckFindings outcomes={outcomes} socket={socket} campaignId={campaignId} />
        </TargetList>
      )}
      ruled
      primary={open && request.byApp ? { label: 'I settle it by hand', onClick: () => void ask(socket.closeCheck(requestId, true), ifOver), disabled: busy, soft: true } : open ? { label: 'End', onClick: () => void ask(socket.closeCheck(requestId), ifOver), disabled: busy, soft: true } : { label: 'Done', onClick: done, /* What was found is the thing to press. */ soft: findingsOf(outcomes).length > 0 }}
      secondary={open && !request.byApp ? { label: 'Withdraw', onClick: () => void ask(socket.closeCheck(requestId, true), ifOver), disabled: busy } : undefined}
      aria-label={`${request.label}, ${open ? 'asked' : 'result'}`}
      className={WIDE_CARD}
    >
      {open ? <Hint>{request.byApp ? 'What it decides waits for the number. Roll has the app roll it. I settle it by hand ends the request, and what it decides is yours.' : 'End closes it with what was rolled. Withdraw takes it back.'}</Hint> : null}
    </PromptCard>
  );
}

// ---- the DM's own rules ----

/** Creatures that have just been summoned, and what a feature of their summoner gives them: put on with Apply. */
function BoonsCard({ card, socket }: { card: EventPromptCard; socket: TableCardSocket }) {
  const { busy, ask } = useAsk();
  const close = async (apply?: true) => { if (await ask(apply ? socket.closeEventPrompt(card.id, apply) : socket.closeEventPrompt(card.id))) useTableCards.getState().eventClosed(card.id); };
  const name = card.who?.name ?? 'Creatures';
  return (
    <PromptCard
      title="Summoned creatures"
      icon={PawPrint}
      lead={<><What>{listed(card.labels)}</What> changes <Who>{name}</Who></>}
      note={card.note ?? 'Each by its own numbers.'}
      primary={{ label: 'Apply', onClick: () => void close(true), disabled: busy }}
      secondary={{ label: 'Leave as it is', onClick: () => void close(), disabled: busy }}
      aria-label={`Summoned creatures: ${name}`}
      className={CARD}
    />
  );
}

export function EventCard(props: { card: EventPromptCard; socket: TableCardSocket; campaignId: string }) {
  return props.card.boons ? <BoonsCard {...props} /> : <ReminderCard {...props} />;
}

function ReminderCard({ card, socket, campaignId }: { card: EventPromptCard; socket: TableCardSocket; campaignId: string }) {
  const { who, more } = card;
  const { busy, ask } = useAsk();
  const { showToast } = useToast();
  const [askedFor, setAskedFor] = useState<readonly number[]>([]);
  const [rolling, setRolling] = useState(false);
  const [rolled, setRolled] = useState<Record<number, TableRoll>>({});
  const [atOnce, setAtOnce] = useState<readonly number[]>([]);
  const entries: Array<EventAsks & { label: string }> = card.entries ?? (who ? [{ label: card.labels[0] ?? 'Reminder', save: card.save, tableId: card.tableId, note: card.note }] : []);
  // A card of one entry says its label in the lead alone, and has no row where there is nothing to do.
  const several = entries.length > 1;
  const rows = entries.map((entry, i) => ({ ...entry, i, title: several ? entry.label : entry.note ?? (entry.save ? 'Saving throw' : 'Random table') })).filter((e) => several || e.save || e.tableId || e.note);
  const target = who?.characterId ? { characterId: who.characterId } : who?.tokenId ? { tokenId: who.tokenId } : null;
  const askSave = async (i: number, save: NonNullable<EventAsks['save']>) => {
    if (!target) return;
    const done = await ask(socket.requestCheck({ targets: [target], check: { kind: 'save', ability: save.ability }, ...(save.dc !== undefined && { dc: save.dc }) }));
    if (done) setAskedFor((was) => [...was, i]);
  };
  const rollTable = async (i: number, tableId: string) => {
    setRolling(true);
    try {
      // With effects on Automatic what it does happens to the card's creature at once, and once for the card, whichever DM rolls.
      const result = await api.rollCampaignTable(campaignId, tableId, false, target ? [target] : [], `${card.id}:${i}`);
      setRolled((was) => ({ ...was, [i]: result }));
      if (result.applied) setAtOnce((was) => [...was, i]);
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'The table was not rolled.', 'error');
    } finally {
      setRolling(false);
    }
  };
  const applyRolled = async (i: number, { rollId, damage, healing, effects }: TableRoll) => {
    if (!target) return;
    setRolling(true);
    try {
      const applied = await api.applyTableResult(campaignId, { requestId: rollId, targets: [target], ...(damage && { damage }), ...(healing && { healing }), ...(effects && { effects }) });
      setRolled((was) => ({ ...was, [i]: { ...was[i], applied } }));
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'No answer from the server. Press Apply again, it is applied once.', 'error');
    } finally {
      setRolling(false);
    }
  };
  // Held no longer by the server after a restart, it still closes here.
  const close = async () => { if (await ask(socket.closeEventPrompt(card.id))) useTableCards.getState().eventClosed(card.id); };
  return (
    <PromptCard
      title="Reminder"
      icon={BellRing}
      lead={who ? <><Who>{who.name}</Who>: <What>{listed(card.labels)}</What></> : `${many(more ?? 0, 'more reminder')} at once`}
      note={who ? undefined : 'They are not listed one by one.'}
      row={rows.length > 0 && (
        <li className="list-none">
          {rows.map(({ i, title, ...entry }) => (
            <Row key={i} stack="always" title={title} data-event-entry
              line={(entry.save || (several && entry.note) || rolled[i]) && (
                <span className="flex flex-col gap-2">
                  {entry.save && (entry.save.dc !== undefined ? <DcPart save dc={entry.save.dc} ability={abilityOf(entry.save.ability)} /> : <AbilityWord ability={abilityOf(entry.save.ability)} />)}
                  {several && entry.note && <span className="whitespace-pre-line">{entry.note}</span>}
                  {rolled[i] && (
                    <span role="status" className="flex flex-col gap-2 text-ink">
                      {rolled[i].steps.map((step, n) => <span key={n}>{`${step.tableName}, ${step.roll}: ${step.result}`}</span>)}
                      {rolled[i].steps.length === 0 && <span>The table gave nothing.</span>}
                      {(rolled[i].truncated || !!rolled[i].missing?.length) && <span className="text-ink-muted">A further table was not rolled.</span>}
                      {doesWords(rolled[i]).length > 0 && <span>{rolled[i].applied ? appliedWords(rolled[i].applied!) : `${who!.name} gets ${listed(doesWords(rolled[i]))}.`}</span>}
                      {rolled[i].applyError && <span className="text-danger-ink">{asSentence(rolled[i].applyError!)}</span>}
                    </span>
                  )}
                </span>
              )}
              trailing={(entry.save || entry.tableId) && (
                <span className="flex flex-wrap gap-2 *:flex-1">
                  {entry.save && target && <Button variant="soft" icon={ShieldCheck} disabled={busy || askedFor.includes(i)} onClick={() => void askSave(i, entry.save!)}>{askedFor.includes(i) ? 'Asked' : 'Ask for save'}</Button>}
                  {entry.tableId && <Button variant="soft" icon={Dices} disabled={rolling || atOnce.includes(i)} onClick={() => void rollTable(i, entry.tableId!)}>Roll on table</Button>}
                  {target && rolled[i] && !rolled[i].applied && doesWords(rolled[i]).length > 0 && <Button variant="soft-accent" icon={Zap} disabled={rolling} onClick={() => void applyRolled(i, rolled[i])}>Apply</Button>}
                </span>
              )} />
          ))}
        </li>
      )}
      primary={{ label: 'Close', onClick: () => void close(), disabled: busy, soft: true }}
      aria-label={who ? `Reminder for ${who.name}` : 'More reminders'}
      className={CARD}
    />
  );
}

// ---- a lair's turn, legendary actions ----

/** The most the server takes as an action's words (validators/initiative.ts). */
const LAIR_ACTION_MAX = 200;
interface LairOption { action: string; title: string; line?: string }

/**
 * A lair's actions to choose from: the named ones, and of a text without names (an import's) each line that starts with "- ". What such
 * a text says before its list stands above the choice.
 */
export function lairOptions(entries: ReadonlyArray<{ name: string; description: string }>): { intro: string[]; options: LairOption[] } {
  const intro: string[] = [];
  const options: LairOption[] = [];
  const cut = (words: string) => words.trim().slice(0, LAIR_ACTION_MAX).trim();
  for (const { name, description } of entries) {
    const lines = description.split('\n').map((l) => l.trim()).filter(Boolean);
    const items = lines.filter((l) => /^[-*•]\s/.test(l)).map((l) => l.replace(/^[-*•]\s+/, ''));
    if (items.length > 0) {
      intro.push(...lines.filter((l) => !/^[-*•]\s/.test(l)));
      options.push(...items.map((item) => ({ action: cut(item), title: item })));
    } else if (cut(name || description)) options.push({ action: cut(name || description), title: name || description, ...(name && description && { line: description }) });
  }
  return { intro, options };
}
const sameWords = (a: string, b: string | null) => b !== null && a.trim().toLowerCase() === b.trim().toLowerCase();

export function LairCard({ lair, held, onClose, socket }: { lair: LairNotice['lairs'][number]; held: boolean; onClose: () => void; socket: TableCardSocket }) {
  const { busy, ask } = useAsk();
  const { showToast } = useToast();
  const [picked, setPicked] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const { intro, options } = lairOptions(lair.lairActions);
  const action = options.length > 0 ? picked : words.trim() || null;
  const markUsed = async () => {
    if (!action) return;
    const done = await ask(socket.markLairAction(lair.tokenId, action));
    if (!done) return;
    // The server's sentence has no period of its own.
    if (done.warning) showToast(`${done.warning.replace(/\.$/, '')}.`, 'warning');
    onClose();
  };
  return (
    <PromptCard
      title="Lair action"
      icon={Landmark}
      lead={<><Who>{lair.name}</Who> may take a <What>lair action</What>.</>}
      note={lair.usedLast ? `Used last round: ${lair.usedLast.replace(/\.$/, '')}.` : held ? 'Initiative count 20. The turn waits.' : 'Initiative count 20 has passed.'}
      row={(
        <TargetList>
          {intro.length > 0 && <p className="py-2 text-sm text-ink-muted"><RuleText text={intro.join(' ')} /></p>}
          {options.length > 0 ? (
            <RadioList label="Lair action">
              {options.map((o, i) => (
                <RadioRow key={i} name={`lair-${lair.tokenId}`} value={o.action} checked={picked === o.action} onChange={() => setPicked(o.action)} title={o.title} line={o.line}
                  pill={sameWords(o.action, lair.usedLast) ? 'Last round' : undefined} />
              ))}
            </RadioList>
          ) : (
            <div className="py-2"><Input aria-label="What the lair does" placeholder="What the lair does" maxLength={LAIR_ACTION_MAX} value={words} onChange={(e) => setWords(e.target.value)} className="min-h-11" /></div>
          )}
        </TargetList>
      )}
      ruled
      primary={{ label: 'Use', onClick: () => void markUsed(), disabled: busy || !action }}
      secondary={{ label: 'Let pass', onClick: onClose, disabled: busy }}
      aria-label={`Lair action of ${lair.name}`}
      className={WIDE_CARD}
    >
      <Hint>{`Use marks it for this round. Play what it does by hand.${held ? ' Next turn goes on.' : ''}`}</Hint>
    </PromptCard>
  );
}

/** One line, no card to fold the others: a press puts it away. */
export function LegendaryLine({ notice, onClose }: { notice: LegendaryNotice; onClose: () => void }) {
  const left = notice.creatures.filter((c) => c.left > 0);
  if (left.length === 0) return null;
  const words = `Legendary actions left: ${left.map((c) => `${c.name} ${c.left}`).join(', ')}`;
  return (
    <TableNotice data-legendary-line>
      <Button variant="soft" className="w-full justify-between" onClick={onClose} aria-label={`${words}. Close`}><span className="min-w-0 text-left whitespace-normal">{words}</span><X aria-hidden="true" className="size-5 shrink-0 text-ink-secondary" /></Button>
    </TableNotice>
  );
}

// ---- Turn Undead ----

export function TurningCard({ card, socket }: { card: UndeadTurnCard; socket: TableCardSocket }) {
  const { busy, ask } = useAsk();
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(() => new Set());
  const { id, targets } = card;
  const title = card.feature ?? 'Turn Undead';
  const chosen = targets.length - leftOut.size;
  const toggle = (tokenId: string) => setLeftOut((was) => { const next = new Set(was); if (!next.delete(tokenId)) next.add(tokenId); return next; });
  // Taken: the server closes it on every DM's page (`undead.turn.closed`), this one too. Refused for good, it goes here.
  const answer = (choice: 'resolve' | 'skip') => void ask(socket.resolveTurning(id!, choice, choice === 'resolve' ? [...leftOut] : []), (error) => {
    if (/no longer waiting/.test(error)) useTableCards.getState().turningClosed(turningKey(card));
  });
  const about = (t: UndeadTurnCard['targets'][number]) => [
    ...creatureParts(t.challengeRating ? [`CR ${t.challengeRating}`] : []), ...(t.destroyedOnFail ? ['Destroyed on a fail'] : []),
    ...(t.advantage ? [symbolPart('Advantage', `Advantage: ${t.advantage}`)] : []),
  ];
  return (
    <PromptCard
      title={title}
      icon={Sun}
      lead={<LeadWithDc dc={card.dc} ability="wis"><Who>{card.clericName}</Who> uses <What>{title}</What></LeadWithDc>}
      note={targets.length === 0 ? <RuleText text={'No creature it affects is within 30\u00a0feet.'} /> : id === null ? 'Roll these saves by hand.' : `${many(chosen, 'creature')} to roll for. Leave out who neither sees nor hears it.`}
      row={targets.length > 0 && (
        <TargetList>
          {id === null ? (
            <ul>{targets.map((t) => <StaticLibraryRow key={t.tokenId} slots={[]} symbol={<CreatureSymbol tokenId={t.tokenId} name={t.name} />} name={t.name} parts={about(t)} />)}</ul>
          ) : (
            <CheckList label="Creatures">
              {targets.map((t) => (
                <CheckRow key={t.tokenId} checked={!leftOut.has(t.tokenId)} onChange={() => toggle(t.tokenId)} disabled={busy} lead={<CreatureSymbol tokenId={t.tokenId} name={t.name} />} title={t.name}
                  line={about(t).length > 0 && <span className="library-row-parts">{about(t).map((p, i) => <span key={i}>{p}</span>)}</span>} />
              ))}
            </CheckList>
          )}
        </TargetList>
      )}
      ruled={targets.length > 0}
      primary={id === null ? { label: 'Close', onClick: () => useTableCards.getState().turningClosed(turningKey(card)), soft: true } : { label: 'Roll saves', onClick: () => answer('resolve'), disabled: busy || chosen === 0 }}
      secondary={id === null ? undefined : { label: 'Let pass', onClick: () => answer('skip'), disabled: busy }}
      className={WIDE_CARD}
    />
  );
}

const TURNED_WORD: Record<UndeadTurned['results'][number]['outcome'], [string, string]> = {
  turned: ['Turned', 'text-success-ink'], destroyed: ['Destroyed', 'text-success-ink'], stands: ['Stands', 'text-danger-ink'], byHand: ['By hand', 'text-ink-muted'],
};

export function TurnedCard({ told, onClose }: { told: UndeadTurned; onClose: () => void }) {
  const tokens = useGameStore((s) => s.tokens);
  const title = told.feature ?? 'Turn Undead';
  // A player is sent ids alone: the names are those of the tokens on their own screen.
  const nameOf = (tokenId: string, name?: string) => name ?? (tokens[tokenId] ? tokenDisplayName(tokens[tokenId]) : 'A creature');
  const { results } = told;
  const words = <><Who>{nameOf(told.clericTokenId)}</Who> used <What>{title}</What></>;
  return (
    <PromptCard
      title={title}
      icon={Sun}
      lead={told.dc !== undefined ? <LeadWithDc dc={told.dc} ability="wis">{words}</LeadWithDc> : <>{words}.</>}
      note={results.length === 0 ? 'No creature made the save.' : undefined}
      row={results.length > 0 && (
        <TargetList>
          <ul>
            {results.map((r) => {
              const [word, tone] = TURNED_WORD[r.outcome];
              const name = nameOf(r.tokenId, r.name);
              return (
                <StaticLibraryRow key={r.tokenId} symbol={<CreatureSymbol tokenId={r.tokenId} name={name} />} name={name}
                  parts={[...(typeof r.total === 'number' ? [`Rolled ${r.total}`] : []), ...(r.note ? [r.note] : [])]}
                  slots={[inSlot(<Word tone={tone}>{word}</Word>)]} />
              );
            })}
          </ul>
        </TargetList>
      )}
      ruled={results.length > 0}
      primary={{ label: 'Done', onClick: onClose }}
      aria-label={`${title}, result`}
      className={WIDE_CARD}
    />
  );
}

// ---- as time passes ----

/** The saves diseases and poisons ask for after a long rest or as time passes, of every creature on one card. What the players do not know of is marked. */
export function SavesDueCard({ told, socket, atTable, onClose }: { told: Array<[string, ToldEvent]>; socket: Pick<TableCardSocket, 'advanceAffliction'>; /** The campaign rolls its dice at the table: the result may be given. */ atTable: boolean; onClose: () => void }) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const tokens = useGameStore((s) => s.tokens);
  const rolled = useTableCards((s) => s.dueRolled);
  const rows = told.flatMap(([key, event]) => (event.saves ?? []).map((due, i) => {
    const token = Object.values(tokens).find((t) => (event.characterId ? t.characterId === event.characterId : t.id === event.tokenId));
    // The server's line starts with the name; a character need not stand on this map.
    return { id: `${key}:${i}`, key, due, tokenId: token?.id ?? null, name: token ? tokenDisplayName(token) : event.text.split(': ')[0] };
  }));
  const open = rows.filter((r) => r.due.count > 0);
  // What still asks for a press first, so that none of it lies under the list's fade.
  const inOrder = [...open, ...rows.filter((r) => r.due.count === 0)];
  const left = open.reduce((n, r) => n + r.due.count, 0);

  /** One save; what is still owed of it, or null where the server took none. */
  const roll = async (key: string, due: DueSave, result?: 'success' | 'failure'): Promise<DueSave | null> => {
    const answer = await shownOnCard(socket.advanceAffliction({ id: due.effectId, ...(result && { result }) }));
    if (!answer.ok) {
      if (/^The server cannot roll/.test(answer.error)) rolled(key, due.effectId, { byHand: true });
      // Rolled on the token's card or by another DM, or ended.
      else if (/^Effect not found/.test(answer.error)) rolled(key, due.effectId, { count: 0, text: 'Rolled elsewhere or over.' });
      else showToast(answer.error, 'error');
      return null;
    }
    const next = { effectId: answer.id ?? due.effectId, count: answer.id && !answer.recovered ? due.count - 1 : 0, total: answer.save?.total, passed: answer.save?.passed, text: [...(due.text ? [due.text] : []), ...answer.text.map(asSentence)].join(' ') };
    rolled(key, due.effectId, next);
    return { ...due, ...next };
  };
  const run = async (work: () => Promise<unknown>) => { setBusy(true); await work(); setBusy(false); };
  const rollAll = () => run(async () => {
    for (const { key, due } of open) for (let owed: DueSave | null = due; owed && owed.count > 0;) owed = await roll(key, owed);
  });
  // A single one has its button in the row.
  const rollsAll = left > 1 && open.some((r) => !r.due.byHand);

  return (
    <PromptCard
      title="Saves due"
      icon={ShieldCheck}
      lead={left === 0 ? 'Every save is rolled.' : <><What>{many(left, 'save')}</What> against diseases and poisons {left === 1 ? 'is' : 'are'} due.</>}
      note={left === 0 ? undefined : <>{atTable && open.some((r) => !r.due.byHand) && 'Rolled at the table? Press the result. '}If you choose Not now, {open.length === 1 ? <>it stays in the creature's effects</> : <>they stay in each creature's effects</>}.</>}
      row={(
        <TargetList results={inOrder.filter((r) => typeof r.due.total === 'number' || r.due.passed !== undefined).map((r) => `${r.id}:${r.due.count}`)}>
          <ul>
            {inOrder.map(({ id, key, due, tokenId, name }) => {
              const who = `${due.name} of ${name}`;
              const byHand = due.count > 0 && (atTable || !!due.byHand);
              return (
                <StaticLibraryRow key={id} data-save-due data-result={`${id}:${due.count}`} className={CLEAR_OF_FADE}
                  symbol={<CreatureSymbol tokenId={tokenId} name={name} />}
                  name={name}
                  parts={[due.name, ...(due.hidden ? [<HiddenMark key="hidden" words="Hidden from the players" />] : []), ...(due.count > 0 ? [<DcPart key="dc" dc={due.dc} ability={abilityOf(due.ability)} save symbols={18} />] : []), ...(due.count > 1 ? [`${due.count} saves due`] : []), ...(typeof due.total === 'number' ? [`Rolled ${due.total}`] : [])]}
                  slots={due.count > 0 && due.byHand ? [] : [inSlot(due.count > 0
                    ? <Button variant={left === 1 ? 'soft-accent' : 'soft'} className="w-full" aria-label={`Roll ${who}`} disabled={busy} onClick={() => void run(() => roll(key, due))}>Roll</Button>
                    : due.count === 0 && due.passed !== undefined && <OutcomeWord outcome={due.passed ? 'success' : 'fail'} />)]}>
                  {/* What it came to is a sentence or two: the card's full width, not the column beside the result. */}
                  {(due.text || (byHand && due.byHand)) && <div className="flex flex-col gap-3 pb-3">{due.text && <Hint>{due.text}</Hint>}{byHand && due.byHand && <Hint>The app does not know this save bonus. Roll it at the table, then press the result.</Hint>}</div>}
                  {byHand && (
                    <div className="grid grid-cols-2 gap-2 pb-3">
                      <Button variant="soft" aria-label={`Success, ${who}`} disabled={busy} onClick={() => void run(() => roll(key, due, 'success'))}>Success</Button>
                      <Button variant="soft" aria-label={`Fail, ${who}`} disabled={busy} onClick={() => void run(() => roll(key, due, 'failure'))}>Fail</Button>
                    </div>
                  )}
                </StaticLibraryRow>
              );
            })}
          </ul>
        </TargetList>
      )}
      ruled
      primary={!rollsAll ? { label: left === 0 ? 'Done' : 'Not now', onClick: onClose, disabled: busy, soft: left > 0 } : { label: 'Roll all', onClick: () => void rollAll(), disabled: busy }}
      secondary={rollsAll ? { label: 'Not now', onClick: onClose, disabled: busy } : undefined}
      className={WIDE_CARD}
    />
  );
}

/** A light from somebody's gear: ten minutes before it goes out, and when it has. */
export function BurnCard({ event, onClose }: { event: ToldEvent; onClose: () => void }) {
  return <PromptCard title={event.burning!.minutesLeft > 0 ? 'Light burns low' : 'Light burned out'} icon={FlameKindling} lead={asSentence(event.text)} primary={{ label: 'Done', onClick: onClose }} className={CARD} />;
}

/** A fall that waits for the DM. Put away it can still be dealt from the creature's hit points. */
export function FallCard({ event, socket, onClose }: { event: ToldEvent; socket: Pick<TableCardSocket, 'fall'>; onClose: () => void }) {
  const { showToast } = useToast();
  const token = useGameStore((s) => (event.tokenId ? s.tokens[event.tokenId] : undefined));
  const [busy, setBusy] = useState(false);
  const [entered, setEntered] = useState('');
  const fall = event.fall as { id: string; expression: string | null; types?: true };
  const { id, expression, types } = fall;
  const total = expression && entered ? typedDice(entered, expression) : undefined;
  const ready = !busy && total !== null && !(types && expression && total === undefined);
  const land = async () => {
    if (!ready) return;
    setBusy(true);
    const answer = await socket.fall({ fallId: id, ...(total !== undefined && { typed: { total } }) });
    setBusy(false);
    // Landed by another DM: nothing is left to do here.
    if (answer.ok || answer.error === 'That fall is over') onClose();
    else showToast(answer.error, 'error');
  };
  const name = token ? tokenDisplayName(token) : 'A creature';
  return (
    <PromptCard
      title="Fall"
      icon={ArrowDownToLine}
      lead={asSentence(event.text)}
      row={expression ? (
        <StaticLibraryRow symbol={<CreatureSymbol tokenId={event.tokenId ?? null} name={name} />} name={name} parts={[`${expression} bludgeoning`]}
          slots={[{ width: TOTAL_SLOT, center: true, node: <TotalField label={`Falling damage of ${name}`} value={entered} onChange={setEntered} onEnter={() => void land()} invalid={total === null} /> }]} />
      ) : undefined}
      primary={{ label: expression ? 'Apply fall damage' : 'Land it', onClick: () => void land(), disabled: !ready }}
      secondary={{ label: 'Not now', onClick: onClose, disabled: busy }}
      className={CARD}
    >
      {expression && <Hint>{total === null ? `${expression} shows ${diceSpan(expression).join(' to ')}.` : types ? 'Roll the dice and type their total.' : 'The app rolls. Or type the total of your own dice.'}</Hint>}
    </PromptCard>
  );
}

// ---- mounted on the table page ----

interface Props { socket: TableCardSocket; isGm: boolean; campaignId: string | undefined; automation: CampaignAutomation | null | undefined }

/** Every open card of these for this member, each a table notice (TurnPrompts.tsx TableTurnPrompts). A DM's card is drawn for a DM alone. */
export function TableCards({ socket, isGm, campaignId, automation }: Props) {
  const { checks, rests, requests, events, lair, legendary, turnings, turned, told, toldClosed, lairClosed, legendaryClosed, turnedClosed } = useTableCards();
  const marks = useGameStore((s) => s.combat.lairs);
  const [passed, setPassed] = useState<readonly string[]>([]);
  const lairs = (lair?.notice.lairs ?? []).filter((l) => {
    // Used already, here or on another DM's page: the mark stands in the order.
    const round = lair!.notice.round;
    return l.used === null && !marks?.[l.tokenId]?.used?.some((u) => u.round === round) && !passed.includes(`${lair!.turnId}:${l.tokenId}`);
  });
  const due = Object.entries(told).filter(([, event]) => event.saves);
  const passLair = (tokenId: string) => {
    if (lairs.length <= 1) { setPassed([]); lairClosed(); } else setPassed((was) => [...was, `${lair!.turnId}:${tokenId}`]);
  };
  return (
    <>
      {isGm && (
        <>
          {lairs.map((l) => <TableNotice key={`${lair!.turnId}:${l.tokenId}`} data-lair-card><LairCard lair={l} held={lair!.notice.held} socket={socket} onClose={() => passLair(l.tokenId)} /></TableNotice>)}
          {legendary && <LegendaryLine notice={legendary.notice} onClose={legendaryClosed} />}
          {campaignId && Object.values(events).map((c) => <TableNotice key={c.id} data-event-card><EventCard card={c} socket={socket} campaignId={campaignId} /></TableNotice>)}
          {Object.values(turnings).map((c) => <TableNotice key={turningKey(c)} data-turning-card><TurningCard card={c} socket={socket} /></TableNotice>)}
          {Object.entries(told).map(([key, event]) => event.outcome && <TableNotice key={key} data-search-card><SearchCard event={event} socket={socket} campaignId={campaignId} onClose={() => toldClosed(key)} /></TableNotice>)}
          {Object.entries(told).map(([key, event]) => event.fall && 'id' in event.fall && <TableNotice key={`${key}:${event.fall.id}`} data-fall-card><FallCard event={event} socket={socket} onClose={() => toldClosed(key)} /></TableNotice>)}
          {due.length > 0 && <TableNotice data-saves-due><SavesDueCard told={due} socket={socket} atTable={automation?.dice === 'table'} onClose={() => due.forEach(([key]) => toldClosed(key))} /></TableNotice>}
          {Object.values(requests).map((r) => <TableNotice key={r.requestId} data-check-request><CheckRequestCard request={r} socket={socket} campaignId={campaignId} /></TableNotice>)}
        </>
      )}
      {!isGm && Object.values(rests).map((o) => <TableNotice key={o.offerId} data-rest-offer><RestOfferCard offer={o} socket={socket} /></TableNotice>)}
      {!isGm && Object.values(checks).map((p) => <TableNotice key={checkKey(p.requestId, p.creatureId)} data-check-prompt><CheckPromptCard prompt={p} socket={socket} atTable={automation?.dice === 'table'} /></TableNotice>)}
      {Object.entries(told).map(([key, event]) => event.burning && <TableNotice key={key} data-burn-card><BurnCard event={event} onClose={() => toldClosed(key)} /></TableNotice>)}
      {turned.map((t) => <TableNotice key={t.key} data-turned-card><TurnedCard told={t} onClose={() => turnedClosed(t.key)} /></TableNotice>)}
    </>
  );
}
