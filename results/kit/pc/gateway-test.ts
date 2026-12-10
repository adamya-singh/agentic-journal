// [AJ_RESULTS_SLOT=<k>] node --import ./results/kit/register.mjs results/kit/pc/gateway-test.ts   (on the PC, or the laptop)
// The test agent's gateway (results/kit/gateway.ts) as an agent scenario starts it: a send through it lands in the
// recorder as the agent's, with its buttons; the agent reaches it, but not the live gateway's port (18789, refused by
// the fence, not merely closed); the gateway itself reaches neither the internet (Telegram's real Bot API included) nor
// the live gateway; and neither the gateway's config nor the agent's carries the live gateway's token or the live
// bot's. Prints one line per claim, "works" or "broken: <why>", and exits 1 when one is broken.
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { agentConfig, asAgent } from '../agent';
import { GATEWAY_PORT, sendThroughGateway, startGateway, withGateway } from '../gateway';
import { SANDBOX } from '../home';
import { buildFence, FENCE_SO, JOURNAL_URL, newScratch, startJournal } from '../launcher';
import { LIVE_CONFIG, NODE, withNode } from '../place';

const LIVE_GATEWAY_PORT = 18789;
let broken = 0;
const claim = (name: string, ok: boolean, why: string) => {
  console.log(`${name}: ${ok ? 'works' : `broken: ${why}`}`);
  if (!ok) broken++;
};
const tryConnect = (host: string, port: number) => `python3 -c "import socket; socket.create_connection(('${host}', ${port}), 5); print('reached')"`;

buildFence();
const scratch = newScratch('gateway-test');
const journal = await startJournal(scratch, { agent: true });
let gateway: { stop(): number } | null = null;
try {
  gateway = await startGateway(scratch);
  await sendThroughGateway('6420450714', 'Approve the draft?', [[['Approve', 'compass:approve:x']], [['Later', 'compass:later:x']]]);
  const sent = (await (await fetch(`${JOURNAL_URL}/__test/sent`)).json()).sent as { by: string; via: string; args: string[]; buttons?: { text: string; data?: string }[][] }[];
  const message = sent.find((s) => s.by === 'agent' && s.via === 'telegram');
  claim('a send through the gateway lands in the recorder as the agent\'s, with its buttons',
    !!message && message.args[1] === 'Approve the draft?' && JSON.stringify(message.buttons) === JSON.stringify([[{ text: 'Approve', data: 'compass:approve:x' }], [{ text: 'Later', data: 'compass:later:x' }]]),
    JSON.stringify(sent.filter((s) => s.via === 'telegram')));

  const connect = (port: number) => asAgent(scratch, tryConnect('127.0.0.1', port)).then((out) => out.trim(), (error: Error) => `failed: ${error.message}`);
  const own = await connect(GATEWAY_PORT);
  claim('the agent reaches its own gateway', own === 'reached', own.slice(0, 200));
  const live = await connect(LIVE_GATEWAY_PORT);
  const agentLog = fs.readFileSync(path.join(scratch, 'agent', 'fence.log'), 'utf-8');
  claim('the agent does not reach the live gateway\'s port, and the fence is what refuses it',
    live !== 'reached' && new RegExp(`127\\.0\\.0\\.1 port=${LIVE_GATEWAY_PORT}\\b`).test(agentLog), `${live.slice(0, 160)} / fence: ${agentLog.slice(0, 160)}`);

  // The gateway's own fence, as it runs under it: a program started with its settings.
  const env = ['PATH=' + withNode('/usr/bin:/bin'), `HOME=${SANDBOX}/gateway`, `LD_PRELOAD=${FENCE_SO}`, `EVALNET_ALLOW_PORTS=${new URL(JOURNAL_URL).port}`,
    'EVALNET_LOCAL_ONLY=1', `EVALNET_LOG=${scratch}/gateway/probe-fence.log`, 'EVALFS_DENY=/home:/tmp:/mnt:/media', `EVALFS_ALLOW=${SANDBOX}/gateway:${scratch}/gateway`];
  const fromGateway = async (code: string) => promisify(execFile)('env', ['-i', ...env, NODE, '-e', code], { cwd: `${SANDBOX}/gateway` })
    .then(({ stdout }) => stdout, (error: { stdout?: string; stderr?: string }) => `${error.stdout ?? ''}${error.stderr ?? ''}`);
  const telegram = await fromGateway("fetch('https://api.telegram.org/').then(() => console.log('reached'), (e) => console.log(String(e.cause ?? e)))");
  claim('the gateway\'s fence keeps it from Telegram\'s real Bot API', telegram.trim() !== 'reached', telegram.slice(0, 200));
  const liveFromGateway = await fromGateway(`require('net').connect(${LIVE_GATEWAY_PORT}, '127.0.0.1').on('connect', () => { console.log('reached'); process.exit(0); }).on('error', (e) => { console.log(e.code); process.exit(0); })`);
  const gatewayLog = fs.readFileSync(path.join(scratch, 'gateway', 'probe-fence.log'), 'utf-8');
  claim('the gateway does not reach the live gateway\'s port, and the fence is what refuses it',
    liveFromGateway.trim() !== 'reached' && new RegExp(`port=${LIVE_GATEWAY_PORT}\\b`).test(gatewayLog), `${liveFromGateway.slice(0, 120)} / fence: ${gatewayLog.slice(0, 160)}`);

  // The live secrets, where this machine has them (the laptop's whole config; the PC is sent a part without them).
  const liveConfig = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8'));
  const secrets = [liveConfig.gateway?.auth?.token, liveConfig.channels?.telegram?.botToken].filter((value): value is string => typeof value === 'string' && value.length > 8);
  const configs = [fs.readFileSync(`${SANDBOX}/gateway/.openclaw/openclaw.json`, 'utf-8'), JSON.stringify(withGateway(agentConfig(liveConfig)))];
  claim(`neither config carries a live secret (${secrets.length} of them on this machine)`, configs.every((text) => secrets.every((secret) => !text.includes(secret))), 'a live secret is in a config');
  claim('the agent\'s config names the slot\'s gateway, not the live one', withGateway(agentConfig(liveConfig)).gateway?.port === GATEWAY_PORT && GATEWAY_PORT !== LIVE_GATEWAY_PORT, String(GATEWAY_PORT));
} catch (error) {
  claim('the gateway starts and takes a send', false, error instanceof Error ? error.message : String(error));
} finally {
  console.log(`(gateway peak ${gateway?.stop() ?? 0} MB)`);
  journal.stop();
}
console.log(broken ? `${broken} broken; kept ${scratch}` : 'the gateway holds');
if (!broken) fs.rmSync(scratch, { recursive: true, force: true });
process.exitCode = broken ? 1 : 0;
