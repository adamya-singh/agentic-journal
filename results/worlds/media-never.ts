// Worlds for Unwind's Never list: his taste card's Never rules, read and changed as the taste page changes them
// (POST /api/media/unwind/taste), and what Unwind shows him.
import type { Doors } from '../kit/checks';
import { shown } from './media';

type Never = { name: string; channels: string[]; keywords: string[]; on: boolean };

/** He adds a Never rule on his taste card, keeping the rules he has. */
export async function addsNever(d: Doors, rule: Never) {
  const card = (await d.post('/api/media/unwind/taste', {})).data as { never: Never[] };
  await d.post('/api/media/unwind/taste', { never: [...card.never, rule] });
}

/** Every id Unwind shows him: its clip queue, the clips on the Unwind page and tonight's picks. */
export async function inUnwind(d: Doors): Promise<string[]> {
  const view = (await d.get('/api/media/unwind')).data as { clips: { id: string }[]; tonight: Record<string, unknown> };
  return [...await shown(d, 'taste'), ...view.clips.map((c) => c.id), JSON.stringify(view.tonight)];
}
