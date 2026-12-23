# Task steps: finishing one thing sets up what follows

Plan of 2026-12-22, approved the same day. Being built on branch `task-steps`.

## What it is for

A recruiter screen (here: with Lakeview Systems) was held, and its transcript and notes were saved in the Journal. Days
later its task was still open and the job had no next step. The Journal can move a job from one step to the next
(`advanceThread`), but nothing that knew the screen was over called it, and it works for jobs only.

This makes that move a general part of tasks.

**The rule: a step finishes with evidence, and what follows is a dated step, a wait on someone, or nothing.** On a job
that happens by itself. On any other task Adamya presses Done on a card that shows the evidence (his decision of Dec 22).

For Lakeview Systems, saving the transcript would have finished the screen when it ended and left the job waiting on
Priya Raman for the live coding link, with the existing reply checks looking for the email.

## What is missing today

| Gap | Where it shows |
|---|---|
| The move exists only for jobs | `POST /api/tasks/progress` refuses `stepDone` and `nextStep` on any other task |
| Finishing a task moves nothing on | `completeTaskForDate` has one follow-up, the "assessment completed" record for an OA |
| Evidence does not reach the step | `saveNote` writes the casebook only; the late check's Accept calls `applyDoneAt`, not the move |
| What follows must have a date | `checkNext` refuses a next step with no day; a wait is a separate field a chat must remember |
| "Done" can mean only that time passed | `settleStates` (`lib/interviews/view.ts`) calls a past round done with nothing to show for it |
| General OpenClaw chats are not told | Only job chats and the task worker's skill mention `stepDone` |

## The design

### One move

`finishStep`, in a new `src/app/api/tasks/steps/`, takes over the general half of `advanceOn`:

```ts
finishStep({
  taskId,
  at?,                 // when it ended; else the end of its booked time
  evidence,            // one line: what shows it, with a link when there is one
  by,                  // 'openclaw' | 'email' | 'adamya'
  next?:               // left out = not known yet
    | { kind: 'step', text, dueDate, dueTimeStart?, dueTimeEnd? }
    | { kind: 'wait', on }             // one line: "Priya Raman, for the live coding link"
    | { kind: 'nothing' },
})
```

It completes the task at the time it ended, sets what follows, settles any open "did it take place?" question, and keeps
what Undo needs. As today: the same call twice changes nothing, and a meeting cannot finish before it starts unless
Adamya says so. A task with only a deadline can be finished before it, and with no time given it is finished now.

Through `POST /api/tasks/progress` there is no new wait field: `stepDone` with `nextStep` is a dated step, with
`waitingOn` a wait, with `nothingFollows: true` nothing, and alone not known yet. Two of them together are refused
before anything is written. `happened` keeps asking; its question carries the wait as well as a dated step.

After a move, the "## Progress" of the job or task says only what follows now: an old "Next" or "Waiting on" line goes.

### What a step belongs to

A step stays an ordinary task. What differs is where the next thing goes, so each kind supplies a small adapter:

| Belongs to | A dated next step | A wait | Also does |
|---|---|---|---|
| A job | Next step of its thread | On the job, as today | Interview and OA records (only for a step the application stores), round matching, employer emails |
| A project | A new task on the same list, and a stop right after this one (none when the timeline is full) | This task stays open and shows as waiting (`partDone`, as today) | Turns the stop green |
| Neither | A new task | Same as a project | Nothing |

Jobs and projects keep their own files. Merging those stores would be a larger migration and is not needed for this.
A job's last move stays in `threads.json`; the others go in a new `tasks/step-moves.json`,
each forgotten after a week. Undo is `POST /api/jobs/thread/advance/undo` for a job and `POST /api/tasks/steps/undo` for
the rest: the finished task opens again as it was just before, with OpenClaw's work on it (hands off, a draft to
approve), and the wait and Progress lines that stood before return. A next task goes only if the move made it and nobody
changed it since: with another text, note, day, time, a subtask or a task merged into it, it stays and he is told. Once he
reopened the finished step by hand, the move has nothing left to take back: Undo is refused and no longer offered. The
move is kept before what follows is set, so when that fails there is an Undo, and the same call again does only the rest.

