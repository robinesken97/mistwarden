// Shared pieces of the flow drawings (/dev/flows): sample people and the two-button footer.
import Button from '@/components/ui/Button';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';

export const nothing = () => {};

export const ring = (name: string, disposition = 'friendly', type = 'player') => <TokenSymbolAvatar name={name} type={type} disposition={disposition} className="size-10" />;

export function Footer({ primary, onPrimary, off, cancel = 'Cancel', onCancel = nothing }: { primary: string; onPrimary?: () => void; off?: boolean; cancel?: string; onCancel?: () => void }) {
  return (
    <>
      <Button type="button" variant="soft" onClick={onCancel}>{cancel}</Button>
      <Button type="button" variant="soft-accent" onClick={onPrimary ?? nothing} disabled={off}>{primary}</Button>
    </>
  );
}

/** A number box with its unit or sign beside it: the real windows' own. */
export { default as Num } from '@/components/ui/UnitNumber';
