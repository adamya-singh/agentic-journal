#!/usr/bin/env node
// The Interviews casebook from the command line, for OpenClaw and one-off jobs.
// Writes go straight to the Journal's files (interviews/index.json + notes), so
// this works while the web server is down.
//   node scripts/interviews.ts list
//   node scripts/interviews.ts show --process <id|listing:ID>               (rounds with their ids, the job's steps with their task ids, notes, people)
//   node scripts/interviews.ts note --process <id|listing:ID> --title "…" --kind prep --round before --file notes.md [--author openclaw]
//        When the note shows a step of the job is finished (a transcript of the screen), say which, and what follows:
//          --finishes <step task id> [--ended ISO]   with one of  --waiting-on "Priya Raman, for the coding link"
//          --next-step "…" --next-date YYYY-MM-DD [--next-start HH:MM --next-end HH:MM]   --nothing-follows true
//        The Journal then marks the step done and sets what follows; it must be running for that, not for saving the note.
//        For a note already saved: --note-id <id> instead of --title and --file.
//   node scripts/interviews.ts round --process <id|listing:ID> --id <roundId> [--name …] [--at ISO] [--time "1:00 PM"] [--duration "15 min"] [--people "A,B"]
//   node scripts/interviews.ts person --process <id|listing:ID> --name "…" [--role …] [--email …]
//   node scripts/interviews.ts domain --company "…" --domain example.com [--if-missing true]   (also fetches the logo)
//   node scripts/interviews.ts domains --file companies.tsv [--if-missing true]   (one "Company<TAB>domain" per line; fetches the logos)
//   node scripts/interviews.ts missing-domains [--all true]                  (companies with no logo domain yet; --all adds every Jobs posting)
//   node scripts/interviews.ts logos [--force true]
//   node scripts/interviews.ts import-2025-26 [--from ~/.openclaw/workspace/interviews]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

// OpenClaw runs this from its own workspace, and the data dir otherwise follows the working directory.
process.env.BACKEND_DATA_DIR ||= path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'backend', 'data');
register('./test-alias-loader.mjs', import.meta.url);
const store = await import('../src/lib/interviews/store.ts');
const actions = await import('../src/lib/interviews/actions.ts');
const logos = await import('../src/lib/interviews/logos.ts');
const { talkSummary } = await import('../src/lib/interviews/talk.ts');

const [command = 'help', ...args] = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const need = (name: string) => { const v = opt(name); if (!v) throw new Error(`${command} needs --${name}`); return v; };
const out = (data: unknown) => console.log(JSON.stringify({ success: true, data }, null, 2));

async function listingSource() {
  const { readJobListings } = await import('../src/app/api/jobs/job-store-utils.ts');
  const { readJobApplicationsStore } = await import('../src/app/api/jobs/application-store-utils.ts');
  return { listings: readJobListings().listings, applications: readJobApplicationsStore().applications };
}

type SavedNote = import('../src/lib/interviews/types.ts').StoredNote;

/** The note with the process it is in, as the index has them. */
function savedNote(key: string, noteId: string) {
  const process = store.readInterviews().processes.find((p) => p.id === key || `listing:${p.listingId}` === key);
  const note = process?.notes.find((n) => n.id === noteId);
  if (!process || !note) throw new Error('Note not found');
  return { process, note };
}

/** Which step the note finishes and what follows, as the options say it. */
function noteStep() {
  const finishes = opt('finishes');
  return {
    ...(finishes ? { finishes: { taskId: finishes, ...(opt('ended') ? { at: opt('ended') } : {}) } } : {}),
    ...(opt('next-step') ? { nextStep: {
      text: opt('next-step'), dueDate: opt('next-date'), ...(opt('next-start') ? { dueTimeStart: opt('next-start') } : {}), ...(opt('next-end') ? { dueTimeEnd: opt('next-end') } : {}),
    } } : {}),
    ...(opt('waiting-on') ? { waitingOn: opt('waiting-on') } : {}),
    ...(opt('nothing-follows') === 'true' ? { nothingFollows: true } : {}),
  };
}

const STEP_OPTIONS = ['finishes', 'ended', 'waiting-on', 'next-step', 'next-date', 'next-start', 'next-end', 'nothing-follows'];

/**
 * The note is saved; what it does to its job's step is the server's to do (the tasks and OpenClaw's work are locked
 * inside it), so the Journal is told. When it does not answer, the output says what was not done and what to run again.
 */
