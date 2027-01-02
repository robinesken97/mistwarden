// Added for Mistwarden on 2027-01-02, out of the encounter's strip.
// ============================================
// TableStrip: what the table tells the DM in one small banner at the top of the map, with what to do about it: an encounter in sight
// (EncounterCards), creatures near, an attack before a fight and a broken night (BeforeFightStrips). Under the top cards and beside
// the tool rail, as wide as its words: the map and the rail stay where they are.
// ============================================

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { PromptHead, type PromptAction } from '@/components/ui/PromptCard';
import { RowText } from '@/components/ui/Row';
import { cardMotion, useMotionRef } from '@/components/ui/slideAway';
import { TABLE_CARD } from '@/constants/layout';
import { isPhoneLayout, useTableLayout } from '@/contexts/LayoutContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import { cn } from '@/utils/cn';

/** The letters a lead's first line surely holds on the narrowest phone: above it every phone takes the short words, so that all say the same. */
const PHONE_LEAD = 32;

export interface TableStripProps {
  /** Its name, and its title where a phone's open panel folds it. */
  title: string;
  icon: LucideIcon;
  /** The first line, in full or in its shorter words. */
  lead: (short: boolean) => ReactNode;
  /** Whether it has shorter words. */
  shorter?: boolean;
  /** The lead in plain words, as long as it is in full. */
  said: string;
  /** What stands under it, the fullest first: it takes the first that has the room. */
  notes: readonly string[];
  /** Words a note gives up before it takes a second line beside the buttons: that line would often hold nothing else. */
  spare?: string;
  /** `title`: what it does, as its tooltip. `label`: its word where it is not "Dismiss". */
  dismiss: { title: string; onClick: () => void; label?: string };
  busy?: boolean;
  /** Opens the card that says the same, from the folded line. */
  onOpen: () => void;
  /** The main action last. */
  actions: readonly PromptAction[];
}

export default function TableStrip({ title, icon, lead, shorter = false, said, notes, spare, dismiss, busy = false, onOpen, actions }: TableStripProps) {
  const phone = isPhoneLayout(useTableLayout());
  const cover = useTableChrome((st) => st.mapCover);
  const rail = useTableChrome((st) => st.rail);
  // Under a toast in its place and a phone's video, as the notices stand; those and an open stat block begin below it (stripRoom).
  const above = useTableChrome((st) => st.toastRoom + st.videoRoom);
  // A phone's open panel would cut it: then it is the one line its card is too.
  const folded = useTableChrome((st) => st.sheetUp) && phone;
  const self = useRef<HTMLElement>(null);
  const moved = useMotionRef(cardMotion.above, self);
  // Three lines at most, the lead's with them: names that wrap are counted, then words that do not fit give way to shorter ones. Measured anew for other words or another width.
  const [room, setRoom] = useState(0);
  const key = [room, cover.left, cover.right, rail, phone, said, notes[0]].join('|');
  const fresh = { key, step: 0, short: shorter && phone && said.length > PHONE_LEAD };
  const [tight, setTight] = useState(fresh);
  const { step, short } = tight.key === key ? tight : fresh;
  useLayoutEffect(() => {
    // jsdom measures nothing: NaN, so the fullest words stay.
    const lines = (at: string) => { const el = self.current?.querySelector<HTMLElement>(at); return el ? Math.ceil(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)) : 0; };
    const first = lines('.row-title'), under = lines('.row-line');
    if (first > 1 && shorter && !short) setTight({ key, step, short: true });
    else if (step < notes.length - 1 && (first + under > 3 || (!phone && under > 1 && !!spare && notes[step].includes(spare)))) setTight({ key, step: step + 1, short });
  }, [key, step, short, shorter, folded, phone, notes, spare]);
  useLayoutEffect(() => {
    const el = self.current;
    if (!el) return;
    const measure = () => { useTableChrome.setState({ stripRoom: el.offsetHeight + 8 }); setRoom(el.parentElement!.clientWidth); };
    measure();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    watch?.observe(el.parentElement!);
    return () => { watch?.disconnect(); useTableChrome.setState({ stripRoom: 0 }); };
  }, []);
  // Three on a phone have no room for the full inset at 360: what is left over widens them again.
  const crowded = phone && actions.length > 2;
  const button = cn('min-h-10 pointer-coarse:min-h-11 py-0! rounded-xl! text-sm', crowded ? 'px-2!' : 'px-4!');
  return (
    <section ref={moved} data-table-card="" aria-label={title} style={{ top: cover.top + above + 8, left: cover.left + 8, right: cover.right + rail + (rail ? 16 : 8) }}
      className={cn(TABLE_CARD, 'absolute z-[31] mx-auto p-4 text-pretty', !folded && 'flex w-fit flex-wrap items-center gap-4')}>
      {folded ? <PromptHead icon={icon} title={title} lead={lead(false)} name={title} folded onOpen={onOpen} /> : <>
        <div className="min-w-0 flex-1">
          <RowText title={<span className={cn('font-semibold text-ink', phone && 'block pr-7')}>{lead(short)}</span>} line={notes[step]} />
        </div>
        <div className={cn('flex gap-2', phone && 'order-last grid basis-full grid-flow-col', phone && (crowded ? 'auto-cols-auto' : 'auto-cols-fr'))}>
          {!phone && <Button variant="soft" className={button} title={dismiss.title} disabled={busy} onClick={dismiss.onClick}>{dismiss.label ?? 'Dismiss'}</Button>}
          {actions.map((a) => <Button key={a.label} variant={a.soft ? 'soft' : 'soft-accent'} className={button} title={a.title} disabled={busy || a.disabled} loading={a.loading} onClick={a.onClick}>{a.label}</Button>)}
        </div>
        {/* Its middle on the title's first line; the note runs its full width under it. */}
        {phone && <IconButton icon={X} size="box" ghost label={dismiss.label ?? 'Dismiss'} title={dismiss.title} disabled={busy} onClick={dismiss.onClick} className="absolute! top-0 right-0.5" />}
      </>}
    </section>
  );
}
