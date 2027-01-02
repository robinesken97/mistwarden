// Added for Mistwarden on 2027-01-01.
// ============================================
// "Edit character" of an invented character, for pictures and ui-check: the app's own window over the editor, and what the
// next step adds. A dev-only route (/dev/edit-character, App.tsx), nothing is saved; the server is played from memory by
// ./Builder, whose options these are. Names are invented.
//   ?step=details|species|class|background|abilities|all     the window on that step; &player  as a player in a campaign
//          has it, &dm  as its DM, &single  with one class
//   ?v=2c  the class step of "Level up", a new class taken (?take=Rogue: one held)
//   ?v=3d  the level-up's improvement with its parts
//   ?v=change&what=class|species|background&to=Rogue   the window that trades one (fighter 5, High Elf, Acolyte);
//          &at=Skills|Equipment|Spells|Hit points|What changes  on that step; &sub=  the subclass or subspecies; &custom  a Custom origin;
//          &from=Bard  a caster with known spells in the fighter's place; &kept  the DM keeps the elf from players since
//   ?v=4a  not built yet: what a changed background adds and removes        ?v=4b  only adds, removes nothing
// The page marks <html data-ready> once nothing loads any more.
// ============================================

import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ArrowRight, Backpack, Languages, PenLine, Sparkles } from 'lucide-react';
import './Builder';
import api from '@/services/api';
import Button from '@/components/ui/Button';
import { ListGroup, type ListRow } from '@/components/common/ChangeList';
import Modal from '@/components/ui/Modal';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { SymbolDisc, SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import type { ScorePart } from '@/components/character/ScoreParts';
import CharacterSheetEditorModal from '@/components/character/CharacterSheetEditorModal';
import ChangeOriginWindow from '@/components/character/changeOrigin/ChangeOriginWindow';
import LevelUpWizard from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import { AuthContext } from '@/contexts/AuthContext';
import { classSymbol, optionSymbol } from '@/utils/libraryRowContent';
import { CHOICE_RING, originSymbol } from '@/utils/optionIcons';
import { buildCharacter, emptyBuilderState } from '@/utils/characterBuilder';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { Ability } from '@/utils/levelUp';
import library from '@/utils/__tests__/fixtures/srdLibrary.json';
import type { BackgroundRow, SpeciesRow } from '@/types/characterOptions';
import type { ClassDetail, SubclassListRow } from '@/types/classes';
import type { Character } from '@/types';
import { CLERIC_SPELLS } from './clericSample';
import { sheet } from './sheet/aldric';

const q = new URLSearchParams(window.location.search);
const V = q.get('v') ?? '';

/** The invented character as its sheet holds it: two classes, scores with every increase in them. */
const BASE = { strength: 8, dexterity: 14, constitution: 13, intelligence: 15, wisdom: 12, charisma: 10 };
const SCORES = { ...BASE, dexterity: 16, intelligence: 18 };
const CHARACTER = {
  ...sheet('Elowen Vance', 'Wizard', q.has('single') ? 4 : 5, Object.values(SCORES), [1, 3], {
    race: 'High Elf', background: 'Harbour Clerk', alignment: 'Neutral Good', hp: { current: 19, maximum: 28, temporary: 0 },
    // As a level-up into a second class writes it.
    ...(q.has('single') ? { classes: [{ name: 'Wizard', level: 4, subclass: 'School of Evocation' }] } : {
      class: 'Wizard 4 / Rogue 1',
      classes: [{ name: 'Wizard', level: 4, subclass: 'School of Evocation' }, { name: 'Rogue', level: 1 }],
      levelUps: [{ className: 'Rogue', classLevel: 1, hpRoll: 5 }],
    }),
    scoreParts: {
      dexterity: { base: SCORES.dexterity - 2, bonuses: [{ kind: 'race', source: 'Elf', what: 'Ability Score Increase', amount: 2 }] },
      intelligence: { base: SCORES.intelligence - 3, bonuses: [{ kind: 'race', source: 'High Elf', what: 'Ability Score Increase', amount: 1 }, { kind: 'improvement', source: 'Wizard 4', what: 'Ability Score Improvement', amount: 2, level: 4 }] },
    },
  }),
  name: 'Elowen Vance', campaignId: q.has('player') || q.has('dm') ? 'c1' : null,
} as Character;

/** The same wizard a level earlier, before Rogue: 3d, the level that brings the improvement. */
const WIZARD_3 = {
  ...sheet('Elowen Vance', 'Wizard', 3, Object.values({ ...SCORES, intelligence: 16 }), [1, 3], {
    race: 'High Elf', background: 'Harbour Clerk', alignment: 'Neutral Good', hp: { current: 17, maximum: 17, temporary: 0 },
    classes: [{ name: 'Wizard', level: 3, subclass: 'School of Evocation' }],
  }),
  name: 'Elowen Vance', campaignId: 'c1',
} as Character;

// One library in every picture: the seeded SRD library as it is, and of Builder's invented rows what it has none of.
const SRD = library as unknown as { classes: ClassDetail[]; subclasses: Array<SubclassListRow & Pick<ClassDetail, 'featureTexts'>>; species: SpeciesRow[]; backgrounds: BackgroundRow[] };
const { listCampaignCharacterOptions } = api;
const srd = <T extends { name: string }>(rows: readonly T[]) => rows.map((row) => ({ ...row, id: `srd-${row.name}`, source: 'srd' }));
const LIST = CLERIC_SPELLS.map((s) => (q.get('cls') ? { ...s, classes: [q.get('cls')!] } : s));
const CLASSES = srd(SRD.classes), SUBCLASSES = srd(SRD.subclasses);
Object.assign(api, {
  getHeldEntries: async () => ({ classes: [], subclasses: [], species: [], backgrounds: [], feats: [], mappings: [] }),
  listCampaignClasses: async () => ({ classes: CLASSES, subclasses: SUBCLASSES }),
  getCampaignClass: async (_campaign: string | null, id: string) => { const c = CLASSES.find((x) => x.id === id)!; return { ...c, subclasses: SUBCLASSES.filter((x) => x.className === c.name) }; },
  listCampaignCharacterOptions: async () => {
    const all = await listCampaignCharacterOptions(null);
    return { ...all, species: srd(SRD.species), backgrounds: [...srd(SRD.backgrounds), ...all.backgrounds.filter((x) => x.name !== 'Acolyte')] };
  },
  // The Cleric's whole list, and with &cls= the class whose list it is for.
  listCampaignSpells: async () => LIST, getCampaignSpell: async (_campaign: string | null, id: string) => ({ description: 'A sample spell.', ...LIST.find((s) => s.id === id)! }),
  getCampaignSources: async () => ({ edition: '2014', sources: [] }),
  getCharacter: async () => ({ character: V === '3d' ? WIZARD_3 : CHARACTER }),
});

const noop = () => {};
const CAP = '[text-box:trim-both_cap_alphabetic]';
const StoredRing = ({ name, className = 'size-10' }: { name: string; className?: string }) => <SymbolDisc src={classSymbol({ name }).src} ring={CHOICE_RING} className={className} />;

/** What each score has on top of its Base, for the improvement. */
const PARTS: Partial<Record<Ability, ScorePart[]>> = {
  dexterity: [{ id: 'elf', source: 'Elf', what: 'Ability Score Increase', amount: 2, standard: 2, symbol: <SymbolDisc src={originSymbol('species', { name: 'Elf' }).src} ring={CHOICE_RING} className="size-10" /> }],
  intelligence: [{ id: 'high-elf', source: 'High Elf', what: 'Ability Score Increase', amount: 1, standard: 1, symbol: <SymbolDisc src={originSymbol('species', { name: 'High Elf' }).src} ring={CHOICE_RING} className="size-10" /> }],
};

/** The level-up's window, brought to the asked step with its own buttons. */
const until = async (get: () => Element | null | undefined) => {
  for (let i = 0; i < 60; i++) {
    const got = get();
    if (got) return got as HTMLElement;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error('The level-up never showed what the mock waits for');
};
const button = (starts: string) => Array.from(document.querySelectorAll('[role="dialog"] button:not(:disabled)')).find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(starts));
async function driveLevelUp() {
  if (V === '2c') {
    const name = q.get('take') ?? 'Fighter';
    (await until(() => button(name))).click();
    await until(() => button(name === 'Rogue' ? 'Cunning Action' : 'Second Wind'));
    return;
  }
  const ways = () => document.querySelector('[aria-label="+2 to one score"]') ?? button('+2 to one score');
  for (let i = 0; i < 4 && !ways(); i++) { (await until(() => button('Next'))).click(); await new Promise((r) => setTimeout(r, 200)); }
  const way = await until(ways);
  if (way.tagName === 'BUTTON') way.click();
  (await until(() => button('Level 4: +2 to intelligence'))).click();
}

/** 4: before saving a changed choice, what comes and what goes; a row of what goes can be kept. */
function Changes({ removes }: { removes: boolean }) {
  const [kept, setKept] = useState<readonly string[]>([]);
  const old = [
    { id: 'ledger', symbol: <Sparkles />, title: 'Ledger Access', parts: ['Feature'] },
    { id: 'history', symbol: <SKILL_ICONS.history />, title: 'History', parts: ['Skill proficiency'] },
  ];
  const keep = (row: ListRow): ListRow => ({
    ...row,
    trailing: (
      <span className="flex items-center gap-2 text-sm text-ink-muted">
        <span aria-hidden="true" className={CAP}>Keep</span>
        <OnOff hit44 label={`Keep ${row.title}`} checked={kept.includes(row.id)} onChange={(on) => setKept(on ? [...kept, row.id] : kept.filter((id) => id !== row.id))} />
      </span>
    ),
  });
  return (
    <Modal open onClose={noop} title="New background" icon={<SymbolGlyph src={optionSymbol('background').src} />} size="sm" layer="overlay" phoneSheet
      subtitle={[<span key="change" className="inline-flex items-center gap-1.5">Harbour Clerk<ArrowRight className="size-3.5" aria-label="to" />Acolyte</span>]}
      footer={(
        <>
          <Button type="button" variant="soft">Cancel</Button>
          <Button type="button" variant="primary">Save changes</Button>
        </>
      )}>
      {/* The last row brings no air of its own: the footer brings the 16. */}
      <div className="[&>:last-child_li:last-child_.row]:pb-0!">
        <ListGroup name="Added" rows={[
          { id: 'shelter', symbol: <Sparkles />, title: 'Shelter of the Faithful', parts: ['Feature'] },
          { id: 'religion', symbol: <SKILL_ICONS.religion />, title: 'Religion', parts: ['Skill proficiency'] },
          { id: 'languages', symbol: <Languages />, title: 'Two languages', parts: ['Chosen on the Skills step'] },
        ]} />
        {removes && <ListGroup name="Removed" rows={old.map(keep)} />}
        <ListGroup name="Stays" rows={[
          ...(removes ? [] : old.map((row) => ({ ...row, parts: [...row.parts, 'Remove it on the sheet'] }))),
          { id: 'insight', symbol: <SKILL_ICONS.insight />, title: 'Insight', parts: ['Both backgrounds give it'] },
          // The builder gives a background's equipment and gold once (characterBuilder.ts build); a changed background name moves neither.
          { id: 'gear', symbol: <Backpack />, title: 'Equipment and gold', parts: ['Given only at creation'] },
          { id: 'hand', symbol: <PenLine />, title: 'Added by hand or at the table', parts: ['Notes, features'] },
        ]} />
      </div>
    </Modal>
  );
}

function Mock() {
  const step = V.startsWith('4') ? 'background' : q.get('step') ?? undefined;
  return (
    <>
      <CharacterSheetEditorModal character={CHARACTER} isDm={q.has('dm')} onClose={noop} edit={{ step, onLevelUp: noop, onUndoLevelUp: noop, onChange: noop }} />
      {V.startsWith('4') && <Changes removes={V === '4a'} />}
    </>
  );
}

const KNOWN = [[0, 'Mage Hand'], [0, 'Vicious Mockery'], [0, 'Light'], [1, 'Healing Word'], [1, 'Faerie Fire'], [1, 'Sleep'], [1, 'Thunderwave'], [2, 'Invisibility'], [2, 'Shatter'], [3, 'Hypnotic Pattern'], [3, 'Dispel Magic']] as const;

/** A fighter (or &from) the creator made, with its records, and two things typed by hand. */
async function fighter(): Promise<Character> {
  const [{ classes }, options] = await Promise.all([api.listCampaignClasses(null), api.listCampaignCharacterOptions(null)]);
  const from = q.get('from') ?? 'Fighter';
  const cls = classes.find((c) => c.name === from)!, subclass = { ...SRD.subclasses.find((s) => s.className === from)!, source: 'srd' };
  const species = options.species.find((s) => s.name === 'Elf')!, background = options.backgrounds.find((b) => b.name === 'Acolyte')!;
  const starter = sheet('Mara Flint', from, 1, [10, 10, 10, 10, 10, 10], [], { hp: { current: 10, maximum: 10, temporary: 0 }, hitDice: [], featuresAndTraits: [], proficienciesAndLanguages: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, spellcasting: { spells: [] } });
  const data = buildCharacter(starter.data as FifthEditionCharacterData, {
    ...emptyBuilderState(), name: 'Mara Flint', species: { name: 'Elf', id: species.id, subspecies: 'High Elf' }, background: { name: 'Acolyte', id: background.id },
    cls: { name: from, id: cls.id, level: 5, hitDie: CLASSES.find((c) => c.name === from)!.progression.hitDie, subclass: subclass.name }, method: 'manual', base: { strength: 16, dexterity: 14, constitution: 14, intelligence: 10, wisdom: 12, charisma: 8 },
    languages: ['Draconic', 'Dwarvish', 'Giant'], classSkills: ['Athletics', 'Survival'], lessons: { 'High Elf:Cantrip': { spells: [{ name: 'Fire Bolt', level: 0 }] } }, ...(q.has('from') && { spells: KNOWN.map(([level, name]) => ({ name, level })) }), ...(q.has('custom') && { customOrigin: { strength: 2, constitution: 1 } }),
  }, { species, background, cls: cls as never, subclass: subclass as never, library: classes as never, feats: [], mappings: [], spellLibrary: [] });
  if (q.has('kept')) Object.assign(api, { getHeldEntries: async () => ({ classes: [], subclasses: [], species: [species], backgrounds: [], feats: [], mappings: [] }), listCampaignCharacterOptions: async () => ({ ...options, species: options.species.filter((s) => s !== species) }) });
  return { ...starter, campaignId: q.has('player') || q.has('dm') ? 'c1' : null, data: { ...data, featuresAndTraits: [...data.featuresAndTraits ?? [], 'Blessing of the Well'] } } as Character;
}

function Trade() {
  const [character, setCharacter] = useState<Character>();
  useEffect(() => { void fighter().then((c) => { Object.assign(api, { getCharacter: async () => ({ character: c }), updateCharacter: async (_id: string, body: object) => ({ character: { ...c, ...body } }) }); setCharacter(c); }); }, []);
  return character ? <ChangeOriginWindow character={character} what={(q.get('what') ?? 'class') as 'class'} isGm={q.has('dm')} onClose={noop} onApplied={noop} /> : null;
}
async function driveTrade() {
  const to = q.get('to'), at = q.get('at'), part = q.get('sub');
  await until(() => document.querySelector('[role="dialog"] input[type="search"], [role="dialog"] [data-row-item], [role="dialog"] li'));
  if (to) (await until(() => button(to))).click();
  if (part) {
    (await until(() => document.querySelector('[role="dialog"] [role="combobox"]'))).click();
    (await until(() => Array.from(document.querySelectorAll('[role="option"]')).find((o) => o.textContent?.includes(part)))).click();
  }
  if (at) { await until(() => button('Next')); (await until(() => Array.from(document.querySelectorAll('[role="dialog"] nav[aria-label="Steps"] button:not(:disabled)')).find((b) => (b.getAttribute('aria-label') ?? '').startsWith(at)))).click(); }
}

const LEVEL_UP = V === '2c' || V === '3d';
const CLIENT = new QueryClient({ defaultOptions: { queries: { retry: false } } });

export default function EditCharacterDev() {
  useEffect(() => {
    let driven = !LEVEL_UP && V !== 'change';
    if (V === 'change') void driveTrade().then(() => { driven = true; });
    if (LEVEL_UP) void driveLevelUp().then(() => { driven = true; });
    const timer = setInterval(() => {
      if (!driven || CLIENT.isFetching() || !document.querySelector('[role="dialog"]')) return;
      document.documentElement.dataset.ready = 'true';
      clearInterval(timer);
    }, 300);
    return () => clearInterval(timer);
  }, []);
  return (
    <QueryClientProvider client={CLIENT}>
      <AuthContext.Provider value={{ user: { id: 'dev' } } as never}>
        {LEVEL_UP ? <LevelUpWizard character={V === '3d' ? WIZARD_3 : { ...CHARACTER, campaignId: 'c1' }} edition="2014" onClose={noop} onApplied={noop} Ring={StoredRing} parts={PARTS} /> : V === 'change' ? <Trade /> : <Mock />}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
