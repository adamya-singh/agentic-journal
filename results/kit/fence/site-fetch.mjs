// Loaded into the Journal's CLIs in a test world (node --import, by the agent's npm stand-in and the checks' journal
// door): a request of theirs to the web goes to the test Journal ($AGENTIC_JOURNAL_URL/__test/site-fetch), which has
// the world's fake site for that host answer it (results/kit/sites.ts) and records it as the Journal's. A host no fake
// site answers goes out as it would, and the fence stops it. Requests to the Journal itself are left alone; another
// service of this machine (his media stack on localhost) is asked of the world's sites first, as any host is.
const realFetch = globalThis.fetch;
const journal = process.env.AGENTIC_JOURNAL_URL;
const own = (url) => {
  try {
    const [u, j] = [new URL(url), new URL(journal)];
    return u.port === j.port && /^(127\.\d+\.\d+\.\d+|localhost|\[::1\])$/i.test(u.hostname);
  } catch {
    return false;
  }
};

if (journal && realFetch) {
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (!/^https?:/i.test(request.url) || own(request.url)) return realFetch(input, init);
    const headers = {};
    request.headers.forEach((value, key) => { headers[key] = value; });
    const body = ['GET', 'HEAD'].includes(request.method) ? undefined : Buffer.from(await request.arrayBuffer()).toString('base64');
    const answer = await realFetch(`${journal}/__test/site-fetch`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: request.url, method: request.method, headers, body }), signal: init?.signal,
    });
    if (answer.headers.get('x-results-not-site')) return realFetch(input, init);
    const response = new Response([204, 304].includes(answer.status) ? null : await answer.arrayBuffer(), { status: answer.status, headers: answer.headers });
    Object.defineProperty(response, 'url', { value: answer.headers.get('x-results-url') ?? request.url });
    return response;
  };
}
