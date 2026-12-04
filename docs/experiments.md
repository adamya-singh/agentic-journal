# Experiments

`/experiments` is the record of a project's experiments, shown on Sunrise's sky.

- **The sky** is Sunrise's own engine (`src/components/sunrise/engine.ts`), given the record as
  `src/lib/experiments/sunrise.ts` reads it. The sun is today. Each active direction of work is a slice. Running
  experiments sit nearest the sun, then the ones that need him (a new result he has not reviewed, a follow-up flag,
  one ready to queue), then each direction's latest result, then other results from the last two weeks. The engine holds 16 things, so the sky holds at most that many.
- **The Planned box** (`PlannedBox.tsx`) sits at the right of the sky, under "+ Experiment". Planned experiments are
  not on the sky: they wait in the box, by number, so the next to do is first. Shut, it shows "Planned · N", the first
  three and "+N more"; pressed, all of them, scrolling inside the box (Escape, a second press or a press anywhere else
  shuts it). On a phone it is a chip beside "+ Experiment" until pressed. Pressing a line opens that experiment's
  workspace. With nothing planned there is no box. An experiment that is `ready` (its launch plan's rehearsal passed)
  leaves the box for the sky, marked "Ready to queue": it is still planned and has not run. One marked ready whose
  plan can't be sent is placed as planned again, back in the box with "needs a rehearsal" (or "no launch plan" when
  the plan was removed). `plannedBox` and `placedStatus` in `sunrise.ts` decide this from `planReadiness()`
  (`launches.ts`), which reads the Journal's own `launches.json` and asks the training machine nothing. Every planned
  experiment stays in the record under the horizon.
- **Under the horizon** (`ExperimentHistory.tsx`) is the whole record: the experiments on the sky first, above a bar, then everything else, newest at the top and the project's start at
  the bottom, one line per direction beside the timeline. "One line" pulls the strands together: every experiment in
  order down the timeline, left and right of it in turn, each tied to it in its direction's colour (remembered in the
  browser).
- Pressing an experiment anywhere opens the same workspace a task gets (`TaskPane`, with `record`): the Work
  surfaces, web tabs and chats with OpenClaw, kept under the id `exp-<number>`. The head of its brief is
  `ExperimentPane.tsx`: the 3D picture, the result, the network, notes, groups, the follow-up flag, its outcome and
  its fields. `/experiments?open=36` opens one directly.
- **A new result waits on him.** When an experiment stops running and gets its outcome (`update` moving its status
  to worked, didn't work, partly or finding), the store keeps when (`resultAt`) and it reads "New result" until he
  opens it and presses **Mark reviewed** at the top of its Write-up tab (`reviewedAt`; `needsReview` in
  `lib/experiments/types.ts`). Until then it is on the sky's second ring with a small light on its form, listed in
  the "New results" box above the Planned box (whether or not its direction is on the sky), lit and tagged on its
  card under the horizon (with a "New results" filter while there are some), and tagged in its workspace
  (`ReviewMark.tsx`). Once reviewed the tab says "Reviewed Dec 3", with "Mark as new again". An outcome he sets
  himself in the brief is not new to him (`seen`); going back to running or planned drops both times. Results from
  before this was kept have no `resultAt` and are not new.
- The workspace's services learn of an experiment through `lib/experiments/brief.ts`: `loadTaskBrief` answers with
  the experiment's brief, and `workspaceRef` (brief/build.ts) lets the work and workspace stores accept its id.
  Experiments are not tasks: they are on no list and cannot be handed to OpenClaw's task work, done or let go.

## On the GPU

Between the sky and the history is the GPU's queue as a line (`GpuQueue.tsx`): the GPU at the left, then the
experiment running on it (cream), then the ones waiting, in order, with arrows toward the GPU. Pressing one opens its
workspace. Each shows one segment per stage (green done, red failed or skipped), and the running one its stage, its
job and how long is left.

`GET /api/experiments/queue` answers with the line (`GpuQueueView` in `lib/experiments/queue.ts`). The page asks every
20 seconds while it is in view; the server keeps a reading 15 seconds. `lib/experiments/queue-read.ts` reads the
training machine over ssh (`win11`; `GPU_QUEUE_HOST` names another) with one read-only command: `nvidia-smi`, the task
spooler's list (`tsp -l`), the start time of each running job and of each waiting experiment's first job, and the
machine's processors (`/proc/stat`, twice, half a second apart) and memory (`/proc/meminfo`).
`GPU_QUEUE_DISABLED=1` turns the read off; `GPU_QUEUE_FIXTURE=<file>` reads what the machine would send from a file.

How the list becomes a line (`buildQueue`):

- A queue script ends an experiment's jobs with an `[analysis]` job that names their ids (`--jobs 513-541`, or
  `--stage analysis 290-428`). While that job has not run, those jobs are one place in line. Waiting jobs outside any
  such range are grouped by the first word of their label and shown with a dashed border, not pressable.
