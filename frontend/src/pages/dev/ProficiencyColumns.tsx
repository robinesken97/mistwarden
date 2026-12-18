// Added for Mistwarden on 2026-12-18.
// ============================================
// "Proficiencies & Senses" in three columns (owner's sketch r4-R12b, R12c), for /dev/vergleich only: the sheet's own title and
// sub-header, the numbers from the sheet's own rules (skill and passive breakdowns, proficiency groups), the skills' own symbols
// (skillIcons.ts). Not wired into FifthEditionCharacterView: the owner decides from the picture first. Four groups of three
// columns, a hairline between groups (16 of ink each side), one symbol for every entry (14 px, on the capitals' middle). The
// symbols of armor, weapons, tools and languages are placeholders (lucide glyphs the app does not yet use for these elements).
// ============================================

import { Anvil, Dices, Languages, Shield, Shirt, Sword, Swords, type LucideIcon } from 'lucide-react';
import { Pencil } from 'lucide-react';
import HeadButton from '@/components/character-sheets/fifth-edition/components/HeadButton';
import { SKILL_NAMES } from '@/components/character-sheets/fifth-edition/components/SkillsList';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { SHEET_TITLE, SHEET_TITLE_TEXT } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { BlockHeader } from '@/components/ui/Block';
import StateIcon from '@/components/ui/StateIcon';
import { STATE_ICON_GLYPHS, type StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { collectModifiers } from '@/utils/rules/effects';
import { exhaustionLevel, fifthEditionPassiveBreakdown, fifthEditionSkillBreakdown, formatModifier } from '@/utils/rules/fifthEdition';
import { readProficiencyGroups } from '@/utils/proficiencies';

/** Placeholders: the entry's glyph by its words (armor, weapons, tools). */
const armorIcon = (word: string): LucideIcon => (/shield/i.test(word) ? Shield : Shirt);
const weaponIcon = (word: string): LucideIcon => (/martial/i.test(word) ? Swords : Sword);
const toolIcon = (word: string): LucideIcon => (/dice|game|cards|chess/i.test(word) ? Dices : Anvil);

const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const list = (text: string) => text.split(',').map((e) => e.trim()).filter(Boolean).map(cap);
/** The glyph sits on the middle of the word's capitals: its margin gives back what its 14 px has over them. */
const ICON = 'my-[calc(.5cap-7px)] size-3.5 shrink-0 text-ink-secondary';
const WORD = '[text-box:trim-both_cap_alphabetic] min-w-0 wrap-break-word';

interface Entry { key: string; icon?: React.ReactNode; word: string; value?: string; muted?: boolean }

const Item = ({ e }: { e: Entry }) => (
  <li className={`flex min-w-0 items-start gap-1.5 text-sm ${e.muted ? 'text-ink-muted' : 'text-ink'}`}>
    {e.icon}
    <span className={WORD}>{e.word}</span>
    {/* One width for a column's figures, centred in it, so they share a vertical line (rules 2). */}
    {e.value !== undefined && <b className={`ml-auto w-7 shrink-0 text-center font-semibold tabular-nums ${WORD}`}>{e.value}</b>}
  </li>
);

const Head = ({ children }: { children: string }) => <BlockHeader as="h4" tone="sub" size={16} className="text-(--sheet-accent)">{children}</BlockHeader>;
const NONE: Entry[] = [{ key: 'none', word: 'None', muted: true }];

/** A head over entries in three columns (the skills, the passive senses). */
const Spread = ({ title, entries }: { title: string; entries: Entry[] }) => (
  <div className="min-w-0">
    <Head>{title}</Head>
    <ul className="mt-4 grid grid-cols-3 gap-x-6 gap-y-4">{(entries.length ? entries : NONE).map((e) => <Item key={e.key} e={e} />)}</ul>
  </div>
);

/** Three heads, each over its own column of entries. */
const Columns = ({ columns }: { columns: Array<{ title: string; entries: Entry[] }> }) => (
  <div className="grid grid-cols-3 gap-x-6">
    {columns.map((c) => (
      <div key={c.title} className="min-w-0">
        <Head>{c.title}</Head>
        <ul className="mt-4 flex flex-col gap-4">{(c.entries.length ? c.entries : NONE).map((e) => <Item key={e.key} e={e} />)}</ul>
      </div>
    ))}
  </div>
);

/** A hairline over every group after the first: 16 px of ink from the last words, 16 to the next head's capitals. */
const BREAK = 'mt-4 border-t border-ink/12 pt-4';

export default function ProficiencyColumns({ data }: { data: FifthEditionCharacterData }) {
  const mods = collectModifiers({ sheet: data, applied: [] });
  const groups = readProficiencyGroups(data);
  const skills: Record<string, { proficient?: boolean; expertise?: boolean }> = (data.skills ?? {}) as Record<string, { proficient?: boolean; expertise?: boolean }>;
  const skillIcon = (key: string) => { const Icon = SKILL_ICONS[key]; return <Icon aria-hidden="true" className={ICON} />; };
  const skillEntries: Entry[] = Object.keys(SKILL_NAMES).filter((key) => skills[key]?.proficient || skills[key]?.expertise)
    .map((key) => ({ key, icon: skillIcon(key), word: SKILL_NAMES[key], value: formatModifier(fifthEditionSkillBreakdown(data, key, mods).total) }));
  const senses: Entry[] = ['perception', ...(skills.insight ? ['insight'] : []), ...(skills.investigation ? ['investigation'] : [])]
    .map((key) => ({ key, icon: skillIcon(key), word: SKILL_NAMES[key], value: String(fifthEditionPassiveBreakdown(data, key, key === 'perception' ? data.passivePerceptionBonus ?? 0 : 0, mods).total) }));
  const kind = (words: string, glyph: (w: string) => LucideIcon): Entry[] => list(words).map((w) => { const Icon = glyph(w); return { key: w, icon: <Icon aria-hidden="true" className={ICON} />, word: w }; });
  const conditions: Entry[] = (data.conditions ?? []).map((c) => ({ key: c, word: cap(c), icon: c in STATE_ICON_GLYPHS ? <StateIcon name={c as StateIconName} size={14} className={ICON} /> : undefined }));
  const exhaustion = exhaustionLevel(data.exhaustionLevel);
  return (
    <section>
      <h3 className={SHEET_TITLE}>
        <span className={SHEET_TITLE_TEXT}>Proficiencies &amp; Senses</span>
        <HeadButton icon={Pencil} label="Edit" />
      </h3>
      <div className="[text-box:none]">
        <Spread title="Skills" entries={skillEntries} />
        <div className={BREAK}><Spread title="Passive senses" entries={senses} /></div>
        <div className={BREAK}>
          <Columns columns={[
            { title: 'Armor', entries: kind(groups.armor, armorIcon) },
            { title: 'Weapons', entries: kind(groups.weapons, weaponIcon) },
            { title: 'Tools', entries: kind(groups.tools, toolIcon) },
          ]} />
        </div>
        <div className={BREAK}>
          <Columns columns={[
            { title: 'Languages', entries: kind(groups.languages, () => Languages) },
            { title: 'Conditions', entries: conditions },
            { title: 'Exhaustion', entries: [{ key: 'level', word: String(exhaustion) }] },
          ]} />
        </div>
      </div>
    </section>
  );
}
