// Added for Mistwarden on 2027-01-02.
/** The symbol of a feature: its row's ring, its dialogs, and the card that asks about it. */

import type { ReactElement } from 'react';
import { Feather } from 'lucide-react';
import { optionIcon, SymbolGlyph } from '@/components/campaign/OptionIcon';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { groupFeatures, type FeatureGroup } from '@/utils/featureGroups';
import { classPicture, smiteIcon } from '@/utils/libraryRowContent';
import type { DiscSymbol } from '@/utils/optionIcons';

export const HEAD_SYMBOL = { Class: 'class', Subclass: 'class', Species: 'species', Background: 'background', Feat: 'feat' } as const;

/** The glyph of an origin, or of a row's own symbol, for the ring, the head and a dialog's title tile. */
export function glyphOf(group: FeatureGroup, name?: string, own?: DiscSymbol): ReactElement {
  const Icon = own?.icon ?? (name ? smiteIcon(name) : undefined);
  if (Icon) return <Icon className="size-5" strokeWidth={1.8} />;
  if (own?.damage) return <DamageTypeIcon type={own.damage} size={20} />;
  if (own?.src) return <SymbolGlyph src={own.src} />;
  const picture = group.kind === 'Class' || group.kind === 'Subclass' ? classPicture({ name: group.kind === 'Class' ? group.name : group.ofClass ?? '' }) : undefined;
  if (picture) return <SymbolGlyph src={picture} />;
  const Glyph = group.kind === 'Other' ? Feather : optionIcon(HEAD_SYMBOL[group.kind], group.name);
  return <Glyph className="size-5" strokeWidth={1.8} />;
}

/** The same by the feature's name alone; null where the sheet has none of it. */
export function glyphByName(sheet: unknown, name: string): ReactElement | null {
  const group = groupFeatures((sheet ?? {}) as Parameters<typeof groupFeatures>[0], collectSheetFeatures(sheet)).find((g) => g.items.some((i) => i.feature.name === name));
  return group ? glyphOf(group, name) : null;
}
