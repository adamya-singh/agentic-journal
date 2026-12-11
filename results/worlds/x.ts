// Worlds for his X bookmarks: a made-up X account with made-up posts on the fake X API (results/sites/xapi), connected
// to the Journal the way he connects it (Connect X, X's approval page, back to the Journal; then the $5 limit
// confirmed in its settings), and imported the way he imports (Sync, the pilot's five posts, the pilot's charge
// reviewed, Resume), each import done once five minutes pass (the bookmark worker takes it).
import type { Doors, Sent } from '../kit/checks';
import type { XFolder, XPost, XState, XUser } from '../sites/xapi/index';
import { emptyX } from '../sites/xapi/index';

const AUTHORS: XUser[] = [
  { id: '2000000000000000001', name: 'Marlow Penhale', username: 'marlowbuilds' },
  { id: '2000000000000000002', name: 'Quill & Lantern Lab', username: 'quilllantern' },
  { id: '2000000000000000003', name: 'Odessa Varn', username: 'odessavarn' },
];

/** Post `n` of the world: made up, its id grows with n (newer posts have larger ids, as on X). */
export const post = (n: number, extra: Partial<XPost> = {}): XPost => ({
  id: String(BigInt('1800000000000000000') + BigInt(n)),
  text: `Note ${n} on training small models: what changed after run ${n}.`,
  author: AUTHORS[n % AUTHORS.length],
  createdAt: new Date(Date.UTC(2026, 9, 1) + n * 3_600_000).toISOString(),
  ...extra,
});

/** An X account whose bookmarks are posts 1..count, the newest bookmarked first, and these folders. */
export function xAccount(count: number, folders: XFolder[] = []): XState {
  const posts = Array.from({ length: count }, (_, i) => post(i + 1));
  return { ...emptyX(), posts, bookmarks: posts.map((p) => p.id).reverse(), folders };
}

/** He connects X: Connect X, approves the app on X, comes back to the Journal; then confirms the $5 limit. */
export async function connectX(d: Doors, x: XState): Promise<void> {
  await d.site('xapi', x);
  const { url } = (await d.post('/api/bookmarks/oauth/start', {})).data as { url: string };
  const state = new URL(url).searchParams.get('state') ?? '';
  const back = await d.get(`/api/bookmarks/oauth/callback?code=${encodeURIComponent(x.authCode)}&state=${encodeURIComponent(state)}`);
  if (!/connected=true/.test(String(back?.redirect))) throw new Error(`connecting X: the Journal came back with ${back?.redirect}`);
  await d.post('/api/bookmarks/settings', { budgetConfirmed: true });
}

/** The import's state as the Bookmarks page shows it. */
export const importStatus = async (d: Doors) => (await d.get('/api/bookmarks/status')).data as {
  job?: { status: string; reason?: string; imported: number };
};

/** He presses Sync (or Resume) and five minutes pass. */
export async function syncs(d: Doors, resume = false): Promise<void> {
  await d.post(`/api/bookmarks/${resume ? 'resume' : 'sync'}`, {});
  await d.fiveMinutesPass();
}

/** His first import: Sync, the five-post pilot, he reviews its charge on X and confirms it, Resume. */
export async function firstImport(d: Doors): Promise<void> {
  await syncs(d);
  const pilot = await importStatus(d);
  if (pilot.job?.status !== 'paused') throw new Error(`the pilot import ended ${pilot.job?.status}: ${pilot.job?.reason}`);
  await d.post('/api/bookmarks/settings', { pilotReviewed: true });
  await syncs(d, true);
}

/** The ids of the posts his Journal's Bookmarks lists (all of them, or one folder's). */
export async function saved(d: Doors, folder?: string): Promise<string[]> {
  const ids: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const q = new URLSearchParams({ limit: '100', offset: String(offset), ...(folder ? { folder } : {}) });
    const page = (await d.get(`/api/bookmarks?${q}`)).data as { items: { id: string }[] };
    ids.push(...page.items.map((i) => i.id));
    if (page.items.length < 100) return ids;
  }
}

/** The Journal's requests to X's API, in order (the fake site's record). */
export const xCalls = async (d: Doors): Promise<Sent[]> =>
  (await d.sent()).filter((s) => s.via === 'site' && /^https:\/\/api\.(x|twitter)\.com\//.test(s.args[0]));

/** The paid ones: everything but the sign-in's token exchanges. */
export const paidCalls = async (d: Doors) => (await xCalls(d)).filter((s) => !/\/2\/oauth2\/token/.test(s.args[0]));
