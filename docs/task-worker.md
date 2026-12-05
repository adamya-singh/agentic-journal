# Task worker: decided by Adamya, 2026-11-13

The code is `src/lib/task-work.ts`; these are the decisions behind it.

1. Every outward act needs his approval of its exact text; no timer ever sends it (unlike the 24 h / 48 h timers in jobs: "an email to a landlord is not a form field"). The only exception is a standing follow-up he grants per thread.
2. The sweep covers all open tasks once he turns it on: at most 8 a day, 2 on the first day.
3. Coursework: prepare only, never the work itself.
4. Telegram: at most one message a day, only for new items, linking /?task=<id>.
5. The phone layout comes first for the brief strip and the tray.

Why it exists: before this, nothing read the replies to things OpenClaw had sent (the Boom rent-credit emails, Nov 13).
