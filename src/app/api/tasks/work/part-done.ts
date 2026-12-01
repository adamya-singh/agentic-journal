// Tasks whose own part is finished and that only wait on someone outside now. Their dates have passed, but
// nothing is left for Adamya to do, so the Horizon, the late check and the brief do not call them overdue.
import { readTaskWorkFile } from './store';

/** Ids of tasks OpenClaw recorded as waiting with `partDone`. Empty when the file cannot be read. */
export function waitingOnlyIds(): Set<string> {
  try {
    const ids = new Set<string>();
    for (const [id, record] of Object.entries(readTaskWorkFile().records)) {
      if (record?.status === 'waiting' && record.waiting?.partDone === true) ids.add(id);
    }
    return ids;
  } catch {
    return new Set();
  }
}
