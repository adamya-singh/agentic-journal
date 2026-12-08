import { missionSerif } from '@/components/mission/fonts';

/**
 * Classes for anything portalled out of the Mission root (panel, sheet, toast): the `md` tokens
 * and classes, Tailwind's `dark` variant, and the serif. `.md.md-layer` is `display:contents`,
 * so it draws no panel of its own.
 */
export const LAYER_CLASS = `md md-layer dark ${missionSerif.variable}`;

/**
 * For a dialog's `onInteractOutside`: pressing the toast (its Undo) is not a press outside, so it
 * leaves the panel, sheet or Theater open.
 */
export function keepForToast(e: { target: EventTarget | null; preventDefault: () => void }) {
  if (e.target instanceof Element && e.target.closest('.toast')) e.preventDefault();
}
