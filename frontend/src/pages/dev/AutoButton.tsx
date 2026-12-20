// DRAFT (pictures only, 20.12.): /dev/auto-button, what a worked-out value is made of, shown as parts with symbols.
//   ?s=<state>   one picture state (default: all of them, each under its name)
//   ?form=line|list   the look of the info window (c) and of the three other places (ac, dc, skill); default the line
// States: a-zeile a-liste (the roll menu of an attack: to-hit and damage), b-zeile b-liste (the name line opens), c (info window),
//   ac (Armor Class panel), dc (spell save DC tile), skill (a skill's roll menu).
// The blocks are the real AttacksList, RollPanel, StatPanel and SpellcastingBlock; `autoLook`, `autoForm`, `parts`, `termForm` and
// `termsLook` are props that are off in the app.
import type { ReactNode } from 'react';
import { AttacksList } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { StatPanel } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import { SpellcastingBlock } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { Parts, damageGroup, damageNotes, hitNotes, toHitGroup, WorkNotes, type TermForm } from '@/components/character-sheets/fifth-edition/components/attackParts';
import { RollPanel } from '@/components/character-sheets/SheetRollPopup';
import { SHEET_COLUMN, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import TermParts, { TermName } from '@/components/ui/TermParts';
import { breakdown, fifthEditionArmorClassBreakdown, fifthEditionSkillBreakdown, type BreakdownTerm } from '@/utils/rules/fifthEdition';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { DerivedAttack } from '@/utils/rules/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const SHEET = {
  level: 5, proficiencyBonus: 3, speed: 30, class: 'Rogue', characterName: 'Ilse',
  stats: { strength: stat(16), dexterity: stat(16), constitution: stat(12), intelligence: stat(10), wisdom: stat(12), charisma: stat(8) },
  inventory: [
    { name: 'Quarterstaff', quantity: 1, equipped: true },
    { name: 'Longsword +1', quantity: 1, equipped: true },
    { name: 'Scale mail', quantity: 1, equipped: true, armor: { kind: 'medium', base: 14 } },
    { name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } },
  ],
  skills: { stealth: { proficient: true, expertise: true } },
  spellcasting: { ability: 'Intelligence', slots: { 1: { total: 4, expended: 0 } }, spells: [] },
  attacks: [],
} as unknown as FifthEditionCharacterData;

/** The two attacks of the pictures: a plain Quarterstaff, and a Longsword +1 that shows every case (not proficient, Bless, a rider, one off). */
function attacks(): DerivedAttack[] {
  const all = sheetDerivedAttacks(SHEET, [null, null, null, null]);
  const staff = all.find((a) => a.name === 'Quarterstaff')!;
  const sword = all.find((a) => a.name.startsWith('Longsword'))!;
  const withoutProficiency = breakdown(sword.toHit.terms.filter((t) => t.kind !== 'proficiency'));
  const rider = (name: string, expression: string, on: boolean) => ({ name, effectName: name, on, type: null, damage: { expression, dice: 2, sides: 6, bonus: 0, label: name } });
  return [staff, {
    ...sword, proficient: false, toHit: withoutProficiency, attackBonus: withoutProficiency.total, toHitDice: [{ label: 'Bless', dice: '1d4' }],
    riders: [rider('Sneak Attack', '+2d6', true), rider("Hunter's Mark", '+1d6', false)],
  }];
}

const params = new URLSearchParams(window.location.search);
const one = params.get('s');
const form: TermForm = params.get('form') === 'list' ? 'list' : 'line';
const noop = () => {};

const MENU = 'w-[min(25rem,100%)] overflow-hidden rounded-lg border border-ink/10 bg-paper shadow-xl';

function Menu({ expression, purpose, parts, partsList, below }: { expression: string; purpose: string; parts?: ReactNode; partsList?: boolean; below?: ReactNode }) {
  return <div className={MENU}><RollPanel expression={expression} purpose={purpose} gameSystem="FIFTH_EDITION" onRoll={noop} onDone={noop} parts={parts} partsList={partsList} below={below} /></div>;
}