async function tellJournal(processId: string, note: SavedNote, step: ReturnType<typeof noteStep>) {
  const names = Object.keys(step).length > 0;
  // Prep tells nothing about a step: the Journal is not asked.
  if (!names && note.round === 'before' && note.kind !== 'transcript' && note.kind !== 'post-mortem') return {};
  const journal = process.env.AGENTIC_JOURNAL_URL || 'http://127.0.0.1:3000';
  const quoted = (value: string) => (/^[\w:.+-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`);
  const again = `node scripts/interviews.ts note --process ${processId} --note-id ${note.id}${STEP_OPTIONS.map((name) => (opt(name) ? ` --${name} ${quoted(opt(name)!)}` : '')).join('')}`;
  const notDone = names ? 'its step was not finished and what follows was not set' : 'whether its step is still open was not looked at';
  try {
    const response = await fetch(new URL('/api/jobs/interviews', journal), {
      method: 'POST', headers: { 'content-type': 'application/json', origin: new URL(journal).origin }, signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({ action: 'note-saved', process: processId, noteId: note.id, ...step }),
    });
    const answer = await response.json().catch(() => null) as { success?: boolean; error?: string; data?: { step: { said: string; finished: boolean; asked: boolean } | null } } | null;
    if (!response.ok || !answer?.success) {
      return { said: `The note is saved, but ${notDone}: ${answer?.error ?? `the Journal answered ${response.status}`}. Correct it and run: ${again}`, finished: false };
    }
    return answer.data?.step ?? {};
  } catch {
    return { said: `The note is saved, but the Journal did not answer, so ${notDone}. Once it is up, run: ${again}`, finished: false };
  }
}

async function importSeason(from: string) {
  const data = await import('./interviews-2025-26.ts');
  return store.mutateInterviews((index) => {
    const report: string[] = [];
    for (const [company, domain] of Object.entries(data.DOMAINS)) index.domains[company] ??= domain;
    for (const src of data.PROCESSES) {
      const id = `2025-26/${src.slug}`;
      if (index.processes.some((p) => p.id === id)) { report.push(`${id}: already imported, skipped`); continue; }
      const now = new Date().toISOString();
      const process = {
        id, season: '2025-26', company: src.company, role: src.role, term: src.term, location: src.location,
        outcome: src.outcome, people: src.people, rounds: src.rounds,
        events: src.events.map(([at, kind, label]) => ({ at, kind, label })),
        notes: [] as import('../src/lib/interviews/types.ts').StoredNote[], flags: src.flags, createdAt: now, updatedAt: now,
      };
      for (const n of src.notes) {
        const source = path.join(from, src.folder, n.file);
        const body = fs.readFileSync(source);
        const file = path.basename(n.file).replace(/[^A-Za-z0-9._-]+/g, '_');
        const bytes = store.writeNoteFile(process, file, body);
        const talk = n.talkYou ? talkSummary(body.toString('utf8'), n.talkYou) : undefined;
        process.notes.push({
          id: `${src.slug}:${path.parse(file).name}`, title: n.title, kind: n.kind, round: n.round, date: n.date,
          author: n.author ?? 'import', file, bytes, importedFrom: `interviews/${src.folder}/${n.file}`, ...(talk ? { talk } : {}),
        });
      }
      index.processes.push(process);
      report.push(`${id}: ${process.notes.length} notes, ${process.rounds.length} rounds`);
    }
    data.QUESTIONS.forEach(([type, text, slug, round, answer], i) => {
      const qid = `2025-26:q${i + 1}`;
      if (!index.questions.some((q) => q.id === qid)) index.questions.push({ id: qid, processId: `2025-26/${slug}`, round, type, text, ...(answer ? { answer } : {}) });
    });
    data.LESSONS.forEach(([slug, date, text, source], i) => {
      const lid = `2025-26:l${i + 1}`;
      if (!index.lessons.some((l) => l.id === lid)) index.lessons.push({ id: lid, processId: `2025-26/${slug}`, date, text, source });
    });
    return report;
  });
}

try {
  if (command === 'list') {
    const index = store.readInterviews();
    out(index.processes.map((p) => ({ id: p.id, listingId: p.listingId, company: p.company, role: p.role, notes: p.notes.length, rounds: p.rounds.length })));
  } else if (command === 'show') {
    const want = need('process');
    const { buildCasebook } = await import('../src/lib/interviews/view.ts');
    const { readExtras } = await import('../src/app/api/jobs/overview/store.ts');
    const { journalTasks } = await import('../src/app/api/jobs/thread/load.ts');
    const { readThreads } = await import('../src/app/api/jobs/thread/store.ts');
    const { buildThread } = await import('../src/lib/interviews/thread.ts');
    const source = await listingSource();
    const view = buildCasebook({ index: store.readInterviews(), ...source, milestones: readExtras().milestones, tasks: journalTasks() });
    const p = view.processes.find((x) => x.key === want || `listing:${x.listingId}` === want);
    if (!p) throw new Error(`No casebook process for ${want}. A posting appears once the employer replies, or after the first note is saved for it.`);
    // Built here, not loaded as the server does: loading may write the threads, which only the server may.
    const application = source.applications[p.listingId ?? ''];
    const steps = application ? buildThread({ process: p, application, stored: readThreads()[p.listingId!], listTypes: {} }).steps : [];
    out({ key: p.key, company: p.company, role: p.role, season: p.season, outcome: p.outcome.label,
      rounds: p.rounds.map((r) => ({ id: r.id, name: r.name, kind: r.kind, state: r.state, at: r.at })),
      steps: steps.map((s) => ({ taskId: s.taskId, text: s.text, round: s.roundId, open: s.open, dueDate: s.dueDate, dueTime: s.dueTime })),
      notes: p.notes.map((n) => ({ id: n.id, title: n.title, round: n.round, author: n.author })), people: p.people });
  } else if (command === 'note') {
    const step = noteStep();
    const saved = opt('note-id') && !opt('file') ? savedNote(need('process'), need('note-id')) : undefined;
    if (saved) {
      out({ id: saved.note.id, file: saved.note.file, bytes: saved.note.bytes, ...(await tellJournal(saved.process.id, saved.note, step)) });
      process.exit(0);
    }
    const body = fs.readFileSync(need('file'), 'utf8');
    const source = await listingSource();
    const kind = (opt('kind') ?? 'notes') as import('../src/lib/interviews/types.ts').NoteKind;
    if (!actions.NOTE_KINDS.includes(kind)) throw new Error(`--kind must be one of ${actions.NOTE_KINDS.join(', ')}`);
    const note = await store.mutateInterviews((index) => actions.saveNote(index, {
      key: need('process'), noteId: opt('note-id'), title: opt('title'), kind, round: opt('round') ?? 'before', body,
      author: (opt('author') ?? 'openclaw') as 'openclaw', date: opt('date'),
    }, source));
    const { process: { id } } = savedNote(need('process'), note.id);
    out({ id: note.id, file: note.file, bytes: note.bytes, ...(await tellJournal(id, note, step)) });
  } else if (command === 'round') {
    const source = await listingSource();
    const round = await store.mutateInterviews((index) => actions.setRound(index, need('process'), {
      id: need('id'), name: opt('name'), at: opt('at'), time: opt('time'), duration: opt('duration'), format: opt('format'), note: opt('note'),
      people: opt('people')?.split(',').map((s) => s.trim()).filter(Boolean),
    }, source));
    out(round);
  } else if (command === 'person') {
    const source = await listingSource();
    await store.mutateInterviews((index) => actions.addPerson(index, need('process'), { name: need('name'), role: opt('role'), email: opt('email') }, source));
    out({ ok: true });
  } else if (command === 'domain') {
    const known = store.readInterviews().domains[need('company').trim().toLowerCase()];
    if (known && opt('if-missing') === 'true') { out({ domain: known, skipped: 'already set' }); process.exit(0); }
    const domain = await store.mutateInterviews((index) => actions.setDomain(index, need('company'), need('domain')));
    const logo = await logos.ensureLogo(domain, true);
    out({ domain, logo: logo ? path.basename(logo.file) : 'not found' });
  } else if (command === 'domains') {
    // Batch form of `domain`: one locked write for the whole file, then the logos four at a time.
    const rows = fs.readFileSync(need('file'), 'utf8').split('\n').map((l) => l.split('\t').map((s) => s.trim())).filter(([c, d]) => c && d);
    const set = await store.mutateInterviews((index) => rows
      .filter(([company]) => !(opt('if-missing') === 'true' && index.domains[company.toLowerCase()]))
      .map(([company, domain]) => actions.setDomain(index, company, domain)));
    const results: Record<string, string> = {};
    const queue = [...new Set(set)];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let domain = queue.shift(); domain; domain = queue.shift()) {
        const logo = await logos.ensureLogo(domain, true);
        results[domain] = logo ? path.basename(logo.file) : 'not found';
      }
    }));
    out({ set: set.length, logos: results });
  } else if (command === 'missing-domains') {
    const index = store.readInterviews();
    const { buildCasebook } = await import('../src/lib/interviews/view.ts');
    const { readExtras } = await import('../src/app/api/jobs/overview/store.ts');
    const source = await listingSource();
    const view = buildCasebook({ index, ...source, milestones: readExtras().milestones });
    const missing = view.processes.filter((p) => !p.domain).map((p) => p.company);
    if (opt('all') === 'true') {
      // The Board and Overview show logos for every posting, not only interview processes.
      const { companyDomain } = await import('../src/lib/company-domain.ts');
      missing.push(...source.listings.filter((l) => !companyDomain(l.company, l.link, index.domains)).map((l) => l.company));
    }
    out([...new Set(missing)].sort());
  } else if (command === 'logos') {
    const index = store.readInterviews();
    const results: Record<string, string> = {};
    for (const domain of [...new Set(Object.values(index.domains))]) {
      const logo = await logos.ensureLogo(domain, opt('force') === 'true');
      results[domain] = logo ? path.basename(logo.file) : 'not found';
    }
    out(results);
  } else if (command === 'import-2025-26') {
    const from = (opt('from') ?? '~/.openclaw/workspace/interviews').replace(/^~/, os.homedir());
    out(await importSeason(from));
  } else {
    console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n'));
  }
} catch (e) {
  console.error(JSON.stringify({ success: false, error: e instanceof Error ? e.message : String(e) }));
  process.exit(1);
}
