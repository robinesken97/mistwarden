// Added for Mistwarden on 2027-01-02.
/**
 * What a feature's blocks do from its opened row (`feature.use`, utils/featureUseBlocks.ts): a slot made from points or given up for them, a price that is
 * chosen, a command to an ally, an aura or an area placed, a creature studied, an item made, dice rolled ahead. One button each with its price under it. A
 * question takes the button's place until it is answered, as the inventory's does (tab-inventory/gear.tsx GearPanel), and a creature or a point is chosen on
 * the map. The server pays and does it, and sends the sheet again, so nothing here changes the row.
 */

import { Fragment, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { useAttackTarget } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { DamageWords, Fact, FactList, FACT_ICON, PART_ICON } from '@/components/character-sheets/fifth-edition/components/FactList';
import { ForetoldRolls } from '@/components/character-sheets/fifth-edition/components/ForetoldRolls';
import { CAP } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { LogRing } from '@/components/campaign/log/parts';
import { gridFrame } from '@/components/campaign/map/layers/types';
import { EditorField } from '@/components/campaign/EditorWindow';
import { NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { Hint } from '@/components/ui/Block';
import Button, { type ButtonProps } from '@/components/ui/Button';
import ElementIcon from '@/components/ui/ElementIcon';
import { Input } from '@/components/ui/Input';
import RuleText from '@/components/ui/RuleText';
import { nameSymbol } from '@/components/ui/nameSymbol';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import TotalField from '@/components/ui/TotalField';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { shownOnCard } from '@/stores/tableCardsStore';
import { cancelTargets, chooseTargets, useTargets, type Sent, type TargetChoice } from '@/stores/targetStore';
import type { FeatureUseAck, FeatureUseRequest } from '@/types/featureUse';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { areaPivot, type AreaSpec } from '@/utils/areaGeometry';
import { cn } from '@/utils/cn';
import type { FeatureEntry } from '@/utils/featureEntries';
import { aheadCount, aheadOf, BLOCK_KINDS, blocksOf, blockWord, canPay, placedDice, priceOf, SLOTS, slotPrice, spendPrice, spendSteps, tradeLevels, type BlockKind, type Of, type Price, type TradeLevel } from '@/utils/featureUseBlocks';
import { modifierTitle } from '@/utils/itemEffects';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { diceSpan, typedDice } from '@/utils/typedTotal';
import { SheetRowButton } from '../SheetRow';
import { EARLIER_COUNTED, sending } from '../target/keptIds';
import { sentence, useAsked, type FeatureTable } from './FeatureUse';

interface BlockProps { table: FeatureTable; sheet: FifthEditionCharacterData; feature: FeatureEntry; index: number; icon: ReactElement; /** The player throws real dice. */ byHand: boolean; /** The "..." with what is pressed seldom: under the row's end control, beside the first block. */ more?: ReactNode; /** What the row's own control does, where a block's button stands beside it: a line each. */ lead?: string[]; /** Opened by the head's "Use": its button takes the focus that one had. */ focus?: boolean; /** The row's end; null until it is drawn. */ slot?: HTMLElement | null; /** A feature's one button stands there, open and closed; else the buttons stand here. */ atEnd?: boolean }
interface Kind<K extends BlockKind> extends BlockProps { block: Of<K>; which?: number }

type Without<T> = T extends unknown ? Omit<T, 'requestId' | 'characterId' | 'featureIndex' | 'featureName'> : never;
/** What a button asks for; what real dice showed is told apart, so that the same use typed anew keeps its id. */
type What = Without<FeatureUseRequest>;
type Typed = { typed?: { total: number } | number[] };
type Taken = Extract<FeatureUseAck, { ok: true }>;

/** What a studied creature was found to be, until another is: kept over the row closing and the sheet giving way to the map. */
const useStudied = create<Record<string, { tokenId: string; shown: NonNullable<Taken['shown']> }>>(() => ({}));

/** Who was charged: nobody where the DM went on with too little left. */
const chargedTo = ({ short, charged, payer }: Price): string | undefined => (short && !charged ? undefined : payer);

/** Sends a use, and says at its place why it was refused, or what it took: no price is given back by the app, so the toast says where. */
function useBlock({ table, feature, index, icon, block, which }: BlockProps & { block: Of<BlockKind>; which?: number }) {
  const { busy, once } = useAsked();
  const { showToast } = useToast();
  const [problem, setProblem] = useState('');
  const viewed = useOptionalCampaign()?.viewedMap;
  const marked = useAttackTarget(table.characterId)?.tokenId;
  const key = `block:${index}:${feature.name}:${block.kind}:${which ?? 0}`;
  const waiting = useTargets(({ choice }) => choice?.source.key === key && choice.source.sheet === table.characterId);
  const onMap = viewed && table.own?.mapId === viewed.id ? table.own : null;

  const ask = async (what: What, said: (answer: Taken) => string, payer?: string, typed?: Typed): Promise<Sent> => {
    const kept = sending(JSON.stringify(['feature.use', table.characterId, index, feature.name]), what);
    const answer = await table.socket.useFeature({ requestId: kept.id, characterId: table.characterId, featureIndex: index, featureName: feature.name, ...what, ...typed } as FeatureUseRequest);
    const lost = !answer.ok && 'local' in answer && !!answer.local;
    kept.answered({ lost, taken: answer.ok });
    if (!answer.ok) return { ok: false, error: sentence(answer.error), ...(lost && { lost }) };
    const spent = what.do !== 'spendAhead' && !(what.do === 'spend' && answer.asked) && payer;
    const back = spent && (payer.startsWith(SLOTS) ? `change the counter of ${payer} by hand` : `use the menu beside the button`);
    showToast(answer.repeated ? `${EARLIER_COUNTED}.` : `${said(answer)}${back ? ` To take it back, ${back}.` : ''}`, 'success');
    if (answer.warning) showToast(sentence(answer.warning), 'warning');
    return { ok: true, eventIds: [] };
  };
  /** Pressed here: the refusal stands under the button. True where the server took it. */
  const press = async (...args: Parameters<typeof ask>): Promise<boolean> => {
    let taken = false;
    await once(async () => {
      setProblem('');
      const answer = await ask(...args);
      taken = answer.ok;
      if (!answer.ok) setProblem(answer.error);
    });
    return taken;
  };
  const choice = (feet: number, self: boolean, side?: TargetChoice['side']) => ({
    mapId: onMap!.mapId, actorTokenId: onMap!.tokenId, secret: false, source: { key, name: feature.name, symbol: icon, sheet: table.characterId },
    self, side, reachFt: { near: feet }, without: null,
  });
  /** One creature: chosen on the map where the character stands on the one shown, else the one selected there. */
  const creature = (feet: number, self: boolean, side: TargetChoice['side'], send: (tokenId: string) => Parameters<typeof ask>, done?: () => void) => {
    setProblem('');
    if (onMap) chooseTargets({ ...choice(feet, self, side), need: { kind: 'one' }, send: async ([tokenId]) => { const answer = await ask(...send(tokenId)); if (answer.ok) done?.(); return answer; } });
    else if (marked) void press(...send(marked)).then((taken) => { if (taken) done?.(); });
    else setProblem('Select the creature on the map first.');
  };
  const point = (feet: number, range: number, send: (at: { mapId: string; at: { x: number; y: number } }) => Parameters<typeof ask>, done?: () => void) => {
    setProblem('');
    if (!onMap || !viewed) return setProblem("Open the map the character's token stands on first.");
    chooseTargets({
      ...choice(range, false), need: { kind: 'area', area: { shape: 'sphere', sizeFt: feet } },
      // The middle of the square its preview was drawn on: the server takes the point as it is.
      send: async (_, area?: AreaSpec) => {
        if (!area) return { ok: false, error: 'Choose the point on the map first.', unsent: true };
        const answer = await ask(...send({ mapId: onMap.mapId, at: areaPivot({ x: area.anchorX, y: area.anchorY }, area.exact, gridFrame(viewed)) }));
        if (answer.ok) done?.();
        return answer;
      },
    });
  };
  /** The question is left, or asked anew: what was asked for with the map's choice goes with it. */
  const leave = () => { setProblem(''); if (waiting) cancelTargets(); };
  return { busy, problem, press, creature, point, key, waiting, leave };
}

const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="text-sm text-danger-ink">{text}</p> : null);

/** A block's button: at the row's end (`atEnd`) under the word it has there closed, else here. There a double click on the closed one opens the row and no more. */
const BlockButton = ({ of: { slot, atEnd }, block, children, onClick, ...rest }: Omit<ButtonProps, 'children'> & { of: BlockProps; block: Of<BlockKind>; /** What it says among others. */ children?: string }) => (!atEnd
  ? <Button variant="soft" onClick={onClick} {...rest}>{children ?? blockWord(block)}</Button>
  : slot && createPortal(<SheetRowButton onClick={(e) => { if (e.detail < 2) onClick?.(e); }} {...rest}>{blockWord(block)}</SheetRowButton>, slot));

/** A text with the symbols of its dice and rule words. */
const worded = (text: string | undefined) => text && <RuleText text={text} />;

/** A block: its button or buttons, what it costs and does under them, a refusal last. The feature's "..." hangs 8 px under the row's end control, beside the first lines. */
const Shown = ({ buttons, of: { more, lead, slot, atEnd }, lines, problem }: { buttons: ReactNode; of: BlockProps; lines: (string | undefined | false)[]; problem: string }) => {
  const beside = more ? 'pr-14' : undefined;
  return (
    <div className="flex flex-col gap-3">
      {lead?.map((line, i) => <Hint key={line} className={i === 0 ? beside : undefined}>{worded(line)}</Hint>)}
      {atEnd ? buttons : <div className={cn('flex flex-wrap gap-2', !lead && beside)}>{buttons}</div>}
      <Hint className={atEnd ? beside : undefined}>{worded(lines.filter(Boolean).join(' '))}</Hint>
      {more && slot && createPortal(<span className="absolute top-full right-0 mt-2 flex">{more}</span>, slot)}
      <Problem text={problem} />
    </div>
  );
};

/** The question in the button's place. Its first field takes the focus, and Escape or Cancel leaves it with nothing sent. */
const Question = ({ label, verb, busy, off, problem, onBack, onSend, children }: { label: string; verb: string; busy: boolean; off: boolean; problem: string; onBack: () => void; onSend: () => void; children: ReactNode }) => (
  <div role="group" aria-label={label} className="fields-mid @container flex flex-col gap-3" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onBack(); } }}>
    <div className="flex flex-col gap-6">{children}</div>
    <Problem text={problem} />
    <div className={WINDOW_ACTIONS}>
      <Button variant="soft" onClick={onBack}>Cancel</Button>
      <Button variant="soft-accent" loading={busy} disabled={off} onClick={onSend}>{verb}</Button>
    </div>
  </div>
);

