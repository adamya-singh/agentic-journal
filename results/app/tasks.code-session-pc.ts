import { expect, type AppCheck } from '../kit/checks';
import { CODEX_REPLY } from '../kit/machines';
import { opened, pcCodeTask, sessionsOf, stepsOf, within } from '../worlds/code-sessions';

export default {
  result: 'tasks.code-session-pc',
  ways: {
    async 'he picks tide-model on his PC and starts Codex there'(d) {
      const w = await pcCodeTask(d);
      const picked = w.pc['tide-model'];
      await d.post('/api/tasks/sessions', { action: 'place', taskId: w.taskId, place: { host: 'pc', cwd: picked.place } });
      const link = await d.post('/api/tasks/sessions', { action: 'start', taskId: w.taskId, agent: 'codex', text: 'List what this folder holds.' })
        .then((answer) => answer.data, (error: Error) => { throw new Error(`Starting Codex on your PC in tide-model failed: ${error.message.replace(/^[^(]*\(([\s\S]*)\)$/, '$1')}`); });
      const ran = w.codex.threads.map((t) => t.cwd);
      expect(ran.length === 1, ran.length ? `Starting one Codex session on your PC started ${ran.length}.` : 'No Codex session started on your PC.');
      expect(ran[0] === picked.there, `The Codex session on your PC runs in ${ran[0]}, not in tide-model, the folder you picked there (${picked.there}).`);
      const answered = await within(async () => stepsOf(await opened(w.taskId, link.id)).includes(CODEX_REPLY));
      expect(answered, 'The Codex session on your PC did not answer in the workspace.');
      const place = (await sessionsOf(w.taskId)).place;
      expect(place.host === 'pc' && place.cwd === picked.place, `The workspace does not show tide-model on your PC as where the task’s sessions run (it shows ${place.cwd} on ${place.host}).`);
    },
  },
} satisfies AppCheck;
