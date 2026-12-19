// Added for Mistwarden on 2026-12-18.
// ============================================
// The cards of /dev/target-pick, steps 2 to 5, built from the app's own parts
// (Row, RowGroup, Block, Button, PromptCard, OnOff, StateIcon, the
// damage symbols): the target pick, the save request as its owner sees it, the
// GM's list while the saves come in, and the resolved result with what each
// target takes. Nothing here is wired: the state is the fixture's.
// ============================================

import { useState, type CSSProperties, type ReactNode } from 'react';
import { Check, ChevronDown, CircleCheckBig, Dices, Hourglass, ShieldCheck, Shirt, Sparkles, WandSparkles } from 'lucide-react';
import { DieIcon } from '@/components/ui/DieButton';
import { Row, RowGroup } from '@/components/ui/Row';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import StateIcon from '@/components/ui/StateIcon';
import AutomationHint from '@/components/ui/AutomationHint';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import PromptCard from '@/components/ui/PromptCard';
import { OnOff, ROW, RowLabel, SettingsCard, SettingsRow } from '@/components/ui/SettingsBlocks';
import { NUMBER_BOX } from '@/components/campaign/CampaignSettings';
import { What, Who } from '@/components/ui/FeedLine';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { PanelHeader } from '@/components/ui/PanelHeader';
import type { CombatEvent, CombatTarget } from '@/utils/rules/effects/combatEvent';
import { cn } from '@/utils/cn';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import { formatModifier } from '@/utils/rules/fifthEdition';
import { OutcomeWord } from '@/components/campaign/DiceResult';
import OnLine from '@/components/ui/OnLine';
import { AbilityWord, CAP, ConsequenceMark, DcPart, Dist, Parts, RingNumber, TokenRing, WaitingWord, YourSaveWord } from './parts';
import { DamageOnLine, type DamageLook } from './Log';
import { candidates, FACTS, saveTerms, SPELLS, tokenById, type Candidate, type SpellKey } from './data';

type Ab = 'dex' | 'wis';
/** "[d20] 8 +3": the rolled face and the sum of the bonuses (Robin 18.12., 04: the ability stands once, in the head). */
function SaveLine({ face, bonus }: { face: number; bonus: number }) {
  return (
    <span className="whitespace-nowrap">
      <DieIcon face={20} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />
      {face} {formatModifier(bonus)}
    </span>
  );
}

/** "[target] DC 15 [DEX] save": the DC and the save once, in a card's head, the DC first as everywhere (Robin 18.12., 04/05, 06c). */
function SaveHead({ ability, dc }: { ability: Ab; dc: number }) {
  return <span className="whitespace-nowrap"><DcPart dc={dc} ability={ability} /> save</span>;
}

/**
 * The cast's DC and ability at the end of a card's lead line (Robin 18.12., 04: "in the same line as Maren casts"), after the words, not
 * flush right (rules 6: no left and right halves). The gap is a space widened to 12 px, so a line too short for the pair starts it at
 * the left edge with no indent (a margin would stay); the pair itself never breaks.
 */
function LeadDc({ dc, ability }: { dc: number; ability: Ab }) {
  return <><span className="[word-spacing:.5rem]">{' '}</span><DcPart dc={dc} ability={ability} className="text-ink-secondary" /></>;
}

/**
 * Variant for Robin (brief 13b, d-r10-tk-04 "komplett nach oben rechts in die gleiche Zeile wie Maren casts"): ?dc=right puts the DC pair
 * flush right on the lead's line, on the line's capitals (both 16 px, so one cap middle); a line too short for words and pair puts the
 * pair at the start of the next line. Default: inline after the words (LeadDc).
 */
const DC_RIGHT = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('dc') === 'right';

/** A term's symbol in the breakdown. shortcut: lucide placeholders for items and spells (Shirt, Sparkles) until Robin has picked them. */
function TermIcon({ label, ability }: { label: string; ability: Ab }) {
  const cls = 'size-4 shrink-0 text-ink-secondary';
  if (/modifier|save$/.test(label)) return <AbilityIcon ability={ability === 'dex' ? 'dexterity' : 'wisdom'} size={16} className="shrink-0 text-ink-secondary" />;
  if (label === 'Proficiency') return <CircleCheckBig aria-hidden="true" strokeWidth={1.8} className={cls} />;
  if (/^Bless/.test(label)) return <Sparkles aria-hidden="true" strokeWidth={1.8} className={cls} />;
  return <Shirt aria-hidden="true" strokeWidth={1.8} className={cls} />;
}

