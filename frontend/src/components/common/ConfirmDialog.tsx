// ============================================
// ConfirmDialog — accessible replacement for window.confirm()
// Confirmation dialog with destructive/warning/info variants, rendered on
// the shared <Modal> primitive (overlay layer so it stacks above other
// modals). Public API unchanged from the original hand-rolled version.
// ============================================

import { useCallback } from 'react';
import { AlertTriangle, AlertCircle, HelpCircle, type LucideIcon } from 'lucide-react';
import { Button, Modal, type ButtonVariant } from '@/components/ui';

export type ConfirmVariant = 'danger' | 'warning' | 'info';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  /** The icon in the title's tile; the variant's own by default (danger: a warning triangle). */
  icon?: LucideIcon;
  message: string;
  /** Label for the confirm action button (default: "Confirm") */
  confirmLabel?: string;
  /** Label for the cancel button (default: "Cancel") */
  cancelLabel?: string;
  /** Visual style of the confirm button (default: "danger") */
  variant?: ConfirmVariant;
  /** Show spinner and disable buttons while action is in progress */
  isLoading?: boolean;
  /**
   * Anything the decision needs beyond the message, such as an option the
   * confirm should carry. Sits under the message, inside the dialog body.
   */
  children?: React.ReactNode;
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
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  isLoading = false,
  children,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const handleCancel = useCallback(() => {
    if (!isLoading) onCancel();
  }, [isLoading, onCancel]);

  const { icon: variantIcon, ink, button, confirmClass } = VARIANT_CONFIG[variant];

  return (
    <Modal
      open={isOpen}
      onClose={handleCancel}
      title={title}
      icon={icon ?? variantIcon}
      iconInk={ink}
      size="sm"
      layer="overlay"
      closeDisabled={isLoading}
      // Laid out by the footer's rule (DIALOG_ACTIONS): Cancel, then the confirm at the right.
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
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
            className={confirmClass}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-u12">
        {/* First line trimmed to its capitals, so the 16 px under the head's line are ink to ink (Safari 17 has no text-box: the 5 px of leading come off by margin). */}
        <p className="text-sm text-ink-secondary [text-box:trim-start_cap_alphabetic] not-supports-[text-box:trim-start_cap_alphabetic]:-mt-[.3125rem]">{message}</p>
        {children}
      </div>
    </Modal>
  );
}
