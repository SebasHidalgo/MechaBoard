"use client";

import {
  Component,
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { LiveContext } from "@/components/live/context";
import { Notice } from "@/components/ui/notice";
import { waited } from "@/lib/board";
import { land, sectionsOf } from "@/lib/return-focus";

// What the board does on screen (docs/realtime.md, "The board"): its clock, its columns' ids, and the focus and the scroll when another person's move draws it again.

const Now = createContext(0);
const Ids = createContext("");

const MINUTE = 60_000;
// How often the board looks at itself, and how long it may be behind before it says so.
const LOOK = 5_000;
const BEHIND = 10_000;

// When each board came, by the browser's clock: Back shows one read a while ago.
const came = new Map<number, number>();
function cameAt(now: number) {
  const at = came.get(now) ?? Date.now();
  came.set(now, at);
  for (const old of [...came.keys()].slice(0, -20)) came.delete(old);
  return at;
}

/** The board's clock, from the server's: how long each card waits goes on by itself, and at `turn` (a date that comes, or the day's end) the board is read again. It says when it may be behind, and keeps asking. */
export function BoardClock({
  at,
  topic,
  now,
  turn,
  children,
}: {
  // The board's address: another one is the person's own filter.
  at: string;
  topic: string;
  // When the server read the board, and when it next reads otherwise.
  now: number;
  turn: number;
  children: ReactNode;
}) {
  const live = useContext(LiveContext);
  const [passed, setPassed] = useState({ since: now, ms: 0 });
  const [behind, setBehind] = useState<"cut" | "unanswered" | null>(null);
  // When the topic was last heard; null while it is.
  const silent = useRef<number | null>(null);
  useEffect(() => {
    const hub = live?.hub();
    if (!hub) return;
    return hub.follow(topic, (up) => {
      silent.current = up ? null : (silent.current ?? Date.now());
    });
  }, [live, topic]);
  useEffect(() => {
    // Counted from here: a phone's own clock may be wrong.
    const drawn = cameAt(now);
    const shown = Date.now();
    let turned = false;
    // The first fetch since this board was shown: each new board brings another `now`.
    let asked: number | null = null;
    const tick = () => {
      const ms = Math.max(0, Date.now() - drawn);
      setPassed({ since: now, ms });
      // Unheard, a board a minute old is read again.
      const old = silent.current !== null && ms >= MINUTE;
      if (turned || (now + ms < turn && !old)) return;
      turned = true;
      live?.refresh();
    };
    const look = () => {
      const time = Date.now();
      const long = (since: number | null | undefined) =>
        typeof since === "number" && time - since > BEHIND;
      const last = live?.refreshedAt.current ?? 0;
      const waiting = live?.waiting.current ?? null;
      if (last > shown) asked ??= waiting ? Math.max(waiting, shown) : last;
      // One asked for before this board counts from here: the board was just read.
      const unanswered = long(asked ?? (waiting && Math.max(waiting, shown)));
      // A newer version is the toast's to say: only a reload helps there.
      setBehind(
        live?.stale()
          ? null
          : unanswered
            ? "unanswered"
            : long(silent.current)
              ? "cut"
              : null,
      );
      if ((unanswered || long(waiting)) && long(last)) live?.refresh();
    };
    tick();
    look();
    const every = setInterval(tick, MINUTE);
    const looks = setInterval(look, LOOK);
    const ends = setTimeout(
      tick,
      Math.max(0, turn - now - (Date.now() - drawn)),
    );
    // A phone put away stops its timers.
    const back = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", back);
    const online = () => live?.refresh();
    addEventListener("online", online);
    return () => {
      clearInterval(every);
      clearInterval(looks);
      clearTimeout(ends);
      document.removeEventListener("visibilitychange", back);
      removeEventListener("online", online);
    };
  }, [live, now, turn]);
  return (
    <Now value={now + (passed.since === now ? passed.ms : 0)}>
      <BoardKept at={at}>
        {/* Under the bar, so someone further down sees it too. */}
        <div
          role="status"
          data-behind={behind ?? undefined}
          className="sticky top-[calc(var(--top-bar)+0.5rem)] z-board empty:hidden"
        >
          {behind && (
            <Notice tone="warning" title="La pizarra puede no estar al día">
              {behind === "cut"
                ? "Los cambios de los demás pueden tardar hasta un minuto en verse."
                : "No hay conexión con el servidor. Cuando vuelva, la pizarra se pone al día sola."}
            </Notice>
          )}
        </div>
        {children}
      </BoardKept>
    </Now>
  );
}

/** «3 h»: since when, by the board's clock. */
export const Waited = ({ since }: { since: number }) =>
  waited(new Date(since), new Date(useContext(Now)));

/** The columns' ids, this board's own: the router keeps another one hidden in the page. */
export const BoardIds = ({ children }: { children: ReactNode }) => (
  <Ids value={useId()}>{children}</Ids>
);
type Of = { state: string };
export function Column({ state, ...props }: ComponentProps<"li"> & Of) {
  return (
    <li id={`${useContext(Ids)}${state}`} data-column={state} {...props} />
  );
}
export function ToColumn({ state, ...props }: ComponentProps<"a"> & Of) {
  return <a href={`#${useContext(Ids)}${state}`} {...props} />;
}

const ORDER = "[data-order]";
type Seen = {
  focused: {
    at: Element;
    // Its card's, if it is on one.
    order: string;
    column: string;
    around: Element[];
  } | null;
  // The cards on screen, and where each was.
  cards: { at: HTMLElement; top: number }[];
};

/** The board drawn again under someone (`at`, its address): the focus follows its card to its new column, and what they were reading stays where it was. */
class BoardKept extends Component<{ at: string; children: ReactNode }> {
  root: HTMLDivElement | null = null;
  getSnapshotBeforeUpdate(): Seen | null {
    if (!this.root) return null;
    const at = document.activeElement;
    const own = at?.closest<HTMLElement>(ORDER);
    const cards = [...this.root.querySelectorAll<HTMLElement>(ORDER)].flatMap(
      (card) => {
        const { top, bottom } = card.getBoundingClientRect();
        return bottom > 0 && top < innerHeight ? [{ at: card, top }] : [];
      },
    );
    return {
      focused:
        at && this.root.contains(at)
          ? {
              at,
              order: own?.dataset.order ?? "",
              column:
                own?.closest<HTMLElement>("[data-column]")?.dataset.column ??
                "",
              around: sectionsOf(at),
            }
          : null,
      cards,
    };
  }
  componentDidUpdate(was: { at: string }, _: unknown, seen: Seen | null) {
    if (!this.root || !seen) return;
    // Safari keeps no place by itself when rows come or go above it; at the top, or with a filter of one's own, no browser does.
    if (
      !CSS.supports("overflow-anchor", "auto") &&
      scrollY > 0 &&
      was.at === this.props.at
    ) {
      // The middle one, a tie for the smaller move: a card may have changed place by itself.
      const shifts = seen.cards
        .filter((c) => c.at.isConnected)
        .map((c) => c.at.getBoundingClientRect().top - c.top)
        .sort((a, b) => a - b);
      const middle = shifts.length >> 1;
      const moved =
        shifts.length % 2 ||
        Math.abs(shifts[middle]) < Math.abs(shifts[middle - 1])
          ? shifts[middle]
          : shifts[middle - 1];
      if (moved) scrollBy({ top: moved, behavior: "instant" });
    }
    if (!seen.focused || seen.focused.at.isConnected) return;
    if (document.activeElement !== document.body) return;
    const { order, column, around } = seen.focused;
    const next =
      this.root.querySelector<HTMLElement>(
        `[data-order="${CSS.escape(order)}"] a`,
      ) ??
      this.root.querySelector<HTMLElement>(
        `[data-column="${CSS.escape(column)}"] h2`,
      );
    // Not a card's, or the last card gone and the columns with it.
    if (!next) return land(around, { preventScroll: true });
    if (next.matches("h2")) next.tabIndex = -1;
    next.focus({ preventScroll: true });
  }
  render() {
    return (
      <div
        ref={(el) => void (this.root = el)}
        className="flex min-w-0 flex-col gap-5 md:gap-6"
      >
        {this.props.children}
      </div>
    );
  }
}