- A place is an experiment of the record when the experiment's details, notes or write-up name the analysis job's
  queue script, note or results folder (`queue_zero_shift_20261129.sh`, `zero-shift-20261129`). Only running, ready and
  planned experiments are looked at, and a ready or sent one's launch plan (its script and results folder) counts as
  its text. One script can queue several experiments (`queue_vla_baselines_20261129.sh
  smolvla`, `… pi05`): the script with its first argument is tried first, and a name that several experiments hold
  decides nothing. The `--experiment` number is believed only when nothing else matches.
- A stage is the second word of the jobs' labels (`zs-eval-base_s202-3deg` is `eval`), in the order they were queued.
- Times with "about" are estimates: each waiting job is given the mean time of the finished jobs of its kind in its
  own experiment, or of that kind in any experiment when none of its own has run. Up to three jobs nothing like which
  has run (a report, a gate) are counted as no time; more than that and no estimate is shown.

### The GPU's workspace

Pressing the GPU at the front of the line opens its workspace (`GpuWorkspace.tsx`; `/experiments?open=gpu`): the one
a task gets, under the id `exp-gpu`, with chats, and one sheet, **History**. The sheet is one graph of the last
1 hour, 6 hours, 24 hours, 7 days or 30 days. The GPU's utilization is drawn at first; its memory, heat, power and
fan are switched on beside it, and so are the machine's processors (all together, and the busiest one: one pegged
core of sixteen is 6 % of the machine and can still be what the GPU waits on) and its own memory. Every line is a percent of its own limit, so they share one scale: memory of what the card
has, heat of 93 °C (where a 3090 slows itself down, `HEAT_LIMIT`), power of the card's power limit. Pointing at the
graph gives the real values, and the experiment that was on the GPU then. Under the graph a strip shows what was on
it over the same time; pressing a stretch opens that experiment. The line breaks where nothing was read. "Table"
shows the same readings as rows; "Pause" stops the 15-second refresh.

The readings are kept by the server (`startGpuSampler` in `queue-read.ts`, started in `instrumentation.ts`): one
every half minute, each a line of `experiments/gpu-history/<day>.jsonl` under the backend data dir,
`[time in s, busy %, memory MiB, heat °C, power W, fan %, what was on it, processors busy %, machine memory MiB,
busiest processor %]` (`gpu-history.ts`; lines from before Nov 29 2026 02:50 have no machine part). What was on it is the
running experiment's id, `~name` for jobs not in the record, or null. Days older than 30 are dropped.
`GPU_HISTORY_DISABLED=1` (or `GPU_QUEUE_DISABLED=1`) turns the keeping off. While the Journal is down or the machine
does not answer, nothing is read and the graph has a gap.

`GET /api/experiments/gpu?hours=6` answers with `queue` (the line now), `history` (360 evenly spaced points, each the
mean of its readings, the stretches of what was on it, and the limits) and `week` (hours working over 10 % busy,
idle, not read, and the most memory). A chat in the workspace is told the newest reading, the week, and where the
readings are kept (`gpuBrief` in `brief.ts`).

## Write-ups

An experiment's workspace opens on one tab of its own, **Write-up** (with its launch panel at the top when it has
a launch plan: see Launch below; and the charts of its runs before the text: see Charts below) (`WriteupTab` in
`ExperimentWork.tsx`, given to `TaskPane` as `sheets`).

