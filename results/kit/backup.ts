// The Journal's backup on the PC, as the live check of system.backup reads it. The PC (WSL, `ssh win11`) pulls the
// data folder every hour into ~/backups/agentic-journal-data and writes one status line per run
// (~/backups/agentic-journal-data.status: "<ISO time> OK: ..."); nothing on the laptop shows it. Live checks are
// synchronous and never wait, so the results tick (results/kit/tick.ts) reads the PC first, at most once an hour,
// without blocking the server: the status line, and whether the PC's copy holds a file of the data folder that changed
// in the last day (the newest file changed more than two hours ago: size and time as here). Read-only on the
// PC. The reading is kept in the data folder (results/backup-pc.json); the check reads only that.
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { DAY_MS, HOUR_MS } from './words';

export const BACKUP_READING = 'results/backup-pc.json';
const HOST = process.env.AJ_BACKUP_PC ?? 'win11';
const MIRROR = '~/backups/agentic-journal-data';

export interface BackupReading {
  /** When the PC was last asked, and when it last answered. */
  attemptAt: string;
  readAt?: string;
  /** The last status line it gave, and the time of the last OK one. */
  status?: string;
  lastOkAt?: string;
  /** A file of the data folder that changed in the last day, as here and as the PC's copy holds it (null: missing). */
  probe?: { name: string; size: number; mtime: number; copy: { size: number; mtime: number } | null };
  /** Why the last attempt failed. */
  error?: string;
}

/**
 * The newest file of the data folder (two levels deep, its own results folder left out) changed between a day and two
 * hours ago: the hourly pull had time to copy it.
 */
function probeFile(dataDir: string, now: number): { name: string; size: number; mtime: number } | null {
  let best: { name: string; size: number; mtime: number } | null = null;
  const look = (rel: string, depth: number) => {
    for (const entry of fs.readdirSync(path.join(dataDir, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (!/^[\w.-]+$/.test(entry.name) || name === 'results') continue;
      if (entry.isDirectory() && depth < 2) look(name, depth + 1);
      if (!entry.isFile()) continue;
      const stat = fs.statSync(path.join(dataDir, name));
      const mtime = Math.floor(stat.mtimeMs / 1000);
      if (mtime * 1000 > now - 2 * HOUR_MS || mtime * 1000 < now - DAY_MS + HOUR_MS) continue;
      if (!best || mtime > best.mtime) best = { name, size: stat.size, mtime };
    }
  };
  look('', 1);
  return best;
}

/** Reads the PC's backup (at most once an hour) into the data folder's reading. Never throws. */
export async function refreshBackupReading(dataDir: string, now = new Date(), host = HOST): Promise<void> {
  const file = path.join(dataDir, BACKUP_READING);
  let prev: BackupReading | null = null;
  try {
    prev = JSON.parse(fs.readFileSync(file, 'utf-8')) as BackupReading;
  } catch {}
  if (prev && now.getTime() - Date.parse(prev.attemptAt) < 55 * 60_000) return;
  const next: BackupReading = { ...prev, attemptAt: now.toISOString() };
  try {
    const probe = probeFile(dataDir, now.getTime());
    const script = `cat ${MIRROR}.status | tail -n 1; echo ---; ${probe ? `stat -c '%s %Y' ${MIRROR}/${probe.name} 2>/dev/null || echo missing` : 'echo none'}`;
    const { stdout } = await promisify(execFile)('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, script], { timeout: 30_000 });
    const [status, copied] = stdout.split('\n---\n').map((part) => part.trim());
    if (!status) throw new Error('the PC has no backup status line');
    next.status = status;
    next.readAt = now.toISOString();
    next.error = undefined;
    const ok = /^(\S+) OK\b/.exec(status);
    if (ok && !Number.isNaN(Date.parse(ok[1]))) next.lastOkAt = new Date(ok[1]).toISOString();
    const stat = /^(\d+) (\d+)$/.exec(copied ?? '');
    next.probe = probe ? { ...probe, copy: stat ? { size: Number(stat[1]), mtime: Number(stat[2]) } : null } : undefined;
  } catch (error) {
    next.error = (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 200);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
}
