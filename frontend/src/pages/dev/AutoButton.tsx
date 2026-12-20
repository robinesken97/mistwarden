// DRAFT (pictures only, 20.12., round 6): /dev/auto-button, what a worked-out value is made of, shown as parts with symbols.
//   ?s=<state>   one picture state (default: all of them, each under its name)
// States: a (the Actions rows with no button, the roll menus of the attack under them: where the calculation stands in place A), b / b-zu
//   (the same rows, the name line opens: place B), ac (the Armor Class box of the sheet), dc (the spell tiles), skill (a skill's roll menu).
// The sheet data is real: the derived attacks, breakdowns and notes come from the app's own code over one sheet. Not real here: the Bless
// dice on the to-hit (a running effect, faked) and the Hunter's Mark rider that is off. `autoLook` and `parts` are props that are off in the app.
// The parts of Armor Class, the spell tiles and the skill menu are the app's own now (term-parts); only the attack's place is a draft.
import type { ReactNode } from 'react';
import { AttacksList } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { FifthEditionCharacterView } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterView';
import { SpellcastingBlock } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { AddableLine, Parts, addableDice, damageGroup, hitNotes, toHitGroup } from '@/components/character-sheets/fifth-edition/components/attackParts';
import { RollPanel } from '@/components/character-sheets/SheetRollPopup';
import { SHEET_COLUMN, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { TermName } from '@/components/ui/TermParts';
import { fifthEditionSkillBreakdown, srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import { rollNoteParts, sheetModifiers, type DerivedAttack } from '@/utils/rules/effects';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { ItemSummary } from '@/types/items';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const SHEET = {
  level: 11, proficiencyBonus: 4, baseSpeed: 30, class: 'Rogue', classes: [{ name: 'Rogue', level: 11 }], characterName: 'Ilse',
  stats: { strength: stat(16), dexterity: stat(16), constitution: stat(12), intelligence: stat(10), wisdom: stat(12), charisma: stat(8) },
  proficiencies: { armor: 'Light armor, medium armor, shields', weapons: 'Simple weapons, hand crossbows, rapiers, shortswords', tools: '', languages: '' },
  inventory: [
    { name: 'Quarterstaff', quantity: 1, equipped: true },
    { name: 'Longsword +1', quantity: 1, equipped: true },
    { name: 'Shortsword', quantity: 1, equipped: true },
    { name: 'Scale mail', quantity: 1, equipped: true, armor: { kind: 'medium', base: 14 } },
    { name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } },
    { name: 'Stone of Good Luck', quantity: 1, equipped: true },
  ],
  featuresAndTraits: [{ name: 'Sneak Attack', description: '', ...srdFeatureBlocks('Sneak Attack') }, { name: 'Reliable Talent', description: '' }, { name: 'Expertise', description: '' }],
  skills: { stealth: { proficient: true, expertise: true } },
  spellcasting: { ability: 'Intelligence', slots: { 1: { total: 4, expended: 0 } }, spells: [] },
  attacks: [],
} as unknown as FifthEditionCharacterData;
const SHEET_ROOT = SHEET as never;
// The library's own entry for the sword: a martial weapon, so this rogue is not proficient with it.
const SWORD = { kind: 'weapon', subtype: 'Martial weapon', damage: '1d8 slashing', properties: ['Versatile (1d10)'], bonus: 1, name: 'Longsword +1' } as unknown as ItemSummary;

/** The three attacks of the pictures, as the app works them out. The longsword shows every case: not proficient, Bless on the roll; the shortsword has finesse, so Sneak Attack belongs to it. */
function attacks(): DerivedAttack[] {
  const all = sheetDerivedAttacks(SHEET, [null, SWORD, null, null, null, null]);
  const staff = all.find((a) => a.name === 'Quarterstaff')!;
  const sword = all.find((a) => a.name.startsWith('Longsword'))!;
  const short = all.find((a) => a.name === 'Shortsword')!;
  // Faked: the running effect's rider, off on every weapon (the app gives it to each weapon attack, on or off against the target).
  const hunters = { name: "Hunter's Mark", effectName: "Hunter's Mark", on: false, type: null, damage: { expression: '+1d6', dice: 1, sides: 6, bonus: 0, label: "Hunter's Mark" } };
  // Faked: Bless adds its die to every attack roll, so every weapon carries it.
  const bless = [{ label: 'Bless', dice: '1d4' }];
  return [{ ...staff, toHitDice: bless, riders: [hunters] }, { ...sword, toHitDice: bless, riders: [hunters] }, { ...short, toHitDice: bless, riders: [hunters] }];
}

const params = new URLSearchParams(window.location.search);
const one = params.get('s');
const noop = () => {};

const MENU = 'w-[min(25rem,100%)] overflow-hidden rounded-lg border border-ink/10 bg-paper shadow-xl';
function Menu({ expression, purpose, parts, workings }: { expression: string; purpose: string; parts?: ReactNode; workings?: Parameters<typeof RollPanel>[0]['workings'] }) {
  return <div className={MENU}><RollPanel expression={expression} purpose={purpose} gameSystem="FIFTH_EDITION" onRoll={noop} onDone={noop} parts={parts} workings={workings} /></div>;
}

const CARD = 'rounded-xl border border-ink/12 bg-surface p-4';

function Attacks({ look, open = true }: { look: 'a' | 'b'; open?: boolean }) {
  return (
    <div className={`${CARD} ${SHEET_COLUMN}`}>
      <AttacksList attacks={[]} derived={attacks()} onRollAttack={noop} onRollDamage={noop} turn={{ data: SHEET }} autoLook={look} autoOpen={open} />
    </div>
  );
}

/** Place A: the same rows with no button, and under them the roll menus. The d20 menu is the app's (press and hold on the d20 today). The damage menus are a DRAFT: the damage die has no menu in the app (see the legend). */
function PlaceA() {
  const [, sword, short] = attacks();
  const hit = toHitGroup(sword);
  const damageMenu = (a: DerivedAttack, type: string) => {
    const group = damageGroup(a);
    return <Menu key={a.name} expression={group.total} purpose={`Damage, ${a.name}`} parts={
      <div className="flex flex-col gap-3">
        <Parts group={group} lead={<TermName term={{ label: type, amount: 0, kind: 'damage', key: type.toLowerCase() }} />} />
        <AddableLine extras={addableDice(a, SHEET)} />
      </div>} />;
  };
  return (
    <div className="flex flex-col items-start gap-6">
      <Attacks look="a" open={false} />
      <Menu expression={`1d20${hit.total}`} purpose={`Attack, ${sword.name}`} parts={<Parts group={hit} lead="To hit" notes={hitNotes(sword)} />} />
      {damageMenu(sword, 'Slashing')}
      {damageMenu(short, 'Piercing')}
    </div>
  );
}

/** The sheet as it is, its Armor Class tile tapped (the shoot script taps it): the tile and the box that opens in its place, with its Done button. */
function ArmorClass() {
  const character = { id: 'dev', userId: 'dev', name: 'Ilse', gameSystem: 'FIFTH_EDITION', campaignId: null, tokenImageUrl: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    data: { ...(SHEET as object), armorClass: 18, acMode: 'computed', speed: 30, hp: { maximum: 60, current: 60, temporary: 0 }, hitDice: [{ class: 'Rogue', die: 'd8', maximum: 11, remaining: 11 }], currency: {}, conditions: [], savingThrows: {}, passivePerception: 10, initiative: 3 } };
  return <FifthEditionCharacterView character={character as never} onRoll={noop} />;
}

/** `many`: two spells with casting times, so the filter has six words (Action, Bonus action, Reaction too). */
function SpellTiles({ many }: { many?: boolean }) {
  const sheet = SHEET as unknown as { spellcasting: Parameters<typeof SpellcastingBlock>[0]['spellcasting'] };
  const spells = many ? [{ name: 'Shield', level: 1, castingTime: '1 reaction', prepared: true }, { name: 'Bless', level: 1, castingTime: '1 action', concentration: true, prepared: true }] : [];
  sheet.spellcasting = { ...sheet.spellcasting, spells } as typeof sheet.spellcasting;
  return (
    <div className={`${CARD} ${SHEET_COLUMN}`}>
      <SpellcastingBlock spellcasting={sheet.spellcasting} character={SHEET} />
    </div>
  );
}

/** Stealth with Expertise and a Stone of Good Luck, the notes of Reliable Talent: the same data the sheet's skill row hands its menu. */
function SkillMenu() {
  const b = fifthEditionSkillBreakdown(SHEET_ROOT, 'stealth');
  const notes = rollNoteParts(SHEET_ROOT, { kind: 'check', ability: 'dex', skill: 'stealth' } as never, sheetModifiers(SHEET_ROOT));
  return <Menu expression={`1d20+${b.total}`} purpose="Stealth check" workings={{ lead: { label: 'Stealth', amount: 0, kind: 'skill', key: 'stealth' }, terms: b.terms, notes, hints: [] }} />;
}

const STATES: Array<[string, string, () => ReactNode]> = [
  ['a', 'A: the rows with no button, the roll menus under them', () => <PlaceA />],
  ['b', 'B: the name line opens', () => <Attacks look="b" />],
  ['b-zu', 'B: closed', () => <Attacks look="b" open={false} />],
  ['ac', 'Armor Class box', () => <ArmorClass />],
  ['dc', 'Spell tiles', () => <SpellTiles />],
  ['dc-6', 'Spell tiles, six filters', () => <SpellTiles many />],
  ['skill', 'A skill\'s roll menu', () => <SkillMenu />],
];

export default function AutoButton() {
  const shown = one ? STATES.filter(([name]) => name === one) : STATES;
  return (
    <main className="min-h-page bg-canvas p-4 text-ink" style={sheetAccentVariables(undefined)}>
      <div className="flex max-w-3xl flex-col gap-10">
        {shown.map(([name, title, render]) => (
          <section key={name} className="flex min-w-0 flex-col gap-3">
            {!one && <h2 className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{title}</h2>}
            <div data-state={name} className="min-w-0 @container">{render()}</div>
          </section>
        ))}
      </div>
    </main>
  );
}
