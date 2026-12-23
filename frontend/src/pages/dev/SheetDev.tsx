// Added for Mistwarden on 2026-12-23.
// /dev/sheet: the new sheet (components/sheet) with sample characters. ?only=aldric,fighter,level1,down,long
// &w=384&h=772&tab=spells&open=Fireball&theme=<id>. Its tabs are stubs; the sample spell rows stand in until S3.

import { useEffect, useState, type FC } from 'react';
import { Clock, Hand, Hourglass, Ruler, ShieldCheck } from 'lucide-react';
import Sheet from '@/components/sheet/Sheet';
import SheetRow, { SheetRowButton } from '@/components/sheet/SheetRow';
import type { TabProps } from '@/components/sheet/types';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import StateIcon from '@/components/ui/StateIcon';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { cn } from '@/utils/cn';
import { spellSymbol } from '@/utils/libraryRowContent';
import { applyThemeColors, getThemeById } from '@/themes';
import type { Character } from '@/types';

const Q = new URLSearchParams(window.location.search);
const WIDTH = Number(Q.get('w')) || 384;
const HEIGHT = Number(Q.get('h')) || 772;
const ONLY = Q.get('only')?.split(',');
const theme = getThemeById(Q.get('theme') ?? '');
if (theme) applyThemeColors(theme.colors);

// A socket that takes every turn mark, so the turn line stands as a player's in a fight.
const FAKE_SOCKET = { socket: { on: () => {}, off: () => {}, setEconomy: async () => ({ ok: true }) }, status: 'connected' } as unknown as React.ContextType<typeof WebSocketContext>;

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
function sheet(name: string, cls: string, level: number, scores: number[], proficient: number[], more: object): Character {
  const keys = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
  const prof = 2 + Math.floor((level - 1) / 4);
  const data = {
    characterName: name, class: cls, level, race: 'Human', classes: [{ name: cls, level }], proficiencyBonus: prof,
    stats: Object.fromEntries(keys.map((k, i) => [k, stat(scores[i]!)])),
    savingThrows: Object.fromEntries(keys.map((k, i) => [k, { proficient: proficient.includes(i), bonus: stat(scores[i]!).modifier + (proficient.includes(i) ? prof : 0) }])),
    skills: {}, speed: 30, inventory: [], attacks: [], conditions: [], ...more,
  };
  return { id: name, name, gameSystem: 'FIFTH_EDITION', campaignId: null, data } as unknown as Character;
}

const paladin = (hp: number, more: object = {}) => sheet('Aldric', 'Paladin', 5, [18, 10, 14, 9, 12, 16], [4, 5], {
  hp: { current: hp, maximum: 44, temporary: hp ? 5 : 0 }, armorClass: 18, conditions: ['Deafened'], concentration: { spell: 'Bless' }, inspiration: true,
  spellcasting: { ability: 'charisma', spellSlots: { '1': { total: 4, used: 0 } }, spells: [{ name: 'Bless', level: 1, prepared: true }] }, ...more,
});

const CASES: { id: string; title: string; character: Character; fight?: boolean; content?: 'spells' | 'long' }[] = [
  { id: 'aldric', title: 'Aldric, a paladin in a fight', character: paladin(38), fight: true, content: 'spells' },
  { id: 'fighter', title: 'No spells', character: sheet('Maren', 'Fighter', 5, [16, 13, 14, 10, 12, 8], [0, 2], { hp: { current: 44, maximum: 44, temporary: 0 }, armorClass: 18 }) },
  { id: 'level1', title: 'Level 1 without spells', character: sheet('Tobin', 'Rogue', 1, [10, 16, 12, 13, 11, 14], [1, 3], { hp: { current: 9, maximum: 9, temporary: 0 }, armorClass: 14 }) },
  { id: 'down', title: 'Down at 0', character: paladin(0) },
  {
    id: 'long', title: 'A long sheet', content: 'long', character: sheet('Seraphina Quillon Vanderbergen', 'Fighter', 5, [16, 14, 14, 12, 10, 13], [0, 2], {
      race: 'Half-Elf', alignment: 'chaotic good', hp: { current: 41, maximum: 68, temporary: 0 }, armorClass: 17, exhaustionLevel: 1,
      classes: [{ name: 'Fighter', level: 5, subclass: 'Champion' }, { name: 'Wizard', level: 3, subclass: 'School of Evocation' }, { name: 'Rogue', level: 2 }],
      conditions: ['Prone', 'Poisoned', 'Frightened', 'Deafened'], concentration: { spell: 'Haste' },
    }),
  },
];

