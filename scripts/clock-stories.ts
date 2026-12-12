#!/usr/bin/env node
// The stories under the phone clock, from the command line: OpenClaw writes them here (skill agentic-journal-clock-stories)
// and the clock shows one at a time, five minutes each. Reads and writes go straight to the Journal's files, so this
// works while the web server is down.
//   node scripts/clock-stories.ts list [--all]               (the stories on the clock; --all: every story of the last 7 days)
//   node scripts/clock-stories.ts validate --file s.json [--add]  (checks each story and its pictures; writes nothing; data.valid)
//   node scripts/clock-stories.ts set --file s.json          (replaces the stories on the clock with these 1..12; all or nothing)
//   node scripts/clock-stories.ts add --file s.json          (adds these after the ones on the clock; all or nothing)
//   node scripts/clock-stories.ts retire --id ID             (takes one story off the clock)
// The file is a JSON array of stories (or one story). A story's `image` (and a rundown item's) is a local file path, an
// https:// address or a stored picture's name (a relative path is from the working directory); the Journal keeps its own copy.
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

// OpenClaw runs this from its own workspace, and the data dir otherwise follows the working directory.
process.env.BACKEND_DATA_DIR ||= path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'backend', 'data');
register('./test-alias-loader.mjs', import.meta.url);
const store = await import('../src/lib/clock-stories/store.ts');

const [command = 'help', ...args] = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const flag = (name: string) => args.includes(`--${name}`);
const out = (data: unknown) => console.log(JSON.stringify({ success: true, data }, null, 2));
const readStoryFile = (): unknown[] => {
  const file = opt('file');
  if (!file) throw new Error(`${command} needs --file path/to/stories.json (an array of stories).`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} could not be read as JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  return Array.isArray(parsed) ? parsed : [parsed];
};

try {
  if (command === 'list') {
    if (flag('all')) out({ stories: store.recentStories() });
    else out({ stories: store.activeStories() });
  } else if (command === 'validate') {
    const result = await store.validateStories(readStoryFile(), flag('add') ? 'add' : 'set');
    out(result);
  } else if (command === 'set') {
    const { retired, added } = await store.setStories(readStoryFile());
    out({ retired, added: added.map((s) => s.id), stories: added });
  } else if (command === 'add') {
    const { added } = await store.addStories(readStoryFile());
    out({ added: added.map((s) => s.id), stories: added });
  } else if (command === 'retire') {
    const id = opt('id');
    if (!id) throw new Error('retire needs --id <story id>.');
    out({ retired: store.retireStory(id) });
  } else {
    const lines = fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1);
    console.log(lines.slice(0, lines.findIndex((l) => !l.startsWith('//'))).join('\n'));
  }
} catch (e) {
  console.error(JSON.stringify({ success: false, error: e instanceof Error ? e.message : String(e) }));
  process.exit(1);
}
