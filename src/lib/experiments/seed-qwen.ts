// The Qwen Feature Playground record as it stood on 2026-12-07, when the project was added to the page: what was on
// the training machine then (/home/win10ubuntu/projects/qwen-feature-playground), nothing more. Experiment 00 is the
// first pass of his ChatGPT export through the published SAE; the three planned ones are his TODO.md, as questions,
// dated with 00 (the record has no other date for them). They have not run, so they have no number: their keys are
// plan keys, 9001 to 9003 (types.ts's PLAN_KEYS_FROM), and the first of them to start becomes 01. A machine with no Qwen files starts from these; the files are written on
// the first change. His note on the project is kept as he said it, whole.
import type { Experiment, ExperimentStore, ProjectNote, Writeup } from './types.ts';

const base = { notes: '', flagged: false, groups: [] as string[], model: '', numbers: [] as string[], answer: '', buildsOn: [] as string[] };

const DIRECTIONS = [
  { id: 'chats', name: 'My chats through the SAE', hue: 1, order: 0 },
  { id: 'own', name: 'An SAE of my own', hue: 6, order: 1 },
  { id: 'hand', name: 'Features by hand', hue: 3, order: 2 },
];

const ZERO: Experiment = {
  ...base,
  id: '00', when: '2026-07-17', day: 'Jul 17', order: 0, direction: 'chats', status: 'finding',
  question: "Which of the published SAE's 65,536 features do my ChatGPT conversations fire?",
  answer: '28,968 of the 65,536 features fired at least once across 2,771 conversations. Which ones matter is not read yet: 2 features have an interpretation.',
  numbers: ['2,771 conversations', '7.39M tokens', '28,968 of 65,536 fired', '3 h 46 m on the 3090'],
  details: 'The first pass of my ChatGPT export through the published SAE. The dataset run (20260717T213746Z-db365dd0) exported 2,790 conversations and 10,628 turns; 2,771 conversations were analysed, visible chat only, and 15,934 records were skipped, mostly binary attachments. The SAE run (20260717T214247Z-8f174162) read 7,391,207 tokens (4.17M assistant, 3.12M user, 0.10M template) through Qwen/Qwen3-8B@b968826 with sammyliu/qwen3-8b-sae-l36-topk64 at hookpoint layers.35: TopK 64, input width 4,096, a rolling context of 2,048 tokens, bfloat16. It took 13,566 s of GPU work and used 21.5 of the 3090\'s 24 GB. Features fired on assistant tokens: 28,868; on user tokens: 28,823. The SAE was trained on assistant tokens, so what fires on user tokens is out-of-distribution evidence. Interpretations: 2 completed, 2 failed, 1 queued. Outputs are under chatgpt-export/sae-runs/20260717T214247Z-8f174162/: 30 token Parquet shards, feature-stats.parquet, feature-examples.parquet and graph.json with 618 co-firing edges.',
  picture: 'fire', model: 'qwen-sae',
};

const PLANNED: Experiment[] = [
  { ...base, id: '9001', when: '2026-07-17', day: 'Jul 17', order: 1, direction: 'own', status: 'planned', picture: 'dict',
    question: 'Do I understand sparse autoencoders well enough to implement one, and should I train my own for Qwen?',
    details: 'Read how a TopK sparse autoencoder is built and trained, well enough to write one. Then decide whether training one for Qwen is worth the GPU time.' },
  { ...base, id: '9002', when: '2026-07-17', day: 'Jul 17', order: 2, direction: 'own', status: 'planned', picture: 'sae',
    question: "Does an SAE trained on Qwen's activations over my own conversations find features the published one misses?",
    details: "Train an SAE on Qwen's layer-36 activations over my own conversations and compare its features with the published SAE's." },
  { ...base, id: '9003', when: '2026-07-17', day: 'Jul 17', order: 3, direction: 'hand', status: 'planned', picture: 'byhand',
    question: 'Can I find a feature by hand, by recording activations for chosen examples and comparing them?',
    details: 'Record the activations for examples I choose, with and without the thing I am looking for, and compare them to find the direction that carries it.' },
];

export const SEED_QWEN: ExperimentStore = { version: 1, id: 'qwen', project: 'Qwen Feature Playground', directions: DIRECTIONS, experiments: [ZERO, ...PLANNED] };