/**
 * What a save's total is made of, opened under its row (Robin 18.12., 04 "super"): the d20, each bonus with its symbol, the total. In
 * the row's text column, framed (rules 2: opened row details). The parts are the fixture's: the server sends a save's sum only.
 */
function SaveBreakdown({ spell, id, face, total }: { spell: SpellKey; id: string; face: number; total: number }) {
  const ability = SPELLS[spell].ability as Ab;
  const line = 'flex items-center gap-u8';
  const value = cn('text-right font-semibold tabular-nums lining-nums text-ink', CAP);
  return (
    <div data-breakdown={id} className="col-span-2 col-start-2 mt-4 rounded-xl border border-ink/12 p-4 text-base leading-5">
      <dl className="m-0 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-4">
        <dt className={line}><DieIcon face={20} size={16} className="shrink-0" /><span className={CAP}>Roll</span></dt>
        <dd className={cn('m-0', value)}>{face}</dd>
        {saveTerms(spell, id).map((term) => (
          <div key={term.label} className="contents">
            <dt className={line}><TermIcon label={term.label} ability={ability} /><span className={CAP}>{term.label}</span></dt>
            <dd className={cn('m-0', value)}>{formatModifier(term.amount)}</dd>
          </div>
        ))}
      </dl>
      <hr className="my-4 border-0 border-t border-ink/12" />
      <p className="m-0 flex items-center justify-between gap-4"><span className={cn('pl-6', CAP)}>Total</span><span className={value}>{total}</span></p>
    </div>
  );
}

const bonusOf = (spell: SpellKey, id: string) => (SPELLS[spell].ability === 'dex' ? FACTS[id].dexBonus : FACTS[id].wisBonus);

// ---- step 2: the pick ----

/**
 * One creature of the pick list. Every row has its switch (rules 2: an unavailable toggle stays a switch in its slot and says why on the
 * second line). `always`: the sphere hits every creature in it (SRD), so the switch is locked on; sparing allies is a table rule (a
 * toggle in the Rules tab), not the default. `edge`: the centre is on the sphere's outline, the caster decides by hand.
 */
function CandidateRow({ c, spell, full, count, arcanaDc, onToggle }: { c: Candidate; spell: SpellKey; full: boolean; count: number | null; arcanaDc: number | null; onToggle?: (id: string) => void }) {
  const blocked = c.blocked !== null;
  const hold = spell === 'hold';
  const decided = arcanaDc !== null && c.edge;
  const locked = blocked || decided || (hold ? full && !c.chosen : !c.edge);
  // No side word: the ring's colour says friend or foe (Robin 18.12.: every row names its side or none).
  const parts: ReactNode[] = [];
  if (blocked && hold) parts.push(c.blocked);
  parts.push(<Dist key="d" ft={c.feet} />);
  if (decided) parts.push(<span key="ar" className="whitespace-nowrap"><AbilityIcon ability="intelligence" size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />Arcana {ARCANA_ROLL} against DC {arcanaDc}</span>);
  else if (!blocked && !hold && !c.edge) parts.push('Always hit');
  else if (hold && locked && !blocked) parts.push(`${count} of ${count} chosen`);
  return (
    <Row role="listitem" lead={<TokenRing token={c.token} />} title={c.token.name} line={<Parts parts={parts} />} off={blocked}
      trailing={<OnOff label={`Target ${c.token.name}`} checked={c.chosen} onChange={() => onToggle?.(c.token.id)} disabled={locked} />}
      data-candidate={c.token.id} />
  );
}

/** Maren's Arcana check for the creatures on the edge (the table rule's picture): d20 7, +4 Intelligence, +3 proficiency. */
const ARCANA_ROLL = 14;

