// Added for Mistwarden on 2026-12-25.
// /dev/target-bar: the sheet's target bar in one state of "first the attack, then the target", reached by pressing the
// Longsword (several, rays, area: a spell; open: an unrolled hit beside the next choice). ?state=idle|choice|again|sent|smite|kind|damage|result|dm|miss|refused|plain|several|rays|darts|spare|area|open &w=382&h=724
// form|forms|pick|formDm: Ilse's Polymorph took hold on the Bandit and its beast is to be chosen; a druid's Animal Shapes on two;
// the list open; the DM has not applied it. &gm=1: the DM looks, and is sent the list's limit.
// save|bless|blessed|scorch: the Spells tab's own Cast pressed on Disintegrate, Bless with two marks and with none, Scorching Ray.
// d20|d20s|hand: real dice, the target chosen: the d20 is asked for, both with advantage, and after a critical hit the damage of two types.
// offer: a lasting area just cast, not on the map yet (&offer adds the Place area button to another state).

import { useEffect, useState } from 'react';
import Sheet from '@/components/sheet/Sheet';
import { CampaignContext } from '@/contexts/CampaignContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import { chooseTargets, pressTarget, useTargets, type TargetNeed } from '@/stores/targetStore';
import type { Token } from '@/types';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { spellSymbol } from '@/utils/libraryRowContent';
import { ringOf, SpellSymbol } from '@/components/sheet/tab-spells/SpellLine';
import type { SpellsRow } from '@/components/sheet/tab-spells/model';
import { RING_TONE } from '@/utils/spellKinds';
import { EFFECTS, fromParts, paladin } from './sheet/aldric';
import { DEV_LIVE } from './sheet/live';
import spellCases from './sheet/spells';
import { queryClient } from '@/lib/queryClient';
import type { Character } from '@/types';

const Q = new URLSearchParams(window.location.search);
const STATE = Q.get('state') ?? 'choice';
const WIDTH = Number(Q.get('w')) || 382; // the sketch's side panel inside its 1 px border
const HEIGHT = Number(Q.get('h')) || 724;

const SAMPLE = paladin(38);
/** Dice thrown at the table: the sheet's own switch, which this browser keeps. */
const BY_HAND = ['d20', 'd20s', 'hand'].includes(STATE);
localStorage[BY_HAND ? 'setItem' : 'removeItem'](`sheet-view:${SAMPLE.id}`, JSON.stringify({ realDice: true }));
// The sketch's Aldric: first-level slots only; none left where the hit has nothing to ask (?state=damage).
const PALADIN = { ...SAMPLE, data: { ...(SAMPLE.data as object), spellcasting: { ability: 'charisma', slots: { '1': { total: 4, expended: STATE === 'damage' || STATE === 'hand' ? 4 : 0 } }, spells: [{ name: 'Bless', level: 1, prepared: true }] } } } as unknown as typeof SAMPLE;
// The spells the sheet itself casts: whose sheet, the row, whom it is pressed for.
const CAST: Record<string, [who: string, spell: string, marks: string[]]> = {
  save: ['sp-wizard', 'Disintegrate', []],
  bless: ['sp-paladin', 'Bless', ['pc', 'ally']],
  blessed: ['sp-paladin', 'Bless', []],
  scorch: ['sp-sorcerer', 'Scorching Ray', ['bandit', 'bandit']],
};
const CASTING = CAST[STATE];
const CASTER = CASTING && { ...spellCases.cases!.find((c) => c.id === CASTING[0])!.character! };
if (CASTER) {
  const held = CASTER.data as unknown as { spellcasting: object };
  // One slot for Disintegrate: nothing to ask before the bar.
  CASTER.data = { ...held, concentration: undefined, ...(STATE === 'save' && { spellcasting: { ...held.spellcasting, slots: { '6': { total: 1, expended: 0 } } } }) } as unknown as Character['data'];
}
if (CASTER) queryClient.setQueryData(['campaign-spell', CASTER.campaignId, 'bless'], (spell: object | undefined) => ({
  ...spell, description: 'You bless up to three creatures of your choice within range. Whenever a target makes an attack roll or a saving throw before the spell ends, the target can roll a d4 and add the number rolled to the attack roll or saving throw.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 2nd level or higher, you can target one additional creature for each slot level above 1st.',
}));
/** A cast that turns its targets, after its saves. */
const FORMS = ['form', 'forms', 'pick', 'formDm'].includes(STATE);
const SEVERAL = STATE === 'forms';
const GM = Q.has('gm');
// Polymorph is Ilse the wizard's; Animal Shapes only a druid casts.
const WIZARD = spellCases.cases!.find((c) => c.id === 'sp-wizard')!.character!;
const TURNER = !FORMS ? null : !SEVERAL ? WIZARD
  : { ...WIZARD, id: 'Oriel', name: 'Oriel', data: { ...(WIZARD.data as object), characterName: 'Oriel', class: 'Druid', level: 15, classes: [{ name: 'Druid', level: 15 }], spellcasting: { ability: 'wisdom', slots: { '8': { total: 1, expended: 1 } }, spells: [] } } } as unknown as Character;
