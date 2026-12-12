# Experiments

`/experiments` keeps the experiments of his projects, one record per project, and shows one project at a time on
Sunrise's sky (see Projects below). Everything in this section is about the project showing.

- **The sky** is Sunrise's own engine (`src/components/sunrise/engine.ts`), given the project's record as
  `src/lib/experiments/sunrise.ts` reads it. The sun is today. Each active direction of work is a slice. Running
  experiments sit nearest the sun, then the ones that need him (a new result he has not reviewed, a follow-up flag,
  one ready to queue), then each direction's latest result, then other results from the last two weeks. The engine holds 16 things, so the sky holds at most that many.
- **The Planned box** (`PlannedBox.tsx`) sits at the right of the sky, under "+ Experiment". Planned experiments are
  not on the sky: they wait in the box, in the order they were planned, the oldest first (they have no number to sort
  by: see Numbers below), each line led by its planned number ("P13", quiet: see Planned numbers below). It shows
  "Planned · N"; pressing it opens the Planned workspace (below). With nothing planned there is no box. An experiment that is `ready`
  (its launch plan's rehearsal passed) leaves the box for the sky, marked "Ready to queue": it is still planned and
  has not run, and has no number either; its card is named "P13 · question". One marked ready whose plan can't be sent is placed as planned again, back
  in the box with "needs a rehearsal" (or "no launch plan" when the plan was removed). `plannedBox` and
  `placedStatus` in `sunrise.ts` decide this from `planReadiness()` (`launches.ts`), which reads the Journal's own
  `launches.json` and asks the training machine nothing.
- **Under the horizon** (`ExperimentHistory.tsx`) is the project's record of what has run: the experiments on the sky first, above a bar, then everything else, newest at the top and the project's start at
  the bottom, one line per direction beside the timeline. A planned experiment, or one ready to queue, is not on the
  timeline: it has not run, so it has no place in its order yet. It is in the record all the same
  (`ExperimentsView.experiments` carries every experiment; the page leaves the unstarted ones out of the timeline). "One line" pulls the strands together: every experiment in
  order down the timeline, left and right of it in turn, each tied to it in its direction's colour (remembered in the
  browser).
- Pressing an experiment anywhere opens the same workspace a task gets (`TaskPane`, with `record`): the Work
  surfaces, web tabs and chats with OpenClaw, kept under its workspace id, made from its key (see Numbers):
  `exp-<key>` in SO-ARM-101, `exp-<project>-<key>` in another project (`exp-qwen-00`; see Projects). A planned
  experiment's chats are still there once it starts, as its key does not change. The head of its brief is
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
  the experiment's brief, and `workspaceRef` (brief/build.ts) lets the work and workspace stores accept its id. The
  brief names the project and where its checkout is on the training machine, so a chat looks in the right one, and
  says the experiment's number ("Experiment: 81, Dec 9") and, when that is not its key, its key once, as what tools
  file it under. A planned one's says its planned number ("Experiment: P13, planned, no number yet …") and its key,
  with one line that he calls it P13 and that API calls send the key 9013. Experiments are not tasks: they are on
  no list and cannot be handed to OpenClaw's task work, done or let go.

## Numbers

An experiment's number is the order it was run in, so it is given when the experiment **starts**, not when it is
planned: nobody knows yet when a planned experiment will be run. Until then it has no number, and the page and
everything the Journal writes about it (its card on the sky, the Planned box, its brief, the GPU's brief) name it by
its planned number and its question ("P13 · question"; see Planned numbers below). `shownNumber`, `numbered` and `unstarted` in `lib/experiments/types.ts` decide this. The numbers
on the timeline run without gaps, and the next experiment to start, whatever it is, gets the number after the last
one that ran (the cleanup below closes a gap if one appears).

- **Its key.** Every experiment has a key, its `id` in the record: digits, given once and never changed. Its
  write-up, launch plan, charts, kept chart readings (`monitor/<key>.json`) and workspace (its chats and tabs) are
  filed under the key, and the training machine's tools are given the key (they take digits only, and name their
  files `<NN>.json` by it). An experiment made as planned or ready to queue gets the next free key from 9001 up in
  its project (`PLAN_KEYS_FROM`); one made running or with an outcome gets the next number as its key, as before.
