// Reads results/list.md: `## Area` headings, each followed by lines `- \`area.name\` sentence`.
import * as fs from 'fs';
import * as path from 'path';

export interface ListedResult {
  id: string;
  /** The part of the name before the dot ("media" in "media.youtube-sync"). */
  area: string;
  areaTitle: string;
  sentence: string;
}

export interface ListedArea {
  id: string;
  title: string;
  results: ListedResult[];
}

const RESULT_LINE = /^- `([a-z]+)\.([a-z0-9-]+)` (\S.*)$/;

export function readList(): ListedArea[] {
  const file = path.join(process.cwd(), 'results', 'list.md');
  const areas: ListedArea[] = [];
  const seen = new Set<string>();
  fs.readFileSync(file, 'utf-8').split('\n').forEach((line, index) => {
    if (line.startsWith('## ')) {
      areas.push({ id: '', title: line.slice(3).trim(), results: [] });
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
    area.results.push({ id, area: match[1], areaTitle: area.title, sentence: match[3].trim() });
  });
  return areas;
}
