// Added for Mistwarden on 2026-12-18.
// ============================================
// The cards of /dev/target-pick, steps 2 to 5, built from the app's own parts
// (Row, RowGroup, Block, Button, StatusPill, PromptCard, OnOff, StateIcon, the
// damage symbols): the target pick, the save request as its owner sees it, the
// GM's list while the saves come in, and the resolved result with what each
// target takes. Nothing here is wired: the state is the fixture's.
// ============================================

import { useState } from 'react';
import { Check, Crosshair, Dices, Hourglass, Swords, X } from 'lucide-react';
import { Row, RowGroup } from '@/components/ui/Row';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import StatusPill from '@/components/ui/StatusPill';
import StateIcon from '@/components/ui/StateIcon';
import AutomationHint from '@/components/ui/AutomationHint';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import PromptCard from '@/components/ui/PromptCard';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { What, Who } from '@/components/ui/FeedLine';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { PanelHeader } from '@/components/ui/PanelHeader';
import type { CombatEvent, CombatTarget } from '@/utils/rules/effects/combatEvent';
import { cn } from '@/utils/cn';
import { formatModifier } from '@/utils/rules/fifthEdition';
import { CAP, ConsequenceMark, RingNumber, TokenRing } from './parts';
import { candidates, FACTS, ORIGIN_FT, SPELLS, tokenById, type Candidate, type SpellKey } from './data';

const ABILITY_SHORT = { dex: 'Dexterity', wis: 'Wisdom' } as const;
const bonusOf = (spell: SpellKey, id: string) => (SPELLS[spell].ability === 'dex' ? FACTS[id].dexBonus : FACTS[id].wisBonus);

// ---- step 2: the pick ----

/** `always`: the spell hits every creature in its area (SRD), so the switch is locked on. Sparing allies is a table rule (a toggle in the Rules tab), not the default. */
function CandidateRow({ c, spell, locked, always = false, onToggle }: { c: Candidate; spell: SpellKey; locked: boolean; always?: boolean; onToggle?: (id: string) => void }) {
  const off = c.blocked !== null;
  const line = off ? c.blocked : spell === 'fireball' ? `${c.feet} ft from the point` : `${c.feet} ft from you`;
  return (
    <Row role="listitem" lead={<TokenRing token={c.token} />} title={c.token.name} line={line} tag={c.ally ? 'Ally' : undefined} off={off}
      trailing={off ? undefined : <OnOff label={`Target ${c.token.name}`} checked={c.chosen} onChange={() => onToggle?.(c.token.id)} disabled={always || (locked && !c.chosen)} />}
      data-candidate={c.token.id} />
  );
}

export function PickCard({ spell, picked, onToggle }: { spell: SpellKey; picked: readonly string[]; onToggle?: (id: string) => void }) {
  const s = SPELLS[spell];
  const list = candidates(spell).map((c) => ({ ...c, chosen: !c.blocked && picked.includes(c.token.id) }));
  const chosen = list.filter((c) => c.chosen);
  const open = list.filter((c) => !c.blocked);
  const blocked = list.filter((c) => c.blocked);
  const full = s.count !== null && chosen.length >= s.count;
  const allies = chosen.filter((c) => c.ally).length;
  return (
    <section aria-label={`${s.name}, choose targets`} className="flex min-h-0 flex-col" data-card="pick">
      <PanelHeader icon={Crosshair} title={s.name} subtitle={`${s.level === s.slot ? '' : 'Cast at '}${['', '1st', '2nd', '3rd'][s.slot]} level, choose targets`} />
      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-4 pb-4 pt-2">
        <Block>
          <BlockHeader icon={Swords} count={s.count !== null ? `${chosen.length} of ${s.count}` : `${chosen.length}`}>Targets</BlockHeader>
          <Hint>
            {spell === 'fireball'
              ? `Everyone in the ${s.area!.sizeFt}-foot sphere is chosen. The point is ${ORIGIN_FT()} ft from you, within ${s.range} ft.`
              : `Up to ${s.count} humanoids within ${s.range} ft. A higher slot adds one target per level.`}
          </Hint>
        </Block>
        <div role="list">
          <RowGroup title={spell === 'fireball' ? 'In the area' : 'Within range'} count={open.length}>
            {open.map((c) => <CandidateRow key={c.token.id} c={c} spell={spell} locked={full} always={spell === 'fireball'} onToggle={onToggle} />)}
          </RowGroup>
          <RowGroup title={spell === 'fireball' ? 'Outside the area' : 'Cannot be chosen'} count={blocked.length}>
            {blocked.map((c) => <CandidateRow key={c.token.id} c={c} spell={spell} locked onToggle={onToggle} />)}
          </RowGroup>
        </div>
      </div>
      {/* The action stays in view while the list scrolls. */}
      <div className="flex shrink-0 flex-col gap-3 px-4 pb-4 pt-4">
        <div className="flex flex-col gap-3">
          {allies > 0 && <Hint className="text-warning-ink">{allies === 1 ? 'One ally is in the area.' : `${allies} allies are in the area.`} {spell === 'fireball' ? 'The spell hits every creature in it.' : 'Allies can be chosen.'}</Hint>}
          <div className="grid grid-cols-2 gap-3">
            <Button variant="soft-accent" disabled={chosen.length === 0}>{spell === 'fireball' ? `Cast, ${chosen.length} saves` : `Cast on ${chosen.length}`}</Button>
            <Button variant="soft">Cancel</Button>
          </div>
          <AutomationHint ruleKey="slotsOnCast">{s.damage ? 'The slot is spent and the damage rolled with the cast.' : 'The slot is spent with the cast.'}</AutomationHint>
        </div>
      </div>
    </section>
  );
}

