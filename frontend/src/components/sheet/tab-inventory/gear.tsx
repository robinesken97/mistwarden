// Added for Mistwarden on 2026-12-25.
/**
 * What the table alone does with a row: a healer's kit or an antitoxin used on somebody, a weapon coated with a poison (both
 * `item.use`), and the owner's question to the DM what an item is (`item.identify.ask`). The server counts the use and sends the
 * sheet again, so nothing here changes the row.
 */

import { useRef, useState } from 'react';
import { useAttackTarget } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { EditorField } from '@/components/campaign/EditorWindow';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { EARLIER_COUNTED, sending } from '@/components/sheet/target/keptIds';
import { useToast } from '@/contexts/ToastContext';
import type { socketClient } from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import type { FifthEditionInventoryItem as InventoryItem } from '@/types/game-systems';
import { carriedGlyph, itemDisplayName } from '@/utils/libraryRowContent';
import { rowWeaponStats, srdWeaponByName } from '@/utils/rules/effects/attacks';
import { coatEffect, isRestraint, LANTERN_MODES, usedGearOf, type LanternMode, type UsedGear } from '@/utils/rules/itemUse';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

type Choice = readonly [value: string, label: string];
/** The character itself among the targets: it is named to the server by no token. */
const SELF = 'self';

const LANTERN_WORDS: Record<LanternMode, string> = { lit: 'Lit', hooded: 'Hood down', out: 'Put out' };

/** A sentence with its period, whatever the server ended it with. */
export const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** The rows of the inventory the poison of `vial` goes on, by name as the server finds them: the first of a name. */
export function coatable(vial: InventoryItem, inventory: readonly InventoryItem[]): Choice[] {
  const names = inventory.filter((row) => (row.quantity ?? 1) > 0
    && coatEffect(vial, row, (rowWeaponStats(row) ?? srdWeaponByName(row.name))?.damageType).ok).map((row) => row.name);
  return [...new Set(names)].map((name) => [name, itemDisplayName(name)] as const);
}

/** A trap is set and a kit anchored by who carries it: nobody is chosen. */
export const usedOnOneself = (gear: UsedGear) => gear === 'huntingTrap' || gear === 'climbersKit';

/**
 * Whom the gear may be used on, the character first. The DM: every creature on the map. A player (`own`, their characters): those, and for a
 * healer's kit the creature they selected on the map (`marked`) alone, as a contest takes it. The store also holds tokens the map does not
 * draw for them (under fog), so no other is ever named here.
 */
export function gearTargets(gear: UsedGear, self: { id: string; name: string }, tokens: readonly Token[], own: ReadonlySet<string> | null, marked?: string | null): Choice[] {
  // A restraint goes on somebody else.
  if (usedOnOneself(gear) || gear === 'hoodedLantern') return [[SELF, self.name]];
  const bond = isRestraint(gear);
  const others = tokens.filter((t) => t.type !== 'object' && t.characterId !== self.id
    && (own === null || (!!t.characterId && own.has(t.characterId)) || ((gear === 'healersKit' || bond) && t.id === marked)));
  return [...(bond ? [] : [[SELF, self.name] as const]), ...others.map((t) => [t.id, tokenDisplayName(t)] as const)];
}