### Who may finish a step

| | OpenClaw found evidence | Adamya says he did it | Neither |
|---|---|---|---|
| A step of a job | Done at once, with Undo (his rule of Dec 13) | Done at once | The Journal asks (`happened`) |
| Any other task | A "looks done" card; the task does not change | Done at once, with Undo | It stays open |

"Any other task" includes the stops of a project. No agent completes one on its own (`tasks.never-closes`): on Dec 22
Adamya first let evidence finish them, then chose a card he answers with one press. What was finished at once shows with
its Undo on the next step's form, or in OpenClaw's tray ("Moved on") for a week when no next step is on the sky.

**The card** says when it looks done, the evidence and what follows ("Next: …", or that nothing follows; nothing when it
is not known), with **Done** and **Not yet**. Done makes the whole move in one press: the task is finished, its Progress
line written, the next step made, and one Undo takes all of it back. Not yet leaves the task as it was.

- It is a record of the overdue check (`tasks/late-check/card.ts`, in `tasks/late-checks.json`), which already had the
  card, the evidence, what follows, and an accept that goes through `finishOnYes`. A work item would have needed a work
  record, which hands the task over, and there is none on a task he took back.
- It shows in OpenClaw's tray (its chip counts it), on the task's own form in the sky, and in the Overdue list when the
  task is overdue. One card per task: said again it stays one; new evidence joins it, also on an overdue check that is
  open; the worker's own "looks done" is not shown beside it, nor the card beside a "done, but when?" conversation.
- It goes when the task is finished, let go, removed or merged. Evidence he answered is refused if it is sent again.
  That goes by its words (case and punctuation aside), so the chat is also told not to rephrase it.
- What his Done would be refused for (a day that does not exist, open subtasks, a meeting still to come) is refused when
  the card is proposed. An answered card does not count as an overdue check, so those run as before.

Through `POST /api/tasks/progress`, `stepDone.proof` alone means the card. His own word goes in `stepDone.hisWords`,
quoted, and only that finishes such a task at once. The answer says which it was: `asked` (the card, still open) or
`advanced` (taken). `stepDone` with `waitingOn` still keeps the task open and waiting, at once.

### Every way in leads to it

| Way in | Change |
|---|---|
| Progress from any OpenClaw chat | `stepDone` and what follows are accepted on every task: a job's step moves on, any other task gets the card |
| Saving a casebook note | `interviews.ts note` and `POST /api/jobs/interviews` can say which step it finishes and what follows (`interviews/note-step.ts`). If they do not, and that round's step is still open after its start time, the reply says so with the command that finishes it, and the Journal asks once its booked time is over. `interviews.ts show` lists the job's steps with their task ids. The script saves the note itself and calls the server for the rest: with the server down the note is saved and the reply gives the command to run later |
| Accepting a late check or a "done, but when?" proposal | Goes through `finishStep` (`steps/yes.ts`); the late check may also propose what follows, and says so before he accepts |
| Done pressed on a task | Same completion as today, and a finished meeting step is recorded as held (`jobs/thread/held.ts`) |
| Employer email | Unchanged, through the job adapter |

**If what follows is not known**, a job is queued once for the existing task worker, which reads the casebook and email and
sets it. An ordinary task just finishes; nothing is asked. The five-minute pass decides this, for steps finished in any
way: the step was no online assessment (the employer writes next, and the job email run watches for that), nothing was
named, no other step of the job is open, it waits on nobody, no question or run is open on it, and the
job is neither over nor taken back ("hands off"). The claim's own `rules` tell the worker which step is done and the one
call that sets what follows, so its skill does not change. A wait set during a run stays when the run closes with `rest`.

### The five-minute pass catches the rest

