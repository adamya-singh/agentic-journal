'use client';
import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CloseIcon } from './CloseIcon';
import { LAYER_CLASS, keepForToast } from './layer';

/**
 * The one side panel (a title, or "How it is tuned"): 420px from the right edge, full width on
 * a phone. Radix gives the focus trap, Esc, scrim click and body scroll lock; the panel itself
 * scrolls. `label` names the dialog for screen readers; the body shows its own heading.
 */
export function SidePanel({
  open,
  label,
  onClose,
  children,
}: {
  open: boolean;
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <div className={LAYER_CLASS}>
          <Dialog.Overlay className="scrim" />
          <Dialog.Content
            className="side"
            aria-modal="true"
            aria-describedby={undefined}
            onInteractOutside={keepForToast}
          >
            <Dialog.Title className="vh">{label}</Dialog.Title>
            <Dialog.Close className="x" aria-label="Close">
              <CloseIcon />
            </Dialog.Close>
            {children}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