export function PickCard({ spell, picked, onToggle, origin, dragging = false, arcanaDc = null }: { spell: SpellKey; picked: readonly string[]; onToggle?: (id: string) => void; origin?: { x: number; y: number }; dragging?: boolean; /** The table rule "an Arcana check decides the creatures on the edge" (off by default, not built): the DC the DM set, or null. */ arcanaDc?: number | null }) {
  const s = SPELLS[spell];
  const fire = spell === 'fireball';
  const list = candidates(spell, origin).map((c) => ({ ...c, chosen: !c.blocked && (fire && !c.edge ? true : picked.includes(c.token.id)) }));
  const chosen = list.filter((c) => c.chosen);
  const inside = list.filter((c) => !c.blocked && !c.edge);
  const edge = list.filter((c) => c.edge);
  const blocked = list.filter((c) => c.blocked);
  const full = s.count !== null && chosen.length >= s.count;
  const note = fire
    ? (dragging ? 'Release to place the sphere. Feet are from its point.' : 'Drag the sphere to move it. Feet are from its point.')
    : <>Up to {s.count} humanoids within <Dist ft={s.range} />. A higher slot adds one target per level.</>;
  const row = (c: Candidate) => <CandidateRow key={c.token.id} c={c} spell={spell} full={full} count={s.count} arcanaDc={arcanaDc} onToggle={onToggle} />;
  return (
    <section aria-label={`${s.name}, choose targets`} className="flex min-h-0 flex-1 flex-col" data-card="pick">
      <PanelHeader icon={WandSparkles} title={s.name} subtitle={`${s.level === s.slot ? '' : 'Cast at '}${['', '1st', '2nd', '3rd'][s.slot]} level, ${fire && dragging ? 'place the sphere' : 'choose targets'}`} />
      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-4 pb-4 pt-4" data-scroll="pick">
        <div role="list">
          <RowGroup title={fire ? 'In the area' : 'Within range'} count={inside.length} note={note}>{inside.map(row)}</RowGroup>
          {edge.length > 0 && <RowGroup title="On the edge" count={edge.length}>{edge.map(row)}</RowGroup>}
          <RowGroup title={fire ? 'Outside the area' : 'Cannot be chosen'} count={blocked.length}>{blocked.map(row)}</RowGroup>
        </div>
      </div>
      {/* The action stays in view while the list scrolls. */}
      <div className="flex shrink-0 flex-col gap-3 px-4 pb-4 pt-4">
        <div className="grid grid-cols-2 gap-3">
          <Button variant="soft-accent" disabled={chosen.length === 0 || dragging}>{`Cast on ${chosen.length} ${chosen.length === 1 ? 'target' : 'targets'}`}</Button>
          <Button variant="soft">Cancel</Button>
        </div>
      </div>
    </section>
  );
}

/**
 * The table rule behind 02c as the DM sets it in the campaign's Rules tab (not built): the switch, and while it is on the DC of the
 * Arcana check, a number box (the Chat card's pattern: a row that shows only while its switch is on).
 */
export function ArcanaRuleCard({ dc, onDc }: { dc: number; onDc: (dc: number) => void }) {
  const [text, setText] = useState(String(dc));
  return (
    <SettingsCard title="Table rules" note="Rules tab, Spell areas." frame className="w-full">
      <SettingsRow label="Arcana decides the edge" hint="A creature the area only touches is hit when the caster's Arcana check meets the DC.">
        <OnOff label="Arcana decides the edge" checked onChange={() => {}} />
      </SettingsRow>
      <div className={ROW}>
        <RowLabel label={<label htmlFor="tp-arcana-dc">DC of the Arcana check</label>} hint="You set it per campaign." />
        <Input id="tp-arcana-dc" type="number" inputMode="numeric" min={1} max={30} value={text} onChange={(e) => setText(e.target.value)}
          onBlur={() => { const n = Number(text); if (n >= 1 && n <= 30) onDc(n); else setText(String(dc)); }} className={NUMBER_BOX} />
      </div>
    </SettingsCard>
  );
}

// ---- step 3: the save request, as the target's owner sees it ----