- **The number at the start.** When an experiment is first sent to the queue (the training machine's receipt says
  it was queued: it becomes running) or its status first moves from planned or ready to running or an outcome by
  any other path, whichever comes first, it is given the next number. Ready to queue is not started: no number. The
  next number is one more than every number held, which is every started experiment's number, every number kept by one put
  back to planned, and every key under 9001. It is kept in the record as `number`. Put back to planned it shows no
  number but keeps the one it had, so starting it again does not renumber it (`updateExperiment` in `store.ts`).
- **Planned before this was so, and the cleanup.** The experiments planned before Dec 7 2026 (SO-ARM-101's 64 to 81,
  77 ready) have an old number as their key, and the timeline has a gap: 00 to 63, then 70. Until the cleanup is run
  the Journal is safe with them as they are: they show no number while they wait, one that starts has its key as its
  number (nothing is written for it), and the next number is one more than the largest of every started
  experiment's number and every key under 9001, so their numbers are never handed to another (SO-ARM-101's next is
  82). Reading never writes. **The cleanup** (`scripts/migrate-experiment-plan-keys.ts`; `npm run
  migrate:experiment-plan-keys` is a dry run: it only says what it would do; `-- --write` does it; `-- --data-dir
  <dir>` points it at a copy; `-- --rewrites <file>` adds text rewrites, below) does two things in one run, in
  every project:
  - It gives every planned or ready experiment whose key is under 9001 a plan key, in the Planned box's order (64
    becomes 9001, 81 becomes 9017), and takes back the number kept by one put back to planned (it is given a new
    one when it starts).
  - It closes the gaps: the started experiments, in the order of their numbers, are numbered on from the lowest one
    there is (00 stays 00), so 70 becomes 64 and the next to start gets 65. A started experiment whose key is under
    9001 has its number as its key, so its key moves too (70 becomes 64); one with a plan key keeps its key and only
    its `number` changes.

  Whatever key moves takes everything filed under it: the record (its `id` and every `buildsOn` naming it),
  `writeups.json`, `launches.json`, `charts.json`, `monitor/<key>.*`, the GPU history's stretches
  (`gpu-history/*.jsonl` says `70`, or `qwen:00` in another project), and every entry the workspace keeps under its
  workspace id in the stores of `tasks/` (its work, its chats, its chat's model, its tabs). The moves are made all at
  once, so a key another one takes (64 becomes 9001 while 70 becomes 64) is free when it is taken; a seeded write-up
  is never shown under another key. A planned one's chat keeps its OpenClaw session, whose name still says the old
  id; the Journal's own record of it moves, so it opens as before. A **started** one that moves and has chats (in
  `brief-chats.json`, `code-sessions.json` or `chat-runs/`) is refused, and so is a workspace id it would take that
  already has chats: those sessions call it by a number that is now another's or nobody's. The dry run lists the
  chats under every workspace id that moves or becomes another's.

  **Old numbers in text.** Text written before the run says "experiment 70" or "Experiments 64 and 65". The run lists
  every mention (the word experiment, experiments or exp followed by numbers, lists and ranges; a post's title that
  starts with its number; a training-machine file named by an old key) in the record's question, answer, numbers,
  details and notes, the write-ups and the charts, of a number that moved or no longer belongs to the experiment the
  text meant. `--rewrites <file>` is a JSON list of exact replacements made in the same run: `{ "project":
  "so-arm-101", "file": "experiments.json" | "writeups.json" | "charts.json", "key": "<its key before the run>",
  "from": "<exact text>", "to": "<the new text>", "count": <n> }` (`project` may be left out for SO-ARM-101). Each is
  matched against the text as it was before the run, in that experiment's entry of that file, where `from` must
  occur exactly `count` times; with `--write` one that does not, or one that would break a write-up's limits, refuses
  the whole run before anything is changed. A mention a rewrite covers is no longer listed. Mentions are only listed,
  never refused.

  It copies the files it changes into `experiments/backup-plan-keys-<time>/` first, writes the new ones beside them
  and renames them into place last (the GPU history, added to every half minute, is read again just before), and
  puts everything back if anything fails or a file changes meanwhile. It writes `experiments/plan-keys-<date>.json`:
  every key that moved, the planned ones given plan keys, the started ones renumbered, the numbers taken back and
  the rewrites applied. It refuses to write while an experiment of the project is running or one it would move has
  a launch in flight. Its last lines say what the next experiment to start is given in each project. It finds
  nothing to do the second time, and it can be run again whenever a gap appears (an experiment removed, or one put
  back to planned). It does not touch the training machine: it prints the files there named by an old key
  (`notes/journal-writeups/<old>.json`, `.charts.json`, `.launch.json`). For the Dec 7 2026 run a standalone script
  for the training machine, `pc_renumber.py` (Python, standard library only; not in this repo), takes the
  `plan-keys-<date>.json` record and that folder, renames those files in a safe order, makes the same rewrites where
  the same text is there, sets the `experiment` field of a `.charts.json` or `.launch.json` to its new key, and adds
  the mapping to the folder's README.
