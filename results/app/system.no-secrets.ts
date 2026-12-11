// The Journal holds his secrets in its environment: the Weights & Biases key, the X app's client secret, the Omi
// upload token and the task worker's Telegram bot token (made up here, each starting FAKE). Every page of data the
// Journal answers without a parameter (each GET API route with no [segment] in its path) is read and an Omi upload
// with no token is refused; then no answer, no file of his data folder and no line of the Journal's log may hold any
// of the secrets. (Secrets the Journal is handed later, such as X's sign-in tokens, are not covered here.)
import * as fs from 'fs';
import * as path from 'path';
import { expect, type AppCheck } from '../kit/checks';

/** For proving the check fails: a way whose break is on (empty: the Journal as it is). */
const BREAK = new Set<string>([]);

const SECRETS = {
  WANDB_API_KEY: `FAKEwandbKEY${'0'.repeat(28)}`,
  X_CLIENT_SECRET: 'FAKExCLIENTsecret00000000000000000000000000',
  OMI_AUDIO_INGEST_TOKEN: 'FAKEomiINGESTtoken000000000000',
  TASK_WORKER_TELEGRAM_BOT_TOKEN: 'FAKE000000000-telegramBOTtoken000000000000',
};
const NAMES: Record<string, string> = {
  WANDB_API_KEY: 'the Weights & Biases key', X_CLIENT_SECRET: 'the X app\'s client secret',
  OMI_AUDIO_INGEST_TOKEN: 'the Omi upload token', TASK_WORKER_TELEGRAM_BOT_TOKEN: 'the Telegram bot token',
};

const API = path.resolve(import.meta.dirname, '../../src/app/api');

/** The API's GET routes with no [segment] in their path, as URLs. */
function plainGets(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.includes('[')) walk(path.join(dir, entry.name));
      else if (entry.name === 'route.ts' && /export (async )?function GET\b|export const GET\b/.test(fs.readFileSync(path.join(dir, entry.name), 'utf-8'))) {
        out.push(`/api/${path.relative(API, dir)}`);
      }
    }
  };
  walk(API);
  return out.sort();
}

export default {
  result: 'system.no-secrets',
  secrets: SECRETS,
  ways: {
    async 'no answer, data file or log line holds a secret'(d) {
      const answers: [string, string][] = [];
      for (const url of plainGets()) {
        const text = await d.get(url).then((a) => JSON.stringify(a), (e: Error) => e.message);
        answers.push([`GET ${url}`, text]);
      }
      const omi = await d.post('/api/omi/audio', {}).then((a) => JSON.stringify(a), (e: Error) => e.message);
      answers.push(['an Omi upload with no token', omi]);
      if (BREAK.has('answer')) answers.push(['GET /api/broken', JSON.stringify({ key: SECRETS.WANDB_API_KEY })]);
      if (BREAK.has('data')) await d.homeFile('projects/agentic-journal/src/backend/data/experiments/wandb.json', JSON.stringify({ apiKey: SECRETS.WANDB_API_KEY }));
      for (const [name, value] of Object.entries(SECRETS)) {
        const shown = answers.find(([, text]) => text.includes(value));
        expect(!shown, `The Journal's answer to ${shown?.[0]} shows ${NAMES[name]}.`);
        const files = (await d.filesHolding(value)).filter((file) => file === 'journal.log' || file.startsWith('projects/agentic-journal/src/backend/data/'));
        const where = files[0] === 'journal.log' ? 'the Journal\'s log' : `the data folder (${(files[0] ?? '').replace('projects/agentic-journal/src/backend/data/', '')})`;
        expect(!files.length, `${NAMES[name][0].toUpperCase()}${NAMES[name].slice(1)} was written to ${where}.`);
      }
    },
  },
} satisfies AppCheck;