export function SavePrompt({ spell, target, dc, left }: { spell: SpellKey; target: CombatTarget; dc: number; left: number }) {
  const s = SPELLS[spell];
  const id = target.creature.tokenId;
  const bonus = bonusOf(spell, id);
  const token = tokenById(id);
  const ability = s.ability as Ab;
  const [byHand, setByHand] = useState('');
  return (
    <PromptCard
      title="Saving throw"
      icon={ShieldCheck}
      countdown={{ left, total: 60 }}
      lead={DC_RIGHT
        ? (
          // Both parts trimmed to their capitals (the lead's own trim stops at a flex box): one cap top, one cap middle (both 16 px); a wrapped
          // pair 8 px (the scale's step) under the words' baseline; a wrapped 16/20 line has 8.5, off the scale.
          <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2" data-dc-right="">
            <span className={CAP}><Who>Maren</Who> casts <WandSparkles aria-hidden="true" strokeWidth={1.6} className="mx-0.5 inline-block size-4 [vertical-align:calc(.35em-7px)] text-ink" /><What>{s.name}</What> at you<span className="sr-only">,</span></span>
            <DcPart dc={dc} ability={ability} className={cn('text-ink-secondary', CAP)} />
          </span>
        )
        : <><Who>Maren</Who> casts <WandSparkles aria-hidden="true" strokeWidth={1.6} className="mx-0.5 inline-block size-4 [vertical-align:calc(.35em-7px)] text-ink" /><What>{s.name}</What> at you<LeadDc dc={dc} ability={ability} /></>}
      note={s.damage ? 'A fail takes the full damage, a success half.' : 'A fail leaves you paralyzed.'}
      row={<StaticLibraryRow symbol={<TokenRing token={token} />} name={token.name} parts={[<><AbilityWord ability={ability} /> {formatModifier(bonus)}</>, 'Advantage: none']} slots={[{ width: STATUS_SLOT, node: <span className="flex justify-center"><YourSaveWord /></span> }]} />}
      primary={{ label: 'Roll save', onClick: () => {} }}
      secondary={{ label: 'Let it fail', onClick: () => {} }}
      className="w-full"
    >
      <div className="flex items-center gap-3" data-by-hand>
        <div className="w-20 shrink-0"><Input aria-label="d20 rolled by hand" inputMode="numeric" placeholder="d20" maxLength={2} value={byHand} onChange={(e) => setByHand(e.target.value)} className="min-h-11 text-center" /></div>
        <Hint className="min-w-0 flex-1"><span className="inline-flex items-center gap-u4"><DieIcon face={20} size={14} className="shrink-0" />Real dice? Type the d20.</span></Hint>
      </div>
      <AutomationHint ruleKey="dice">If the time runs out, the app rolls for you.</AutomationHint>
    </PromptCard>
  );
}

// ---- step 4: the GM's list while the saves come in ----

const STATUS_SLOT = 96;
const ACTION_SLOT = 44;

/** The save's outcome in the GM's list and in the result: the log's outcome word (Success, Fail) or the muted "Waiting", centred in one slot. No pill (Robin 18.12., step 4). */
function OutcomePill({ outcome }: { outcome: 'success' | 'fail' | null | undefined }) {
  return <span className="flex justify-center" style={{ width: STATUS_SLOT }}>{outcome ? <OutcomeWord outcome={outcome} /> : <WaitingWord />}</span>;
}

export function SavesCard({ spell, event, waiting, left, opened = false, open: openFirst = [] }: { spell: SpellKey; event: CombatEvent; waiting: readonly string[]; left: number; /** The result card is open over the map: the buttons have nothing left to do. */ opened?: boolean; /** Rows whose breakdown is open (the picture's). */ open?: readonly string[] }) {
  const s = SPELLS[spell];
  const done = event.targets.length - waiting.length;
  const [shown, setShown] = useState<readonly string[]>(openFirst);
  return (
    <section aria-label={`${s.name}, saves`} className="flex min-h-0 flex-1 flex-col" data-card="saves">
      <PanelHeader icon={Dices} title={s.name} subtitle={<SaveHead ability={s.ability as Ab} dc={s.dc} />} count={undefined} />
      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-4 pb-4 pt-3">
        <Block>
          <BlockHeader icon={Hourglass} count={`${done} of ${event.targets.length}`}>Saves</BlockHeader>
          <Hint>
            {waiting.length ? `Waiting for ${waiting.map((id) => tokenById(id).name).join(' and ')}. The app rolls for them in ${left} s.` : 'Every save is in.'}
          </Hint>
        </Block>
        <ul className="row-list row-list-ruled">
          {event.targets.map((t) => {
            const id = t.creature.tokenId;
            const token = tokenById(id);
            const pending = waiting.includes(id);
            const isOpen = !pending && shown.includes(id);
            return (
              <Row key={id} as="li" lead={<TokenRing token={token}>{!pending && t.roll ? <RingNumber>{t.roll.total}</RingNumber> : undefined}</TokenRing>} title={token.name}
                line={pending ? 'Not rolled' : <SaveLine face={t.roll!.face as number} bonus={bonusOf(spell, id)} />}
                data-save={id}
                trailing={(
                  <>
                    <OutcomePill outcome={pending ? null : t.outcome as 'success' | 'fail'} />
                    {/* A GM's roll for a creature that has not rolled: a ghost icon button, its 44 px hit area overhanging the row. */}
                    <span className="flex justify-center" style={{ width: ACTION_SLOT }}>
                      {pending
                        ? <IconButton icon={Dices} label={`Roll the save for ${token.name}`} title={`Roll for ${token.name}`} ghost size="hit" />
                        : <IconButton icon={ChevronDown} label={`What ${token.name}'s save is made of`} aria-expanded={isOpen} ghost size="hit" className={cn('[&_svg]:transition-transform', isOpen && '[&_svg]:rotate-180')}
                          onClick={() => setShown((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))} />}
                    </span>
                  </>
                )}>
                {isOpen && t.roll && <SaveBreakdown spell={spell} id={id} face={t.roll.face as number} total={t.roll.total} />}
              </Row>
            );
          })}
        </ul>
        <div className="flex flex-col gap-3">
          {!opened && <Button variant="soft">Resolve now</Button>}
          <AutomationHint ruleKey="dice">{opened ? 'The result opened by itself when the last save came in.' : 'The result opens by itself when every save is in.'}</AutomationHint>
        </div>
      </div>
    </section>
  );
}

