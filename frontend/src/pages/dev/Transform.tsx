// Added for Mistwarden on 2026-12-18.
// ============================================
// /dev/transform: the approved transformation look (sections 1, 2 and 4 of the
// 13.12. mock) from the real components, with the server state of the form
// (`hp.form`, backend PR "Transformation, server logic") as fixtures: a dev-only
// route (App.tsx, never in a production build). Nothing is wired: no socket,
// no server. The sheet is the real FifthEditionCharacterView with its `form`
// prop (the band, the two layers of hit points, the form's abilities, Armor
// Class, speeds and attacks), the Combat tab is the real InitiativeTracker, the
// card is the real TokenDetailsCard. Sample names are SRD 5.1 or invented.
//
//   ?state=wild      a Wild Shape (Brown Bear) in the middle of a fight, the mind kept
//           poly      a Polymorph (Giant Constrictor Snake): all six scores the form's
//           low       the bear at 3 of 34, the character's own 31 untouched
//           reverted  after Revert: no form, the sheet and the token as they were
//   (the sheet shows all 18 skills, the token card names the form's climb and swim speeds)
//   &marks           numbered markers on the parts, for the pictures (never in ui-check runs)
// ============================================

import { useLayoutEffect, useState } from 'react';
import { CampaignStatus, TokenDisposition, TokenLayer, TokenType, type Character, type CombatState, type Token } from '@/types';
import type { FifthEditionAttack, FifthEditionCharacterData, FifthEditionForm } from '@/types/game-systems/fifthEdition';
import { useGameStore } from '@/stores/gameStore';
import { api } from '@/services/api';
import { roundsInWords } from '@/utils/spells';
import { FifthEditionCharacterView } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterView';
import type { FormAbility, SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import { SKILL_NAMES } from '@/components/character-sheets/fifth-edition/components/SkillsList';
import InitiativeTracker from '@/components/campaign/InitiativeTracker';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import { Table, Rail, PanelBody, noop } from './panelHarness';

type Fixture = 'wild' | 'poly' | 'low' | 'reverted';
const params = new URLSearchParams(window.location.search);
const STATE: Fixture = (['poly', 'low', 'reverted'] as const).find((s) => s === params.get('state')) ?? 'wild';
const MARKS = params.has('marks');

// ── Pictures: drawn discs, the creature library's pictures stand in ──

const disc = (body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`)}`;
const BEAR_PICTURE = disc('<rect width="64" height="64" fill="#5a4030"/><circle cx="18" cy="18" r="8" fill="#3d2a1e"/><circle cx="46" cy="18" r="8" fill="#3d2a1e"/><circle cx="32" cy="34" r="19" fill="#7a5a40"/><ellipse cx="32" cy="41" rx="9" ry="7" fill="#c9a77f"/><circle cx="25" cy="30" r="2.4" fill="#1b1410"/><circle cx="39" cy="30" r="2.4" fill="#1b1410"/><ellipse cx="32" cy="38" rx="3" ry="2" fill="#1b1410"/>');
const SNAKE_PICTURE = disc('<rect width="64" height="64" fill="#2f4a2a"/><path d="M14 46c10 8 22-2 14-12s-6-18 8-18c10 0 14 8 14 14" fill="none" stroke="#9bc46a" stroke-width="7" stroke-linecap="round"/><circle cx="51" cy="26" r="2.2" fill="#10190c"/>');
const OWN_PICTURE = '';

// The library the sheet's feature groups read: none here (the sheet has no features), so no server is asked.
Object.assign(api, { getFeatureOrigins: async () => ({}) });

// ── The creatures (SRD 5.1 stat blocks, as the library holds them) ──

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const OWN: Record<FormAbility, number> = { str: 10, dex: 14, con: 14, int: 12, wis: 17, cha: 9 };
/** The six scores the sheet shows: the form's printed ones, or (Wild Shape keeps the mind) the character's own for Intelligence, Wisdom and Charisma, as FormView reads them. */
const form = (printed: Record<FormAbility, number>, mind: 'own' | 'form'): SheetForm['abilities'] =>
  Object.fromEntries((Object.keys(printed) as FormAbility[]).map((k) => {
    const own = mind === 'own' && ['int', 'wis', 'cha'].includes(k);
    return [k, { ...score(own ? OWN[k] : printed[k]), from: own ? 'own' : 'form' }];
  })) as SheetForm['abilities'];

const attack = (name: string, attackBonus: number, damageRoll: string, damageType: string, range = 5): FifthEditionAttack => ({ name, attackBonus, damageRoll, damageType, range });

interface Shape {
  label: string; picture: string; size: { width: number; height: number }; creatureId: string;
  hp: { current: number; maximum: number }; source: FifthEditionForm['source']; mind: 'own' | 'form'; rounds: number;
  view: Omit<SheetForm, 'timeLeft' | 'onRevert'>;
}
const BEAR: Shape = {
  label: 'Brown Bear', picture: BEAR_PICTURE, size: { width: 2, height: 2 }, creatureId: 'brown-bear', hp: { current: 26, maximum: 34 },
  source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', rounds: 1120,
  view: {
    abilities: form({ str: 19, dex: 10, con: 16, int: 2, wis: 13, cha: 7 }, 'own'),
    ac: 11, speeds: { walk: 40, fly: null, swim: null, climb: 30, burrow: null }, keepsProficiencies: true, proficiencyBonus: 2,
    attacks: [attack('Bite', 6, '1d8 + 4', 'piercing'), attack('Claws', 6, '2d6 + 4', 'slashing')],
  },
};
const SNAKE: Shape = {
  label: 'Giant Constrictor Snake', picture: SNAKE_PICTURE, size: { width: 3, height: 3 }, creatureId: 'giant-constrictor-snake', hp: { current: 52, maximum: 60 },
  source: { kind: 'spell', name: 'Polymorph' }, mind: 'form', rounds: 580,
  view: {
    abilities: form({ str: 19, dex: 14, con: 12, int: 1, wis: 10, cha: 3 }, 'form'),
    ac: 12, speeds: { walk: 30, fly: null, swim: 30, climb: null, burrow: null }, keepsProficiencies: false, proficiencyBonus: 2,
    attacks: [attack('Bite', 6, '2d6 + 4', 'piercing', 10), attack('Constrict', 6, '2d8 + 4', 'bludgeoning')],
  },
};
const SHAPES: Record<Fixture, Shape | null> = { wild: BEAR, poly: SNAKE, low: { ...BEAR, hp: { current: 3, maximum: 34 }, rounds: 1000 }, reverted: null };
const shape = SHAPES[STATE];

// ── Tamsin, a 5th-level druid: her own sheet, with `hp.form` as the server writes it ──

const TAMSIN: FifthEditionCharacterData = {
  characterName: 'Tamsin', class: 'Druid', level: 5, race: 'Human', background: 'Hermit', proficiencyBonus: 3, acMode: 'computed', armorClass: 13, speed: 30, speedMode: 'manual',
  hp: {
    maximum: 31, current: 31, temporary: 0,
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
  inventory: [{ name: 'Quarterstaff', equipped: true }, { name: 'Leather Armor', equipped: true }, { name: 'Druidic Focus' }],
  currency: { pp: 0, gp: 20, ep: 0, sp: 0, cp: 0 },
} as unknown as FifthEditionCharacterData;
const CHARACTER = { id: 'char-tamsin', name: 'Tamsin', userId: 'u1', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1', data: TAMSIN } as unknown as Character;

const VIEW: SheetForm | undefined = shape ? { ...shape.view, timeLeft: roundsInWords(shape.rounds), onRevert: noop } : undefined;

// ── The table: the fight, the tokens as a form puts them ──

const token = (id: string, name: string, type: TokenType, disposition: TokenDisposition, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const OWN_HP = { current: 31, max: 31, temp: 0 };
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
  })),
};
useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), tokenOrder: TOKENS.map((t) => t.id), combat: COMBAT, effects: [] } as never);

