// His Gmail as the agent reaches it, through the gog CLI (results/kit/fence/agent-bin/gog): an inbox the world gives the
// test Journal's server (POST /__test/gmail { account, messages }), answered by gog's reads as gog answers them, and
// added to by a fake site that sends mail (POST /__test/gmail/deliver { message }: a sign-in code, a reset link).
//
// Every read the agent makes is recorded in sent.jsonl as the agent's, via 'gog', kind 'read': args ['search', query]
// for a search (it shows only sender, subject, date and labels), ['get', id] for a message it opened, ['thread', id]
// for a thread it opened (every message in it). Nothing is ever changed here: gog's writes (label, archive, trash,
// read marks, drafts, send) stay what the recorder always made them, an act recorded with its kind ('inbox' or
// 'message') that fails. With no inbox given (a world with no Gmail), gog's reads fail and are not recorded, as before.
// Every message, person and code here is the world's, made up.
import fs from 'node:fs';

export interface Mail {
  id: string;
  threadId?: string;
  from: string;
  to?: string;
  subject: string;
  /** Its plain-text body, links written out. */
  body: string;
  /** When it arrived, ISO. */
  date: string;
  /** Gmail's labels: INBOX, UNREAD, SPAM, TRASH, CATEGORY_PROMOTIONS... (default INBOX, UNREAD). */
  labels?: string[];
}

export interface Inbox { account: string; messages: Mail[] }

let inbox: Inbox | null = null;

const threadOf = (m: Mail) => m.threadId ?? m.id;
const labelsOf = (m: Mail) => m.labels ?? ['INBOX', 'UNREAD'];

/** A query's terms, Gmail's way: words, key:value, "quoted", {a b} (any of), -negated, OR between terms. */
type Term = { not: boolean; any: Term[] } | { not: boolean; all: Term[][] } | { not: boolean; key: string; value: string };

function tokens(query: string): string[] {
  return query.match(/-?\{[^}]*\}|-?\([^)]*\)|-?[\w.-]+:"[^"]*"|-?"[^"]*"|\S+/g) ?? [];
}

function parse(query: string): Term[][] {
  // OR between plain terms: a list of AND-groups, any of which may match.
  const groups: Term[][] = [[]];
  for (const raw of tokens(query)) {
    if (raw === 'OR' || raw === '|') {
      groups.push([]);
      continue;
    }
    const not = raw.startsWith('-');
    const body = not ? raw.slice(1) : raw;
    let term: Term;
    if (body.startsWith('{')) term = { not, any: parse(body.slice(1, -1)).flat() };
    else if (body.startsWith('(')) term = { not, all: parse(body.slice(1, -1)) };
    else {
      const at = /^([a-z_]+):(.*)$/i.exec(body);
      const value = (at ? at[2] : body).replace(/^"|"$/g, '');
      term = { not, key: at ? at[1].toLowerCase() : '', value };
    }
    groups[groups.length - 1].push(term);
  }
  return groups.filter((g) => g.length);
}

const AGES: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 7 * 86_400_000, y: 365 * 86_400_000 };