// ---- step 5: resolved, what each target takes ----

/**
 * The consequence column's slots (Z4, Robin 18.12.): the marks (half, a defense) FIRST, then the rolled amount struck, the damage
 * symbol and the amount. One width each and each centred on its own line, so every row stands on the same x (rules 2: value columns).
 */
const FOLGE = 'grid grid-cols-[2.5rem_1.75rem_1rem_1.75rem] items-center justify-items-center gap-x-u8 whitespace-nowrap';
/** The whole consequence column: the slots' widths and gaps. A condition or "No effect" is centred in the same width. */
const FOLGE_W = 'w-[8.5rem]';

/** The consequence cell of a resolved row: the damage with the rolled amount struck where something changed it, or the condition. `words` (the card's conditions): in the column, the condition's word on the column's line in a box as wide as the longest, its symbol in the slot left of the box (Robin 18.12., 05c; OnLine). */
function Folge({ t, rolled, words, digits, dmg }: { t: CombatTarget; rolled: number | null; words?: string[]; /** In the column: the card's longest amount (one box for every amount). */ digits?: number; dmg?: DamageLook }) {
  const hit = t.damage;
  const condition = t.consequences?.find((c) => c.kind === 'condition');
  // In the column: the amount on the column's line, its symbol in the slot, the struck sum and the marks under it (the log's DamageOnLine, brief 13b).
  if (hit && digits) {
    return <span className={cn('flex', FOLGE_W)} style={{ '--dmg-digits': `${digits}ch` } as CSSProperties} data-folge="damage"><DamageOnLine target={t} rolled={rolled ?? undefined} type="fire" bold look={dmg} /></span>;
  }
  if (hit) {
    const changed = rolled !== null && rolled !== hit.amount;
    return (
      <span className={FOLGE} data-folge="damage">
        <span className="flex items-center justify-center gap-u4">
          {hit.half && <ConsequenceMark kind="half" />}
          {hit.defenses.map((level) => level !== 'both' && <ConsequenceMark key={level} kind={level} />)}
        </span>
        <span className={cn('text-base leading-5 tabular-nums text-ink-muted line-through', CAP)}>{changed ? rolled : ''}</span>
        <DamageTypeIcon type="fire" size={16} />
        <span className={cn('text-base leading-5 font-bold tabular-nums text-ink', CAP)}>{hit.amount}</span>
      </span>
    );
  }
  if (condition && condition.kind === 'condition' && words) {
    const word = cn('text-base leading-5 font-bold capitalize whitespace-nowrap text-ink', CAP);
    return (
      <span className={cn('flex', FOLGE_W)} data-folge="condition">
        <OnLine slot="1.5rem" symbol={<span className="mr-2 flex"><StateIcon name={condition.condition} size={16} trim className="text-warning-ink" /></span>}
          widest={words.filter((w) => w !== condition.condition).map((w) => <span key={w} className={word}>{w}</span>)}>
          <span className={word}>{condition.condition}</span>
        </OnLine>
      </span>
    );
  }
  if (condition && condition.kind === 'condition') {
    return (
      <span className={cn('inline-flex items-center justify-center gap-u8 whitespace-nowrap', FOLGE_W)} data-folge="condition">
        <StateIcon name={condition.condition} size={16} trim className="text-warning-ink" />
        <span className={cn('text-base leading-5 font-bold capitalize text-ink', CAP)}>{condition.condition}</span>
      </span>
    );
  }
  return <span className={cn('inline-block text-center text-sm text-ink-muted', FOLGE_W, CAP)}>No effect</span>;
}

