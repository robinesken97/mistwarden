// Added for Mistwarden on 2026-12-14.
// ============================================
// The item editor mock (itemedit, approved by Robin on 14.12.) with sample
// data, for ui-check at the five widths: a dev-only route (/dev/item-editor,
// App.tsx, never in a production build). The real ItemForm, saving nowhere,
// in a campaign that tracks encumbrance. Each state has its own URL:
//   /dev/item-editor          New item: +1 Trident, magical, silvered, versatile, thrown (mock 1 to 15)
//   /dev/item-editor?plate    Edit Plate: heavy armor, Strength 15, Stealth (mock 16 to 20)
//   /dev/item-editor?cloak    Edit Cloak of Protection: wondrous, attunement, note empty (mock 21 to 23)
//   /dev/item-editor?shield   Edit Shield: AC bonus +2 (mock 24, 25)
//   /dev/item-editor?cutlass  New item with the sketch's content (bibliothek, ed-item)
//   /dev/item-editor?spell    New spell with the sketch's content (bibliothek, ed-spell)
//   /dev/item-editor?creature    New creature with the sketch's content (bibliothek, ed-creature)
//   /dev/item-editor?creature=grows  Edit a creature that grows with its owner, that group open
//   /dev/item-editor?give        the Give dialog with the sketch's party (bibliothek, dlg-give)
//   /dev/item-editor?give=curse  the same, the fold Cursed open
//   /dev/item-editor?give=srd    a cursed SRD item: no fold, a name asked for
//   /dev/item-editor?template    New token template with the sketch's content (bibliothek, ed-tpl)
// Item names are SRD 5.1.
// ============================================

import { ItemForm } from '@/components/campaign/ItemEditor';
import { SpellForm, type SpellDraft } from '@/components/campaign/SpellLibrary';
import { CreatureForm } from '@/components/campaign/CreatureLibrary';
import { GameSystem, type CreatureTemplate } from '@/types';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { GiveDialog } from '@/components/campaign/ItemLibrary';
import { CampaignContext } from '@/contexts/CampaignContext';
import { TemplateForm } from '@/components/campaign/TokenTemplateLibrary';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import type { ItemSummary } from '@/types/items';

const item = (id: string, name: string, over: Partial<ItemSummary>): ItemSummary => ({
  ...EMPTY_STRUCTURE, id, name, source: 'custom', gameSystem: null, campaignId: 'dev-campaign', kind: 'gear', subtype: null, rarity: null, requiresAttunement: false,
  attunementNote: null, costCp: null, weightLb: null, damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null,
  stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-14T00:00:00.000Z', ...over,
});

const GROWS = {
  id: 'wolf', name: 'Wolf Companion', source: 'custom', challengeRating: '1/4', imageUrl: null, gameSystem: GameSystem.FIFTH_EDITION, size: { width: 1, height: 1 }, disposition: 'friendly', displayMode: 'pog', campaignId: 'dev',
  statBlock: { ac: 13, hpMax: 11, speed: '40 ft.', challengeRating: '1/4', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, growth: { ac: { add: { proficiency: true } }, hpMax: { atLeast: { class: 'ranger', times: 4 } }, attack: { add: { proficiency: true } }, damage: { add: { proficiency: true } }, owner: 'hero', bond: { turn: 'owner', command: 'bonus', returns: 'long' } } },
} as unknown as CreatureTemplate;

const STATES: Record<string, { item: ItemSummary; description: string; isNew?: boolean }> = {
  trident: {
    isNew: true,
    item: item('trident', '+1 Trident', {
      kind: 'weapon', rarity: 'uncommon', bonus: 1, material: 'silvered', weaponCategory: 'simple', weaponRange: 'melee', damageDice: '1d6', damageType: 'piercing',
      hands: 'versatile', versatileDie: '1d8', properties: ['Thrown (range 20/60)', 'Versatile (1d8)'], rangeNormal: 20, rangeLong: 60, costCp: 100_000, weightLb: 4,
    }),
    description: 'A silvered trident. You have a +1 bonus to attack and damage rolls made with this magic weapon.',
  },
  cutlass: {
    isNew: true,
    item: item('cutlass', 'Harbour Cutlass', {
      kind: 'weapon', rarity: 'uncommon', bonus: 1, requiresAttunement: true, weaponCategory: 'martial', weaponRange: 'melee', damageDice: '1d8', damageType: 'slashing',
      hands: 'one', properties: ['Finesse', 'Light'], costCp: 1500, weightLb: 2,
    }),
    description: 'A short heavy blade from the docks, its grip wrapped in tarred cord.',
  },
  plate: {
    item: item('plate', 'Plate', { kind: 'armor', subtype: 'Heavy Armor', armorClass: '18', armorCategory: 'heavy', baseAc: 18, strengthReq: 15, stealthDisadvantage: true, costCp: 150_000, weightLb: 65 }),
    description: 'Plate consists of shaped, interlocking metal plates to cover the entire body.',
  },
  cloak: {
    item: item('cloak', 'Cloak of Protection', { kind: 'wondrous', subtype: 'Wondrous item', rarity: 'uncommon', bonus: 1, requiresAttunement: true, costCp: 350_000, weightLb: 1 }),
    description: 'You gain a +1 bonus to AC and saving throws while you wear this cloak.',
  },
  shield: {
    item: item('shield', 'Shield', { kind: 'shield', subtype: 'Shield', armorClass: '+2', shieldAc: 2, costCp: 1000, weightLb: 6 }),
    description: 'A shield is made from wood or metal and is carried in one hand.',
  },
};

