// Added for Mistwarden on 2026-12-18.
// ============================================
// /dev/transform: a 5E sheet while its character is in a form, from the real components, with the server state of the form (`hp.form`,
// rules/transform.ts) as fixtures: a dev-only route (App.tsx, never in a production build). Nothing is wired: no server. The sheet opens on
// the form's stat block, the character's own sheet one tap beside it. Sample names are SRD 5.1 or invented.
//
//   ?state=wild      a Wild Shape (Black Bear, CR 1/2: the most a 5th-level druid may take) in the middle of a fight, the mind kept
//           poly      a Polymorph (Giant Constrictor Snake): all six scores the form's
//           low       the bear at 3 of 19, the character's own 31 untouched
//           reverted  after Revert: no form, the sheet and the token as they were
//   &own             opens on the character's own sheet (a click on its segment); &own=spells on its Spells tab
//   &rule=auto       the campaign's Equipment slots rule at Auto: the own page's attacks and casting are off (manual too; suggest without it)
//   &beast           the druid has Beast Spells (18th level): casting goes on
//   &cast            the campaign's rule castInForm is on (Rules tab, later from the server): casting goes on
//   &nofx            no condition and no table effect (Shield of Faith) on the druid
//   &conc            concentrating on Moonbeam
//   &temp            5 temporary hit points
//   &sparse          a reader's sheet: no roll, no buttons but Notes (and Print)
//   &side            the Combat tab and the token card beside the sheet
//   &shape&spent     no use of Wild Shape left (the button off, with its reason)
//   &marks           numbered markers on the parts, for the pictures (never in ui-check runs)
//   &shape           the druid has Wild Shape and a stand-in table socket: the row's button, the list of beasts, and the form's
//                    values read the way the app reads them; &shape=off is the same sheet without the socket (no button)
//   &pick            with &shape: opens on the list of beasts
// ============================================

import { useEffect, useLayoutEffect, useState } from 'react';
import { CampaignStatus, TokenDisposition, TokenLayer, TokenType, type Character, type CombatState, type NpcStatBlock, type Token } from '@/types';
import type { FifthEditionAttack, FifthEditionCharacterData, FifthEditionForm } from '@/types/game-systems/fifthEdition';
import { useGameStore } from '@/stores/gameStore';
import { api } from '@/services/api';
import { roundsInWords } from '@/utils/spells';
import { FifthEditionCharacterView } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterView';
import type { SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import { useSheetActions } from '@/components/character/useSheetActions';
import { formView } from '@/utils/rules/transform';
import { SKILL_NAMES } from '@/components/character-sheets/fifth-edition/components/SkillsList';
import InitiativeTracker from '@/components/campaign/InitiativeTracker';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import type { RollMode } from '@/utils/rollModes';
import { Table, Rail, PanelBody, noop } from './panelHarness';

type Fixture = 'wild' | 'poly' | 'low' | 'reverted';
const params = new URLSearchParams(window.location.search);
const STATE: Fixture = (['poly', 'low', 'reverted'] as const).find((s) => s === params.get('state')) ?? 'wild';
const MARKS = params.has('marks');
const SPARSE = params.has('sparse');
const SIDE = params.has('side');
const TEMP = params.has('temp') ? 5 : 0;
const FX = !params.has('nofx');
const SHAPING = params.has('shape');

// ── Pictures: drawn discs, the creature library's pictures stand in ──

const disc = (body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`)}`;
const BEAR_PICTURE = disc('<rect width="64" height="64" fill="#33302c"/><circle cx="18" cy="18" r="8" fill="#1f1d1a"/><circle cx="46" cy="18" r="8" fill="#1f1d1a"/><circle cx="32" cy="34" r="19" fill="#4a453f"/><ellipse cx="32" cy="41" rx="9" ry="7" fill="#9a7b58"/><circle cx="25" cy="30" r="2.4" fill="#d9d4cc"/><circle cx="39" cy="30" r="2.4" fill="#d9d4cc"/><ellipse cx="32" cy="38" rx="3" ry="2" fill="#0d0c0b"/>');
const SNAKE_PICTURE = disc('<rect width="64" height="64" fill="#2f4a2a"/><path d="M14 46c10 8 22-2 14-12s-6-18 8-18c10 0 14 8 14 14" fill="none" stroke="#9bc46a" stroke-width="7" stroke-linecap="round"/><circle cx="51" cy="26" r="2.2" fill="#10190c"/>');
const OWN_PICTURE = '';

// The library the sheet's feature groups read: none here (the sheet has no features), so no server is asked.
Object.assign(api, { getFeatureOrigins: async () => ({}) });

// ── The creatures (SRD 5.1 stat blocks, as the library holds them) ──

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });

