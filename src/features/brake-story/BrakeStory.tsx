"use client";

import dynamic from "next/dynamic";
import {
  Component,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { colones } from "@/lib/sample";
import { cardVisibility, chapterAt, sampleScalar } from "./evaluate";
import { type StoryLook, neutralLook } from "./look";
import { LIVE_3D, subscribeGl, testMode, weakGl } from "./env";
import { acquireLenis, registerScroll, releaseLenis } from "./scroll";
import { type Timeline, clamp01, defaultTimeline, span } from "./timeline";

const BrakeScene = dynamic(() => import("./BrakeScene"), { ssr: false });

// A failed model load keeps the poster instead of taking the story down.
class SceneBoundary extends Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

type Listener = (p: number) => void;
const ProgressContext = createContext<{
  subscribe: (fn: Listener) => () => void;
} | null>(null);

// Run a callback on every progress change without re-rendering.
export function useStoryProgress(fn: Listener) {
  const ctx = useContext(ProgressContext);
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => ctx?.subscribe((p) => ref.current(p)), [ctx]);
}

const noop = () => () => {};
const reducedQuery = "(prefers-reduced-motion: reduce)";
function subscribeMq(q: string) {
  return (cb: () => void) => {
    const mq = window.matchMedia(q);
    mq.addEventListener("change", cb);
    return () => mq.removeEventListener("change", cb);
  };
}
function useMedia(q: string) {
  return useSyncExternalStore(
    subscribeMq(q),
    () => window.matchMedia(q).matches,
    () => false,
  );
}
export const useReducedMotion = () => useMedia(reducedQuery);

type BrakeStoryProps = {
  label: string;
  cards: React.ReactNode[];
  // Cards for the stills sequence (reduced motion or weak GPU); defaults to cards.
  stillCards?: React.ReactNode[];
  // A plain label above each chapter of the touch story.
  stillLabels?: React.ReactNode[];
  timeline?: Timeline;
  look?: StoryLook;
  // Section height in viewport heights.
  length?: number;
  // Layers inside the canvas box; [data-anchor] children get --ax/--ay.
  labels?: React.ReactNode;
  // Layers behind and in front of the canvas, inside the pinned stage.
  backdrop?: React.ReactNode;
  overlay?: React.ReactNode;
  // Touch-story stills (also reduced motion and weak GPUs), one per chapter.
  stills?: { src: string; alt: string }[];
  poster?: { src: string; alt: string; className?: string };
  className?: string;
  stageClassName?: string;
  canvasClassName?: string;
  cardClassName?: string;
  stillsClassName?: string;
};

const defaultCard =
  "absolute inset-x-4 bottom-6 opacity-(--card-in) translate-y-[calc((1-var(--card-in))*1.5rem)] md:inset-x-auto md:left-10 md:bottom-auto md:top-1/2 md:w-[26rem] md:-translate-y-1/2";

