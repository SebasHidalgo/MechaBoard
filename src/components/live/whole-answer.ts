// What React sends for liveRefreshAction(new FormData()): its one part is the empty form.
const ONLY_AN_EMPTY_FORM = '["$K1"]';

const isLiveFetch = (init?: RequestInit) =>
  init?.body instanceof FormData &&
  new Headers(init.headers).has("next-action") &&
  [...init.body.keys()].length === 1 &&
  init.body.get("0") === ONLY_AN_EMPTY_FORM;

// A connection gone silent: given up by then, so a person's own save behind it goes out.
const LIMIT_MS = 20_000;

/** A live fetch's answer reaches the page whole or not at all (docs/realtime.md, "An answer cut short"). */
export const wholeAnswers =
  (fetch: typeof window.fetch, limit = LIMIT_MS): typeof window.fetch =>
  async (input, init) => {
    if (!isLiveFetch(init)) return fetch(input, init);
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), limit);
    try {
      const answer = await fetch(input, { ...init, signal: late.signal });
      await answer.clone().arrayBuffer();
      return answer;
    } catch (e) {
      // As a request that never got there.
      throw late.signal.aborted ? new TypeError("Too late", { cause: e }) : e;
    } finally {
      clearTimeout(timer);
    }
  };
