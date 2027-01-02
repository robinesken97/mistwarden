// ============================================
// ConfirmDialog — accessible replacement for window.confirm()
// Confirmation dialog with destructive/warning/info variants, rendered on
// the shared <Modal> primitive (overlay layer so it stacks above other
// modals). Public API unchanged from the original hand-rolled version.
// ============================================

import { useCallback, type ComponentProps } from 'react';
import { AlertTriangle, AlertCircle, HelpCircle, Trash2, type LucideIcon } from 'lucide-react';
import { Button, Modal, type ButtonVariant } from '@/components/ui';
import { ListBody } from '@/components/common/ChangeList';
import SheetRow from '@/components/sheet/SheetRow';
import { cn } from '@/utils/cn';

export type ConfirmVariant = 'danger' | 'warning' | 'info' | 'quiet' | 'unsaved';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  /** The icon in the title's tile; the variant's own by default (danger: a warning triangle). */
  icon?: LucideIcon;
  /** The head's second line: what the question is about. */
  subtitle?: string;
  message: string;
  /** Label for the confirm action button (default: "Confirm") */
  confirmLabel?: string;
  /** Label for the cancel button (default: "Cancel") */
  cancelLabel?: string;
  /**
   * Visual style of the confirm button (default: "danger"). "quiet" is the log sketch's question (leiste-neu 5e): a lilac
   * trash tile, two soft buttons, the word red, and a two-line title centred on the tile. "unsaved" is UnsavedDialog's.
   */
  variant?: ConfirmVariant;
  /** Show spinner and disable buttons while action is in progress */
  isLoading?: boolean;
  /** The confirm is off until the choice the dialog asks for is made. */
  confirmDisabled?: boolean;
  /**
   * Anything the decision needs beyond the message, such as an option the
   * confirm should carry. Sits under the message, inside the dialog body.
   */
  children?: React.ReactNode;
  /** The dialog lists what happens: `message` is its lead line, `children` the groups (common/ChangeList), which scroll above the buttons. */
  list?: boolean;
  /** Why the confirm was refused, over the buttons. */
  problem?: string | null;
  /** The ONE thing a delete question is about: its row is the only place that names it, under the lead sentence, with no group head and no second title line. */
  thing?: ComponentProps<typeof SheetRow>;
  onConfirm: () => void;
  onCancel: () => void;
}

// The confirm is a <Button>: danger is its danger look, warning its primary
// (the accent fill); info keeps the brand fill, which no Button variant has,
// set over the primary's with ! so it wins whatever the stylesheet order.
// The variant's icon is the title's TitleTile (Modal's icon, the one look of every large title, Robin 18.12.), in the variant's ink on the shared tile fill.
const VARIANT_CONFIG: Record<ConfirmVariant, {
  icon: LucideIcon;
  ink: string;
  button: ButtonVariant;
  confirmClass?: string;
}> = {
  danger: {
    icon: AlertTriangle,
    ink: 'text-danger-ink',
    button: 'danger',
  },
  warning: {
    icon: AlertCircle,
    ink: 'text-warning-ink',
    button: 'primary',
  },
  quiet: {
    icon: Trash2,
    ink: 'text-brand-ink',
    button: 'soft',
    confirmClass: 'text-danger-ink!',
  },
  unsaved: {
    icon: AlertTriangle,
    ink: 'text-warning-ink',
    button: 'soft',
    confirmClass: 'text-danger-ink!',
  },
  info: {
    icon: HelpCircle,
    ink: 'text-brand-ink',
    button: 'primary',
    confirmClass: 'bg-brand! hover:bg-brand-hover! text-brand-text! focus:ring-brand!',
  },
};

export default function ConfirmDialog({
  isOpen,
  title,
  icon,
  subtitle,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  isLoading = false,
  confirmDisabled,
  children,
  list: grouped,
  thing,
  problem,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const handleCancel = useCallback(() => {
    if (!isLoading) onCancel();
  }, [isLoading, onCancel]);

  const list = grouped || !!thing;

  const { icon: variantIcon, ink, button, confirmClass } = VARIANT_CONFIG[variant];

  return (
    <Modal
      open={isOpen}
      onClose={handleCancel}
      title={title}
      icon={icon ?? variantIcon}
      subtitle={subtitle}
      iconInk={ink}
      titleCentred={variant === 'quiet'}
      size="sm"
      layer="overlay"
      closeDisabled={isLoading}
      fitContent={list}
      phoneSheet={list}
      // Laid out by the footer's rule (DIALOG_ACTIONS): Cancel, then the confirm at the right.
      footer={
        <>
          <Button
            type="button"
            variant={variant === 'quiet' ? 'soft' : variant === 'unsaved' ? 'primary' : 'secondary'}
            onClick={handleCancel}
            disabled={isLoading}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={button}
            onClick={onConfirm}
            loading={isLoading}
            disabled={confirmDisabled}
            // The variant's own fill would cover the grey of an off button.
            className={confirmDisabled ? undefined : confirmClass}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {list ? <ListBody lead={message} problem={problem}>{thing && <ul className="mt-3"><li data-row-item=""><SheetRow {...thing} /></li></ul>}{children}</ListBody> : (
      <div className="space-y-u12">
        {/* First line trimmed to its capitals, so the 16 px under the head's line are ink to ink (Safari 17 has no text-box: the 5 px of leading come off by margin). */}
        {/* The quiet question's is muted and trimmed at both ends, as its sketch has it. */}
        <p className={cn('text-sm', variant === 'quiet'
          ? 'text-ink-muted [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:-my-[.3125rem]'
          : 'text-ink-secondary [text-box:trim-start_cap_alphabetic] not-supports-[text-box:trim-start_cap_alphabetic]:-mt-[.3125rem]')}>{message}</p>
        {children}
        {problem && <p role="alert" className="text-sm text-danger-ink">{problem}</p>}
      </div>
      )}
    </Modal>
  );
}

/**
 * The one question before unsaved work is lost: staying is the primary button, losing it is said in the danger ink. A caller words it
 * itself only where something other than a window with changes goes (a page, a draft, the editing alone).
 */
export function UnsavedDialog({
  title = 'Close without saving?',
  message = 'Your changes will be lost.',
  confirmLabel = 'Discard',
  cancelLabel = 'Keep editing',
  ...rest
}: Pick<ConfirmDialogProps, 'isOpen' | 'onConfirm' | 'onCancel'> & Partial<Pick<ConfirmDialogProps, 'title' | 'message' | 'confirmLabel' | 'cancelLabel'>>) {
  return <ConfirmDialog {...rest} variant="unsaved" title={title} message={message} confirmLabel={confirmLabel} cancelLabel={cancelLabel} />;
}
