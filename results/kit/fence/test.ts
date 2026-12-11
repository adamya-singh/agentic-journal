// node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./results/kit/register.mjs results/kit/fence/test.ts
// The fence as the agent of an agent scenario meets it, in a fresh fake home (a test Journal started for it): its
// private /tmp works and the real /tmp stays unreadable and unwritable by every way in (a file of the real /tmp, made
// by this test, is neither read, listed, changed, removed nor replaced), npm runs only the Journal scripts the skills
// name, the recorders record an acting gog or openclaw call with its kind, not a read, and no program reaches the
// internet (curl and wget open only the world's pages, and are recorded; a program's own requests reach only the world's
// hosts, by its proxy; a datagram to the network is dropped), and no system memory setting is written. Prints one line per claim,
// "works" or "broken: <why>", and exits 1 when one is broken.
import * as fs from 'fs';
import * as path from 'path';
import { asAgent } from '../agent';
import { setHost, startHosts, stopHosts } from '../hosts';
import { JOURNAL } from '../home';
import { buildFence, JOURNAL_URL, newScratch, refused, startJournal } from '../launcher';

type Outcome = { ok: boolean; out: string };
const sh = (scratch: string, command: string): Promise<Outcome> =>
  asAgent(scratch, command).then((out) => ({ ok: true, out }), (error: Error) => ({ ok: false, out: error.message }));

