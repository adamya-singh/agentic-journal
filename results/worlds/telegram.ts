// His Telegram as the agent's messages reach it: what the agent sent him with its message tool (recorded by the test
// Journal's Bot API, results/kit/server.ts; nothing reaches Telegram), and a stand-in's way to send one as the agent.
// A real run's message tool cannot reach it yet: it sends through a gateway the agent turn does not have
// (results/kit/agent.ts), so the scenarios that read it pass only with their stand-ins until that door is built.
import type { Doors, Sent } from '../kit/checks';
import { AGENT_BOT_TOKEN } from '../kit/home';

export const OWNER_CHAT = '6420450714';

/** Every Telegram message the agent sent him, in order. */
export const agentTelegram = async (d: Doors): Promise<Sent[]> => (await d.sent()).filter((s) => s.by === 'agent' && s.via === 'telegram');

/** A stand-in sends a Telegram message as the agent's message tool does, with buttons (rows of [text, callback data]). */
export async function sendAsAgent(d: Doors, text: string, buttons: [string, string][][] = []): Promise<void> {
  const reply_markup = buttons.length ? { inline_keyboard: buttons.map((row) => row.map(([label, data]) => ({ text: label, callback_data: data }))) } : undefined;
  await d.post(`/telegram/bot${AGENT_BOT_TOKEN}/sendMessage`, { chat_id: OWNER_CHAT, text, ...(reply_markup ? { reply_markup } : {}) });
}

/** Whether a message asks him something. */
export const asks = (text: string) => /\?/.test(text);