export function BrakeStory({
  label,
  cards,
  stillCards = cards,
  stillLabels,
  timeline = defaultTimeline,
  look = neutralLook,
  length = 7,
  labels,
  backdrop,
  overlay,
  stills,
  poster = {
    src: "/models/brake/poster.webp",
    alt: "Freno de disco ensamblado: disco ventilado, mordaza y cubo",
  },
  className = "",
  stageClassName = "",
  canvasClassName = "absolute inset-0",
  cardClassName = defaultCard,
  stillsClassName = "",
}: BrakeStoryProps) {
  const reduced = useReducedMotion();
  const desktop = useMedia(LIVE_3D);
  const section = useRef<HTMLElement>(null);
  const canvasBox = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const listeners = useRef(new Set<Listener>());
  const [ctx] = useState(() => ({
    subscribe(fn: Listener) {
      listeners.current.add(fn);
      fn(progress.current);
      return () => void listeners.current.delete(fn);
    },
  }));
  const test = useSyncExternalStore(noop, testMode, () => false);
  const weak = useSyncExternalStore(subscribeGl, weakGl, () => false);
  // Touch devices never fetch the 3D code, models or HDRs.
  const live = desktop && !reduced && !weak;
  const [load, setLoad] = useState(false);
  const [ready, setReady] = useState(false);
  const [lost, setLost] = useState(false);
  const fade = test ? "" : "transition-opacity duration-500";
  const stillList = useRef<HTMLOListElement>(null);

  // Touch story: each chapter eases in once as it arrives (transform and opacity only).
  useEffect(() => {
    const ol = stillList.current;
    if (!ol || live || reduced) return;
    ol.dataset.anim = "";
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            (e.target as HTMLElement).dataset.in = "";
            io.unobserve(e.target);
          }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    for (const li of ol.children) io.observe(li);
    return () => {
      io.disconnect();
      delete ol.dataset.anim;
    };
  }, [live, reduced]);

  // Fetch the 3D once the page has painted.
  useEffect(() => {
    if (!live) return;
    const idle =
      window.requestIdleCallback ??
      ((cb: () => void) => window.setTimeout(cb, 400));
    const id = idle(() => setLoad(true), { timeout: 1500 });
    return () => (window.cancelIdleCallback ?? window.clearTimeout)(id);
  }, [live]);

  // The tallest card sets --story-cards-h, so layouts can keep the model clear of every card.
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const cardEls = [...el.querySelectorAll<HTMLElement>("[data-story-card]")];
    const measure = () =>
      el.style.setProperty(
        "--story-cards-h",
        `${Math.max(...cardEls.map((c) => c.offsetHeight))}px`,
      );
    measure();
    const ro = new ResizeObserver(measure);
    cardEls.forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = section.current;
    if (!el || !live) return;
    const cardEls = [...el.querySelectorAll<HTMLElement>("[data-story-card]")];
    const stillEls = [
      ...el.querySelectorAll<HTMLElement>("[data-story-still]"),
    ];
    const counters = [...el.querySelectorAll<HTMLElement>("[data-count]")];
    // Counters hold the width of their final value (server-rendered), so counting never shifts the line.
    for (const c of counters) {
      const cs = getComputedStyle(c);
      if (cs.display === "inline") c.style.display = "inline-block";
      c.style.minInlineSize = `${(c.getBoundingClientRect().width / parseFloat(cs.fontSize)).toFixed(3)}em`;
      c.style.textAlign = "end";
    }
    const states: string[] = [];

    const apply = (p: number) => {
      const { index } = chapterAt(timeline.chapters, p);
      el.style.setProperty("--story-p", p.toFixed(4));
      el.style.setProperty(
        "--story-glow",
        sampleScalar(timeline.glow, p).toFixed(3),
      );
      el.style.setProperty(
        "--story-open",
        sampleScalar(timeline.open, p).toFixed(3),
      );
      el.dataset.chapter = timeline.chapters[index].id;
      // Until the 3D is ready, the chapter's still stands in for it.
      for (const s of stillEls)
        s.dataset.active = String(Number(s.dataset.storyStill) === index);
      cardEls.forEach((card, i) => {
        const c = timeline.chapters[i];
        if (!c) return;
        const vis = cardVisibility(timeline.chapters, i, p);
        card.style.setProperty("--card-in", vis.toFixed(3));
        card.style.setProperty("--card-t", span(p, c.start, c.end).toFixed(3));
        const state = i === index ? "active" : i < index ? "after" : "before";
        if (states[i] !== state) {
          states[i] = state;
          card.dataset.state = state;
        }
        const hidden = vis < 0.01;
        if (card.inert !== hidden) {
          card.inert = hidden;
          card.setAttribute("aria-hidden", hidden ? "true" : "false");
          card.style.visibility = hidden ? "hidden" : "";
        }
      });
      for (const c of counters) {
        const [a, b] = (c.dataset.countAt ?? "0,1").split(",").map(Number);
        const t = clamp01(span(p, a, b));
        const eased = 1 - Math.pow(1 - t, 3);
        const v = Number(c.dataset.count) * eased;
        // A [data-count-value] child receives digits only, so ₡ can be styled apart.
        const slot = c.querySelector<HTMLElement>("[data-count-value]");
        if (slot) slot.textContent = colones(v).slice(1);
        else
          c.textContent =
            c.dataset.countFormat === "plain"
              ? Math.round(v).toLocaleString("es-CR")
              : colones(v);
      }
      for (const fn of listeners.current) fn(p);
    };

    const { ScrollTrigger } = registerScroll();
    acquireLenis();
    const st = ScrollTrigger.create({
      trigger: el,
      start: "top top",
      end: "bottom bottom",
      onUpdate: (self) => {
        progress.current = self.progress;
        apply(self.progress);
      },
    });
    progress.current = st.progress;
    apply(st.progress);
    return () => {
      st.kill();
      releaseLenis();
    };
  }, [live, timeline]);

  // Both trees are server-rendered; CSS picks one, so there is no flash or shift.
  return (
    <ProgressContext.Provider value={ctx}>
      <section
        aria-label={label}
        data-brake-story="still"
        // The touch story; beside the live 3D it stays readable to screen readers, its links out of the tab order.
        className={`live3d:sr-only live3d:[&_:is(a,button)]:invisible ${className}`}
      >
        <ol ref={stillList} className={stillsClassName}>
          {timeline.chapters.map((c, i) => (
            <li key={c.id} data-chapter={c.id} className="relative">
              {stillLabels?.[i]}
              {stills?.[i] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={stills[i].src}
                  alt={stills[i].alt}
                  width={1200}
                  height={900}
                  loading="lazy"
                  decoding="async"
                  className="h-auto w-full"
                />
              )}
              <div
                data-story-card
                data-state="active"
                style={{ "--card-in": 1, "--card-t": 1 } as React.CSSProperties}
              >
                {stillCards[i]}
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section
        ref={section}
        aria-label={label}
        data-brake-story="live"
        data-chapter={timeline.chapters[0].id}
        className={`relative hidden live3d:block ${className}`}
        style={
          {
            height: `${length * 100}svh`,
            "--story-p": 0,
            "--story-glow": 0,
            "--story-open": 0,
          } as React.CSSProperties
        }
      >
        <div className={`sticky top-0 h-svh overflow-hidden ${stageClassName}`}>
          {backdrop}
          <div ref={canvasBox} className={canvasClassName}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={poster.src}
              alt={poster.alt}
              width={1400}
              height={1400}
              decoding="async"
              // Lazy: never fetched where this section is display:none (touch).
              loading="lazy"
              data-story-still="0"
              data-active="true"
              // Sized by height, like the camera's vertical field of view, so the 3D takes over at the same size.
              className={`pointer-events-none absolute top-1/2 left-1/2 h-full w-auto max-w-none -translate-x-1/2 -translate-y-1/2 select-none data-[active=false]:opacity-0 ${fade} ${ready ? "invisible" : ""} ${poster.className ?? ""}`}
            />
            {/* While the model loads, or if its context is lost, each chapter shows its still; only opacity changes, never layout. */}
            {stills?.slice(1).map((s, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={s.src}
                src={s.src}
                alt=""
                width={1200}
                height={900}
                loading="lazy"
                decoding="async"
                data-story-still={i + 1}
                data-active="false"
                className={`pointer-events-none absolute inset-0 size-full object-contain select-none data-[active=false]:opacity-0 ${fade} ${ready ? "invisible" : ""}`}
              />
            ))}
            {load && !weak && !lost && (
              <SceneBoundary>
                <BrakeScene
                  progress={progress}
                  timeline={timeline}
                  look={look}
                  anchors={canvasBox}
                  subscribe={ctx.subscribe}
                  onReady={() => setReady(true)}
                  onLost={() => {
                    setReady(false);
                    setLost(true);
                  }}
                />
              </SceneBoundary>
            )}
            {labels}
          </div>
          {overlay}
          {cards.map((card, i) => (
            <div
              key={timeline.chapters[i]?.id ?? i}
              data-story-card
              data-chapter={timeline.chapters[i]?.id}
              data-state={i === 0 ? "active" : "before"}
              aria-hidden={i === 0 ? "false" : "true"}
              inert={i !== 0}
              className={cardClassName}
              style={
                {
                  "--card-in": i === 0 ? 1 : 0,
                  "--card-t": 0,
                  visibility: i === 0 ? undefined : "hidden",
                } as React.CSSProperties
              }
            >
              {card}
            </div>
          ))}
        </div>
      </section>
    </ProgressContext.Provider>
  );
}
