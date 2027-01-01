import { cn } from '@/utils/cn';
import { spellSymbol } from '@/utils/libraryRowContent';

/** A school's library symbol, as a select's option shows it. */
export const schoolIcon = (school: string, closed?: boolean) => school ? <span aria-hidden="true" className={cn('shrink-0 bg-current', closed ? 'size-3.5' : 'size-4')} style={{ maskImage: `url("${spellSymbol(school).src}")`, WebkitMaskImage: `url("${spellSymbol(school).src}")`, maskSize: 'contain', WebkitMaskSize: 'contain' }} /> : null;
