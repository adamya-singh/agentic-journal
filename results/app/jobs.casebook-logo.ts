import * as zlib from 'zlib';
import { expect, type AppCheck, type Doors } from '../kit/checks';
import { appliedJob, employerEmails } from '../worlds/jobs';

// Interviews (/jobs/interviews) with three processes whose logo domains he set in the casebook: each card draws its
// company's own logo, loaded, not the letter that stands in when there is none. The companies' sites are the world's
// (results/kit/server.ts): one declares a large apple-touch-icon, one only serves /apple-touch-icon.png, one an SVG.

/** A square PNG of one colour, `size` px: a logo as a company's site serves it. */
function png(size: number, [r, g, b]: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3).map((_, i) => [r, g, b][i % 3])]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#1d6fd8"/><circle cx="32" cy="32" r="14" fill="#fff"/></svg>';

const COMPANIES = [
  { company: 'Bluefin Analytics', domain: 'bluefin.example', stage: 'interview' },
  { company: 'Copperline Systems', domain: 'copperline.example', stage: 'assessment' },
  { company: 'Driftwood Labs', domain: 'driftwoodlabs.example', stage: 'interview' },
];

/** The three companies' sites, each with its logo where a site keeps one. */
async function companySites(d: Doors) {
  await d.webPages([
    { url: 'https://bluefin.example/', title: 'Bluefin Analytics', content: '<link rel="apple-touch-icon" sizes="180x180" href="/static/bluefin-180.png">' },
    { url: 'https://bluefin.example/static/bluefin-180.png', title: '', type: 'image/png', content: png(180, [20, 90, 200]).toString('base64') },
    { url: 'https://copperline.example/', title: 'Copperline Systems', content: 'We make copper wire.' },
    { url: 'https://copperline.example/apple-touch-icon.png', title: '', type: 'image/png', content: png(120, [184, 115, 51]).toString('base64') },
    { url: 'https://driftwoodlabs.example/', title: 'Driftwood Labs', content: '<link rel="icon" type="image/svg+xml" href="/logo.svg">' },
    { url: 'https://driftwoodlabs.example/logo.svg', title: '', type: 'image/svg+xml', content: Buffer.from(SVG).toString('base64') },
  ]);
}

export default {
  result: 'jobs.casebook-logo',
  ways: {
    async 'three processes whose logo domains he set'(d) {
      await companySites(d);
      for (const { company, domain, stage } of COMPANIES) {
        await employerEmails(d, { listingId: await appliedJob(d, company), stage });
        await d.post('/api/jobs/interviews', { action: 'set-domain', company, domain });
      }
      const s = await d.screen('/jobs/interviews');
      await s.see(COMPANIES[0].company);
      await s.page.waitForFunction(() => [...document.querySelectorAll('.logo img')].every((img) => (img as HTMLImageElement).complete), null, { timeout: 10_000 })
        .catch(() => undefined);
      const drawn = await s.page.evaluate(() => [...document.querySelectorAll('.logo img')]
        .filter((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0 && img.getBoundingClientRect().width > 0)
        .map((img) => img.getAttribute('alt') ?? ''));
      const missing = COMPANIES.filter(({ company }) => !drawn.includes(`${company} logo`)).map(({ company }) => company);
      expect(!missing.length, `On Interviews ${missing.join(', ')} ${missing.length === 1 ? 'shows' : 'show'} no logo.`);
    },
  },
} satisfies AppCheck;
