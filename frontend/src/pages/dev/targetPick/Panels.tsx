// Added for Mistwarden on 2026-12-18.
// ============================================
// The target pick of /dev/target-pick (step 2), built from the app's own parts (Row, RowGroup, Button, OnOff). Nothing here is wired: the
// state is the fixture's. The cards of steps 3 to 5 are the table's own since 19.12. (components/campaign/combat/CombatCards.tsx).
// ============================================

import { useState, type ReactNode } from 'react';
import { WandSparkles } from 'lucide-react';
import { Row, RowGroup } from '@/components/ui/Row';
import Button from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { OnOff, ROW, RowLabel, SettingsCard, SettingsRow } from '@/components/ui/SettingsBlocks';
import { NUMBER_BOX } from '@/components/campaign/CampaignSettings';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { cn } from '@/utils/cn';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import { Dist, Parts, TokenRing } from './parts';
import { candidates, SPELLS, type Candidate, type SpellKey } from './data';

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
