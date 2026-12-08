# Media

Local downloads, selected seasons, storage limits, and integrated Jellyfin playback are documented in [Media stack setup](media-stack.md). The Media page shows download intent separately from actual availability.

## The page

`/media` is one page in the Mission look (dark in both site themes). Its title is a switch with three tabs: **Pretrain** (the feed that moves you toward your compass), **Unwind** (shows, films and clips to relax with) and **Library** (everything in your IMDb library and YouTube history, and what is kept on disk). The code is in `src/components/media/hub/`; `MediaHub.tsx` is the shell and `context.tsx` holds the state every part reads.

- **The field** beside the switch finds a title you have (and filters the Library as you type), adds a YouTube, X or IMDb link to the feed (Pretrain's, or Unwind's on the Unwind tab), searches shows and films to add to Unwind, or hands what you remember to OpenClaw ("Add from memory"; several lines at once work, with Shift+Return or by pasting). A match waiting for you, or something OpenClaw could not read, puts a small amber dot on the field and its panel holds every step: confirm, change the match, give a hint, skip.
- **The side panel** shows one title with every action on it (play, keep on disk and its seasons, I saw it, Watchlist, Watching, Favorite, rank, the Unwind show actions, Interested and Not interested, Remove for a kept video), or **How it is tuned**: the compass, what your votes taught the feed, the taste card, what you do, and the sources (IMDb, YouTube history, the titles you hid, with Restore).
- **Sheets** over the page hold the rare tools: the ranker, YouTube keep-or-skip, the taste card editor, the library folder's files, and download service health.
- **The foot line** is silent when all is fine. Otherwise it lists, in amber, what needs you, in this order: downloads that need attention (left out while the Library's On disk view shows them), download services that are down, IMDb not connected, IMDb not answering, failed jobs with Retry (the error's first sentence; the whole error on hover), and the IMDb warning. At most three show; the rest fold into "and N more".
- **Pretrain** shows one pick with its reasons, then "After that" (six at a time). Quiet selects switch between For you, Voted and Skipped, the source, and the short-term or long-term compass. Short-term is the default whenever it can be used; your choice is remembered. Play opens the **Theater**, a full-window player (keys: J/K or the arrows next/previous, U up, D down, S skip, M sound, Space play/pause, O open, T close, ? the list of keys). Today's Diet TBPN shows among the items and opens `/media/tbpn`.
- **Unwind** picks one thing for the time you have tonight (30 min, 1 hour, 2 hours +, or just clips), with the shows you are in the middle of as "Also watching" links under it, then rows: Clips for in between (with its own For you / Voted / Skipped and source selects), On deck, Films for a long night, Just finished, what you queued yourself, and your IMDb picks. Each row shows one line (3 clips, 6 posters) and has its own "Show all N". Play goes to `/media/unwind/watch`.
- **Library** has the views On disk, Watchlist, Watching, Watched (grouped by tier, with the ranker) and All, a format select and a Favorites / Liked select. On disk lists every download by state, with Retry search and the Ready posters.

The address keeps what is open, so a link can open the page in a state: `?tab=pretrain|unwind|library` (without it the page opens on the tab you used last), `&view=` (Library), `&title=<id>`, `&sheet=taste|youtube|files|services` (with `&arg=`), and for the feeds `&show=voted|skipped`, `&source=youtube|x|imdb`, `&compass=long|short` (Pretrain) and `&theater=1`. The old pages redirect: `/media/feed` to the Pretrain tab (`?track=unwind` to Unwind; its `filter`, `source`, `compass` and `view=theater` carry over), `/media/unwind` to the Unwind tab and `/media/unwind/taste` to the taste card sheet. The players stay at `/media/unwind/watch` and `/media/tbpn`.

## IMDb

IMDb remains the source of title metadata, personal ratings, watch history, Watchlist membership, and personalized Top Picks. Journal keeps a private local cache so browsing does not depend on IMDb being online. It does not equate watching with liking: the Library's Liked choice uses personal IMDb ratings of 7–10, never IMDb aggregate scores. Movies, series, episodes, and anime keep their canonical `tt…` identity.

Press **Connect IMDb** (the foot line, or How it is tuned) or **Refresh** (How it is tuned, Sources) to enqueue a manual refresh. The worker connects to the existing local OpenClaw `openclaw` browser profile; sign in there first. It discovers account-menu links, pins the collection author's account ID, checks account identity, loads all available history pages, and records per-collection coverage. Empty collections are recognized from IMDb's explicit empty-state message; missing count widgets alone are not evidence of zero. Partial imports preserve previously known membership. IMDb Top Picks are preferred; More Like This is a fallback with an explicit seed explanation. Already watched and dismissed titles are excluded from the recommendation view.