- **Planned numbers.** A planned or ready experiment is named among the planned ones by a number of its own, **P1,
  P2, …**, so he can say "P13" in the Planned workspace and its chats. It is not kept: it is made from the plan key,
  the key less 9000 (`PLAN_KEYS_FROM - 1`), so key 9013 is P13 and every project's first planned experiment is P1
  (Qwen's three from its seed are P1 to P3). So it never shifts when another starts or is deleted, and it is never
  given again: a project keeps the highest plan key it has given (`lastPlanKey` in its `experiments.json`, from the
  first plan or removal after this was so), and the next plan key is past it, so deleting the newest planned one does
  not hand its key, its P number or its workspace's chats to the next. It has nothing to do with the timeline's
  numbers: it is shown with a "P", in the page's quiet mono label (a dashed box on a card and at the head of its
  workspace), never as a timeline number is. When the experiment starts it is given its number and its P number is
  gone from the page; put back to planned it shows it again. One planned before plan keys (a key under 9001) has
  none. `planNumber`, `planKeyOf` and `shownLabel` (its number, else its P number) in `lib/experiments/types.ts`
  decide this. It is shown on the Planned box's lines, the Planned workspace's cards (and found by its Find), the head
  and title of the experiment's own workspace, the sky's "Ready to queue" card, "builds on" and "led to" links, and
  the GPU's line and workspace when a planned one is there.
- **A key or a number.** Everything that takes an experiment from outside takes any of the three: `POST
  /api/experiments`'s `update`, `review` and `remove`, `buildsOn`, the write-up, charts and launch routes, the GPU
  line's `--experiment N`, and `/experiments?open=`. The key is tried first, then the number a started experiment is
  shown by, then "P13" or "p13" as the key it is made from (it still reaches the experiment after it starts, so a
  chat that named it so keeps working); whatever was sent, files are read and written under the key. Each of those
  answers carries the experiment as `experiment`, with its key as `id`, its number as `number` (null while it has
  none) and its planned number as `plan` ("P13" while it is planned, else null), so a tool can tell which is which. A
  workspace id is always the key's.

### The Planned workspace

The Planned box opens a workspace of its own, `exp-planned` for SO-ARM-101 and `exp-<project>-planned` for another
project (`exp-qwen-planned`; `plannedWorkspaceId` in `types.ts`), kept like the GPU's: chats with OpenClaw and tabs,
in no record. It shows the project's planned experiments as cards, each with its planned number and no timeline
number; pressing a card opens that experiment's workspace, and "‹ Planned" brings him back to the Planned workspace.

On the page (`PlannedWorkspace.tsx`; `?open=planned` opens it): every unstarted experiment as a card, with its P
number in a quiet label at the right of its direction, the ones ready to queue first and then the box's in its order,
filterable by direction and by **Find** (`findsCard`: "P13", "p13" or "13" finds that one alone; other words are looked
for in the question, details and notes), with "+ Plan an experiment". A card opens that experiment in the same pane,
and its "‹ Planned" (or Escape, while it is unstarted) brings the cards back where he left them (the direction he
filtered by, what he typed in Find, and how far down he was). Moving between workspaces while the
pane is open is the page's alone (`goTo` in `ExperimentsView.tsx`): what shows in the pane is swapped in place and the
engine is not asked to open it again, which would shrink the pane into the sky and grow it out again. A started
experiment has no "‹ Planned"; when one starts while open, the control goes and its number appears.

A chat there is told (`plannedBrief` in `lib/experiments/brief.ts`) the project and its checkout, how many are planned,
and each planned experiment in the box's order, as "P13: question (direction; key 9013; builds on …; launch plan)":
its planned number, its question, its direction, its key, what it builds on (by number, or by P number for one that
has not started), and whether it has a launch plan and whether that plan's rehearsal passed; then the ones ready to
queue. A fact says what a P number is: how he names a planned one, P13 being key 9013, only for the planned ones and
gone when one starts, and that API calls send the key (the routes take "P13" too). Its notes say that a planned
experiment gets its number when it starts, how to change one or plan a new one, and as much of each one's details
("- P13: …") as fits in the 1,500 characters a chat's first turn carries.

