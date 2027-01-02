// Added for Mistwarden on 2026-12-23.
/**
 * Sample data of the sheet menu and its windows for /dev/sheet (./part.ts): ?only=menu-player,menu-dm,menu-inspired,menu-hand,undo,rest-long,rest-short.
 * `?press=Sheet menu,Notes` presses those in turn (the compare tool cannot press).
 */

import type { AxiosAdapter, AxiosInstance, AxiosResponse } from 'axios';
import { createElement, type FC } from 'react';
import RestWindow from '@/components/character/RestWindow';
import UndoLevelUpDialog from '@/components/character/UndoLevelUpDialog';
import { aldric } from '@/components/sheet/__tests__/fixtures';
import { api } from '@/services/api';
import { CampaignRole } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { takeRest, type RestKind } from '@/utils/featureUses';
import { restNotes, restRows } from '@/utils/restRows';
import { restTakes } from '@/utils/rules/tableRules';
import type { DevCase, DevPart } from './part';

// No server behind the dev page: every request is answered here, so ui-check has no failed load to report.
const adapter: AxiosAdapter = (config) => {
  const data = config.url?.startsWith('/api/auth/appearance') ? { themeId: 'mistwarden', fontId: 'mistwarden', instanceName: 'Mistwarden' }
    : config.url?.includes('character-options') ? { species: [], backgrounds: [], feats: [] } : {};
  return Promise.resolve({ data, status: 200, statusText: '', headers: {}, config } as AxiosResponse);
};
(api as unknown as { client: AxiosInstance }).client.defaults.adapter = adapter;

const PORTRAIT = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 120"><rect width="96" height="120" fill="#20201e"/><g fill="none" stroke="#b1afa7" stroke-width="0.96" transform="translate(28 40) scale(1.67)"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></g></svg>')}`;

const notes = {
  experiencePoints: 6500, alignment: 'Lawful good', acMode: 'computed', speedMode: 'computed', baseSpeed: 30, portraitUrl: PORTRAIT,
  inventory: [
    { name: 'Chain mail', quantity: 1, equipped: true },
    { name: 'Shield', quantity: 1, equipped: true },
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
  activeEffects: [{ id: 'h', name: 'Heroism', source: 'From Maren', until: 'long' }],
  grantedDice: [{ die: 8, from: 'Maren', featureName: 'Bardic Inspiration' }],
};

/** The rest window as the sheet opens it (useSheetActions), shown in place of the first tab. */
const rest = (kind: RestKind): FC => () => {
  const before = { ...aldric, ...spent } as unknown as FifthEditionCharacterData;
  const after = takeRest(before, kind);
  return createElement(RestWindow, {
    kind, sheet: before, rows: restRows(before, after.sheet, kind), notes: restNotes(after.changes),
    lead: `${restTakes('normal', kind)}${kind === 'short' ? ' Hit points stay as they are, Hit Dice heal.' : ''}`,
    problem: null, busy: false, onCancel: () => {}, onConfirm: () => {},
  });
};

const resting = (kind: RestKind, title: string): DevCase => ({ ...sample(`rest-${kind}`, title, spent, rows), content: { sheet: rest(kind) } });

/** The undo question as useSheetActions asks it, over the sheet: a feature and a spell go, Strength was typed over since. */
const attack = { name: 'Extra Attack', description: '' };
const aid = { name: 'Aid', level: 2 };
const leveled = {
  featuresAndTraits: [attack],
  spellcasting: { ...aldric.spellcasting, slots: { '1': { total: 4, expended: 0 }, '2': { total: 2, expended: 0 } }, spells: [...aldric.spellcasting.spells, aid] },
  levelUps: [{
    level: 5, className: 'Paladin', classLevel: 5,
    changes: [
      { path: 'level', before: 4, after: 5 },
      { path: 'classes.0.level', before: 4, after: 5 },
      { path: 'proficiencyBonus', before: 2, after: 3 },
      { path: 'hp.maximum', before: 36, after: 44 },
      { path: 'stats.strength.score', before: 16, after: 17 },
      { path: 'spellcasting.slots.2', after: { total: 2, expended: 0 } },
      { path: 'spellcasting.spells', added: [aid] },
      { path: 'featuresAndTraits', added: [attack] },
    ],
  }],
};
const undo: FC = () => createElement(UndoLevelUpDialog, {
  data: { ...aldric, ...leveled } as unknown as FifthEditionCharacterData, problem: null, busy: false, onCancel: () => {}, onConfirm: () => {},
});

const GM = CAMPAIGN_ROLE_SHORT[CampaignRole.GM];

const part: DevPart = {
  cases: [
    sample('menu-player', `Menu: a player, waiting for the ${GM}`, {}, { ...rows, onLevelUp: () => {}, levelUpDisabled: true, levelUpHint: `Waiting for your ${GM}` }),
    sample('menu-dm', `Menu: the ${GM}`, { levelUps: [{}], inspiration: false }, { ...rows, onLevelUp: () => {}, onUndoLevelUp: () => {}, onAdjustInspiration: () => {}, advancement: 'xp' }),
    sample('menu-inspired', `Menu: the ${GM}, Inspiration held`, { inspiration: true }, { ...rows, onAdjustInspiration: () => {} }),
    { ...sample('undo', 'The question before a level-up is taken back', leveled, rows), content: { sheet: undo } },
    sample('menu-hand', 'Armor Class typed by hand', { armorClass: 19, acMode: 'manual' }, rows),
    resting('short', 'The window of a short rest'),
    resting('long', 'The window of a long rest'),
  ],
};

export default part;

const press = new URLSearchParams(window.location.search).get('press');
press?.split(',').forEach((label, i) => setTimeout(() => {
  [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')]
    .find((el) => el.getAttribute('aria-label') === label || el.textContent?.startsWith(label))?.click();
}, 500 * (i + 1)));