## Responses

- **I saw it** queues a watched addition on IMDb. This is a title-level IMDb flag, not a declaration that every episode of a series is complete.
- **Watchlist** queues an addition to the IMDb Watchlist. Seeing a title does not remove it from that list.
- **Rate** saves the exact selected integer score (1–10) on IMDb and records the title as watched, as IMDb does itself.
- **Interested** (shown as "More like this" on a pick) and **Not interested** are private Journal annotations. They reorder/hide picks without inventing ratings or modifying IMDb. Restore a hidden recommendation under How it is tuned, Sources.

The worker checks the existing state before clicking and verifies the saved state after reload. The UI shows pending changes separately from confirmed saves. Duplicate actions reuse the pending job. Failed and interrupted writes require an explicit retry and start by rereading IMDb. No page visit, scheduled refresh, or idle worker loop fetches account data. Pending user-requested jobs survive page navigation; a running job interrupted by restart is marked failed rather than automatically replayed.

## Runtime

Requires Node 24, the `openclaw` CLI, and its running local Chromium profile. `playwright-core` attaches to that browser without starting a new profile or exporting authentication cookies. The worker creates and closes its own tab; existing user tabs stay open. No IMDb API credentials or IMDbPro subscription are needed. If IMDb asks for login/CAPTCHA, complete it in OpenClaw's browser and retry. Browser automation follows visible UI and can need repair after an IMDb redesign.

`IMDB_EXPECTED_NAME` defaults to `Adamya`; it is checked before the first import. The stable account ID is then pinned in local storage. Switching accounts requires an explicit migration of private media data, rather than mixing two libraries. `AGENTIC_JOURNAL_ORIGIN` optionally sets the permitted browser origin (default `https://ubuntu-laptop.taile85e97.ts.net`). Mutations reject foreign or absent Origin headers. The local CLI writes directly under filesystem permissions and requires no network token.

```bash
npm run media -- list
npm run media -- sync
npm run media -- seen tt1234567
npm run media -- watchlist tt1234567
npm run media -- rate tt1234567 8
npm run media -- dismiss tt1234567
npm run media -- restore tt1234567
npm run media:worker
```

CLI mutations take canonical IDs already in the cache. Unknown titles must first be resolved on IMDb; these commands never accept arbitrary navigation URLs. Inspect the returned job in `status` before reporting an external save as complete.

Storage: `src/backend/data/media/state.json`, redirected by `BACKEND_DATA_DIR` in tests, directory mode 0700 and files mode 0600. It holds source metadata, account identity, coverage, annotations, and jobs; no passwords or cookies. Private data is ignored by Git. Filesystem locks serialize API/CLI/worker updates and prevent simultaneous browser jobs; the cache stays readable during a sync. Deployments install `systemd/agentic-journal-media-worker.service` via the existing deploy script.

Validation: media tests exercise partial/empty coverage, source versus personal ratings, concurrent writes, feedback persistence/restore, duplicate clicks, failed saves, interrupted writes, CSRF rejection, and canonical ID extraction with isolated browser fixtures. Live account imports are read-only; rating/Watchlist write flows are not tested by inventing preferences on the real account.

## YouTube history

**Sync** under How it is tuned, Sources (or the daily run) reads Adamya's YouTube watch history in OpenClaw's browser. The worker opens `youtube.com/feed/history` in its own tab and reads the page data plus later pages the way YouTube's own client requests them. It is read-only: it never likes, subscribes, removes or pauses anything. Shorts are listed without a channel, so their channel comes from YouTube's public oEmbed endpoint.

The first sync only reads which account is signed in and waits for **Yes, import my history** in the YouTube history sheet (How it is tuned, Sources). That account's `DATASYNC_ID` is then pinned; a later sync under another account fails without importing (OpenClaw's Chrome holds more than one Google account; switch back in the browser). A full import runs in jobs of at most 5 minutes; an unfinished one saves a cursor and queues the next job. Later syncs stop once a page is mostly known videos. The worker queues a sync a day after the last success, retrying a failed attempt at most hourly.

