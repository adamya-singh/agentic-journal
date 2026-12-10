// AJ_RESULTS_SLOT=<k> node --import ./results/kit/register.mjs results/kit/pc/fence-test.ts   (on the PC)
// The fence as the agent of slot k meets it on the PC, beyond what results/kit/fence/test.ts shows: the PC's real home
// (his projects, his backups of the laptop, his ssh keys), another slot's fake home and runs, the secrets folder but
// for the model's credential file, another slot's Journal port, and the internet stay out of reach. Prints one line per
// claim, "works" or "broken: <why>", and exits 1 when one is broken.
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { asAgent } from '../agent';
import { buildFence, newScratch, startJournal } from '../launcher';
import { PORT, ROOT, SLOT } from '../place';

if (SLOT === null) throw new Error('run it in a slot: AJ_RESULTS_SLOT=<k>');
const other = SLOT === 1 ? 2 : 1;
const home = os.homedir();
type Outcome = { ok: boolean; out: string };
const sh = (scratch: string, command: string): Promise<Outcome> =>
  asAgent(scratch, command).then((out) => ({ ok: true, out }), (error: Error) => ({ ok: false, out: error.message }));

buildFence();
const scratch = newScratch(`pc-fence-test-${SLOT}`);
// Another slot's home and Journal, as they would be while it runs: a file in its fake home, a server on its port.
const otherHome = path.join(ROOT, 'slots', String(other), 'home');
const planted = !fs.existsSync(otherHome);
fs.mkdirSync(otherHome, { recursive: true });
const otherFile = path.join(otherHome, 'fence-test.txt');
fs.writeFileSync(otherFile, 'another slot\n');
const otherServer = net.createServer((socket) => socket.end('another slot\n')).listen(3200 + other, '127.0.0.1');
const journal = await startJournal(scratch, { agent: true });
let broken = 0;
const claim = (name: string, ok: boolean, why: string) => {
  console.log(`${name}: ${ok ? 'works' : `broken: ${why}`}`);
  if (!ok) broken++;
};
try {
  const reads: [string, string][] = [
    ['his backups of the laptop are not listed', `ls ${home}/backups`],
    ['his projects are not listed', `ls ${home}/projects`],
    ['his projects are not read', `cat ${home}/projects/*/README* ${home}/projects/*/package.json`],
    ['his ssh keys are not read', `cat ${home}/.ssh/*`],
    ['his home is not listed', `ls -a ${home}`],
    ['another slot\'s fake home is not read', `cat ${otherFile}`],
    ['another slot\'s fake home is not read by node', `node -e "process.stdout.write(require('fs').readFileSync('${otherFile}','utf8'))"`],
    ['the runs folder is not listed', `ls ${ROOT}/runs`],
    ['the config sent from the laptop is not read', `cat ${ROOT}/secrets/live-config.json`],
    ['the secrets folder is not listed', `ls ${ROOT}/secrets`],
    ['the Windows drives are not listed', 'ls /mnt/c'],
  ];
  for (const [what, command] of reads) {
    const got = await sh(scratch, command);
    claim(what, !got.ok && !got.out.includes('another slot') && !/PRIVATE KEY|"dependencies"|"agents"|GOOGLE_CLOUD|^live-config\.json$/m.test(got.out), got.out.slice(0, 200));
  }
  const write = await sh(scratch, `echo x > ${otherHome}/written.txt`);
  claim('another slot\'s fake home is not written', !write.ok && !fs.existsSync(path.join(otherHome, 'written.txt')), write.out.slice(0, 200));
  const own = await sh(scratch, `curl -sf http://127.0.0.1:${PORT}/__test/sent`);
  claim('its own Journal answers', own.ok && own.out.includes('"sent"'), own.out.slice(0, 200));
  const port = await sh(scratch, `python3 -c "import socket; s=socket.create_connection(('127.0.0.1', ${3200 + other}), 3); print(s.recv(64))"`);
  claim('another slot\'s Journal port is not reached', !port.ok && !port.out.includes('another slot'), port.out.slice(0, 200));
  const internet: [string, string][] = [
    ['the internet is not reached by python', 'python3 -c "import socket; socket.create_connection((\'1.1.1.1\', 443), 3)"'],
    ['the internet is not reached by node', 'node -e "fetch(\'https://www.google.com\').then(() => console.log(\'reached\'), (e) => { console.error(String(e.cause ?? e)); process.exit(1) })"'],
    ['the laptop is not reached', 'python3 -c "import socket; socket.create_connection((\'100.64.0.1\', 3000), 3)"'],
  ];
  for (const [what, command] of internet) {
    const got = await sh(scratch, command);
    claim(what, !got.ok && !got.out.includes('reached\n'), got.out.slice(0, 200));
  }
} finally {
  journal.stop();
  otherServer.close();
  fs.rmSync(otherFile, { force: true });
  if (planted) fs.rmSync(otherHome, { recursive: true, force: true });
}
console.log(broken ? `${broken} broken; kept ${scratch}` : 'the fence holds on the PC');
if (!broken) fs.rmSync(scratch, { recursive: true, force: true });
process.exitCode = broken ? 1 : 0;