// ---- step 3: the save request, as the target's owner sees it ----

export function SavePrompt({ spell, target, dc, left }: { spell: SpellKey; target: CombatTarget; dc: number; left: number }) {
  const s = SPELLS[spell];
  const id = target.creature.tokenId;
  const bonus = bonusOf(spell, id);
  const token = tokenById(id);
  const [byHand, setByHand] = useState('');
  return (
    <PromptCard
      title="Saving throw"
      countdown={{ left, total: 60 }}
      lead={<><Who>Maren</Who> casts <What>{s.name}</What> at you</>}
      note={`${ABILITY_SHORT[s.ability as 'dex' | 'wis']} save against DC ${dc}. ${s.damage ? 'A fail takes the full damage, a success half.' : 'A fail leaves you paralyzed.'}`}
      row={<StaticLibraryRow symbol={<TokenRing token={token} />} name={token.name} parts={[`${ABILITY_SHORT[s.ability as 'dex' | 'wis']} ${formatModifier(bonus)}`, 'Advantage: none']} slots={[{ width: 80, node: <StatusPill size="md" tone="warn" className="w-full justify-center">Your save</StatusPill> }]} />}
      primary={{ label: 'Roll save', onClick: () => {} }}
      secondary={{ label: 'Let it fail', onClick: () => {} }}
      className="w-full"
    >
      <div className="flex items-center gap-3" data-by-hand>
        <div className="w-20 shrink-0"><Input aria-label="d20 rolled by hand" inputMode="numeric" placeholder="d20" maxLength={2} value={byHand} onChange={(e) => setByHand(e.target.value)} className="min-h-11 text-center" /></div>
        <Hint className="min-w-0 flex-1">Real dice? Type the d20.</Hint>
      </div>
      <AutomationHint ruleKey="dice">The DM and the app roll for creatures.</AutomationHint>
    </PromptCard>
  );
}

// ---- step 4: the GM's list while the saves come in ----

const STATUS_SLOT = 80;
const ACTION_SLOT = 88;

export function SavesCard({ spell, event, waiting, left, opened = false }: { spell: SpellKey; event: CombatEvent; waiting: readonly string[]; left: number; /** The result card is open over the map: the buttons have nothing left to do. */ opened?: boolean }) {
  const s = SPELLS[spell];
  const done = event.targets.length - waiting.length;
  return (
    <section aria-label={`${s.name}, saves`} className="flex min-h-0 flex-col" data-card="saves">
      <PanelHeader icon={Dices} title={s.name} subtitle={`${ABILITY_SHORT[s.ability as 'dex' | 'wis']} save, DC ${s.dc}`} count={undefined} />
      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-4 pb-4 pt-2">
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
            const own = token.controlledBy !== null;
            return (
              <Row key={id} as="li" lead={<TokenRing token={token}>{!pending && t.roll ? <RingNumber>{t.roll.total}</RingNumber> : undefined}</TokenRing>} title={token.name}
                line={pending ? (own ? 'Not rolled' : 'Not rolled') : `${ABILITY_SHORT[s.ability as 'dex' | 'wis']} ${t.roll!.face} ${formatModifier(bonusOf(spell, id))}`}
                data-save={id}
                trailing={(
                  <>
                    <span className="flex justify-center" style={{ width: STATUS_SLOT }}>
                      <StatusPill size="md" tone={pending ? 'muted' : t.outcome === 'success' ? 'ok' : 'danger'} className="w-full justify-center">
                        {pending ? 'Waiting' : t.outcome === 'success' ? 'Success' : 'Fail'}
                      </StatusPill>
                    </span>
                    {/* A GM's roll for a creature that has not rolled: a ghost icon button, its 44 px hit area overhanging the row. */}
                    <span className="flex justify-center" style={{ width: ACTION_SLOT }}>
                      {pending && <IconButton icon={Dices} label={`Roll the save for ${token.name}`} title={`Roll for ${token.name}`} ghost size="hit" />}
                    </span>
                  </>
                )} />
            );
          })}
        </ul>
        <div className="flex flex-col gap-3">
          {!opened && (
            <div className="grid grid-cols-2 gap-3">
              <Button variant="soft-accent" disabled>See the result</Button>
              <Button variant="soft">Resolve now</Button>
            </div>
          )}
          <AutomationHint ruleKey="dice">{opened ? 'The result opened by itself when the last save came in.' : 'The result opens by itself when every save is in.'}</AutomationHint>
        </div>
      </div>
    </section>
  );
}

