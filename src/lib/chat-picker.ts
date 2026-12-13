// How the list of chats in a workspace is laid out: the ones he pinned on top, in the order he pinned them, then
// the rest by day (Today, Yesterday, then each earlier day), most recent first within a day.
// Pure: the panel and the tests share it.

export interface PickerRow { id: string; at: string; pinnedAt?: string | null }
export interface PickerGroup<T extends PickerRow> { key: string; label: string; rows: T[] }

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** "Today", "Yesterday", "Mon, Dec 8" (with the year when it is not this year's). */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Earlier';
  if (dayKey(d) === dayKey(now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(yesterday)) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

export function pickerGroups<T extends PickerRow>(rows: T[], now = new Date()): PickerGroup<T>[] {
  const pinned = rows.filter((r) => r.pinnedAt).sort((a, b) => a.pinnedAt!.localeCompare(b.pinnedAt!));
  const rest = rows.filter((r) => !r.pinnedAt).sort((a, b) => b.at.localeCompare(a.at));
  const groups: PickerGroup<T>[] = pinned.length ? [{ key: 'pinned', label: 'Pinned', rows: pinned }] : [];
  for (const row of rest) {
    const d = new Date(row.at);
    const key = Number.isNaN(d.getTime()) ? 'earlier' : dayKey(d);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.rows.push(row);
    else groups.push({ key, label: dayLabel(row.at, now), rows: [row] });
  }
  return groups;
}