// ---- Experiment 00's write-up: only what is on the PC.
const t = (text: string) => ({ kind: 'text' as const, text });
const NEXT = PLANNED.map((e) => ({ title: e.question, why: e.details }));
const ZERO_WRITEUP: Writeup = {
  question: '', measure: '', outcome: '', setup: '', parts: [], trust: [], meaning: '', lesson: '', next: [], log: '',
  run: { state: 'Finished', line: 'Jul 17 · dataset run and SAE run finished · 3 h 46 m on the 3090 · interpretations: 2 completed, 2 failed, 1 queued', watch: [], command: '', stages: [], housekeeping: [], files: [] },
  updated: '2026-07-18T09:00:00.000Z',
  post: {
    title: "00. Which of the SAE's 65,536 features do my chats fire?",
    tldr: "28,968 of the published SAE's 65,536 features fired at least once across 2,771 of my ChatGPT conversations: 7.39M tokens, 3 h 46 m on the 3090. Which of them matter is not read yet: 2 features have an interpretation so far.",
    sections: [
      { name: 'Problem', gist: "Qwen3-8B's layer-36 activations are 4,096 dense numbers per token. A published sparse autoencoder rewrites each as 64 active features out of 65,536, which is a way to see what my own conversations use.",
        story: [t("At layer 36 (`layers.35`, the last of 36), Qwen3-8B carries 4,096 numbers per token, all of them busy at once. The published SAE `sammyliu/qwen3-8b-sae-l36-topk64` rewrites each of those vectors as 64 active features out of 65,536 (TopK 64). This first run asks the simplest question of my ChatGPT export: which of those features fire at all.")],
        detail: [] },
      { name: 'Experiment', gist: 'Every visible message of 2,771 conversations went through Qwen3-8B with the SAE at layers.35, 2,048 tokens of context at a time, in bfloat16.',
        story: [t('The dataset run exported 2,790 conversations and 10,628 turns. 2,771 conversations were analysed, visible chat only; 15,934 records were skipped, mostly binary attachments. The SAE run then read all 7,391,207 tokens.')],
        detail: [
          { kind: 'table', head: ['Setting', 'Value'], rows: [
            ['Base model', 'Qwen/Qwen3-8B@b968826'], ['SAE', 'sammyliu/qwen3-8b-sae-l36-topk64'], ['Hookpoint', 'layers.35'], ['TopK', '64'],
            ['Input width', '4,096'], ['Features', '65,536'], ['Rolling context', '2,048 tokens'], ['Precision', 'bfloat16'],
            ['Dataset run', '20260717T213746Z-db365dd0'], ['SAE run', '20260717T214247Z-8f174162'],
          ] },
        ] },
      { name: 'Outcome', gist: '28,968 of the 65,536 features fired at least once: 28,868 on assistant tokens and 28,823 on user tokens.',
        story: [
          { kind: 'figure', caption: 'Features that fired at least once, by the role of the token, out of the SAE\'s 65,536. User tokens are out of distribution for this SAE (see Can I trust it?).', figure: { type: 'bars', of: 65536, rows: [
            { label: 'Any token', value: 28968, note: '44 % of 65,536', tone: 'accent', strong: true },
            { label: 'Assistant tokens', value: 28868, note: '4.17M tokens', tone: 'blue', strong: false },
            { label: 'User tokens', value: 28823, note: '3.12M tokens · out of distribution', tone: 'soft', strong: false },
          ] } },
          t('Which of them matter is not read yet. Interpretations: 2 completed, 2 failed, 1 queued.'),
        ],
        detail: [
          { kind: 'table', head: ['Tokens', 'Count'], rows: [['Assistant', '4.17M'], ['User', '3.12M'], ['Template', '0.10M'], ['All', '7,391,207']] },
          t('`graph.json` holds 618 co-firing edges between features.'),
        ] },
      { name: 'Can I trust it?', gist: 'The ONNX check passed. What fires on user tokens is out-of-distribution evidence, and "fired at least once" is a low bar.',
        story: [{ kind: 'checks', items: [
          { text: 'The ONNX check passed: max value error 2.1e-06.', ok: true },
          { text: 'The SAE was trained on assistant tokens, so what fires on user tokens is out-of-distribution evidence.', ok: false },
          { text: 'Fired at least once is a low bar: a feature that fired on one token counts as much as one that fired on millions.', ok: false },
          { text: 'Only visible chat went in: 15,934 records were skipped, mostly binary attachments.', ok: false },
          { text: 'Only 2 features have an interpretation, so nothing here says what the features are.', ok: false },
        ] }],
        detail: [] },
      { name: 'What next', gist: 'Three experiments are planned: understand SAEs well enough to build one, train one on my own conversations, and find a feature by hand.',
        story: [{ kind: 'next', items: NEXT }],
        detail: [] },
      { name: 'How it ran', gist: 'One SAE run on the RTX 3090: 13,566 s of GPU work, 21.5 of 24 GB at most.',
        story: [{ kind: 'listing', text: 'dataset run   ok   2,790 conversations, 10,628 turns exported · 2,771 analysed\nSAE run       ok   7,391,207 tokens · 13,566 s on the 3090 · 21.5 of 24 GB\nONNX check    ok   max value error 2.1e-06\ninterpret     ok   2 completed\ninterpret     failed   2 failed\ninterpret     waiting   1 queued' }],
        detail: [{ kind: 'files', files: [
          { path: 'chatgpt-export/sae-runs/20260717T214247Z-8f174162/', note: 'the SAE run: 30 token Parquet shards and the files below' },
          { path: '…/feature-stats.parquet', note: '' },
          { path: '…/feature-examples.parquet', note: '' },
          { path: '…/graph.json', note: '618 co-firing edges' },
        ] }] },
    ],
  },
};

export const SEED_QWEN_WRITEUPS: Record<string, Writeup> = { '00': ZERO_WRITEUP };

// ---- His note on the project, verbatim.
export const SEED_QWEN_NOTES: ProjectNote[] = [{
  id: 'n1', at: '2026-12-07T15:00:00.000Z',
  text: "By the way, it's not going to be like as small and tiny scope as the project is right now. Um, I don't know if this matters for the experiments page you're designing, so if it doesn't, then ignore it. But yeah, that LLM project is going to be where I work on LLMs in general, where I learn stuff. Basically, the end goal of my LLM project is personalization. Even I don't know exactly what that means so far, but like, I think that's obviously the direction of AI for the next decade or two. Is like, it won't be like, oh, do you use Claude or do you use ChatGPT? It'll be like, oh, who is your AI? Like, every person's AI will be so individualized and like personal and like perfect for them that like they won't want to use anything else. If nothing else, just add this whole message, like quote, to some notes box somewhere on the LLM experiments page. It could be at the bottom or something, like wherever.",
}];