When the write-up has a post (`post`, drawn by `ExperimentPost.tsx`), the tab is the status line (`run.state`,
`run.line`) and that post; no other field is shown. A post is the research-log entry with its charts: a title (the
question), a TL;DR and up to 12 sections, in the order Problem, Experiment, Predictions, Outcome, one "Why" per
mechanism, Can I trust it?, Takeaway, What next, How it ran. Each section has a `name`, a `gist` (a sentence or
two: all that shows at first), a `story` (one zoom in) and a `detail` (two zooms in, may be empty). He zooms one
section with its − and + or by pressing the gist, and all of them with the Gist / Story / Everything control, which
stays in view and keeps the section he is reading in place. `story` and `detail` are lists of blocks: `text`
(markdown), `listing` (fixed-width lines; the result word of each line is coloured: ok, failed, trouble, running, waiting), `table`, `command`, `files`,
`predictions` (what was written down before the run, each `held`, `failed`, `half` or `open`), `checks` (what makes
it fair and its limits), `next` (follow-ups, each one press from being an experiment) and `figure` with a
`caption`. A figure is `bars` (a scoreboard out of `of`), `lines` (curves, with `marks` for level lines, `end`
labels and `callouts`), `outcomes` (a grid of small bars, one per try, each character of a cell a `legend` code) or
`columns` (one upright bar per case). Colours are tones: `accent`, `blue`, `soft`, `grey`, `good`, `bad`, `warn`.
The numbers in a figure are read from the run's files by whoever writes it, with code.

A write-up with no post shows as it did when there were two tabs, one under the other: the short version
(question, what is measured, outcome), the setup, one block per part (why, what we did, what was predicted and
whether it held, a table with its baseline rows, the conclusion), "Can I trust it?", what it means and what next,
and the research-log entry, folded; then the status line, links to videos and curves, the command, the stages,
housekeeping and the files.

The work's own tab appears beside it once there is work in it; web tabs open as before. The "Ask OpenClaw"
buttons open a new chat with the question written in it, for him to send.

