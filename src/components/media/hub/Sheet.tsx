'use client';
import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CloseIcon } from './CloseIcon';
import { LAYER_CLASS, keepForToast } from './layer';

/**
 * A rare tool over the page (YouTube keep-or-skip, taste card, services, files): centred, 640px
 * (960px when `size="wide"`), a bottom sheet on a phone. Radix gives the focus trap, Esc, scrim click
 * and body scroll lock; the sheet itself scrolls. `label` names the dialog for screen readers.
 */
export function Sheet({
  open,
  label,
  onClose,
  size,
  children,
}: {
  open: boolean;
  label: string;
  onClose: () => void;
  size?: 'wide';
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <div className={LAYER_CLASS}>
          <Dialog.Overlay className="scrim" />
          <Dialog.Content
            className={size === 'wide' ? 'sheet wide' : 'sheet'}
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
