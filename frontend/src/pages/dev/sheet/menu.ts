// Added for Mistwarden on 2026-12-23.
/**
 * Sample data of the sheet menu and its windows for /dev/sheet (./part.ts): ?only=menu-player,menu-dm,menu-hand,rest-long.
 * `?press=Sheet menu,Notes` presses those in turn (the compare tool cannot press).
 */

import { aldric } from '@/components/sheet/__tests__/fixtures';
import type { DevCase, DevPart } from './part';

const PORTRAIT = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 120"><rect width="96" height="120" fill="#20201e"/><g fill="none" stroke="#b1afa7" stroke-width="3" transform="translate(28 40) scale(1.67)"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></g></svg>')}`;

const notes = {
  experiencePoints: 6500, alignment: 'Lawful good', acMode: 'computed', speedMode: 'computed', baseSpeed: 30, portraitUrl: PORTRAIT,
  inventory: [
    { name: 'Chain mail', quantity: 1, equipped: true, armor: { kind: 'heavy', value: 16 } },
    { name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', value: 2 } },
  ],
  appearance: { age: '34', height: '6 ft 1', eyes: 'Grey', hair: 'Black' },
  personality: { traits: 'Speaks little, keeps every promise. Sleeps with his boots on.' },
  backstory: 'Sworn to the order after the river towns burned. Still looks for the man who opened the gate.',
  alliesAndOrganizations: { description: 'The Order of the Grey Lantern. A ferryman named Oswin.' },
  treasure: 'A signet ring that belongs to someone else.',
};

const sample = (id: string, title: string, data: object, props: DevCase['props']): DevCase => ({
  id, title, props,
  character: { id: 'Aldric', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: 'camp', data: { ...aldric, ...notes, ...data } } as unknown as DevCase['character'],
});

const rows = { onEdit: () => {}, printable: true, onOpenLarge: () => {} };

/** Spent before a long rest, as the sketch's rest window. */
const spent = {
  hp: { current: 38, maximum: 44, temporary: 5 },
  hitDice: [{ class: 'Paladin', die: 'd10', maximum: 5, remaining: 3 }],
  spellcasting: { ability: 'charisma', slots: { '1': { total: 4, expended: 1 } }, spells: [] },
  concentration: { spell: 'Bless' },
  featuresAndTraits: [
    { name: 'Lay on Hands', description: '', pool: { max: 25, used: 15, recharge: 'long' } },
    { name: 'Channel Divinity', description: '', uses: { max: 1, used: 1, recharge: 'short' } },
    { name: 'Divine Sense', description: '', uses: { max: 4, used: 2, recharge: 'long' } },
  ],
  activeEffects: [{ id: 'h', name: 'Heroism', source: 'From Maren', until: 'long' }, { id: 'b', name: 'Bardic Inspiration', source: 'From Maren', until: 'long' }],
};

const part: DevPart = {
  cases: [
    sample('menu-player', 'Menu: a player, waiting for the DM', {}, { ...rows, onLevelUp: () => {}, levelUpDisabled: true, levelUpHint: 'Waiting for your DM' }),
    sample('menu-dm', 'Menu: the DM', { levelUps: [{}], inspiration: false }, { ...rows, onLevelUp: () => {}, onUndoLevelUp: () => {}, onAdjustInspiration: () => {}, advancement: 'xp' }),
    sample('menu-hand', 'Armor Class typed by hand', { armorClass: 19, acMode: 'manual' }, rows),
    sample('rest-long', 'Spent before a rest', spent, { ...rows, onRest: () => {} }),
  ],
};

export default part;

const press = new URLSearchParams(window.location.search).get('press');
press?.split(',').forEach((label, i) => setTimeout(() => {
  [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')]
    .find((el) => el.getAttribute('aria-label') === label || el.textContent?.startsWith(label))?.click();
}, 500 * (i + 1)));
