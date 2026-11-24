"use client";

import { useEffect, useState } from "react";

// /?debug=scroll on a dev build: a panel for Guillermo's iPhone, where we cannot reproduce iOS scrolling.
export function ScrollDebug() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get("debug") !== "scroll") return;
    fetch("/dev/scroll-debug", { cache: "no-store" })
      .then((r) => r.ok && setOn(true))
      .catch(() => {});
  }, []);
  return on ? <Panel /> : null;
}

type Entry = { t: number; kind: string; text: string };

const name = (el: Element) => {
  const id = el.id ? `#${el.id}` : "";
  const cls =
    typeof el.className === "string" && el.className
      ? `.${el.className.split(" ")[0]}`
      : "";
  const label = el.getAttribute("aria-label");
  return `${el.tagName.toLowerCase()}${id}${cls}${label ? ` "${label.slice(0, 24)}"` : ""}`;
};

function Panel() {
  const [log, setLog] = useState<Entry[]>([]);
  const [y, setY] = useState(0);

  useEffect(() => {
    const t0 = performance.now();
    const add = (kind: string, text: string) =>
      setLog((l) =>
        [{ t: (performance.now() - t0) / 1000, kind, text }, ...l].slice(0, 14),
      );

    // Address bar and keyboard: every visual-viewport resize.
    const vv = window.visualViewport;
    const onVv = () =>
      vv &&
      add(
        "viewport",
        `${Math.round(vv.width)}×${Math.round(vv.height)} top ${Math.round(vv.offsetTop)} · y ${Math.round(scrollY)}`,
      );
    vv?.addEventListener("resize", onVv);

    // Safari has no layout-shift entries: watch every section's size instead.
    const sizes = new Map<Element, number>();
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const h = Math.round(
          e.borderBoxSize?.[0]?.blockSize ?? e.contentRect.height,
        );
        const before = sizes.get(e.target);
        sizes.set(e.target, h);
        if (before !== undefined && before !== h)
          add(
            "size",
            `${name(e.target)} ${before}→${h} px · y ${Math.round(scrollY)}`,
          );
      }
    });
    document
      .querySelectorAll("main, main > *, main section, main [data-story-card]")
      .forEach((el) => {
        // Never the panel itself: its own growth is not the page moving.
        if (!el.closest(".scroll-debug")) ro.observe(el);
      });

    // Scroll steps far larger than the recent ones.
    let last = scrollY;
    const steps: number[] = [];
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const dy = scrollY - last;
        last = scrollY;
        setY(Math.round(scrollY));
        const sorted = [...steps].sort((a, b) => a - b);
        const typical = sorted[Math.floor(sorted.length / 2)] ?? 0;
        if (steps.length >= 6 && Math.abs(dy) > Math.max(120, typical * 5)) {
          const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
          add(
            "jump",
            `${dy > 0 ? "+" : ""}${Math.round(dy)} px (usual ${Math.round(typical)}) at y ${Math.round(scrollY)} · ${at ? name(at.closest("section, footer, li") ?? at) : "?"}`,
          );
        }
        steps.push(Math.abs(dy));
        if (steps.length > 20) steps.shift();
      });
    };
    addEventListener("scroll", onScroll, { passive: true });
    add(
      "ready",
      `${innerWidth}×${innerHeight} · ${navigator.userAgent.match(/(iPhone|iPad|Android|Mac|Windows)[^;)]*/)?.[0] ?? "?"}`,
    );

    return () => {
      vv?.removeEventListener("resize", onVv);
      ro.disconnect();
      removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <aside className="scroll-debug" aria-label="Registro de scroll">
      <p className="scroll-debug-head">
        <b>debug=scroll</b> <span>y {y}</span>
        <button type="button" onClick={() => setLog([])}>
          Borrar
        </button>
      </p>
      <ol>
        {log.map((e, i) => (
          <li key={log.length - i} data-kind={e.kind}>
            <span>{e.t.toFixed(1)} s</span> <b>{e.kind}</b> {e.text}
          </li>
        ))}
      </ol>
    </aside>
  );
}
