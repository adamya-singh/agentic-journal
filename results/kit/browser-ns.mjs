// node browser-ns.mjs '<json>': runs inside the test browser's network namespace (results/kit/browser.ts), whose only
// network is its own loopback. Carries Chrome's proxy port to the fake-site server's unix socket and Chrome's DevTools
// port out to a unix socket the runner relays, then runs Chrome and ends with it.
import { spawn } from 'node:child_process';
import net from 'node:net';

const { chrome, args, proxyPort, sitesSock, cdpPort, cdpSock } = JSON.parse(process.argv[2]);

/** Pipes every connection to the server into a new connection made by `connect`. */
function relay(connect) {
  return net.createServer((client) => {
    const upstream = connect();
    client.pipe(upstream).pipe(client);
    client.on('error', () => upstream.destroy());
    upstream.on('error', () => client.destroy());
  });
}

const listening = (server, ...where) => new Promise((resolve, reject) => server.once('error', reject).listen(...where, resolve));

await listening(relay(() => net.connect(sitesSock)), proxyPort, '127.0.0.1');
await listening(relay(() => net.connect(cdpPort, '127.0.0.1')), cdpSock);
const child = spawn(chrome, args, { stdio: ['ignore', 'inherit', 'inherit'] });
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => child.kill('SIGTERM'));