useGameStore.setState({
  effects: ['Bless', 'Shield of Faith', 'Aid'].map((name) => ({ id: name, targetCharacterId: 'Aldric', pending: false, hidden: false, effect: { name, source: { kind: 'spell', name }, modifiers: [] } })) as never,
});

for (const c of CASES.filter((c) => c.fight)) {
  useGameStore.getState().setCombatState({
    active: true, round: 1, currentTokenId: 'token',
    combatants: [{ tokenId: 'token', mapId: 'map', name: c.character.name, imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: null, characterId: c.character.id, economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 30 } }],
  });
}

// The second line's symbols are 18 px (R8), a sentence's 14 (sketch .det .el).
const ROW = cn('mr-1 inline size-4.5', ICON_ON_CAPS_18);
const IN_TEXT = 'mr-1.5 inline size-3.5 align-[-0.125rem] [stroke-width:1.6] [&>*]:[vector-effect:non-scaling-stroke]';
const dc = <><ShieldCheck viewBox="3.2 0 17.6 24" className={cn(ROW, 'mr-[0.3125rem] w-[0.825rem]')} aria-hidden="true" />DC 19 <AbilityIcon ability="dexterity" size={18} className={ROW} />DEX</>;
const range = (ft: number) => <><Ruler className={ROW} aria-hidden="true" />{ft} ft</>;
const fire = <DiceTerm groups={[{ expression: '8d6', type: 'fire' }]} size={18} tap={false} />;
const dmg = (count: number) => <><b className="font-bold text-ink">{count}</b><span className="font-medium">d6</span> <DamageTypeIcon type="fire" size={14} className="inline align-[-0.125rem]" /></>;

