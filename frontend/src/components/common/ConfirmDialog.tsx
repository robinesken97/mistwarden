// ============================================
// ConfirmDialog — accessible replacement for window.confirm()
// Confirmation dialog with destructive/warning/info variants, rendered on
// the shared <Modal> primitive (overlay layer so it stacks above other
// modals). Public API unchanged from the original hand-rolled version.
// ============================================

import { useCallback } from 'react';
import { AlertTriangle, AlertCircle, HelpCircle } from 'lucide-react';
import { Button, Modal, type ButtonVariant } from '@/components/ui';

export type ConfirmVariant = 'danger' | 'warning' | 'info';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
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
const VARIANT_CONFIG: Record<ConfirmVariant, {
  icon: React.ReactNode;
  iconBg: string;
  button: ButtonVariant;
  confirmClass?: string;
}> = {
  danger: {
    icon: <AlertTriangle className="w-6 h-6 text-danger-ink" aria-hidden="true" />,
    iconBg: 'bg-danger/10',
    button: 'danger',
  },
  warning: {
    icon: <AlertCircle className="w-6 h-6 text-accent-ink" aria-hidden="true" />,
    iconBg: 'bg-warm-amber/10',
    button: 'primary',
  },
  info: {
    icon: <HelpCircle className="w-6 h-6 text-brand-ink" aria-hidden="true" />,
    iconBg: 'bg-brand/10',
    button: 'primary',
    confirmClass: 'bg-brand! hover:bg-brand-hover! text-brand-text! focus:ring-brand!',
  },
};

export default function ConfirmDialog({
  isOpen,
  title,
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

  const { icon, iconBg, button, confirmClass } = VARIANT_CONFIG[variant];

  return (
    <Modal
      open={isOpen}
      onClose={handleCancel}
      title={title}
      size="sm"
      layer="overlay"
      closeDisabled={isLoading}
      // The two buttons share the footer's line, so the row is flush at both edges.
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={handleCancel}
            disabled={isLoading}
            className="flex-1"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={button}
            onClick={onConfirm}
            loading={isLoading}
            className={confirmClass ? `flex-1 ${confirmClass}` : 'flex-1'}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex items-start gap-u16">
        <div className={`p-2.5 rounded-full ${iconBg} shrink-0`} aria-hidden="true">
          {icon}
        </div>
        {/* pt-u12 centres the message's first 20 px line on the 44 px icon. */}
        <div className="min-w-0 pt-u12 space-y-u12">
          <p className="text-sm text-ink-secondary">{message}</p>
          {children}
        </div>
      </div>
    </Modal>
  );
}