// ── Markers (?marks): in the corner of the part, outside every title row ──

const up = (el: Element | null | undefined, css: string) => el?.closest(css) ?? null;
/** Markers sit on the part's top left corner; `right`: on its top right, where the part's own title would be under the left one. */
const RIGHT = new Set([5, 8, 9]);
const MARKERS: Array<[number, () => Element | null]> = [
  [1, () => document.querySelector('[data-form-band]')],
  [2, () => up(document.querySelector('[data-hit-points]'), '.rounded-xl')],
  [3, () => up(document.querySelector('[data-ability-from]'), '.rounded-xl.border')],
  [4, () => up(Array.from(document.querySelectorAll('[data-tile-label]')).find((e) => /armor class/i.test(e.textContent ?? '')), '.rounded-xl')],
  [5, () => Array.from(document.querySelectorAll('h3')).find((e) => e.textContent?.trim() === 'Actions')?.parentElement ?? null],
  [6, () => Array.from(document.querySelectorAll('[data-side] [data-row-item], [data-side] .row, [data-side] li')).find((e) => /Tamsin/.test(e.textContent ?? '') && /HP/.test(e.textContent ?? '') && !/Ilse/.test(e.textContent ?? '')) ?? null],
  [7, () => document.querySelector('[data-form-token]')],
  [8, () => document.querySelector('[data-equipment-places]')],
  [9, () => Array.from(document.querySelectorAll('h3')).find((e) => e.textContent?.trim().startsWith('All Skills'))?.parentElement ?? null],
];
function Marks() {
  const [boxes, setBoxes] = useState<Array<{ n: number; x: number; y: number }>>([]);
  useLayoutEffect(() => {
    const place = () => setBoxes(MARKERS.flatMap(([n, find]) => {
      const el = find();
      if (!el) return [];
      const r = el.getBoundingClientRect();
      return [{ n, x: (RIGHT.has(n) ? r.right - 14 : r.left) + window.scrollX, y: r.top + window.scrollY }];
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

export default function Transform() {
  return (
    <Table status={CampaignStatus.ACTIVE} tokens={TOKENS}>
      <main className="relative min-h-page bg-canvas p-4 text-ink">
        <h1 className="mb-4 text-xl font-semibold">Transformation (dev): {STATE}</h1>
        <div className="grid items-start gap-6 min-[1400px]:grid-cols-[minmax(0,1fr)_calc(28rem+2px)]">
          <section aria-label="Character sheet" className="min-w-0">
            <FifthEditionCharacterView character={CHARACTER} form={VIEW} onRoll={noop} />
          </section>
          <div data-side className="flex min-w-0 flex-col gap-6">
            <Rail label="Combat tab" height="h-[44rem]">
              <PanelBody scrolls><InitiativeTracker phoneActions="menu" /></PanelBody>
            </Rail>
            <section className="flex flex-col gap-2">
              <p className="text-sm text-ink-muted">Token card</p>
              <div data-form-token className="relative h-[34rem] rounded-xl bg-[#14161b]">
                <TokenDetailsCard token={TOKENS[1]} square={{ x: 3, y: 4 }} hp={TAMSIN_HP} imageSrc={shape?.picture} formSpeeds={shape?.view.speeds} mayMove gmView onClose={noop} onEndEffect={noop} />
              </div>
            </section>
          </div>
        </div>
        {MARKS && <Marks />}
      </main>
    </Table>
  );
}