The content is the experiment's write-up (`Writeup` in `lib/experiments/types.ts`), kept in
`experiments/writeups.json` (`lib/experiments/writeups.ts`; `seed-writeups.ts` has experiment 53's). Whoever
analysed the run writes it: `PUT /api/experiments/writeup` with `{id, writeup}` replaces the whole write-up
(`writeup: null` removes it), `GET /api/experiments/writeup?id=53` reads it. Every field may be left out. A table's
rows are `{cells, mark}` with `mark` `'baseline'`, `'ours'` or `''`; a prediction's `result` is `held`, `failed`,
`half` or `open`; a stage's `state` is `done`, `trouble`, `running` or `waiting`; a `watch` link is http(s) or empty.
An experiment with no write-up shows what the record says and a request to copy for whoever will write it. A chat's
first turn carries the write-up's outcome and conclusions (`writeupSummary`).

Every experiment has a 3D picture (`picture`, a key of `scene-library.js`) and may name the network it trained
(`model`). `scenes.ts` draws them all with one off-screen WebGL renderer, copied onto 2D canvases, and only while
they are on screen. On the sky a form's picture is a `media` part whose look is `scene:<key>`: `lib/shapes/render.ts`
draws it as an empty canvas and the page starts the scene on it.

The record is `experiments/experiments.json` under the backend data dir (`src/lib/experiments/store.ts`). A machine
with no file starts from `seed.ts`, the SO-ARM-101 record as of 2026-11-22, and writes the file on the first change.

`GET /api/experiments` returns the record, the sky and the Planned box (`planned`: ids with a hint). `POST /api/experiments` makes one change and returns both
again: `{op: 'update', id, patch, seen?}`, `{op: 'review', id, reviewed: true | false}` (false has a result wait for
him again), `{op: 'create', experiment?}`, `{op: 'remove', id}`,
`{op: 'direction', id, active: true | false | null}`, `{op: 'add-direction', name}`.

A direction is on the sky when its `active` is true. Left unset, it is on the sky while it has an experiment running
or one from the last three weeks.

The engine takes a fourth argument, `EngineOptions`, for a page other than home: ring names, the word on the sun,
one side only, a picture on every form, the quiet headline, the line under it, the workspace's width. Home passes none and is unchanged.

## Launch

An experiment can be kept ready to queue under its record, and sent to the GPU's queue with one press. Its panel
sits at the top of the Write-up tab (`LaunchPanel.tsx`); an experiment with no launch plan shows no panel.

- **Ready.** Whoever rehearsed the queue script on the training machine saves its plan: `PUT /api/experiments/launch`
  with `{id, plan}` (`LaunchPlan` in `lib/experiments/launches.ts`; `plan: null` removes it). The plan is the script
  and its arguments, the number of jobs and GPU hours, the stages, the rehearsal (when, whether it passed, the hash
  of what was rehearsed, up to 64 checks), the W&B project and up to 6 charts (shown by the charts band: see Charts). A planned experiment becomes
  `ready` ("Ready to queue"). Saving the plan again starts over from ready; while it is being sent, is in the queue,
  or its answer was lost, the plan can't change (409). The panel shows the jobs and hours, the rehearsal's checks,
  the stages (folded) and **Send all N jobs to the queue**, which is off with a reason when the rehearsal did not
  pass ("Rehearse again: the script changed") or sending is turned off here.
- **Send.** The button asks first, inline: end of the queue (the default) or next, after the job running now, with
  how many jobs it goes behind and when it should start, from the queue's estimates. `POST /api/experiments/launch`
  `{id, action: 'send', planSha, position: 'end' | 'next'}` sends it: `planSha` is the hash `GET` answered with, so a
  plan changed since the page read it is not sent. Ready becomes sending at once, so a second press gets 409 and
  only one command reaches the machine. The Journal runs one fixed command there, over the same ssh the queue is
  read with (`launch-pc.ts`; the host is `GPU_QUEUE_HOST`, `win11` unless set):
  `cd <LAUNCH_ROOT> && tools/journal_launch.sh send <NN> <launchId> <end|next>`. The number must be 2 or 3 digits,
  the launch id is a UUID the Journal made, the position one of those two words; nothing the browser sends is put in
  the command. A queued receipt makes the experiment `running` from the day it was sent.
- **Agents send too.** OpenClaw or a Claude session may send a ready experiment, but only when he asked it to in
  words: `GET /api/experiments/launch?id=NN` to read `launch.planSha`, then the same `POST` with that `planSha` and the
  position he asked for (`end` unless he said next). There is no other way in and no passphrase.
- **What came back.** `@@launch {json}` on the command's stdout is its receipt. Queued: the panel follows its place
  in line ("Queued · jobs 460–506 · 158 ahead · starts about Dec 6"), then the running job ("Running · job 471
  (train s202) · 12 of 47 done · about 26 h left"), then "Finished · 47 of 47 jobs · analysis ran". Its place is the
  queue node whose `[analysis]` job is the receipt's `analysis` (else the node over `first`–`last`); its jobs are
  counted from the same `tsp -l` read. A failing script is "Not queued: {its words}. Nothing was sent." with Try
  again when the receipt says `retry`. ssh failing (exit 255) or no receipt before the command started is "the PC
  did not answer: nothing was sent", ready again. Silence after the command started (the Journal prints a marker
  line first) is "Sent, but the PC's answer was lost." with **Check again**, which runs
  `tools/journal_launch.sh check <NN> <launchId>`: the receipt if it was queued, `"no receipt"` (back to ready) if
  not. A failure receipt that says the queue script is still running there (`"inProgress": true`, or an error with
  "still running" in it: the PC waits 100 s and then lets the script finish on its own) is unknown too, never ready,
  so Send is not offered while the first send is finishing. A failure with `retry: false` may have queued something;
  the panel shows it as "Stopped" with the PC's own words and no Try again. A send that never finished here (the server stopped) reads as lost after 10 minutes. Every step is in the
  launch's `audit`.
- **Finished.** Failed jobs show in red with their labels. Once the analysis has run and the write-up has a post,
  the panel is one line.

`GET /api/experiments/launch?id=NN` answers with `MonitorView` (the launch with its `planSha`, why it can't be sent
and its place in line), or null. The launches are kept in `experiments/launches.json` under the
backend data dir.

## Charts

At the bottom of the Write-up tab, under the text, is the charts band (`RunCharts.tsx`): the few metrics the
experiment's runs logged that are worth looking at, all of them, one wide chart under the other, each with its
caption. Under the status line at the top is **Open in W&B ↗**, a link that opens the experiment's group on W&B in a
new tab (the project when no group is named), and "Charts ↓", which scrolls to the band. W&B's own page is not
framed in the Journal. The numbers are the ones W&B has: every run writes each scalar it logs there to
`metrics.jsonl` in its own folder too, and the Journal draws the experiment's runs from those files. Only the
baseline line is read from W&B itself (below).

- **Which charts.** `PUT /api/experiments/charts` with `{id, charts}`, where `charts` is `{results, wandb: {entity,
  project, group}, charts: [...]}` (`ChartsSpec` in `lib/experiments/charts.ts`; `null` removes them). Up to 8 charts,
  each as a launch plan's (key, title, metrics with one `*` at most, x, a `runs` glob, `lineBy` run or metric, `log`,
  `good`, `marks`), with a caption of up to 300 characters. They are kept in `experiments/charts.json`. Whoever queues
  an experiment chooses them, so the band is there from the first logged step; whoever analyses it once it is over
  chooses them again, from every metric the runs logged, with captions that say what each curve showed. An experiment
  with none shows its launch plan's charts; one with neither has no band.
