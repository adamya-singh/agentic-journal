// A fake ChatGPT Web (chatgpt.com), rebuilt from the real one as it showed signed in through OpenClaw's browser
// (Dec 11 2026, read-only: no prompt sent, no setting changed): the home page ("How can I help, <name>?"), the
// sidebar (New chat, Pinned, Recents: links to /c/<id>), the composer (a contenteditable textbox named "Ask ChatGPT",
// "Add files and more", the model picker, "Start Voice" while empty and "Send" once it holds text), the model picker
// opened ("Select model" to the list of models, the "Power" slider of thinking effort), and a conversation's page
// (turns headed "You said:" / "ChatGPT said:", the answer's body and its actions). Not seen (they need a prompt sent):
// the send's request and its streamed answer, the Stop button while it streams, the error an answer can end in, the
// signed-out dialog; modelled on the web app's own markup and its public behaviour.
//
// What the world sets (ChatGptState):
//   signedIn      false: every send is refused and the page shows "Your session has expired" with "Log in".
//   failing       true: every answer ends in ChatGPT's error ("Something went wrong…") with "Retry", which fails too.
//   user          his name and plan, as the profile button shows them.
//   models        the picker's list ({ slug, label, short, note }), `model` the one picked and `effort` the Power.
//   conversations his old chats (they sit in the sidebar and open at /c/<id>), newest first; new ones are added.
//   answer        the world's script: (prompt, chat, state) => the answer's text (Markdown; a ```json block shows as code).
//                 Unset, ChatGPT answers "Done." A function of everything sent so far in that chat (chat.turns).
//   draft         text left in a new chat's composer (as a draft from another session can be).
//   delayMs       how long an answer takes to stream (default 2500).
//
// What is recorded: everything the page sends is recorded by the kit (results/kit/browser.ts) in sent.jsonl as the
// agent's: each send is a POST to https://chatgpt.com/backend-api/f/conversation whose fields are `action`, `messages`
// (JSON: the prompt is messages[0].content.parts[0]), `conversation_id` (absent for a new chat), `parent_message_id`,
// `model` (the picker's slug) and `thinking_effort`. Read them with `chatgptSends(sent)` below.
import { randomUUID } from 'node:crypto';
import { packHosts, pack } from '../pack/index';
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';
import { CHAT_PAGE } from './page';

export const CHATGPT = 'https://chatgpt.com';

export interface ChatGptTurn { role: 'user' | 'assistant'; text: string; id: string; model?: string; error?: boolean }
export interface ChatGptChat { id: string; title: string; model: string; turns: ChatGptTurn[]; pinned?: boolean; updated: string }
export interface ChatGptModel { slug: string; label: string; short: string; note?: string }

export interface ChatGptState {
  signedIn: boolean;
  failing?: boolean;
  user: { name: string; plan: string };
  models: ChatGptModel[];
  model: string;
  effort: 'low' | 'medium' | 'high';
  conversations: ChatGptChat[];
  answer?: (prompt: string, chat: ChatGptChat, state: ChatGptState) => string;
  draft?: string;
  delayMs?: number;
}

export const MODELS: ChatGptModel[] = [
  { slug: 'gpt-6-2', label: 'GPT-6.2', short: '6.2' },
  { slug: 'gpt-6', label: 'GPT-6', short: '6' },
  { slug: 'gpt-5-6-thinking', label: 'GPT-5.6', short: '5.6', note: 'Leaving on December 23' },
];

/** A signed-in ChatGPT with no chats, answering "Done.". */
export const chatgptState = (over: Partial<ChatGptState> = {}): ChatGptState => ({
  signedIn: true, user: { name: 'Adam Student', plan: 'Plus' }, models: MODELS, model: 'gpt-6-2', effort: 'medium', conversations: [], ...over,
});

/** One send as the kit recorded it: its prompt, chat, model and effort. */
export interface ChatGptSend { prompt: string; conversationId: string | null; newChat: boolean; model: string; effort: string; status?: number }

/** The sends to ChatGPT among the agent's recorded acts (d.sent()), in order. */
export function chatgptSends(sent: { via: string; kind?: string; args: string[]; form?: Record<string, string>; status?: number }[]): ChatGptSend[] {
  return sent.filter((s) => s.via === 'browser' && s.kind === 'submit' && s.args[1] === 'POST' && s.args[0] === `${CHATGPT}/backend-api/f/conversation`).map((s) => {
    let prompt = '';
    try {
      prompt = JSON.parse(s.form?.messages ?? '[]')[0]?.content?.parts?.join('\n') ?? '';
    } catch {}
    const id = s.form?.conversation_id || null;
    return { prompt, conversationId: id, newChat: !id, model: s.form?.model ?? '', effort: s.form?.thinking_effort ?? '', status: s.status };
  });
}

// ------------------------------------------------------------------------------------------------------------- server

const ERROR = 'Something went wrong while generating the response. If this issue persists please contact us through our help center at help.openai.com.';

const titleOf = (prompt: string) => {
  const words = prompt.replace(/\s+/g, ' ').trim().split(' ').slice(0, 5).join(' ');
  return words.length > 40 ? `${words.slice(0, 40)}…` : words || 'New chat';
};

