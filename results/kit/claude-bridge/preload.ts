// Loaded before the real Claude bridge (`node --import preload.ts bridge/claude-bridge.ts serve`, results/kit/
// code-agents.ts realClaude): its SDK import is answered by sdk.ts, and its clock is one the check moves. Every
// setTimeout in the bridge's process (its idle let-go among them) waits on that clock; a message { pass: ms } from the
// check moves it, firing what falls due. Every message is answered with the Claude Code processes the bridge started for a session.
import { register } from 'node:module';
import { mock } from 'node:test';

register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if (specifier === '@anthropic-ai/claude-agent-sdk') return { url: ${JSON.stringify(new URL('./sdk.ts', import.meta.url).href)}, shortCircuit: true };
    return next(specifier, context);
  }
`)}`);
mock.timers.enable({ apis: ['setTimeout'] });

// The check's process ended: so does the bridge.
process.on('disconnect', () => process.exit(0));

type Sdk = { queries: { options: { cwd: string; resume?: string; sessionId?: string } }[] };
process.on('message', (m: { id: number; pass?: number; started?: boolean }) => {
  if (m.pass) mock.timers.tick(m.pass);
  const sdk = (globalThis as { resultsClaudeSdk?: Sdk }).resultsClaudeSdk;
  // A query for a session (one the bridge started or resumed) is a Claude Code process for it; the short query that
  // lists the models is not.
  const sessions = (sdk?.queries ?? []).filter((q) => q.options.resume || q.options.sessionId);
  process.send!({ id: m.id, started: sessions.map((q) => ({ session: q.options.resume ?? q.options.sessionId, cwd: q.options.cwd, resumed: !!q.options.resume })) });
});
