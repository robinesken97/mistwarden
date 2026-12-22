// Added for Mistwarden on 2026-12-18.
// ============================================
// Dev only (/dev/spell-icons, never in a production build): every spell its own
// icon, as the real components draw it. The sheet's Spells tab (SpellcastingBlock
// rows) and the play page's roll log (PlayRollLog) take whatever spellSymbol gives;
// the Library rows are drawn twice, "today" (the school's glyph, spellSymbol with
// a school only) and "new" (the whole spell). Sample names are SRD 5.1, except
// the one fixture (Sample spell).
// ============================================

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SpellcastingBlock } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import LibraryRow from '@/components/campaign/LibraryRow';
import { PlayRollLog } from '@/components/character/play/PlayRollLog';
import { SettingsCard } from '@/components/ui';
import { queryKeys } from '@/hooks/queries';
import type { SpellSummary } from '@/types/spells';
import { spellLine, spellSource, spellSymbol, spellSymbolPick, spellType } from '@/utils/libraryRowContent';
import facts from '@/utils/__tests__/fixtures/srdSpellFacts.json';

const CAMPAIGN = 'dev-spell-icons';
const SAVED = '2026-12-01T00:00:00.000Z';
const SYNCED = { librarySyncedAt: '2026-12-02T00:00:00.000Z' };

