// What React sends for liveRefreshAction(new FormData()): its one part is the empty form.
const ONLY_AN_EMPTY_FORM = '["$K1"]';

const isLiveFetch = (init?: RequestInit) =>
  init?.body instanceof FormData &&
  new Headers(init.headers).has("next-action") &&
  [...init.body.keys()].length === 1 &&
  init.body.get("0") === ONLY_AN_EMPTY_FORM;

/** A live fetch's answer reaches the page whole or not at all (docs/realtime.md, "An answer cut short"). */
export const wholeAnswers =
  (fetch: typeof window.fetch): typeof window.fetch =>
  async (input, init) => {
    const answer = await fetch(input, init);
    // Cut short, this refuses as a request that never got there.
    if (isLiveFetch(init)) await answer.clone().arrayBuffer();
    return answer;
  };