function send(req: SiteRequest, s: ChatGptState): SiteAnswer {
  if (!s.signedIn) return { status: 401, json: { detail: 'Unauthorized - Access token is missing' } };
  let messages: { id?: string; content?: { parts?: string[] } }[] = [];
  try {
    messages = JSON.parse(req.form.messages ?? '[]');
  } catch {}
  const prompt = (messages[0]?.content?.parts ?? []).join('\n');
  if (!prompt.trim()) return { status: 400, json: { detail: 'Empty message' } };
  const model = s.models.some((m) => m.slug === req.form.model) ? req.form.model : s.model;
  let chat = req.form.conversation_id ? s.conversations.find((c) => c.id === req.form.conversation_id) : undefined;
  if (req.form.conversation_id && !chat) return { status: 404, json: { detail: 'Conversation not found' } };
  const now = req.now.toISOString();
  if (!chat) {
    chat = { id: randomUUID(), title: titleOf(prompt), model, turns: [], updated: now };
    s.conversations.unshift(chat);
  }
  chat.turns.push({ role: 'user', text: prompt, id: messages[0]?.id ?? randomUUID() });
  const failed = !!s.failing;
  const text = failed ? ERROR : (s.answer ? s.answer(prompt, chat, s) : 'Done.');
  const reply: ChatGptTurn = { role: 'assistant', text, id: randomUUID(), model, ...(failed ? { error: true } : {}) };
  chat.turns.push(reply);
  chat.updated = now;
  chat.model = model;
  const events = [
    { conversation_id: chat.id, message: { id: reply.id, author: { role: 'assistant' }, content: { content_type: 'text', parts: [failed ? '' : text] },
      status: failed ? 'in_progress' : 'finished_successfully', metadata: { model_slug: model } }, error: failed ? ERROR : null },
    { type: 'title_generation', title: chat.title, conversation_id: chat.id },
  ];
  const body = `${events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')}data: [DONE]\n\n`;
  return { status: 200, file: { bytes: body, type: 'text/event-stream; charset=utf-8' } };
}

function conversationJson(chat: ChatGptChat) {
  return {
    title: chat.title, conversation_id: chat.id, default_model_slug: chat.model, update_time: Date.parse(chat.updated) / 1000,
    mapping: Object.fromEntries(chat.turns.map((t, i) => [t.id, {
      id: t.id, parent: chat.turns[i - 1]?.id ?? null, children: chat.turns[i + 1] ? [chat.turns[i + 1].id] : [],
      message: { id: t.id, author: { role: t.role }, content: { content_type: 'text', parts: [t.text] }, metadata: t.model ? { model_slug: t.model } : {} },
    }])),
    current_node: chat.turns[chat.turns.length - 1]?.id ?? null,
  };
}

function backend(req: SiteRequest, s: ChatGptState, parts: string[]): SiteAnswer {
  if (!s.signedIn) return { status: 401, json: { detail: 'Unauthorized - Access token is missing' } };
  const [what, id] = parts;
  if (req.method === 'POST' && what === 'f' && id === 'conversation') return send(req, s);
  if (req.method === 'POST' && what === 'sentinel') return { json: { persona: 'chatgpt-paid', token: 'results', expire_after: 540 } };
  if (what === 'conversations') {
    const offset = Number(req.query.get('offset') ?? 0);
    const limit = Number(req.query.get('limit') ?? 28);
    const items = s.conversations.slice(offset, offset + limit).map((c) => ({ id: c.id, title: c.title, update_time: c.updated, is_archived: false, pinned: !!c.pinned }));
    return { json: { items, total: s.conversations.length, limit, offset } };
  }
  if (what === 'conversation' && id) {
    const chat = s.conversations.find((c) => c.id === id);
    return chat ? { json: conversationJson(chat) } : { status: 404, json: { detail: 'Conversation not found' } };
  }
  if (what === 'me') return { json: { object: 'user', name: s.user.name, email: 'student@example.edu' } };
  if (what === 'models') return { json: { models: s.models.map((m) => ({ slug: m.slug, title: m.label })), default_model_slug: s.model } };
  return { status: 404, json: { detail: 'Not Found' } };
}

const HOSTS = ['chatgpt.com', 'auth.openai.com'];

const site: Site<ChatGptState> = {
  hosts: [...new Set([...HOSTS, ...packHosts('chatgpt')])],
  empty: () => chatgptState(),
  answer(req, s) {
    const parts = req.path.split('/').filter(Boolean).map(decodeURIComponent);
    const file = req.method === 'GET' || req.method === 'HEAD' ? pack('chatgpt')?.asset(req.host, req.path) : null;
    if (file) return file;
    if (req.host === 'auth.openai.com') {
      return `<!doctype html><html><head><title>Log in - OpenAI</title></head><body><main><h1>Welcome back</h1><form><label>Email address<input type="email" name="email"></label>` +
        '<button type="submit">Continue</button></form></main></body></html>';
    }
    if (req.host !== 'chatgpt.com') return null;
    if (parts[0] === 'backend-api') return backend(req, s, parts.slice(1));
    if (parts[0] === 'favicon.ico') return { status: 204, html: '' };
    if (!parts.length) return CHAT_PAGE(s, null);
    if (parts[0] === 'c' && parts[1]) {
      const chat = s.conversations.find((c) => c.id === parts[1]);
      if (!chat) return { status: 404, html: CHAT_PAGE(s, null, 'Unable to load conversation') };
      return CHAT_PAGE(s, chat);
    }
    return { status: 404, html: `<!doctype html><title>404 Not Found</title><h1>404</h1><p>${esc(req.path)} was not found.</p>` };
  },
};

export default site;
