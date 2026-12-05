# Agentic Journal

Single-user planner, journal, jobs and media app. Next.js (`src/app`, `src/components`, `src/lib`) plus a Mastra agent (`src/backend`, pnpm). OpenClaw drives most automation through the API and the `scripts/*.ts` CLIs.

- The main checkout is production: the live site and OpenClaw's crons run from its working tree. Do not switch branches there; use a git worktree for anything not going straight to master.
- `src/backend/data/` is live personal data. Never hand-edit or delete it. Tests and throwaway instances use their own copy.
- Check work with `npm run check` (types, lint, tests). Memory is tight: while iterating, run one test file at a time with `node --test --import ./scripts/test-register.mjs scripts/<name>.test.ts`.
- Never build into `.next`: that is production's build. A throwaway instance needs its own `NEXT_DIST_DIR` and a copied data dir. Builds take 10+ minutes and can run out of memory; do not stop the OpenClaw gateway to make room without asking.
- Deploy: commit and push, then ask before `npm run deploy:production` (queued; it runs when nobody is using the laptop). `npm run deploy:now` only when the Journal is already down.
- Decisions and outside-world facts the code cannot show: `docs/<area>.md`.
