// Added for Mistwarden on 2026-12-23.
/** Every live control of the sheet, each writing what it was called with to the console. Required: a new one fails here. */

import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';

const log = (name: string) => (...args: unknown[]) => {
  console.log('[sheet live]', name, ...args);
};
const logTrue = (name: string) => async (...args: unknown[]) => {
  log(name)(...args);
  return true;
};

/** Only while a spell is held in a fight, which no sample has. */
type HeldInFight = 'letGo' | 'castLong' | 'castAnyway' | 'castingDone';

export const DEV_LIVE: Required<Omit<SheetLive, HeldInFight>> = {
  featurePools: {
    shift: logTrue('featurePools.shift'),
    convert: log('featurePools.convert'),
    give: { campaignId: 'dev', selfId: 'Aldric', send: async (...args) => { log('featurePools.give')(...args); return null; } },
  },
  death: { stabilize: log('death.stabilize'), revive: log('death.revive') },
  hitPoints: log('hitPoints'),
  setMaxHitPoints: log('setMaxHitPoints'),
  toggleDeathSave: log('toggleDeathSave'),
  clearDeathSaves: log('clearDeathSaves'),
  markSlot: log('markSlot'),
  cast: log('cast'),
  setInnateUsed: log('setInnateUsed'),
  changeSpells: log('changeSpells'),
  slotsOnCast: 'auto',
  materials: { asked: 'off', rule: 'suggest', dm: false },
  recordRiders: logTrue('recordRiders'),
  resetRider: log('resetRider'),
  takeBackRider: log('takeBackRider'),
  healByHand: log('healByHand'),
  concentrationMode: 'suggest',
  effectAsks: () => false,
  concentrate: log('concentrate'),
  pendingHeal: null,
  applyHeal: log('applyHeal'),
  dismissHeal: log('dismissHeal'),
  endConcentration: log('endConcentration'),
  concentrationCheck: null,
  rollConSave: log('rollConSave'),
  dismissConcentrationCheck: log('dismissConcentrationCheck'),
  setCharges: log('setCharges'),
  useItem: log('useItem'),
  ammoCharges: 'auto',
  addEffect: log('addEffect'),
  endEffect: log('endEffect'),
  recoverSlots: log('recoverSlots'),
  pickEquipment: log('pickEquipment'),
  equipSlots: 'auto',
  equipNote: null,
  equipFoot: () => undefined,
  followSheet: log('followSheet'), typeStat: log('typeStat'),
  setPrepared: log('setPrepared'),
  drinkItem: log('drinkItem'),
  useUpItem: log('useUpItem'),
  items: {
    busy: null,
    fire: log('items.fire'),
    table: { read: log('items.read'), cast: log('items.cast'), recover: log('items.recover'), noSearch: null },
  },
  rowSeen: () => undefined,
  targetDown: false,
  setItemQuantity: log('setItemQuantity'),
  markWeapon: log('markWeapon'),
  addItems: logTrue('addItems'),
  changeItem: logTrue('changeItem'),
  removeItem: logTrue('removeItem'),
  changeCoins: log('changeCoins'),
  exchangeCoins: log('exchangeCoins'),
  spendFortuneDie: log('spendFortuneDie'),
  setFortuneDice: log('setFortuneDice'),
  turnDeathSave: log('turnDeathSave'),
  movementCounted: false, toggleCondition: log('toggleCondition'),
  changeExhaustion: log('changeExhaustion'),
  awardXp: log('awardXp'),
  deathSave: { due: false, roll: log('deathSave.roll'), rollByHand: log('deathSave.rollByHand'), pending: null, dismiss: log('deathSave.dismiss') },
};
