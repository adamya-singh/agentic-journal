// The fixed parts of an Overleaf page compared between the fake and the real one (results/kit/parity.ts): the project
// list's frame, the editor's toolbars, panes and controls, and the sign-in card.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  // the project list
  ['navbar', 'nav.navbar', true],
  ['sidebar', '.project-list-sidebar-wrapper-react', true],
  ['projects table', '.project-dash-table'],
  ['project link', '.project-dash-table tbody a'],
  ['new project', '#new-project-button-projects-table', true],
  ['h1', 'main h1, h1'],
  // the editor
  ['toolbar', '.ide-redesign-toolbar', true],
  ['menu File', '#toolbar-menu-bar-item-file', true],
  ['project title', '#project-title-options', true],
  ['rail', '.ide-rail', true],
  ['file tree', '.file-tree-panel'],
  ['file entry', '.file-tree li[role=treeitem]', true],
  ['editor toolbar', '.ol-cm-toolbar', true],
  ['gutter', '.cm-gutters'],
  ['source', '.cm-content'],
  ['line', '.cm-line'],
  ['recompile', '.compile-button', true],
  ['pdf toolbar', '.toolbar-pdf', true],
  ['pdf page', '.pdf-viewer .page, .pdf-viewer'],
  // the sign-in
  ['email', 'input[name=email]', true],
  ['submit', 'form[name=loginForm] button[type=submit]', true],
];
