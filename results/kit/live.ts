// Runs every live check against the real system. Checks only read, and are synchronous. A check that throws reads
// "unknown" and says the check failed, so a broken check never looks like a broken result and never stops the others.
// The check of a result whose test is off (disabled in results/list.md) is not read.
import * as fs from 'fs';
import * as path from 'path';
import { checks } from '../live/index';
import { disabledResults, readList, type ListedArea } from './list';
import type { CronJob, LiveCheck, LiveContext, LiveReading } from './types';
import { clip } from './words';

/** `crons` is OpenClaw's recurring jobs, or null when the gateway could not list them. */
export function liveContext(dataDir: string, crons: CronJob[] | null, now: Date): LiveContext {
  const all = () => {
    if (!crons) throw new Error("Could not read OpenClaw's scheduled jobs.");
    return crons;
  };
  const text = (relPath: string) => {
    try {
      return fs.readFileSync(path.join(dataDir, relPath), 'utf-8');
    } catch {
      return null;
    }
  };
  return {
    now,
    text,
    json<T>(relPath: string): T | null {
      const raw = text(relPath);
      try {
        return raw === null ? null : (JSON.parse(raw) as T);
      } catch {
        return null;
      }
    },
    list(relDir) {
      const dir = path.join(dataDir, relDir);
      try {
        return fs.readdirSync(dir).map((name) => ({ name, modifiedAt: fs.statSync(path.join(dir, name)).mtime.toISOString() }));
      } catch {
        return [];
      }
    },
    crons: all,
    cron(nameOrKey) {
      const matches = all().filter((job) => job.name === nameOrKey || job.declarationKey === nameOrKey);
      return matches.find((job) => job.enabled) ?? matches[0] ?? null;
    },
  };
}

/** Throws when a check names a result the list does not have, or two checks name the same one. */
function assertChecksMatchList(areas: ListedArea[]): void {
  const listed = new Set(areas.flatMap((area) => area.results.map((result) => result.id)));
  const seen = new Set<string>();
  for (const check of checks) {
    if (!listed.has(check.result)) throw new Error(`A live check names ${check.result}, which is not in results/list.md.`);
    if (seen.has(check.result)) throw new Error(`Two live checks name ${check.result}.`);
    seen.add(check.result);
  }
}

function runOne(check: LiveCheck, ctx: LiveContext): LiveReading | null {
  try {
    const reading = check.check(ctx);
    return reading && { ...reading, detail: clip(reading.detail) };
  } catch (error) {
    return { state: 'unknown', detail: clip(`The check failed: ${error instanceof Error ? error.message : String(error)}`) };
  }
}

/** Every live check's reading, by result name. A check with nothing to judge yet, or whose test is off, has none. */
export function runLiveChecks(ctx: LiveContext): Record<string, LiveReading> {
  const areas = readList();
  assertChecksMatchList(areas);
  const off = disabledResults(areas);
  return Object.fromEntries(checks.filter((check) => !off.has(check.result)).flatMap((check) => {
    const reading = runOne(check, ctx);
    return reading ? [[check.result, reading]] : [];
  }));
}
