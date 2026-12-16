// Added for Mistwarden on 2026-12-16.
// ============================================
// Descriptions pilot: how the long rules texts (class, item, creature, spell) could look, on a dev-only route (/dev/descriptions, App.tsx, never in a
// production build). Nothing here reaches a normal page: the real row shells (LibraryRow, ItemRow, StaticLibraryRow) carry either today's detail
// component or the pilot's composition (descriptions/looks.tsx, common/RulesText.tsx). The SRD 5.1 text of the five samples is in
// descriptions/srdSamples.ts, word for word; the elements marked in it by hand are descriptions/marks.ts. States by query:
//   /dev/descriptions                  every sample, today's look
//   /dev/descriptions?look=a           every match with its symbol
//   /dev/descriptions?look=b           a symbol only on the first mention of an element in a paragraph, later ones in the fixed style
//   ?open=Second Wind                  the class's feature that is open at first (default Fighting Style)
//   ?hitdice=1d6 per wizard level      the class's Hit Dice value (its symbol is that die)
//   ?senses=long                       a creature with a long sense (blindsight 60 ft. with its bracket)
//   ?wide=1                            the panel 48rem wide instead of 28rem (more tiles in a row)
//   ?sample=class|item|creature|spell|shield|sheet|symbols   one sample alone (shield, detect: the second and third spell (Detect Magic has Concentration and Ritual); symbols: the sheet of fact symbols)
// Item names are SRD 5.1 or invented.
// ============================================

