// What `media-stack provision` asks Sonarr and Radarr for: one quality profile that takes 720p or
// 1080p SDR releases (never remux or raw disc images), never upgrades a file it already has, and
// a custom format that scores HDR and Dolby Vision releases out of reach.

export interface QualityItem {
  items?: QualityItem[];
  quality?: { id: number; resolution: number; name: string };
  allowed: boolean;
}
export interface FormatItem {
  format: number;
  name: string;
  score: number;
}

// The fields the Journal profile sets over the schema's own. Spelled out as Omit<T, …> & these, since
// TypeScript's inferred `T & { id: undefined }` collapses to `never` when the schema has `id: number`.
interface JournalProfileFields {
  id: undefined;
  name: string;
  upgradeAllowed: boolean;
  cutoff: number;
  items: QualityItem[];
  minFormatScore: number;
  cutoffFormatScore: number;
  language: { id: number; name: string };
}
export type JournalProfile<T> = Omit<T, keyof JournalProfileFields> & JournalProfileFields;

// The new profile, built from the app's own profile schema (Sonarr and Radarr list different qualities).
export function journalProfile<T extends { items: QualityItem[] }>(schema: T): JournalProfile<T> {
  const configure = (items: QualityItem[]): QualityItem[] =>
    items.map((item) => ({
      ...item,
      ...(item.items?.length ? { items: configure(item.items) } : {}),
      allowed: item.quality
        ? [720, 1080].includes(item.quality.resolution) && !/remux|raw/i.test(item.quality.name)
        : true,
    }));
  const items = configure(schema.items);
  const flat = items.flatMap((x: QualityItem) => (x.items?.length ? x.items : [x]));
  const cutoff = flat
    .filter((x: QualityItem) => x.allowed && x.quality?.resolution === 1080)
    .at(-1)?.quality?.id;
  if (!cutoff) throw new Error('No 1080p qualities available.');
  return {
    ...schema,
    id: undefined,
    name: 'Journal 1080p SDR',
    upgradeAllowed: false,
    cutoff,
    items,
    minFormatScore: 0,
    cutoffFormatScore: 0,
    language: { id: -2, name: 'Original' },
  };
}

// The profile as it stands, with the HDR custom format scored so low that no HDR release qualifies.
export function rejectingHdr<T extends { formatItems: FormatItem[] }>(
  profile: T,
  hdr: { id: number; name: string },
) {
  return {
    ...profile,
    minFormatScore: 0,
    formatItems: [
      ...profile.formatItems.filter((f) => f.format !== hdr.id),
      { format: hdr.id, name: hdr.name, score: -10000 },
    ],
  };
}