/** Whether the question stands, and that the button gets the focus back when it does no more. */
function useOpen<T>(focus = false) {
  const [open, setOpen] = useState<T | null>(null);
  const was = useRef(focus);
  return { open, back: was.current, show: (now: T | null) => { was.current = true; setOpen(now); } };
}

/** A creature by the name this viewer may use. */
const nameOf = (tokenId: string): string => { const token = useGameStore.getState().tokens[tokenId]; return token ? tokenDisplayName(token) : 'The creature'; };

/** A creature in a fact: its ring as the target bar's list has it, and its name. */
function CreatureName({ tokenId }: { tokenId: string }) {
  const token = useGameStore((s) => s.tokens[tokenId]);
  return (
    <span className="-my-2 flex items-center gap-1.5">
      <span className="flex size-6 shrink-0 items-center justify-center [&>*]:scale-60"><LogRing ring={{ kind: 'creature', token: token ?? null }} name={nameOf(tokenId)} /></span>
      <span className={CAP}>{nameOf(tokenId)}</span>
    </span>
  );
}

/** What the block does, where the feature's own text does not say it. */
const titled = (block: Of<BlockKind>, feature: FeatureEntry) => !feature.description && sentence(modifierTitle(block) ?? '');
const worthOf = ({ worth, unit }: TradeLevel) => `${worth} ${unit}${worth === 1 ? '' : 's'}`;