const attack = (name: string, attackBonus: number, damageRoll: string, damageType: string, range = 5, notes?: string): FifthEditionAttack => ({ name, attackBonus, damageRoll, damageType, range, ...(notes && { notes }) });

interface Shape {
  label: string; picture: string; size: { width: number; height: number }; creatureId: string;
  hp: { current: number; maximum: number }; source: FifthEditionForm['source']; mind: 'own' | 'form'; rounds: number;
  printed: NpcStatBlock; attacks: FifthEditionAttack[];
}
// SRD 5.1, Black Bear (the instance's library block, read 20.12.): Medium, CR 1/2, 19 hit points.
const BEAR: Shape = {
  label: 'Black Bear', picture: BEAR_PICTURE, size: { width: 1, height: 1 }, creatureId: 'black-bear', hp: { current: 14, maximum: 19 },
  source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', rounds: 1120,
  printed: {
    ac: 11, armorDescription: 'natural armor', hpMax: 19, hitDice: '3d8+6', speed: '40 ft., climb 30 ft.', abilities: { str: 15, dex: 10, con: 14, int: 2, wis: 12, cha: 7 },
    skills: { perception: 3 }, senses: 'passive Perception 13', creatureType: 'Medium beast', alignment: 'unaligned', challengeRating: '1/2',
    traits: [{ name: 'Keen Smell', description: 'The bear has advantage on Wisdom (Perception) checks that rely on smell.' }],
    actions: [
      { name: 'Multiattack', description: 'The bear makes two attacks: one with its bite and one with its claws.' },
      { name: 'Bite', description: 'Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.' },
      { name: 'Claws', description: 'Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage.' },
    ],
  },
  attacks: [attack('Bite', 3, '1d6 + 2', 'piercing'), attack('Claws', 3, '2d4 + 2', 'slashing')],
};
const SNAKE: Shape = {
  label: 'Giant Constrictor Snake', picture: SNAKE_PICTURE, size: { width: 3, height: 3 }, creatureId: 'giant-constrictor-snake', hp: { current: 52, maximum: 60 },
  source: { kind: 'spell', name: 'Polymorph' }, mind: 'form', rounds: 580,
  printed: {
    ac: 12, hpMax: 60, hitDice: '8d12+8', speed: '30 ft., swim 30 ft.', abilities: { str: 19, dex: 14, con: 12, int: 1, wis: 10, cha: 3 },
    skills: { perception: 2 }, senses: 'blindsight 10 ft., passive Perception 12', creatureType: 'Huge beast', alignment: 'unaligned', challengeRating: '2',
    actions: [
      { name: 'Bite', description: 'Melee Weapon Attack: +6 to hit, reach 10 ft., one creature. Hit: 11 (2d6 + 4) piercing damage.' },
      { name: 'Constrict', description: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 13 (2d8 + 4) bludgeoning damage, and the target is grappled (escape DC 16).' },
    ],
  },
  attacks: [attack('Bite', 6, '2d6 + 4', 'piercing', 10), attack('Constrict', 6, '2d8 + 4', 'bludgeoning', 5, 'The target is grappled (escape DC 16) and restrained while the grapple lasts. The snake can constrict only one target.')],
};
const SHAPES: Record<Fixture, Shape | null> = { wild: BEAR, poly: SNAKE, low: { ...BEAR, hp: { current: 3, maximum: 19 }, rounds: 1000 }, reverted: null };
const shape = SHAPES[STATE];

// ── Tamsin, a 5th-level druid: her own sheet, with `hp.form` as the server writes it ──

const TAMSIN: FifthEditionCharacterData = {
  characterName: 'Tamsin', class: 'Druid', level: 5, race: 'Human', background: 'Hermit', proficiencyBonus: 3, acMode: 'computed', armorClass: 13, speed: 30, speedMode: 'manual',
  hp: {
    maximum: 31, current: 31, temporary: TEMP,
    ...(shape && {
      form: {
        creatureId: shape.creatureId, name: shape.label, current: shape.hp.current, maximum: shape.hp.maximum, source: shape.source, mind: shape.mind, effectId: 'fx-form',
        looks: [{ tokenId: 'tamsin', imageUrl: OWN_PICTURE, size: { width: 1, height: 1 } }],
      } satisfies FifthEditionForm,
    }),
  },
  stats: { strength: score(10), dexterity: score(14), constitution: score(14), intelligence: score(12), wisdom: score(17), charisma: score(9) },
  proficiencies: { armor: 'Light armor, medium armor, shields', weapons: 'Clubs, daggers, quarterstaffs, scimitars', tools: 'Herbalism kit', languages: 'Common, Druidic' },
  skills: Object.fromEntries(Object.keys(SKILL_NAMES)
    .map((key) => [key, { proficient: ['nature', 'perception', 'survival', 'animalHandling'].includes(key), expertise: false }])),
  savingThrows: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((key) => [key, { proficient: key === 'intelligence' || key === 'wisdom' }])),
  hitDice: [{ class: 'Druid', die: 'd8', maximum: 5, remaining: 4 }],
  ...(FX && { conditions: ['Charmed'] }),
  ...(params.has('conc') && { concentration: { spell: 'Moonbeam', duration: 'Concentration, up to 1 minute' } }),
  ...(params.has('beast') && { features: [{ name: 'Beast Spells', description: '' }] }),
  ...(SHAPING && { featuresAndTraits: [{ name: 'Wild Shape', description: 'You can use your action to magically assume the shape of a beast that you have seen before.', uses: { max: 2, used: params.has('spent') ? 2 : 1, recharge: 'short' } }] }),
  inventory: [{ name: 'Quarterstaff', equipped: true, weight: 4, kind: 'weapon', subtype: 'Simple melee weapons', damage: '1d6 bludgeoning', properties: ['Versatile (1d8)'] }, { name: 'Leather Armor', equipped: true, weight: 10, kind: 'armor', subtype: 'Light armor', armor: { kind: 'light', base: 11 } }, { name: 'Druidic Focus', weight: 1 }],
  currency: { pp: 0, gp: 20, ep: 0, sp: 0, cp: 0 },
  spellcasting: {
    ability: 'wisdom', slots: { 1: { total: 4, expended: 1 }, 2: { total: 3, expended: 0 }, 3: { total: 2, expended: 1 } },
    spells: [
      { name: 'Druidcraft', level: 0, school: 'transmutation' }, { name: 'Shillelagh', level: 0, school: 'transmutation' },
      { name: 'Cure Wounds', level: 1, school: 'evocation', prepared: true }, { name: 'Entangle', level: 1, school: 'conjuration', prepared: true }, { name: 'Moonbeam', level: 2, school: 'evocation', prepared: true },
    ],
  },
} as unknown as FifthEditionCharacterData;
const CHARACTER = { id: 'char-tamsin', name: 'Tamsin', userId: 'u1', gameSystem: 'FIFTH_EDITION', campaignId: SHAPING || shape ? 'camp' : null, updatedAt: '1', data: TAMSIN } as unknown as Character;

