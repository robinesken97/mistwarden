// ============================================
// Where an asset is used, as rows
//
// The server refuses to delete an asset something still names, and lists what
// does (`ASSET_IN_USE`). One row per entry, shown in the confirmation that
// asks whether to delete it anyway.
// ============================================

import type { AssetUse, AssetUseKind } from '@/types';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** How an entry the viewer may not see is counted: "2 maps you cannot see". */
const UNSEEN: Record<AssetUseKind, [one: string, many: string]> = {
  map: ['map', 'maps'],
  token: ['token', 'tokens'],
  character: ['character', 'characters'],
  characterTemplate: ['character template', 'character templates'],
  creature: ['creature', 'creatures'],
  tokenTemplate: ['token template', 'token templates'],
  campaignSetting: ['campaign ambient sound', 'campaign ambient sounds'],
  vibePeriod: ['time-of-day sound', 'time-of-day sounds'],
  document: ['document', 'documents'],
};

/** What each kind of use is called under its name. */
const KIND: Record<AssetUseKind, string> = {
  map: 'Map',
  token: 'Tokens on this map',
  character: 'Character',
  characterTemplate: 'Character template',
  creature: 'Creature',
  tokenTemplate: 'Token template',
  campaignSetting: 'Ambient sound of the campaign',
  vibePeriod: 'Sound of this time of day',
  document: 'Document',
};

/** One use as a row: its name, the facts under it, and the count where one entry stands for several things. */
export function assetUseRow(use: AssetUse): { title: string; parts: string[]; count: number | null } {
  if (use.name === null) {
    const [one, many] = UNSEEN[use.kind];
    return { title: `${use.count} ${plural(use.count, one, many)} you cannot see`, parts: [], count: null };
  }
  const campaign = use.campaignName && use.kind !== 'campaignSetting' && use.kind !== 'characterTemplate' ? [use.campaignName] : [];
  return { title: use.name, parts: [KIND[use.kind], ...campaign], count: use.kind === 'token' ? use.count : null };
}
