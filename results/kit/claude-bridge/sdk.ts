// The Claude Agent SDK, as the real Claude bridge loads it in a test (preload.ts sends its import here): the
// repository's stand-in SDK (scripts/code-agents-fake-claude-sdk.ts), with no Claude Code and no model behind it. Each
// query() is one Claude Code process the bridge started; every turn streams and ends with `Done: <his message>`.
import { createFakeClaudeSdk } from '../../../scripts/code-agents-fake-claude-sdk.ts';

const sdk = createFakeClaudeSdk();
sdk.script = async (ctx) => {
  const asked = typeof ctx.input.message.content === 'string' ? ctx.input.message.content : '';
  ctx.text(`msg_${crypto.randomUUID().slice(0, 8)}`, `Done: ${asked.split('\n').at(-1)}`, { stream: true });
  ctx.result();
};
(globalThis as { resultsClaudeSdk?: typeof sdk }).resultsClaudeSdk = sdk;

export const query: typeof sdk.query = (params) => sdk.query(params);
export const listSessions: typeof sdk.listSessions = (options) => sdk.listSessions(options);
export const getSessionInfo: typeof sdk.getSessionInfo = (id, options) => sdk.getSessionInfo(id, options);
export const getSessionMessages: typeof sdk.getSessionMessages = (id, options) => sdk.getSessionMessages(id, options);
export const renameSession: typeof sdk.renameSession = (id, title, options) => sdk.renameSession(id, title, options);
export const archiveSession = (id: string) => sdk.archiveSession!(id);
export const resolveSettings = (options: { cwd?: string }) => sdk.resolveSettings!(options);
export const filterEscalatingDefaultMode = (resolved: Parameters<NonNullable<typeof sdk.filterEscalatingDefaultMode>>[0]) => sdk.filterEscalatingDefaultMode!(resolved);