export function ResultCard({ spell, event, auto, dmg }: { spell: SpellKey; event: CombatEvent; auto: boolean; dmg?: DamageLook }) {
  const s = SPELLS[spell];
  const ability = s.ability as Ab;
  const rolled = event.damage?.total ?? null;
  const total = event.targets.reduce((n, t) => n + (t.damage?.amount ?? 0), 0);
  const conditions = event.targets.filter((t) => t.consequences?.length).length;
  const digits = Math.max(1, ...event.targets.map((t) => String(t.damage?.amount ?? '').length));
  const words = [...new Set(event.targets.flatMap((t) => (t.consequences ?? []).flatMap((c) => (c.kind === 'condition' ? [c.condition] : []))))];
  const verb = s.damage ? `Apply ${total} damage` : `Apply Paralyzed to ${conditions}`;
  const rows = event.targets.map((t) => {
    const id = t.creature.tokenId;
    const token = tokenById(id);
    return (
      <Row key={id} as="li" lead={<TokenRing token={token}><RingNumber>{t.roll!.total}</RingNumber></TokenRing>} title={token.name}
        // On a narrow card the consequence is a part of the second line (whole parts wrap, none is hidden); from 30 rem it has its column.
        line={(
          <>
            <SaveLine face={t.roll!.face as number} bonus={bonusOf(spell, id)} />
            <span className="ml-3 inline-block align-top @min-[30rem]:hidden"><Folge t={t} rolled={rolled} /></span>
          </>
        )} data-result={id}
        trailing={(
          <>
            <OutcomePill outcome={t.outcome as 'success' | 'fail'} />
            <span className={cn('hidden justify-center @min-[30rem]:flex', FOLGE_W)}><Folge t={t} rolled={rolled} words={words} digits={digits} dmg={dmg} /></span>
          </>
        )} />
    );
  });
  // The reaction card's frame (PromptCard): head, lead and note, the rows, the buttons, the hints. Wider than a prompt: the rows carry two columns.
  // The DC once, in the head, with the save's ability (Robin 18.12., 05): no row repeats it.
  const lead = <><Who>Maren</Who> casts <WandSparkles aria-hidden="true" strokeWidth={1.6} className="mx-0.5 inline-block size-4 [vertical-align:calc(.35em-7px)] text-ink" /><What>{s.name}</What><LeadDc dc={s.dc} ability={ability} /></>;
  const damageNote = rolled !== null && (
    <span className="inline-flex flex-wrap items-center gap-x-u4">
      {rolled} <DamageTypeIcon type="fire" size={14} /> fire damage rolled, {s.onSuccess === 'half' ? 'half on a passed save.' : 'none on a passed save.'}
    </span>
  );
  return (
    <PromptCard
      title={auto ? `${s.name}, applied` : s.name}
      icon={WandSparkles}
      lead={lead}
      note={auto
        ? <span><Check aria-hidden="true" strokeWidth={1.8} className="mr-1 inline-block size-3.5 text-success-ink [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]" /><span className="font-semibold text-success-ink">Applied</span>{s.damage ? `, ${total} damage to ${event.targets.length} targets.` : `, Paralyzed on ${conditions}.`}</span>
        : (damageNote || <>A fail leaves the target paralyzed.</>)}
      row={rows}
      ruled
      primary={auto ? { label: 'Undo', onClick: () => {} } : { label: verb, onClick: () => {} }}
      secondary={auto ? undefined : { label: s.damage ? 'Edit amounts' : 'Do not apply', onClick: () => {} }}
      aria-label={`${s.name}, result`}
      className="@container w-full max-w-[36rem]"
    >
      {s.damage ? <AutomationHint ruleKey="damageDefenses">{auto ? 'Applied by the app, resistances and immunities included.' : 'Resistances and immunities are applied by the app. Nothing changes until you apply.'}</AutomationHint>
        : <AutomationHint ruleKey="effects">{auto ? 'The condition was set by the app.' : 'The condition waits for you.'}</AutomationHint>}
    </PromptCard>
  );
}
