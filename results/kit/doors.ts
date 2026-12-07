// The doors of a test Journal (results/kit/checks.ts): its HTTP API, the skills' CLIs run in the fake home under the
// fence, "five minutes pass" and the messages that tried to leave.
import { execFile } from 'child_process';
import * as http from 'http';
import { promisify } from 'util';
import type { Answer, Doors } from './checks';
import { SANDBOX, WORKSPACE } from './home';
import { fenceEnv, JOURNAL_URL, type Journal } from './launcher';
import { localDate } from './words';

const run = promisify(execFile);

/** One request to the Journal. Plain http, not fetch: fetch gives up after 5 minutes, and an agent turn takes longer. */
async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Answer> {
  // A FormData body goes as a file upload does from a page or a CLI; anything else as JSON.
  const form = body instanceof FormData ? new Response(body) : null;
  const sent = form ? Buffer.from(await form.arrayBuffer()) : body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    // A page's POST carries its origin, as a browser sends it; same-origin routes refuse one without.
    const headers = body === undefined ? {} : { 'content-type': form?.headers.get('content-type') ?? 'application/json', origin: JOURNAL_URL };
    const request = http.request(`${JOURNAL_URL}${path}`, { method, headers }, (response) => {
      let text = '';
      response.setEncoding('utf-8').on('data', (chunk: string) => { text += chunk; }).on('end', () => {
        let answer: Answer = null;
        try {
          answer = JSON.parse(text);
        } catch {}
        const status = response.statusCode ?? 0;
        if (status < 200 || status > 299 || answer?.success === false) {
          reject(new Error(`${method} ${path}: answered ${status} (${answer?.error ?? 'no JSON'})`));
        } else resolve(answer);
      });
    });
    request.on('error', (error) => reject(new Error(`${method} ${path}: ${error.message}`)));
    request.end(sent);
  });
}

export function doors(journal: Journal): Doors {
  /** One CLI command as the agent runs it: python3 <workspace>/skills/<skill>/scripts/<script>, from the fake home. */
  async function cliRun(skill: string, script: string, args: string[]): Promise<Answer> {
    const env = ['PATH=/usr/bin:/bin', `HOME=${SANDBOX}`, `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
      'LANG=C.UTF-8', 'PYTHONDONTWRITEBYTECODE=1', ...fenceEnv(journal.scratch)];
    const command = `${skill} ${script} ${args.join(' ')}`;
    try {
      const { stdout } = await run('env', ['-i', ...env, 'python3', `${WORKSPACE}/skills/${skill}/scripts/${script}`, ...args], { cwd: SANDBOX });
      return JSON.parse(stdout);
    } catch (error) {
      // The CLI exits 1 with { ok: false, errors: [...] } on stdout; anything else shows on stderr.
      const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
      let reason = stderr.trim() || (error as Error).message;
      try {
        reason = JSON.parse(stdout).errors.join('; ');
      } catch {}
      throw new Error(`${command}: ${reason}`);
    }
  }
  return {
    get: (path) => call('GET', path),
    post: (path, body) => call('POST', path, body),
    async cli(skill, script, ...args) {
      await cliRun(skill, script, args);
      return cliRun(skill, script, [...args, '--apply']);
    },
    async fiveMinutesPass() {
      await call('POST', '/__test/five-minutes-pass');
    },
    sent: async () => (await call('GET', '/__test/sent')).sent,
    today: (offsetDays = 0) => localDate(new Date(), offsetDays),
  };
}