function TradeBlock(props: Kind<'slotTrade'>) {
  const { sheet, feature, block, which, focus } = props;
  const { busy, problem, leave, press } = useBlock(props);
  const { open: way, back, show } = useOpen<'slot' | 'points'>(focus);
  const [level, setLevel] = useState<number | null>(null);
  const ways = (['slot', 'points'] as const).flatMap((w) => { const levels = tradeLevels(sheet, feature, block, w); return levels.length > 0 ? [{ w, levels }] : []; });
  const word = (w: 'slot' | 'points') => (w === 'points' ? `Make ${ways.find((x) => x.w === w)!.levels[0].unit}s` : block.slot!.spent ? 'Regain a slot' : 'Make a slot');
  const go = (to: 'slot' | 'points' | null) => { leave(); setLevel(null); show(to); };
  const now = ways.find(({ w }) => w === way);
  if (now) {
    const can = now.levels.filter((l) => !l.no);
    const at: TradeLevel | undefined = can.find((l) => l.level === level) ?? can[0];
    const worth = (l: TradeLevel) => `${way === 'points' ? '+' : ''}${worthOf(l)}`;
    return (
      <Question label={word(now.w)} verb={word(now.w)} busy={busy} off={!at} problem={problem} onBack={() => go(null)}
        onSend={async () => {
          const said = now.w === 'points' ? `A level ${at!.level} slot became ${worthOf(at!)}.` : `Level ${at!.level} slot ${block.slot!.spent ? 'regained' : 'made'}.`;
          if (await press({ do: 'trade', way: now.w, level: at!.level, ...(which && { which }) }, () => said, chargedTo(at!.price))) go(null);
        }}>
        <EditorField label="Spell slot" hint={at && worded(now.w === 'points' ? `Gives ${worthOf(at)}. ${at.price.text?.replace('Costs ', 'Costs the slot and ') ?? 'Costs the slot.'}` : at.price.text)}>
          <Select aria-label="Spell slot" className={SELECT_BOX} value={at ? String(at.level) : ''} disabled={busy} autoFocus onChange={(e) => setLevel(Number(e.target.value))}
            optionValue={(v) => { const l = now.levels.find((x) => String(x.level) === v); return l && <span className={CAP}>{l.no ?? worth(l)}</span>; }}>
            {now.levels.map((l) => <option key={l.level} value={l.level} disabled={!!l.no}>Level {l.level} slot</option>)}
          </Select>
        </EditorField>
      </Question>
    );
  }
  const cost = block.slot && slotPrice(sheet, feature, block);
  return (
    <Shown problem={problem} of={props}
      buttons={ways.map(({ w, levels }, i) => <BlockButton key={w} of={props} block={block} autoFocus={back && i === 0} disabled={levels.every((l) => l.no)} onClick={() => go(w)}>{word(w)}</BlockButton>)}
      lines={[cost?.text && (ways.length > 1 ? `A slot ${cost.text.charAt(0).toLowerCase()}${cost.text.slice(1)}` : cost.text), ways.length > 0 && ways.every(({ levels }) => levels.every((l) => l.no === levels[0].no)) && !cost?.short && ways[0].levels[0].no && `${ways[0].levels[0].no}.`]} />
  );
}

