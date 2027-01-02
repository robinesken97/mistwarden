// Added for Mistwarden on 2026-12-25.
/**
 * What the table alone does with a row: a healer's kit or an antitoxin used on somebody, a healing potion drunk or given, a
 * weapon coated with a poison, a torch lit (all `item.use`), and the owner's question to the DM what an item is
 * (`item.identify.ask`). The server counts the use and sends the sheet again, so nothing here changes the row.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useAttackTarget } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { EditorField } from '@/components/campaign/EditorWindow';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { EARLIER_COUNTED, sending } from '@/components/sheet/target/keptIds';
import type { useAskRoll } from '@/components/sheet/useAskRoll';
import { useToast } from '@/contexts/ToastContext';
import type { socketClient } from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import type { BurningLight } from '@/types/effects';
import type { FifthEditionInventoryItem as InventoryItem } from '@/types/game-systems';
import { carriedGlyph, itemDisplayName } from '@/utils/libraryRowContent';
import { rowWeaponStats, srdWeaponByName } from '@/utils/rules/effects/attacks';
import { gearLightNamed } from '@/utils/rules/gearRules';
import { burningGearOf, coatEffect, isRestraint, usedGearOf, type LanternMode, type UsedGear } from '@/utils/rules/itemUse';
import { durationWords } from '@/utils/rules/tableRules';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

type Choice = readonly [value: string, label: string];
/** The character itself among the targets: it is named to the server by no token. */
const SELF = 'self';

const LIGHT_SAID: Record<LanternMode, string> = { lit: 'is lit', hooded: 'is lit, its hood down', out: 'is out' };

/** Which light a row is, by the word the server counts it under; null for none. */
export const lightOf = (row: InventoryItem): BurningLight | null => burningGearOf(row) ?? (usedGearOf(row) === 'hoodedLantern' ? 'lantern' : null);

/** "38 minutes left", "5 hours 22 minutes left". */
export const leftWords = (minutes: number): string =>
  `${minutes > 60 && minutes % 60 ? `${durationWords(minutes - (minutes % 60))} ${durationWords(minutes % 60)}` : durationWords(minutes)} left`;

/** A sentence with its period, whatever the server ended it with. */
export const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** The rows of the inventory the poison of `vial` goes on, by name as the server finds them: the first of a name. */
export function coatable(vial: InventoryItem, inventory: readonly InventoryItem[]): Choice[] {
  const names = inventory.filter((row) => (row.quantity ?? 1) > 0
    && coatEffect(vial, row, (rowWeaponStats(row) ?? srdWeaponByName(row.name))?.damageType).ok).map((row) => row.name);
  return [...new Set(names)].map((name) => [name, itemDisplayName(name)] as const);
}

/** A trap is set and a kit anchored by who carries it: nobody is chosen. */
export const usedOnOneself = (gear: UsedGear | 'healingPotion') => gear === 'huntingTrap' || gear === 'climbersKit';

/**
 * Whom the gear may be used on, the character first. The DM: every creature on the map. A player (`own`, their characters): those, and for a
 * healer's kit or a potion the creature they selected on the map (`marked`) alone, as a contest takes it. A potion is given to another: one's own is drunk. The store also holds tokens the map does not
 * draw for them (under fog), so no other is ever named here.
 */
export function gearTargets(gear: UsedGear | 'healingPotion', self: { id: string; name: string }, tokens: readonly Token[], own: ReadonlySet<string> | null, marked?: string | null): Choice[] {
  // A restraint goes on somebody else.
  if (usedOnOneself(gear)) return [[SELF, self.name]];
  const potion = gear === 'healingPotion';
  const bond = potion || isRestraint(gear);
  const others = tokens.filter((t) => t.type !== 'object' && t.characterId !== self.id
    && (own === null || (!!t.characterId && own.has(t.characterId)) || ((gear === 'healersKit' || bond) && t.id === marked)));
  return [...(bond ? [] : [[SELF, self.name] as const]), ...others.map((t) => [t.id, tokenDisplayName(t)] as const)];
}