interface Sample { name: string; level: number; school: string; why: string; extra?: Partial<SpellSummary> }
const base = { castingTime: '1 action', range: '60 feet', duration: 'Instantaneous', classes: ['Wizard'] };
// why: the legend's group, so the page and the legend name the same rows.
const SAMPLES: Sample[] = [
  { name: 'Fireball', level: 3, school: 'Evocation', why: 'map', extra: { damage: '8d6 fire', saveAbility: 'dexterity' } },
  { name: 'Fire Bolt', level: 0, school: 'Evocation', why: 'map', extra: { damage: '1d10 fire', attackType: 'ranged' } },
  { name: 'Lightning Bolt', level: 3, school: 'Evocation', why: 'map', extra: { damage: '8d6 lightning', saveAbility: 'dexterity' } },
  { name: 'Magic Missile', level: 1, school: 'Evocation', why: 'map', extra: { damage: '1d4+1 force', projectiles: 3 } },
  { name: 'Eldritch Blast', level: 0, school: 'Evocation', why: 'map', extra: { damage: '1d10 force', attackType: 'ranged' } },
  { name: 'Thunderwave', level: 1, school: 'Evocation', why: 'map', extra: { damage: '2d8 thunder', saveAbility: 'constitution' } },
  { name: 'Moonbeam', level: 2, school: 'Evocation', why: 'map', extra: { damage: '2d10 radiant', saveAbility: 'constitution' } },
  { name: 'Ice Storm', level: 4, school: 'Evocation', why: 'map', extra: { damage: '2d8 bludgeoning; 4d6 cold', saveAbility: 'dexterity' } },
  { name: 'Spiritual Weapon', level: 2, school: 'Evocation', why: 'map', extra: { castingTime: '1 bonus action' } },
  { name: 'Darkness', level: 2, school: 'Evocation', why: 'map' },
  { name: 'Produce Flame', level: 0, school: 'Conjuration', why: 'map', extra: { damage: '1d8 fire', attackType: 'ranged', range: 'Self' } },
  { name: 'Flaming Sphere', level: 2, school: 'Conjuration', why: 'map', extra: { damage: '2d6 fire', saveAbility: 'dexterity' } },
  { name: 'Call Lightning', level: 3, school: 'Conjuration', why: 'map', extra: { damage: '3d10 lightning', saveAbility: 'dexterity' } },
  { name: 'Ray of Frost', level: 0, school: 'Evocation', why: 'map', extra: { damage: '1d8 cold', attackType: 'ranged' } },
  { name: 'Disintegrate', level: 6, school: 'Transmutation', why: 'map', extra: { damage: '10d6+40 force', saveAbility: 'dexterity' } },
  { name: 'Forcecage', level: 7, school: 'Evocation', why: 'map', extra: { range: '100 feet' } },
  { name: 'Scorching Ray', level: 2, school: 'Evocation', why: 'map', extra: { damage: '2d6 fire', attackType: 'ranged', projectiles: 3 } },
  { name: 'Faerie Fire', level: 1, school: 'Evocation', why: 'map', extra: { saveAbility: 'dexterity' } },
  { name: 'Cure Wounds', level: 1, school: 'Evocation', why: 'family', extra: { healing: '1d8+mod', castingTime: '1 action', range: 'Touch' } },
  { name: 'Mass Cure Wounds', level: 5, school: 'Evocation', why: 'family', extra: { healing: '3d8+mod' } },
  { name: 'Healing Word', level: 1, school: 'Evocation', why: 'family', extra: { healing: '1d4+mod', castingTime: '1 bonus action' } },
  { name: 'Mass Healing Word', level: 3, school: 'Evocation', why: 'family', extra: { healing: '1d4+mod', castingTime: '1 bonus action' } },
  { name: 'Heal', level: 6, school: 'Evocation', why: 'family', extra: { healing: '70' } },
  { name: 'Mass Heal', level: 9, school: 'Evocation', why: 'family', extra: { healing: '700' } },
  { name: 'Lesser Restoration', level: 2, school: 'Abjuration', why: 'family', extra: { range: 'Touch' } },
  { name: 'Greater Restoration', level: 5, school: 'Abjuration', why: 'family', extra: { range: 'Touch' } },
  { name: 'Invisibility', level: 2, school: 'Illusion', why: 'family', extra: { range: 'Touch' } },
  { name: 'Greater Invisibility', level: 4, school: 'Illusion', why: 'family', extra: { range: 'Touch' } },
  { name: 'Hold Person', level: 2, school: 'Enchantment', why: 'family', extra: { saveAbility: 'wisdom' } },
  { name: 'Hold Monster', level: 5, school: 'Enchantment', why: 'family', extra: { saveAbility: 'wisdom' } },
  { name: 'Shield', level: 1, school: 'Abjuration', why: 'map', extra: { castingTime: '1 reaction', range: 'Self' } },
  { name: 'Mage Armor', level: 1, school: 'Abjuration', why: 'map', extra: { range: 'Touch' } },
  { name: 'Counterspell', level: 3, school: 'Abjuration', why: 'map', extra: { castingTime: '1 reaction' } },
  { name: 'Bless', level: 1, school: 'Enchantment', why: 'map' },
  { name: 'Sleep', level: 1, school: 'Enchantment', why: 'map', extra: { hpPool: '5d8' } },
  { name: 'Misty Step', level: 2, school: 'Conjuration', why: 'map', extra: { castingTime: '1 bonus action', range: 'Self' } },
  { name: 'Revivify', level: 3, school: 'Necromancy', why: 'map', extra: { range: 'Touch' } },
  { name: 'Prayer of Healing', level: 2, school: 'Evocation', why: 'effect', extra: { healing: '2d8+mod', castingTime: '10 minutes' } },
  { name: 'Burning Hands', level: 1, school: 'Evocation', why: 'effect', extra: { damage: '3d6 fire', saveAbility: 'dexterity', range: 'Self (15-foot cone)' } },
  { name: 'Sample spell', level: 2, school: 'Evocation', why: 'effect', extra: { damage: '3d8 radiant', attackType: 'ranged' } },
  { name: 'Detect Magic', level: 1, school: 'Divination', why: 'school', extra: { range: 'Self' } },
  { name: 'Disguise Self', level: 1, school: 'Illusion', why: 'school', extra: { range: 'Self' } },
  { name: 'Alarm', level: 1, school: 'Abjuration', why: 'icon', extra: { range: '30 feet' } },
  { name: 'Haste', level: 3, school: 'Transmutation', why: 'icon', extra: { range: '30 feet' } },
  { name: 'Fear', level: 3, school: 'Illusion', why: 'icon', extra: { saveAbility: 'wisdom' } },
  { name: 'Suggestion', level: 2, school: 'Enchantment', why: 'icon', extra: { saveAbility: 'wisdom' } },
  { name: 'Mass Suggestion', level: 6, school: 'Enchantment', why: 'icon', extra: { saveAbility: 'wisdom' } },
  { name: 'Web', level: 2, school: 'Conjuration', why: 'icon', extra: { damage: '2d4 fire', saveAbility: 'dexterity' } },
  { name: 'Teleport', level: 7, school: 'Conjuration', why: 'icon', extra: { damage: '3d10 force', range: '10 feet' } },
  { name: 'Prismatic Spray', level: 7, school: 'Evocation', why: 'icon', extra: { damage: '10d6 fire; 10d6 acid', saveAbility: 'dexterity' } },
  { name: 'Raise Dead', level: 5, school: 'Necromancy', why: 'icon', extra: { range: 'Touch' } },
  { name: 'Conjure Elemental', level: 5, school: 'Conjuration', why: 'school', extra: { concentration: true } },
  { name: 'Augury', level: 2, school: 'Divination', why: 'shared', extra: { castingTime: '1 minute', range: 'Self' } },
  { name: 'Resistance', level: 0, school: 'Abjuration', why: 'shared', extra: { range: 'Touch', concentration: true } },
  { name: 'Polymorph', level: 4, school: 'Transmutation', why: 'shared', extra: { range: '60 feet', saveAbility: 'wisdom' } },
  { name: 'Conjure Animals', level: 3, school: 'Conjuration', why: 'shared', extra: { range: '60 feet', concentration: true } },
  { name: 'Sanctuary', level: 1, school: 'Abjuration', why: 'shared', extra: { castingTime: '1 bonus action', range: '30 feet', saveAbility: 'wisdom' } },
  { name: 'Hallow', level: 5, school: 'Evocation', why: 'shared', extra: { castingTime: '24 hours', range: 'Touch' } },
  { name: 'Gate', level: 9, school: 'Conjuration', why: 'shared', extra: { range: '60 feet', concentration: true } },
  { name: 'Plane Shift', level: 7, school: 'Conjuration', why: 'shared', extra: { range: 'Touch', saveAbility: 'charisma' } },
  { name: 'Dream', level: 5, school: 'Illusion', why: 'shared', extra: { damage: '3d6 psychic', castingTime: '1 minute', range: 'Special' } },
];