/** The spell's own symbol in a ring, as the library's disc picks it. */
function Ring({ name }: { name: string }) {
  const { icon: Icon, src, damage } = spellSymbol({ name });
  if (Icon) return <Icon aria-hidden="true" />;
  if (damage) return <DamageTypeIcon type={damage} size={20} />;
  return src ? <span aria-hidden="true" className="size-5 bg-current" style={{ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")`, maskSize: 'contain', WebkitMaskSize: 'contain' }} /> : null;
}

const cast = <SheetRowButton>Cast</SheetRowButton>;
const Spells: FC<TabProps> = ({ openRow }) => (
  <div>
    <SheetRow symbol={<Ring name="Greater Invisibility" />} tone="helps" title="Greater Invisibility" trailing={cast}
      parts={[<><StateIcon name="concentrating" size={14} className="mr-1 inline align-[-0.125rem]" />Concentration</>, <><Hand className={ROW} aria-hidden="true" />Touch</>]}
      details={{ text: 'You or a creature you touch becomes invisible until the spell ends.', source: 'SRD 5.1' }} open={openRow.key === 'gi'} onToggle={() => openRow.toggle('gi')} />
    <SheetRow symbol={<Ring name="Fireball" />} tone="harms" title="Fireball" trailing={cast} parts={openRow.key === 'Fireball' ? [fire, dc] : [fire, dc, range(150)]}
      open={openRow.key === 'Fireball'} onToggle={() => openRow.toggle('Fireball')}
      details={{
        school: '3rd-level evocation',
        facts: [
          { icon: <Clock aria-hidden="true" />, label: 'Casting Time', value: '1 action' },
          { icon: <Ruler aria-hidden="true" />, label: 'Range', value: '150 feet' },
          { icon: <Hand aria-hidden="true" />, label: 'Components', value: 'V, S, M (a tiny ball of bat guano and sulfur)' },
          { icon: <Hourglass aria-hidden="true" />, label: 'Duration', value: 'Instantaneous' },
        ],
        text: <>A bright streak flashes from your pointing finger to a point you choose within range and then blossoms with a low roar into an explosion of flame. Each creature in a <span className="whitespace-nowrap"><Ruler className={IN_TEXT} aria-hidden="true" />20-foot-radius</span> sphere centered on that point must make a <span className="whitespace-nowrap"><AbilityIcon ability="dexterity" size={14} className={IN_TEXT} />Dexterity</span> saving throw. A target takes {dmg(8)} fire damage on a failed save, or half as much damage on a successful one. The fire spreads around corners. It ignites flammable objects in the area that aren’t being worn or carried.</>,
        higher: <>When you cast this spell using a spell slot of 4th level or higher, the damage increases by {dmg(1)} for each slot level above 3rd.</>,
        source: 'SRD 5.1',
      }} />
    <SheetRow symbol={<Ring name="Counterspell" />} mark="reaction" title="Counterspell" trailing={cast} parts={[range(60)]} />
    <SheetRow symbol={<Ring name="Ice Storm" />} tone="harms" title="Ice Storm" trailing={cast} parts={[<DiceTerm key="d" groups={[{ expression: '2d8', type: 'bludgeoning' }, { expression: '4d6', type: 'cold' }]} size={18} tap={false} />, dc, range(300)]} />
    <SheetRow symbol={<Ring name="Shield of Faith" />} tone="helps" mark="bonus" title="Shield of Faith" trailing={cast} parts={['+2 AC', 'Concentration']} />
    <SheetRow symbol={<Ring name="Mage Armor" />} title="Mage Armor" trailing={cast} parts={['AC 13 + DEX', range(5)]} dim />
  </div>
);

const LongList: FC<TabProps> = () => (
  <div>
    {Array.from({ length: 16 }, (_, i) => (
      <SheetRow key={i} symbol={<Ring name="Fireball" />} tone={i % 3 ? 'plain' : 'harms'} title={i % 2 ? 'Longbow of the Northern Watch' : 'Longsword'} parts={['Melee 5 ft', '1d8 + 3 slashing']} trailing={<SheetRowButton>Attack</SheetRowButton>} />
    ))}
  </div>
);

const CONTENT = { spells: { spells: Spells }, long: { sheet: LongList, inventory: LongList } };

export default function SheetDev() {
  const [ready, setReady] = useState(false);
  // A tab and an open row from the address, pressed as a hand would.
  useEffect(() => {
    const tab = Q.get('tab');
    if (tab) document.querySelectorAll<HTMLElement>(`[id$="-tab-${tab}"]`).forEach((el) => el.click());
    const open = Q.get('open');
    if (open) setTimeout(() => document.querySelectorAll<HTMLElement>('[data-row-item] button[aria-expanded="false"]').forEach((el) => { if (el.textContent === open) el.click(); }));
    setReady(true);
  }, []);
  return (
    <WebSocketContext.Provider value={FAKE_SOCKET}>
    <div className="flex min-h-page flex-wrap items-start gap-6 bg-canvas sm:p-4" data-ready={ready}>
      {CASES.filter((c) => !ONLY || ONLY.includes(c.id)).map(({ id, title, character, content }) => (
        <section key={id} data-case={id} className="flex max-w-full flex-col gap-2" style={{ width: `${WIDTH / 16}rem` }}>
          <p className="font-mono text-xs text-accent-ink">{title}</p>
          <div className="overflow-hidden rounded-2xl shadow-[0_0_0_1px_var(--color-float-edge)]" style={{ height: `${HEIGHT / 16}rem` }}>
            <Sheet character={character} onRoll={() => {}} content={content && CONTENT[content]} />
          </div>
        </section>
      ))}
    </div>
    </WebSocketContext.Provider>
  );
}
