// The template language of the site packs (./index.ts, render) as browser code, for fakes whose own scripts fill
// their pack's parts in the page (an app that draws itself): renderT(template, data), with T = window.RESULTS_SKIN.
/**
 * The site pack's template language (results/sites/pack/index.ts) in the browser: renderT(template, data), for the
 * parts of the real pages the fake's scripts fill (window.RESULTS_SKIN, set only when the pack is on this machine).
 */
export const RENDER_JS = String.raw`
  var T = window.RESULTS_SKIN || null;
  var parsedT = {};
  function escT(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function renderT(t, data) {
    var root = parsedT[t];
    if (!root) {
      var TOKEN = /<!--\{\{([#/][a-z]+|else)\s*([^}]*?)\}\}-->|\{\{\{\s*([^}]+?)\s*\}\}\}|\{\{\s*([^}#/]+?)\s*\}\}/g;
      root = []; var stack = [{ node: null, list: root }], last = 0, m;
      while ((m = TOKEN.exec(t))) {
        var top = stack[stack.length - 1];
        if (m.index > last) top.list.push({ k: 't', v: t.slice(last, m.index) });
        last = m.index + m[0].length;
        if (m[1]) {
          if (m[1] === '#each' || m[1] === '#if' || m[1] === '#unless') { var n = { k: m[1].slice(1), name: m[2].trim(), body: [], other: [] }; top.list.push(n); stack.push({ node: n, list: n.body }); }
          else if (m[1] === 'else') top.list = top.node.other;
          else stack.pop();
        } else if (m[3]) top.list.push({ k: 'r', name: m[3] });
        else top.list.push({ k: 'v', name: m[4] });
      }
      if (last < t.length) root.push({ k: 't', v: t.slice(last) });
      parsedT[t] = root;
    }
    function look(scopes, name) {
      if (name === '.') return scopes[scopes.length - 1];
      var parts = name.split('.');
      for (var i = scopes.length - 1; i >= 0; i--) {
        var sc = scopes[i];
        if (sc && typeof sc === 'object' && parts[0] in sc) { var v = sc[parts[0]]; for (var j = 1; j < parts.length; j++) v = v && typeof v === 'object' ? v[parts[j]] : undefined; return v; }
      }
      return undefined;
    }
    function truthy(v) { return Array.isArray(v) ? v.length > 0 : !!v; }
    function walk(nodes, scopes, out) {
      nodes.forEach(function (n) {
        if (n.k === 't') out.push(n.v);
        else if (n.k === 'v') out.push(escT(look(scopes, n.name)));
        else if (n.k === 'r') { var r = look(scopes, n.name); out.push(r == null ? '' : String(r)); }
        else if (n.k === 'each') { var l = look(scopes, n.name); if (Array.isArray(l) && l.length) l.forEach(function (it) { walk(n.body, scopes.concat([it]), out); }); else walk(n.other, scopes, out); }
        else { var yes = truthy(look(scopes, n.name)) === (n.k === 'if'); walk(yes ? n.body : n.other, scopes, out); }
      });
    }
    var out = []; walk(root, [data], out); return out.join('');
  }
`;