export function useTableItems(socket: typeof socketClient | undefined, characterId: string) {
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
  /** Sends one use and says what came of it; true where the server took it. */
  const use = async (index: number, name: string, how: { targetTokenId?: string; weapon?: string; spend?: boolean; slot?: 'bonus'; light?: LanternMode; fire?: 'reload' | 'spray' }, onWhom: string, refused = (text: string) => void showToast(text, 'error')): Promise<boolean> => {
    let done = false;
    await once(async () => {
      // Sent again after no answer came, the same use has the same id: the server gives its first answer and takes no second piece.
      const kept = sending(JSON.stringify(['item.use', characterId, name]), [index, how]);
      const answer = await socket!.applyItem({ characterId, itemIndex: index, itemName: name, ...how, requestId: kept.id });
      kept.answered({ lost: !answer.ok && answer.local, taken: answer.ok });
      if (!answer.ok) { refused(sentence(answer.error)); return; }
      done = true;
      if (answer.repeated) showToast(`${EARLIER_COUNTED}: ${answer.left} left.`, 'success');
      else if (answer.done && how.fire) showToast(how.fire === 'reload' ? `${itemDisplayName(name)} reloaded.` : `A spray from ${itemDisplayName(name)}.`, 'success');
      else if (answer.done) showToast(`${how.weapon ? `${onWhom} is coated with ${itemDisplayName(name)}` : answer.item === 'huntingTrap' ? `${itemDisplayName(name)} is set` : answer.item === 'climbersKit' ? `${onWhom} is anchored` : how.light ? `${itemDisplayName(name)}: ${LANTERN_WORDS[how.light].toLowerCase()}` : `${itemDisplayName(name)} used on ${onWhom}`}.${answer.spent ? ` ${answer.left} left.` : ''}`, 'success');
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
export function GearPanel({ row, inventory, character, own, suggest, busy, onBack, onUse }: {
  row: InventoryItem;
  inventory: readonly InventoryItem[];
  character: { id: string; name: string };
  /** The player's own characters; null for the DM, who may use it on anyone. */
  own: ReadonlySet<string> | null;
  /** The campaign asks before it spends (its Ammunition and charges rule). */
  suggest: boolean;
  busy: boolean;
  onBack: () => void;
  onUse: (how: { targetTokenId?: string; weapon?: string; spend?: boolean; light?: LanternMode }, onWhom: string) => void;
}) {
  const gear = usedGearOf(row)!;
  const poison = gear === 'poison';
  const tokens = useGameStore((s) => s.tokens);
  const marked = useAttackTarget(character.id)?.tokenId;
  const lantern = gear === 'hoodedLantern';
  const choices: Choice[] = poison ? coatable(row, inventory) : lantern ? LANTERN_MODES.map((m) => [m, LANTERN_WORDS[m]] as const) : gearTargets(gear, character, Object.values(tokens), own, marked);
  const [picked, setPicked] = useState<string | null>(null);
  // The creature selected on the map, as a contest takes it; what left the list is nobody's any more.
  const value = [picked, marked, choices[0]?.[0]].find((v) => v != null && choices.some(([c]) => c === v)) ?? '';
  const label = poison ? 'Weapon' : lantern ? 'Light' : 'Target';
  const name = itemDisplayName(row.name);
  const use = (spend?: false) => {
    const onWhom = choices.find(([c]) => c === value)![1];
    const how = poison ? { weapon: value } : lantern ? { light: value as LanternMode } : value !== SELF && { targetTokenId: value };
    onUse({ ...how, ...(spend === false && { spend }) }, onWhom);
  };
  return (
    <div role="group" aria-label={poison ? `Coat a weapon with ${name}` : `Use ${name} on`} className="fields-mid @container flex flex-col gap-3"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onBack(); } }}>
      {choices.length === 0 ? <Hint className="text-center">{poison ? 'No slashing or piercing weapon and no ammunition to coat.' : 'Select the creature on the map first.'}</Hint> : !usedOnOneself(gear) && (
        <EditorField label={label} hint={(gear === 'healersKit' || isRestraint(gear)) && own && !marked ? 'Select the creature on the map first.' : undefined}>
          <Select aria-label={label} className={SELECT_BOX} value={value} disabled={busy} onChange={(e) => setPicked(e.target.value)} autoFocus
            optionIcon={poison ? (v, closed) => { const weapon = inventory.find((i) => i.name === v); return weapon ? <SymbolGlyph src={carriedGlyph(weapon)} className={closed ? 'size-3.5' : 'size-4'} /> : null; } : undefined}>
            {choices.map(([v, words]) => <option key={v} value={v}>{words}</option>)}
          </Select>
        </EditorField>
      )}
      <div className={WINDOW_ACTIONS}>
        <Button variant="soft" onClick={onBack}>Cancel</Button>
        {suggest && choices.length > 0 && !lantern && gear !== 'climbersKit' && <Button variant="soft" disabled={busy} onClick={() => use(false)}>Do not count</Button>}
        {choices.length > 0 && <Button variant="soft-accent" loading={busy} onClick={() => use()}>{poison ? 'Coat' : 'Use'}</Button>}
      </div>
    </div>
  );
}
