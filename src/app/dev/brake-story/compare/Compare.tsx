"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { defaultTimeline, neutralLook } from "@/features/brake-story";

const BrakeScene = dynamic(() => import("@/features/brake-story/BrakeScene"), {
  ssr: false,
});

// Cycles poster and the live scene with the same camera, for the look match.
export function Compare() {
  const progress = useRef(0);
  const [ready, setReady] = useState(false);
  // Look overrides from the query string, e.g. ?envIntensity=1.4&exposure=1.1
  const [overrides] = useState(() => {
    if (typeof window === "undefined") return {};
    const q = new URLSearchParams(window.location.search);
    return Object.fromEntries([...q].map(([k, v]) => [k, Number(v)]));
  });
  return (
    <main className="grid min-h-svh place-items-center bg-surface-sunken p-6">
      <div className="grid gap-4 md:grid-cols-2" data-ready={ready}>
        <figure>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/models/brake/poster.webp"
            alt="Render de Cycles"
            width={640}
            height={640}
            className="size-[min(44vw,640px)] bg-surface-sunken"
          />
          <figcaption className="text-sm text-ink-muted">Cycles</figcaption>
        </figure>
        <figure>
          <div className="relative size-[min(44vw,640px)]">
            <BrakeScene
              progress={progress}
              timeline={defaultTimeline}
              look={{ ...neutralLook, drift: 0, ...overrides }}
              mobile={false}
              onReady={() => setReady(true)}
            />
          </div>
          <figcaption className="text-sm text-ink-muted">
            Web (three.js)
          </figcaption>
        </figure>
      </div>
    </main>
  );
}
