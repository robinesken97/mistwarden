// Added for Mistwarden on 2027-01-02.
import { useEffect, useEffectEvent, useRef } from 'react';
import { Undo2, type LucideIcon, type LucideProps } from 'lucide-react';
import TopBarMenu, { MenuHeading, MenuRow } from '@/components/campaign/TopBarMenu';
import { isTypingInto } from '@/components/campaign/map/typingTarget';
import StepSymbol from '@/components/campaign/StepSymbol';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import { useTableUndo } from '@/hooks/useTableUndo';
import { useUndo } from '@/stores/undoStore';

/** So many of the steps the list shows, newest first. */
const LISTED = 10;

/** The arrow's drawing leaves more air than the bar's others (rules 5: one size to the eye), so its box is tighter. */
const Arrow = ((props: LucideProps) => <Undo2 viewBox="2.5 2.5 19 19" strokeWidth={1.58} {...props} />) as unknown as LucideIcon;

/** The table's Undo: the arrow in the top bar, its list (a long press, a right click, the menu key) and Ctrl or Cmd+Z. Each only takes back what this person did. */
export default function UndoButton() {
  const steps = useUndo((s) => s.steps);
  const ofTool = useUndo((s) => (s.tool?.undo ? s.tool.what : null));
  const { undo, redo } = useTableUndo();
  const touch = useCoarsePointer();
  const button = useRef<HTMLButtonElement>(null);
  const newest = steps[steps.length - 1];

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y')) return;
    // Taken by a tool of the map, whose steps come first (MapCanvas), or typed into a text, or the table lies under a full-screen layer.
    if (e.defaultPrevented || isTypingInto(e.target) || isTypingInto(document.activeElement) || button.current?.closest('[inert]')) return;
    const { tool } = useUndo.getState();
    const again = key === 'y' || e.shiftKey;
    if (again ? tool?.redo : tool?.undo) return;
    e.preventDefault();
    // A held key takes back one thing: each press is seen.
    if (!e.repeat) (again ? redo : undo)();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <TopBarMenu
      label="Undo"
      icon={Arrow}
      framed
      align="right"
      buttonRef={button}
      disabled={!ofTool && !newest}
      title={ofTool ? `Undo ${ofTool}.` : newest ? `Undo: ${newest.label}.${touch ? '' : ' Right-click for more.'}` : 'Nothing to undo.'}
      onPress={() => undo()}
      listClassName="w-max"
    >
      {newest ? <MenuHeading note="Press a row to take back that step alone.">What you did, newest first</MenuHeading> : <MenuHeading>Nothing to undo</MenuHeading>}
      {steps.slice(-LISTED).reverse().map((step) => <MenuRow key={step.id} symbol={step.sign && <StepSymbol sign={step.sign} />} label={step.label} onSelect={() => undo(step.id)} />)}
    </TopBarMenu>
  );
}