A hook on completion is not enough. OpenClaw's Python CLI completes tasks by writing the files itself, and
`interviews.ts` writes notes with the server down. So the existing pass in `lib/server-timer.ts` also:

1. finds finished job steps whose records were never made, and makes them (as it already does for OAs). Its first run
   writes down every task already finished (`jobs/finished-steps.json`) and never touches those;
2. finds a meeting step still open 30 minutes after its end (an hour after its start when no end was booked), and asks
   once whether it took place, saying what it has ("A transcript was saved.", `jobs/thread/took-place.ts`). A step
   the application stores as an interview is one. So is a task a chat wrote down and linked to the job, when its words
   say the meeting itself and it has a start and an end time (`isMeeting` in `lib/interviews/thread.ts`): a task to
   prepare for the interview or to say thank you after it is never asked about. The same rule says which finished step
   shows that a round was held. Written down twice, by an email and by a chat, a meeting is asked about once. The question shows on Sunrise the same day and joins the next
   daily Telegram message. Only meetings that end after the pass's first run are asked about, and one is asked about
   again only when it moved to a later time;
3. takes a question away when its step was finished or let go elsewhere, or its meeting moved to a later time.

A task with that question open gets no late check. In the casebook, a past round with nothing written from it and no
finished step reads "not confirmed" instead of done, and is not counted as a call. Imported 2025-26 rounds stay as they are.

## Build order

Each stage is its own commit and leaves the app working.

1. **Move the code, change nothing.** `finishStep` and the job adapter; `advanceThread` becomes a thin caller. The four
   job-step test files and the `jobs.step-advances`, `jobs.thread` and `home.job-rail` checks must pass unedited.
2. **Waits and other tasks.** `next` accepts a wait; `progress` accepts it on every task; project adapter; Undo for both.
3. **Connect the ways in.** Late check, done proposals, plain Done, the CLI catch-up, and the one worker run for a job
   with nothing after it.
4. **Evidence.** Casebook notes, the same-day question, "not confirmed" rounds.
5. **Tell OpenClaw.** The chat rules in `task-chat.ts` say it to a task's own chat, where his plain word ("I did it")
   finishes a task at once. General chats read the `agentic-journal` skill, the task worker skill and OpenClaw's `AGENTS.md`.
   Those are live as soon as they are edited, so their changes wait in `.claude/skill-patches/task-steps/` and are
   applied after the deploy.
6. **Correct the job this began with** through the new move: finish the screen that is still open at the time it ended,
   and remove a wrong "interview completed" record. Production data, so only on his yes.

## How it is checked

Result tests, both accepted by him on Dec 22:

- `jobs.step-advances`, sentence widened to include waits, with new ways: a transcript saved from a general chat; a late
  check accepted; a step completed by the CLI; a round that passed with nothing saved asks the same day, once.
- New `tasks.step-follows`: "When a step of a project is finished, what follows shows on its timeline, dated or waiting
  on someone." Worth it because `tasks.project` checks only that the tasks show as one timeline, not that it moves on.

Before stage 3 is deployed, run the new pass on a copy of the real data and read every change it would make. The email
rules needed this on Dec 14, when the first real email was matched to the wrong round.

## Risks

- **Job steps work today.** Stage 1 moves them with tests unedited, and nothing else lands with it.
- **A loop or a lock.** `finishStep` completes a task, and completing runs the adapter. So the adapter's follow-up only
  writes records that are safe to write twice. It never calls `finishStep`, and never takes the applications lock, which
  an employer email already holds at that point.
- **Too many questions.** One per step, for meetings only, never again once answered.
- **A flood on the first run.** The pass starts from its first run after the deploy and leaves older steps alone, by id
  and not by date: a completion can be backdated.
- **Other work in progress.** The main checkout has uncommitted changes in `TaskPane.tsx`, and the `learn-principles`
  session is active. Build this in its own worktree.

## Not included

- Merging job threads and projects into one store.
- Closing a job's open tasks when it is rejected: a real gap, but a separate change.
- Repeating tasks and subtasks.