### Asking OpenClaw about the whole project

On the sky, left of "+ Experiment", a quiet pill says **Ask OpenClaw about this project** (on a phone, its orb alone).
It opens the project's own chats with OpenClaw (`ProjectChat.tsx`): only the chats a workspace has (the list, one chat
open, the composer with its model and thinking pickers: `ChatsPanel`, `useTaskChats` and `ChatComposer` of
`WorkspaceChats.tsx`), in a pane at the right of the page, over it, under the site's header and the window's height
once the page is scrolled; on a phone the pane is the whole screen. The page stays as it is and usable beside it.
✕, Escape (a field gives Escape up first, so a draft is never lost to it) or the pill again close it; opening an
experiment's, the Planned or the GPU's workspace closes it, as showing another project does (each project's chats are
their own: the pill and pane are keyed by the project, so nothing of one is carried to the next). While OpenClaw
answers the orb breathes; while an answer waits on him the pill shows how many. The panel says "this project" where a
task's says "this task" (`ChatsPanel`'s `subject`), and offers project questions to start with.

The chats are kept like the Planned box's, under an id in no record: `exp-project` for SO-ARM-101 and
`exp-<project>-project` for another (`exp-qwen-project`; `projectChatId` and `projectChatOf` in `types.ts`), so no
project's id can be `project`. `experimentRef` and `experimentBrief` in `lib/experiments/brief.ts` know it, so the chat
route, its stores, the model picks and the history sync take it as they take the Planned box's. It has no Work or tabs:
the chat route tells it nothing about a workspace.