Videos wait in `media/youtube.json` as pending until kept or skipped: in bulk (watched under 20%, live streams, a whole channel, the one-offs), or one at a time in a channel's Pick grid. "Remember for new videos" makes a channel rule that decides that channel's future videos. The **New videos** panel above the channel list shows every channel's rule (always keep, always skip, ask each time) and changes it; it offers one click to add a rule for channels where everything you decided went one way. A rule set there also decides the videos that arrived after your last decision on that channel, as it would have if it had existed then (`GET/POST /api/media/youtube/rules`, undoable). A kept video becomes a `yt:<videoId>` title in `state.json` (`source: 'youtube'`), which is the only record of kept. It appears in the library (format **YouTube**) and can be ranked with everything else, but `yt:` titles are never written to IMDb: rating sync, IMDb jobs, recommendation seeds and IMDb refreshes all skip them. **Remove** in a video's title panel unkeeps it and leaves it skipped.

```bash
npm run media -- youtube-sync
npm run media -- youtube-summary
```

Official feature references: [IMDb Watched FAQ](https://help.imdb.com/article/imdb/new-features-updates/mark-as-watched-faq/GR2SD7Y4LZVNHUVH), [IMDb Watchlist FAQ](https://help.imdb.com/article/imdb/track-movies-tv/watchlist-faq/G9PA556494DM8YBA).

## Your feed

The Pretrain tab is a feed of content judged to move you toward your compass: videos from your YouTube history, saved X bookmarks and unwatched IMDb picks, plus new uploads OpenClaw finds from channels you up-vote. Vote an item **More like this** or **Less like this** (or skip it); the order changes as you vote. Unwind's clips are the same feed judged against the taste card instead (`compass=taste`), and votes there only tune Unwind.

- **Theater** is one big player with an endless Up next list that auto-advances. Videos start muted (browsers require it); turn sound on once and later videos keep it. An item counts as seen after a moment on screen. How it is tuned shows your compass, what your votes taught the feed and OpenClaw's last pass.
- **Compass**: Long-term is OpenClaw's North Star (`~/.openclaw/workspace/USER.md` "Core North Star" plus `MEMORY.md` "North Star Anchor" and `SOUL.md` "Canonical North Star"). Short-term is `$OPENCLAW_COMPASS_DIR/short-term/compass.md` (default `~/.openclaw/workspace/compass`, maintained by the compass skill; flat front matter `title`, `start`, `end`, and an H2 "Relation to the long-term compass"). The Journal only reads them. Every item is judged per compass, so Short-term turns on once items have been judged against it (`feed-judge --compass short`).
- **Ranking** (`src/lib/media/feed-rank.ts`): curator confidence for the selected compass, plus smoothed weights from your votes for the item's tags, creator and source, a small bonus for creators you have barely voted on and for fresh items, then a pass that never shows one creator twice in a row. A card shown on two different days without a vote is skipped. When fewer than 60 items wait, the best reserve candidates are promoted.
- **Seeding**: `npm run feed:seed -- judge` asks Gemini 2.5 Flash (Vertex, `FEED_JUDGE_MODEL` overrides) to judge every pool item against the long-term compass, checkpointing in `media/feed-seed-<compass>.json`; `report` shows the distribution; `write` puts the strongest ~400 in the queue (source quotas, per-creator cap) and keeps the rest of the aligned items as candidates. `FEED_LLM_DISABLED=1` turns the judge off.
- **OpenClaw** runs the `agentic-journal-feed-curator` skill each morning at 07:00 (cron "Agentic Journal Feed Curator", registered at server start; `FEED_CURATOR_CRON_DISABLED=1` skips registration, `OPENCLAW_FEED_CURATOR_CRON_ID` pins it). It reads `feed-digest`, adds new uploads from up-voted channels via YouTube RSS, judges new history and bookmarks, promotes candidates for your strongest tags and records the pass. It is read-only on YouTube, X and IMDb.

```bash
npm run media -- feed-digest
npm run media -- feed-candidates --source youtube --limit 50
npm run media -- feed-judge --compass short --scope items --limit 200
npm run media -- feed-add --file items.json --by openclaw
npm run media -- feed-promote --tag "frontier AI" --limit 10
npm run media -- feed-stats
```

Storage: `media/feed.json` (ids, per-compass judgments, your votes; titles, text and media are read from `youtube.json`, `state.json` and the bookmarks store at request time) under its own `feed` lock. The future plan, a real recommender still managed by OpenClaw, is a Bugs/Features entry.
