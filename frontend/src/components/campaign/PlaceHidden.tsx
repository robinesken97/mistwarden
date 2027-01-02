// Added for Mistwarden on 2027-01-01.
// ============================================
// The "Hidden" switch over the Creatures and Templates lists: while it is on,
// a hostile creature is placed hidden from the players, so Place gives no
// ambush away. One choice for both lists, kept on this device. It holds for
// Place in them alone: New token has its own switch, a drag onto the map
// carries a player's character, and a summoned creature is as hidden as its caster.
// ============================================

import { create } from 'zustand';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { TokenDisposition } from '@/types';
import { optionalStorage } from '@/utils/optionalStorage';

export const PLACE_HIDDEN_KEY = 'mistwarden.placeHidden';

const usePlaceHidden = create<{ on: boolean }>(() => ({ on: optionalStorage.getItem(PLACE_HIDDEN_KEY) !== '0' }));

export function setPlaceHidden(on: boolean) {
  optionalStorage.setItem(PLACE_HIDDEN_KEY, on ? '1' : '0');
  usePlaceHidden.setState({ on });
}

/** Whether a creature of this disposition is placed hidden now. */
export const placedHidden = (disposition: TokenDisposition | null | undefined): boolean =>
  disposition === TokenDisposition.HOSTILE && usePlaceHidden.getState().on;

/** What the DM is told once a token stands on the map. */
export const placedNotice = (name: string, hidden: boolean): string =>
  hidden ? `${name} is on the map, hidden from the players.` : `${name} is on the map.`;

export default function PlaceHiddenRow() {
  const on = usePlaceHidden((s) => s.on);
  return (
    <div className="pt-3">
      <SettingsRow bare label="Hidden" hint={on ? 'Hostile creatures you place from Creatures and Saved tokens are hidden from the players.' : 'The players see what you place from Creatures and Saved tokens at once.'} hintId="place-hidden-help">
        <OnOff label="Hidden" checked={on} onChange={setPlaceHidden} describedBy="place-hidden-help" />
      </SettingsRow>
    </div>
  );
}
