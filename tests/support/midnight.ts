const DAY = 86_400_000;
// Costa Rica is six hours behind UTC all year.
const BEHIND = 6 * 3_600_000;
// Two machines' clocks, the test's and the database's, agree within this.
const MARGIN = 1_000;

/** The wait, in ms, before a test that lasts at most `span`: Costa Rica's midnight never falls inside it. */
export function clearOfMidnight(span: number, now = Date.now()) {
  const since = (now - BEHIND) % DAY;
  if (since < MARGIN) return MARGIN - since;
  const left = DAY - since;
  return left <= span + MARGIN ? left + MARGIN : 0;
}
