// Added for Mistwarden on 2026-12-25.
// ============================================
// The sign-in pages' frame: the lantern over one card headed like a dialog,
// a lead line, fields and full-width buttons (sketches nacht/skizzen/seiten,
// anmelden*). The setup wizard and the pages that say something went wrong
// stand in it too.
// ============================================

import type { ReactNode } from 'react';
import { CircleCheckBig, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import { PASSWORD_REQUIREMENTS } from '@/utils/validation';
import { Hint } from '@/components/ui/Block';
import { Input, type InputProps } from '@/components/ui/Input';
import { DIALOG_HEAD_LINE, DialogHeading } from '@/components/ui/Modal';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { Lantern } from './MistwardenArt';

/** A card's content; its first part stands 16 px under the head's line, every other one brings its own air. */
export const AUTH_BODY = 'flex flex-col [&>:first-child]:mt-4!';
export const AUTH_LINK = 'inline-flex min-h-11 items-center rounded-ui px-2 text-sm font-semibold whitespace-nowrap text-brand-ink hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand';
/** The full-width button of a card (with Button's soft variants). */
export const AUTH_BUTTON = 'mt-4 w-full disabled:bg-fill! disabled:text-ink-muted! disabled:opacity-100!';
/** A way on that is a link, drawn as the card's primary button. */
export const AUTH_LINK_BUTTON = 'mt-4 flex h-11 w-full items-center justify-center rounded-[10px] bg-accent px-4 text-sm pointer-coarse:text-base font-semibold text-accent-text hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

/** The links under a card's button; as the card's last part their tap area reaches into its padding. */
export function AuthLinks({ children }: { children: ReactNode }) {
  return <div className="-mt-px flex flex-col items-center last:-mb-[17px]">{children}</div>;
}

/** A sentence in the card: muted, in full ink for a notice, in the danger colour for a refusal. */
export function AuthLead({ children, tone = 'muted', role, id, className }: { children: ReactNode; tone?: 'muted' | 'ink' | 'bad'; role?: 'status' | 'alert'; id?: string; className?: string }) {
  return <Hint id={id} role={role} className={cn('mt-4', tone === 'ink' && 'text-ink', tone === 'bad' && 'text-danger-ink', className)}>{children}</Hint>;
}

/** What a new password needs, ticked off as it is typed; named by the field's aria-describedby. */
export function PasswordRequirements({ password }: { password: string }) {
  if (!password) return null;
  return (
    <ul id="password-requirements" aria-label="Password requirements" className="flex flex-col gap-3">
      {PASSWORD_REQUIREMENTS.map(({ test, label }) => {
        const met = test(password);
        return (
          <li key={label} className={cn('flex items-center gap-1.5 text-sm', met ? 'text-ink' : 'text-ink-muted')}>
            <CircleCheckBig aria-hidden="true" className={cn('size-4.5 shrink-0', met ? 'text-brand-ink' : 'opacity-35')} />
            <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Label, input and, under it, what `children` explain or what is wrong with the value. */
export function AuthField({ id, label, error, errorId = `${id}-error`, describedBy, children, className, inputClassName, ...input }: Omit<InputProps, 'id' | 'className' | 'invalid'> & {
  id: string; label: string; error?: string; errorId?: string; describedBy?: string; children?: ReactNode; className?: string; inputClassName?: string;
}) {
  return (
    <div className={cn('mt-6 flex flex-col gap-3', className)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        aria-invalid={!!error}
        aria-describedby={cn(error && errorId, describedBy) || undefined}
        className={cn('h-11 rounded-[10px]! border-ink/20! bg-canvas! px-3! py-0! text-base aria-invalid:border-danger-ink!', inputClassName)}
        {...input}
      />
      {children}
      {error && <Hint id={errorId} role="alert" className="text-danger-ink">{error}</Hint>}
    </div>
  );
}

/** The page: lantern and name, then the card. Without a `title` the card has no head and the big name is the page's heading (the start page). */
export default function AuthPage({ icon, title, subtitle, foot, children }: { icon?: LucideIcon; title?: string; subtitle?: string; foot?: ReactNode; children: ReactNode }) {
  const Name = title ? 'div' : 'h1';
  return (
    <div className={cn('flex min-h-page flex-col items-center justify-center py-6 sm:px-4',
      // On a phone the words stand on the scene: canvas behind them, and a card's links at the foot keep a veil of it.
      title ? 'max-sm:bg-[linear-gradient(transparent_20%,var(--color-canvas)_32%,var(--color-canvas)_64%,color-mix(in_srgb,var(--color-canvas)_70%,transparent)_80%)]'
        : 'max-sm:bg-[linear-gradient(transparent_20%,var(--color-canvas)_32%,var(--color-canvas)_64%,transparent_80%)]')}>
      <main id="main-content" className="flex w-full flex-col items-center sm:w-104">
        <div className="flex flex-col items-center gap-3">
          <Lantern className="-my-1.25 size-14" />
          <Name className={cn('font-body font-semibold uppercase tracking-[0.14em]', title ? 'mb-10 text-xs leading-5 text-ink-secondary' : 'mb-6 text-[2rem] leading-10 text-ink')}>Mistwarden</Name>
        </div>
        <section className="w-full rounded-2xl bg-surface p-4 shadow-2xl ring-1 ring-float-edge max-sm:rounded-none max-sm:bg-transparent max-sm:shadow-none max-sm:ring-0 forced-colors:border">
          {title && <div className={DIALOG_HEAD_LINE}><DialogHeading as="h1" icon={icon} title={title} subtitle={subtitle} /></div>}
          {children}
        </section>
        {foot}
      </main>
    </div>
  );
}
