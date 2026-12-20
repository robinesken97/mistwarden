// DRAFT (pictures only, 20.12., round 3): /dev/auto-button, what a worked-out value is made of, shown as parts with symbols.
//   ?s=<state>   one picture state (default: all of them, each under its name)
// States: a (the roll menu of an attack: to hit and damage), b (the Actions rows, the name line opens), angriff-neu (the same with the
//   shapeshift branch's attack row, copied), ac (Armor Class panel), dc (spell save DC tile), skill (a skill's roll menu), heute (today's
//   look of the same case), uebung (Proficiency and Expertise where the parts draw them).
// The blocks are the real AttacksList, RollPanel, StatPanel and SpellcastingBlock; `autoLook`, `parts`, `termsLook` are props that are off in the app.
import type { ReactNode } from 'react';
import { AttacksList } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { StatPanel } from '@/components/character-sheets/fifth-edition/components/LivePanels';
import { SpellcastingBlock } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { Parts, damageGroup, damageNotes, hitNotes, toHitGroup } from '@/components/character-sheets/fifth-edition/components/attackParts';
import { RollPanel } from '@/components/character-sheets/SheetRollPopup';
import { SHEET_COLUMN, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import TermParts, { TermName } from '@/components/ui/TermParts';
import { Hint } from '@/components/ui/Block';
import { termsText } from '@/utils/breakdownText';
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
const noop = () => {};

const MENU = 'w-[min(25rem,100%)] overflow-hidden rounded-lg border border-ink/10 bg-paper shadow-xl';

function Menu({ expression, purpose, parts, breakdown: sentence }: { expression: string; purpose: string; parts?: ReactNode; breakdown?: string }) {
  return <div className={MENU}><RollPanel expression={expression} purpose={purpose} gameSystem="FIFTH_EDITION" onRoll={noop} onDone={noop} parts={parts} breakdown={sentence} /></div>;
}

/** A: the roll menu of the Longsword's attack and damage: the parts in the roll's second line, the notes under them. The head names the roll, the figure says the total. */
function RollMenus() {
  const sword = attacks()[1];
  const hit = toHitGroup(sword);
  const dmg = damageGroup(sword);
  const damageType = <TermName term={{ label: 'Slashing', amount: 0, kind: 'damage', key: 'slashing' }} />;
  return (
    <div className="flex flex-col items-start gap-6">
      <Menu expression={`1d20${hit.total}`} purpose={`Attack, ${sword.name}`} parts={<Parts group={hit} lead="To hit" notes={hitNotes(sword)} />} />
      <Menu expression={dmg.total} purpose={`Damage, ${sword.name}`} parts={<Parts group={dmg} lead={damageType} notes={damageNotes(sword)} />} />
    </div>
  );
}

const CARD = 'rounded-xl border border-ink/12 bg-surface p-4';

function Attacks({ look, open = true }: { look?: 'a' | 'b' | 'd'; open?: boolean }) {
  return (
    <div className={`${CARD} ${SHEET_COLUMN}`}>
      <AttacksList attacks={[]} derived={attacks()} onRollAttack={noop} onRollDamage={noop} onMakeManual={noop} autoLook={look} autoOpen={open} />
    </div>
  );
}

/** Place A as the sheet shows it: the attacks with no button, the open roll menu under them. */
function PlaceA() {
  const sword = attacks()[1];
  const hit = toHitGroup(sword);
  return (
    <div className="flex flex-col items-start gap-6">
      <Attacks look="a" open={false} />
      <Menu expression={`1d20${hit.total}`} purpose={`Attack, ${sword.name}`} parts={<Parts group={hit} lead="To hit" notes={hitNotes(sword)} />} />
    </div>
  );
}

function ArmorClass() {
  const computed = fifthEditionArmorClassBreakdown(SHEET);
  return (
    <div className={CARD}>
      <StatPanel label="Armor Class" statKey="armorClass" stat={{ value: computed.total, mode: 'computed', computed, incomplete: false }} onClose={noop} termsLook />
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

/** Stealth with Expertise and a Stone of Good Luck: the head names the roll, the figure says the total. */
function SkillMenu({ today }: { today?: boolean }) {
  const b = fifthEditionSkillBreakdown(SHEET, 'stealth');
  const extra: BreakdownTerm[] = [{ label: 'Stone of Good Luck', amount: 1, kind: 'item' }];
  const terms = [...b.terms, ...extra];
  const total = b.total + 1;
  if (today) return <Menu expression={`1d20+${total}`} purpose="Stealth check" breakdown={`${termsText(terms)} = +${total}`} />;
  return (
    <Menu expression={`1d20+${total}`} purpose="Stealth check"
      parts={<div className="flex flex-col gap-3"><TermParts terms={terms} before={<TermName term={{ label: 'Stealth', amount: 0, kind: 'skill', key: 'stealth' }} />} /><Hint>A d20 counts as at least 10: Reliable Talent.</Hint></div>} />
  );
}

/** Today's look of the same case: the sentence above the attack, the calculator under its rolls, the numbers as a sentence in a framed box; the roll menus carry no breakdown of an attack. */
function Today() {
  const sword = attacks()[1];
  return (
    <div className="flex flex-col items-start gap-6">
      <div className={`${CARD} ${SHEET_COLUMN} w-full`}>
        <AttacksList attacks={[]} derived={attacks()} onRollAttack={noop} onRollDamage={noop} onMakeManual={noop} autoOpen />
      </div>
      <Menu expression={`1d20+${sword.attackBonus}`} purpose={`${sword.name} Attack`} />
      <SkillMenu today />
    </div>
  );
}

/** Proficiency and Expertise where the parts draw them: the spell tiles and a skill's roll menu, and the vital tile, which has read circle-check-big all along. */
function Proficiency() {
  return (
    <div className="flex flex-col items-start gap-6">
      <div className={`${CARD} ${SHEET_COLUMN} w-full`}>
        <SpellcastingBlock spellcasting={(SHEET as unknown as { spellcasting: Parameters<typeof SpellcastingBlock>[0]['spellcasting'] }).spellcasting} character={SHEET} termsLook />
      </div>
      <SkillMenu />
    </div>
  );
}

const STATES: Array<[string, string, () => ReactNode]> = [
  ['a', 'A: no button, the roll menu under the attacks', () => <PlaceA />],
  ['a-menus', 'A: the roll menus of attack and damage', () => <RollMenus />],
  ['b', 'B: name line opens', () => <Attacks look="b" />],
  ['b-zu', 'B: closed', () => <Attacks look="b" open={false} />],
  ['angriff-neu', 'The shapeshift branch\'s attack row, opened', () => <Attacks look="d" />],
  ['ac', 'Armor Class panel', () => <ArmorClass />],
  ['dc', 'Spell save DC tile', () => <SpellTiles />],
  ['skill', 'A skill\'s roll menu', () => <SkillMenu />],
  ['heute', 'Today', () => <Today />],
  ['uebung', 'Proficiency and Expertise', () => <Proficiency />],
];

export default function AutoButton() {
  const shown = one ? STATES.filter(([name]) => name === one) : STATES;
  return (
    <main className="min-h-page bg-canvas p-4 text-ink" style={sheetAccentVariables(undefined)}>
      <div className="flex max-w-3xl flex-col gap-10">
        {shown.map(([name, title, render]) => (
          <section key={name} className="flex min-w-0 flex-col gap-3">
            {!one && <h2 className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{title}</h2>}
            <div data-state={name} className="min-w-0">{render()}</div>
          </section>
        ))}
      </div>
    </main>
  );
}
