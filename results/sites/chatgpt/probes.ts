// The fixed parts of ChatGPT Web compared between the fake and the real one (results/kit/parity.ts): the sidebar, the
// composer and its buttons, the model picker, and a conversation's turns.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  ['sidebar', 'nav', true],
  ['new chat', 'nav[aria-label="Chat history"] button, nav a[href="/"]', true],
  ['heading', 'main h1'],
  ['composer', 'form[data-type="unified-composer"]', true],
  ['editor', '[contenteditable="true"][role=textbox]', true],
  ['send', 'button[aria-label="Send"]', true],
  ['model picker', 'button[aria-label="Select ChatGPT model"], [data-testid="model-switcher-dropdown-button"]', true],
  ['menu', '[role=menu]', true],
  ['user turn', '[data-user-message-bubble]'],
  ['answer', 'h4[data-conversation-role="assistant"] + *, [data-message-author-role="assistant"]'],
];
