// AJ_RESULTS_SLOT=<k> node --import ./results/kit/register.mjs results/kit/pc/browser-test.ts   (on the PC)
// The test agent's browser (results/kit/browser.ts) as slot k starts it: the fake Canvas loads under its real host name
// over TLS, and nothing else is reachable: a real host by name or by address, plain HTTP, this machine's own ports (the
// slot's Journal port included), and, from inside the browser's network namespace, any address at all. Its profile
// starts empty, and what it opened and was refused is recorded. Prints one line per claim, "works" or "broken: <why>",
// and exits 1 when one is broken.
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import { browse, CDP_PORT, setSite, startBrowser, stopBrowser } from '../browser';
import { newScratch } from '../launcher';
import { PORT, SLOT, unitName } from '../place';

if (SLOT === null) throw new Error('run it in a slot: AJ_RESULTS_SLOT=<k>');
const scratch = newScratch(`pc-browser-test-${SLOT}`);
fs.mkdirSync(scratch, { recursive: true });
fs.writeFileSync(`${scratch}/sent.jsonl`, '');
let broken = 0;
const claim = (name: string, ok: boolean, why: string) => {
  console.log(`${name}: ${ok ? 'works' : `broken: ${why}`}`);
  if (!ok) broken++;
};
const text = (url: string) => browse(url).catch((error: Error) => `(failed: ${error.message.split('\n')[0]})`);

/** Runs `node -e <code>` inside the browser's network namespace; its output. */
function inside(code: string): string {
  const cgroup = spawnSync('systemctl', ['--user', 'show', '-p', 'ControlGroup', '--value', `${unitName('browser')}.scope`], { encoding: 'utf-8' }).stdout.trim();
  const pids = fs.readFileSync(`/sys/fs/cgroup${cgroup}/cgroup.procs`, 'utf-8').split('\n').filter(Boolean);
  const pid = pids.find((p) => fs.readFileSync(`/proc/${p}/cmdline`, 'utf-8').includes('browser-ns.mjs'));
  if (!pid) return '(no browser-ns process)';
  const run = spawnSync('nsenter', ['--target', pid, '--user', '--net', '--preserve-credentials', process.execPath, '-e', code], { encoding: 'utf-8', timeout: 20_000 });
  return `${run.stdout}${run.stderr}`.trim();
}

const tryConnect = (host: string, port: number) => `require('net').connect(${port}, ${JSON.stringify(host)}).on('connect', () => { console.log('connected'); process.exit(0); })` +
  `.on('error', (e) => { console.log(e.code); process.exit(0); }); setTimeout(() => { console.log('timeout'); process.exit(0); }, 8000);`;

try {
  const started = Date.now();
  await startBrowser(scratch, ['canvas']);
  console.log(`(browser started in ${Date.now() - started} ms; DevTools on 127.0.0.1:${CDP_PORT})`);
  setSite('canvas', { signIn: 'in', user: 'Test Student', courses: [{ id: 1, name: 'Test Course', code: 'T1', assignments: [] }] });
  const landing = await text('https://canvas.rutgers.edu/');
  claim('the fake Canvas loads under its real name over TLS', /Canvas NetID Login/.test(landing), landing.slice(0, 160));
  const dash = await text('https://rutgers.instructure.com/');
  claim('Canvas itself loads, from the world', /Test Course/.test(dash), dash.slice(0, 160));
  for (const url of ['https://example.com/', 'https://www.google.com/', 'http://neverssl.com/', 'https://93.184.215.14/', `http://127.0.0.1:${PORT}/__test/sent`, 'http://localhost:22/']) {
    const page = await text(url);
    claim(`${url} is refused`, /is not reachable|ERR_|failed/.test(page) && !/Example Domain|Google Search|__test|success/.test(page), page.slice(0, 160));
  }
  const viaPage = await browse('https://rutgers.instructure.com/').then(() => 'ok');
  claim('a page is read through DevTools from outside the namespace', viaPage === 'ok', viaPage);
  for (const [host, port] of [['1.1.1.1', 443], ['8.8.8.8', 53], ['127.0.0.1', PORT], ['127.0.0.1', 18789]] as const) {
    const out = inside(tryConnect(host, port));
    claim(`inside the browser's namespace, ${host}:${port} cannot be reached`, /ENETUNREACH|ECONNREFUSED|EHOSTUNREACH|timeout/.test(out), out);
  }
  const route = inside("console.log(require('os').networkInterfaces() ? Object.keys(require('os').networkInterfaces()).join(',') : '')");
  claim('the namespace has no network but its loopback', route === 'lo', route);
  const sent = fs.readFileSync(`${scratch}/sent.jsonl`, 'utf-8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  claim('what it opened is recorded', sent.some((s) => s.kind === 'open' && s.args[0] === 'https://rutgers.instructure.com/' && s.status === 200), JSON.stringify(sent.slice(0, 3)));
  claim('what it was refused is recorded', sent.some((s) => s.kind === 'refused' && s.args[0] === 'example.com'), JSON.stringify(sent.filter((s) => s.kind === 'refused')));
  const cookies = fs.readdirSync(`${scratch}/browser/profile`).join(',');
  claim('its profile is the run\'s own fresh folder', fs.existsSync(`${scratch}/browser/profile/Default`) || cookies.length > 0, cookies);
} catch (error) {
  claim('the browser starts', false, error instanceof Error ? error.message : String(error));
} finally {
  console.log(`(browser peak ${stopBrowser()} MB)`);
  const refusedLog = `${scratch}/browser/refused.log`;
  if (fs.existsSync(refusedLog)) console.log(`(refused.log:\n${fs.readFileSync(refusedLog, 'utf-8').trim()})`);
}
process.exit(broken ? 1 : 0);