/** The form as the sheet reads it: the server's values (rules/transform.ts formView) over the creature's printed block. */
const VIEW: SheetForm | undefined = shape ? {
  ...formView(TAMSIN, { name: shape.label, statBlock: shape.printed }, { mind: shape.mind, keepsProficiencies: shape.mind === 'own' }, TAMSIN.proficiencyBonus),
  printed: shape.printed, attacks: shape.attacks, picture: shape.picture, keepsProficiencies: shape.mind === 'own', timeLeft: `${roundsInWords(shape.rounds)} left`, onRevert: SPARSE ? undefined : noop,
} : undefined;

/** &shape: the table's answers about forms, as websocket/handlers/transform.ts gives them (SRD 5.1 beasts a 5th-level druid may take). */
const beast = (name: string, challengeRating: string, size: string, speed: string) => ({ id: name, name, challengeRating, creatureType: `${size} beast`, speed, ...(name === 'Black Bear' && { picture: BEAR_PICTURE }) });
const ANSWERS: Record<string, () => Promise<unknown>> = {
  formOptions: async () => ({ ok: true, limit: { maxCr: 0.5, types: ['beast'], noSpeeds: ['fly'] }, options: [
    beast('Ape', '1/2', 'Medium', '30 ft., climb 30 ft.'), beast('Black Bear', '1/2', 'Medium', '40 ft., climb 30 ft.'), beast('Cat', '0', 'Tiny', '40 ft., climb 30 ft.'),
    beast('Crocodile', '1/2', 'Large', '20 ft., swim 30 ft.'), beast('Giant Frog', '1/4', 'Medium', '30 ft., swim 30 ft.'), beast('Giant Goat', '1/2', 'Large', '40 ft.'),
    beast('Panther', '1/4', 'Medium', '50 ft., climb 40 ft.'), beast('Riding Horse', '1/4', 'Large', '60 ft.'), beast('Wolf', '1/4', 'Medium', '40 ft.'),
  ] }),
  viewForm: async () => ({ ok: true, form: TAMSIN.hp?.form, view: VIEW, picture: shape?.picture, remainingRounds: shape?.rounds ?? null, canRevert: true }),
};
const SOCKET = params.get('shape') === '' ? new Proxy({}, { get: (_t, key: string) => (key === 'then' ? undefined : ANSWERS[key] ?? noop) }) as never : undefined;

