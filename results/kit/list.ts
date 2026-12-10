// Reads results/list.md: `## Area` headings, each followed by lines `- \`area.name\` sentence`. A result's test is off
// when the line right under it is `  - disabled YYYY-MM-DD: why` (indented): its checks are not run or judged.
import * as fs from 'fs';
import * as path from 'path';

/** A result whose test is off: since that day, for that reason (results/list.md). */
export interface Disabled {
  /** YYYY-MM-DD */
  since: string;
  why: string;
}

export interface ListedResult {
  id: string;
  /** The part of the name before the dot ("media" in "media.youtube-sync"). */
  area: string;
  areaTitle: string;
  sentence: string;
  /** Its test is off: not run, not judged, counted on its own. */
  disabled?: Disabled;
}

export interface ListedArea {
  id: string;
  title: string;
  results: ListedResult[];
}

const RESULT_LINE = /^- `([a-z]+)\.([a-z0-9-]+)` (\S.*)$/;
const DISABLED_LINE = /^ {2,}- disabled (\d{4}-\d{2}-\d{2}): (\S.*)$/;

/** A real day, YYYY-MM-DD. */
const isDay = (day: string) => {
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day;
};

export function readList(): ListedArea[] {
  const file = path.join(process.cwd(), 'results', 'list.md');
  const areas: ListedArea[] = [];
  const seen = new Set<string>();
  /** The result on the line just before, while the next line may still disable it. */
  let last: ListedResult | undefined;
  fs.readFileSync(file, 'utf-8').split('\n').forEach((line, index) => {
    const under = last;
    last = undefined;
    if (line.startsWith('## ')) {
      areas.push({ id: '', title: line.slice(3).trim(), results: [] });
      return;
    }
    // An indented item: only a disabled line, and only right under a result.
    if (/^\s+-(\s|$)/.test(line)) {
      const off = line.match(DISABLED_LINE);
      if (!off || !isDay(off[1])) {
        throw new Error(`results/list.md line ${index + 1} is not "  - disabled YYYY-MM-DD: why" (an indented line only switches a test off)`);
      }
      if (!under) throw new Error(`results/list.md line ${index + 1} disables a test but is not directly under a result's line`);
      under.disabled = { since: off[1], why: off[2].trim() };
      return;
    }
    if (!line.startsWith('- ')) return;
    const match = line.match(RESULT_LINE);
    const area = areas[areas.length - 1];
    if (!match || !area) throw new Error(`results/list.md line ${index + 1} is not "- \`area.name\` sentence" under an area`);
    const id = `${match[1]}.${match[2]}`;
    if (seen.has(id)) throw new Error(`results/list.md names ${id} twice`);
    seen.add(id);
    area.id ||= match[1];
    if (area.id !== match[1]) throw new Error(`results/list.md puts ${id} under ${area.title}, whose names start ${area.id}.`);
    last = { id, area: match[1], areaTitle: area.title, sentence: match[3].trim() };
    area.results.push(last);
  });
  return areas;
}

/** The results whose test is off, by name. */
export function disabledResults(areas: ListedArea[] = readList()): Map<string, Disabled> {
  return new Map(areas.flatMap((area) => area.results.flatMap((result) => (result.disabled ? [[result.id, result.disabled] as const] : []))));
}

/** What a runner prints for a result whose test is off, in place of works or broken: "area.name: disabled (why)". */
export const disabledLine = (id: string, why: string) => `${id}: disabled (${why})`;
