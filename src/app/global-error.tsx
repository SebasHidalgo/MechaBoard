"use client";

import { WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { ERROR_COPY, ERROR_TITLE } from "@/lib/error-copy";
import { atkinson, bigShoulders } from "@/lib/fonts";
import { color, radius } from "@/lib/tokens";

// Nothing from the root layout (any of it may be what failed): token-mirror styles, the system's fonts.
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // As error.tsx: a digest means the server already reported it.
  useEffect(() => {
    if (!error.digest) Sentry.captureException(error);
  }, [error]);
  const button = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: "3rem",
    padding: "0 1.5rem",
    border: `2px solid ${color.ink}`,
    borderRadius: radius.pill,
    fontFamily: bigShoulders.style.fontFamily,
    fontSize: "1.1875rem",
    fontWeight: 800,
    color: color.ink,
    textDecoration: "none",
    cursor: "pointer",
  } as const;
  return (
    <html lang="es-CR">
      <head>
        <title>{ERROR_TITLE}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100svh",
          display: "grid",
          placeItems: "center",
          padding: "2.5rem 1rem",
          boxSizing: "border-box",
          background: color.surface,
          color: color.ink,
          fontFamily: `${atkinson.style.fontFamily}, system-ui, sans-serif`,
          lineHeight: 1.5,
        }}
      >
        <main
          style={{
            width: "100%",
            maxWidth: "30rem",
            background: color.surfaceRaised,
            border: `2px solid ${color.danger}`,
            borderRadius: radius.panel,
            overflow: "hidden",
            boxSizing: "border-box",
          }}
        >
          {/* The error page's ink band with its mark, as error.tsx draws it on a phone. */}
          <div
            aria-hidden="true"
            style={{
              display: "grid",
              placeItems: "center",
              minHeight: "7rem",
              background: color.ink,
              color: color.surface,
            }}
          >
            <WarningOctagon size={80} weight="bold" />
          </div>
          <div style={{ padding: "1.75rem" }}>
            <h1
              style={{
                margin: 0,
                fontFamily: bigShoulders.style.fontFamily,
                fontSize: "2.5rem",
                fontWeight: 800,
                lineHeight: 0.95,
              }}
            >
              {ERROR_COPY.title}
            </h1>
            <p style={{ margin: "0.75rem 0 0", color: color.inkMuted }}>
              {ERROR_COPY.lead(!!error.digest)}
            </p>
            {error.digest && (
              <p style={{ margin: "0.75rem 0 0", fontWeight: 600 }}>
                {ERROR_COPY.code} <span>{error.digest}</span>
              </p>
            )}
            <div
              style={{ display: "grid", gap: "0.5rem", marginTop: "1.5rem" }}
            >
              <button
                type="button"
                onClick={retry}
                style={{ ...button, background: color.accent }}
              >
                {ERROR_COPY.retry}
              </button>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a fresh document, whatever broke this one */}
              <a href="/" style={{ ...button, background: color.surfacePaper }}>
                {ERROR_COPY.home}
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
