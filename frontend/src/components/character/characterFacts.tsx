// ============================================
// What a list of characters says about one, in every such list: the ring and the classes.
// ============================================

import FramedPicture from '@/components/assets/FramedPicture';
import { identityParts } from '@/components/campaign/identityParts';
import { RingSymbol } from '@/components/common/ChangeList';

/** The row's ring: the portrait, or the initial. `ring` colours the initial's circle. */
export function characterRing({ name, tokenImageUrl }: { name: string; tokenImageUrl?: string | null }, ring?: string) {
  return tokenImageUrl
    ? <FramedPicture src={tokenImageUrl} alt="" className="size-10 rounded-full object-cover" />
    : <RingSymbol ring={ring}><span className="font-bold uppercase [text-box:trim-both_cap_alphabetic]">{name.charAt(0)}</span></RingSymbol>;
}

/** Each class with its symbol before the word, to be spread into a second line (facts); from three classes on symbol and level alone. Empty where the sheet names none. */
export const classFacts = (classes: Array<{ name: string; level: number }> | undefined) =>
  identityParts({ classes: classes ?? [] }, 3).map((part) => (
    <span className="font-semibold text-ink [&>span:first-child]:text-brand-ink">{part}</span>
  ));
