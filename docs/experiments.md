# Experiments: what the code can't tell you

- Training machine: ssh `win11` (GPU_QUEUE_HOST), an RTX 3090 that slows itself at 93 °C. The SO-ARM-101 checkout is at LAUNCH_ROOT. tools/journal_launch.sh, tools/pc_read.sh and tools/journal_metrics.py live in that repo, not here.
- An agent (OpenClaw or Claude) may send a ready experiment only when Adamya asked in words: `end` unless he said next. There is no other way in and no passphrase.
- W&B is linked, never framed (the embed was rejected). The baseline is read from W&B because the training machine keeps the logged numbers of recent runs only.
- Whoever queues an experiment picks its charts. Whoever analyses it picks them again, with captions saying what each curve showed. Figure numbers are computed from the run's files with code, never typed.
- One pegged core of sixteen reads as 6% and can still be what the GPU is waiting on.
- Write-up fields: the zod schema in `src/lib/experiments/writeups.ts`.