const SHOWN = TURNER ?? CASTER ?? { ...PALADIN, campaignId: 'k' };
const LIVE = { ...DEV_LIVE, ...fromParts('live'), recordRiders: async () => true };
const beast = (name: string, challengeRating: string, size: string, speed: string) => ({ id: name, name, challengeRating, creatureType: `${size} beast`, speed });
const SOCKET = {
  status: 'connected',
  socket: {
    on: () => {}, off: () => {}, setEconomy: async () => ({ ok: true }), answerDamage: async () => ({ ok: true }),
    askDamage: async () => ({ ok: true, critical: true, parts: [{ dice: '2d8', low: 2, high: 16, flat: 5, type: 'slashing' }, { dice: '2d4', low: 2, high: 8, flat: 0, type: 'radiant' }] }),
    // Beasts up to the Bandit's CR 1/8, whose limit a player is not told.
    castFormOptions: async () => ({ ok: true, limit: { types: ['beast'], noSpeeds: [], ...(GM && { maxCr: 0.125 }) }, options: [
      beast('Blood Hawk', '1/8', 'Small', '10 ft., fly 60 ft.'), beast('Cat', '0', 'Tiny', '40 ft., climb 30 ft.'), beast('Frog', '0', 'Tiny', '20 ft., swim 20 ft.'),
      beast('Giant Rat', '1/8', 'Small', '30 ft.'), beast('Giant Weasel', '1/8', 'Medium', '40 ft.'), beast('Mastiff', '1/8', 'Medium', '40 ft.'),
      beast('Poisonous Snake', '1/8', 'Tiny', '30 ft., swim 30 ft.'), beast('Pony', '1/8', 'Medium', '40 ft.'), beast('Rat', '0', 'Tiny', '20 ft.'),
    ] }),
    startCastForm: async () => ({ ok: true }),
    requestCombat: () => (STATE === 'sent' ? new Promise(() => {}) : Promise.resolve({ ok: true, eventId: 'e1' })),
  },
} as unknown as React.ContextType<typeof WebSocketContext>;
const CAMPAIGN = {
  campaign: { automation: { attackDamage: 'auto' } }, userRole: GM ? 'GM' : 'PLAYER', viewedMap: { id: 'm', gridSize: 50, width: 1000, height: 1000 },
} as unknown as React.ContextType<typeof CampaignContext>;

const token = (id: string, name: string, x: number, more: object) => ({
  id, name, characterId: null, imageUrl: '', position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, conditions: [], ...more,
}) as unknown as Token;
const PC = token('pc', SHOWN.name, 2, { characterId: SHOWN.id, type: 'player', disposition: 'friendly' });
const TAMSIN = token('tamsin', 'Tamsin', 4, { characterId: 'Tamsin', type: 'player', disposition: 'friendly' });
const BANDIT = token('bandit', 'Bandit', 3, { disposition: 'hostile' });

const ALLY = token('ally', 'Mirelle', 1, { characterId: 'Mirelle', type: 'player', disposition: 'friendly' });