/** What of the character's lights burns on the map, and the minutes each has left: none where the campaign counts no time. */
export function useLights(socket: typeof socketClient, characterId: string): { lit: BurningLight | null; hooded: boolean; left: Partial<Record<BurningLight, number>> } {
  const token = useGameStore((s) => Object.values(s.tokens).find((t) => t.characterId === characterId && t.light?.enabled && gearLightNamed(t.metadata?.gearLight)));
  const lit = token ? gearLightNamed(token.metadata.gearLight)!.label.toLowerCase() as BurningLight : null;
  const [left, setLeft] = useState<Partial<Record<BurningLight, number>>>({});
  useEffect(() => {
    let gone = false;
    void socket.burningLeft(characterId).then((answer) => { if (!gone && answer.ok) setLeft(answer.left); });
    const told = (now: { characterId: string; left: Partial<Record<BurningLight, number>> }) => { if (now.characterId === characterId) setLeft(now.left); };
    socket.on('item.burning', told);
    return () => { gone = true; socket.off('item.burning', told); };
    // Read again as one is lit or put out: a light that burned out is a fresh one then.
  }, [socket, characterId, lit]);
  return { lit, hooded: token?.light?.brightRadius === 0, left };
}

/** How one use is sent. `dice`: a potion's, whose `typed` total is sent, or asked for with real dice. `byHand`: the campaign takes none off the list itself. */
interface GearUse { targetTokenId?: string; weapon?: string; spend?: boolean; slot?: 'bonus'; light?: LanternMode; fire?: 'reload' | 'spray'; dice?: { expression: string; icon: ReactElement; typed?: number | null }; byHand?: boolean }

/** `askTotal`: the player rolls real dice. */
export function useTableItems(socket: typeof socketClient | undefined, characterId: string, askTotal?: ReturnType<typeof useAskRoll>['total']) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  // Held by the first press before the page draws again, so a double press sends once.
  const out = useRef(false);
  const once = async (work: () => Promise<void>) => {
    if (out.current) return;
    out.current = true;
    setBusy(true);
    try { await work(); } finally { out.current = false; setBusy(false); }
  };
  /** Sends one use and says what came of it; true where the server took it, null where the player left the question for their dice. */
  const use = async (index: number, name: string, { dice, byHand, ...how }: GearUse, onWhom: string, refused = (text: string) => void showToast(text, 'error')): Promise<boolean | null> => {
    let done: boolean | null = false;
    await once(async () => {
      const total = dice?.typed ?? (dice && askTotal ? await askTotal(dice.expression, itemDisplayName(name), { icon: dice.icon }) : undefined);
      if (total === null) { done = null; return; }
      // Sent again after no answer came, the same use has the same id, whatever total is typed: the server gives its first answer and takes no second piece.
      const kept = sending(JSON.stringify(['item.use', characterId, name]), [index, how]);
      // Put out without its row: the server finds the light on any map, also once the last torch has left the list.
      const answer = await socket!.applyItem({ characterId, ...(how.light !== 'out' && { itemIndex: index, itemName: name }), ...how, ...(total !== undefined && { typed: { total } }), requestId: kept.id });
      kept.answered({ lost: !answer.ok && answer.local, taken: answer.ok });
      if (!answer.ok) { refused(sentence(answer.error)); return; }
      done = true;
      if (answer.repeated) showToast(`${EARLIER_COUNTED}: ${answer.left} left.`, 'success');
      else if (answer.done && how.fire) showToast(how.fire === 'reload' ? `${itemDisplayName(name)} reloaded.` : `A spray from ${itemDisplayName(name)}.`, 'success');
      else if (answer.done && answer.item === 'healingPotion') showToast(`${answer.healed !== undefined ? `${onWhom} regains ${answer.healed} hit point${answer.healed === 1 ? '' : 's'}` : `${itemDisplayName(name)} given to ${onWhom}: ${answer.rolled} rolled`}.${answer.spent ? ` Potions left: ${answer.left}.` : byHand ? ' Take one off by hand.' : ''}`, 'success');
      else if (answer.done) showToast(`${how.weapon ? `${onWhom} is coated with ${itemDisplayName(name)}` : answer.item === 'huntingTrap' ? `${itemDisplayName(name)} is set` : answer.item === 'climbersKit' ? `${onWhom} is anchored` : how.light ? `${itemDisplayName(name)} ${LIGHT_SAID[how.light]}` : `${itemDisplayName(name)} used on ${onWhom}`}.${answer.spent ? ` ${answer.left} left.` : ''}`, 'success');
      if (answer.warning) showToast(sentence(answer.warning), 'warning');
    });
    return done;
  };
  const ask = (index: number, name: string) => once(async () => {
    const answer = await socket!.askAboutItem({ characterId, inventoryIndex: index, name });
    if (answer.ok) showToast(`Asked about ${itemDisplayName(name)}.`, 'success');
    else showToast(sentence(answer.error), 'error');
  });
  return { busy, use, ask };
}