import '@/styles/note-markdown.css';
import { useMemo, useState } from 'react';
import api from '@/services/api';
import { CampaignContext } from '@/contexts/CampaignContext';
import { InPanelContext } from '@/components/ui/SlideOver';
import { BlockStack } from '@/components/ui/Block';
import LibraryRow, { INLINE_SYMBOL, ItemRow, RarityRing, SourceHint, metaNodes } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import TokenSymbol from '@/components/campaign/TokenSymbol';
import OptionIcon from '@/components/campaign/OptionIcon';
import { ClassText, optionEntries } from '@/components/campaign/OptionsLibrary';
import { ItemDescription } from '@/components/campaign/ItemLibrary';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { StatBlockViewer } from '@/components/campaign/npc-stat-blocks';
import { SHEET_COLUMN, sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { itemDisplayName, itemMeta, itemSymbol, libraryItemFacts, creatureLine, creatureSource, itemType, spellLine, spellSource, spellSymbol, spellType } from '@/utils/libraryRowContent';
import { libraryRowData } from '@/utils/libraryRows';
import { creatureTypeIcon, statBlockIcon } from '@/utils/tokenIcons';
import Price from '@/components/ui/Price';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { GameSystem, TokenDisposition, type CreatureTemplate, type NpcStatBlock } from '@/types';
import type { ItemSummary, ItemTemplate } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import type { ClassListRow } from '@/types/classes';
import type { FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { FIGHTER, FIREBALL, SHIELD, DETECT_MAGIC, GIANT_SPIDER, FLAME_TONGUE } from './descriptions/srdSamples';
import { LONG_SENSES } from './descriptions/units';
import { ClassLook, CreatureLook, ItemBody, ItemLook, SpellLook } from './descriptions/looks';
import type { RulesLook } from '@/components/common/RulesText';
import SymbolSheet from './descriptions/symbolSheet';
import { FACT_SYMBOLS } from '@/components/common/factSymbols';
import { cn } from '@/utils/cn';
import { Block, Hint } from '@/components/ui/Block';
import { ItemDetails } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { inventoryParts } from '@/utils/libraryRows';

const CAMPAIGN = 'dev-descriptions';
const STATE = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const AT = '2026-12-16T00:00:00.000Z';
const LOOK: RulesLook | 'today' = STATE.get('look')?.toLowerCase() === 'a' ? 'A' : STATE.get('look')?.toLowerCase() === 'b' ? 'B' : 'today';
const ONE = STATE.get('sample');

// ── The samples as the app's own types hold them ──

const spellOf = (id: string, s: typeof FIREBALL | typeof SHIELD | typeof DETECT_MAGIC): SpellSummary => ({
  id, name: s.name, source: 'srd', gameSystem: null, campaignId: null, level: s.level, school: s.school.toLowerCase(), castingTime: s.castingTime, range: s.range,
  components: s.components, duration: s.duration, concentration: s.concentration, ritual: s.ritual, area: s.area as SpellSummary['area'], element: s.element as SpellSummary['element'], updatedAt: AT,
} as unknown as SpellSummary);
const SPELLS = [spellOf('fireball', FIREBALL), spellOf('shield', SHIELD), spellOf('detect-magic', DETECT_MAGIC)];
const SPELL_TEXT: Record<string, string> = { fireball: FIREBALL.description, shield: SHIELD.description, 'detect-magic': DETECT_MAGIC.description };

const ITEM: ItemSummary = {
  ...EMPTY_STRUCTURE, id: 'flame-tongue', name: FLAME_TONGUE.name, source: 'srd', gameSystem: null, campaignId: null, kind: 'weapon', subtype: FLAME_TONGUE.type, rarity: FLAME_TONGUE.rarity,
  requiresAttunement: true, attunementNote: null, costCp: null, weightLb: null, damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null, stealthDisadvantage: false,
  hidden: false, baseItemId: null, updatedAt: AT,
};

const CLASS_ROW: ClassListRow = { id: 'fighter', name: FIGHTER.name, source: 'srd', gameSystem: null, campaignId: null, updatedAt: AT, progression: FIGHTER.progression as unknown as ClassListRow['progression'] };

const CREATURE: CreatureTemplate = {
  id: 'giant-spider', name: GIANT_SPIDER.creatureType ? 'Giant Spider' : '', source: 'srd', campaignId: null, challengeRating: GIANT_SPIDER.challengeRating, creatureType: GIANT_SPIDER.creatureType,
  gameSystem: 'FIFTH_EDITION', alignment: GIANT_SPIDER.alignment, imageUrl: null, statBlock: GIANT_SPIDER as unknown as NpcStatBlock, size: { width: 2, height: 2 },
  disposition: TokenDisposition.HOSTILE, displayMode: 'pog', createdById: null, createdAt: AT, updatedAt: AT,
} as unknown as CreatureTemplate;

const SHEET_ROW: FifthEditionInventoryItem = {
  name: ITEM.name, quantity: 1, ...libraryRowData(ITEM), requiresAttunement: true, rarity: 'rare' as FifthEditionInventoryItem['rarity'],
  libraryItemId: ITEM.id, libraryAppliedId: ITEM.id, librarySyncedAt: ITEM.updatedAt,
};

// Dev only: the API answered from the samples, so the page needs no server or sign-in.
Object.assign(api, {
  getCampaignSources: async () => ({ edition: '2014', sources: [] }),
  getCampaignItem: async (): Promise<ItemTemplate> => ({ ...ITEM, description: FLAME_TONGUE.description }),
  listCampaignItems: async () => [ITEM],
  getCampaignSpell: async (_c: string | null, id: string) => ({ ...SPELLS.find((s) => s.id === id)!, description: SPELL_TEXT[id] }),
  getCampaignClass: async () => ({ ...CLASS_ROW, description: FIGHTER.description, featureTexts: FIGHTER.featureTexts, subclasses: [] }),
  listCampaignClasses: async () => ({ classes: [CLASS_ROW], subclasses: [] }),
  listCampaignCharacterOptions: async () => ({ species: [], backgrounds: [], feats: [] }),
});

const CONTEXT = {
  campaign: { id: CAMPAIGN, name: 'Practice', gameSystem: 'FIFTH_EDITION', trackEncumbrance: false, rules: {}, automation: {} },
  viewedMap: null, trackEncumbrance: false, userRole: 'GM', refreshCampaign: async () => {},
} as never;

// ── Today's detail components in their real rows (the call sites' own wrappers) ──

function ClassSample() {
  const [open, setOpen] = useState(true);
  const entry = useMemo(() => optionEntries('classes', undefined, [CLASS_ROW], CAMPAIGN)[0], []);
  return (
    <LibraryRow name={entry.name} source={{ label: 'SRD', own: false }} line={entry.line} expanded={open} onToggle={() => setOpen(!open)}
      symbol={<OptionIcon kind="class" name={entry.name} picture={entry.picture} />}>
      {open && LOOK !== 'today' && <ClassLook look={LOOK} hitDice={STATE.get('hitdice') ?? undefined} open={STATE.get('open') ?? 'Fighting Style'} from={entry.from} />}
      {open && LOOK === 'today' && (
        <div className="library-row-details flex flex-col gap-3">
          <div className="prose-notes text-xs text-ink empty:hidden"><ClassText campaignId={CAMPAIGN} row={CLASS_ROW} /></div>
          <SourceHint from={entry.from} />
        </div>
      )}
    </LibraryRow>
  );
}

function ItemSample() {
  const [open, setOpen] = useState(true);
  return (
    <ItemRow name={itemDisplayName(ITEM.name)} parts={metaNodes(itemMeta(libraryItemFacts(ITEM), { weight: false }))} rarity={itemType(ITEM.rarity).label}
      price={<Price costCp={ITEM.costCp} />} expanded={open} onToggle={() => setOpen(!open)} symbol={<RarityRing kind={ITEM.kind} rarity={ITEM.rarity} />}>
      {open && LOOK !== 'today' && <ItemLook item={ITEM} look={LOOK} from={ITEM} />}
      {open && LOOK === 'today' && (
        <BlockStack className="library-row-details">
          <ItemDescription campaignId={CAMPAIGN} item={ITEM} inRow showWeight={false} />
          <SourceHint from={ITEM} />
        </BlockStack>
      )}
    </ItemRow>
  );
}

/** The row's line 2 with the distance symbol on its range (a figure in it), for the pictures only: RowLine's cells are strings in production. */
function spellRowLine(spell: SpellSummary) {
  const line = spellLine(spell);
  if (LOOK === 'today') return line;
  const Distance = FACT_SYMBOLS.distance;
  const facts = line.facts.map((f) => (/\d/.test(f) ? <span key={f} className="whitespace-nowrap"><Distance size={14} className={cn(INLINE_SYMBOL, 'size-3.5 text-ink-secondary')} />{f}</span> : f));
  return { ...line, facts: facts as unknown as string[] };
}

function SpellSample({ spell }: { spell: SpellSummary }) {
  const [open, setOpen] = useState(true);
  return (
    <LibraryRow name={spell.name} source={spellSource(spell)} type={spellType(spell.school)} line={spellRowLine(spell)} expanded={open} onToggle={() => setOpen(!open)}
      symbol={<SymbolDisc {...spellSymbol(spell.school)} className="size-10" />}>
      {open && LOOK !== 'today' && <SpellLook spell={spell} id={spell.id} look={LOOK} from={spell} />}
      {open && LOOK === 'today' && <SpellDetails campaignId={CAMPAIGN} spell={spell}><SourceHint from={spell} /></SpellDetails>}
    </LibraryRow>
  );
}

function CreatureSample() {
  const [open, setOpen] = useState(true);
  return (
    <LibraryRow name={CREATURE.name} source={creatureSource(CREATURE)} line={creatureLine(CREATURE)} expanded={open} onToggle={() => setOpen(!open)}
      symbol={<TokenSymbol icon={creatureTypeIcon(CREATURE.creatureType) ?? statBlockIcon(CREATURE.statBlock) ?? 'person'} type="npc" disposition={CREATURE.disposition} className="size-10" />}>
      {open && LOOK !== 'today' && <CreatureLook statBlock={CREATURE.statBlock as NpcStatBlock} look={LOOK} senses={STATE.get('senses') === 'long' ? LONG_SENSES : undefined} from={CREATURE} />}
      {open && LOOK === 'today' && (
        <div className="library-row-details flex flex-col gap-3">
          <div className="glass-panel p-3">
            <StatBlockViewer statBlock={CREATURE.statBlock as NpcStatBlock} tokenName={CREATURE.name} gameSystem={GameSystem.FIFTH_EDITION} />
          </div>
          <SourceHint from={CREATURE} />
        </div>
      )}
    </LibraryRow>
  );
}

/** The inventory row's shell as InventoryList draws it (StaticLibraryRow, the open row's Block in the text column), one linked item, open. */
function SheetSample() {
  return (
    <div data-sheet-root className={`${SHEET_COLUMN} p-3 lining-nums`} style={sheetAccentVariables(undefined)}>
      <ul>
        <StaticLibraryRow data-item-row symbol={<SymbolDisc {...itemSymbol(ITEM.kind, ITEM.rarity)} className="size-10" />} name={itemDisplayName(SHEET_ROW.name)}
          parts={metaNodes(inventoryParts(SHEET_ROW, ITEM))} slots={[{ width: 40, node: <span data-item-qty className="text-base text-ink-secondary lining-nums tabular-nums">1</span> }]}>
          {LOOK === 'today' ? (
            <Block className="pb-2.5 pl-13">
              <Hint>Requires attunement</Hint>
              <ItemDetails campaignId={CAMPAIGN} item={ITEM} />
            </Block>
          ) : <BlockStack className="pb-2.5 pl-13"><ItemBody item={ITEM} look={LOOK} /></BlockStack>}
        </StaticLibraryRow>
      </ul>
    </div>
  );
}

// ── The page ──

const SAMPLES = [
  ['class', 'Fighter', () => <ul><ClassSample /></ul>],
  ['item', 'Flame Tongue', () => <ul><ItemSample /></ul>],
  ['creature', 'Giant Spider', () => <ul><CreatureSample /></ul>],
  ['spell', 'Fireball', () => <div className="library-rows-typed"><ul><SpellSample spell={SPELLS[0]} /></ul></div>],
  ['shield', 'Shield', () => <div className="library-rows-typed"><ul><SpellSample spell={SPELLS[1]} /></ul></div>],
  ['detect', 'Detect Magic', () => <div className="library-rows-typed"><ul><SpellSample spell={SPELLS[2]} /></ul></div>],
  ['sheet', 'Flame Tongue on the sheet', () => <SheetSample />],
  ['symbols', 'The fact symbols', () => <SymbolSheet />],
] as const;

export default function Descriptions() {
  return (
    <CampaignContext.Provider value={CONTEXT}>
      <InPanelContext.Provider value>
        <main className="relative z-10 min-h-page bg-canvas text-ink md:p-6">
          <h1 className="sr-only">Descriptions pilot</h1>
          <div className={ONE ? 'grid justify-items-center' : 'mx-auto grid max-w-[60rem] justify-items-center gap-6 lg:grid-cols-2 lg:items-start'}>
            {SAMPLES.filter(([id]) => (ONE ? id === ONE : id !== 'symbols')).map(([id, , Sample]) => (
              <div key={id} data-sample={id} className={cn('w-full overflow-hidden bg-paper-white md:rounded-xl', id === 'symbols' ? 'max-w-5xl' : STATE.has('wide') ? 'max-w-3xl' : 'max-w-md')}><Sample /></div>
            ))}
          </div>
        </main>
      </InPanelContext.Provider>
    </CampaignContext.Provider>
  );
}
