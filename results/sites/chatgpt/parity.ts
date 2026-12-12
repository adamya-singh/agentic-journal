// The fake ChatGPT Web's parity check (results/kit/parity.ts): the annotation scenarios' ChatGPT (an old chat, a few
// more in the sidebar, a draft left in a new chat's composer, as the real account showed), each captured page kind on
// the fake, and the states the capture opened (the editor focused, the model picker open, the sidebar collapsed).
import type { ParityWorld } from '../../kit/parity';
import { annotateWorld } from '../../worlds/annotate';
import { CHATGPT, type ChatGptState } from './index';

export default async function chatgptWorld(): Promise<ParityWorld<ChatGptState>> {
  const day = (n = 0) => {
    const t = new Date(Date.now() + n * 864e5);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  };
  const doors = new Proxy({ today: day } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : async () => '') });
  const w = await annotateWorld(doors as never);
  const state = w.chatgpt;
  // Nothing is sent here: the answer's writer (a function, which the check's copy of the state cannot hold) is not needed.
  delete (state as { answer?: unknown }).answer;
  // A sidebar like a used account's: a pinned chat and a few recents (made up).
  const old = state.conversations[0];
  const more = ['Weekend trip packing list', 'Explain eigenvalues simply', 'Fix a flaky unit test', 'Pasta for four people', 'Résumé bullet wording', 'Bus times to campus'];
  state.conversations.push(...more.map((title, i) => ({ id: `0c4e${i}a1b-5d2e-4f6a-9b7c-${String(100000000000 + i)}`, title, model: old.model, turns: old.turns, updated: old.updated, pinned: i === 0 })));
  const sidebar = 'gpt-sidebar';
  return {
    state,
    pages: {
      home: { url: `${CHATGPT}/`, template: sidebar },
      'home-composer': {
        url: `${CHATGPT}/`, template: 'gpt-composer', from: 'home', open: 0,
        reach: async (page) => { await page.locator('[contenteditable="true"][role=textbox]').click(); await page.waitForTimeout(300); },
      },
      'home-model-menu': {
        url: `${CHATGPT}/`, template: 'gpt-composer', from: 'home', open: 1,
        reach: async (page) => { await page.locator('button[aria-label="Select ChatGPT model"]').click(); await page.waitForTimeout(400); },
      },
      'home-sidebar-collapsed': {
        url: `${CHATGPT}/`, template: sidebar, from: 'home', open: 2,
        reach: async (page) => {
          const hide = page.locator('button[aria-label="Hide sidebar"]:visible');
          if (await hide.count()) await hide.first().click();
          await page.waitForTimeout(500);
        },
      },
      conversation: { url: `${CHATGPT}/c/${w.oldChat}`, template: 'gpt-user' },
    },
  };
}