/** The spell of a state, and the creatures pressed for it. */
const SPELLS: Record<string, [name: string, need: TargetNeed, marks: string[]]> = {
  several: ['Bless', { kind: 'several', max: 3 }, ['pc', 'bandit']],
  rays: ['Scorching Ray', { kind: 'rays', count: 3 }, ['bandit', 'bandit']],
  darts: ['Magic Missile', { kind: 'rays', count: 3, darts: true }, ['bandit', 'bandit']],
  spare: ['Fireball', { kind: 'several', max: 4, min: 0, of: ['bandit', 'ally'] }, ['ally']],
  area: ['Fireball', { kind: 'area', area: { shape: 'sphere', sizeFt: 20 } }, []],
  open: ['Bless', { kind: 'several', max: 3 }, []],
  refused: ['Chromatic Orb', { kind: 'one' }, []],
};
const castSample = ([name, need, marks]: (typeof SPELLS)[string]) => {
  chooseTargets({ mapId: 'm', actorTokenId: 'pc', secret: false, source: { key: name, name, symbol: <SymbolGlyph src={spellSymbol({ name }).src!} />, sheet: PALADIN.id }, need, reachFt: null, self: true,
    ...(STATE === 'spare' ? { without: null, words: { line: 'Choose up to 4 creatures to spare.', done: 'Spare', none: 'Spare nobody' } } : { without: () => {} }), send: async () => ({ ok: true, eventIds: [] }) });
  marks.forEach(pressTarget);
  if (STATE === 'refused') useTargets.setState({ refusal: { text: 'Chromatic Orb needs a diamond worth at least 50 gp.', anyway: true } });
};

const miss = STATE === 'miss';
const done = STATE === 'result' || STATE === 'dm' || miss;
const taken = { amount: 18, applied: STATE === 'result', defenses: [] };
const EVENT = {
  id: 'e1', kind: 'attack', stage: done ? (STATE === 'dm' ? 'resolved' : 'applied') : 'rolled', groupId: null, actor: { tokenId: 'pc', mapId: 'm', name: 'Aldric' },
  against: { kind: 'ac' }, round: 1, turn: null, secret: false, createdAt: '2026-12-25T20:00:00.000Z', weapon: { name: 'Longsword' },
  roll: { rollId: 'hit', total: miss ? 9 : BY_HAND ? 27 : 24, face: miss ? 2 : BY_HAND ? 20 : 14 },
  targets: [{ creature: { tokenId: 'bandit', mapId: 'm', name: 'Bandit' }, outcome: miss ? 'miss' : 'hit', ...(BY_HAND && { critical: true }), ...(done && !miss && { damage: taken }) }],
  ...(done && !miss && { damage: { rollId: 'dmg', total: 18, parts: [{ amount: 10, type: 'slashing' }, { amount: 8, type: 'radiant' }] } }),
  ...(!done && { awaitsDamage: true, damageQuestion: STATE === 'smite' ? { targetType: 'humanoid' } : {} }),
} as unknown as CombatEventSent;

const TURNED = {
  id: 'e2', kind: SEVERAL ? 'effect' : 'cast', stage: STATE === 'formDm' ? 'resolved' : 'applied', groupId: null, actor: { tokenId: 'pc', mapId: 'm', name: SHOWN.name },
  against: SEVERAL ? null : { kind: 'dc', dc: 15, ability: 'wisdom' }, round: 1, turn: null, secret: false, createdAt: '2026-12-26T20:00:00.000Z', spell: { name: SEVERAL ? 'Animal Shapes' : 'Polymorph', slotLevel: SEVERAL ? 8 : 4 },
  targets: (SEVERAL ? [['ally', 'Mirelle'], ['tamsin', 'Tamsin']] : [['bandit', 'Bandit']]).map(([tokenId, name]) => ({ creature: { tokenId, mapId: 'm', name }, ...(!SEVERAL && { outcome: 'fail', save: { by: 'dm' } }) })),
  ...(STATE !== 'formDm' && { awaitsForm: SEVERAL ? ['ally', 'tamsin'] : ['bandit'] }),
} as unknown as CombatEventSent;

