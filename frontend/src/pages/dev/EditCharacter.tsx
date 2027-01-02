// Added for Mistwarden on 2027-01-01.
// ============================================
// "Edit character" of an invented character, for pictures and ui-check: the app's own window over the editor, and what the
// next step adds. A dev-only route (/dev/edit-character, App.tsx), nothing is saved; the server is played from memory by
// ./Builder, whose options these are. Names are invented.
//   ?step=species|class|background|abilities|details|all     the window on that step; &player  as a player in a campaign
//          has it, &dm  as its DM, &single  with one class
//   ?v=2c  the class step of "Level up", a new class taken (?take=Rogue: one held)
//   ?v=3d  the level-up's improvement with its parts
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
import LevelUpWizard from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import { AuthContext } from '@/contexts/AuthContext';
import { classSymbol, optionSymbol } from '@/utils/libraryRowContent';
import { CHOICE_RING, originSymbol } from '@/utils/optionIcons';
import type { Ability } from '@/utils/levelUp';
import library from '@/utils/__tests__/fixtures/srdLibrary.json';
import type { ClassDetail, ClassListRow, SubclassListRow } from '@/types/classes';
import type { Character } from '@/types';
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

// Builder's classes hold what its own pictures need; here their levels, proficiencies and texts are the seeded SRD library's own.
const SRD = library as unknown as { classes: ClassDetail[]; subclasses: Array<SubclassListRow & Pick<ClassDetail, 'featureTexts'>> };
const { listCampaignClasses, getCampaignClass } = api;
const full = <T extends ClassListRow>(c: T): T => ({ ...c, progression: { ...c.progression, ...SRD.classes.find((x) => x.name === c.name)?.progression } });
Object.assign(api, {
  getHeldEntries: async () => ({ classes: [], subclasses: [], species: [], backgrounds: [], feats: [], mappings: [] }),
  listCampaignClasses: async () => { const all = await listCampaignClasses(null); return { ...all, classes: all.classes.map(full) }; },
  getCampaignClass: async (_campaign: string | null, id: string) => {
    const c = full(await getCampaignClass(null, id));
    const texts = (rows: ReadonlyArray<{ name: string; featureTexts?: Record<string, string> | null }>, name: string) => rows.find((x) => x.name === name)?.featureTexts ?? {};
    return { ...c, description: SRD.classes.find((x) => x.name === c.name)?.description ?? c.description, featureTexts: texts(SRD.classes, c.name), subclasses: c.subclasses.map((x) => ({ ...x, featureTexts: texts(SRD.subclasses, x.name) })) };
  },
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
  const step = useState(V.startsWith('4') ? 'background' : q.get('step') ?? 'species');
  return (
    <>
      <CharacterSheetEditorModal character={CHARACTER} isDm={q.has('dm')} onClose={noop} edit={{ step, onLevelUp: noop, onUndoLevelUp: noop }} />
      {V.startsWith('4') && <Changes removes={V === '4a'} />}
    </>
  );
}

const LEVEL_UP = V === '2c' || V === '3d';
const CLIENT = new QueryClient({ defaultOptions: { queries: { retry: false } } });

export default function EditCharacterDev() {
  useEffect(() => {
    let driven = !LEVEL_UP;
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
        {LEVEL_UP ? <LevelUpWizard character={V === '3d' ? WIZARD_3 : { ...CHARACTER, campaignId: 'c1' }} edition="2014" onClose={noop} onApplied={noop} Ring={StoredRing} parts={PARTS} /> : <Mock />}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
