"use client";

import { useEffect, useRef, useState } from "react";
import { LIVE_3D } from "@/features/brake-story/env";

// Touch devices: the brake comes apart and back together on a loop, captured from the live scene.
export function HeroLoop() {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    if (matchMedia(LIVE_3D).matches || reduced.matches) return;
    // Downloads only after the page has loaded; a refused play() keeps the poster, with no play button.
    const start = () => {
      if (reduced.matches) return;
      for (const s of v.querySelectorAll("source")) s.src = s.dataset.src!;
      v.muted = true;
      v.load();
      v.play().catch(() => {});
    };
    // Reduced motion turned on mid-visit: stop on the poster.
    const onReduced = () => {
      if (!reduced.matches) return;
      v.pause();
      setPlaying(false);
    };
    reduced.addEventListener("change", onReduced);
    if (document.readyState === "complete") start();
    else addEventListener("load", start, { once: true });
    return () => {
      removeEventListener("load", start);
      reduced.removeEventListener("change", onReduced);
    };
  }, []);

  return (
    <div className="hero-loop" aria-hidden="true">
      <picture>
        {/* Desktop never fetches it: the live 3D tells this story there. */}
        <source
          media={LIVE_3D}
          srcSet="data:image/gif;base64,R0lGODlhAQABAAAAACw="
        />
        <img
          src="/landing/hero-loop.webp"
          alt=""
          width={720}
          height={720}
          fetchPriority="high"
        />
      </picture>
      <video
        ref={video}
        muted
        playsInline
        loop
        preload="none"
        data-playing={playing || undefined}
        onPlaying={() => setPlaying(true)}
      >
        <source data-src="/landing/hero-loop.webm" type="video/webm" />
        <source data-src="/landing/hero-loop.mp4" type="video/mp4" />
      </video>
    </div>
  );
}
