// Added for Mistwarden on 2026-12-23.
// ============================================
// /dev/stat-skills: the saves and skills editor of a 5E creature with the creature of the approved sketch
// (Adult Black Dragon, two typed skills, one imported). Dev only.
//   ?w=374     one frame of that width instead of 384, 960 and 390
//   ?theme=<id> a preset theme
//   ?panel      the stat block editor as NpcQuickEditor's narrow panel holds it
//   ?window     the whole editor in the token template window, a block with every field filled
//   &sys=<game system>  which system the window's block is read as
// ============================================

import { useState } from 'react';
import { ProficiencyEditor, StatBlockEditor } from '@/components/campaign/npc-stat-blocks';
import { TemplateForm } from '@/components/campaign/TokenTemplateLibrary';
import { CampaignContext } from '@/contexts/CampaignContext';
import { getThemeById, applyThemeColors } from '@/themes';
import type { NpcStatBlock } from '@/types';

const Q = new URLSearchParams(window.location.search);
const WIDTHS = Q.get('w') ? [Number(Q.get('w'))] : [384, 960, 390];
const theme = getThemeById(Q.get('theme') ?? '');
if (theme) applyThemeColors(theme.colors);

const DRAGON = {
  name: 'Adult Black Dragon',
  challengeRating: '14',
  abilities: { str: 23, dex: 14, con: 21, int: 14, wis: 13, cha: 17 },
  savingThrows: { dex: 7, con: 10, wis: 6, cha: 8 },
  skills: { perception: 11, stealth: 7, arcana: 25, athletics: 9, Sailing: 7 },
  proficiencies: {
    saves: { dex: 'proficient', con: 'proficient', wis: 'proficient', cha: 'proficient' },
    skills: { perception: 'expertise', stealth: 'proficient', arcana: 'custom', athletics: 'custom', Sailing: 'custom' },
  },
} as unknown as NpcStatBlock;

/** Every field of a block filled, SRD 5.1 names and invented lines. */
const FULL = {
  ...DRAGON,
  gameSystem: Q.get('sys') ?? 'FIFTH_EDITION',
  creatureType: 'Huge dragon', alignment: 'chaotic evil', ac: 19, armorDescription: 'natural armor', hpMax: 195, hitDice: '17d12 + 85',
  speed: '40 ft., fly 80 ft., swim 40 ft.', xp: 11500, damageImmunities: 'Acid', conditionImmunities: '', languages: 'Common, Draconic',
  senses: 'blindsight 60 ft., darkvision 120 ft., passive Perception 21',
  attributeModifiers: { str: 6, dex: 2, con: 5, int: 2, wis: 1, cha: 3 },
  traits: [
    { name: 'Amphibious', description: 'The dragon can breathe air and water.' },
    { name: 'Legendary Resistance (3/Day)', description: 'If the dragon fails a saving throw, it can choose to succeed instead.' },
  ],
  actions: [
    { name: 'Multiattack', description: 'The dragon makes three attacks: one with its bite and two with its claws.' },
    { name: 'Bite', description: 'Melee Weapon Attack: +11 to hit, reach 10 ft., one target. Hit: 17 (2d10 + 6) piercing damage plus 4 (1d8) acid damage.' },
    { name: 'Claw', description: 'Melee Weapon Attack: +11 to hit, reach 5 ft., one target. Hit: 13 (2d6 + 6) slashing damage.' },
    { name: 'Acid Breath (Recharge 5\u20136)', description: 'The dragon exhales acid in a 60-foot line. Each creature in that line must make a DC 18 Dexterity saving throw, taking 54 (12d8) acid damage on a failed save, or half as much on a successful one.' },
  ],
  legendaryDescription: 'The dragon can take 3 legendary actions.',
  legendaryActions: [
    { name: 'Detect', description: 'The dragon makes a Wisdom (Perception) check.' },
    { name: 'Tail Attack', description: 'The dragon makes a tail attack.' },
  ],
  lairActions: [{ name: 'Rising water', description: 'Pools of water surge in a 20-foot radius.' }],
  regionalEffects: [{ name: 'Fouled water', description: 'Water within 1 mile of the lair turns murky.' }],
  description: 'A dragon of the drowned marshes.',
  notes: 'Flees below half its hit points.',
} as unknown as NpcStatBlock;

/** The token template's window round a block, as the Library opens it. */
function Window() {
  return (
    <CampaignContext.Provider value={{ campaign: { id: 'dev', name: 'Harbour of Glass', gameSystem: Q.get('sys') ?? 'FIFTH_EDITION' } } as never}>
      <TemplateForm campaignId="dev" onCreated={() => {}} onEdited={() => {}} onCancel={() => {}}
        editingTemplate={{ id: 't', name: 'Adult Black Dragon', type: 'npc', imageUrl: null, disposition: 'hostile', displayMode: 'pog', size: { width: 3, height: 3 }, notes: null, hp: { current: 195, max: 195, temp: 0 }, showHpBar: false, statBlock: FULL } as never} />
    </CampaignContext.Provider>
  );
}

function Frame({ width }: { width: number }) {
  const [statBlock, setStatBlock] = useState(DRAGON);
  return (
    <div data-frame={width} style={{ width }} className="max-w-full shrink-0 bg-surface px-3 pb-4">
      <ProficiencyEditor statBlock={statBlock} onChange={setStatBlock} />
    </div>
  );
}

/** NpcQuickEditor's panel without its token: the same boxes round the same editor. */
function Panel() {
  const [statBlock, setStatBlock] = useState(Q.has('full') ? FULL : DRAGON);
  return (
    <div data-frame="panel" className="max-w-sm bg-paper-white p-4">
      <div className="glass-panel p-3 max-h-96 overflow-y-auto">
        <StatBlockEditor statBlock={statBlock} onChange={setStatBlock} gameSystem="FIFTH_EDITION" />
      </div>
    </div>
  );
}

export default function StatSkills() {
  if (Q.has('window')) return <main className="min-h-page bg-canvas text-ink"><Window /></main>;
  if (Q.has('panel')) return <main className="min-h-page bg-canvas text-ink"><Panel /></main>;
  return (
    <main className="flex min-h-page flex-wrap items-start gap-6 bg-canvas text-ink">
      {WIDTHS.map((width) => <Frame key={width} width={width} />)}
    </main>
  );
}