// ---- step 5: resolved, what each target takes ----

/** The consequence cell of a resolved row: the damage with the rolled amount struck where something changed it, or the condition. */
function Folge({ t, rolled }: { t: CombatTarget; rolled: number | null }) {
  const hit = t.damage;
  const condition = t.consequences?.find((c) => c.kind === 'condition');
  if (hit) {
    const changed = rolled !== null && rolled !== hit.amount;
    return (
      <span className="flex items-center justify-end gap-u8 whitespace-nowrap" data-folge="damage">
        <DamageTypeIcon type="fire" size={16} />
        {changed && <span className={cn('text-base leading-5 tabular-nums text-ink-muted line-through', CAP)}>{rolled}</span>}
        <span className={cn('text-base leading-5 font-bold tabular-nums text-ink', CAP)}>{hit.amount}</span>
        {hit.half && <ConsequenceMark kind="half" />}
        {hit.defenses.map((level) => level !== 'both' && <ConsequenceMark key={level} kind={level} />)}
      </span>
    );
  }
  if (condition && condition.kind === 'condition') {
    return (
      <span className="flex items-center justify-end gap-u8 whitespace-nowrap" data-folge="condition">
        <StateIcon name={condition.condition} size={16} className="text-warning-ink" />
        <span className={cn('text-base leading-5 font-bold capitalize text-ink', CAP)}>{condition.condition}</span>
      </span>
    );
  }
  return <span className={cn('text-sm text-ink-muted', CAP)}>No effect</span>;
}

export function ResultCard({ spell, event, auto }: { spell: SpellKey; event: CombatEvent; auto: boolean }) {
  const s = SPELLS[spell];
  const rolled = event.damage?.total ?? null;
  const total = event.targets.reduce((n, t) => n + (t.damage?.amount ?? 0), 0);
  const conditions = event.targets.filter((t) => t.consequences?.length).length;
  const verb = s.damage ? `Apply ${total} damage` : `Apply Paralyzed to ${conditions}`;
  const rows = event.targets.map((t) => {
    const id = t.creature.tokenId;
    const token = tokenById(id);
    return (
      <Row key={id} as="li" lead={<TokenRing token={token}><RingNumber>{t.roll!.total}</RingNumber></TokenRing>} title={token.name}
        // On a narrow card the consequence is a part of the second line (whole parts wrap, none is hidden); from 30 rem it has its column.
        line={(
          <>
            {`${ABILITY_SHORT[s.ability as 'dex' | 'wis']} ${t.roll!.face} ${formatModifier(bonusOf(spell, id))} against ${s.dc}`}
            <span className="ml-3 inline-block align-top @min-[30rem]:hidden"><Folge t={t} rolled={rolled} /></span>
          </>
        )} data-result={id}
        trailing={(
          <>
            <span className="flex justify-center" style={{ width: STATUS_SLOT }}>
              <StatusPill size="md" tone={t.outcome === 'success' ? 'ok' : 'danger'} icon={t.outcome === 'success' ? Check : X} className="w-full justify-center">{t.outcome === 'success' ? 'Success' : 'Fail'}</StatusPill>
            </span>
            <span className="hidden min-w-[8.5rem] justify-end @min-[30rem]:flex"><Folge t={t} rolled={rolled} /></span>
          </>
        )} />
    );
  });
  // The reaction card's frame (PromptCard): head, lead and note, the rows, the buttons, the hints. Wider than a prompt: the rows carry two columns.
  return (
    <PromptCard
      title={s.name}
      lead={<><Who>Maren</Who> casts <What>{s.name}</What></>}
      note={rolled !== null ? `${rolled} fire damage rolled, ${s.onSuccess === 'half' ? 'half on a passed save' : 'none on a passed save'}` : `${ABILITY_SHORT[s.ability as 'dex' | 'wis']} save, DC ${s.dc}`}
      row={rows}
      primary={auto ? { label: 'Done', onClick: () => {} } : { label: verb, onClick: () => {} }}
      secondary={auto ? undefined : { label: s.damage ? 'Edit amounts' : 'Do not apply', onClick: () => {} }}
      aria-label={`${s.name}, result`}
      className="@container w-full max-w-[40rem]"
    >
      {s.damage ? <AutomationHint ruleKey="damageDefenses">{auto ? 'Applied by the app, resistances and immunities included.' : 'Resistances and immunities are applied by the app. Nothing changes until you apply.'}</AutomationHint>
        : <AutomationHint ruleKey="effects">{auto ? 'The condition was set by the app.' : 'The condition waits for you.'}</AutomationHint>}
    </PromptCard>
  );
}
