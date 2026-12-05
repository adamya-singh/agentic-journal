# X bookmarks: setup and recovery

## Connect
- In the X Developer Console, create a confidential Web App under the account to import from. Turn on OAuth 2.0 with read access. The callback is https://ubuntu-laptop.taile85e97.ts.net/api/bookmarks/oauth/callback.
- Set the console spending limit to $5 per billing cycle and turn auto-recharge off. X's billing is the real limit; the local estimate cannot see other apps.
- Put X_CLIENT_ID and X_CLIENT_SECRET in the root .env, restart the Journal and agentic-journal-bookmarks-worker.
- Connect makes one billed /2/users/me call, so the account needs a positive credit balance.
- The first Sync reads 5 posts. Compare the charge in the X console, confirm the pilot in settings, then Resume.

## Connection failures (shown in settings and in the Journal log)
- 402 at account_lookup: add credits.
- 401 or 403: check the app's permissions and scopes.
- client-not-enrolled: the app is not attached to a Project with v2 access.
- token_exchange: check the ID, the secret and the exact callback.

## Recovery
- An import pauses on budget, rate limits, credits, revoked access or bad responses. It never resumes itself, and a service restart pauses it too. Fix the cause, then press Resume.
- The per-post rate ($0.001, expansions unbilled) was matched to the X console on 2026-10-06. Check docs.x.com pricing before relying on it.
- Removing a bookmark on X does not remove it here. Images stay remote URLs and can expire. Back up the data privately and never commit it.
- Commands: `npm run bookmarks` with `-- help`.
