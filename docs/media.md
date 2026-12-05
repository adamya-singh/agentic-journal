# Media page: what the code can't tell you

- IMDb and YouTube sync use OpenClaw's signed-in Chrome profile: complete a login or CAPTCHA there and retry. The automation follows the visible UI and may need repair after a redesign.
- Accounts are pinned: switching the IMDb or Google account needs an explicit migration of the private media data. Never mix libraries.
- The live write flows (rate, Watchlist) are not tested on the real account.
- `yt:<id>` titles are never IMDb titles.
- Commands: `npm run media` with no arguments prints usage.