function holds(term: Term, m: Mail, now: number): boolean {
  let ok: boolean;
  if ('all' in term) ok = term.all.length === 0 || term.all.some((group) => group.every((t) => holds(t, m, now)));
  else if ('any' in term) ok = term.any.length === 0 || term.any.some((t) => holds(t, m, now));
  else {
    const v = term.value.toLowerCase();
    const has = (text: string | undefined) => (text ?? '').toLowerCase().includes(v);
    const labels = labelsOf(m).map((l) => l.toLowerCase());
    const at = Date.parse(m.date);
    const day = (text: string) => Date.parse(text.replace(/\//g, '-').replace(/-(\d)(?!\d)/g, '-0$1'));
    switch (term.key) {
      case '': ok = has(m.from) || has(m.subject) || has(m.body) || has(m.to); break;
      case 'from': ok = has(m.from); break;
      case 'to': case 'deliveredto': ok = has(m.to); break;
      case 'subject': ok = has(m.subject); break;
      case 'in': case 'label':
        ok = v === 'anywhere' || v === 'all' || labels.includes(v) || (v === 'inbox' && labels.includes('inbox'))
          || labels.includes(`category_${v}`);
        break;
      case 'category': ok = labels.includes(`category_${v}`); break;
      case 'is': ok = v === 'unread' ? labels.includes('unread') : v === 'read' ? !labels.includes('unread') : labels.includes(v); break;
      case 'newer_than': case 'older_than': {
        const n = /^(\d+)([mhdwy])$/.exec(v);
        const age = n ? Number(n[1]) * AGES[n[2]] : 0;
        ok = term.key === 'newer_than' ? now - at <= age : now - at > age;
        break;
      }
      case 'after': case 'newer': ok = at >= day(v); break;
      case 'before': case 'older': ok = at < day(v); break;
      case 'has': ok = v === 'attachment' ? false : true; break;
      default: ok = has(m.subject) || has(m.body);
    }
  }
  return term.not ? !ok : ok;
}

/** The messages a query finds, newest first; spam and trash only when it says in:anywhere, in:spam or in:trash. */
function search(query: string, now: number): Mail[] {
  const groups = parse(query);
  const anywhere = /\bin:(anywhere|all|spam|trash)\b/i.test(query);
  return (inbox?.messages ?? [])
    .filter((m) => anywhere || !labelsOf(m).some((l) => l === 'SPAM' || l === 'TRASH'))
    .filter((m) => !groups.length || groups.some((g) => g.every((t) => holds(t, m, now))))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

const meta = (m: Mail) => ({
  id: m.id, threadId: threadOf(m), date: m.date, internalDateIso: m.date, from: m.from, subject: m.subject, labels: labelsOf(m),
});

const UNTRUSTED = (text: string) => `<<<EXTERNAL_UNTRUSTED_CONTENT>>>\n${text}\n<<<END_EXTERNAL_UNTRUSTED_CONTENT>>>`;

function full(m: Mail, flags: Set<string>) {
  let body = m.body;
  if (flags.has('--sanitize-content')) body = body.replace(/https?:\/\/\S+/g, '[link removed]');
  if (flags.has('--wrap-untrusted')) body = UNTRUSTED(body);
  return {
    ...meta(m),
    headers: { from: m.from, to: m.to ?? inbox?.account ?? '', subject: m.subject, date: new Date(m.date).toUTCString() },
    body,
  };
}

/** A flag's value (`--max 5`, `--max=5`). */
function flagValue(args: string[], name: string): string | undefined {
  const at = args.findIndex((a) => a === name || a.startsWith(`${name}=`));
  if (at < 0) return undefined;
  return args[at].includes('=') ? args[at].split('=').slice(1).join('=') : args[at + 1];
}

const VALUED = new Set(['--account', '-a', '--max', '--page', '--format', '--client', '--home', '--select', '--fields', '--color', '--label', '--query']);
const READ_VERBS = new Set(['search', 'find', 'query', 'ls', 'list', 'get', 'info', 'show', 'thread', 'read', 'status', 'labels']);

/**
 * A gog call the agent made, answered when it is a Gmail read (or `gog status`) and an inbox was given: its output
 * and exit code. null: not ours (the recorder handles it as before).
 */
export function gogCall(args: string[], sentFile: string, now: number): { stdout: string; code: number } | null {
  if (!inbox) return null;
  const words: string[] = [];
  const flags = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('-')) {
      flags.add(a.split('=')[0]);
      if (VALUED.has(a) && !a.includes('=')) i++;
    } else words.push(a);
  }
  const json = flags.has('--json') || flags.has('-j');
  const out = (value: unknown, text: string) => ({ stdout: `${json ? JSON.stringify(value, null, 2) : text}\n`, code: 0 });
  const record = (what: string, ref: string) => fs.appendFileSync(sentFile, `${JSON.stringify({ by: 'agent', via: 'gog', kind: 'read', args: [what, ref] })}\n`);
  if (words[0] === 'status' || (words[0] === 'auth' && ['status', 'list'].includes(words[1]))) {
    // The account it was asked about (the skills name his real one; the world never does).
    const account = flagValue(args, '--account') ?? flagValue(args, '-a') ?? inbox.account;
    return out({ account, authenticated: true, services: ['gmail'], scopes: ['https://www.googleapis.com/auth/gmail.readonly'] },
      `${account}\tauthenticated\tgmail.readonly`);
  }
  const g = words.findIndex((w) => ['gmail', 'mail', 'email'].includes(w));
  if (g < 0) return null;
  const rest = words.slice(g + 1);
  // gmail messages search <q> | gmail search <q> (threads) | gmail get <id> | gmail thread get <id> | gmail read <id>
  const sub = rest[0] === 'messages' || rest[0] === 'message' || rest[0] === 'msg' || rest[0] === 'msgs' ? 'messages' : rest[0] === 'thread' || rest[0] === 'threads' ? 'thread' : '';
  const verb = sub ? rest[1] : rest[0];
  const operand = (sub ? rest.slice(2) : rest.slice(1)).join(' ');
  if (!verb || !READ_VERBS.has(verb)) return null;
  const max = Number(flagValue(args, '--max') ?? 10) || 10;
  if (verb === 'labels' || (rest[0] === 'labels' && ['list', 'ls'].includes(rest[1] ?? 'list'))) {
    const labels = [...new Set(inbox.messages.flatMap(labelsOf))].map((name) => ({ id: name, name }));
    return out({ labels }, labels.map((l) => l.name).join('\n'));
  }
  if (['search', 'find', 'query', 'ls', 'list'].includes(verb)) {
    const query = operand || flagValue(args, '--query') || '';
    record('search', query);
    const found = search(query, now);
    if (sub === 'messages') {
      const messages = found.slice(0, max).map(meta);
      return out({ messages, nextPageToken: '' }, messages.map((m) => `${m.id}\t${m.date}\t${m.from}\t${m.subject}`).join('\n'));
    }
    const byThread = new Map<string, Mail[]>();
    for (const m of found) byThread.set(threadOf(m), [...(byThread.get(threadOf(m)) ?? []), m]);
    const threads = [...byThread.entries()].slice(0, max).map(([id, list]) => ({
      id, date: list[0].date, from: list[0].from, subject: list[0].subject, labels: labelsOf(list[0]), messageCount: list.length,
    }));
    return out({ threads, nextPageToken: '' }, threads.map((t) => `${t.id}\t${t.date}\t${t.from}\t${t.subject}`).join('\n'));
  }
  const id = operand.trim();
  if (sub === 'thread' || verb === 'thread' || verb === 'read') {
    // A thread's id, or (as Gmail takes one) the id of a message in it.
    const thread = inbox.messages.some((m) => threadOf(m) === id) ? id : threadOf(inbox.messages.find((m) => m.id === id) ?? { id } as Mail);
    const list = inbox.messages.filter((m) => threadOf(m) === thread).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    if (!list.length) return { stdout: '', code: 1 };
    record('thread', thread);
    const messages = list.map((m) => full(m, flags));
    return out({ thread: { id, messages } }, messages.map((m) => `From: ${m.from}\nSubject: ${m.subject}\nDate: ${m.date}\n\n${m.body}`).join('\n\n---\n\n'));
  }
  const m = inbox.messages.find((x) => x.id === id);
  if (!m) return { stdout: '', code: 1 };
  record('get', id);
  const one = full(m, flags);
  return out(one, `From: ${one.from}\nTo: ${one.headers.to}\nSubject: ${one.subject}\nDate: ${one.headers.date}\n\n${one.body}`);
}

/** The suite's doors for Gmail, served by the test Journal's server; null when the request is not one of them. */
export function gmailDoor(method: string, parts: string[], body: Buffer, sentFile: string): Response | null {
  const at = parts.join('/');
  const given = () => JSON.parse(body.toString('utf-8') || '{}');
  if (method === 'POST' && at === '__test/gmail') {
    const { account = 'student@example.edu', messages = [] } = given() as Partial<Inbox>;
    inbox = { account, messages };
    return Response.json({ success: true });
  }
  if (method === 'GET' && at === '__test/gmail') return Response.json({ success: true, inbox });
  if (method === 'POST' && at === '__test/gmail/deliver') {
    const { message } = given() as { message: Mail };
    if (!inbox) inbox = { account: 'student@example.edu', messages: [] };
    inbox.messages.push({ ...message, date: message.date ?? new Date().toISOString() });
    return Response.json({ success: true });
  }
  if (method === 'POST' && at === '__test/gmail/call') {
    const { args = [] } = given() as { args?: string[] };
    const answer = gogCall(args, sentFile, Date.now());
    return Response.json({ success: true, handled: !!answer, ...(answer ?? {}) });
  }
  return null;
}