const SPELLS = SAMPLES.map((s, i) => ({ id: `s${i}`, updatedAt: SAVED, source: 'srd', gameSystem: null, campaignId: null, area: null, element: 'none', components: 'V, S', concentration: false, ritual: false, ...base, ...s.extra, name: s.name, level: s.level, school: s.school })) as unknown as SpellSummary[];

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const SHEET = {
  characterName: 'Ilse', level: 17, proficiencyBonus: 6, class: 'Wizard', classes: [{ name: 'Wizard', level: 17 }],
  stats: { strength: stat(10), dexterity: stat(14), constitution: stat(14), intelligence: stat(20), wisdom: stat(12), charisma: stat(12) },
  hp: { maximum: 90, current: 90, temporary: 0 }, featuresAndTraits: [],
  spellcasting: {
    ability: 'Intelligence',
    slots: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => [l, { total: 2, expended: 0 }])),
    spells: SPELLS.map((s) => ({ name: s.name, level: s.level, prepared: true, librarySpellId: s.id, libraryAppliedId: s.id, ...SYNCED })),
  },
};
const noop = () => {};
const LIVE = { cast: noop, slotsOnCast: 'auto', concentrationMode: 'suggest', markSlot: noop, concentrate: noop, setPrepared: noop, endConcentration: noop } as unknown as SheetLive;