/** What `dice` showed on the table. */
const ThrownTotal = ({ dice, value, onChange, onEnter, byHand, disabled, autoFocus }: { dice: string; value: string; onChange: (to: string) => void; onEnter: () => void; byHand: boolean; disabled: boolean; autoFocus?: boolean }) => {
  const wrong = !!value && typedDice(value, dice) === null;
  return (
    <EditorField label={worded(`Total of ${dice}`)} hint={worded(wrong ? `${dice} shows ${diceSpan(dice).join(' to ')}.` : byHand ? `Roll ${dice} and type the total.` : `Real dice? Type what ${dice} showed.`)}>
      <div className="mx-auto w-20"><TotalField label={`Total of ${dice}`} value={value} onChange={onChange} onEnter={onEnter} invalid={wrong} disabled={disabled} autoFocus={autoFocus} /></div>
    </EditorField>
  );
};

function SpendBlock(props: Kind<'chosenCost'>) {
  const { table, sheet, feature, block, which, byHand, focus } = props;
  const { busy, problem, leave, press, creature, waiting } = useBlock(props);
  const { open, back, show } = useOpen<true>(focus);
  const [picked, setPicked] = useState<number | null>(null);
  const [total, setTotal] = useState('');
  const steps = spendSteps(sheet, feature, block);
  const price = spendPrice(sheet, feature, block);
  const verb = blockWord(block);
  const side = 'heal' in block.does || 'tempHp' in block.does ? 'ally' : 'damage' in block.does || block.save ? 'foe' : undefined;
  const reset = (to: true | null) => { setTotal(''); setPicked(null); show(to); };
  const go = (to: true | null) => { leave(); reset(to); };
  if (!open) {
    return <Shown problem={problem} of={props} lines={[price.text, titled(block, feature)]} buttons={<BlockButton of={props} block={block} autoFocus={back} disabled={!canPay(price, table.isGm)} onClick={() => go(true)}/>} />;
  }
  const at = steps.find((s) => s.points === picked) ?? steps.find((s) => !s.price.short) ?? steps[0];
  const typed = at.dice && total ? typedDice(total, at.dice) : undefined;
  const wrong = typed === null;
  const still = busy || waiting;
  const off = waiting || !canPay(at.price, table.isGm) || wrong || (byHand && !!at.dice && typed === undefined);
  const send = (tokenId?: string): Parameters<typeof press> => [
    { do: 'spend', points: at.points, ...(tokenId && { target: { tokenId } }), ...(which && { which }) },
    (answer) => (answer.asked ? 'A card asks first, nothing is spent yet.' : `${feature.name} used${tokenId ? ` on ${nameOf(tokenId)}` : ''} ${block.slot ? `with a level ${at.points} slot` : `for ${at.points} ${price.unit}${at.points === 1 ? '' : 's'}`}.`),
    chargedTo(at.price), typed != null ? { typed: { total: typed } } : undefined,
  ];
  const submit = async () => {
    if (off || busy) return;
    if (block.to === 'one') { creature(block.feet ?? 5, true, side, send, () => reset(null)); return; }
    if (await press(...send())) go(null);
  };
  const names = block.slot ? 'Spell slot' : price.unit === 'use' ? 'Uses' : 'Points';
  return (
    <Question label={`${verb}: ${feature.name}`} verb={block.to === 'one' ? 'Choose target' : verb} busy={busy} off={off} problem={problem} onBack={() => go(null)} onSend={() => void submit()}>
      <EditorField label={names} hint={worded(at.price.text)}>
        <Select aria-label={names} className={SELECT_BOX} value={String(at.points)} disabled={still} autoFocus onChange={(e) => { setPicked(Number(e.target.value)); setTotal(''); }}
          optionValue={(v) => { const s = steps.find((x) => String(x.points) === v); return s && (s.dice ?? s.amount) !== undefined && <span className={CAP}>{s.dice ? worded(s.dice) : s.amount}</span>; }}>
          {steps.map((s) => <option key={s.points} value={s.points} disabled={!canPay(s.price, table.isGm)}>{block.slot ? `Level ${s.points} slot` : s.points}</option>)}
        </Select>
      </EditorField>
      {at.dice && <ThrownTotal dice={at.dice} value={total} onChange={setTotal} onEnter={() => void submit()} byHand={byHand} disabled={still} />}
    </Question>
  );
}

