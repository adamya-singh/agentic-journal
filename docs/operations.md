# Operating the Journal: steps the code can't take

- Served from this Ubuntu laptop, used from a MacBook over Tailscale: https://ubuntu-laptop.taile85e97.ts.net (OpenClaw's Control UI on :18443). Next listens on 127.0.0.1:3000, Mastra on 127.0.0.1:4111 behind /mastra; Tailscale Serve fronts both.
- `npm run journal:dev` and `npm run journal:prod` switch that URL between hot-reload dev and production.
- One-time setup: enable Tailscale Serve for the tailnet, then `npm run setup:tailscale-https`.
- OpenClaw says "gateway token missing" or "pairing required": take the token from `systemctl --user cat openclaw-gateway`, paste it in the Control UI's settings, then run `node ~/projects/openclaw/dist/index.js devices approve`. Pairing is per origin: the :18443 URL counts as a new device.
- Omi worker: needs ffmpeg. To re-plan permanently failed batches, stop agentic-journal-omi-worker first, then edit the day's status file under the Omi transcripts data folder (a running worker overwrites it).
- Vertex bills the credits project. That project needs the Vertex AI API enabled and a service account with roles/aiplatform.user (plus storage roles for the Omi bucket); the path of its JSON key goes in GOOGLE_APPLICATION_CREDENTIALS, with GOOGLE_VERTEX_PROJECT and GOOGLE_VERTEX_LOCATION beside it.
