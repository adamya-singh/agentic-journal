// A story's picture as the writer names it (a local file, an https:// address, or a picture already stored), read into
// memory and checked, so that nothing is stored until a whole set of stories is known to be good. The type comes from
// the bytes, never from the name; an address is fetched over https only, from a public host, with a time limit and at
// most three redirects.
import dns from 'node:dns';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { IMAGE_NAME_RE } from '../images/rules.ts';

export const MAX_PICTURE_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 3;

export class PictureError extends Error {}

export interface Picture {
  data: Buffer;
  type: string;
}

/** The picture type of these bytes (png, jpeg, webp or gif), or null. */
export function sniffPicture(data: Buffer): string | null {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 6 && /^GIF8[79]a$/.test(data.subarray(0, 6).toString('latin1'))) return 'image/gif';
  if (data.length >= 12 && data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

function checked(data: Buffer, what: string): Picture {
  if (data.length > MAX_PICTURE_BYTES) throw new PictureError(`${what} is larger than 8 MB`);
  const type = sniffPicture(data);
  if (!type) throw new PictureError(`${what} is not a PNG, JPEG, WebP or GIF picture`);
  return { data, type };
}

// Addresses a picture is never fetched from: this machine, the home network, link-local, and anything not routable.
const blocked = new net.BlockList();
for (const [net4, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) blocked.addSubnet(net4, bits, 'ipv4');
for (const [net6, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32]] as const) {
  blocked.addSubnet(net6, bits, 'ipv6');
}

export function isPrivateAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return blocked.check(address, 'ipv4');
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    return mapped ? blocked.check(mapped[1], 'ipv4') : blocked.check(address, 'ipv6');
  }
  return true;
}

// Every address the host resolves to is checked at connect time, so a name cannot point somewhere private between a
// check and the request.
const publicLookup = ((hostname: string, options: dns.LookupOptions, callback: (...args: unknown[]) => void) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
      return callback(new PictureError(`${hostname} is a private or local address`));
    }
    if (options.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}) as unknown as net.LookupFunction;

function getOnce(url: URL, deadline: number): Promise<{ redirect?: string; data?: Buffer }> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && isPrivateAddress(host)) return reject(new PictureError(`${url.host} is a private or local address`));
    const left = deadline - Date.now();
    if (left <= 0) return reject(new PictureError('it did not arrive within 20 seconds'));
    const request = https.get(url, { lookup: publicLookup, headers: { 'user-agent': 'AgenticJournal-ClockStories/1', accept: 'image/*' } }, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        return resolve({ redirect: response.headers.location });
      }
      if (status !== 200) {
        response.resume();
        return reject(new PictureError(`the address answered ${status}`));
      }
      const length = Number(response.headers['content-length'] ?? 0);
      if (length > MAX_PICTURE_BYTES) {
        response.destroy();
        return reject(new PictureError('it is larger than 8 MB'));
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_PICTURE_BYTES) {
          response.destroy();
          reject(new PictureError('it is larger than 8 MB'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ data: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    const timer = setTimeout(() => request.destroy(new PictureError('it did not arrive within 20 seconds')), left);
    request.on('close', () => clearTimeout(timer));
    request.on('error', (error) =>
      reject(
        error instanceof PictureError
          ? error
          : new PictureError(error.message || (error as NodeJS.ErrnoException).code || 'the connection dropped'),
      ),
    );
  });
}

async function fetchPicture(address: string): Promise<Picture> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new PictureError('not a valid address');
  }
  const deadline = Date.now() + FETCH_TIMEOUT_MS;
  for (let hops = 0; ; hops++) {
    if (url.protocol !== 'https:') throw new PictureError(`only https:// addresses are fetched (${url.protocol.replace(':', '')} is not)`);
    if (url.username || url.password) throw new PictureError('an address with a login in it is not fetched');
    const got = await getOnce(url, deadline);
    if (got.data) return checked(got.data, 'the download');
    if (hops >= MAX_REDIRECTS) throw new PictureError('it redirected more than 3 times');
    url = new URL(got.redirect!, url);
  }
}

/**
 * Reads the picture a story names: `https://...` is fetched; a stored picture's name (as `list` shows it) is read from
 * `storedPath`; anything else is a local file, relative to the working directory.
 */
export async function readPicture(value: string, storedPath: (name: string) => string | null): Promise<Picture> {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return fetchPicture(value);
  if (IMAGE_NAME_RE.test(value)) {
    const file = storedPath(value);
    if (file && fs.existsSync(file)) return checked(fs.readFileSync(file), 'the stored picture');
  }
  const file = path.resolve(value);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    throw new PictureError(`no file at ${file}`);
  }
  if (!stat.isFile()) throw new PictureError(`${file} is not a file`);
  if (stat.size > MAX_PICTURE_BYTES) throw new PictureError(`${file} is larger than 8 MB`);
  return checked(fs.readFileSync(file), file);
}
