// Added for Mistwarden on 2026-12-25.
// Dev page: a creature's stat block card with SRD 5.1 creatures, the content of nacht/skizzen/karte and statblock-5.
//   /dev/creature?c=bandit|dragon|vampire|mage|oni|snake&form=mist&fight=1&tab=Info|Effects&spent=1&sketch=1
//   c=snake: the Bandit as Ilse's Polymorph leaves it, a Poisonous Snake.
//   &aim=choice|result: on a map, its first attack pressed (result: at the Cleric too), the bar at the block's foot
import { useEffect, useState } from 'react';
import { GameSystem, TokenDisposition, TokenType, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { useStatBlockCards } from '@/components/campaign/map/statCardSlots';
import StatBlockCards from '@/components/campaign/map/StatBlockCards';
import CreatureBar from '@/components/campaign/map/creature/CreatureBar';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { pressTarget } from '@/stores/targetStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import TargetFoot from '@/components/campaign/TargetFoot';
import { TABLE_CARD } from '@/constants/layout';
import { ToastProvider } from '@/contexts/ToastContext';
import { SpellAreaCampaign } from '@/utils/spells';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import { api } from '@/services/api';
import { CAMPAIGN_ID, noop, token, useWide } from './panelHarness';

const QUERY = new URLSearchParams(location.search);
// The library creature behind the token: its description and source, as the Info tab reads them.
api.getCreature = async () => ({ source: 'srd', statBlock: {} }) as never;
const AIM = QUERY.get('aim');
const CAMPAIGN = {
  campaign: { id: CAMPAIGN_ID, gameSystem: GameSystem.FIFTH_EDITION, automation: { movement: 'auto', ...(AIM && { attackDamage: 'auto' }) } }, userRole: 'GM',
  ...(AIM && { viewedMap: { id: 'map', gridSize: 50, width: 1000, height: 1000 } }),
} as unknown as React.ContextType<typeof CampaignContext>;

const BANDIT = {
  creatureType: 'Medium humanoid (any race)', challengeRating: '1/8', alignment: 'Any non-lawful alignment', xp: 25,
  ac: 12, speed: '30 ft.', hpMax: 11, hitDice: '2d8+2', armorDescription: 'Leather armor', languages: 'Any one language (usually Common)', senses: 'passive Perception 10',
  abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
  description: 'Bandits work the old trade roads in small gangs, often under a captain who plans the ambush. Most rob out of need and run once a fight turns against them. A few can be talked out of it for coin or a warm meal.',
  actions: [
    { name: 'Scimitar', description: 'Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) slashing damage.' },
    { name: 'Light Crossbow', description: 'Ranged Weapon Attack: +3 to hit, range 80/320 ft., one target. Hit: 5 (1d8 + 1) piercing damage.' },
  ],
};
const SNAKE = {
  creatureType: 'Tiny beast', challengeRating: '1/8', alignment: 'Unaligned', xp: 25,
  ac: 13, speed: '30 ft., swim 30 ft.', hpMax: 2, hitDice: '1d4', senses: 'blindsight 10 ft., passive Perception 10',
  abilities: { str: 2, dex: 16, con: 11, int: 1, wis: 10, cha: 3 },
  actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 1 piercing damage, and the target must make a DC 10 Constitution saving throw, taking 5 (2d4) poison damage on a failed save, or half as much damage on a successful one.' }],
};
const DRAGON = {
  creatureType: 'Huge dragon', challengeRating: '14', alignment: 'Chaotic evil', xp: 11500,
  ac: 19, speed: '40 ft., fly 80 ft., swim 40 ft.', hpMax: 195, hitDice: '17d12+85', armorDescription: 'Natural armor', languages: 'Common, Draconic',
  abilities: { str: 23, dex: 14, con: 21, int: 14, wis: 13, cha: 17 }, savingThrows: { dex: 7, con: 10, wis: 6, cha: 8 }, skills: { perception: 11, stealth: 7 },
  damageImmunities: 'acid', senses: 'blindsight 60 ft., darkvision 120 ft., passive Perception 21',
  description: 'Black dragons live in sunken ruins and deep swamps. They strike from dark water, weaken their prey with acid and wait for it to tire. No dragon holds a grudge longer.',
  traits: [{ name: 'Legendary Resistance (3/Day)', description: 'If the dragon fails a saving throw, it can choose to succeed instead.' }, { name: 'Amphibious', description: 'The dragon can breathe air and water.' }],
  actions: [
    { name: 'Multiattack', description: 'The dragon can use its Frightful Presence. It then makes three attacks: one with its bite and two with its claws.' },
    { name: 'Bite', description: 'Melee Weapon Attack: +11 to hit, reach 10 ft., one target. Hit: 17 (2d10 + 6) piercing damage plus 4 (1d8) acid damage.' },
    { name: 'Claw', description: 'Melee Weapon Attack: +11 to hit, reach 5 ft., one target. Hit: 13 (2d6 + 6) slashing damage.' },
    { name: 'Tail', description: 'Melee Weapon Attack: +11 to hit, reach 15 ft., one target. Hit: 15 (2d8 + 6) bludgeoning damage.' },
    { name: 'Acid Breath (Recharge 5-6)', description: 'The dragon exhales acid in a 60-foot line. Each creature in that line must make a DC 18 Dexterity saving throw, taking 54 (12d8) acid damage on a failed save.' },
    { name: 'Frightful Presence', description: 'Each creature of the dragon\'s choice that is within 120 feet of the dragon and aware of it must succeed on a DC 16 Wisdom saving throw or become frightened for 1 minute.' },
  ],
  legendaryActions: [
    { name: 'Detect', description: 'The dragon makes a Wisdom (Perception) check.' },
    { name: 'Tail Attack', description: 'The dragon makes a tail attack.' },
    { name: 'Wing Attack (Costs 2 Actions)', description: 'The dragon beats its wings. Each creature within 10 feet of the dragon must succeed on a DC 19 Dexterity saving throw or take 13 (2d6 + 6) bludgeoning damage and be knocked prone. The dragon can then fly up to half its flying speed.' },
  ],
  lairActions: [{ name: 'Pools', description: 'Water within 120 feet of the dragon surges outward in a grasping tide.' }],
  regionalEffects: [{ name: 'Fouled Water', description: 'Water sources within 1 mile of the lair are fouled.' }],
};

const VAMPIRE = {
  creatureType: 'Medium undead', challengeRating: '13', alignment: 'Lawful evil', xp: 10000,
  ac: 16, speed: '30 ft.', hpMax: 144, hitDice: '17d8+68', senses: 'darkvision 120 ft., passive Perception 17',
  abilities: { str: 18, dex: 18, con: 18, int: 17, wis: 15, cha: 18 }, savingThrows: { dex: 9, wis: 7, cha: 9 },
  traits: [{ name: 'Spider Climb', description: 'The vampire can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.' }],
  actions: [
    { name: 'Unarmed Strike (Vampire Form Only)', description: 'Melee Weapon Attack: +9 to hit, reach 5 ft., one creature. Hit: 8 (1d8 + 4) bludgeoning damage.' },
    { name: 'Bite (Bat or Vampire Form Only)', description: 'Melee Weapon Attack: +9 to hit, reach 5 ft., one willing creature. Hit: 7 (1d6 + 4) piercing damage plus 10 (3d6) necrotic damage.' },
  ],
};
/** Its forms as the server reads them; `form=bat|mist`. */
function vampireView() {
  const current = QUERY.get('form');
  const unusable = VAMPIRE.actions.filter((a) => current === 'mist' || (current === 'bat' && !a.name.includes('Bat'))).map(({ name }) => ({ list: 'actions', name }));
  return { recharge: [], daily: [], legendary: null, legendaryResistance: null, multiattack: null, form: { current, options: [{ name: 'bat', size: 'Tiny' }, { name: 'mist', size: 'Medium' }], noActions: current === 'mist', unusable } };
}

// The casters (SRD 5.1): slots per level (Mage) and "x/day" spells (Oni).
type Dice = Partial<{ attackType: string; damage: string; higherLevel: string; saveAbility: string; concentration: boolean; castingTime: string; projectiles: number; projectilesPerSlot: number; area: { shape: 'cone'; sizeFt: number } }>;
const spell = (name: string, level: number, school: string, range: string, duration: string, over: Dice = {}) =>
  ({ id: name.toLowerCase(), name, level, school, range, duration, castingTime: '1 action', components: 'V, S', ...over });
const SPELLS = [
  spell('Fire Bolt', 0, 'Evocation', '120 feet', 'Instantaneous', { attackType: 'ranged', damage: '1d10 fire', higherLevel: 'cantrip:1d10' }),
  spell('Light', 0, 'Evocation', 'Touch', '1 hour'), spell('Mage Hand', 0, 'Conjuration', '30 feet', '1 minute'), spell('Prestidigitation', 0, 'Transmutation', '10 feet', 'Up to 1 hour'),
  spell('Detect Magic', 1, 'Divination', 'Self', 'Up to 10 minutes', { concentration: true }), spell('Mage Armor', 1, 'Abjuration', 'Touch', '8 hours'),
  spell('Magic Missile', 1, 'Evocation', '120 feet', 'Instantaneous', { damage: '1d4+1 force', projectiles: 3, projectilesPerSlot: 1 }), spell('Shield', 1, 'Abjuration', 'Self', '1 round', { castingTime: '1 reaction' }),
  spell('Misty Step', 2, 'Conjuration', 'Self', 'Instantaneous', { castingTime: '1 bonus action' }),
  spell('Suggestion', 2, 'Enchantment', '30 feet', 'Up to 8 hours', { saveAbility: 'wisdom', concentration: true }),
  spell('Counterspell', 3, 'Abjuration', '60 feet', 'Instantaneous', { castingTime: '1 reaction' }),
  spell('Fireball', 3, 'Evocation', '150 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '8d6 fire' }), spell('Fly', 3, 'Transmutation', 'Touch', 'Up to 10 minutes', { concentration: true }),
  spell('Greater Invisibility', 4, 'Illusion', 'Touch', 'Up to 1 minute', { concentration: true }), spell('Ice Storm', 4, 'Evocation', '300 feet', 'Instantaneous', { saveAbility: 'dexterity', damage: '2d8 bludgeoning;4d6 cold' }),
  spell('Cone of Cold', 5, 'Evocation', 'Self', 'Instantaneous', { saveAbility: 'constitution', damage: '8d8 cold', area: { shape: 'cone', sizeFt: 60 } }),
  spell('Darkness', 2, 'Evocation', '60 feet', 'Up to 10 minutes', { concentration: true }), spell('Invisibility', 2, 'Illusion', 'Touch', 'Up to 1 hour', { concentration: true }),
  spell('Charm Person', 1, 'Enchantment', '30 feet', '1 hour', { saveAbility: 'wisdom' }), spell('Gaseous Form', 3, 'Transmutation', 'Touch', 'Up to 1 hour', { concentration: true }),
  spell('Sleep', 1, 'Enchantment', '90 feet', '1 minute'),
];
api.listCampaignSpells = async () => SPELLS as never;
api.getCampaignSpell = async (_c, id) => ({ ...SPELLS.find((s) => s.id === id)!, description: 'You make a ranged spell attack against one creature.' }) as never;

const named = (names: string) => names.split(', ').map((name) => ({ name }));
const slots = (level: number, max: number, left: number, names: string) => ({ level, spells: named(names), slots: level ? { max, used: max - left, left } : null });
const MAGE = {
  creatureType: 'Medium humanoid (any race)', challengeRating: '6', alignment: 'Any alignment', xp: 2300,
  ac: 12, speed: '30 ft.', hpMax: 40, hitDice: '9d8', abilities: { str: 9, dex: 14, con: 11, int: 17, wis: 12, cha: 11 }, savingThrows: { int: 6, wis: 4 },
  traits: [{ name: 'Spellcasting', description: 'The mage is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks).' }],
  actions: [{ name: 'Dagger', description: 'Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.' }],
};
const ONI = {
  creatureType: 'Large giant', challengeRating: '7', alignment: 'Lawful evil', xp: 2900,
  ac: 16, speed: '30 ft., fly 30 ft.', hpMax: 110, hitDice: '13d10+39', abilities: { str: 19, dex: 11, con: 16, int: 14, wis: 12, cha: 15 },
  traits: [{ name: 'Innate Spellcasting', description: 'The oni\'s innate spellcasting ability is Charisma (spell save DC 13). The oni can innately cast the following spells, requiring no material components.' }],
  actions: [{ name: 'Glaive', description: 'Melee Weapon Attack: +7 to hit, reach 10 ft., one target. Hit: 15 (2d10 + 4) slashing damage.' }],
};
const used = { slots: {} as Record<number, number>, spells: {} as Record<string, number> };
const casterViews = () => {
  const spent = !!QUERY.get('spent');
  if (QUERY.get('c') === 'oni') {
    const perDay = ['charm person', 'cone of cold', 'gaseous form', 'sleep'].map((name, i) => { const taken = used.spells[name] ?? (spent && i === 1 ? 1 : 0); return { name, max: 1, used: taken, left: 1 - taken }; });
    return [{ trait: 'Innate Spellcasting', innate: true, ability: 'cha', saveDc: 13, attackBonus: null, casterLevel: null, atWill: named('darkness, invisibility'), levels: [], perDay }];
  }
  const levels = [
    slots(0, 0, 0, 'fire bolt, light, mage hand, prestidigitation'), slots(1, 4, spent ? 3 : 4, 'detect magic, mage armor, magic missile, shield'),
    slots(2, 3, 3, 'misty step, suggestion'), slots(3, 3, spent ? 1 : 3, 'counterspell, fireball, fly'), slots(4, 3, 3, 'greater invisibility, ice storm'), slots(5, 1, spent ? 0 : 1, 'cone of cold'),
  ].map((l) => (l.slots ? { ...l, slots: { ...l.slots, left: l.slots.left - (used.slots[l.level] ?? 0), used: l.slots.used + (used.slots[l.level] ?? 0) } } : l));
  return [{ trait: 'Spellcasting', innate: false, ability: 'int', saveDc: 14, attackBonus: 6, casterLevel: 9, atWill: [], levels, perDay: [] }];
};

/** For the overlay: what the sketch statblock-5 draws, without lair and region, its Tail Attack with the Tail's numbers, its Wing Attack with none. */
const SKETCH_DRAGON = {
  ...DRAGON, lairActions: [], regionalEffects: [],
  legendaryActions: DRAGON.legendaryActions.map((a) => (a.name === 'Tail Attack' ? { ...a, description: DRAGON.actions.find((t) => t.name === 'Tail')!.description }
    : a.name.startsWith('Wing') ? { ...a, description: 'The dragon beats its wings, reach 10 ft.' } : a)),
};

/** What the server keeps of the dragon's counted entries; `spent` = mid turn. */
function dragonView() {
  const spent = !!QUERY.get('spent');
  if (QUERY.get('c') === 'vampire') return vampireView();
  if (QUERY.get('c') === 'mage' || QUERY.get('c') === 'oni') return { recharge: [], daily: [], legendary: null, legendaryResistance: null, multiattack: null, spellcasting: casterViews() };
  if (QUERY.get('c') !== 'dragon') return { recharge: [], daily: [], legendary: null, legendaryResistance: null, multiattack: null };
  return {
    recharge: [{ list: 'actions', name: 'Acid Breath (Recharge 5-6)', key: 'Acid Breath', recharge: { min: 5 }, ready: !spent }],
    daily: [],
    legendary: { max: 3, used: spent ? 1 : 0, left: spent ? 2 : 3, actions: DRAGON.legendaryActions.map((a) => ({ name: a.name, key: a.name.replace(/\s*\(.*$/, ''), cost: a.name.includes('Costs 2') ? 2 : 1 })) },
    legendaryResistance: { max: 3, used: spent ? 1 : 0, left: spent ? 2 : 3 },
    multiattack: { text: DRAGON.actions[0]!.description, steps: [
      { kind: 'use', count: 1, label: 'Frightful Presence', action: 'Frightful Presence' },
      { kind: 'attack', count: 1, label: 'bite', action: 'Bite' },
      { kind: 'attack', count: 2, label: 'claws', action: 'Claw' },
    ] },
  };
}

const headSlot = (el: HTMLDivElement | null) => useTableChrome.setState({ noticeHeadSlot: el });

export default function CreatureBlock() {
  const wide = useWide();
  useState(() => {
    const dragon = QUERY.get('c') === 'dragon';
    const vampire = QUERY.get('c') === 'vampire';
    // A turned creature keeps its name; block, size and hit points are the beast's.
    const turned = QUERY.get('c') === 'snake';
    const caster = QUERY.get('c') === 'mage' ? { name: 'Mage', block: MAGE } : QUERY.get('c') === 'oni' ? { name: 'Oni', block: ONI } : turned ? { name: 'Bandit', block: SNAKE } : null;
    const t: Token = token('c', caster ? caster.name : vampire ? 'Vampire' : dragon ? 'Adult Black Dragon' : 'Bandit', TokenType.NPC, TokenDisposition.HOSTILE, {
      statBlock: (caster ? caster.block : dragon ? (QUERY.get('sketch') ? SKETCH_DRAGON : DRAGON) : vampire ? VAMPIRE : BANDIT) as unknown as NonNullable<Token['statBlock']>,
      creatureTemplateId: 'srd',
      hp: caster ? { current: caster.block.hpMax, max: caster.block.hpMax, temp: 0 } : dragon ? { current: 119, max: 195, temp: 0 } : vampire ? { current: 96, max: 144, temp: 0 } : { current: 11, max: 11, temp: 0 },
    });
    const cleric: Token = token('pc', 'Cleric', TokenType.PLAYER, TokenDisposition.FRIENDLY, { position: { x: t.position.x + t.size.width, y: t.position.y } });
    // Ilse's Polymorph: what the Bandit was stands behind the switch.
    if (turned) t.turned = { effectId: 'fx-form', name: 'Poisonous Snake', source: { kind: 'spell', name: 'Polymorph' }, was: { statBlock: BANDIT as unknown as NonNullable<Token['statBlock']>, hp: { current: 11, max: 11, temp: 0 }, size: t.size, imageUrl: t.imageUrl, creatureTemplateId: 'srd' } };
    const ilse = token('ilse', 'Ilse', TokenType.PLAYER, TokenDisposition.FRIENDLY);
    useGameStore.setState({ ...(turned && { effects: [{
      id: 'fx-form', targetTokenId: 'c', sourceTokenId: 'ilse', remainingRounds: 180, pending: false, concentration: true, canEnd: true, canAccept: false,
      effect: { name: 'Polymorph', source: { kind: 'spell', name: 'Polymorph' }, modifiers: [], duration: { rounds: 600 }, form: true },
    }] as never }), tokens: { c: t, ...(AIM && { pc: cleric }), ...(turned && { ilse }) }, ...(AIM && { tokenOrder: ['c', 'pc'] }), tokensMapId: 'map', combat: (QUERY.get('fight') ? { active: true, combatants: [{ tokenId: 'c', mapId: 'map', initiative: 9, economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: dragon ? 40 : 30 } }] } : { active: false, combatants: [] }) as never });
    useStatBlockCards.setState({ slots: 2, cards: [{ tokenId: 'c', pinned: false, opened: 1 }] });
    return null;
  });
  useEffect(() => {
    const tab = QUERY.get('tab');
    if (tab) setTimeout(() => [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent?.includes(tab))?.click(), 100);
    if (AIM) setTimeout(() => {
      const attack = QUERY.get('c') === 'dragon' ? 'Bite' : 'Scimitar';
      [...document.querySelectorAll('[data-row-item]')].find((row) => row.textContent?.includes(attack))?.querySelector<HTMLButtonElement>('button[aria-expanded]')?.click();
      if (AIM !== 'result') return;
      setTimeout(() => {
        pressTarget('pc');
        setTimeout(() => useCombatEvents.setState({ events: { e1: {
          id: 'e1', kind: 'attack', stage: 'resolved', groupId: null, actor: { tokenId: 'c', mapId: 'map', name: 'Bandit' }, against: { kind: 'ac' },
          round: 1, turn: null, secret: false, createdAt: '2026-12-25T20:00:00.000Z', weapon: { name: 'Scimitar' }, roll: { rollId: 'hit', total: 17, face: 14 },
          damage: { rollId: 'dmg', total: 5, parts: [{ amount: 5, type: 'slashing' }] },
          targets: [{ creature: { tokenId: 'pc', mapId: 'map', name: 'Cleric' }, outcome: 'hit', damage: { amount: 5, applied: false, defenses: [] } }],
        } as never } }), 100);
      }, 100);
    }, 400);
  }, []);
  return (
    <ToastProvider>
      <CampaignContext.Provider value={CAMPAIGN}>
      {/* A map is shown, so rows with an area offer Place area. */}
      <SpellAreaCampaign.Provider value={CAMPAIGN_ID}>
      <WebSocketContext.Provider value={{ socket: { on: noop, off: noop, onCreatureState: noop, requestCombat: async () => ({ ok: true, eventId: 'e1' }), getCreature: async () => ({ ok: true, creature: dragonView() }), updateCreature: async (change: { slot?: { level: number; step: 1 | -1 }; spell?: { key: string; step: 1 | -1 } }) => {
        if (change.slot) used.slots[change.slot.level] = (used.slots[change.slot.level] ?? 0) + change.slot.step;
        if (change.spell) used.spells[change.spell.key] = (used.spells[change.spell.key] ?? (QUERY.get('spent') && change.spell.key === 'cone of cold' ? 1 : 0)) + change.spell.step;
        return { ok: true, creature: dragonView() };
      } }, joinedEpoch: 0 } as never}>
        <div className="relative h-screen overflow-hidden bg-canvas">
          <StatBlockCards phone={!wide} place={{ top: 8, right: 8, bottom: 8 }} gameSystem={GameSystem.FIFTH_EDITION} onRoll={noop} />
          {AIM && <CreatureBar />}
          {/* A phone's head and the bar over its tabs, where DesktopTable has them. */}
          {AIM && !wide && (
            <div className="absolute inset-x-2 bottom-2 flex flex-col gap-2">
              <div ref={headSlot} />
              <TargetFoot className={`${TABLE_CARD} overflow-hidden`} />
            </div>
          )}
        </div>
      </WebSocketContext.Provider>
      </SpellAreaCampaign.Provider>
      </CampaignContext.Provider>
    </ToastProvider>
  );
}
