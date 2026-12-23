// Added for Mistwarden on 2026-12-23.
/** The spell's own symbol in a ring, as the library's disc picks it: for the dev page's sample rows. */

import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { spellSymbol } from '@/utils/libraryRowContent';

export default function Ring({ name }: { name: string }) {
  const { icon: Icon, src, damage } = spellSymbol({ name });
  if (Icon) return <Icon aria-hidden="true" />;
  if (damage) return <DamageTypeIcon type={damage} size={20} />;
  return src ? <span aria-hidden="true" className="size-5 bg-current" style={{ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")`, maskSize: 'contain', WebkitMaskSize: 'contain' }} /> : null;
}
