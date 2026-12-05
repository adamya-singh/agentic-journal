import test from 'node:test';
import assert from 'node:assert/strict';
import { journalProfile, rejectingHdr, type QualityItem } from '../src/lib/media/stack-profile.ts';

// Sonarr and Radarr get 720p or 1080p SDR releases only: no remux or raw disc images, no 4K, no
// upgrades of a file already on disk, and HDR or Dolby Vision releases scored out of reach.

const q = (id: number, resolution: number, name: string): QualityItem => ({
  quality: { id, resolution, name },
  allowed: true,
});
// A schema shaped like the apps' own: some qualities stand alone, some sit in groups.
const schema = {
  id: 1,
  name: '',
  upgradeAllowed: true,
  cutoff: 0,
  formatItems: [],
  items: [
    q(1, 480, 'SDTV'),
    q(2, 720, 'HDTV-720p'),
    { items: [q(3, 720, 'WEBDL-720p'), q(4, 720, 'WEBRip-720p')], allowed: false },
    q(5, 1080, 'HDTV-1080p'),
    { items: [q(6, 1080, 'WEBDL-1080p'), q(7, 1080, 'WEBRip-1080p')], allowed: false },
    q(8, 1080, 'Bluray-1080p'),
    q(9, 1080, 'Bluray-1080p Remux'),
    q(10, 1080, 'Raw-HD'),
    q(11, 2160, 'WEBDL-2160p'),
    q(12, 2160, 'Bluray-2160p Remux'),
  ],
};
const allowedNames = (items: QualityItem[]): string[] =>
  items.flatMap((i) =>
    i.items?.length ? allowedNames(i.items) : i.allowed && i.quality ? [i.quality.name] : [],
  );

test('the Journal profile allows only 720p and 1080p, never remux or raw, and never upgrades', () => {
  const p = journalProfile(schema);
  assert.deepEqual(allowedNames(p.items), [
    'HDTV-720p',
    'WEBDL-720p',
    'WEBRip-720p',
    'HDTV-1080p',
    'WEBDL-1080p',
    'WEBRip-1080p',
    'Bluray-1080p',
  ]);
  assert.equal(p.upgradeAllowed, false);
  assert.equal(p.name, 'Journal 1080p SDR');
  assert.equal(p.cutoff, 8);
  assert.equal(p.id, undefined);
  assert.equal(p.minFormatScore, 0);
  assert.equal(p.cutoffFormatScore, 0);
  assert.throws(
    () => journalProfile({ items: [q(2, 720, 'HDTV-720p'), q(9, 1080, 'Bluray-1080p Remux')] }),
    /No 1080p qualities available/,
  );
});

test('HDR and Dolby Vision releases score -10000 and replace any earlier score for that format', () => {
  const hdr = { id: 7, name: 'Journal reject HDR' };
  const p = rejectingHdr(
    {
      id: 3,
      minFormatScore: 50,
      formatItems: [
        { format: 2, name: 'Other', score: 5 },
        { format: 7, name: 'Journal reject HDR', score: 0 },
      ],
    },
    hdr,
  );
  assert.equal(p.minFormatScore, 0);
  assert.deepEqual(p.formatItems, [
    { format: 2, name: 'Other', score: 5 },
    { format: 7, name: 'Journal reject HDR', score: -10000 },
  ]);
});
