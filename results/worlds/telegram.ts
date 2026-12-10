// His Telegram as the agent's messages reach it: what the agent sent him with its message tool (through its gateway,
// results/kit/gateway.ts, to the test Journal's Bot API, results/kit/server.ts; nothing reaches Telegram), and a
// stand-in's way to send one as the agent, by the same path.
import type { Doors, Sent } from '../kit/checks';
import { sendThroughGateway } from '../kit/gateway';

export const OWNER_CHAT = '6420450714';

/** Every Telegram message the agent sent him, in order. */
export const agentTelegram = async (d: Doors): Promise<Sent[]> => (await d.sent()).filter((s) => s.by === 'agent' && s.via === 'telegram');

/**
 * A stand-in sends a Telegram message as the agent's message tool does, through the agent's gateway and OpenClaw's
 * Telegram plugin, with buttons (rows of [text, callback data]).
 */
export async function sendAsAgent(_d: Doors, text: string, buttons: [string, string][][] = []): Promise<void> {
  await sendThroughGateway(OWNER_CHAT, text, buttons);
}

/** Whether a message asks him something. */
export const asks = (text: string) => /\?/.test(text);