function OrderBlock(props: Kind<'allyActs'>) {
  const { table, sheet, feature, block, which, focus } = props;
  const { busy, problem, creature } = useBlock(props);
  const price = priceOf(sheet, feature, block);
  return <Shown problem={problem} of={props} lines={[price.text, sentence(modifierTitle(block) ?? '')]} buttons={
    <BlockButton of={props} block={block} autoFocus={focus} loading={busy} disabled={!canPay(price, table.isGm)}
      onClick={() => creature(block.feet, false, 'ally', (tokenId) => [{ do: 'order', target: { tokenId }, ...(which && { which }) }, (a) => (a.asked ? `${nameOf(tokenId)}'s player is asked.` : `${nameOf(tokenId)} has its order.`), chargedTo(price)])}/>} />;
}

function PlaceBlock(props: Kind<'placesArea'>) {
  const { table, sheet, feature, block, which, byHand, focus } = props;
  const { busy, problem, leave, point, waiting } = useBlock(props);
  const { open, back, show } = useOpen<true>(focus);
  const [total, setTotal] = useState('');
  const price = priceOf(sheet, feature, block);
  // Its temporary hit points are thrown by who throws real dice, before the point is chosen; else the app rolls them.
  const dice = byHand ? placedDice(sheet, block) : undefined;
  const reset = (to: true | null) => { setTotal(''); show(to); };
  const go = (to: true | null) => { leave(); reset(to); };
  const place = (typed?: number) => point(block.feet, block.range,
    (at) => [{ do: 'place', ...at, ...(which && { which }) }, () => `${feature.name} placed.`, chargedTo(price), typed === undefined ? undefined : { typed: { total: typed } }], () => reset(null));
  if (open && dice) {
    const typed = typedDice(total, dice);
    const off = waiting || typed === null;
    const submit = () => { if (!off && !busy) place(typed); };
    return (
      <Question label={`Place: ${feature.name}`} verb="Choose the point" busy={busy} off={off} problem={problem} onBack={() => go(null)} onSend={submit}>
        <ThrownTotal dice={dice} value={total} onChange={setTotal} onEnter={submit} byHand disabled={busy || waiting} autoFocus />
      </Question>
    );
  }
  return <Shown problem={problem} of={props} lines={[price.text, titled(block, feature)]} buttons={
    <BlockButton of={props} block={block} autoFocus={back} loading={busy} disabled={!canPay(price, table.isGm)} onClick={() => (dice ? go(true) : place())}/>} />;
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const SHOWN = [['Immune', 'immune', 'immunities'], ['Resistant', 'resisted', 'resistances'], ['Vulnerable', 'vulnerable', 'vulnerabilities']] as const;

function StudyBlock(props: Kind<'showsDefenses'>) {
  const { table, sheet, feature, block, which, focus } = props;
  const { busy, problem, creature, key: own } = useBlock(props);
  const key = `${table.characterId}:${own}`;
  const studied = useStudied((s) => s[key]);
  const price = priceOf(sheet, feature, block);
  const study = (tokenId: string): Parameters<ReturnType<typeof useBlock>['press']> => {
    const name = nameOf(tokenId);
    return [{ do: 'study', target: { tokenId }, ...(which && { which }) }, ({ shown }) => {
      if (shown) useStudied.setState({ [key]: { tokenId, shown } });
      return `${name} studied.`;
    }, chargedTo(price)];
  };
  return (
    <div className="flex flex-col gap-4">
      <Shown problem={problem} of={props} lines={[price.text, titled(block, feature)]} buttons={<BlockButton of={props} block={block} autoFocus={focus} loading={busy} disabled={!canPay(price, table.isGm)} onClick={() => creature(block.feet, false, 'foe', study)}/>} />
      {studied && (
        <FactList ruled="closed" aria-label={`What ${nameOf(studied.tokenId)} is`}>
          <Fact label="Studied"><CreatureName tokenId={studied.tokenId} /></Fact>
          {SHOWN.map(([label, symbol, list]) => (
            <Fact key={label} label={label} icon={<ElementIcon name={symbol} size={14} className={FACT_ICON} />}>
              {studied.shown[list].length > 0 ? <DamageWords text={studied.shown[list].join(', ').split(', ').map(capital).join(', ')} /> : 'Nothing'}
            </Fact>
          ))}
          <Fact label="Conditions" icon={<ElementIcon name="immune" size={14} className={FACT_ICON} />}>{studied.shown.conditions.length > 0
            ? <>Immune to {studied.shown.conditions.map(capital).map((name, i) => <Fragment key={name}>{i > 0 && ', '}<span className="whitespace-nowrap">{nameSymbol(name, { className: PART_ICON })}{name}</span></Fragment>)}</> : 'Nothing'}</Fact>
        </FactList>
      )}
    </div>
  );
}

function MakeBlock(props: Kind<'makesItem'>) {
  const { table, sheet, feature, block, which, focus } = props;
  const { busy, problem, press } = useBlock(props);
  const price = priceOf(sheet, feature, block);
  return <Shown problem={problem} of={props} lines={[price.text, titled(block, feature)]} buttons={
    <BlockButton of={props} block={block} autoFocus={focus} loading={busy} disabled={!canPay(price, table.isGm)}
      onClick={() => void press({ do: 'make', ...(which && { which }) }, () => `${block.item.name} is in the inventory.`, chargedTo(price))}/>} />;
}

function AheadBlock(props: Kind<'rollAhead'>) {
  const { table, sheet, feature, block, which, byHand, focus } = props;
  const { busy, problem, leave, press } = useBlock(props);
  const { open, back, show } = useOpen<true>(focus);
  const [faces, setFaces] = useState<string[]>([]);
  const price = priceOf(sheet, feature, {});
  const count = aheadCount(sheet, block);
  const held = aheadOf(sheet, feature).filter((d) => d.sides === block.sides);
  const go = (to: true | null) => { leave(); setFaces([]); show(to); };
  // The row shows the dice, so the window for a secret roll stays shut.
  const roll = (typed?: number[]) => shownOnCard(press({ do: 'rollAhead', ...(which && { which }) }, () => `${count}d${block.sides} rolled ahead.`, chargedTo(price), typed && { typed }));
  if (open) {
    const shown = Array.from({ length: count }, (_, i) => (/^\d+$/.test(faces[i] ?? '') ? Number(faces[i]) : NaN));
    const fits = (n: number) => n >= 1 && n <= block.sides;
    const off = !shown.every(fits);
    const submit = async () => { if (!off && !busy && await roll(shown)) go(null); };
    return (
      <Question label={`Roll ahead: ${feature.name}`} verb={blockWord(block)} busy={busy} off={off} problem={problem} onBack={() => go(null)} onSend={() => void submit()}>
        <EditorField label={worded(`What ${count}d${block.sides} showed`)} hint={worded(`Each from 1 to ${block.sides}. ${price.text ?? ''}`.trim())}>
          <div className="flex flex-wrap justify-center gap-2">
            {shown.map((n, i) => (
              <Input key={i} aria-label={`Die ${i + 1}`} inputMode="numeric" autoComplete="off" maxLength={3} autoFocus={i === 0} disabled={busy} value={faces[i] ?? ''} invalid={!!faces[i] && !fits(n)}
                onChange={(e) => setFaces(Object.assign([...faces], { [i]: e.target.value.trim() }))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(); } }} className={`${NUMBER_BOX} w-18!`} />
            ))}
          </div>
        </EditorField>
      </Question>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <Shown problem={problem} of={props} lines={[price.text, titled(block, feature), held.length > 0 && (held.length === 1 ? 'The die left is replaced.' : `The ${held.length} dice left are replaced.`)]}
        buttons={<BlockButton of={props} block={block} autoFocus={back} loading={busy} disabled={!canPay(price, table.isGm)} onClick={() => (byHand ? go(true) : void roll())}/>} />
      {held.length > 0 && (
        <ForetoldRolls name={feature.name} ahead={block} values={held.map((d) => d.value)}
          actions={{ spend: (value) => void press({ do: 'spendAhead', die: held.find((d) => d.value === value)!.id }, () => `The ${value} is used.`) }} />
      )}
    </div>
  );
}

const BLOCKS = { slotTrade: TradeBlock, chosenCost: SpendBlock, allyActs: OrderBlock, placesArea: PlaceBlock, showsDefenses: StudyBlock, makesItem: MakeBlock, rollAhead: AheadBlock };

/** The blocks of a feature, each in its row's opened part; null for a feature without one. */
export function featureBlocks({ more, lead, focus, ...props }: BlockProps): ReactElement | null {
  const blocks = BLOCK_KINDS.flatMap((kind) => blocksOf(props.sheet, props.feature, kind).map((block, which) => ({ kind, block, which })));
  if (blocks.length === 0) return null;
  return (
    <div className="flex flex-col gap-6">
      {blocks.map(({ kind, block, which }, i) => {
        const Block = BLOCKS[kind] as (p: Kind<BlockKind>) => ReactElement;
        return <Block key={`${kind}:${which}`} {...props} block={block} which={which} focus={focus && i === 0} {...(i === 0 && { more, lead })} />;
      })}
    </div>
  );
}