- **When they are read.** Planned or ready: nothing has run, there is no band. Running: every 45 seconds while the
  tab is in view ("Updated 40 s ago · Pause"), the server keeping a read 30 seconds. Over: read once and kept
  (`experiments/monitor/<id>.json`); the kept ones are shown until other charts are chosen or he presses "Read
  again" (`?fresh=1`).
- **How.** Through the training machine's read-only sandbox: `cd <LAUNCH_ROOT> && tools/pc_read.sh
  'tools/journal_metrics.py <NN>'`, with `{"metrics": [...], "x": "03_training/step", "maxPoints": 300}` on its stdin,
  answering one line `@@metrics {"ok": true, "runs": [{name, state, step, steps, wandbUrl, updatedAt}], "series":
  [{run, metric, points: [[step, value], …]}], "readAt": …}` or `{"ok": false, "error": "…"}`. There the results
  folder comes from `notes/journal-writeups/<NN>.charts.json`, or the launch file. A chart takes the runs its `runs`
  glob matches (`*`, `?`; empty is every run) and the metrics it names (exact, or one `*`), one line per run (or per
  metric). A chart of up to three runs has their "W&B ↗" links (`wandbUrl`, https only). When the machine does not answer, the last charts read are shown with a stale note.
- **The baseline.** `charts` may name `baseline: {label, runs}`: up to 8 runs, by their W&B display names in the same
  project, that every chart of the experiment is compared against ("52M ACT baseline"). Each chart with exactly one
  metric draws that metric of those runs as one dashed ink line, the mean of the runs where every one has a value. A
  chart says `baseline: "none"` to have no line (a metric the baseline cannot be compared on), or lists the metrics
  whose mean is the line (`03_training/loss` of a VAE run includes the KL term, so against runs without one the
  line is the mean of the six `03_training/loss_<joint>`). A chart of several metrics has no line unless it lists
  them. The runs are read from W&B (`lib/experiments/baseline.ts`, GraphQL `sampledHistory`, the key in
  `WANDB_API_KEY`; `WANDB_DISABLED=1` asks nothing), because the training machine keeps the logged numbers of recent
  runs only. They are over, so they are read once and kept (`experiments/monitor/<id>.baseline.json`) until other
  runs or charts are named or he presses "Read again". With no key, or when W&B does not answer, the charts have no
  baseline line and are otherwise whole.
- **How a chart is drawn** (`lib/experiments/chart-view.ts`, pure functions; `components/experiments/chart-engine.ts`,
  the canvas and its gestures, no React). Each chart is its title, one line saying why it is drawn the way it is,
  the key, the plot and the caption; everything else is behind "Adjust". The view is chosen per chart:
  - a metric that does not vary (under 1 %) is a number, not a plot;
  - a noisy one (the median step is over 0.4 of the spread between its 10th and 90th percentile) is linear with a
    long average (0.9), a calmer one of 40 points or more a short one (0.6); with up to four coloured lines and the
    short average the raw curve is faint behind;
  - a held-out loss with a baseline (log, lower is better, under 40 points) is drawn as a multiple of the baseline;
  - more than 8 runs: when one setting in the run names decides where the runs end (it explains 0.35 or more of
    the variance of their last values), every run is drawn in that setting's colour; otherwise one line per setting,
    the median of its seeds, with the seeds' spread shaded when there are up to three settings. One setting with
    several seeds shows every seed.
  The y axis is fitted to the lines after the first tenth of the steps, a run far above the others leaves the top
  with a note, and the bottom of a log axis reaches a numbered gridline when the lines end in its lowest third.
  Ticks are round (1, 2, 5). Up to 8 colours in a fixed order; the baseline is dashed ink, averaged at least as long
  as 0.85 once it has 40 points. The key drops the words every run name shares; pressing a name hides its line. A
  chart of up to three runs has their "W&B ↗" links under it. "Adjust" offers the y axis (linear, log, × reference,
  above best), the x axis (linear, log), the lines (every run, one per setting, coloured by a setting) and the
  smoothing. What he chose there, the view, and the lines hidden or pinned survive the 45-second reading. The charts
  follow the dark theme: their colours are the `--xc-` tokens of `experiments-css.ts` (a dark set under `.dark`,
  read by the canvas too), and a chart on screen redraws when the theme changes.
- **Moving in a chart.** Drag pans; two fingers on a trackpad pan (sideways always, up and down once the chart is
  zoomed in y, so the page still scrolls past a chart at rest); Ctrl/⌘ + scroll or a pinch zooms at the pointer
  (over the left gutter only y, over the bottom gutter only x); Shift + drag zooms to a box; double-click, or 0,
  resets; + and − zoom; the arrow keys pan. On a phone one finger scrolls the page and reads values, two pan and
  pinch. The charts of one band share their x range and their cursor: pointing at a step in one marks it in all,
  with every line's value at that step. A click pins the line. Over a chart Ctrl/⌘ + scroll and Ctrl/⌘ + − 0 zoom
  the chart, not the workspace's tab (the engine takes the wheel on window in the capture phase; `TaskPane.tsx`
  leaves the keys to a chart that is pointed at or focused). The post's own figures (`Lines` in `ExperimentPost.tsx`) are not drawn this way.
- `GET /api/experiments/charts?id=NN` answers with `ChartsView` (where they came from, the W&B address, whether it
  has started and is running, its runs and charts), or null. A chat in the workspace is told the W&B address and
  which metrics are drawn, and its baseline (`chartsSummary`).

Settings: `LAUNCH_ROOT` (the SO-ARM-101 checkout on the training machine, `/home/win10ubuntu/projects/SO-ARM-101`
unless set), `LAUNCH_DISABLED=1` (the button is off: "Sending to the queue is turned off here"; the route answers
403), `MONITOR_METRICS_FIXTURE=<file>` (read what `journal_metrics.py` would print from a file, for a test instance;
`GPU_QUEUE_FIXTURE` does the same for the queue). `scripts/experiment-launch.test.ts` plays the training machine with
a stand-in ssh (`CODE_AGENTS_SSH`).

To check the launch end to end: rehearse a small queue script on the training machine and `PUT` its plan with one chart;
open the experiment, press Send, choose "End of the queue" and **Queue them**; `tsp -l` on the machine shows the jobs
and the panel says Queued with their ids; press Send again from another tab (409); once a run logs, its chart appears
within a minute; stop ssh (or set `GPU_QUEUE_HOST` to a name that does not resolve) and the charts stay, marked stale.
