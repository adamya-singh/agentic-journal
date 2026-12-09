import { expect, type AppCheck } from '../kit/checks';
import { PNG } from '../worlds/jobs';

type Item = { kind: string; description: string; page: string | null; imageUrls: string[] };

export default {
  result: 'system.bug-capture',
  ways: {
    async 'a bug with a screenshot, from the header on Media'(d) {
      const form = new FormData();
      for (const [key, value] of Object.entries({ kind: 'bug', description: 'Save on the quick-add sheet does nothing', prompt: '', page: '/media' })) form.set(key, value);
      form.append('images', new Blob([PNG], { type: 'image/png' }), 'screenshot.png');
      await d.post('/api/bugs-features', form);
      const item = ((await d.get('/api/bugs-features')).data as Item[]).find((i) => i.description === 'Save on the quick-add sheet does nothing');
      expect(item?.kind === 'bug' && item.page === '/media', 'The bug you captured is not on the Bugs & Features page.');
      expect(item.imageUrls.length === 1 && await d.get(item.imageUrls[0]).then(() => true, () => false), 'The screenshot did not land with the bug you captured.');
    },
  },
} satisfies AppCheck;