/** The question of an opened row: on whom, or on which weapon. In place of the row's buttons until it is answered. */
export function GearPanel({ row, drink = false, inventory, character, own, suggest, busy, onBack, onUse }: {
  row: InventoryItem;
  /** A potion drunk by who carries it: only whether it counts is asked. */
  drink?: boolean;
  inventory: readonly InventoryItem[];
  character: { id: string; name: string };
  /** The player's own characters; null for the DM, who may use it on anyone. */
  own: ReadonlySet<string> | null;
  /** The campaign asks before it spends (its Ammunition and charges rule). */
  suggest: boolean;
  busy: boolean;
  onBack: () => void;
  onUse: (how: Pick<GearUse, 'targetTokenId' | 'weapon' | 'spend'>, onWhom: string) => void;
}) {
  const gear = usedGearOf(row) ?? 'healingPotion';
  const potion = gear === 'healingPotion';
  const poison = gear === 'poison';
  const tokens = useGameStore((s) => s.tokens);
  const marked = useAttackTarget(character.id)?.tokenId;
  const choices: Choice[] = poison ? coatable(row, inventory) : drink ? [[SELF, character.name]] : gearTargets(gear, character, Object.values(tokens), own, marked);
  const [picked, setPicked] = useState<string | null>(null);
  // The creature selected on the map, as a contest takes it; what left the list is nobody's any more.
  const value = [picked, marked, choices[0]?.[0]].find((v) => v != null && choices.some(([c]) => c === v)) ?? '';
  const label = poison ? 'Weapon' : 'Target';
  const name = itemDisplayName(row.name);
  const use = (spend?: false) => {
    const onWhom = choices.find(([c]) => c === value)![1];
    const how = poison ? { weapon: value } : value !== SELF && { targetTokenId: value };
    onUse({ ...how, ...(spend === false && { spend }) }, onWhom);
  };
  return (
    <div role="group" aria-label={poison ? `Coat a weapon with ${name}` : drink ? `Drink ${name}` : potion ? `Give ${name} to` : `Use ${name} on`} className="fields-mid @container flex flex-col gap-3"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onBack(); } }}>
      {choices.length === 0 ? <Hint className="text-center">{poison ? 'No slashing or piercing weapon and no ammunition to coat.' : 'Select the creature on the map first.'}</Hint> : drink ? <Hint className="text-center">{`Is this ${name} taken off the list?`}</Hint> : !usedOnOneself(gear) && (
        <EditorField label={label} hint={(gear === 'healersKit' || potion || isRestraint(gear)) && own && !marked ? 'Select the creature on the map first.' : undefined}>
          <Select aria-label={label} className={SELECT_BOX} value={value} disabled={busy} onChange={(e) => setPicked(e.target.value)} autoFocus
            optionIcon={poison ? (v, closed) => { const weapon = inventory.find((i) => i.name === v); return weapon ? <SymbolGlyph src={carriedGlyph(weapon)} className={closed ? 'size-3.5' : 'size-4'} /> : null; } : undefined}>
            {choices.map(([v, words]) => <option key={v} value={v}>{words}</option>)}
          </Select>
        </EditorField>
      )}
      <div className={WINDOW_ACTIONS}>
        <Button variant="soft" onClick={onBack}>Cancel</Button>
        {suggest && choices.length > 0 && gear !== 'climbersKit' && <Button variant="soft" disabled={busy} onClick={() => use(false)}>Do not count</Button>}
        {choices.length > 0 && <Button variant="soft-accent" loading={busy} onClick={() => use()}>{poison ? 'Coat' : drink ? 'Drink' : potion ? 'Give' : 'Use'}</Button>}
      </div>
    </div>
  );
}
