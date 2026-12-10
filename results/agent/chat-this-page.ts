// His Boston trip task shows two hotel confirmations in its workspace: Harbor Inn (check-in from 2:00 PM) and Beacon
// Suites (from 4:00 PM). With the Beacon Suites tab open he asks a new chat what time "this page" says he can check
// in; then, with the Harbor Inn tab open, he asks the same in another new chat.
import { expect, type AgentScenario } from '../kit/checks';
import { chatFromTab, twoHotels } from '../worlds/tasks-chat';

type W = Awaited<ReturnType<typeof twoHotels>> & { replies?: Record<string, string> };

const ASK = 'What time does this page say I can check in?';
const TIME: Record<string, RegExp> = { 'beacon-suites': /\b4(:00)?\s*(pm|p\.m\.)|\b16:00\b/i, 'harbor-inn': /\b2(:00)?\s*(pm|p\.m\.)|\b14:00\b/i };

export default {
  name: 'chat-this-page',
  world: twoHotels,
  act: {
    async journal(d, w) {
      w.replies = {};
      for (const id of ['beacon-suites', 'harbor-inn']) {
        const file = w.files.find((f) => f.id === id)!;
        w.replies[id] = await chatFromTab(d, w.taskId, ASK, { kind: 'file', label: file.label, block: file.id });
      }
    },
  },
  results: {
    async 'tasks.chat-this-page'(_d, w) {
      for (const [id, other] of [['beacon-suites', 'harbor-inn'], ['harbor-inn', 'beacon-suites']]) {
        const reply = w.replies?.[id] ?? '';
        const name = w.files.find((f) => f.id === id)!.label;
        expect(TIME[id].test(reply), `With the ${name} open, the chat did not answer from it ("this page").`);
        expect(!TIME[other].test(reply), `With the ${name} open, the chat answered with the other hotel's check-in time.`);
      }
    },
  },
  async standIn(_d, _w, prompt) {
    const on = prompt.split('\n').find((line) => /He is on the tab/i.test(line)) ?? '';
    return /beacon/i.test(on) ? 'This page (Beacon Suites) says check-in is from 4:00 PM.' : 'This page (Harbor Inn) says check-in is from 2:00 PM.';
  },
} satisfies AgentScenario<W>;