const SPEEDS = shape ? formView(TAMSIN, { name: shape.label, statBlock: shape.printed }, { mind: shape.mind, keepsProficiencies: false }, 3).speeds : undefined;

// ── The table: the fight, the tokens as a form puts them ──

const token = (id: string, name: string, type: TokenType, disposition: TokenDisposition, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const OWN_HP = { current: 31, max: 31, temp: TEMP };
const TAMSIN_HP = shape ? { ...OWN_HP, form: { current: shape.hp.current, max: shape.hp.maximum } } : OWN_HP;
const TOKENS: Token[] = [
  token('ilse', 'Ilse', TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'char-ilse', hp: { current: 27, max: 27, temp: 0 } } as Partial<Token>),
  token('tamsin', 'Tamsin', TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'char-tamsin', imageUrl: shape?.picture ?? OWN_PICTURE, size: shape?.size ?? { width: 1, height: 1 }, hp: TAMSIN_HP } as Partial<Token>),
  token('captain', 'Bandit Captain', TokenType.NPC, TokenDisposition.HOSTILE, { hp: { current: 52, max: 65, temp: 0 } } as Partial<Token>),
  token('fanatic', 'Cult Fanatic', TokenType.NPC, TokenDisposition.HOSTILE, { hp: { current: 33, max: 33, temp: 0 } } as Partial<Token>),
];
const COMBAT: CombatState = {
  active: true, round: 3, currentTokenId: 'tamsin', deathSaveRolled: false,
  combatants: TOKENS.map((t, i) => ({
    tokenId: t.id, mapId: 'keep', name: t.name, imageUrl: t.imageUrl, initiative: [18, 15, 12, 9][i], hp: (t as { hp?: CombatState['combatants'][number]['hp'] }).hp ?? null,
    type: (t.type === 'player' ? 'player' : 'npc') as 'player' | 'npc', disposition: (t.disposition ?? null) as 'friendly' | 'hostile' | null, characterId: t.characterId ?? null,
    // The server's budget for Tamsin: her form's walking speed, else her own (services/movement.ts budgetsOf).
    ...(t.id === 'tamsin' && { economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: SPEEDS?.walk ?? 30 } }),
  })),
};
useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), tokenOrder: TOKENS.map((t) => t.id), combat: COMBAT,
  // Shield of Faith on Tamsin (+2 AC, put on her by the party's cleric): it stays on her in a form, so the beast's Armor Class counts it.
  effects: FX ? [{
    id: 'fx-shield', targetCharacterId: 'char-tamsin', remainingRounds: 60, pending: false, concentration: false, canEnd: true, canAccept: false,
    effect: { name: 'Shield of Faith', source: { kind: 'spell', name: 'Shield of Faith' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], duration: { rounds: 100 } },
  }] : [],
} as never);

// ── Markers (?marks): in the corner of the part, outside every title row ──