A chat there is told the whole project in its first turn (`projectBrief`): the project and its checkout; each
direction with how many ran, are running and are planned, and whether it is on the sky; how many experiments ran
(their numbers, how many run, new results he has not reviewed, flagged); every one that ran as "81 · Dec 9 · direction
· outcome: question → answer", the running ones and new results first, then the newest, as many as fit in 4,500
characters, the older ones counted with the calls that read them; every planned one as "P13: question (direction; key
9013)" (the box's order, then the ones ready to queue), with what a P number is; the GPU's line (what is on it now and
what of the project waits, from the server's last read of the queue when it is under ten minutes old, else the newest
kept reading); the calls that read more (a write-up, charts, a launch plan, his notes, the queue, the GPU's history)
and how to change or plan one; and, as its notes, his own notes on the project, newest first, as many as fit in the
1,500 characters a first turn carries of notes. SO-ARM-101's first turn is about 9,000 characters. It reads only the
Journal's own files: nothing of the project's checkout (Qwen's ChatGPT export is never read) beyond what the record says.

## Projects

The page serves several projects, one at a time. Each is its own record: its directions, experiments, write-ups,
launch plans, charts and notes. Two are there from the start: **SO-ARM-101**, the robot arm (id `so-arm-101`, the
first project), and **Qwen Feature Playground** (id `qwen`), his LLM project on the training machine at
`/home/win10ubuntu/projects/qwen-feature-playground`.

- **The switch** sits at the top-left of the sky: one pill per project, the one showing lit, each with how many
  experiments it has. A project not showing says what waits in it: how many are running, else how many new results
  he has not reviewed. Pressing a pill shows that project; "+" adds one by its name. A new project is empty and has
  no directions: its first experiment waits until he adds one under the horizon.
- **The address names the project showing.** `/experiments?project=qwen` shows Qwen Feature Playground, and
  `/experiments?project=qwen&open=00` opens its experiment 00 (`?open=gpu` the GPU's workspace). With no `?project`
  the page shows the project last looked at in that browser, else the first (SO-ARM-101); a project the Journal does
  not know falls back to the first, and the address follows him as he switches.
- **Where the files are.** The list of projects is `experiments/projects.json` under the backend data dir
  (`{version: 1, projects: [{id, name, order, root}]}`), written the first time a project is added; with no file
  the list is the two above. The first project's files are where they always were: `experiments/experiments.json`,
  `writeups.json`, `launches.json`, `charts.json`, `notes.json` and `monitor/` under `experiments/`. Nothing moves
  them, and reading never writes them. Every other project's files have the same names under
  `experiments/projects/<id>/`. `projectDir` in `lib/experiments/projects.ts` decides this for every part of the page.
- **Workspace ids.** An SO-ARM-101 experiment keeps the id it always had, `exp-62`, so every chat, tab and piece of
  work kept before projects still opens. Another project's is `exp-<project>-<key>` (`exp-qwen-00`). `exp-gpu`
  is still the GPU's, `exp-planned` (`exp-<project>-planned`) a Planned box's and `exp-project` (`exp-<project>-project`) the project's own chats'. `workspaceId`,
  `experimentOfWorkspace`, `plannedWorkspaceId` and `plannedWorkspaceOf` in `lib/experiments/types.ts` make and read
  them.
- **The `project` parameter.** Every route takes the project: as `?project=qwen` on a GET, as a `project` field in a
  PUT or POST body. Left out, it is SO-ARM-101, so the training machine's tools and OpenClaw's skills, which send bare
  experiment numbers or keys, work as they always did. A project there is none of is a 404 that says
  `There is no project "<id>".` `GET /api/experiments` answers with `projects` beside `data`: every project in
  order, `{id, name, count, running, fresh}` (`fresh` is how many new results wait). A new project is
  `POST /api/experiments` `{op: 'add-project', name, root?}`: its id is its name as a slug (never `gpu`, `planned` or `project`: "Planned" becomes `planned-2`), a name
  already used is refused, and the answer has the new id as `project` and its empty record as `data`.
- **One GPU for every project.** The line "On the GPU" is the same whichever project shows. A place in it belongs to
  a project when its jobs' commands run in that project's checkout (the path is in the `tsp` command); then only
  that project's record is searched for the experiment. When no checkout is in the commands, each project's record
  is tried as before, SO-ARM-101 first. Each place carries its `project`, and one of a project not showing says
  whose it is; pressing it shows that project and opens the experiment.
- **Notes.** At the foot of the page, under the history, are his own notes on the project showing, newest first.
  Pressing one edits it; an emptied note is gone. `GET /api/experiments/notes?project=qwen` reads them;
  `POST /api/experiments/notes` `{project, text}` adds one (1 to 20,000 characters), `{project, id, text}` changes
  its words (it keeps its date), and `{project, id, text: ''}` removes it. Each answers with the project's notes.
- **Qwen's start.** A machine with no Qwen files starts from `seed-qwen.ts`, as SO-ARM-101 starts from `seed.ts`: its
  three directions, experiment 00 (his ChatGPT export through the published SAE, with its write-up) and three planned
  ones (his TODO list as questions) with plan keys 9001 to 9003 (P1 to P3) and no numbers, so the first of them to start
  becomes 01, and the note he gave the project on Dec 7 2026, kept word for word. The files
  are written on the first change.
- **Launch tools.** Only SO-ARM-101's checkout has the Journal's launch tools today (`tools/journal_launch.sh`,
  `tools/journal_metrics.py`). A project without them has no launch plans: `GET /api/experiments/launch` answers
  null, saving a plan or sending is refused with the reason, and its charts are not read from the training machine.
  A project whose checkout gets them is marked `tools: true` in `projects.json`; its commands then run in its own
  `root`.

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
- A place is an experiment of a project's record when the experiment's details, notes or write-up name the analysis job's
  queue script, note or results folder (`queue_zero_shift_20261129.sh`, `zero-shift-20261129`). Only running, ready and
  planned experiments are looked at, and a ready or sent one's launch plan (its script and results folder) counts as
  its text. One script can queue several experiments (`queue_vla_baselines_20261129.sh
  smolvla`, `… pi05`): the script with its first argument is tried first, and a name that several experiments hold
  decides nothing. The `--experiment` number (a key, or a started experiment's number) is believed only when nothing
  else matches. Which project's records are
  searched, and in what order, is said under Projects.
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
running experiment's key (a bare number for SO-ARM-101, as every older line says it; `<project>:<number>` for another
project, `qwen:00`), `~name` for jobs in no project's record, or null. Days older than 30 are dropped.
`GPU_HISTORY_DISABLED=1` (or `GPU_QUEUE_DISABLED=1`) turns the keeping off. While the Journal is down or the machine
does not answer, nothing is read and the graph has a gap.

`GET /api/experiments/gpu?hours=6` answers with `queue` (the line now), `history` (360 evenly spaced points, each the
mean of its readings, the stretches of what was on it, and the limits) and `week` (hours working over 10 % busy,
idle, not read, and the most memory). A chat in the workspace is told the newest reading, the week, and where the
readings are kept (`gpuBrief` in `brief.ts`); it names the experiment on the GPU by its number ("experiment 82", with
"(key 9001)" when the key differs).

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

The content is the experiment's write-up (`Writeup` in `lib/experiments/types.ts`), kept in its project's
`writeups.json` (`lib/experiments/writeups.ts`; `seed-writeups.ts` has SO-ARM-101's experiment 53, `seed-qwen.ts`
Qwen's 00). Whoever analysed the run writes it: `PUT /api/experiments/writeup` with `{id, writeup, project?}`
replaces the whole write-up (`writeup: null` removes it), `GET /api/experiments/writeup?id=53` reads it (with
`&project=qwen` for another project's). `id` is the experiment's key or its number; it is kept under the key. Every field may be left out. A table's
rows are `{cells, mark}` with `mark` `'baseline'`, `'ours'` or `''`; a prediction's `result` is `held`, `failed`,
`half` or `open`; a stage's `state` is `done`, `trouble`, `running` or `waiting`; a `watch` link is http(s) or empty.
An experiment with no write-up shows what its record says and a request to copy for whoever will write it. A chat's
first turn carries the write-up's outcome and conclusions (`writeupSummary`).

Every experiment has a 3D picture (`picture`, a key of `scene-library.js`) and may name the network it trained
(`model`). `scenes.ts` draws them all with one off-screen WebGL renderer, copied onto 2D canvases, and only while
they are on screen. On the sky a form's picture is a `media` part whose look is `scene:<key>`: `lib/shapes/render.ts`
draws it as an empty canvas and the page starts the scene on it.

Each project's record is its `experiments.json` (`src/lib/experiments/store.ts`): SO-ARM-101's is
`experiments/experiments.json` under the backend data dir. A machine with no file starts from the project's seed
(`seed.ts`, the SO-ARM-101 record as of 2026-11-22; `seed-qwen.ts` for Qwen; a new project from nothing) and writes
the file on the first change.

`GET /api/experiments?project=<id>` returns that project's record, the sky and the Planned box (`planned`: keys with a
hint, in the order they were planned), and the switch's `projects`. `POST /api/experiments` makes one change to the project its body names
(SO-ARM-101 when it names none) and returns the same again: `{op: 'update', id, patch, seen?}`, `{op: 'review', id, reviewed: true | false}` (false has a result wait for
him again), `{op: 'create', experiment?}`, `{op: 'remove', id}`,
`{op: 'direction', id, active: true | false | null}`, `{op: 'add-direction', name}`, and
`{op: 'add-project', name, root?}` (see Projects).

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
  `cd <root> && tools/journal_launch.sh send <NN> <launchId> <end|next>`, where `<root>` is the project's checkout
  (`LAUNCH_ROOT` for SO-ARM-101, the `root` in `projects.json` for another). `<NN>` is the experiment's key (sent
  as its key or its number, the machine is told the key), and must be 2 to 4 digits, the
  launch id is a UUID the Journal made, the position one of those two words; nothing the browser sends is put in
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
and its place in line), or null. The launches are kept in the project's `launches.json` (SO-ARM-101's in
`experiments/launches.json` under the backend data dir). Every launch route takes `project` as the others do.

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
  `good`, `marks`), with a caption of up to 300 characters. They are kept in the project's `charts.json`. Whoever queues
  an experiment chooses them, so the band is there from the first logged step; whoever analyses it once it is over
  chooses them again, from every metric the runs logged, with captions that say what each curve showed. An experiment
  with none shows its launch plan's charts; one with neither has no band.
- **When they are read.** Planned or ready: nothing has run, there is no band. Running: every 45 seconds while the
  tab is in view ("Updated 40 s ago · Pause"), the server keeping a read 30 seconds. Over: read once and kept
  (`monitor/<id>.json` in the project's folder); the kept ones are shown until other charts are chosen or he presses "Read
  again" (`?fresh=1`).
- **How.** Through the training machine's read-only sandbox, in the project's checkout: `cd <root> && tools/pc_read.sh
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
  runs only. They are over, so they are read once and kept (`monitor/<id>.baseline.json` in the project's folder) until other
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