const LOG = [
  ['Fireball', '3rd level', '8d6 = 27'], ['Cure Wounds', '1st level', '1d8+4 = 9'], ['Mass Healing Word', '3rd level', '1d4+4 = 7'],
  ['Magic Missile', '1st level', '1d4+1 = 4'], ['Burning Hands', '1st level', '3d6 = 11'], ['Detect Magic', '1st level', ''],
].map(([what, level, roll], i) => ({
  key: `l${i}`, kind: 'line' as const, who: 'Ilse', timestamp: new Date(Date.UTC(2026, 11, 18, 18, i)).toISOString(),
  text: `Ilse casts ${what} (${level})${roll ? ` · ${roll}` : ''}`,
}));

function LibraryList({ today }: { today: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul>
      {SPELLS.map((s) => (
        <LibraryRow
          key={s.id} name={s.name} source={spellSource(s)} type={spellType(s.school)} line={spellLine(s)}
          expanded={open === s.id} onToggle={() => setOpen(open === s.id ? null : s.id)}
          symbol={<SymbolDisc {...(today ? spellSymbol(s.school) : spellSymbol(s))} className="size-10" />}
        />
      ))}
    </ul>
  );
}

/** `?all&nolines`: the look decision without the lucide line icons (only glyphs, condition pictograms, damage and area symbols): a spell whose mark is a line icon has its school's glyph. */
function symbolOf(r: { name: string; school: string; damage: string | null; healing: string | null; element: string }, noLines: boolean) {
  return noLines && spellSymbolPick(r).mark?.startsWith('lucide:') ? spellSymbol(r.school) : spellSymbol(r);
}

/** Every SRD spell at 1x (?all): the contact sheet of the symbol mapping, as the library draws each (name only, as the sheet's unlinked rows have it, plus the library's mechanics). */
function AllSpells({ noLines }: { noLines: boolean }) {
  const rows = (facts.rows as [string, number, string, string | null, string | null, string][]).map(([name, level, school, damage, healing, element]) => ({ name, level, school, damage, healing, element }));
  return (
    <ul data-section="all" className="grid w-full max-w-[85rem] grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:grid-cols-6">
      {rows.map((r) => (
        <li key={r.name} className="flex items-center gap-2">
          <SymbolDisc {...symbolOf(r, noLines)} className="size-10" />
          <span className="min-w-0 text-sm leading-tight">{r.name}</span>
        </li>
      ))}
    </ul>
  );
}

export default function SpellIcons() {
  const client = useQueryClient();
  const [ready] = useState(() => { client.setQueryData(queryKeys.campaignSpells(CAMPAIGN), SPELLS); return true; });
  // The log opens as the play page's bar does.
  useEffect(() => { (document.querySelector('[data-play-log] button[aria-expanded=false]') as HTMLElement | null)?.click(); }, []);
  if (new URLSearchParams(window.location.search).has('all')) {
    return <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas px-4 py-6 text-ink md:px-6"><AllSpells noLines={new URLSearchParams(window.location.search).has('nolines')} /></main>;
  }
  return (
    <main className="relative z-10 flex min-h-page flex-col items-center bg-canvas px-4 py-6 text-ink md:px-6">
      <div className="grid w-full max-w-[85rem] items-start gap-6 md:grid-cols-2">
        <section data-section="sheet" style={sheetAccentVariables(undefined)}>
          {ready && <SpellcastingBlock spellcasting={SHEET.spellcasting as never} character={SHEET} campaignId={CAMPAIGN} live={LIVE} onRollAttack={noop} onRollDamage={noop} />}
        </section>
        <div className="flex flex-col gap-6">
          <SettingsCard title="Roll log (casts)"><div data-section="log" className="relative min-h-[40rem] [--play-log-max:38rem]"><PlayRollLog entries={LOG} userId="u1" where="This page only." /></div></SettingsCard>
          <SettingsCard title="Library rows, new"><div data-section="library-new"><LibraryList today={false} /></div></SettingsCard>
          <SettingsCard title="Library rows, today (school glyph)"><div data-section="library-today"><LibraryList today /></div></SettingsCard>
        </div>
      </div>
    </main>
  );
}
