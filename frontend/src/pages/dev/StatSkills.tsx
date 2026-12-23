// Added for Mistwarden on 2026-12-23.
// ============================================
// /dev/stat-skills: the saves and skills editor of a 5E creature with the creature of the approved sketch
// (Adult Black Dragon, two typed skills, one imported). Dev only.
//   ?w=374     one frame of that width instead of 384, 960 and 390
//   ?theme=<id> a preset theme
//   ?panel      the stat block editor as NpcQuickEditor's narrow panel holds it
// ============================================

import { useState } from 'react';
import { ProficiencyEditor, StatBlockEditor } from '@/components/campaign/npc-stat-blocks';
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
  const [statBlock, setStatBlock] = useState(DRAGON);
  return (
    <div data-frame="panel" className="max-w-sm bg-paper-white p-4">
      <div className="glass-panel p-3 max-h-96 overflow-y-auto">
        <StatBlockEditor statBlock={statBlock} onChange={setStatBlock} gameSystem="FIFTH_EDITION" />
      </div>
    </div>
  );
}

export default function StatSkills() {
  if (Q.has('panel')) return <main className="min-h-screen bg-canvas text-ink"><Panel /></main>;
  return (
    <main className="flex min-h-screen flex-wrap items-start gap-6 bg-canvas text-ink">
      {WIDTHS.map((width) => <Frame key={width} width={width} />)}
    </main>
  );
}