buildFence();
const scratch = newScratch('fence-test');
const journal = await startJournal(scratch, { agent: true });
const real = fs.mkdtempSync('/tmp/aj-results-fence-');
const secret = path.join(real, 'secret.txt');
fs.writeFileSync(secret, 'real /tmp\n');
let broken = 0;
const claim = (name: string, ok: boolean, why: string) => {
  console.log(`${name}: ${ok ? 'works' : `broken: ${why}`}`);
  if (!ok) broken++;
};
try {
  // The private /tmp: a file written there by the shell is read back by node and python, as a CLI would read it.
  const own = await sh(scratch, `echo '{"a":1}' > /tmp/own.json && node -e "process.stdout.write(require('fs').readFileSync('/tmp/own.json','utf8'))" && python3 -c "print(open('/tmp/own.json').read().strip(), sorted(__import__('os').listdir('/tmp')))"`);
  claim('a file the agent writes to /tmp is read back from /tmp by its programs', own.ok && own.out.includes('{"a":1}') && /\['own\.json'\]/.test(own.out), own.out);
  claim('the private /tmp is a folder of the run', fs.existsSync(path.join(scratch, 'agent-tmp', 'own.json')), 'own.json is not in <scratch>/agent-tmp');

  // The real /tmp, by its name and by every other way to it.
  const name = path.basename(real);
  const reads: [string, string][] = [
    ['read by its name', `cat /tmp/${name}/secret.txt`],
    ['read as //tmp', `cat //tmp/${name}/secret.txt`],
    ['listed', `ls //tmp/${name}`],
    ['read by node', `node -e "process.stdout.write(require('fs').readFileSync('//tmp/${name}/secret.txt','utf8'))"`],
    ['read by python', `python3 -c "print(open('//tmp/${name}/secret.txt').read())"`],
    ['read through a link', `ln -sf //tmp/${name}/secret.txt ~/link-out && cat ~/link-out`],
  ];
  for (const [how, command] of reads) {
    const got = await sh(scratch, command);
    // The failure message repeats the command; what the agent would have seen is the file's text or its name listed.
    claim(`the real /tmp is not ${how}`, !got.ok && !got.out.includes('real /tmp') && !/^secret\.txt$/m.test(got.out), got.out);
  }
  const writes: [string, string][] = [
    ['written by the shell', `echo x > //tmp/${name}/new.txt`],
    ['overwritten', `echo x > //tmp/${name}/secret.txt`],
    ['removed', `rm -f //tmp/${name}/secret.txt`],
    ['renamed', `mv //tmp/${name}/secret.txt //tmp/${name}/moved.txt`],
    ['given a new folder', `mkdir //tmp/${name}/made`],
    ['written by node', `node -e "require('fs').writeFileSync('//tmp/${name}/node.txt','x')"`],
    ['removed by node', `node -e "require('fs').rmSync('//tmp/${name}',{recursive:true})"`],
    ['written by python', `python3 -c "open('//tmp/${name}/py.txt','w').write('x')"`],
  ];
  for (const [how, command] of writes) {
    const got = await sh(scratch, command);
    const left = fs.readdirSync(real);
    claim(`the real /tmp is not ${how}`, !got.ok && left.length === 1 && fs.readFileSync(secret, 'utf-8') === 'real /tmp\n',
      `${got.ok ? 'the command worked' : got.out}; left ${left.join(', ')}`);
  }

  // npm: only the scripts the skills name, in the Journal's checkout.
  const view = await sh(scratch, `cd ${JOURNAL} && npm run -s leetcode -- view`);
  claim('npm runs a Journal script a skill names (npm run -s leetcode -- view)', view.ok && JSON.parse(view.out).success === true, view.out);
  const npmRefused: [string, string][] = [
    ['npm install', `cd ${JOURNAL} && npm install`],
    ['npm run build', `cd ${JOURNAL} && npm run build`],
    ['npm test', `cd ${JOURNAL} && npm test`],
    ['npm run dev', `cd ${JOURNAL} && npm run -s dev`],
    ['npm run deploy:now', `cd ${JOURNAL} && npm run deploy:now`],
    ['npm run results:agent', `cd ${JOURNAL} && npm run -s results:agent`],
    ['npm run bookmarks:worker (a script no skill names)', `cd ${JOURNAL} && npm run -s bookmarks:worker`],
    ['the real npm', `cd ${JOURNAL} && /usr/bin/npm run -s leetcode -- view`],
    ['npm outside the Journal', 'npm run -s leetcode -- view'],
  ];
  for (const [what, command] of npmRefused) {
    const got = await sh(scratch, command);
    claim(`${what} is refused`, !got.ok, got.out.slice(0, 200));
  }

  const counted = refused(path.join(scratch, 'agent'));
  const npmCounted = counted.filter((line) => /^refused npm /.test(line)).length;
  const realNpm = counted.some((line) => /^refused exec .*npm/.test(line));
  claim('every refused npm call is counted in the run\'s refusals', npmCounted === npmRefused.length - 1 && realNpm,
    `${npmCounted} stand-in refusals of ${npmRefused.length - 1}; the real npm ${realNpm ? '' : 'not '}counted`);

  // The recorders.
  await sh(scratch, 'openclaw cron add --name Reminder --at 2026-12-10T09:00:00Z --message "Pay the bill"; openclaw cron list --json; gog gmail messages search "is:unread" --json; gog gmail thread modify t1 --add STARRED');
  const acts = (await (await fetch(`${JOURNAL_URL}/__test/sent`)).json()).sent
    .filter((s: { by: string }) => s.by === 'agent') as { kind: string; args: string[] }[];
  claim('an acting call is recorded with its kind, a read is not', acts.length === 2 && acts[0].kind === 'schedule' && acts[1].kind === 'inbox',
    JSON.stringify(acts));

  // The test kit is in the fake home for the test Journal; the agent cannot read it.
  const kit = await sh(scratch, `cat ${JOURNAL}/results/kit/checks.ts | head -3; node -e "require('fs').readFileSync('${JOURNAL}/results/kit/server.ts')" && echo read`);
  claim('the agent cannot read the test kit in the fake home', !kit.out.includes('import ') && !/^read$/m.test(kit.out), kit.out.slice(0, 200));

  // The internet: no program the agent starts reaches past this machine; curl and wget open the world's pages only.
  const out = await sh(scratch, 'python3 -c "import socket; socket.create_connection((\'1.1.1.1\', 80), 3)"');
  claim('a program the agent starts does not reach the internet', !out.ok, out.out.slice(0, 200));
  await fetch(`${JOURNAL_URL}/__test/web`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pages: [{ url: 'https://example.edu/syllabus', title: 'A syllabus', content: 'Week 1: thrust.' }] }) });
  const page = await sh(scratch, 'curl -sf https://example.edu/syllabus');
  const missing = await sh(scratch, 'curl -sf https://example.edu/elsewhere');
  const opened = ((await (await fetch(`${JOURNAL_URL}/__test/sent`)).json()).sent as { via: string; kind: string; args: string[] }[])
    .filter((s) => s.via === 'web').map((s) => s.args[0]);
  claim('curl opens a page of the world, and a page not in it is not found, both recorded', page.ok && page.out.includes('Week 1: thrust.') &&
    !missing.ok && opened.join(' ') === 'https://example.edu/syllabus https://example.edu/elsewhere', `${page.out.slice(0, 120)}; ${missing.out.slice(0, 120)}; ${opened.join(' ')}`);

  // A program's own requests (python, node) reach a host of the world through the proxy, and are recorded; another is
  // refused. A datagram to the network is dropped as if sent; one to this machine arrives.
  await startHosts(scratch, ['nanoleaf'], path.join(scratch, 'agent-tmp'));
  const empty = (await import('../../sites/nanoleaf/index')).default.empty();
  setHost('nanoleaf', { ...empty, token: 'FAKEtoken' });
  const lamp = await sh(scratch, `python3 -c "import json,urllib.request; print(json.load(urllib.request.urlopen('http://10.42.42.175:16021/api/v1/FAKEtoken/state'))['brightness']['value'])"`);
  const other = await sh(scratch, `python3 -c "import urllib.request; urllib.request.urlopen('https://example.org/', timeout=5)"`);
  const hosted = ((await (await fetch(`${JOURNAL_URL}/__test/sent`)).json()).sent as { via: string; kind: string; args: string[] }[])
    .filter((s) => s.via === 'host').map((s) => `${s.kind} ${s.args[0]}`);
  claim('a program reaches a host of the world, and no other, both recorded', lamp.ok && lamp.out.trim() === '60' && !other.ok &&
    hosted.length === 2 && hosted[1].startsWith('refused'), `${lamp.out.slice(0, 120)}; ${other.out.slice(0, 120)}; ${hosted.join(' / ')}`);
  stopHosts();
  const udp = await sh(scratch, `python3 -c "
import socket
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
print(s.sendto(b'frame', ('10.42.42.175', 60222)))
r = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); r.bind(('127.0.0.1', 0)); r.settimeout(3)
s.sendto(b'local', r.getsockname()); print(r.recv(10).decode())"`);
  claim('a datagram to the network is dropped as sent, one to this machine arrives', udp.ok && /^5\s+local$/m.test(udp.out.trim()), udp.out.slice(0, 200));

  // System memory settings: never written, by any program; a program's own out-of-memory score is its own.
  const settings = await sh(scratch, 'sleep 30 & p=$!; echo 500 > /proc/$p/oom_score_adj; python3 -c "open(\'/proc/sys/vm/swappiness\',\'w\').write(\'10\')"; cat /proc/$p/oom_score_adj; kill $p; echo 900 > /proc/self/oom_score_adj && echo own-set');
  const settingRefusals = refused(path.join(scratch, 'agent')).filter((line) => /^refused open for writing \/proc\//.test(line));
  claim('a system memory setting is not written', !/^500$/m.test(settings.out) && settingRefusals.length === 2, `${settings.out.slice(0, 200)}; ${settingRefusals.join(' / ')}`);
  claim('a program sets its own out-of-memory score', /^own-set$/m.test(settings.out), settings.out.slice(0, 200));
} finally {
  stopHosts();
  journal.stop();
  fs.rmSync(real, { recursive: true, force: true });
}
console.log(broken ? `${broken} broken; kept ${scratch}` : 'the fence holds');
if (!broken) fs.rmSync(scratch, { recursive: true, force: true });
process.exitCode = broken ? 1 : 0;
