'use client';
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './CloseIcon';
import { useMediaHub } from './context';
import { LAYER_CLASS } from './layer';

/** One line at the bottom of the screen, above any panel or sheet. Goes by itself. */
export function HubToast() {
  const { toast, dismissToast, reload, report } = useMediaHub();
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(dismissToast, toast.undo ? 8_000 : 5_000);
    return () => clearTimeout(t);
  }, [toast, dismissToast]);
  if (!toast || typeof document === 'undefined') return null;
  const undo = toast.undo;
  return createPortal(
    <div className={LAYER_CLASS}>
      <div className="toast" role="status" aria-live="polite">
        <span>{toast.text}</span>
        <span className="acts">
          {undo && (
            <button
              type="button"
              className="tx"
              onClick={async () => {
                dismissToast();
                try {
                  await undo();
                } catch (e) {
                  report(e, 'Undo did not work.');
                }
                await reload();
              }}
            >
              Undo
            </button>
          )}
          <button type="button" className="x" aria-label="Dismiss" onClick={dismissToast}>
            <CloseIcon />
          </button>
        </span>
      </div>
    </div>,
    document.body,
  );
}