const query = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const STATE = STATES[['cutlass', 'plate', 'cloak', 'shield'].find((k) => query.has(k)) ?? 'trident'];

const SPELL: SpellDraft = {
  id: null, scope: 'campaign', name: 'Harbour Mist', level: '2', school: 'Conjuration', castingTime: '1 action', range: '60 ft.', components: 'V, S, M', material: 'a pearl worth 100 gp',
  duration: '1 minute', concentration: true, ritual: false, description: 'A cold grey mist rolls in from the water and fills the area. It is heavily obscured.',
  shape: 'sphere', sizeFt: '20', widthFt: '5', element: 'cold',
};

const SRD_CURSED = query.get('give') === 'srd';

function Give() {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (query.get('give') !== 'curse') return;
    const timer = setTimeout(() => [...document.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]')].find((b) => b.textContent === 'Cursed')?.click(), 100);
    return () => clearTimeout(timer);
  }, []);
  queryClient.setQueryData(['campaign-roster', 'dev'], { roster: ['Sam', 'Kim', 'Alex'].map((userName, i) => ({
    userName, characters: [{ id: `c${i}`, name: ['Aldric', 'Mira', 'Odo'][i], tokenImageUrl: null, gameSystem: 'FIFTH_EDITION' }],
  })) });
  return (
    <main className="min-h-page bg-canvas">
      <GiveDialog campaignId="dev" giving={{ item: (SRD_CURSED ? { id: 'axe', name: 'Berserker Axe', kind: 'weapon' } : { id: 'potion', name: 'Potion of Healing', kind: 'potion' }) as never, variant: {} as never }} onClose={() => {}} onGiven={() => {}} />
    </main>
  );
}

export default function ItemEditorPage() {
  const client = useQueryClient();
  if (query.get('creature') === 'grows') client.setQueryData(['campaign-roster', 'dev'], { roster: [{ userName: 'Kim', characters: [{ id: 'hero', name: 'Mira Thorne', tokenImageUrl: null, gameSystem: 'FIFTH_EDITION' }] }] });
  if (query.has('creature')) {
    return (
      <main className="min-h-page bg-canvas">
        <div ref={(el) => { if (el && query.get('creature') === 'grows') setTimeout(() => [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Grows with its owner'))?.click(), 300); }}>
          <CreatureForm campaignId="dev" campaignName="Harbour of Glass" gameSystem={GameSystem.FIFTH_EDITION} editingCreature={query.get('creature') === 'grows' ? GROWS : null} onCreated={() => {}} onEdited={() => {}} onCancel={() => {}} />
        </div>
      </main>
    );
  }
  if (query.has('give')) return <Give />;
  if (query.has('template')) {
    return (
      <main className="min-h-page bg-canvas">
        <CampaignContext.Provider value={{ campaign: { id: 'dev', name: 'Harbour of Glass', gameSystem: GameSystem.FIFTH_EDITION } } as never}>
          <TemplateForm campaignId="dev" editingTemplate={null} onCreated={() => {}} onEdited={() => {}} onCancel={() => {}} />
        </CampaignContext.Provider>
      </main>
    );
  }
  if (query.has('spell')) {
    return (
      <main className="min-h-page bg-canvas">
        <SpellForm initial={SPELL} campaignName="Harbour of Glass" isAdmin isGM onSave={async () => {}} onClose={() => {}} />
      </main>
    );
  }
  return (
    <main className="min-h-page bg-canvas">
      <ItemForm item={STATE.isNew ? null : STATE.item} from={STATE.isNew ? STATE.item : undefined} description={STATE.description} origin={query.has('server') ? 'changed' : 'campaign'} showWeight campaignName="Harbour of Glass"
        onSave={async () => {}} onClose={() => {}} />
    </main>
  );
}
