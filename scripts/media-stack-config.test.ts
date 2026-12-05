import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The media stack's safety rules live in its compose files. These checks read them as text with
// a small line-based reader (no YAML parser is a direct dependency, and vpn.yml uses `!reset`),
// and each check is a function over text so it is also run once against a deliberately bad copy.

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const compose = read('ops/media-stack/compose.yml');
const vpn = read('ops/media-stack/vpn.yml');
const hardware = read('ops/media-stack/hardware.yml');
const lock = read('ops/media-stack/images.lock');
const installer = read('scripts/install-media-stack.sh');

// ---- a minimal reader for the block-style YAML these files use ----
interface Entry {
  inline: string;
  body: string[];
}
const indentOf = (line: string) => line.length - line.trimStart().length;
const meaningful = (line: string) => line.trim() !== '' && !line.trim().startsWith('#');

// The keys at the shallowest indent of `lines`, each with its inline value and deeper lines.
function entries(lines: string[]): Map<string, Entry> {
  const out = new Map<string, Entry>();
  const kept = lines.filter(meaningful);
  if (!kept.length) return out;
  const level = Math.min(...kept.map(indentOf));
  let current: Entry | undefined;
  for (const line of kept) {
    if (indentOf(line) === level) {
      const m = line.trim().match(/^([\w.-]+|<<):(?:\s+(.*))?$/);
      current = m ? { inline: (m[2] ?? '').trim(), body: [] } : undefined;
      if (m && current) out.set(m[1], current);
    } else if (current && indentOf(line) > level) current.body.push(line);
  }
  return out;
}
const unquote = (s: string) => s.trim().replace(/^(['"])(.*)\1$/, '$2');
// A flow list on one line: ['a', 'b'] or [a, b].
function flowList(inline: string): string[] {
  const m = inline.match(/^\[(.*)\]$/);
  if (!m) return [];
  return m[1]
    .split(',')
    .map(unquote)
    .filter((s) => s !== '');
}
// A block list's items, each as the lines of that item with its "- " turned into spaces.
function blockItems(body: string[]): string[][] {
  const kept = body.filter(meaningful);
  if (!kept.length) return [];
  const level = Math.min(...kept.map(indentOf));
  const items: string[][] = [];
  for (const line of kept) {
    if (indentOf(line) === level && line.trim().startsWith('- '))
      items.push([' '.repeat(level + 2) + line.trim().slice(2)]);
    else items.at(-1)?.push(line);
  }
  return items;
}
// A list value written either way: a flow list on the key's line or a block list under it.
function listOf(entry: Entry | undefined): string[] {
  if (!entry) return [];
  if (entry.inline) return flowList(entry.inline);
  return blockItems(entry.body).map((item) => unquote(item.join('\n')));
}
function topLevel(text: string, key: string) {
  return entries(text.split('\n')).get(key);
}
function servicesOf(text: string): Map<string, Map<string, Entry>> {
  const services = new Map<string, Map<string, Entry>>();
  for (const [name, entry] of entries(topLevel(text, 'services')?.body ?? []))
    services.set(name, entries(entry.body));
  return services;
}

// ---- 1. published ports bind loopback ----
function portEntries(text: string): string[] {
  return [...servicesOf(text).values()].flatMap((service) => {
    const ports = service.get('ports');
    if (!ports || /^!reset\b/.test(ports.inline)) return [];
    return listOf(ports);
  });
}
function nonLoopbackPorts(text: string): string[] {
  return portEntries(text).filter((p) => !p.startsWith('127.0.0.1:'));
}

test('every published media-stack port binds loopback only', () => {
  assert.ok(portEntries(compose).length >= 5, 'the compose file publishes its service ports');
  assert.deepEqual(nonLoopbackPorts(compose), []);
  assert.deepEqual(nonLoopbackPorts(vpn), []);
  const bad = compose.replace("ports: ['127.0.0.1:8989:8989']", "ports: ['8989:8989']");
  assert.deepEqual(nonLoopbackPorts(bad), ['8989:8989']);
  const badBlock = 'services:\n  x:\n    ports:\n      - "0.0.0.0:1:1"\n      - 127.0.0.1:2:2\n';
  assert.deepEqual(nonLoopbackPorts(badBlock), ['0.0.0.0:1:1']);
});

// ---- 2. images are pinned by digest ----
function lockProblems(lockText: string, composeTexts: string[]): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  for (const line of lockText.split('\n').filter((l) => l.trim() !== '')) {
    const m = line.match(/^([A-Z0-9_]+_IMAGE)=[^\s@=]+@sha256:[0-9a-f]{64}$/);
    if (m) keys.add(m[1]);
    else problems.push(`unpinned: ${line}`);
  }
  for (const text of composeTexts) {
    for (const m of text.matchAll(/\$\{([A-Z0-9_]+_IMAGE)\b/g))
      if (!keys.has(m[1])) problems.push(`not in images.lock: ${m[1]}`);
    for (const line of text.split('\n')) {
      const image = line.match(/^\s*image:\s*(.*)$/);
      if (image && !/^\$\{[A-Z0-9_]+_IMAGE\b/.test(image[1].trim()))
        problems.push(`image not from images.lock: ${image[1].trim()}`);
    }
  }
  return problems;
}

test('every media-stack image is pinned by digest in images.lock', () => {
  assert.ok(lock.split('\n').filter((l) => l.trim()).length >= 6);
  assert.deepEqual(lockProblems(lock, [compose, vpn, hardware]), []);
  const tagged = lock.replace(/^(SONARR_IMAGE=lscr\.io\/linuxserver\/sonarr)@sha256:[0-9a-f]+$/m, '$1:latest');
  assert.deepEqual(lockProblems(tagged, [compose]), [
    'unpinned: SONARR_IMAGE=lscr.io/linuxserver/sonarr:latest',
    'not in images.lock: SONARR_IMAGE',
  ]);
  const extra = compose.replace('image: ${PROWLARR_IMAGE:?', 'image: ${BAZARR_IMAGE:?');
  assert.deepEqual(lockProblems(lock, [extra]), ['not in images.lock: BAZARR_IMAGE']);
  assert.deepEqual(lockProblems(lock, ['services:\n  x:\n    image: nginx:latest\n']), [
    'image not from images.lock: nginx:latest',
  ]);
});

// ---- 3. the download client lives inside the VPN's network namespace ----
// A value written inline or as a block, flattened: `{gluetun: {condition: x}}` and the block form
// both read "gluetun: condition: x".
function flat(entry: Entry | undefined): string {
  if (!entry) return '';
  return [entry.inline, ...entry.body]
    .join(' ')
    .replace(/[{}]/g, ' ')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function vpnProblems(text: string): string[] {
  const q = servicesOf(text).get('qbittorrent');
  if (!q) return ['no qbittorrent override'];
  const problems: string[] = [];
  if (q.get('network_mode')?.inline !== 'service:gluetun') problems.push('network_mode');
  if (q.get('ports')?.inline !== '!reset []') problems.push('ports');
  if (q.get('networks')?.inline !== '!reset []') problems.push('networks');
  if (flat(q.get('depends_on')) !== 'gluetun: condition: service_healthy') problems.push('depends_on');
  return problems;
}

test('in VPN mode qBittorrent runs only in gluetun\'s network namespace, after gluetun is healthy', () => {
  assert.deepEqual(vpnProblems(vpn), []);
  const block =
    'services:\n  qbittorrent:\n    networks: !reset []\n    ports: !reset []\n    network_mode: service:gluetun\n' +
    '    depends_on:\n      gluetun:\n        condition: service_healthy\n';
  assert.deepEqual(vpnProblems(block), []);
  assert.deepEqual(vpnProblems(vpn.replace('network_mode: service:gluetun', 'network_mode: bridge')), ['network_mode']);
  assert.deepEqual(vpnProblems(vpn.replace('ports: !reset []', "ports: ['127.0.0.1:8080:8080']")), ['ports']);
  assert.deepEqual(vpnProblems(vpn.replace('networks: !reset []', 'networks: [media]')), ['networks']);
  assert.deepEqual(vpnProblems(vpn.replace('service_healthy', 'service_started')), ['depends_on']);
});

// ---- 4. containers refuse the wrong drive ----
interface Mount {
  target: string;
  long: boolean;
  createHostPath: boolean;
  readOnly: boolean;
}
function mountsOf(entry: Entry | undefined): Mount[] {
  if (!entry) return [];
  if (entry.inline) return flowList(entry.inline).map(shortMount);
  return blockItems(entry.body).map((item) => {
    const fields = entries(item);
    if (!fields.has('target')) return shortMount(unquote(item.join(' ')));
    return {
      target: unquote(fields.get('target')?.inline ?? ''),
      long: true,
      createHostPath: !/create_host_path:\s*false\b/.test(flat(fields.get('bind'))),
      readOnly: fields.get('read_only')?.inline === 'true',
    };
  });
}
// "source:target[:mode]", with ${…} references (which may hold colons) set aside first.
function shortMount(spec: string): Mount {
  const parts = spec.replace(/\$\{[^}]*\}/g, 'VAR').split(':');
  return { target: parts[1] ?? '', long: false, createHostPath: true, readOnly: parts[2] === 'ro' };
}
const STORAGE_CHECK = /test "\$\$\(cat \/data\/\.journal-storage\)" = "\$\$JOURNAL_STORAGE_ID"; exec /;
const onDataRoot = (m: Mount) => m.target === '/data' || m.target.startsWith('/data/');
function storageProblems(text: string): { problems: string[]; dataServices: string[] } {
  const anchor = entries(topLevel(text, 'x-arr')?.body ?? []);
  const problems: string[] = [];
  const dataServices: string[] = [];
  for (const [name, own] of servicesOf(text)) {
    const inherits = own.get('<<')?.inline === '*arr';
    const field = (key: string) => own.get(key) ?? (inherits ? anchor.get(key) : undefined);
    const data = mountsOf(field('volumes')).filter(onDataRoot);
    if (!data.length) continue;
    dataServices.push(name);
    if (!STORAGE_CHECK.test(field('entrypoint')?.inline ?? '')) problems.push(`${name}: entrypoint`);
    for (const m of data)
      if (!m.long || m.createHostPath) problems.push(`${name}: ${m.target} may create its host path`);
    if (name === 'jellyfin') {
      if (!data.some((m) => m.target === '/data/library')) problems.push('jellyfin: no library mount');
      for (const m of data) if (!m.readOnly) problems.push(`jellyfin: ${m.target} is writable`);
    }
  }
  return { problems, dataServices };
}

test('every container on the media drive checks the storage marker and never creates the mount', () => {
  const real = storageProblems(compose);
  assert.deepEqual(real.problems, []);
  assert.deepEqual(real.dataServices.sort(), ['jellyfin', 'qbittorrent', 'radarr', 'sonarr']);
  const noCheck = compose.replace(
    `entrypoint: [/bin/sh, -ec, 'test "$$(cat /data/.journal-storage)" = "$$JOURNAL_STORAGE_ID"; exec /jellyfin/jellyfin']`,
    'entrypoint: [/jellyfin/jellyfin]',
  );
  assert.deepEqual(storageProblems(noCheck).problems, ['jellyfin: entrypoint']);
  // prowlarr takes the shared entrypoint off; giving it the drive must bring the check back.
  const prowlarrOnDrive = compose.replace(
    "volumes: ['${MEDIA_STACK_HOME}/services/prowlarr:/config']",
    "volumes: ['${MEDIA_DATA_ROOT}:/data']",
  );
  assert.deepEqual(storageProblems(prowlarrOnDrive).problems, [
    'prowlarr: entrypoint',
    'prowlarr: /data may create its host path',
  ]);
  const creates = compose.replace(
    /(target: \/data\/library\n\s+read_only: true\n\s+bind: \{create_host_path: )false/,
    '$1true',
  );
  assert.deepEqual(storageProblems(creates).problems, ['jellyfin: /data/library may create its host path']);
  const writable = compose.replace(/(target: \/data\/library\n\s+read_only: )true/, '$1false');
  assert.deepEqual(storageProblems(writable).problems, ['jellyfin: /data/library is writable']);
});

// ---- 5. UPnP stays off when gluetun hands qBittorrent its forwarded port ----
function upCommandProblems(text: string): string[] {
  const line = text.split('\n').find((l) => /^\s*VPN_PORT_FORWARDING_UP_COMMAND:/.test(l));
  if (!line) return ['no up-command'];
  const problems: string[] = [];
  if (!line.includes('\\"upnp\\":false')) problems.push('upnp not set false');
  if (/upnp\\?"?\s*:\s*true/i.test(line)) problems.push('upnp set true');
  return problems;
}

test('gluetun\'s port-forwarding up-command keeps qBittorrent\'s UPnP off', () => {
  assert.deepEqual(upCommandProblems(compose), []);
  assert.deepEqual(upCommandProblems(compose.replace('\\"upnp\\":false', '\\"upnp\\":true')), [
    'upnp not set false',
    'upnp set true',
  ]);
  assert.deepEqual(upCommandProblems(compose.replace(',\\"upnp\\":false', '')), ['upnp not set false']);
});

// ---- 6. the installer only names units the repo ships ----
function installerUnits(script: string): string[] {
  const units = new Set<string>();
  for (const m of script.matchAll(/^\s*for unit in ([^;]+);/gm))
    for (const u of m[1].trim().split(/\s+/)) units.add(u);
  for (const m of script.matchAll(/systemctl (?:enable|start|restart)(?: --now)? ([^\n;&|]+)/g))
    for (const u of m[1].trim().split(/\s+/)) units.add(u);
  for (const m of script.matchAll(/systemd\/([\w@.-]+\.(?:service|timer|path))/g)) units.add(m[1]);
  return [...units];
}
function missingUnits(script: string): string[] {
  return installerUnits(script)
    .map((u) => (/\.(service|timer|path)$/.test(u) ? u : `${u}.service`))
    .filter((u) => !fs.existsSync(path.join(root, 'systemd', u)));
}

test('every systemd unit the media-stack installer names exists under systemd/', () => {
  assert.ok(installerUnits(installer).length >= 5);
  assert.deepEqual(missingUnits(installer), []);
  const bad = installer.replace(
    'for unit in journal-media-stack ',
    'for unit in journal-media-stack journal-media-ghost ',
  );
  assert.deepEqual(missingUnits(bad), ['journal-media-ghost.service']);
});