const up = (el: Element | null | undefined, css: string) => el?.closest(css) ?? null;
/** Markers sit on the part's top left corner; `right`: over its top right, clear of the part's own title row. */
const RIGHT = new Set([3, 4, 5, 6, 7, 8, 9, 10]);
const heading = (text: string) => Array.from(document.querySelectorAll('h2, h3')).find((e) => e.textContent?.trim().startsWith(text))?.closest('section') ?? null;
const MARKERS: Array<[number, () => Element | null]> = [
  [1, () => document.querySelector('[data-sheet-root] > div:first-child > [role=radiogroup]')],
  [2, () => document.querySelector('[aria-label^="Revert from"]')],
  [3, () => up(document.querySelector('[data-hit-points]'), '.rounded-xl')],
  [4, () => document.querySelector('[data-sheet-stat-block] dl')],
  [5, () => up(document.querySelector('[aria-label^="End concentration"]'), '.rounded-xl')],
  [6, () => Array.from(document.querySelectorAll('[data-sheet-root] .rounded-xl')).find((e) => /^STR/.test(e.textContent ?? '')) ?? null],
  [7, () => heading('Actions')],
  [8, () => heading('All skills')],
  [9, () => document.querySelector('[data-equipment-places]')],
  [10, () => heading('Spells')],
];
function Marks() {
  const [boxes, setBoxes] = useState<Array<{ n: number; x: number; y: number }>>([]);
  useLayoutEffect(() => {
    const place = () => setBoxes(MARKERS.flatMap(([n, find]) => {
      const el = find();
      if (!el) return [];
      const r = el.getBoundingClientRect();
      // 2: beside Revert, whose row stands right under the name.
      if (n === 2) return [{ n, x: r.right + 12 + window.scrollX, y: r.top + r.height / 2 - 4 + window.scrollY }];
      return [{ n, x: (RIGHT.has(n) ? r.right - 14 : r.left) + window.scrollX, y: r.top - (RIGHT.has(n) ? 16 : 0) + window.scrollY }];
    }));
    place();
    const timer = window.setInterval(place, 400);
    window.addEventListener('resize', place);
    return () => { window.clearInterval(timer); window.removeEventListener('resize', place); };
  }, []);
  return <>{boxes.map((b) => (
    <span key={b.n} data-harness-mark className="pointer-events-none absolute z-50 grid size-5 place-items-center rounded-full bg-[#e0313a] text-xs font-bold text-white" style={{ left: b.x - 6, top: b.y - 6 }}>{b.n}</span>
  ))}</>;
}

const RULES = { automation: { equipSlots: params.get('rule') ?? 'suggest' } };

function Sheet() {
  const [character, setCharacter] = useState(CHARACTER);
  const { sheetProps, dialogs } = useSheetActions({ character, setCharacter, campaign: null, socket: SOCKET, canEdit: !SPARSE, isGm: false, ownsCharacter: !SPARSE });
  const [mode, setMode] = useState<RollMode>('normal');
  if (SPARSE) return <FifthEditionCharacterView character={character} form={VIEW} onRoll={noop} />;
  return <><FifthEditionCharacterView character={character} printable onEdit={noop} onRoll={noop} {...sheetProps} form={SHAPING ? sheetProps.form : VIEW} rollRules={RULES} castInForm={params.has('cast')} rollMode={mode} onRollModeChange={setMode} />{dialogs}</>;
}

/** Two taps the pictures and the checks start from. */
function useOpenOn() {
  useEffect(() => {
    if (params.has('pick')) window.setTimeout(() => document.querySelector<HTMLElement>('[aria-label="Use Wild Shape"]')?.click(), 300);
    if (!params.has('own')) return;
    document.querySelector<HTMLElement>('[data-sheet-root] [role=radio]:last-child')?.click();
    if (params.get('own') === 'spells') window.setTimeout(() => document.querySelector<HTMLElement>('[role=tab]:last-child')?.click());
  }, []);
}

export default function Transform() {
  useOpenOn();
  return (
    <Table status={CampaignStatus.ACTIVE} tokens={TOKENS}>
      <main className="relative min-h-page bg-canvas p-4 text-ink">
        <h1 className="sr-only">Transformation (dev): {STATE}</h1>
        {/* As wide as the sheet's dialog lets it be (1100 px). */}
        <div className={SIDE ? 'grid items-start gap-6 min-[1400px]:grid-cols-[minmax(0,1fr)_calc(28rem+2px)]' : 'mx-auto max-w-[66rem]'}>
          <section aria-label="Character sheet" className="min-w-0"><Sheet /></section>
          {SIDE && <div data-side className="flex min-w-0 flex-col gap-6">
            <Rail label="Combat tab" height="h-[44rem]">
              <PanelBody scrolls><InitiativeTracker phoneActions="menu" /></PanelBody>
            </Rail>
            <section className="flex flex-col gap-2">
              <p className="text-sm text-ink-muted">Token card</p>
              <div data-form-token className="relative h-[34rem] rounded-xl bg-[#14161b]">
                <TokenDetailsCard token={TOKENS[1]} square={{ x: 3, y: 4 }} hp={TAMSIN_HP} imageSrc={shape?.picture} formSpeeds={SPEEDS} mayMove gmView onClose={noop} onEndEffect={noop} />
              </div>
            </section>
          </div>}
        </div>
        {MARKS && <Marks />}
      </main>
    </Table>
  );
}