api.getCharacter = async () => ({ character: SHOWN as typeof PALADIN });
useGameStore.setState({ effects: TURNER ?? CASTER ? [] : EFFECTS, tokens: { pc: PC, bandit: BANDIT, ...((CASTER || STATE === 'spare') && { ally: ALLY }), ...(FORMS && { ally: ALLY, tamsin: TAMSIN }) }, tokenOrder: ['pc', 'bandit', ...(CASTER ? ['ally'] : []), ...(FORMS ? ['ally', 'tamsin'] : [])] });

const press = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();
const later = (run: () => void, ms: number) => window.setTimeout(run, ms);

export default function TargetBarDev() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    useTargets.setState({ choice: null, marks: [], refusal: null, result: null, last: null, sending: false, picked: null });
    useCombatEvents.setState({ events: {} });
    const timers = [later(() => {
      if (STATE === 'offer' || Q.has('offer')) later(() => useTargets.setState({ offer: { key: 'Web', name: 'Web', symbol: <SpellSymbol row={{ spell: { name: 'Web' } } as SpellsRow} />, ring: RING_TONE[ringOf({ name: 'Web' })!], sheet: SHOWN.id, place: () => {} } }), 700);
      if (STATE === 'idle' || STATE === 'offer') return;
      if (STATE === 'plain') return useTargets.setState({ refusal: { text: 'Rolled without a target.', anyway: false } });
      if (FORMS) {
        useCombatEvents.setState({ events: { e2: TURNED } });
        const name = TURNED.spell!.name;
        useTargets.setState({ result: { source: { key: name, name, symbol: <CastSymbol name={name} className="size-5" />, sheet: SHOWN.id }, actorTokenId: 'pc', targets: [], eventIds: ['e2'] } });
        if (STATE === 'pick') later(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Choose a beast')?.click(), 100);
        return;
      }
      if (STATE === 'open') useCombatEvents.setState({ events: { e1: EVENT } });
      if (CASTING) {
        const [, name, marks] = CASTING;
        [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) => tab.textContent?.startsWith('Spells'))?.click();
        later(() => {
          press(`[aria-label^="Cast ${name}"]`);
          document.querySelector(`[aria-label^="Cast ${name}"]`)?.scrollIntoView({ block: 'center' });
        }, 100);
        // A sorcerer is asked for Metamagic and the slot first.
        later(() => press('[role="menuitem"]'), 700);
        return later(() => marks.forEach(pressTarget), 1000);
      }
      if (SPELLS[STATE]) return castSample(SPELLS[STATE]);
      // The sketch has Divine Smite switched on where it asks about the kind of creature.
      if (STATE === 'kind') press('[role="switch"][aria-label^="Divine Smite"]');
      later(() => {
        press('[aria-label^="Roll Longsword: to hit"]');
        later(() => {
          if (STATE === 'd20s') [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((b) => b.textContent === 'Advantage')?.click();
          if (STATE === 'again') useTargets.setState({ last: { mapId: 'm', actorTokenId: 'pc', key: useTargets.getState().choice!.source.key, target: 'bandit' } });
          else if (STATE !== 'choice') pressTarget('bandit');
          later(() => {
            if (STATE === 'hand') useTargets.getState().throwing?.answer([20]);
            if (done || ['smite', 'kind', 'damage', 'hand'].includes(STATE)) useCombatEvents.setState({ events: { e1: EVENT } });
          }, 100);
        }, 100);
      }, 100);
    }, 300), later(() => setReady(true), 1200)];
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <WebSocketContext.Provider value={SOCKET}>
      <CampaignContext.Provider value={CAMPAIGN}>
        <div className="flex min-h-page items-start bg-canvas sm:p-4" data-ready={ready} data-state={STATE}>
          <section data-case={STATE} className="flex max-w-full flex-col overflow-hidden rounded-2xl shadow-[0_0_0_1px_var(--color-float-edge)]" style={{ width: `${WIDTH / 16}rem`, height: `${HEIGHT / 16}rem` }}>
            <Sheet character={SHOWN} onRoll={() => {}} live={LIVE} />
          </section>
        </div>
      </CampaignContext.Provider>
    </WebSocketContext.Provider>
  );
}