/** A: the roll menu of the Longsword's attack and damage: the parts in the roll's second line (line) or in a list under the roll (list), the notes under them. */
function RollMenus({ look }: { look: TermForm }) {
  const sword = attacks()[1];
  const hit = toHitGroup(sword);
  const dmg = damageGroup(sword);
  const damageType = <TermName term={{ label: 'Slashing', amount: 0, kind: 'damage', key: 'slashing' }} />;
  const notes = (lines: string[]) => <WorkNotes notes={lines} />;
  const menu = (group: typeof hit, lead: ReactNode, lines: string[], expression: string, purpose: string) => (
    <Menu expression={expression} purpose={purpose} parts={<Parts form={look} group={group} weapon={sword.name} lead={lead} />} partsList={look === 'list'} below={lines.length ? notes(lines) : undefined} />
  );
  return (
    <div className="flex flex-col items-start gap-6">
      {menu(hit, 'To hit', hitNotes(sword), `1d20${hit.total}`, `Attack, ${sword.name} ${hit.total}`)}
      {menu(dmg, damageType, damageNotes(sword), dmg.total, `Damage, ${sword.name}`)}
    </div>
  );
}

const CARD = 'rounded-xl border border-ink/12 bg-surface p-4';

function Attacks({ look, open, f }: { look: 'b' | 'c'; open: boolean; f: TermForm }) {
  return (
    <div className={`${CARD} ${SHEET_COLUMN}`}>
      <AttacksList attacks={[]} derived={attacks()} onRollAttack={noop} onRollDamage={noop} onMakeManual={noop} autoLook={look} autoForm={f} autoOpen={open} />
    </div>
  );
}

function ArmorClass() {
  const computed = fifthEditionArmorClassBreakdown(SHEET);
  return (
    <div className={CARD}>
      <StatPanel label="Armor Class" statKey="armorClass" stat={{ value: computed.total, mode: 'computed', computed, incomplete: false }} onClose={noop} termForm={form} />
    </div>
  );
}

function SpellTiles() {
  const sheet = SHEET as unknown as { spellcasting: Parameters<typeof SpellcastingBlock>[0]['spellcasting'] };
  return (
    <div className={`${CARD} ${SHEET_COLUMN}`}>
      <SpellcastingBlock spellcasting={sheet.spellcasting} character={SHEET} termsLook />
    </div>
  );
}

function SkillMenu() {
  const b = fifthEditionSkillBreakdown(SHEET, 'stealth');
  const extra: BreakdownTerm[] = [{ label: 'Stone of Good Luck', amount: 1, kind: 'item' }];
  const terms = [...b.terms, ...extra];
  return (
    <Menu expression={`1d20+${b.total + 1}`} purpose={`Stealth check +${b.total + 1}`}
      parts={<TermParts terms={terms} before={<TermName term={{ label: 'Stealth', amount: 0, kind: 'skill', key: 'stealth' }} />} />}
      below={<WorkNotes notes={['A d20 counts as at least 10: Reliable Talent.']} />} />
  );
}

const STATES: Array<[string, string, () => ReactNode]> = [
  ['a-zeile', 'A: roll menu, one line', () => <RollMenus look="line" />],
  ['a-liste', 'A: roll menu, list', () => <RollMenus look="list" />],
  ['b-zeile', 'B: name line opens, one line', () => <Attacks look="b" open f="line" />],
  ['b-liste', 'B: name line opens, list', () => <Attacks look="b" open f="list" />],
  ['c', 'C: info window', () => <Attacks look="c" open f={form} />],
  ['ac', 'Armor Class panel', () => <ArmorClass />],
  ['dc', 'Spell save DC tile', () => <SpellTiles />],
  ['skill', 'A skill\'s roll menu', () => <SkillMenu />],
];

export default function AutoButton() {
  const shown = one ? STATES.filter(([name]) => name === one) : STATES;
  return (
    <main className="min-h-page bg-canvas p-4 text-ink" style={sheetAccentVariables(undefined)}>
      <div className="grid items-start gap-x-6 gap-y-8 min-[1000px]:grid-cols-2">
        {shown.map(([name, title, render]) => (
          <section key={name} className="flex min-w-0 flex-col gap-3">
            {!one && <h2 className="text-sm text-ink-muted">{title}</h2>}
            <div data-state={name} className="min-w-0">{render()}</div>
          </section>
        ))}
      </div>
    </main>
  );
}
